import { describe, it, expect, beforeEach, vi } from "vitest";
import request from "supertest";

vi.mock("../../src/lib/prisma", async () => {
  const { createPrismaMock } = await import("../helpers/prisma-mock");
  return { default: createPrismaMock() };
});

import prisma from "../../src/lib/prisma";
import { createTestApp } from "../helpers/test-app";
import { resetPrismaMock, type PrismaMock } from "../helpers/prisma-mock";

const prismaMock = prisma as unknown as PrismaMock;
const app = createTestApp();

const queueRow = {
  id: "qs-1",
  currentToken: 12,
  estimatedWait: 45,
  activeOrders: 9,
};

describe("GET /api/queue", () => {
  beforeEach(() => resetPrismaMock(prismaMock));

  it("returns the live queue status without requiring auth", async () => {
    prismaMock.queueStatus.findFirst.mockResolvedValue(queueRow);

    const res = await request(app).get("/api/queue");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: queueRow });
    expect(prismaMock.queueStatus.create).not.toHaveBeenCalled();
  });

  it("bootstraps the queue row on the very first read", async () => {
    prismaMock.queueStatus.findFirst.mockResolvedValue(null);
    prismaMock.queueStatus.create.mockResolvedValue({
      id: "qs-1",
      currentToken: 0,
      estimatedWait: 0,
      activeOrders: 0,
    });

    const res = await request(app).get("/api/queue");

    expect(res.status).toBe(200);
    expect(prismaMock.queueStatus.create).toHaveBeenCalledWith({
      data: { currentToken: 0, estimatedWait: 0, activeOrders: 0 },
    });
    expect(res.body.data).toMatchObject({ currentToken: 0, activeOrders: 0 });
  });
});
