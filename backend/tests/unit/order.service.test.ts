import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("../../src/lib/prisma", async () => {
  const { createPrismaMock } = await import("../helpers/prisma-mock");
  return { default: createPrismaMock() };
});

import prisma from "../../src/lib/prisma";
import {
  createOrder,
  getOrderById,
  getOrderByToken,
  getUserOrders,
  getAllActiveOrders,
  updateOrderStatus,
  pickUpOrder,
  cancelOrder,
  collectOrderItem,
} from "../../src/services/order.service";
import { resetPrismaMock, type PrismaMock } from "../helpers/prisma-mock";
import { expectAppError } from "../helpers/expect-app-error";

const prismaMock = prisma as unknown as PrismaMock;

const student = { id: "student-1", role: "STUDENT" };
const staff = { id: "staff-1", role: "KITCHEN_STAFF" };

const menuItem = (id: string, price: number, avgPrepSeconds: number) => ({
  id,
  price,
  avgPrepSeconds,
});

const dataOf = (call: unknown[] | undefined) => (call?.[0] as { data: Record<string, unknown> }).data;

describe("createOrder — totals, stock and ETA", () => {
  beforeEach(() => {
    resetPrismaMock(prismaMock);
    prismaMock.menuItem.findMany.mockResolvedValue([menuItem("m1", 100, 120)]);
    prismaMock.$queryRaw.mockResolvedValue([{ quantity_available: 4 }]);
    prismaMock.queueEntry.count.mockResolvedValue(2);
  });

  it("rejects an empty order before opening a transaction", async () => {
    await expectAppError(createOrder("student-1", []), 400, "at least one item");
    await expectAppError(
      createOrder("student-1", undefined as unknown as []),
      400,
      "at least one item"
    );
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it("decrements stock atomically per item and refuses when stock is short", async () => {
    prismaMock.$queryRaw.mockResolvedValue([]);

    await expectAppError(
      createOrder("student-1", [{ menuItemId: "m1", quantity: 5 }]),
      400,
      "insufficient stock"
    );
    expect(prismaMock.order.create).not.toHaveBeenCalled();
  });

  it("computes the total from unit prices x quantities", async () => {
    prismaMock.menuItem.findMany.mockResolvedValue([
      menuItem("m1", 100, 120),
      menuItem("m2", 50, 60),
    ]);

    await createOrder("student-1", [
      { menuItemId: "m1", quantity: 2 },
      { menuItemId: "m2", quantity: 1 },
    ]);

    expect(dataOf(prismaMock.order.create.mock.calls[0])).toMatchObject({
      userId: "student-1",
      totalAmount: 250,
      paymentMethod: "cash",
      pickupSlot: "immediate",
    });
  });

  it("issues one conditional UPDATE per item with the requested quantity", async () => {
    prismaMock.menuItem.findMany.mockResolvedValue([
      menuItem("m1", 100, 120),
      menuItem("m2", 50, 60),
    ]);

    await createOrder("student-1", [
      { menuItemId: "m1", quantity: 2 },
      { menuItemId: "m2", quantity: 3 },
    ]);

    expect(prismaMock.$queryRaw).toHaveBeenCalledTimes(2);
    expect(prismaMock.$queryRaw).toHaveBeenCalledWith(expect.anything(), 2, "m1", 2);
    expect(prismaMock.$queryRaw).toHaveBeenCalledWith(expect.anything(), 3, "m2", 3);
  });

  it("seeds the queue entry after the existing active orders", async () => {
    await createOrder("student-1", [{ menuItemId: "m1", quantity: 1 }]);

    expect(prismaMock.queueEntry.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        orderId: "mock-id",
        stage: "WAITING",
        positionInQueue: 3,
        estimatedReadyAt: expect.any(Date),
      }),
    });
  });

  it("estimates completion from the slowest item's prep time when the kitchen is idle", async () => {
    prismaMock.menuItem.findMany.mockResolvedValue([
      menuItem("m1", 100, 120),
      menuItem("m2", 50, 60),
    ]);
    prismaMock.order.findMany.mockResolvedValue([]);
    prismaMock.order.count.mockResolvedValue(0);

    const before = Date.now();
    await createOrder("student-1", [
      { menuItemId: "m1", quantity: 2 }, // 240s
      { menuItemId: "m2", quantity: 1 }, // 60s
    ]);

    const estimatedAt = dataOf(prismaMock.order.create.mock.calls[0])
      .estimatedAt as Date;
    // max(120*2, 60*1) = 240s, no throughput discount, empty active queue
    expect(estimatedAt.getTime()).toBeGreaterThanOrEqual(before + 240_000 - 500);
    expect(estimatedAt.getTime()).toBeLessThanOrEqual(Date.now() + 240_000 + 500);
  });

  it("adds one minute of queue wait per active order", async () => {
    prismaMock.order.findMany.mockResolvedValue([]);
    prismaMock.order.count.mockResolvedValue(4); // 4 active orders

    const before = Date.now();
    await createOrder("student-1", [{ menuItemId: "m1", quantity: 1 }]); // 120s prep

    const estimatedAt = dataOf(prismaMock.order.create.mock.calls[0])
      .estimatedAt as Date;
    const deltaSeconds = (estimatedAt.getTime() - before) / 1000;
    expect(deltaSeconds).toBeGreaterThanOrEqual(120 + 240 - 5); // 120 prep + 4*60
    expect(deltaSeconds).toBeLessThanOrEqual(120 + 240 + 5);
  });

  it("discounts prep time when the recent throughput window is busy", async () => {
    prismaMock.order.findMany.mockResolvedValue(Array.from({ length: 6 }, () => ({})));
    prismaMock.order.count.mockResolvedValue(0);

    const before = Date.now();
    await createOrder("student-1", [{ menuItemId: "m1", quantity: 1 }]); // 120s prep

    // factor = 0.7 + 0.3 * (120 / max(120, 300)) = 0.82 → 98.4s
    const estimatedAt = dataOf(prismaMock.order.create.mock.calls[0])
      .estimatedAt as Date;
    const deltaSeconds = (estimatedAt.getTime() - before) / 1000;
    expect(deltaSeconds).toBeGreaterThanOrEqual(93);
    expect(deltaSeconds).toBeLessThanOrEqual(104);
  });

  it("never lets the ETA drop below one minute", async () => {
    prismaMock.menuItem.findMany.mockResolvedValue([menuItem("m1", 10, 10)]);
    prismaMock.order.findMany.mockResolvedValue([]);
    prismaMock.order.count.mockResolvedValue(0);

    await createOrder("student-1", [{ menuItemId: "m1", quantity: 1 }]);

    const estimatedAt = dataOf(prismaMock.order.create.mock.calls[0])
      .estimatedAt as Date;
    expect(estimatedAt.getTime()).toBeGreaterThanOrEqual(Date.now() + 59_000);
  });
});

