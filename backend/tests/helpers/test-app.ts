import express from "express";
import authRoutes from "../../src/routes/auth.routes";
import menuRoutes from "../../src/routes/menu.routes";
import orderRoutes from "../../src/routes/order.routes";
import queueRoutes from "../../src/routes/queue.routes";
import stockRequestRoutes from "../../src/routes/stock-request.routes";
import { errorHandler } from "../../src/middleware/error.middleware";

/**
 * A minimal Express app that mounts the *real* routers and the real error
 * handler, mirroring src/index.ts without the Socket.io server, helmet/cors
 * and the global /api rate limiter (rate limiting is exercised by the
 * production code paths, not asserted here).
 */
export const createTestApp = (): express.Express => {
  const app = express();
  app.use(express.json({ limit: "100kb" }));

  app.use("/api/auth", authRoutes);
  app.use("/api/menu", menuRoutes);
  app.use("/api/orders", orderRoutes);
  app.use("/api/queue", queueRoutes);
  app.use("/api/stock-requests", stockRequestRoutes);

  app.use(errorHandler);
  return app;
};
