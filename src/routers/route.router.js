import { Router } from "express";
import { getRoute } from "../controllers/route.controller.js";

const router = Router();

router.post("/two-point-route", getRoute);

export default router;