describe("order token lookup (CAN-XXX)", () => {
  const orderRow = {
    id: "o1",
    userId: "student-1",
    tokenNumber: 123,
    status: "READY",
  };

  beforeEach(() => resetPrismaMock(prismaMock));

  it.each<[string, number]>([
    ["CAN-123", 123],
    ["can123", 123],
    ["123", 123],
    ["  CAN-123  ", 123],
  ])("parses %s as token number %i", async (input, expected) => {
    prismaMock.order.findFirst.mockResolvedValue(orderRow);

    await getOrderByToken(input, staff);

    expect(prismaMock.order.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { tokenNumber: expected } })
    );
  });

  it.each([["abc"], ["CAN-"], ["12.5"], ["CAN-0"], ["-5"]])(
    "rejects malformed token %s with 400",
    async (input) => {
      await expectAppError(getOrderByToken(input, staff), 400, "Token must be");
      expect(prismaMock.order.findFirst).not.toHaveBeenCalled();
    }
  );

  it("404s with the normalized token in the message", async () => {
    prismaMock.order.findFirst.mockResolvedValue(null);

    const err = await expectAppError(getOrderByToken("can-42", staff), 404);
    expect(err.message).toContain("CAN-42");
  });

  it("forbids a student from looking up someone else's token", async () => {
    prismaMock.order.findFirst.mockResolvedValue({ ...orderRow, userId: "someone-else" });

    await expectAppError(getOrderByToken("CAN-123", student), 403, "your own tokens");
  });

  it("allows a student to look up their own token", async () => {
    prismaMock.order.findFirst.mockResolvedValue(orderRow);

    const order = await getOrderByToken("CAN-123", student);
    expect(order.id).toBe("o1");
  });

  it("allows kitchen staff to look up any token", async () => {
    prismaMock.order.findFirst.mockResolvedValue({ ...orderRow, userId: "someone-else" });

    const order = await getOrderByToken("CAN-123", staff);
    expect(order.id).toBe("o1");
  });
});

