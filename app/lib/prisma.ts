import { PrismaClient } from '../generated/prisma/client'
import { PrismaNeon } from '@prisma/adapter-neon'
import { neonConfig } from '@neondatabase/serverless'
import ws from 'ws'

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient }

function createClient(): PrismaClient {
  const dbUrl = process.env.DATABASE_URL ?? 'file:./dev.db'

  if (dbUrl.startsWith('file:')) {
    // Local dev only — dynamic require keeps better-sqlite3 out of the Vercel bundle.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { PrismaBetterSqlite3 } = require('@prisma/adapter-better-sqlite3')
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const path = require('path') as typeof import('path')
    const dbPath = dbUrl.replace('file:', '')
    const absolutePath = path.isAbsolute(dbPath)
      ? dbPath
      : path.resolve(process.cwd(), dbPath)
    return new PrismaClient({ adapter: new PrismaBetterSqlite3({ url: absolutePath }) })
  }

  // Production (Vercel + Neon) — statically imported, always bundled.
  // PrismaNeon v7 takes PoolConfig; creates the pool internally.
  // Concurrent queries are async HTTP requests — no write serialization.
  neonConfig.webSocketConstructor = ws
  return new PrismaClient({ adapter: new PrismaNeon({ connectionString: dbUrl }) })
}

export const prisma = globalForPrisma.prisma ?? createClient()

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma
