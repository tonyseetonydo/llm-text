import { NextRequest, NextResponse } from 'next/server'
import { waitUntil } from '@vercel/functions'
import { prisma } from '../../lib/prisma'
import { runPipeline, buildContentHash } from '../../../lib/pipeline'

export const maxDuration = 300

export async function POST(req: NextRequest) {
  let url: string
  try {
    const body = await req.json()
    url = body.url?.trim()
    if (!url) throw new Error('missing url')
    new URL(url)
  } catch {
    return NextResponse.json({ error: 'Invalid URL' }, { status: 400 })
  }

  const site = await prisma.site.create({ data: { url } })
  const crawlRun = await prisma.crawlRun.create({
    data: { siteId: site.id, status: 'running' },
  })

  waitUntil(
    (async () => {
      try {
        const result = await runPipeline(url, { crawlRunId: crawlRun.id })

        await prisma.pageSnapshot.createMany({
          data: result.pages.map(p => ({
            crawlRunId: crawlRun.id,
            siteId: site.id,
            url: p.url,
            canonicalUrl: p.canonicalUrl,
            title: p.title,
            h1: p.h1,
            metaDescription: p.metaDescription,
            normalizedText: p.normalizedText.slice(0, 5000),
            contentHash: buildContentHash(p),
            section: p.section,
            included: p.included,
            includeReasons: JSON.stringify(p.includeReasons),
            excludeReasons: JSON.stringify(p.excludeReasons),
            score: p.score,
          })),
        })

        await prisma.site.update({
          where: { id: site.id },
          data: { name: result.siteName, markdown: result.markdown, summary: result.doc.summary },
        })

        await prisma.crawlRun.update({
          where: { id: crawlRun.id },
          data: { status: 'done', finishedAt: new Date() },
        })
      } catch (err) {
        await prisma.crawlRun.update({
          where: { id: crawlRun.id },
          data: { status: 'error', finishedAt: new Date(), error: String(err) },
        })
      }
    })()
  )

  return NextResponse.json({ id: site.id, crawlRunId: crawlRun.id })
}
