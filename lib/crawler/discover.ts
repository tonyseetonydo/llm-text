import * as cheerio from 'cheerio'
import { parseStringPromise } from 'xml2js'

const TRACKING_PARAMS = new Set([
  'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content',
  'fbclid', 'gclid', 'msclkid', 'ref', 'referrer',
])

const UTILITY_PATH_PATTERNS = [
  /^\/(login|signin|sign-in)(\/|$|\?)/,
  /^\/(signup|sign-up|register)(\/|$|\?)/,
  /^\/(account|profile|dashboard|settings)(\/|$|\?)/,
  /^\/(cart|checkout|basket)(\/|$|\?)/,
  /^\/(admin|wp-admin|wp-json)(\/|$|\?)/,
  /^\/(search)(\/|$|\?)/,
  /^\/(tag|tags|category|categories|archive)(\/|$|\?)/,
  /^\/(page\/\d)/,
  /^\/(auth|oauth|callback)(\/|$|\?)/,
  /\?.*(\bpage=|\bp=)/,
]

export function normalizeUrl(raw: string): string {
  try {
    const u = new URL(raw)
    // lowercase hostname
    u.hostname = u.hostname.toLowerCase()
    u.protocol = u.protocol.toLowerCase()
    // remove fragment
    u.hash = ''
    // strip tracking params
    for (const key of Array.from(u.searchParams.keys())) {
      if (TRACKING_PARAMS.has(key)) u.searchParams.delete(key)
    }
    // sort remaining params for consistency
    u.searchParams.sort()
    let result = u.toString()
    // strip trailing slash from non-root paths
    if (u.pathname !== '/' && result.endsWith('/')) {
      result = result.slice(0, -1)
    }
    return result
  } catch {
    return raw
  }
}

export function isSameOrigin(url: string, baseUrl: string): boolean {
  try {
    const u = new URL(url)
    const b = new URL(baseUrl)
    return u.hostname === b.hostname
  } catch {
    return false
  }
}

export function isUtilityUrl(url: string): boolean {
  try {
    const u = new URL(url)
    const path = u.pathname + (u.search || '')
    return UTILITY_PATH_PATTERNS.some(p => p.test(path))
  } catch {
    return false
  }
}

export function extractLinksFromHtml(
  html: string,
  baseUrl: string
): { allLinks: string[]; navLinks: string[]; footerLinks: string[] } {
  const $ = cheerio.load(html)
  const base = new URL(baseUrl)
  const allLinksSet = new Set<string>()
  const navLinksSet = new Set<string>()
  const footerLinksSet = new Set<string>()

  const resolveHref = (href: string | undefined): string | null => {
    if (!href) return null
    try {
      const resolved = new URL(href, baseUrl)
      if (resolved.hostname !== base.hostname) return null
      return normalizeUrl(resolved.toString())
    } catch {
      return null
    }
  }

  // Extract from nav / header
  $('nav a, header a, [role="navigation"] a').each((_, el) => {
    const href = $(el).attr('href')
    const url = resolveHref(href)
    if (url) {
      navLinksSet.add(url)
      allLinksSet.add(url)
    }
  })

  // Extract from footer
  $('footer a').each((_, el) => {
    const href = $(el).attr('href')
    const url = resolveHref(href)
    if (url) {
      footerLinksSet.add(url)
      allLinksSet.add(url)
    }
  })

  // Extract from main content
  $('main a, article a, section a, .content a, #content a').each((_, el) => {
    const href = $(el).attr('href')
    const url = resolveHref(href)
    if (url) allLinksSet.add(url)
  })

  // Also grab all same-origin links
  $('a[href]').each((_, el) => {
    const href = $(el).attr('href')
    const url = resolveHref(href)
    if (url) allLinksSet.add(url)
  })

  return {
    allLinks: Array.from(allLinksSet),
    navLinks: Array.from(navLinksSet),
    footerLinks: Array.from(footerLinksSet),
  }
}

// Internal: parse XML into page URLs and child sitemap URLs separately.
async function parseXml(xml: string, baseUrl: string): Promise<{ pages: string[]; children: string[] }> {
  try {
    const parsed = await parseStringPromise(xml)
    const pages: string[] = []
    const children: string[] = []

    for (const entry of parsed.urlset?.url ?? []) {
      const loc = entry.loc?.[0]
      if (loc && isSameOrigin(loc, baseUrl)) pages.push(normalizeUrl(loc))
    }

    for (const entry of parsed.sitemapindex?.sitemap ?? []) {
      const loc = entry.loc?.[0]
      if (loc && isSameOrigin(loc, baseUrl)) children.push(normalizeUrl(loc))
    }

    return { pages, children }
  } catch {
    return { pages: [], children: [] }
  }
}

// Internal: fetch a single XML file, return empty string if not a sitemap.
async function fetchXml(url: string): Promise<string> {
  try {
    const res = await fetch(url, { headers: { 'User-Agent': 'llmstxt-generator/1.0' } })
    if (!res.ok) return ''
    const text = await res.text()
    return text.includes('<urlset') || text.includes('<sitemapindex') ? text : ''
  } catch {
    return ''
  }
}

/** Parse a flat sitemap XML string and return page URLs. Does not follow child sitemaps. */
export async function parseSitemap(xml: string, baseUrl: string): Promise<string[]> {
  const { pages } = await parseXml(xml, baseUrl)
  return [...new Set(pages)]
}

/**
 * Fetch and fully resolve sitemap URLs for a site, including sitemap index children.
 * Replaces the old fetchSitemapXml + parseSitemap two-step in the pipeline.
 */