describe("getOrderById / order listings", () => {
  beforeEach(() => resetPrismaMock(prismaMock));

  it("scopes a student to their own orders", async () => {
    prismaMock.order.findFirst.mockResolvedValue({ id: "o1", userId: "student-1" });

    await getOrderById("o1", student);

    const where = prismaMock.order.findFirst.mock.calls[0]?.[0]?.where;
    expect(where).toEqual({ id: "o1", userId: "student-1" });
  });

  it("lets staff open any order", async () => {
    prismaMock.order.findFirst.mockResolvedValue({ id: "o1", userId: "someone-else" });

    await getOrderById("o1", staff);

    const where = prismaMock.order.findFirst.mock.calls[0]?.[0]?.where;
    expect(where).toEqual({ id: "o1" });
    expect(where).not.toHaveProperty("userId");
  });

  it("404s when the order is not visible to the viewer", async () => {
    prismaMock.order.findFirst.mockResolvedValue(null);

    await expectAppError(getOrderById("o1", student), 404, "Order not found");
  });

  it("lists a user's orders newest first", async () => {
    prismaMock.order.findMany.mockResolvedValue([]);

    await getUserOrders("student-1");

    expect(prismaMock.order.findMany).toHaveBeenCalledWith({
      where: { userId: "student-1" },
      include: expect.anything(),
      orderBy: { createdAt: "desc" },
    });
  });

  it("excludes finished orders from the active board", async () => {
    prismaMock.order.findMany.mockResolvedValue([]);

    await getAllActiveOrders();

    expect(prismaMock.order.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { status: { notIn: ["PICKED_UP", "CANCELLED"] } },
        orderBy: { createdAt: "asc" },
      })
    );
  });
});

