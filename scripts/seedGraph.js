import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { ClassicLevel } from 'classic-level';
import { createOSMStream } from 'osm-pbf-parser-node';
import mongoose from 'mongoose';
import connectDB from '../src/db/config.js';
import Node from '../src/models/graph.model.js';
import 'dotenv/config';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PBF_FILE = path.join(__dirname, '../src/data/planet_78.065,26.1794_78.3187,26.3282.osm.pbf');
const LEVEL_DIR = path.join(__dirname, '../tmp/node-coords-cache');

const VALID_HIGHWAYS = new Set([
    'motorway', 'trunk', 'primary', 'secondary', 'tertiary',
    'unclassified', 'residential', 'motorway_link', 'trunk_link',
    'primary_link', 'secondary_link', 'tertiary_link'
]);

// UTILS
function haversine([lon1, lat1], [lon2, lat2]) {
    const R = 6371000;
    const toRadian = (x) => (x * Math.PI) / 180;
    const dLat = toRadian(lat2 - lat1);
    const dLon = toRadian(lon2 - lon1);
    const a = Math.sin(dLat / 2) ** 2 +
        Math.cos(toRadian(lat1)) * Math.cos(toRadian(lat2)) *
        Math.sin(dLon / 2) ** 2;
    return R * 2 * Math.asin(Math.sqrt(a));
}

