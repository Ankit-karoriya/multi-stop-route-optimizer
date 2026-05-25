import mongoose from 'mongoose';

const adjacencySchema = new mongoose.Schema({
    toNode: {
        type: Number,
        required: true
    },
    distance: {
        type: Number, // Stored in meters
        min: 0,
        required: true
    },
    wayType: {
        type: String, // e.g., 'motorway', 'residential'
        required: true,
        enum: [
            'motorway', 'trunk', 'primary', 'secondary', 'tertiary',
            'unclassified', 'residential', 'motorway_link', 'trunk_link',
            'primary_link', 'secondary_link', 'tertiary_link'
        ]
    },
    speedLimit: {
        type: Number, // km/h
        default: 50
    },
    oneWay: {
        type: Boolean,
        default: false
    }
}, { _id: false }); // Disable _id for sub-documents to save significant storage space

const nodeSchema = new mongoose.Schema({
    nodeId: {
        type: Number,
        required: true,
        unique: true,
        index: true
    },
    location: {
        type: {
            type: String,
            enum: ['Point'],
            default: 'Point'
        },
        coordinates: {
            type: [Number], // [longitude, latitude]
            required: true
        }
    },
    adjacencies: [adjacencySchema]
});

// INDEXES

// 2dsphere index is CRITICAL for finding the nearest node to a user's click
nodeSchema.index({ location: '2dsphere' });

// Compound index if you ever need to find specific edges quickly
nodeSchema.index({ "adjacencies.toNode": 1 });

const Node = mongoose.models.Node || mongoose.model('Node', nodeSchema);

export default Node;