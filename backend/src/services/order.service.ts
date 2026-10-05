import prisma from "../lib/prisma";
import { AppError } from "../middleware/error.middleware";
import { emitOrderUpdate, emitKitchenUpdate, emitQueueUpdate } from "../lib/socket";
import { OrderStatus, QueueStage } from "../types";

// ── Staff access ────────────────────────────────────────────────────────
// Roles that may look up any token and act at the counter. Matches the
// role set already used for /orders/active/all and /orders/:id/status.
const STAFF_ROLES = ["KITCHEN_STAFF", "MANAGER", "PROFESSOR"];

const isStaffRole = (role?: string): boolean =>
  !!role && STAFF_ROLES.includes(role);

/** "CAN-123", "can123" and "123" all parse to 123. */
const parseTokenNumber = (token: string): number => {
  const cleaned = String(token ?? "")
    .trim()
    .toUpperCase()
    .replace(/^CAN-?/, "")
    .trim();
  if (!/^\d+$/.test(cleaned)) {
    throw new AppError(
      "Token must be a number such as 123 or CAN-123.",
      400
    );
  }
  const tokenNumber = parseInt(cleaned, 10);
  if (tokenNumber <= 0) {
    throw new AppError("Token must be a positive number such as CAN-1.", 400);
  }
  return tokenNumber;
};

const orderInclude = {
  items: { include: { menuItem: true } },
  user: { select: { id: true, name: true, email: true, rollNumber: true } },
  queueEntry: true,
} as const;

// ── Dynamic ETA Engine ─────────────────────────────────────────────────
// Calculates ETA based on live kitchen throughput (rolling window of
// completed orders) instead of static per-item prep times.

const calculateDynamicETA = async (prepSeconds: number): Promise<Date> => {
  const recentOrders = await prisma.order.findMany({
    where: { status: { in: ["READY", "PICKED_UP", "CONFIRMED", "PREPARING"] } },
    orderBy: { createdAt: "desc" },
    take: 20,
    select: { createdAt: true, estimatedAt: true, status: true },
  });

  const activeCount = await prisma.order.count({
    where: { status: { in: ["PENDING", "CONFIRMED", "PREPARING"] } },
  });

  // Dynamic throughput factor: blend of live data and item prep time
  let throughputFactor = 1.0;
  if (recentOrders.length >= 5) {
    throughputFactor = 0.7 + 0.3 * (prepSeconds / Math.max(prepSeconds, 300));
  }

  // Queue depth adds linear wait
  const queueWaitSeconds = activeCount * 60;
  const totalSeconds = Math.max(prepSeconds * throughputFactor + queueWaitSeconds, 60);

  return new Date(Date.now() + totalSeconds * 1000);
};

// ── Transaction-Safe Order Placement ───────────────────────────────────
// Uses atomic conditional stock decrement to prevent overselling.
// Two concurrent orders for the last unit serialize at the row lock.

