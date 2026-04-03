export interface RawPage {
  url: string
  canonicalUrl: string
  httpStatus: number
  title: string
  h1: string
  metaDescription: string
  headings: string[]
  normalizedText: string
  internalLinks: string[]
  inTopNav: boolean
  inFooter: boolean
  crawlDepth: number
}

export interface ScoredPage extends RawPage {
  score: number
  included: boolean
  section: string
  includeReasons: string[]
  excludeReasons: string[]
}

export interface LlmsLink {
  title: string
  url: string
  description?: string
}

export interface LlmsSection {
  name: string
  links: LlmsLink[]
}

export interface LlmsDoc {
  title: string
  summary: string
  notes?: string
  sections: LlmsSection[]
}

export interface CrawlResult {
  siteUrl: string
  siteName: string
  pages: ScoredPage[]
  doc: LlmsDoc
  markdown: string
  warnings: string[]
}
