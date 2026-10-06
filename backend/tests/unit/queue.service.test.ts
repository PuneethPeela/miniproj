import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("../../src/lib/prisma", async () => {
  const { createPrismaMock } = await import("../helpers/prisma-mock");
  return { default: createPrismaMock() };
});

import prisma from "../../src/lib/prisma";
import { getQueueStatus, updateQueue } from "../../src/services/queue.service";
import { resetPrismaMock, type PrismaMock } from "../helpers/prisma-mock";

const prismaMock = prisma as unknown as PrismaMock;

const existingQueue = {
  id: "qs-1",
  currentToken: 7,
  estimatedWait: 35,
  activeOrders: 7,
};

describe("queue.service.getQueueStatus", () => {
  beforeEach(() => resetPrismaMock(prismaMock));

  it("returns the existing row without creating one", async () => {
    prismaMock.queueStatus.findFirst.mockResolvedValue(existingQueue);

    const queue = await getQueueStatus();

    expect(queue).toEqual(existingQueue);
    expect(prismaMock.queueStatus.create).not.toHaveBeenCalled();
  });

  it("bootstraps an empty queue on first read", async () => {
    prismaMock.queueStatus.findFirst.mockResolvedValue(null);
    prismaMock.queueStatus.create.mockResolvedValue({
      id: "qs-1",
      currentToken: 0,
      estimatedWait: 0,
      activeOrders: 0,
    });

    const queue = await getQueueStatus();

    expect(prismaMock.queueStatus.create).toHaveBeenCalledWith({
      data: { currentToken: 0, estimatedWait: 0, activeOrders: 0 },
    });
    expect(queue).toMatchObject({ currentToken: 0, activeOrders: 0 });
  });
});

describe("queue.service.updateQueue", () => {
  beforeEach(() => resetPrismaMock(prismaMock));

  it("derives the current token, active orders and 5-minute-per-order wait", async () => {
    prismaMock.order.count.mockResolvedValue(3);
    prismaMock.order.findFirst.mockResolvedValue({ tokenNumber: 42 });
    prismaMock.queueStatus.findFirst.mockResolvedValue(existingQueue);

    const queue = await updateQueue();

    expect(prismaMock.order.findFirst).toHaveBeenCalledWith({
      where: { status: { notIn: ["PICKED_UP", "CANCELLED"] } },
      orderBy: { tokenNumber: "asc" },
    });
    expect(prismaMock.queueStatus.update).toHaveBeenCalledWith({
      where: { id: "qs-1" },
      data: { currentToken: 42, estimatedWait: 15, activeOrders: 3 },
    });
    expect(queue).toMatchObject({ currentToken: 42, estimatedWait: 15, activeOrders: 3 });
  });

  it("reports an idle canteen as zero wait and zero token", async () => {
    prismaMock.order.count.mockResolvedValue(0);
    prismaMock.order.findFirst.mockResolvedValue(null);
    prismaMock.queueStatus.findFirst.mockResolvedValue(existingQueue);

    await updateQueue();

    expect(prismaMock.queueStatus.update).toHaveBeenCalledWith({
      where: { id: "qs-1" },
      data: { currentToken: 0, estimatedWait: 0, activeOrders: 0 },
    });
  });

  it("creates the queue row when none exists yet", async () => {
    prismaMock.order.count.mockResolvedValue(2);
    prismaMock.order.findFirst.mockResolvedValue({ tokenNumber: 9 });
    prismaMock.queueStatus.findFirst.mockResolvedValue(null);

    const queue = await updateQueue();

    expect(prismaMock.queueStatus.create).toHaveBeenCalledWith({
      data: { currentToken: 9, estimatedWait: 10, activeOrders: 2 },
    });
    expect(prismaMock.queueStatus.update).not.toHaveBeenCalled();
    expect(queue).toMatchObject({ currentToken: 9 });
  });

  it("still returns the fresh queue when Socket.io is not initialized", async () => {
    prismaMock.order.count.mockResolvedValue(1);
    prismaMock.order.findFirst.mockResolvedValue({ tokenNumber: 3 });
    prismaMock.queueStatus.findFirst.mockResolvedValue(existingQueue);

    await expect(updateQueue()).resolves.toMatchObject({
      currentToken: 3,
      estimatedWait: 5,
    });
  });
});
