import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    exclude: ["node_modules/**", "dist/**"],
    // Tests never see the real backend/.env: Prisma is mocked everywhere and
    // DATABASE_URL is pointed at a non-existent local database as a safety net
    // so an unmocked query can never reach the production Neon instance.
    env: {
      NODE_ENV: "test",
      JWT_SECRET: "vitest-only-jwt-secret",
      DATABASE_URL:
        "postgresql://postgres:postgres@127.0.0.1:1/smart_canteen_tests?sslmode=disable",
    },
    clearMocks: true,
  },
});
