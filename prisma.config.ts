import { config } from "dotenv";

// Next.js loads .env.local; dotenv/config only loads .env.
// Load both so prisma CLI picks up the right DATABASE_URL.
config({ path: ".env.local", override: false });
config({ path: ".env", override: false });

import { defineConfig } from "prisma/config";

const dbUrl = process.env.DATABASE_URL ?? "file:./dev.db";
const isPostgres =
  dbUrl.startsWith("postgresql://") || dbUrl.startsWith("postgres://");

export default defineConfig({
  schema: isPostgres ? "prisma/schema.pg.prisma" : "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: dbUrl,
  },
});
