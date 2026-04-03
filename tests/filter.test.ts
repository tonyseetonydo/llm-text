import { describe, it, expect } from 'vitest'
import { shouldHardExclude, shouldSoftExclude, dedupePages } from '../lib/generator/filter'
import type { RawPage } from '../lib/types'

function makePage(overrides: Partial<RawPage> = {}): RawPage {
  return {
    url: 'https://example.com/about',
    canonicalUrl: 'https://example.com/about',
    httpStatus: 200,
    title: 'About Us',
    h1: 'About Us',
    metaDescription: 'Learn about our company',
    headings: [],
    normalizedText: 'We are a company that builds great products for our customers.',
    internalLinks: [],
    inTopNav: false,
    inFooter: false,
    crawlDepth: 1,
    ...overrides,
  }
}

describe('shouldHardExclude', () => {
  it('excludes login pages', () => {
    expect(shouldHardExclude(makePage({ url: 'https://example.com/login' }))).toBe(true)
  })

  it('excludes signup pages', () => {
    expect(shouldHardExclude(makePage({ url: 'https://example.com/signup' }))).toBe(true)
  })

  it('excludes account pages', () => {
    expect(shouldHardExclude(makePage({ url: 'https://example.com/account/profile' }))).toBe(true)
  })

  it('excludes cart pages', () => {
    expect(shouldHardExclude(makePage({ url: 'https://example.com/cart' }))).toBe(true)
  })

  it('excludes admin pages', () => {
    expect(shouldHardExclude(makePage({ url: 'https://example.com/admin/users' }))).toBe(true)
  })

  it('excludes search pages', () => {
    expect(shouldHardExclude(makePage({ url: 'https://example.com/search?q=test' }))).toBe(true)
  })

  it('excludes tag pages', () => {
    expect(shouldHardExclude(makePage({ url: 'https://example.com/tag/javascript' }))).toBe(true)
  })

  it('excludes non-200 pages', () => {
    expect(shouldHardExclude(makePage({ url: 'https://example.com/about', httpStatus: 404 }))).toBe(true)
  })

  it('excludes pages with too many query params', () => {
    expect(shouldHardExclude(makePage({ url: 'https://example.com/products?color=red&size=M&brand=foo' }))).toBe(true)
  })

  it('does not exclude about page', () => {
    expect(shouldHardExclude(makePage({ url: 'https://example.com/about' }))).toBe(false)
  })

  it('does not exclude pricing page', () => {
    expect(shouldHardExclude(makePage({ url: 'https://example.com/pricing' }))).toBe(false)
  })

  it('does not exclude docs page', () => {
    expect(shouldHardExclude(makePage({ url: 'https://example.com/docs/getting-started' }))).toBe(false)
  })
})

describe('shouldSoftExclude', () => {
  it('flags thin content', () => {
    expect(shouldSoftExclude(makePage({ normalizedText: 'Short.' }))).toBe(true)
  })

  it('does not flag rich content', () => {
    const richText = 'a'.repeat(300)
    expect(shouldSoftExclude(makePage({ normalizedText: richText }))).toBe(false)
  })

  it('flags pagination URLs', () => {
    expect(shouldSoftExclude(makePage({ url: 'https://example.com/blog/page/2' }))).toBe(true)
    expect(shouldSoftExclude(makePage({ url: 'https://example.com/blog?page=3' }))).toBe(true)
  })
})

describe('dedupePages', () => {
  it('removes exact duplicate canonical URLs', () => {
    const pages = [
      makePage({ url: 'https://example.com/about', canonicalUrl: 'https://example.com/about' }),
      makePage({ url: 'https://example.com/about?ref=nav', canonicalUrl: 'https://example.com/about' }),
    ]
    const result = dedupePages(pages)
    expect(result.length).toBe(1)
    expect(result[0].url).toBe('https://example.com/about')
  })

  it('keeps pages with different canonical URLs', () => {
    const pages = [
      makePage({ url: 'https://example.com/about', canonicalUrl: 'https://example.com/about' }),
      makePage({ url: 'https://example.com/pricing', canonicalUrl: 'https://example.com/pricing' }),
    ]
    const result = dedupePages(pages)
    expect(result.length).toBe(2)
  })

  it('prefers lower depth when deduping', () => {
    const pages = [
      makePage({ url: 'https://example.com/about?ref=nav', canonicalUrl: 'https://example.com/about', crawlDepth: 2 }),
      makePage({ url: 'https://example.com/about', canonicalUrl: 'https://example.com/about', crawlDepth: 1 }),
    ]
    const result = dedupePages(pages)
    expect(result[0].crawlDepth).toBe(1)
  })
})
