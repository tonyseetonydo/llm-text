import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Prevent Next.js from bundling native addons — they're required at runtime
  // from node_modules instead. better-sqlite3 is only used in local dev
  // (DATABASE_URL=file:...) and is never executed on Vercel (Postgres URL).
  serverExternalPackages: ["better-sqlite3", "@prisma/adapter-better-sqlite3"],
};

export default nextConfig;
