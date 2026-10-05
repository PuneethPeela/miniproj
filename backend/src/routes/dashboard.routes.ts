import { Router } from "express";
import * as dashboardController from "../controllers/dashboard.controller";
import { authenticate, authorize } from "../middleware/auth.middleware";

const router = Router();

router.get("/stats", authenticate, dashboardController.getStats);

// Batch aggregator is a kitchen/manager tool — staff roles only.
router.get(
  "/batch",
  authenticate,
  authorize("KITCHEN_STAFF", "MANAGER", "PROFESSOR"),
  dashboardController.getBatchAggregator
);

export default router;
