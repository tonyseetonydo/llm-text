import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '../../../../lib/prisma'
import { runRefresh } from '../../../../../lib/monitor/refresh'

export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params

  const site = await prisma.site.findUnique({ where: { id } })
  if (!site) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const crawlRun = await prisma.crawlRun.create({
    data: { siteId: id, status: 'running' },
  })

  // Run refresh in background
  ;(async () => {
    try {
      await runRefresh(id, crawlRun.id)
    } catch (err) {
      await prisma.crawlRun.update({
        where: { id: crawlRun.id },
        data: { status: 'error', finishedAt: new Date(), error: String(err) },
      })
    }
  })()

  return NextResponse.json({ crawlRunId: crawlRun.id, status: 'running' })
}

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const body = await req.json()
  const { monitoring } = body

  await prisma.site.update({
    where: { id },
    data: { monitoring: Boolean(monitoring) },
  })

  return NextResponse.json({ monitoring: Boolean(monitoring) })
}
