import { discoverUrls, fetchRobotsTxt, fetchSitemapUrls, normalizeUrl } from './crawler/discover'
import { fetchAndExtract } from './crawler/extract'
import { shouldHardExclude, dedupePages } from './generator/filter'
import { curateSite, mapCurationToScoredPages } from './generator/curate'
import { summarizePage, SUMMARY_PROMPT_VERSION } from './generator/page-summarizer'
import { renderLlmsDoc } from './generator/render'
import { computeContentHash } from './crawler/extract'
import { prisma } from '../app/lib/prisma'
import { initProgress, addDiscoveredUrl, addExtractedPage, addSummarizing, addSummarized, addCached } from './progress-store'
import type { RawPage, ScoredPage, LlmsDoc, LlmsSection, CrawlResult } from './types'

export interface PipelineOptions {
  maxPages?: number
  maxDepth?: number
  timeoutMs?: number
  crawlRunId?: string  // when provided, pipeline reports stage progress to DB
}

async function reportStage(crawlRunId: string | undefined, stage: string): Promise<void> {
  if (!crawlRunId) return
  try {
    await prisma.crawlRun.update({ where: { id: crawlRunId }, data: { stage } })
  } catch {
    // non-fatal — stage reporting is best-effort
  }
}

export async function runPipeline(
  siteUrl: string,
  options: PipelineOptions = {}
): Promise<CrawlResult> {
  const { maxPages = 60, maxDepth = 3, timeoutMs = 10000, crawlRunId } = options
  const warnings: string[] = []

  // Normalize input URL
  const normalizedBase = normalizeUrl(siteUrl)
  const baseOrigin = new URL(normalizedBase).origin

  await reportStage(crawlRunId, 'discovering')

  // Init progress store before discovery so streaming callbacks can write into it
  if (crawlRunId) initProgress(crawlRunId)

  // --- Phase 1: Discovery ---
  const [robotsTxt, sitemapUrls] = await Promise.all([
    fetchRobotsTxt(baseOrigin),
    fetchSitemapUrls(baseOrigin),
  ])

  // BFS crawl from homepage — streams URLs as they are discovered
  const discovered = await discoverUrls(normalizedBase, {
    maxPages,
    maxDepth,
    robotsTxt,
    timeoutMs,
    onUrlDiscovered: crawlRunId ? (url) => addDiscoveredUrl(crawlRunId, url) : undefined,
  })

  // Merge sitemap URLs not already discovered
  const discoveredUrlSet = new Set(discovered.map(d => d.url))
  const extraUrls = sitemapUrls
    .filter(u => !discoveredUrlSet.has(u))
    .slice(0, 20)
    .map(u => ({ url: u, depth: 2, inTopNav: false, inFooter: false }))

  // Add sitemap-only URLs to progress store
  if (crawlRunId) {
    for (const { url } of extraUrls) addDiscoveredUrl(crawlRunId, url)
  }

  const allDiscovered = [...discovered, ...extraUrls]

  if (allDiscovered.length === 0) {
    warnings.push('No pages discovered. The site may block crawlers or be JS-heavy.')
  }

  await reportStage(crawlRunId, 'extracting')

  // --- Phase 2: Extraction ---
  const CONCURRENT_FETCHES = 5
  const rawPages: RawPage[] = []

  // Homepage must be first
  const urls = [
    normalizedBase,
    ...allDiscovered.map(d => d.url).filter(u => u !== normalizedBase),
  ]

  for (let i = 0; i < urls.length; i += CONCURRENT_FETCHES) {
    const batch = urls.slice(i, i + CONCURRENT_FETCHES)
    const results = await Promise.all(
      batch.map(url => {
        const disc = allDiscovered.find(d => d.url === url)
        const depth = disc?.depth ?? (i === 0 ? 0 : 2)
        return fetchAndExtract(url, baseOrigin, depth, timeoutMs)
      })
    )
    for (const page of results) {
      if (page) {
        rawPages.push(page)
        if (crawlRunId) addExtractedPage(crawlRunId, page.url, page.title)
      }
    }
  }

  // Enrich inTopNav from discovery data
  const navSet = new Set(discovered.filter(d => d.inTopNav).map(d => d.url))
  const footerSet = new Set(discovered.filter(d => d.inFooter).map(d => d.url))
  for (const page of rawPages) {
    page.inTopNav = navSet.has(page.url)
    page.inFooter = footerSet.has(page.url)
  }

  if (rawPages.length === 0) {
    warnings.push('Could not fetch any pages. Check if the site is accessible.')
  }

  // --- Phase 3: Filter + Dedupe ---
  const filtered = rawPages.filter(p => !shouldHardExclude(p))
  const deduped = dedupePages(filtered)

  await reportStage(crawlRunId, 'summarizing')

  // --- Phase 4: Summary cache lookup ---
  // Keyed by (canonicalUrl, contentHash). Pages with a cached summary skip the LLM call.
  // Cache is skipped gracefully if the DB is unavailable (e.g., when running evals under Bun
  // where better-sqlite3 native bindings are not supported).
  const summaries = new Map<string, string>() // canonicalUrl → summary
  const pageHashes = new Map<string, string>() // canonicalUrl → contentHash
  let dbAvailable = true

  for (const page of deduped) {
    const hash = buildContentHash(page)
    pageHashes.set(page.canonicalUrl, hash)

    if (!dbAvailable) continue
    try {
      const cached = await prisma.pageSummary.findUnique({
        where: { canonicalUrl_contentHash: { canonicalUrl: page.canonicalUrl, contentHash: hash } },
      })
      if (cached) {
        summaries.set(page.canonicalUrl, cached.summary)
        if (crawlRunId) addCached(crawlRunId, page.url)
      }
    } catch {
      dbAvailable = false // DB not available in this environment; skip cache for this run
    }
  }

  const uncachedPages = deduped.filter(p => !summaries.has(p.canonicalUrl))

  // --- Phase 5: Summarize uncached pages (5 concurrent) ---
  if (uncachedPages.length > 0) {
    const CONCURRENT_SUMMARIES = 5
    for (let i = 0; i < uncachedPages.length; i += CONCURRENT_SUMMARIES) {
      const batch = uncachedPages.slice(i, i + CONCURRENT_SUMMARIES)
      await Promise.all(
        batch.map(async page => {
          if (crawlRunId) addSummarizing(crawlRunId, page.url)
          const summary = await summarizePage(page)
          if (crawlRunId) addSummarized(crawlRunId, page.url)
          if (!summary) return
          summaries.set(page.canonicalUrl, summary)
          if (!dbAvailable) return
          const hash = pageHashes.get(page.canonicalUrl)!
          try {
            await prisma.pageSummary.upsert({
              where: { canonicalUrl_contentHash: { canonicalUrl: page.canonicalUrl, contentHash: hash } },
              create: {
                canonicalUrl: page.canonicalUrl,
                contentHash: hash,
                summary,
                summaryModel: process.env.OPENAI_MODEL ?? 'gpt-5.4-nano',
                summaryPromptVersion: SUMMARY_PROMPT_VERSION,
              },
              update: { summary, summaryModel: process.env.OPENAI_MODEL ?? 'gpt-5.4-nano' },
            })
          } catch {
            dbAvailable = false
          }
        })
      )
    }
    warnings.push(`Summarized ${uncachedPages.length} pages (${summaries.size - (deduped.length - uncachedPages.length)} new, ${deduped.length - uncachedPages.length} cached)`)
  }

  // --- Phase 6: Curation (LLM synthesis, up to 3 attempts with error feedback) ---

  const SECTION_ORDER = ['Key Pages', 'Documentation', 'Pricing', 'Support', 'Policies', 'Company', 'Resources', 'Optional']

  function buildDoc(pages: ScoredPage[], name: string, sum: string): { doc: LlmsDoc; markdown: string } {
    const sectionMap = new Map<string, ScoredPage[]>()
    for (const page of pages.filter(p => p.included)) {
      const bucket = sectionMap.get(page.section) ?? []
      bucket.push(page)
      sectionMap.set(page.section, bucket)
    }
    const sections: LlmsSection[] = SECTION_ORDER
      .filter(s => sectionMap.has(s))
      .map(s => ({
        name: s,
        links: (sectionMap.get(s) ?? []).map(p => ({
          title: p.title || p.h1 || new URL(p.url).pathname,
          url: p.url,
          description: p.metaDescription || undefined,
        })),
      }))
    for (const [s, pages] of sectionMap) {
      if (!SECTION_ORDER.includes(s)) {
        sections.push({ name: s, links: pages.map(p => ({ title: p.title || p.url, url: p.url, description: p.metaDescription || undefined })) })
      }
    }
    const doc: LlmsDoc = { title: name, summary: sum, sections }
    return { doc, markdown: renderLlmsDoc(doc) }
  }

  await reportStage(crawlRunId, 'synthesizing')

  const curationResult = await curateSite(deduped, normalizedBase, summaries)
  if (!curationResult) throw new Error('AI curation failed.')

  const enriched = mapCurationToScoredPages(deduped, curationResult)
  const siteName = curationResult.siteName
  const summary = curationResult.siteSummary
  const { doc, markdown } = buildDoc(enriched, siteName, summary)

  return {
    siteUrl: normalizedBase,
    siteName,
    pages: enriched,
    doc,
    markdown,
    warnings,
  }
}

export function buildContentHash(page: RawPage): string {
  return computeContentHash(
    [page.title, page.h1, page.metaDescription, page.normalizedText.slice(0, 2000)].join('\n')
  )
}
