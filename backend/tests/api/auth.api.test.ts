import { describe, it, expect, beforeEach, vi } from "vitest";
import request from "supertest";
import crypto from "crypto";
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

const COLLEGE_EMAIL = "cse24733206@matrusri.edu.in";

const hashFor = (password: string): string => {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
};

const signToken = (payload: Record<string, unknown>): string =>
  jwt.sign(payload, JWT_SECRET, { expiresIn: "1h" });

const bearer = (payload: Record<string, unknown>) => `Bearer ${signToken(payload)}`;

const dbUser = {
  id: "student-1",
  name: "Test Student",
  email: COLLEGE_EMAIL,
  rollNumber: "206",
  role: "STUDENT",
  provider: "local",
  profileComplete: true,
  passwordHash: hashFor("super-secret-1"),
};

describe("POST /api/auth/register", () => {
  beforeEach(() => resetPrismaMock(prismaMock));

  it("rejects a non-matrusri email with 403", async () => {
    const res = await request(app).post("/api/auth/register").send({
      name: "Test Student",
      email: "someone@gmail.com",
      password: "super-secret-1",
      role: "STUDENT",
      rollNumber: "206",
    });

    expect(res.status).toBe(403);
    expect(res.body).toEqual({
      success: false,
      error: expect.stringContaining("@matrusri.edu.in"),
    });
    expect(prismaMock.user.findUnique).not.toHaveBeenCalled();
    expect(prismaMock.user.create).not.toHaveBeenCalled();
  });

  it("rejects a roll number that does not match the email", async () => {
    const res = await request(app).post("/api/auth/register").send({
      name: "Test Student",
      email: COLLEGE_EMAIL,
      password: "super-secret-1",
      role: "STUDENT",
      rollNumber: "999",
    });

    expect(res.status).toBe(400);
    expect(res.body.error).toContain("Roll number does not match");
  });

  it("rejects a missing required field before the service runs", async () => {
    const res = await request(app).post("/api/auth/register").send({
      name: "Test Student",
      email: COLLEGE_EMAIL,
      password: "super-secret-1",
      role: "STUDENT",
    });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe("Roll number is required");
    expect(prismaMock.user.create).not.toHaveBeenCalled();
  });

  it("registers a college account and returns a token", async () => {
    prismaMock.user.findUnique.mockResolvedValue(null);
    prismaMock.user.create.mockImplementation(async (args?: { data?: Record<string, unknown> }) => ({
      id: "student-1",
      ...args?.data,
    }));

    const res = await request(app).post("/api/auth/register").send({
      name: "Test Student",
      email: COLLEGE_EMAIL,
      password: "super-secret-1",
      role: "STUDENT",
      rollNumber: "206",
    });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.user).toMatchObject({
      id: "student-1",
      email: COLLEGE_EMAIL,
      role: "STUDENT",
    });
    expect(res.body.data.token).toEqual(expect.any(String));
    expect(
      jwt.verify(res.body.data.token, JWT_SECRET) as jwt.JwtPayload
    ).toMatchObject({ id: "student-1", email: COLLEGE_EMAIL });
    expect(prismaMock.user.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ email: COLLEGE_EMAIL, rollNumber: "206" }),
      })
    );
  });
});

describe("POST /api/auth/login", () => {
  beforeEach(() => resetPrismaMock(prismaMock));

  it("rejects a bad password with 401 and no token", async () => {
    prismaMock.user.findUnique.mockResolvedValue(dbUser);

    const res = await request(app).post("/api/auth/login").send({
      email: COLLEGE_EMAIL,
      password: "wrong-password",
    });

    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
    expect(res.body.error).toContain("Incorrect password");
    expect(res.body.data).toBeUndefined();
  });

  it("rejects an unknown account with 401", async () => {
    prismaMock.user.findUnique.mockResolvedValue(null);

    const res = await request(app).post("/api/auth/login").send({
      email: COLLEGE_EMAIL,
      password: "super-secret-1",
    });

    expect(res.status).toBe(401);
    expect(res.body.error).toContain("No account found");
  });

  it("rejects a non-college email with 403", async () => {
    const res = await request(app).post("/api/auth/login").send({
      email: "someone@gmail.com",
      password: "super-secret-1",
    });

    expect(res.status).toBe(403);
    expect(res.body.error).toContain("college email");
    expect(prismaMock.user.findUnique).not.toHaveBeenCalled();
  });

  it("signs in with correct credentials", async () => {
    prismaMock.user.findUnique.mockResolvedValue(dbUser);

    const res = await request(app).post("/api/auth/login").send({
      email: COLLEGE_EMAIL,
      password: "super-secret-1",
    });

    expect(res.status).toBe(200);
    expect(res.body.data.user).toMatchObject({ id: "student-1", role: "STUDENT" });
    expect(
      jwt.verify(res.body.data.token, JWT_SECRET) as jwt.JwtPayload
    ).toMatchObject({ id: "student-1" });
  });
});

