import dotenv from 'dotenv/config';
import connectDB from './src/db/config.js';
import app from './src/app.js';

connectDB()
    .then(() => {
        app.listen(process.env.PORT, () => {
            console.log('Server is running on port ', process.env.PORT);
        })
    })
    .catch((error) => {
        console.log('MongoDB connection error: ', error);
    })