import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("../../src/lib/prisma", async () => {
  const { createPrismaMock } = await import("../helpers/prisma-mock");
  return { default: createPrismaMock() };
});

import prisma from "../../src/lib/prisma";
import {
  createRequest,
  approveRequest,
  rejectRequest,
} from "../../src/services/stock-request.service";
import { resetPrismaMock, type PrismaMock } from "../helpers/prisma-mock";
import { expectAppError } from "../helpers/expect-app-error";

const prismaMock = prisma as unknown as PrismaMock;

const pendingRequest = {
  id: "sr-1",
  menuItemId: "m1",
  requestedBy: "staff-1",
  quantity: 12,
  status: "PENDING",
};

describe("stock-request.service.createRequest", () => {
  beforeEach(() => resetPrismaMock(prismaMock));

  it("404s for an unknown menu item", async () => {
    prismaMock.menuItem.findUnique.mockResolvedValue(null);

    await expectAppError(createRequest("nope", "staff-1", 5), 404, "Menu item not found");
    expect(prismaMock.stockRequest.create).not.toHaveBeenCalled();
  });

  it("creates the request for an existing item", async () => {
    prismaMock.menuItem.findUnique.mockResolvedValue({ id: "m1", name: "Dosa" });

    await createRequest("m1", "staff-1", 5, "Running low");

    expect(prismaMock.stockRequest.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          menuItemId: "m1",
          requestedBy: "staff-1",
          quantity: 5,
          reason: "Running low",
        },
      })
    );
  });
});

describe("stock-request.service.approveRequest", () => {
  beforeEach(() => {
    resetPrismaMock(prismaMock);
    prismaMock.stockRequest.findUnique.mockResolvedValue(pendingRequest);
  });

  it("404s for an unknown request", async () => {
    prismaMock.stockRequest.findUnique.mockResolvedValue(null);

    await expectAppError(approveRequest("nope", "manager-1"), 404, "not found");
  });

  it("refuses to review a request twice", async () => {
    prismaMock.stockRequest.findUnique.mockResolvedValue({
      ...pendingRequest,
      status: "APPROVED",
    });

    await expectAppError(approveRequest("sr-1", "manager-1"), 400, "already been reviewed");
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it("restores stock and records the reviewer in one transaction", async () => {
    prismaMock.stockRequest.update.mockResolvedValue({ id: "sr-1", status: "APPROVED" });

    await approveRequest("sr-1", "manager-1");

    expect(prismaMock.menuItem.update).toHaveBeenCalledWith({
      where: { id: "m1" },
      data: { quantityAvailable: { increment: 12 } },
    });
    expect(prismaMock.stockRequest.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "sr-1" },
        data: expect.objectContaining({
          status: "APPROVED",
          reviewedBy: "manager-1",
          reviewedAt: expect.any(Date),
        }),
      })
    );
  });
});

describe("stock-request.service.rejectRequest", () => {
  beforeEach(() => {
    resetPrismaMock(prismaMock);
    prismaMock.stockRequest.findUnique.mockResolvedValue(pendingRequest);
  });

  it("refuses to review a request twice", async () => {
    prismaMock.stockRequest.findUnique.mockResolvedValue({
      ...pendingRequest,
      status: "REJECTED",
    });

    await expectAppError(rejectRequest("sr-1", "manager-1"), 400, "already been reviewed");
    expect(prismaMock.stockRequest.update).not.toHaveBeenCalled();
  });

  it("marks the request REJECTED without touching stock", async () => {
    await rejectRequest("sr-1", "manager-1");

    expect(prismaMock.menuItem.update).not.toHaveBeenCalled();
    expect(prismaMock.stockRequest.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "sr-1" },
        data: expect.objectContaining({
          status: "REJECTED",
          reviewedBy: "manager-1",
          reviewedAt: expect.any(Date),
        }),
      })
    );
  });
});
