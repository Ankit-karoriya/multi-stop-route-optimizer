import express from 'express';
import cors from 'cors';
import route from './routers/route.router.js';

const app = express();

app.use(cors({
    origin: process.env.CORS_ORIGIN,
    credentials: true
}))

app.use(express.json({limit: '10kb'}));
app.use(express.urlencoded({limit: '10kb', extended: true}));

// Routes
app.use('/api/route', route);

export default app;