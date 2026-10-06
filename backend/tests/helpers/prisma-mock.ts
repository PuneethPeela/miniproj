import { vi } from "vitest";

/**
 * A plain, deeply-stubbed stand-in for the Prisma client.
 *
 * Every test that (transitively) imports `src/lib/prisma` mocks it with:
 *
 *   vi.mock("../../src/lib/prisma", async () => {
 *     const { createPrismaMock } = await import("../helpers/prisma-mock");
 *     return { default: createPrismaMock() };
 *   });
 *   import prisma from "../../src/lib/prisma";
 *   const prismaMock = prisma as unknown as PrismaMock;
 *
 * so no test can ever open a connection to the real database.
 */

type AnyMock = ReturnType<typeof vi.fn>;

export const PRISMA_MODELS = [
  "user",
  "order",
  "orderItem",
  "menuItem",
  "queueEntry",
  "queueStatus",
  "stockRequest",
] as const;

export type PrismaModelName = (typeof PRISMA_MODELS)[number];

export interface PrismaModelMock {
  findUnique: AnyMock;
  findFirst: AnyMock;
  findMany: AnyMock;
  create: AnyMock;
  createMany: AnyMock;
  update: AnyMock;
  delete: AnyMock;
  deleteMany: AnyMock;
  count: AnyMock;
  upsert: AnyMock;
}

export type PrismaMock = Record<PrismaModelName, PrismaModelMock> & {
  $queryRaw: AnyMock;
  $executeRaw: AnyMock;
  $transaction: AnyMock;
  $disconnect: AnyMock;
};

type DataArgs = { data?: Record<string, unknown> };

const echoData = async (args?: DataArgs): Promise<Record<string, unknown>> => ({
  id: "mock-id",
  ...(args?.data ?? {}),
});

const makeModel = (): PrismaModelMock => ({
  findUnique: vi.fn(),
  findFirst: vi.fn(),
  findMany: vi.fn(),
  create: vi.fn(),
  createMany: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
  deleteMany: vi.fn(),
  count: vi.fn(),
  upsert: vi.fn(),
});

const applyModelDefaults = (model: PrismaModelMock): void => {
  model.findUnique.mockResolvedValue(null);
  model.findFirst.mockResolvedValue(null);
  model.findMany.mockResolvedValue([]);
  model.count.mockResolvedValue(0);
  model.create.mockImplementation(echoData);
  model.update.mockImplementation(echoData);
  model.delete.mockResolvedValue({ id: "mock-id" });
  model.deleteMany.mockResolvedValue({ count: 0 });
  model.upsert.mockImplementation(async (args?: { create?: Record<string, unknown> }) => ({
    id: "mock-id",
    ...(args?.create ?? {}),
  }));
};

/** Clears every call/implementation and reinstalls the neutral defaults. */
export const resetPrismaMock = (mock: PrismaMock): void => {
  for (const name of PRISMA_MODELS) {
    const model = mock[name];
    for (const key of Object.keys(model) as (keyof PrismaModelMock)[]) {
      model[key].mockReset();
    }
    applyModelDefaults(model);
  }

  mock.$queryRaw.mockReset();
  mock.$queryRaw.mockResolvedValue([{ quantity_available: 1 }]);
  mock.$executeRaw.mockReset();
  mock.$executeRaw.mockResolvedValue(1);
  mock.$transaction.mockReset();
  mock.$transaction.mockImplementation(async (fn: (tx: PrismaMock) => unknown) => fn(mock));
  mock.$disconnect.mockReset();
  mock.$disconnect.mockResolvedValue(undefined);
};

export const createPrismaMock = (): PrismaMock => {
  const mock = Object.fromEntries(
    PRISMA_MODELS.map((name) => [name, makeModel()])
  ) as Record<PrismaModelName, PrismaModelMock>;

  Object.assign(mock, {
    $queryRaw: vi.fn(),
    $executeRaw: vi.fn(),
    $transaction: vi.fn(),
    $disconnect: vi.fn(),
  });

  resetPrismaMock(mock as PrismaMock);
  return mock as PrismaMock;
};