describe("updateOrderStatus — validation and queue stage mapping", () => {
  const orderRow = { id: "o1", userId: "student-1", status: "PENDING", tokenNumber: 5 };

  beforeEach(() => {
    resetPrismaMock(prismaMock);
    prismaMock.order.findUnique.mockResolvedValue(orderRow);
    prismaMock.order.update.mockResolvedValue({
      id: "o1",
      status: "PREPARING",
      queueEntry: { orderId: "o1" },
    });
  });

  it("rejects an unknown status", async () => {
    await expectAppError(updateOrderStatus("o1", "DELIVERED"), 400, "Invalid status");
    expect(prismaMock.order.findUnique).not.toHaveBeenCalled();
  });

  it("404s for a missing order", async () => {
    prismaMock.order.findUnique.mockResolvedValue(null);

    await expectAppError(updateOrderStatus("nope", "PREPARING"), 404, "Order not found");
  });

  it.each([
    ["PENDING", "WAITING"],
    ["CONFIRMED", "IN_KITCHEN"],
    ["PREPARING", "IN_KITCHEN"],
    ["READY", "READY_FOR_PICKUP"],
    ["PICKED_UP", "READY_FOR_PICKUP"],
    ["CANCELLED", "WAITING"],
  ])("maps %s to queue stage %s", async (status, stage) => {
    prismaMock.order.update.mockResolvedValue({
      id: "o1",
      status,
      queueEntry: { orderId: "o1" },
    });

    await updateOrderStatus("o1", status);

    expect(prismaMock.order.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "o1" }, data: { status } })
    );
    expect(prismaMock.queueEntry.update).toHaveBeenCalledWith({
      where: { orderId: "o1" },
      data: { stage, enteredStageAt: expect.any(Date) },
    });
  });

  it("skips the queue update when the order has no queue entry", async () => {
    prismaMock.order.update.mockResolvedValue({ id: "o1", status: "PREPARING" });

    await updateOrderStatus("o1", "PREPARING");

    expect(prismaMock.queueEntry.update).not.toHaveBeenCalled();
  });

  it("renumbers the queue and cascades ETAs when an order is picked up", async () => {
    prismaMock.order.update.mockResolvedValue({
      id: "o1",
      status: "PICKED_UP",
      queueEntry: { orderId: "o1" },
    });
    prismaMock.queueEntry.findMany.mockResolvedValue([
      {
        id: "q1",
        orderId: "o1",
        positionInQueue: 3,
        order: {
          tokenNumber: 1,
          status: "READY",
          totalAmount: 100,
          items: [{ quantity: 1, menuItem: { avgPrepSeconds: 60 } }],
        },
      },
      {
        id: "q2",
        orderId: "o2",
        positionInQueue: 1,
        order: {
          tokenNumber: 2,
          status: "PREPARING",
          totalAmount: 200,
          items: [{ quantity: 2, menuItem: { avgPrepSeconds: 120 } }],
        },
      },
    ]);

    const before = Date.now();
    await updateOrderStatus("o1", "PICKED_UP");

    const positions = prismaMock.queueEntry.update.mock.calls
      .map((call) => call[0]?.data as Record<string, unknown>)
      .filter((data) => data?.positionInQueue !== undefined);
    expect(positions).toEqual([
      { positionInQueue: 1 },
      { positionInQueue: 2 },
    ]);

    const etas = prismaMock.queueEntry.update.mock.calls
      .map((call) => call[0]?.data as { estimatedReadyAt?: Date })
      .filter((data) => data?.estimatedReadyAt);
    expect(etas).toHaveLength(2);
    const [firstEta, secondEta] = etas as { estimatedReadyAt: Date }[];
    // entry 1: 60s prep, entry 2: waits 60+30s then 240s of prep
    expect(firstEta!.estimatedReadyAt.getTime() - before).toBeGreaterThanOrEqual(59_000);
    expect(secondEta!.estimatedReadyAt.getTime() - before).toBeGreaterThanOrEqual(325_000);
    expect(secondEta!.estimatedReadyAt.getTime()).toBeGreaterThan(
      firstEta!.estimatedReadyAt.getTime()
    );
  });
});

describe("pickUpOrder", () => {
  const readyOrder = { id: "o1", userId: "student-1", status: "READY" };

  beforeEach(() => {
    resetPrismaMock(prismaMock);
    prismaMock.order.findUnique.mockResolvedValue(readyOrder);
    prismaMock.order.update.mockResolvedValue({
      id: "o1",
      status: "PICKED_UP",
      queueEntry: { orderId: "o1" },
    });
  });

  it("404s for a missing order", async () => {
    prismaMock.order.findUnique.mockResolvedValue(null);
    await expectAppError(pickUpOrder("nope", "student-1", "STUDENT"), 404, "Order not found");
  });

  it("blocks a student from picking up someone else's order", async () => {
    await expectAppError(
      pickUpOrder("o1", "other-student", "STUDENT"),
      403,
      "your own order"
    );
    expect(prismaMock.order.update).not.toHaveBeenCalled();
  });

  it("only allows pickup once the order is READY", async () => {
    prismaMock.order.findUnique.mockResolvedValue({ ...readyOrder, status: "PREPARING" });

    await expectAppError(pickUpOrder("o1", "student-1", "STUDENT"), 400, "not ready for pickup");
    expect(prismaMock.order.update).not.toHaveBeenCalled();
  });

  it("lets staff pick up any ready order and moves it to the pickup stage", async () => {
    prismaMock.order.findUnique.mockResolvedValue({ ...readyOrder, userId: "someone-else" });

    await pickUpOrder("o1", "staff-1", "KITCHEN_STAFF");

    expect(prismaMock.order.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "o1" }, data: { status: "PICKED_UP" } })
    );
    expect(prismaMock.queueEntry.update).toHaveBeenCalledWith({
      where: { orderId: "o1" },
      data: { stage: "READY_FOR_PICKUP", enteredStageAt: expect.any(Date) },
    });
  });
});

