import { prisma } from '../../app/lib/prisma'
import { runPipeline, buildContentHash } from '../pipeline'

export async function runRefresh(siteId: string, crawlRunId: string): Promise<void> {
  const site = await prisma.site.findUniqueOrThrow({ where: { id: siteId } })

  const result = await runPipeline(site.url)

  // No-op if output is identical
  if (site.markdown === result.markdown) {
    await prisma.crawlRun.update({
      where: { id: crawlRunId },
      data: { status: 'done', finishedAt: new Date() },
    })
    return
  }

  await prisma.pageSnapshot.createMany({
    data: result.pages.map(p => ({
      crawlRunId,
      siteId,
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
    where: { id: siteId },
    data: { name: result.siteName, markdown: result.markdown, summary: result.doc.summary },
  })

  await prisma.crawlRun.update({
    where: { id: crawlRunId },
    data: { status: 'done', finishedAt: new Date() },
  })
}
