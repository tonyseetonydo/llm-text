import { describe, it, expect } from 'vitest'
import {
  normalizeUrl,
  isAllowedByRobots,
  extractLinksFromHtml,
  parseSitemap,
  isSameOrigin,
  isUtilityUrl,
} from '../lib/crawler/discover'
import { readFileSync } from 'fs'
import { join } from 'path'

const FIXTURE_DIR = join(__dirname, '../lib/__fixtures__')

describe('normalizeUrl', () => {
  it('strips fragments', () => {
    expect(normalizeUrl('https://example.com/page#section')).toBe('https://example.com/page')
  })

  it('strips trailing slash from non-root paths', () => {
    expect(normalizeUrl('https://example.com/about/')).toBe('https://example.com/about')
  })

  it('preserves root slash', () => {
    expect(normalizeUrl('https://example.com/')).toBe('https://example.com/')
  })

  it('strips common tracking params', () => {
    expect(normalizeUrl('https://example.com/page?utm_source=google&utm_medium=cpc')).toBe(
      'https://example.com/page'
    )
  })

  it('strips utm params but preserves other params', () => {
    const result = normalizeUrl('https://example.com/search?q=hello&utm_campaign=foo')
    expect(result).toBe('https://example.com/search?q=hello')
  })

  it('lowercases hostname', () => {
    expect(normalizeUrl('HTTPS://Example.COM/page')).toBe('https://example.com/page')
  })
})

describe('isSameOrigin', () => {
  const base = 'https://acme.example.com'

  it('returns true for same hostname', () => {
    expect(isSameOrigin('https://acme.example.com/docs', base)).toBe(true)
  })

  it('returns false for different hostname', () => {
    expect(isSameOrigin('https://other.com/page', base)).toBe(false)
  })

  it('returns false for external links', () => {
    expect(isSameOrigin('https://twitter.com/acme', base)).toBe(false)
  })

  it('handles relative URLs by returning false', () => {
    expect(isSameOrigin('/relative', base)).toBe(false)
  })
})

describe('isUtilityUrl', () => {
  it('flags login pages', () => {
    expect(isUtilityUrl('https://example.com/login')).toBe(true)
  })

  it('flags signup pages', () => {
    expect(isUtilityUrl('https://example.com/signup')).toBe(true)
  })

  it('flags account pages', () => {
    expect(isUtilityUrl('https://example.com/account/settings')).toBe(true)
  })

  it('flags cart pages', () => {
    expect(isUtilityUrl('https://example.com/cart')).toBe(true)
  })

  it('flags search result pages', () => {
    expect(isUtilityUrl('https://example.com/search?q=hello')).toBe(true)
  })

  it('flags admin pages', () => {
    expect(isUtilityUrl('https://example.com/admin/dashboard')).toBe(true)
  })

  it('does not flag about page', () => {
    expect(isUtilityUrl('https://example.com/about')).toBe(false)
  })

  it('does not flag pricing page', () => {
    expect(isUtilityUrl('https://example.com/pricing')).toBe(false)
  })

  it('does not flag docs page', () => {
    expect(isUtilityUrl('https://example.com/docs/getting-started')).toBe(false)
  })
})

describe('extractLinksFromHtml', () => {
  const html = readFileSync(join(FIXTURE_DIR, 'saas-home.html'), 'utf-8')
  const base = 'https://acme.example.com'

  it('extracts internal links', () => {
    const { allLinks } = extractLinksFromHtml(html, base)
    expect(allLinks).toContain('https://acme.example.com/features')
    expect(allLinks).toContain('https://acme.example.com/pricing')
    expect(allLinks).toContain('https://acme.example.com/docs')
  })

  it('excludes external links from allLinks', () => {
    const { allLinks } = extractLinksFromHtml(html, base)
    expect(allLinks.every(l => l.startsWith(base))).toBe(true)
  })

  it('detects nav links correctly', () => {
    const { navLinks } = extractLinksFromHtml(html, base)
    expect(navLinks).toContain('https://acme.example.com/features')
    expect(navLinks).toContain('https://acme.example.com/pricing')
  })

  it('does not include external links in navLinks', () => {
    const { navLinks } = extractLinksFromHtml(html, base)
    expect(navLinks.some(l => l.includes('twitter'))).toBe(false)
  })
})

describe('parseSitemap', () => {
  const xml = readFileSync(join(FIXTURE_DIR, 'sitemap.xml'), 'utf-8')

  it('extracts all URLs from sitemap', async () => {
    const urls = await parseSitemap(xml, 'https://acme.example.com')
    expect(urls.length).toBeGreaterThan(5)
    expect(urls).toContain('https://acme.example.com/')
    expect(urls).toContain('https://acme.example.com/pricing')
  })

  it('only returns same-origin URLs', async () => {
    const urls = await parseSitemap(xml, 'https://acme.example.com')
    expect(urls.every(u => u.startsWith('https://acme.example.com'))).toBe(true)
  })

  it('returns no page URLs for a sitemapindex (child sitemaps contain the pages)', async () => {
    const indexXml = `<?xml version="1.0" encoding="UTF-8"?>
<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <sitemap><loc>https://acme.example.com/sitemap-pages.xml</loc></sitemap>
  <sitemap><loc>https://acme.example.com/sitemap-blog.xml</loc></sitemap>
</sitemapindex>`
    const urls = await parseSitemap(indexXml, 'https://acme.example.com')
    // parseSitemap only returns page URLs — child sitemap URLs are not pages
    expect(urls).toHaveLength(0)
  })

  it('does not return .xml child sitemap URLs as pages', async () => {
    const indexXml = `<?xml version="1.0" encoding="UTF-8"?>
<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <sitemap><loc>https://acme.example.com/sitemap-1.xml</loc></sitemap>
</sitemapindex>`
    const urls = await parseSitemap(indexXml, 'https://acme.example.com')
    expect(urls.some(u => u.endsWith('.xml'))).toBe(false)
  })
})

describe('isAllowedByRobots', () => {
  const robotsTxt = `
User-agent: *
Disallow: /admin/
Disallow: /account/
Disallow: /api/
Allow: /api/public/
`

  it('allows normal pages', () => {
    expect(isAllowedByRobots('/about', robotsTxt)).toBe(true)
    expect(isAllowedByRobots('/pricing', robotsTxt)).toBe(true)
  })

  it('disallows admin pages', () => {
    expect(isAllowedByRobots('/admin/settings', robotsTxt)).toBe(false)
  })

  it('disallows account pages', () => {
    expect(isAllowedByRobots('/account/profile', robotsTxt)).toBe(false)
  })

  it('applies Allow before Disallow for more specific rules', () => {
    expect(isAllowedByRobots('/api/public/data', robotsTxt)).toBe(true)
  })
})
