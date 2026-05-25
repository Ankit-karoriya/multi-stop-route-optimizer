import mongoose from 'mongoose';

const connectDB = async() => {
    try {
        await mongoose.connect(`${process.env.MONGODB_URI}/${process.env.DB_NAME}`);
        console.log("Database connected successfully");
    } catch (error) {
        console.error("Error connecting to database:", error);
        process.exit(1);
    }
}

export default connectDB;