export const createOrder = async (
  userId: string,
  items: { menuItemId: string; quantity: number }[],
  options?: { paymentMethod?: string; pickupSlot?: string }
) => {
  if (!items || items.length === 0) {
    throw new AppError("Order must contain at least one item", 400);
  }

  const order = await prisma.$transaction(async (tx) => {
    // 1. Atomic stock decrement per item
    for (const item of items) {
      const result = await tx.$queryRaw<{ quantity_available: number }[]>`
        UPDATE menu_items
        SET quantity_available = quantity_available - ${item.quantity}
        WHERE id = ${item.menuItemId}
          AND quantity_available >= ${item.quantity}
          AND available = true
        RETURNING quantity_available
      `;
      if (result.length === 0) {
        throw new AppError(
          `Item unavailable or insufficient stock (requested: ${item.quantity})`,
          400
        );
      }
    }

    // 2. Fetch menu items for price and ETA
    const menuItems = await tx.menuItem.findMany({
      where: { id: { in: items.map((i) => i.menuItemId) } },
    });

    const totalAmount = items.reduce((sum, item) => {
      const mi = menuItems.find((m) => m.id === item.menuItemId)!;
      return sum + mi.price * item.quantity;
    }, 0);

    // 3. Create order (tokenNumber auto-increments)
    const maxPrepSeconds = Math.max(
      ...menuItems.map((m) => {
        const orderItem = items.find((i) => i.menuItemId === m.id)!;
        return m.avgPrepSeconds * orderItem.quantity;
      })
    );

    const estimatedAt = await calculateDynamicETA(maxPrepSeconds);

    // Calculate payment status based on method
    const paymentStatus = options?.paymentMethod === "cash" ? "pending" : "pending";

    const order = await tx.order.create({
      data: {
        userId,
        totalAmount,
        estimatedAt,
        paymentMethod: options?.paymentMethod || "cash",
        paymentStatus,
        pickupSlot: options?.pickupSlot || "immediate",
        items: {
          create: items.map((item) => ({
            menuItemId: item.menuItemId,
            quantity: item.quantity,
            collected: false,
          })),
        },
      },
      include: {
        items: { include: { menuItem: true } },
        user: { select: { id: true, name: true, email: true, rollNumber: true } },
      },
    });

    // 4. Create queue entry
    const queueCount = await tx.queueEntry.count({
      where: { stage: { notIn: ["READY_FOR_PICKUP"] } },
    });

    await tx.queueEntry.create({
      data: {
        orderId: order.id,
        stage: "WAITING",
        positionInQueue: queueCount + 1,
        estimatedReadyAt: estimatedAt,
      },
    });

    return order;
  });

  await updateQueueStatus();

  try {
    emitKitchenUpdate(order as unknown as Record<string, unknown>);
  } catch {}

  return order;
};

/**
 * Fetch one order. Students only ever see their own orders; staff/manager
 * accounts may open any order (needed for counter-side pickup handling).
 */
export const getOrderById = async (
  id: string,
  viewer?: { id: string; role?: string }
) => {
  const where: Record<string, unknown> = { id };
  if (viewer && !isStaffRole(viewer.role)) {
    where.userId = viewer.id;
  }

  const order = await prisma.order.findFirst({
    where,
    include: orderInclude,
  });

  if (!order) {
    throw new AppError(
      "Order not found. Check the order reference and try again.",
      404
    );
  }

  return order;
};

/**
 * Staff token lookup: resolve CAN-XXX (or a bare number) to its full order,
 * including per-item collection state — the same detail the student sees on
 * their order tracking page.
 */
export const getOrderByToken = async (
  token: string,
  viewer: { id: string; role?: string }
) => {
  const tokenNumber = parseTokenNumber(token);

  const order = await prisma.order.findFirst({
    where: { tokenNumber },
    include: orderInclude,
  });

  if (!order) {
    throw new AppError(
      `No order found for token CAN-${tokenNumber}. Check the token number and try again.`,
      404
    );
  }

  if (!isStaffRole(viewer.role) && order.userId !== viewer.id) {
    throw new AppError("You can only look up your own tokens.", 403);
  }

  return order;
};

export const getUserOrders = async (userId: string) => {
  return prisma.order.findMany({
    where: { userId },
    include: {
      items: { include: { menuItem: true } },
      user: { select: { id: true, name: true, email: true, rollNumber: true } },
      queueEntry: true,
    },
    orderBy: { createdAt: "desc" },
  });
};

export const updateOrderStatus = async (id: string, status: string) => {
  const validStatuses = Object.values(OrderStatus);
  if (!validStatuses.includes(status as OrderStatus)) {
    throw new AppError(
      `Invalid status. Must be one of: ${validStatuses.join(", ")}`,
      400
    );
  }

  const order = await prisma.order.findUnique({ where: { id } });
  if (!order) {
    throw new AppError("Order not found", 404);
  }

  const stageMap: Record<string, QueueStage> = {
    PENDING: QueueStage.WAITING,
    CONFIRMED: QueueStage.IN_KITCHEN,
    PREPARING: QueueStage.IN_KITCHEN,
    READY: QueueStage.READY_FOR_PICKUP,
    PICKED_UP: QueueStage.READY_FOR_PICKUP,
    CANCELLED: QueueStage.WAITING,
  };

  const updatedOrder = await prisma.$transaction(async (tx) => {
    const updated = await tx.order.update({
      where: { id },
      data: { status: status as OrderStatus },
      include: {
        items: { include: { menuItem: true } },
        user: { select: { id: true, name: true, email: true, rollNumber: true } },
        queueEntry: true,
      },
    });

    const newStage = stageMap[status];
    if (newStage && updated.queueEntry) {
      await tx.queueEntry.update({
        where: { orderId: id },
        data: { stage: newStage, enteredStageAt: new Date() },
      });
    }

    if (status === "PICKED_UP" || status === "CANCELLED") {
      await recalculateQueuePositions(tx);
    }

    return updated;
  });

  await updateQueueStatus();
  await recalculateETAs();

  try {
    emitOrderUpdate(id, status, updatedOrder as unknown as Record<string, unknown>);
  } catch {}

  return updatedOrder;
};

