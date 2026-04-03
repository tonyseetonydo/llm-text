// In-memory progress store — lives in the Node.js process alongside the pipeline.
// The pipeline (run via waitUntil) and the status-poll requests share the same
// process instance in both local dev and Vercel Fluid Compute, so this works
// without any database I/O.

export interface ExtractedPage {
  url: string
  title: string
  included?: boolean  // set after curation completes
}

export interface CrawlProgress {
  discoveredUrls: string[]
  extractedPages: ExtractedPage[]
  summarizing: string[]   // urls currently being summarized
  summarized: string[]    // urls with completed summary
  cached: string[]        // urls whose summary was from cache
}

const store = new Map<string, CrawlProgress>()

export function initProgress(crawlRunId: string): void {
  store.set(crawlRunId, {
    discoveredUrls: [],
    extractedPages: [],
    summarizing: [],
    summarized: [],
    cached: [],
  })
}

export function addDiscoveredUrl(crawlRunId: string, url: string): void {
  const p = store.get(crawlRunId)
  if (p && !p.discoveredUrls.includes(url)) p.discoveredUrls.push(url)
}

export function addExtractedPage(crawlRunId: string, url: string, title: string): void {
  const p = store.get(crawlRunId)
  if (p) p.extractedPages.push({ url, title })
}

export function addSummarizing(crawlRunId: string, url: string): void {
  const p = store.get(crawlRunId)
  if (p && !p.summarizing.includes(url)) p.summarizing.push(url)
}

export function addSummarized(crawlRunId: string, url: string): void {
  const p = store.get(crawlRunId)
  if (!p) return
  p.summarizing = p.summarizing.filter(u => u !== url)
  if (!p.summarized.includes(url)) p.summarized.push(url)
}

export function addCached(crawlRunId: string, url: string): void {
  const p = store.get(crawlRunId)
  if (p && !p.cached.includes(url)) p.cached.push(url)
}

export function getProgress(crawlRunId: string): CrawlProgress | null {
  return store.get(crawlRunId) ?? null
}

export function clearProgress(crawlRunId: string): void {
  store.delete(crawlRunId)
}
