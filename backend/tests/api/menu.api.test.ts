import { describe, it, expect, beforeEach, vi } from "vitest";
import request from "supertest";
import jwt from "jsonwebtoken";

vi.mock("../../src/lib/prisma", async () => {
  const { createPrismaMock } = await import("../helpers/prisma-mock");
  return { default: createPrismaMock() };
});

import prisma from "../../src/lib/prisma";
import { createTestApp } from "../helpers/test-app";
import { JWT_SECRET } from "../../src/lib/config";
import { resetPrismaMock, type PrismaMock } from "../helpers/prisma-mock";

const prismaMock = prisma as unknown as PrismaMock;
const app = createTestApp();

const tokenFor = (role: string, id: string): string =>
  jwt.sign({ id, email: "cse24733206@matrusri.edu.in", role, name: "Test User" }, JWT_SECRET, {
    expiresIn: "1h",
  });

const dosa = {
  id: "m1",
  name: "Masala Dosa",
  description: "Crispy dosa",
  price: 40,
  category: "Tiffin",
  available: true,
  quantityAvailable: 12,
  avgPrepSeconds: 180,
};

describe("GET /api/menu", () => {
  beforeEach(() => resetPrismaMock(prismaMock));

  it("lists only available items grouped by category", async () => {
    prismaMock.menuItem.findMany.mockResolvedValue([dosa]);

    const res = await request(app).get("/api/menu");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: [dosa] });
    expect(prismaMock.menuItem.findMany).toHaveBeenCalledWith({
      where: { available: true },
      orderBy: { category: "asc" },
    });
  });

  it("returns an empty list rather than failing", async () => {
    const res = await request(app).get("/api/menu");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: [] });
  });

  it("GET /api/menu/:id returns a single item", async () => {
    prismaMock.menuItem.findUnique.mockResolvedValue(dosa);

    const res = await request(app).get("/api/menu/m1");

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ id: "m1", price: 40 });
  });

  it("GET /api/menu/:id → 404 when missing", async () => {
    prismaMock.menuItem.findUnique.mockResolvedValue(null);

    const res = await request(app).get("/api/menu/nope");

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ success: false, error: "Menu item not found" });
  });
});

describe("menu write routes", () => {
  beforeEach(() => resetPrismaMock(prismaMock));

  it("PUT /api/menu/:id without a token → 401", async () => {
    const res = await request(app).put("/api/menu/m1").send({ price: 50 });

    expect(res.status).toBe(401);
    expect(prismaMock.menuItem.update).not.toHaveBeenCalled();
  });

  it("PUT /api/menu/:id as kitchen staff updates the item", async () => {
    prismaMock.user.findUnique.mockResolvedValue({ id: "staff-1", role: "KITCHEN_STAFF" });
    prismaMock.menuItem.findUnique.mockResolvedValue(dosa);

    const res = await request(app)
      .put("/api/menu/m1")
      .set("Authorization", `Bearer ${tokenFor("KITCHEN_STAFF", "staff-1")}`)
      .send({ price: 55 });

    expect(res.status).toBe(200);
    expect(prismaMock.menuItem.update).toHaveBeenCalledWith({
      where: { id: "m1" },
      data: { price: 55 },
    });
  });

  it("DELETE /api/menu/:id as a student → 403", async () => {
    prismaMock.user.findUnique.mockResolvedValue({ id: "student-1", role: "STUDENT" });

    const res = await request(app)
      .delete("/api/menu/m1")
      .set("Authorization", `Bearer ${tokenFor("STUDENT", "student-1")}`);

    expect(res.status).toBe(403);
    expect(prismaMock.menuItem.update).not.toHaveBeenCalled();
  });

  it("DELETE /api/menu/:id soft-deletes by marking the item unavailable", async () => {
    prismaMock.user.findUnique.mockResolvedValue({ id: "staff-1", role: "KITCHEN_STAFF" });
    prismaMock.menuItem.findUnique.mockResolvedValue(dosa);

    const res = await request(app)
      .delete("/api/menu/m1")
      .set("Authorization", `Bearer ${tokenFor("KITCHEN_STAFF", "staff-1")}`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, message: "Item removed from menu" });
    expect(prismaMock.menuItem.update).toHaveBeenCalledWith({
      where: { id: "m1" },
      data: { available: false },
    });
    expect(prismaMock.menuItem.delete).not.toHaveBeenCalled();
  });
});