describe("cancelOrder — stock restoration", () => {
  const pendingOrder = { id: "o1", userId: "student-1", status: "PENDING" };

  beforeEach(() => {
    resetPrismaMock(prismaMock);
    prismaMock.order.findUnique.mockResolvedValue(pendingOrder);
    prismaMock.order.update.mockResolvedValue({
      id: "o1",
      status: "CANCELLED",
      queueEntry: { orderId: "o1" },
    });
    prismaMock.orderItem.findMany.mockResolvedValue([
      { orderId: "o1", menuItemId: "m1", quantity: 2 },
      { orderId: "o1", menuItemId: "m2", quantity: 1 },
    ]);
  });

  it("only the owner can cancel", async () => {
    await expectAppError(cancelOrder("o1", "someone-else"), 403, "Not authorized");
    expect(prismaMock.order.update).not.toHaveBeenCalled();
  });

  it("only PENDING orders can be cancelled", async () => {
    prismaMock.order.findUnique.mockResolvedValue({ ...pendingOrder, status: "READY" });

    await expectAppError(cancelOrder("o1", "student-1"), 400, "Only pending orders");
    expect(prismaMock.order.update).not.toHaveBeenCalled();
  });

  it("returns every ordered item to stock and clears the queue entry", async () => {
    await cancelOrder("o1", "student-1");

    expect(prismaMock.menuItem.update).toHaveBeenCalledTimes(2);
    expect(prismaMock.menuItem.update).toHaveBeenCalledWith({
      where: { id: "m1" },
      data: { quantityAvailable: { increment: 2 } },
    });
    expect(prismaMock.menuItem.update).toHaveBeenCalledWith({
      where: { id: "m2" },
      data: { quantityAvailable: { increment: 1 } },
    });
    expect(prismaMock.order.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: "CANCELLED" } })
    );
    expect(prismaMock.queueEntry.delete).toHaveBeenCalledWith({
      where: { orderId: "o1" },
    });
  });
});

describe("collectOrderItem — partial pickup", () => {
  const readyOrder = { id: "o1", userId: "student-1", status: "READY" };

  beforeEach(() => {
    resetPrismaMock(prismaMock);
    prismaMock.order.findUnique.mockResolvedValue(readyOrder);
    prismaMock.orderItem.findFirst.mockResolvedValue({
      id: "oi1",
      orderId: "o1",
      collected: false,
    });
  });

  it("requires a READY order", async () => {
    prismaMock.order.findUnique.mockResolvedValue({ ...readyOrder, status: "PREPARING" });

    await expectAppError(
      collectOrderItem("o1", "oi1", "student-1", "STUDENT"),
      400,
      "not ready for pickup"
    );
  });

  it("rejects an item that belongs to another order", async () => {
    prismaMock.orderItem.findFirst.mockResolvedValue(null);

    await expectAppError(
      collectOrderItem("o1", "oi-other", "student-1", "STUDENT"),
      404,
      "Order item not found"
    );
  });

  it("rejects double collection", async () => {
    prismaMock.orderItem.findFirst.mockResolvedValue({
      id: "oi1",
      orderId: "o1",
      collected: true,
    });

    await expectAppError(
      collectOrderItem("o1", "oi1", "student-1", "STUDENT"),
      400,
      "already collected"
    );
    expect(prismaMock.orderItem.update).not.toHaveBeenCalled();
  });

  it("keeps the order open while items remain", async () => {
    prismaMock.orderItem.findMany.mockResolvedValue([{ id: "oi1", collected: false }]);

    await collectOrderItem("o1", "oi1", "student-1", "STUDENT");

    expect(prismaMock.orderItem.update).toHaveBeenCalledWith({
      where: { id: "oi1" },
      data: { collected: true },
    });
    expect(prismaMock.order.update).not.toHaveBeenCalled();
  });

  it("marks the order PICKED_UP once the last item is collected", async () => {
    prismaMock.orderItem.findMany.mockResolvedValue([{ id: "oi1", collected: true }]);

    await collectOrderItem("o1", "oi1", "student-1", "STUDENT");

    expect(prismaMock.order.update).toHaveBeenCalledWith({
      where: { id: "o1" },
      data: { status: "PICKED_UP" },
    });
  });
});