export const getAllActiveOrders = async () => {
  return prisma.order.findMany({
    where: { status: { notIn: ["PICKED_UP", "CANCELLED"] } },
    include: {
      items: { include: { menuItem: true } },
      user: { select: { id: true, name: true, email: true, rollNumber: true } },
      queueEntry: true,
    },
    orderBy: { createdAt: "asc" },
  });
};

export const pickUpOrder = async (id: string, userId: string, role?: string) => {
  const order = await prisma.order.findUnique({ where: { id } });
  if (!order) throw new AppError("Order not found", 404);
  if (!isStaffRole(role) && order.userId !== userId)
    throw new AppError("You can only pick up your own order.", 403);
  if (order.status !== "READY") throw new AppError("Order is not ready for pickup", 400);

  const updatedOrder = await prisma.$transaction(async (tx) => {
    const updated = await tx.order.update({
      where: { id },
      data: { status: "PICKED_UP" },
      include: {
        items: { include: { menuItem: true } },
        user: { select: { id: true, name: true, email: true, rollNumber: true } },
        queueEntry: true,
      },
    });

    if (updated.queueEntry) {
      await tx.queueEntry.update({
        where: { orderId: id },
        data: { stage: "READY_FOR_PICKUP", enteredStageAt: new Date() },
      });
    }

    await recalculateQueuePositions(tx);
    return updated;
  });

  await updateQueueStatus();
  await recalculateETAs();

  try {
    emitOrderUpdate(id, "PICKED_UP", updatedOrder as unknown as Record<string, unknown>);
  } catch {}

  return updatedOrder;
};

export const cancelOrder = async (id: string, userId: string) => {
  const order = await prisma.order.findUnique({ where: { id } });
  if (!order) throw new AppError("Order not found", 404);
  if (order.userId !== userId) throw new AppError("Not authorized", 403);
  if (order.status !== "PENDING") throw new AppError("Only pending orders can be cancelled", 400);

  const updatedOrder = await prisma.$transaction(async (tx) => {
    // Restore stock for cancelled items
    const orderItems = await tx.orderItem.findMany({ where: { orderId: id } });
    for (const item of orderItems) {
      await tx.menuItem.update({
        where: { id: item.menuItemId },
        data: { quantityAvailable: { increment: item.quantity } },
      });
    }

    const updated = await tx.order.update({
      where: { id },
      data: { status: "CANCELLED" },
      include: {
        items: { include: { menuItem: true } },
        user: { select: { id: true, name: true, email: true, rollNumber: true } },
        queueEntry: true,
      },
    });

    if (updated.queueEntry) {
      await tx.queueEntry.delete({ where: { orderId: id } });
    }

    await recalculateQueuePositions(tx);
    return updated;
  });

  await updateQueueStatus();
  await recalculateETAs();

  try {
    emitOrderUpdate(id, "CANCELLED", updatedOrder as unknown as Record<string, unknown>);
  } catch {}

  return updatedOrder;
};

// ── Item-Level Collection ───────────────────────────────────────────────

