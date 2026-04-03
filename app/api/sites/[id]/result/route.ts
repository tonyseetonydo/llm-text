import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '../../../../lib/prisma'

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
        include: { pageSnapshots: true },
      },
    },
  })

  if (!site) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const snapshots = site.crawlRuns[0]?.pageSnapshots ?? []

  const pages = snapshots.map(p => ({
    url: p.url,
    title: p.title,
    h1: p.h1,
    section: p.section,
    included: p.included,
    includeReasons: JSON.parse(p.includeReasons),
    excludeReasons: JSON.parse(p.excludeReasons),
  }))

  return NextResponse.json({
    id,
    url: site.url,
    name: site.name,
    markdown: site.markdown,
    summary: site.summary,
    pages,
    monitoring: site.monitoring,
  })
}
