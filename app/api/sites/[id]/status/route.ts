import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '../../../../lib/prisma'
import { getProgress } from '../../../../../lib/progress-store'

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const site = await prisma.site.findUnique({
    where: { id },
    include: {
      crawlRuns: {
        orderBy: { startedAt: 'desc' },
        take: 1,
      },
    },
  })

  if (!site) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const run = site.crawlRuns[0]
  const progress = run ? getProgress(run.id) : null

  return NextResponse.json({
    siteId: id,
    status: run?.status ?? 'pending',
    stage: run?.stage ?? null,
    error: run?.error ?? null,
    startedAt: run?.startedAt,
    finishedAt: run?.finishedAt,
    progress: progress ? {
      discoveredUrls: progress.discoveredUrls,
      extractedPages: progress.extractedPages,
      summarizing: progress.summarizing,
      summarized: progress.summarized,
      cached: progress.cached,
    } : null,
  })
}
