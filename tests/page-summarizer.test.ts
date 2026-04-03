import { describe, it, expect } from 'vitest'
import { SUMMARY_PROMPT_VERSION } from '../lib/generator/page-summarizer'
import type { RawPage } from '../lib/types'

function makePage(overrides: Partial<RawPage> = {}): RawPage {
  return {
    url: 'https://example.com/about',
    canonicalUrl: 'https://example.com/about',
    httpStatus: 200,
    title: 'About Us',
    h1: 'About Example',
    metaDescription: 'Learn about us.',
    headings: ['Our mission', 'Our team'],
    normalizedText: 'We build great software for everyone. Founded in 2020.',
    internalLinks: [],
    inTopNav: false,
    inFooter: false,
    crawlDepth: 1,
    ...overrides,
  }
}

describe('SUMMARY_PROMPT_VERSION', () => {
  it('is a positive integer', () => {
    expect(typeof SUMMARY_PROMPT_VERSION).toBe('number')
    expect(SUMMARY_PROMPT_VERSION).toBeGreaterThan(0)
    expect(Number.isInteger(SUMMARY_PROMPT_VERSION)).toBe(true)
  })
})

// summarizePage() makes a live LLM call — not tested here.
// The deterministic parts (prompt construction, cache key) are validated via integration.

describe('makePage helper (fixture sanity)', () => {
  it('produces a valid RawPage', () => {
    const page = makePage()
    expect(page.url).toBe('https://example.com/about')
    expect(page.canonicalUrl).toBe('https://example.com/about')
    expect(page.headings).toHaveLength(2)
    expect(page.normalizedText.length).toBeGreaterThan(0)
  })

  it('overrides work correctly', () => {
    const page = makePage({ url: 'https://example.com/pricing', normalizedText: '' })
    expect(page.url).toBe('https://example.com/pricing')
    expect(page.normalizedText).toBe('')
  })
})