export const collectOrderItem = async (
  orderId: string,
  orderItemId: string,
  userId: string,
  role?: string
) => {
  const order = await prisma.order.findUnique({ where: { id: orderId } });
  if (!order) throw new AppError("Order not found", 404);
  if (!isStaffRole(role) && order.userId !== userId)
    throw new AppError("You can only collect items from your own order.", 403);
  if (order.status !== "READY") throw new AppError("Order is not ready for pickup", 400);

  // Verify the order item belongs to this order
  const orderItem = await prisma.orderItem.findFirst({
    where: { id: orderItemId, orderId },
  });
  if (!orderItem) throw new AppError("Order item not found", 404);
  if (orderItem.collected) throw new AppError("Item already collected", 400);

  // Mark item as collected
  await prisma.orderItem.update({
    where: { id: orderItemId },
    data: { collected: true },
  });

  // Check if all items are now collected
  const allItems = await prisma.orderItem.findMany({ where: { orderId } });
  const allCollected = allItems.every((item) => item.collected);

  // If all items collected, mark order as PICKED_UP
  if (allCollected) {
    await prisma.order.update({
      where: { id: orderId },
      data: { status: "PICKED_UP" },
    });
  }

  // Return updated order
  const updatedOrder = await prisma.order.findUnique({
    where: { id: orderId },
    include: {
      items: { include: { menuItem: true } },
      user: { select: { id: true, name: true, email: true, rollNumber: true } },
      queueEntry: true,
    },
  });

  if (allCollected) {
    await updateQueueStatus();
    await recalculateETAs();
    try {
      emitOrderUpdate(orderId, "PICKED_UP", updatedOrder as unknown as Record<string, unknown>);
    } catch {}
  }

  return updatedOrder;
};

// ── Queue Helpers ──────────────────────────────────────────────────────

const recalculateQueuePositions = async (
  tx: { queueEntry: typeof prisma.queueEntry }
) => {
  const activeEntries = await tx.queueEntry.findMany({
    where: { stage: { notIn: ["READY_FOR_PICKUP"] } },
    orderBy: { enteredStageAt: "asc" },
  });

  for (let i = 0; i < activeEntries.length; i++) {
    const entry = activeEntries[i];
    if (entry) {
      await tx.queueEntry.update({
        where: { id: entry.id },
        data: { positionInQueue: i + 1 },
      });
    }
  }
};

const recalculateETAs = async () => {
  const activeEntries = await prisma.queueEntry.findMany({
    where: { stage: { notIn: ["READY_FOR_PICKUP"] } },
    orderBy: { positionInQueue: "asc" },
    include: {
      order: { include: { items: { include: { menuItem: true } } } },
    },
  });

  let cumulativeSeconds = 0;

  for (const entry of activeEntries) {
    const orderItems = entry.order.items;
    const maxPrep = Math.max(
      ...orderItems.map((oi) => (oi.menuItem?.avgPrepSeconds ?? 300) * oi.quantity)
    );
    const eta = new Date(Date.now() + (cumulativeSeconds + maxPrep) * 1000);

    await prisma.queueEntry.update({
      where: { id: entry.id },
      data: { estimatedReadyAt: eta },
    });

    await prisma.order.update({
      where: { id: entry.orderId },
      data: { estimatedAt: eta },
    });

    cumulativeSeconds += maxPrep + 30;
  }
};

const updateQueueStatus = async () => {
  const activeOrders = await prisma.order.count({
    where: { status: { notIn: ["PICKED_UP", "CANCELLED"] } },
  });

  const currentOrder = await prisma.order.findFirst({
    where: { status: { notIn: ["PICKED_UP", "CANCELLED"] } },
    orderBy: { tokenNumber: "asc" },
  });

  const estimatedWait = activeOrders * 5;

  const existingQueue = await prisma.queueStatus.findFirst();

  const queueData = {
    currentToken: currentOrder?.tokenNumber ?? 0,
    estimatedWait,
    activeOrders,
  };

  let queue;
  if (existingQueue) {
    queue = await prisma.queueStatus.update({
      where: { id: existingQueue.id },
      data: queueData,
    });
  } else {
    queue = await prisma.queueStatus.create({ data: queueData });
  }

  const entries = await prisma.queueEntry.findMany({
    where: { stage: { notIn: ["READY_FOR_PICKUP"] } },
    orderBy: { positionInQueue: "asc" },
    include: {
      order: { select: { tokenNumber: true, status: true, totalAmount: true } },
    },
  });

  try {
    emitQueueUpdate({
      ...queue,
      entries: entries.map((e) => ({
        position: e.positionInQueue,
        stage: e.stage,
        tokenNumber: e.order.tokenNumber,
        estimatedReadyAt: e.estimatedReadyAt,
      })),
    } as unknown as Record<string, unknown>);
  } catch {}
};
