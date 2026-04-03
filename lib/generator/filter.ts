import type { RawPage } from '../types'

const HARD_EXCLUDE_PATTERNS = [
  /\/(login|signin|sign-in)(\/|$|\?)/,
  /\/(signup|sign-up|register)(\/|$|\?)/,
  /\/(account|profile|dashboard)(\/|$|\?)/,
  /\/(cart|checkout|basket)(\/|$|\?)/,
  /\/(admin|wp-admin|wp-json)(\/|$|\?)/,
  /\/(search)(\/|$|\?)/,
  /\/(tag|tags|category|categories)(\/|$|\?)/,
  /\/(archive)(\/|$|\?)/,
  /\/(auth|oauth|callback)(\/|$|\?)/,
  /\/(sitemap)(\/|$|\?)/,
  /\/(feed|rss)(\/|$|\?)/,
]

const PAGINATION_PATTERNS = [
  /\/page\/\d+/,
  /[?&]page=\d+/,
  /[?&]p=\d+/,
  /[?&]offset=\d+/,
]

export function shouldHardExclude(page: RawPage): boolean {
  if (page.httpStatus !== 200) return true

  try {
    const u = new URL(page.url)
    const path = u.pathname
    const query = u.search

    // Too many query params (faceted/filtered pages)
    const paramCount = u.searchParams.size
    if (paramCount > 2) return true

    const fullPath = path + query
    if (HARD_EXCLUDE_PATTERNS.some(p => p.test(fullPath))) return true
  } catch {
    return true
  }

  return false
}

export function shouldSoftExclude(page: RawPage): boolean {
  // Thin content
  if (page.normalizedText.trim().length < 200) return true

  // Pagination
  if (PAGINATION_PATTERNS.some(p => p.test(page.url))) return true

  return false
}

export function dedupePages(pages: RawPage[]): RawPage[] {
  const seen = new Map<string, RawPage>()

  for (const page of pages) {
    const key = page.canonicalUrl || page.url
    const existing = seen.get(key)
    if (!existing) {
      seen.set(key, page)
    } else if (page.crawlDepth < existing.crawlDepth) {
      // Prefer shallower (more authoritative) version
      seen.set(key, page)
    }
  }

  return Array.from(seen.values())
}
