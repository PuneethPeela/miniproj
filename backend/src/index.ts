import dotenv from "dotenv";
dotenv.config();

import express from "express";
import { createServer } from "http";
import { Server } from "socket.io";
import cors from "cors";
import helmet from "helmet";
import jwt from "jsonwebtoken";

import prisma from "./lib/prisma";
import { JWT_SECRET } from "./lib/config";
import { setIo } from "./lib/socket";
import { errorHandler } from "./middleware/error.middleware";
import { apiLimiter } from "./middleware/rate-limit";
import authRoutes from "./routes/auth.routes";
import menuRoutes from "./routes/menu.routes";
import orderRoutes from "./routes/order.routes";
import queueRoutes from "./routes/queue.routes";
import stockRequestRoutes from "./routes/stock-request.routes";
import dashboardRoutes from "./routes/dashboard.routes";

const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN ?? "http://localhost:5173";
const PORT = Number(process.env.PORT) || 3000;

const STAFF_ROLES = ["KITCHEN_STAFF", "MANAGER", "PROFESSOR"];

const app = express();
const httpServer = createServer(app);

// Behind Render's proxy — required so req.ip (and rate limiting) sees the
// real client IP instead of the proxy's.
app.set("trust proxy", 1);

const io = new Server(httpServer, {
  cors: {
    origin: CLIENT_ORIGIN,
    methods: ["GET", "POST"],
  },
});

// Every socket must present a valid JWT; the frontend already sends
// `socket.auth.token` when it connects.
io.use((socket, next) => {
  const token = socket.handshake.auth?.token;
  if (typeof token !== "string" || !token) {
    next(new Error("unauthorized"));
    return;
  }
  try {
    socket.data.user = jwt.verify(token, JWT_SECRET) as {
      id: string;
      role: string;
    };
    next();
  } catch {
    next(new Error("unauthorized"));
  }
});

setIo(io);

// CORP must stay cross-origin: the frontend is served from a different
// origin (Cloudflare Workers) than this API.
app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
app.use(cors({ origin: CLIENT_ORIGIN }));
app.use(express.json({ limit: "100kb" }));
app.use("/api", apiLimiter);

app.get("/health", (_req, res) => {
  res.json({ status: "ok", uptime: process.uptime() });
});

app.use("/api/auth", authRoutes);
app.use("/api/menu", menuRoutes);
app.use("/api/orders", orderRoutes);
app.use("/api/queue", queueRoutes);
app.use("/api/stock-requests", stockRequestRoutes);
app.use("/api/dashboard", dashboardRoutes);

app.use(errorHandler);

io.on("connection", (socket) => {
  console.log(`[ws] connected: ${socket.id}`);

  const user = socket.data.user as { id: string; role: string } | undefined;
  const isStaff = !!user && STAFF_ROLES.includes(user.role);

  socket.on("join:order", async (orderId: string) => {
    if (!user || typeof orderId !== "string") return;

    // Students may only watch their own orders; staff can watch any.
    if (!isStaff) {
      try {
        const order = await prisma.order.findUnique({
          where: { id: orderId },
          select: { userId: true },
        });
        if (!order || order.userId !== user.id) {
          console.log(`[ws] ${socket.id} denied join for order ${orderId}`);
          return;
        }
      } catch (error) {
        console.error("[ws] join:order lookup failed:", error);
        return;
      }
    }

    const room = `order:${orderId}`;
    socket.join(room);
    console.log(`[ws] ${socket.id} joined ${room}`);
  });

  socket.on("leave:order", (orderId: string) => {
    const room = `order:${orderId}`;
    socket.leave(room);
    console.log(`[ws] ${socket.id} left ${room}`);
  });

  socket.on("join:kitchen", () => {
    if (!isStaff) return;
    socket.join("kitchen:live");
    console.log(`[ws] ${socket.id} joined kitchen:live`);
  });

  socket.on("join:queue", () => {
    if (!user) return;
    socket.join("queue:public");
    console.log(`[ws] ${socket.id} joined queue:public`);
  });

  socket.on("disconnect", () => {
    console.log(`[ws] disconnected: ${socket.id}`);
  });
});

httpServer.listen(PORT, () => {
  console.log(`Server listening on http://localhost:${PORT}`);
});

process.on("SIGINT", async () => {
  await prisma.$disconnect();
  process.exit(0);
});

process.on("SIGTERM", async () => {
  await prisma.$disconnect();
  process.exit(0);
});

export { app, io, httpServer };
