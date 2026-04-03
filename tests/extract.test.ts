import { describe, it, expect } from 'vitest'
import { extractPage, computeContentHash } from '../lib/crawler/extract'
import { readFileSync } from 'fs'
import { join } from 'path'

const FIXTURE_DIR = join(__dirname, '../lib/__fixtures__')

describe('extractPage', () => {
  describe('saas homepage', () => {
    const html = readFileSync(join(FIXTURE_DIR, 'saas-home.html'), 'utf-8')
    const base = 'https://acme.example.com'

    it('extracts title', () => {
      const page = extractPage(html, `${base}/`, base, 0)
      expect(page.title).toBe('Acme — The modern project management tool')
    })

    it('extracts h1', () => {
      const page = extractPage(html, `${base}/`, base, 0)
      expect(page.h1).toBe('Ship faster with Acme')
    })

    it('extracts meta description', () => {
      const page = extractPage(html, `${base}/`, base, 0)
      expect(page.metaDescription).toContain('Acme helps teams ship faster')
    })

    it('extracts canonical URL', () => {
      const page = extractPage(html, `${base}/`, base, 0)
      expect(page.canonicalUrl).toBe(`${base}/`)
    })

    it('detects nav links (homepage is linked from nav via "/")', () => {
      const page = extractPage(html, `${base}/`, base, 0)
      // The fixture has <a href="/">Home</a> in nav, so inTopNav is true
      expect(page.inTopNav).toBe(true)
    })

    it('produces non-empty normalizedText', () => {
      const page = extractPage(html, `${base}/`, base, 0)
      expect(page.normalizedText.length).toBeGreaterThan(50)
      expect(page.normalizedText).toContain('Ship faster')
    })

    it('strips script and style content', () => {
      const html = `<html><head><style>body{color:red}</style></head><body><h1>Hello</h1><script>alert(1)</script></body></html>`
      const page = extractPage(html, `${base}/test`, base, 0)
      expect(page.normalizedText).not.toContain('color:red')
      expect(page.normalizedText).not.toContain('alert(1)')
    })

    it('extracts internal links', () => {
      const page = extractPage(html, `${base}/`, base, 0)
      expect(page.internalLinks).toContain(`${base}/pricing`)
      expect(page.internalLinks).toContain(`${base}/docs`)
    })
  })

  describe('docs page', () => {
    const html = readFileSync(join(FIXTURE_DIR, 'docs-page.html'), 'utf-8')
    const base = 'https://acme.example.com'

    it('extracts headings', () => {
      const page = extractPage(html, `${base}/docs/getting-started`, base, 1)
      expect(page.headings.length).toBeGreaterThan(0)
      expect(page.headings.some((h: string) => h.includes('Installation'))).toBe(true)
    })

    it('has substantial normalized text', () => {
      const page = extractPage(html, `${base}/docs/getting-started`, base, 1)
      expect(page.normalizedText.length).toBeGreaterThan(100)
    })
  })
})

describe('computeContentHash', () => {
  it('produces consistent hash for same input', () => {
    const h1 = computeContentHash('hello world')
    const h2 = computeContentHash('hello world')
    expect(h1).toBe(h2)
  })

  it('produces different hashes for different inputs', () => {
    const h1 = computeContentHash('hello world')
    const h2 = computeContentHash('hello worlds')
    expect(h1).not.toBe(h2)
  })

  it('returns a hex string', () => {
    const h = computeContentHash('test')
    expect(h).toMatch(/^[a-f0-9]{64}$/)
  })
})