// CORE SEED FUNCTION
async function seedDatabase() {
    let levelDb;
    let errorCount = 0;
    let nodesMissing = 0;

    try {
        await connectDB();
        console.log("Starting Seeding Process...");

        // 1. Prepare Database
        await Node.deleteMany({});
        await Node.collection.createIndex({ "location": "2dsphere" });
        await Node.collection.createIndex({ "nodeId": 1 }, { unique: true });

        // 2. Prepare LevelDB
        if (fs.existsSync(LEVEL_DIR)) fs.rmSync(LEVEL_DIR, { recursive: true, force: true });
        fs.mkdirSync(LEVEL_DIR, { recursive: true });
        levelDb = new ClassicLevel(LEVEL_DIR, { valueEncoding: 'json' });
        await levelDb.open();

        const usedNodeIds = new Set();

        // --- PASS 1: Identify Road Nodes ---
        console.log("Pass 1: Identifying road nodes...");
        for await (const item of createOSMStream(PBF_FILE)) {
            if (item.type === 'way' && item.tags?.highway && VALID_HIGHWAYS.has(item.tags.highway)) {
                item.refs.forEach(ref => usedNodeIds.add(ref));
            }
        }
        console.log(`Memory Check: Set contains ${usedNodeIds.size} node IDs.`);

        // --- PASS 2: Store Coordinates on Disk ---
        console.log("Pass 2: Caching coordinates to LevelDB...");
        let levelBatch = levelDb.batch();
        let cacheCount = 0;
        for await (const item of createOSMStream(PBF_FILE)) {
            if (item.type === 'node' && usedNodeIds.has(item.id)) {
                levelBatch.put(String(item.id), [item.lon, item.lat]);
                cacheCount++;
                if (cacheCount % 10000 === 0) {
                    await levelBatch.write();
                    levelBatch = levelDb.batch();
                }
            }
        }
        await levelBatch.write();
        console.log(`LevelDB: ${cacheCount} coordinates stored.`);


        // Util functions for pass 3
        function getFinalSpeed(tags) {
            // 1. Try exact parsing
            const parsed = parseSpeed(tags?.maxspeed);
            if (parsed !== null) return parsed;

            // 2. Try zone-based
            const zone = getZoneSpeed(tags?.maxspeed);
            if (zone !== null) return zone;

            // 3. Fallback to road type
            return getSpeedFromHighway(tags?.highway);
        }

        function parseSpeed(maxspeed) {
            if (!maxspeed) return null;

            let value = String(maxspeed).toLowerCase().trim();

            // Case 1: walk
            if (value === 'walk') return 5;

            // Case 2: none (German autobahn style)
            if (value === 'none') return 120; // Safe assumption

            // Case 3: knots (nautical)
            if (value.includes('knot')) {
                const cleaned = value.replace(/[^\d.]/g, '');
                if (cleaned === '') return null;

                const num = Number(cleaned);
                return isNaN(num) ? null : Math.round(num * 1.852);
            }

            // Case 4: mph
            if (value.includes('mph')) {
                const cleaned = value.replace(/[^\d.]/g, '');
                if (cleaned === '') return null;

                const num = Number(cleaned);
                return isNaN(num) ? null : Math.round(num * 1.609);
            }

            // Case 5: km/h or plain number
            const cleaned = value.replace(/[^\d.]/g, '');
            if (cleaned === '') return null;

            const num = Number(cleaned);
            if (!isNaN(num)) return num;

            // Case 6: zone-based (like IN:urban)
            if (value.includes(':')) return null;

            return null;
        }

        function getZoneSpeed(value) {
            if (!value) return null;
            const zoneMap = {
                "in:urban": 50,
                "in:rural": 80,
                "in:trunk": 100
            };

            return zoneMap[String(value).toLowerCase()] || null;
        }

        function getSpeedFromHighway(type) {
            const map = {
                motorway: 100,
                trunk: 80,
                primary: 60,
                secondary: 50,
                tertiary: 40,
                unclassified: 35,
                residential: 30,
                motorway_link: 60,
                trunk_link: 50,
                primary_link: 40,
                secondary_link: 35,
                tertiary_link: 30
            };

            return map[type] || 30;
        }

        // --- PASS 3: Generate Graph & Sync to MongoDB ---
        console.log("Pass 3: Building Graph & Syncing to MongoDB...");
        let mongoOps = [];
        const BULK_SIZE = 1000; // Total operations (each edge generates 2 ops per direction)
        const coordCache = new Map();

        const getPos = async (id) => {
            if (coordCache.has(id)) return coordCache.get(id);
            const pos = await levelDb.get(String(id));
            if (coordCache.size > 100000) coordCache.clear();
            coordCache.set(id, pos);
            return pos;
        };

        for await (const item of createOSMStream(PBF_FILE)) {
            if (item.type === 'way' && item.tags?.highway && VALID_HIGHWAYS.has(item.tags.highway)) {
                const refs = item.refs;
                const highway = item.tags.highway;
                const oneway = item.tags.oneway;
                const speedLimit = getFinalSpeed(item.tags);

                const isOneWay = (oneway === 'yes' || oneway === '1' || oneway === 'true');
                const isReverse = (oneway === '-1');
                const oneWayDirection = (isOneWay || isReverse) ? true : false;

                for (let i = 0; i < refs.length - 1; i++) {
                    const uId = refs[i];
                    const vId = refs[i + 1];

                    try {
                        const uCoord = await getPos(uId);
                        const vCoord = await getPos(vId);
                        const dist = Math.round(haversine(uCoord, vCoord));

                        // Edge Creation Logic
                        if (!isReverse) {
                            mongoOps.push(...createDeduplicatedOps(uId, uCoord, vId, dist, highway, speedLimit, oneWayDirection));
                        }
                        if (!isOneWay && !isReverse) {
                            mongoOps.push(...createDeduplicatedOps(vId, vCoord, uId, dist, highway, speedLimit, oneWayDirection));
                        }
                        if (isReverse) {
                            mongoOps.push(...createDeduplicatedOps(vId, vCoord, uId, dist, highway, speedLimit, oneWayDirection));
                        }

                        if (mongoOps.length >= BULK_SIZE) {
                            try {
                                await Node.bulkWrite(mongoOps, { ordered: false });
                            } catch (err) {
                                errorCount++;
                            }
                            mongoOps = [];
                        }

                    } catch (e) {
                        // LevelDB throws a specific error code for missing keys
                        if (e.code === 'LEVEL_NOT_FOUND') {
                            nodesMissing++;
                            continue;
                        }
                        // Anything else is a real I/O failure — stop seeding
                        throw new Error(`LevelDB I/O failure on node ${uId} or ${vId}: ${e.message}`);
                    }
                }
            }
        }
        if (mongoOps.length > 0) await Node.bulkWrite(mongoOps, { ordered: false });

        console.log(`\nSeeding Complete!`);
        console.log(`  Nodes cached:        ${cacheCount}`);
        console.log(`  Nodes missing:       ${nodesMissing}`);
        console.log(`  Bulk write failures: ${errorCount}`);

    } catch (err) {
        console.error("Critical Seeding Failure:", err);
    } finally {
        console.log("Cleaning up resources...");
        if (levelDb) await levelDb.close();
        await mongoose.disconnect();
        if (fs.existsSync(LEVEL_DIR)) fs.rmSync(LEVEL_DIR, { recursive: true, force: true });
        console.log("Resources released. Process finished.");
    }
}

/**
 * Creates a pair of operations to ensure 'toNode' uniqueness in the adjacency list.
 */
function createDeduplicatedOps(fromId, fromCoord, toId, distance, wayType, speedLimit, oneWay) {
    const newEdge = { toNode: toId, distance, wayType, speedLimit, oneWay };

    return [
        {
            updateOne: {
                filter: { nodeId: fromId },
                update: [
                    // Stage 1: Ensure node exists with base fields, filter out old edge
                    {
                        $set: {
                            nodeId: { $ifNull: ["$nodeId", fromId] },
                            location: {
                                $ifNull: [
                                    "$location",
                                    { type: "Point", coordinates: fromCoord }
                                ]
                            },
                            // Remove any existing edge to toId, then append new one
                            adjacencies: {
                                $concatArrays: [
                                    {
                                        $filter: {
                                            input: { $ifNull: ["$adjacencies", []] },
                                            as: "edge",
                                            cond: { $ne: ["$$edge.toNode", toId] }
                                        }
                                    },
                                    [newEdge]
                                ]
                            }
                        }
                    }
                ],
                upsert: true
            }
        }
    ];
}

seedDatabase();