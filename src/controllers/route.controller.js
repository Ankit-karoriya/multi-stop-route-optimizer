import { findShortestPath } from '../services/pathFinder.js';

// For handling 2 point route requests
const getRoute = async (req, res) => {
    try {
        const { start, end } = req.body; // Expecting { start: { lat, lon }, end: { lat, lon } }

        if (!start || !end ||
            typeof start.lat !== 'number' || typeof start.lon !== 'number' ||
            typeof end.lat !== 'number' || typeof end.lon !== 'number'
        ) {
            return res.status(400).json({
                success: false,
                error: "Invalid start or end coordinates. Expected { lat: number, lon: number }."
            });
        }

        const startCoords = [start.lon, start.lat]; // [lon, lat]
        const endCoords = [end.lon, end.lat];   // [lon, lat]

        const startTime = Date.now();
        const { path, totalDistanceMeters, totalTimeSeconds } = await findShortestPath(startCoords, endCoords);
        const duration = Date.now() - startTime;
        console.log(`A* completed in ${duration}ms | distance: ${totalDistanceMeters}m | from: [${startCoords}] to: [${endCoords}]`);

        return res.json({
            success: true,
            type: "LineString",
            coordinates: path,
            metadata: {
                points: path.length,
                unit: "degrees",
                distanceMeters: totalDistanceMeters,
                distanceKm: parseFloat((totalDistanceMeters / 1000).toFixed(2)),
                durationSeconds: totalTimeSeconds,
                durationMinutes: parseFloat((totalTimeSeconds / 60).toFixed(2))
            }
        });

    } catch (error) {
        console.error("Routing Error:", error.message);
        res.status(500).json({
            success: false,
            error: error.message || "Internal server error during routing."
        });
    }
};

export { getRoute };