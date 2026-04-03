import { NextResponse } from 'next/server'
import { prisma } from '../../lib/prisma'
import { runRefresh } from '../../../lib/monitor/refresh'

// Vercel cron: called daily via vercel.json config
export async function GET() {
  const sites = await prisma.site.findMany({ where: { monitoring: true } })

  const results = await Promise.allSettled(
    sites.map(async site => {
      const run = await prisma.crawlRun.create({
        data: { siteId: site.id, status: 'running' },
      })
      await runRefresh(site.id, run.id)
      return site.id
    })
  )

  const succeeded = results.filter(r => r.status === 'fulfilled').length
  const failed = results.filter(r => r.status === 'rejected').length

  return NextResponse.json({ refreshed: succeeded, failed, total: sites.length })
}
