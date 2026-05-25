import Node from '../models/graph.model.js';
import PriorityQueue from 'priorityqueuejs';

const MAX_SPEED_KMH = 50; // Maximum speed used in heuristic
const REAL_WORLD_FACTOR = 2.3; // Compensates for real-world overhead not captured by speed limits: traffic signals, intersections, turns, and road geometry.

// Haversine distance (straight line)
function haversineDistance(coords1, coords2) {
    const [lon1, lat1] = coords1;
    const [lon2, lat2] = coords2;
    const R = 6371000;
    const toRadian = (x) => (x * Math.PI) / 180;
    const dLat = toRadian(lat2 - lat1);
    const dLon = toRadian(lon2 - lon1);
    const a = Math.sin(dLat / 2) ** 2 +
        Math.cos(toRadian(lat1)) * Math.cos(toRadian(lat2)) *
        Math.sin(dLon / 2) ** 2;
    return R * 2 * Math.asin(Math.sqrt(a));
}

// Computes a bounding box around start -> end with padding in km
function getBoundingBox(coords1, coords2, paddingKm = 2) {
    function toRadian(x) { return (x * Math.PI) / 180; }
    const [lon1, lat1] = coords1;
    const [lon2, lat2] = coords2;

    const minLat = Math.min(lat1, lat2);
    const maxLat = Math.max(lat1, lat2);
    const minLon = Math.min(lon1, lon2);
    const maxLon = Math.max(lon1, lon2);

    // 1 degree of lat ≈ 111km, 1 degree of lon ≈ 111km * cos(lat)
    const latPadding = paddingKm / 111;
    const avgLat = (minLat + maxLat) / 2;
    const lonPadding = paddingKm / (111 * Math.cos((toRadian(avgLat))));

    return {
        southwest: [minLon - lonPadding, minLat - latPadding],
        northeast: [maxLon + lonPadding, maxLat + latPadding]
    };
}

// Shortest path between 2 points using A* search
export const findShortestPath = async (startCoords, endCoords) => {
    const bounds = getBoundingBox(startCoords, endCoords, 2);

    const [startNode, endNode, regionalNodes] = await Promise.all([
        Node.findOne({
            location: { $near: { $geometry: { type: "Point", coordinates: startCoords } } }
        }),
        Node.findOne({
            location: { $near: { $geometry: { type: "Point", coordinates: endCoords } } }
        }),
        // Fetch ALL nodes in the bounding box region in one shot before A* starts
        Node.find({
            location: {
                $geoWithin: {
                    $box: [bounds.southwest, bounds.northeast]
                }
            }
        })
    ]);

    if (!startNode || !endNode) throw new Error("Could not find road network near coordinates.");

    const goalId = endNode.nodeId;
    const goalCoords = endNode.location.coordinates;

    // nodeCache is pre-populated with ALL regional nodes before A* starts
    const nodeCache = new Map();
    regionalNodes.forEach(n => nodeCache.set(n.nodeId, n));

    // Guarantees start/end nodes are in cache even if $geoWithin missed them
    if (!nodeCache.has(startNode.nodeId)) nodeCache.set(startNode.nodeId, startNode);
    if (!nodeCache.has(endNode.nodeId)) nodeCache.set(endNode.nodeId, endNode);

    // A* Data Structures
    const openSet = new PriorityQueue((a, b) => b.priority - a.priority);
    const cameFrom = new Map();
    const gScore = new Map();
    const closedSet = new Set();

    // For start node
    gScore.set(startNode.nodeId, 0);
    openSet.enq({ nodeId: startNode.nodeId, priority: 0 });

    //A* main loop
    while (!openSet.isEmpty()) {
        const { nodeId: currentId } = openSet.deq();

        if (closedSet.has(currentId)) continue;
        closedSet.add(currentId);

        if (currentId === goalId) {
            const totalTimeSeconds = gScore.get(goalId);
            const { path, totalDistanceMeters, totalTimeSeconds: time } =
                reconstructPath(cameFrom, currentId, nodeCache, totalTimeSeconds);

            return { path, totalDistanceMeters, totalTimeSeconds: time };
        }

        const current = nodeCache.get(currentId);
        if (!current) continue; // Safety guard — if node was outside the regional bounding box

        // Explore neighbors
        for (const edge of current.adjacencies) {
            const neighbor = nodeCache.get(edge.toNode);
            if (!neighbor || closedSet.has(edge.toNode)) continue;

            const speed = (edge.speedLimit > 0) ? edge.speedLimit : 50;
            const weight = (edge.distance / (speed / 3.6)) * REAL_WORLD_FACTOR;
            const tentativeGScore = gScore.get(currentId) + weight;

            if (!gScore.has(edge.toNode) || tentativeGScore < gScore.get(edge.toNode)) {
                cameFrom.set(edge.toNode, currentId);
                gScore.set(edge.toNode, tentativeGScore);

                const hScore = haversineDistance(neighbor.location.coordinates, goalCoords) / (MAX_SPEED_KMH / 3.6);
                const fScore = tentativeGScore + hScore;

                openSet.enq({ nodeId: edge.toNode, priority: fScore });
            }
        }
    }

    throw new Error("No path found between these points.");
};

// reconstructPath 
function reconstructPath(cameFrom, currentId, nodeCache, totalTimeSeconds) {
    const path = [];
    let totalDistanceMeters = 0;

    while (cameFrom.has(currentId)) {
        const node = nodeCache.get(currentId);
        path.push(node.location.coordinates);

        const parentId = cameFrom.get(currentId);
        const parentNode = nodeCache.get(parentId);
        if (parentNode) {
            const edge = parentNode.adjacencies.find(e => e.toNode === currentId);
            if (edge) totalDistanceMeters += edge.distance;
        }
        currentId = parentId;
    }
    path.push(nodeCache.get(currentId).location.coordinates);
    return {
        path: path.reverse(),
        totalDistanceMeters,
        totalTimeSeconds: Math.round(totalTimeSeconds)
    };
}