export async function fetchSitemapUrls(baseUrl: string, maxChildSitemaps = 5): Promise<string[]> {
  // Try common sitemap paths
  const candidates = ['/sitemap.xml', '/sitemap_index.xml', '/sitemap/sitemap.xml']
  let rootXml = ''
  for (const path of candidates) {
    rootXml = await fetchXml(new URL(path, baseUrl).toString())
    if (rootXml) break
  }
  if (!rootXml) return []

  const { pages, children } = await parseXml(rootXml, baseUrl)

  if (children.length > 0) {
    // Fetch child sitemaps in parallel; skip .gz (needs decompression dep we don't have)
    const toFetch = children.filter(u => !u.endsWith('.gz')).slice(0, maxChildSitemaps)
    const childResults = await Promise.allSettled(
      toFetch.map(async childUrl => {
        const childXml = await fetchXml(childUrl)
        if (!childXml) return []
        const { pages: childPages } = await parseXml(childXml, baseUrl)
        return childPages
      })
    )
    for (const r of childResults) {
      if (r.status === 'fulfilled') pages.push(...r.value)
    }
  }

  return [...new Set(pages)]
}

export function isAllowedByRobots(path: string, robotsTxt: string): boolean {
  const lines = robotsTxt.split('\n').map(l => l.trim())
  let inUserAgentBlock = false
  const allows: string[] = []
  const disallows: string[] = []

  for (const line of lines) {
    if (line.startsWith('#') || line === '') continue
    if (line.toLowerCase().startsWith('user-agent:')) {
      const agent = line.split(':')[1].trim()
      inUserAgentBlock = agent === '*' || agent === 'claudebot'
      continue
    }
    if (!inUserAgentBlock) continue
    if (line.toLowerCase().startsWith('allow:')) {
      const rule = line.split(':')[1].trim()
      if (rule) allows.push(rule)
    } else if (line.toLowerCase().startsWith('disallow:')) {
      const rule = line.split(':')[1].trim()
      if (rule) disallows.push(rule)
    }
  }

  // Check allow rules first (more specific overrides disallow)
  for (const rule of allows) {
    if (path.startsWith(rule)) return true
  }
  for (const rule of disallows) {
    if (path.startsWith(rule)) return false
  }
  return true
}

interface DiscoverOptions {
  maxPages?: number
  maxDepth?: number
  robotsTxt?: string
  timeoutMs?: number
  onUrlDiscovered?: (url: string) => void
}

interface DiscoveredUrl {
  url: string
  depth: number
  inTopNav: boolean
  inFooter: boolean
}

export async function discoverUrls(
  startUrl: string,
  options: DiscoverOptions = {}
): Promise<DiscoveredUrl[]> {
  const { maxPages = 60, maxDepth = 3, robotsTxt = '', timeoutMs = 10000, onUrlDiscovered } = options
  const base = new URL(startUrl)
  const baseOrigin = `${base.protocol}//${base.hostname}`

  const visited = new Map<string, DiscoveredUrl>()
  const queue: Array<{ url: string; depth: number }> = [
    { url: normalizeUrl(startUrl), depth: 0 },
  ]

  // Fetch homepage to get nav links
  let navLinkSet = new Set<string>()
  let footerLinkSet = new Set<string>()

  while (queue.length > 0 && visited.size < maxPages) {
    const { url, depth } = queue.shift()!

    if (visited.has(url)) continue
    if (depth > maxDepth) continue

    // Check robots
    try {
      const urlPath = new URL(url).pathname
      if (robotsTxt && !isAllowedByRobots(urlPath, robotsTxt)) continue
    } catch {
      continue
    }

    // Skip utility URLs
    if (isUtilityUrl(url)) continue

    // Fetch page
    let html: string
    try {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), timeoutMs)
      const res = await fetch(url, {
        signal: controller.signal,
        headers: {
          'User-Agent': 'llmstxt-generator/1.0 (+https://llmstxt.app)',
        },
      })
      clearTimeout(timer)
      if (!res.ok) continue
      html = await res.text()
    } catch {
      continue
    }

    const { allLinks, navLinks, footerLinks } = extractLinksFromHtml(html, baseOrigin)

    // Track nav/footer sets from homepage
    if (depth === 0) {
      navLinkSet = new Set(navLinks)
      footerLinkSet = new Set(footerLinks)
    }

    const entry: DiscoveredUrl = {
      url,
      depth,
      inTopNav: navLinkSet.has(url),
      inFooter: footerLinkSet.has(url),
    }
    visited.set(url, entry)
    onUrlDiscovered?.(url)

    // Enqueue same-origin links
    if (depth < maxDepth) {
      for (const link of allLinks) {
        if (!visited.has(link) && !isUtilityUrl(link)) {
          queue.push({ url: link, depth: depth + 1 })
        }
      }
    }
  }

  // Update inTopNav / inFooter for all discovered URLs based on homepage analysis
  for (const [url, entry] of visited) {
    entry.inTopNav = navLinkSet.has(url)
    entry.inFooter = footerLinkSet.has(url)
  }

  return Array.from(visited.values())
}

export async function fetchRobotsTxt(baseUrl: string): Promise<string> {
  try {
    const url = new URL('/robots.txt', baseUrl).toString()
    const res = await fetch(url, {
      headers: { 'User-Agent': 'llmstxt-generator/1.0' },
    })
    if (res.ok) return res.text()
  } catch {}
  return ''
}
