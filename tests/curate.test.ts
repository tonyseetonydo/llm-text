import { describe, it, expect } from 'vitest'
import { mapCurationToScoredPages, ALLOWED_SECTIONS } from '../lib/generator/curate'
import type { RawPage } from '../lib/types'

function makePage(overrides: Partial<RawPage> = {}): RawPage {
  return {
    url: 'https://example.com/about',
    canonicalUrl: 'https://example.com/about',
    httpStatus: 200,
    title: 'About Us',
    h1: 'About Example',
    metaDescription: 'Learn about us.',
    headings: [],
    normalizedText: 'We build great software for everyone.',
    internalLinks: [],
    inTopNav: false,
    inFooter: false,
    crawlDepth: 1,
    ...overrides,
  }
}

describe('ALLOWED_SECTIONS', () => {
  it('includes Optional', () => {
    expect(ALLOWED_SECTIONS).toContain('Optional')
  })

  it('includes all expected sections', () => {
    const expected = ['Key Pages', 'Documentation', 'Pricing', 'Support', 'Policies', 'Company', 'Resources', 'Optional']
    for (const s of expected) {
      expect(ALLOWED_SECTIONS).toContain(s)
    }
  })
})

describe('mapCurationToScoredPages', () => {
  const pages: RawPage[] = [
    makePage({ url: 'https://example.com/', title: 'Home' }),
    makePage({ url: 'https://example.com/pricing', title: 'Pricing' }),
    makePage({ url: 'https://example.com/about', title: 'About' }),
  ]

  const curationResult = {
    siteName: 'Example',
    siteSummary: 'Example builds great software.',
    selectedPages: [
      { url: 'https://example.com/', section: 'Key Pages', description: 'Homepage.', reason: 'Main entry point' },
      { url: 'https://example.com/pricing', section: 'Pricing', description: 'Pricing plans.', reason: 'Pricing page' },
    ],
  }

  it('marks selected pages as included', () => {
    const result = mapCurationToScoredPages(pages, curationResult)
    const home = result.find(p => p.url === 'https://example.com/')!
    const pricing = result.find(p => p.url === 'https://example.com/pricing')!
    expect(home.included).toBe(true)
    expect(pricing.included).toBe(true)
  })

  it('marks unselected pages as excluded', () => {
    const result = mapCurationToScoredPages(pages, curationResult)
    const about = result.find(p => p.url === 'https://example.com/about')!
    expect(about.included).toBe(false)
    expect(about.score).toBe(0)
  })

  it('sets section from curation result', () => {
    const result = mapCurationToScoredPages(pages, curationResult)
    const pricing = result.find(p => p.url === 'https://example.com/pricing')!
    expect(pricing.section).toBe('Pricing')
  })

  it('sets description from curation result', () => {
    const result = mapCurationToScoredPages(pages, curationResult)
    const home = result.find(p => p.url === 'https://example.com/')!
    expect(home.metaDescription).toBe('Homepage.')
  })

  it('sets includeReasons from LLM reason', () => {
    const result = mapCurationToScoredPages(pages, curationResult)
    const home = result.find(p => p.url === 'https://example.com/')!
    expect(home.includeReasons).toEqual(['Main entry point'])
  })

  it('preserves all input pages in output', () => {
    const result = mapCurationToScoredPages(pages, curationResult)
    expect(result).toHaveLength(pages.length)
  })

  it('sets score=100 for selected, score=0 for excluded', () => {
    const result = mapCurationToScoredPages(pages, curationResult)
    expect(result.find(p => p.url === 'https://example.com/')!.score).toBe(100)
    expect(result.find(p => p.url === 'https://example.com/about')!.score).toBe(0)
  })
})
