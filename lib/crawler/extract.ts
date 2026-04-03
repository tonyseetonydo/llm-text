import * as cheerio from 'cheerio'
import { createHash } from 'crypto'
import type { RawPage } from '../types'

// Tags whose content should be stripped from normalized text
const STRIP_TAGS = new Set(['script', 'style', 'nav', 'header', 'footer', 'noscript', 'iframe'])

export function normalizeTextContent(html: string): string {
  const $ = cheerio.load(html)

  // Remove strip tags
  STRIP_TAGS.forEach(tag => $(tag).remove())

  // Get text from main content areas first, fall back to body
  const mainEl = $('main, article, [role="main"], #content, .content')
  const text = mainEl.length > 0 ? mainEl.text() : $('body').text()

  return text
    .replace(/\s+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export function computeContentHash(text: string): string {
  return createHash('sha256').update(text).digest('hex')
}

export function extractPage(
  html: string,
  url: string,
  baseUrl: string,
  crawlDepth: number
): RawPage {
  const $ = cheerio.load(html)
  const base = new URL(baseUrl)

  // Title
  const title = $('title').first().text().trim()

  // H1
  const h1 = $('h1').first().text().trim()

  // Meta description
  const metaDescription =
    $('meta[name="description"]').attr('content')?.trim() ||
    $('meta[property="og:description"]').attr('content')?.trim() ||
    ''

  // Canonical URL
  const canonicalHref = $('link[rel="canonical"]').attr('href')?.trim()
  let canonicalUrl = url
  if (canonicalHref) {
    try {
      canonicalUrl = new URL(canonicalHref, baseUrl).toString()
    } catch {}
  }

  // Headings (h2, h3)
  const headings: string[] = []
  $('h2, h3').each((_, el) => {
    const text = $(el).text().trim()
    if (text) headings.push(text)
  })

  // Normalized text (strips nav/footer/scripts)
  const normalizedText = normalizeTextContent(html)

  // Internal links
  const internalLinks: string[] = []
  $('a[href]').each((_, el) => {
    const href = $(el).attr('href')
    if (!href) return
    try {
      const resolved = new URL(href, baseUrl)
      if (resolved.hostname === base.hostname) {
        internalLinks.push(resolved.toString())
      }
    } catch {}
  })

  // Nav/footer detection
  const navHrefs = new Set<string>()
  $('nav a, header a, [role="navigation"] a').each((_, el) => {
    const href = $(el).attr('href')
    if (href) {
      try {
        navHrefs.add(new URL(href, baseUrl).toString())
      } catch {}
    }
  })

  const footerHrefs = new Set<string>()
  $('footer a').each((_, el) => {
    const href = $(el).attr('href')
    if (href) {
      try {
        footerHrefs.add(new URL(href, baseUrl).toString())
      } catch {}
    }
  })

  return {
    url,
    canonicalUrl,
    httpStatus: 200,
    title,
    h1,
    metaDescription,
    headings,
    normalizedText,
    internalLinks,
    inTopNav: navHrefs.has(url),
    inFooter: footerHrefs.has(url),
    crawlDepth,
  }
}

export async function fetchAndExtract(
  url: string,
  baseUrl: string,
  crawlDepth: number,
  timeoutMs = 10000
): Promise<RawPage | null> {
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'llmstxt-generator/1.0 (+https://llmstxt.app)',
        Accept: 'text/html',
      },
    })
    clearTimeout(timer)

    if (!res.ok) return null

    const html = await res.text()
    const page = extractPage(html, url, baseUrl, crawlDepth)
    page.httpStatus = res.status
    return page
  } catch {
    return null
  }
}
