import { Router } from "express";
import * as orderController from "../controllers/order.controller";
import { authenticate, authorize } from "../middleware/auth.middleware";
import { validate } from "../middleware/validate.middleware";

const router = Router();

router.post(
  "/",
  authenticate,
  validate([
    { field: "items", label: "Items", required: true, type: "array" },
  ]),
  orderController.createOrder
);

router.get("/", authenticate, orderController.getUserOrders);

router.get(
  "/active/all",
  authenticate,
  authorize("KITCHEN_STAFF", "MANAGER", "PROFESSOR"),
  orderController.getAllActiveOrders
);

// Staff token lookup — must be registered before "/:id"
router.get(
  "/token/:token",
  authenticate,
  authorize("KITCHEN_STAFF", "MANAGER", "PROFESSOR"),
  orderController.getOrderByToken
);

router.get("/:id", authenticate, orderController.getOrderById);

router.put(
  "/:id/status",
  authenticate,
  authorize("KITCHEN_STAFF", "MANAGER", "PROFESSOR"),
  validate([
    { field: "status", label: "Status", required: true, type: "string" },
  ]),
  orderController.updateOrderStatus
);

router.put(
  "/:id/items/:itemId/collect",
  authenticate,
  orderController.collectOrderItem
);

router.put("/:id/pickup", authenticate, orderController.pickUpOrder);
router.put("/:id/cancel", authenticate, orderController.cancelOrder);

export default router;