describe("role-protected routes", () => {
  beforeEach(() => resetPrismaMock(prismaMock));

  it("GET /api/auth/profile without a token → 401", async () => {
    const res = await request(app).get("/api/auth/profile");

    expect(res.status).toBe(401);
    expect(res.body).toEqual({ success: false, error: "No token provided" });
  });

  it("GET /api/auth/profile with an expired token → 401", async () => {
    const expired = jwt.sign(
      { id: "student-1", email: COLLEGE_EMAIL, role: "STUDENT", name: "Test Student" },
      JWT_SECRET,
      { expiresIn: -3600 }
    );

    const res = await request(app)
      .get("/api/auth/profile")
      .set("Authorization", `Bearer ${expired}`);

    expect(res.status).toBe(401);
    expect(res.body.error).toBe("Invalid token");
  });

  it("POST /api/menu without a token → 401", async () => {
    const res = await request(app)
      .post("/api/menu")
      .send({ name: "Dosa", price: 40, category: "Tiffin" });

    expect(res.status).toBe(401);
    expect(res.body.error).toBe("No token provided");
    expect(prismaMock.menuItem.create).not.toHaveBeenCalled();
  });

  it("POST /api/menu as a student → 403", async () => {
    prismaMock.user.findUnique.mockResolvedValue(dbUser);

    const res = await request(app)
      .post("/api/menu")
      .set("Authorization", bearer({
        id: "student-1",
        email: COLLEGE_EMAIL,
        role: "STUDENT",
        name: "Test Student",
      }))
      .send({ name: "Dosa", price: 40, category: "Tiffin" });

    expect(res.status).toBe(403);
    expect(res.body.error).toBe("Not authorized");
    expect(prismaMock.menuItem.create).not.toHaveBeenCalled();
  });

  it("POST /api/menu as kitchen staff → 201", async () => {
    prismaMock.user.findUnique.mockResolvedValue({ ...dbUser, role: "KITCHEN_STAFF" });

    const res = await request(app)
      .post("/api/menu")
      .set("Authorization", bearer({
        id: "student-1",
        email: COLLEGE_EMAIL,
        role: "KITCHEN_STAFF",
        name: "Kitchen Staff",
      }))
      .send({ name: "Dosa", price: 40, category: "Tiffin" });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toMatchObject({ name: "Dosa", price: 40 });
    expect(prismaMock.menuItem.create).toHaveBeenCalledWith({
      data: { name: "Dosa", price: 40, category: "Tiffin" },
    });
  });

  it("GET /api/orders/active/all as a student → 403", async () => {
    prismaMock.user.findUnique.mockResolvedValue(dbUser);

    const res = await request(app)
      .get("/api/orders/active/all")
      .set("Authorization", bearer({
        id: "student-1",
        email: COLLEGE_EMAIL,
        role: "STUDENT",
        name: "Test Student",
      }));

    expect(res.status).toBe(403);
    expect(res.body.error).toBe("Not authorized");
    expect(prismaMock.order.findMany).not.toHaveBeenCalled();
  });

  it("GET /api/orders/active/all as kitchen staff → 200", async () => {
    prismaMock.user.findUnique.mockResolvedValue({ ...dbUser, role: "KITCHEN_STAFF" });
    prismaMock.order.findMany.mockResolvedValue([]);

    const res = await request(app)
      .get("/api/orders/active/all")
      .set("Authorization", bearer({
        id: "staff-1",
        email: COLLEGE_EMAIL,
        role: "KITCHEN_STAFF",
        name: "Kitchen Staff",
      }));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: [] });
  });
});
