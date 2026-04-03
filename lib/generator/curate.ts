import OpenAI from 'openai'
import type { RawPage, ScoredPage } from '../types'

interface CuratedPage {
  url: string
  section: string
  description: string
  reason: string
}

interface CurationResult {
  siteName: string
  siteSummary: string
  selectedPages: CuratedPage[]
}

export const ALLOWED_SECTIONS = [
  'Key Pages',
  'Documentation',
  'Pricing',
  'Support',
  'Policies',
  'Company',
  'Resources',
  'Optional',
] as const

const MODEL = process.env.OPENAI_MODEL ?? 'gpt-5.4-nano'
const FALLBACK_MODEL = 'gpt-4.1-nano'

let client: OpenAI | null = null
function getClient(): OpenAI | null {
  const apiKey = process.env.OPENAI_API_KEY
  if (!apiKey) return null
  if (!client) client = new OpenAI({ apiKey })
  return client
}

function buildPageList(candidates: RawPage[], summaries: Map<string, string>): string {
  return candidates
    .map(p => {
      const summary =
        summaries.get(p.canonicalUrl) ??
        summaries.get(p.url) ??
        p.normalizedText.slice(0, 400).replace(/\s+/g, ' ').trim()
      return `URL: ${p.url}\nTitle: ${p.title || '(no title)'}\nH1: ${p.h1 || '(none)'}\nSummary: ${summary || '(no content)'}`
    })
    .join('\n\n---\n\n')
}

function buildPrompt(siteUrl: string, pageList: string): string {
  const sections = ALLOWED_SECTIONS.join(', ')

  return `You are curating an llms.txt file for ${siteUrl}.

Select 20-25 pages that best represent what this site is and who it is for.
For each selected page assign exactly one section from this fixed list: ${sections}.
Write a one-sentence description per selected page (under 20 words).
Write a 1-2 sentence site summary for the blockquote.

Rules:
- Only select URLs from the candidate list — do not invent URLs
- Each URL must appear at most once across all selectedPages
- "Optional" is for lower-priority pages; it always appears last
- Prefer pages that explain what the site does over settings/utility pages
- Section names must exactly match one of: ${sections}

Respond with valid JSON matching this schema exactly:
{
  "siteName": string,
  "siteSummary": string,
  "selectedPages": [{ "url": string, "section": string, "description": string, "reason": string }]
}

Candidate pages:
${pageList}`
}

function validateResult(result: unknown, candidateUrls: Set<string>): CurationResult | null {
  if (!result || typeof result !== 'object') return null
  const r = result as Record<string, unknown>

  if (typeof r.siteName !== 'string' || !r.siteName) return null
  if (typeof r.siteSummary !== 'string' || !r.siteSummary) return null
  if (!Array.isArray(r.selectedPages) || r.selectedPages.length < 1) return null

  const validPages: CuratedPage[] = []
  for (const p of r.selectedPages) {
    if (!p || typeof p !== 'object') continue
    const page = p as Record<string, unknown>
    if (typeof page.url !== 'string' || !candidateUrls.has(page.url)) continue
    if (typeof page.section !== 'string' || !(ALLOWED_SECTIONS as readonly string[]).includes(page.section)) continue
    if (typeof page.description !== 'string') continue
    validPages.push({
      url: page.url,
      section: page.section,
      description: page.description || '',
      reason: typeof page.reason === 'string' ? page.reason : '',
    })
  }

  if (validPages.length < 1) return null

  return {
    siteName: r.siteName,
    siteSummary: r.siteSummary,
    selectedPages: validPages,
  }
}

export async function curateSite(
  candidates: RawPage[],
  siteUrl: string,
  summaries: Map<string, string>
): Promise<CurationResult | null> {
  const ai = getClient()
  if (!ai) return null

  const candidateUrls = new Set(candidates.map(p => p.url))
  const pageList = buildPageList(candidates, summaries)
  const prompt = buildPrompt(siteUrl, pageList)

  for (const model of [MODEL, FALLBACK_MODEL]) {
    try {
      const res = await ai.chat.completions.create({
        model,
        messages: [{ role: 'user', content: prompt }],
        response_format: { type: 'json_object' },
        temperature: 0.2,
        max_tokens: 4000,
      })

      const content = res.choices[0]?.message?.content
      if (!content) continue

      let parsed: unknown
      try {
        parsed = JSON.parse(content)
      } catch {
        continue
      }

      const validated = validateResult(parsed, candidateUrls)
      if (validated) return validated
    } catch (err: unknown) {
      const status = (err as { status?: number }).status
      if (status === 404 || status === 400) continue
      throw err
    }
  }

  return null
}

export function mapCurationToScoredPages(
  allPages: RawPage[],
  result: CurationResult
): ScoredPage[] {
  const selectedMap = new Map(result.selectedPages.map(p => [p.url, p]))

  return allPages.map(page => {
    const curated = selectedMap.get(page.url)
    if (curated) {
      return {
        ...page,
        score: 100,
        included: true,
        section: curated.section,
        includeReasons: [curated.reason || curated.section],
        excludeReasons: [],
        metaDescription: curated.description || page.metaDescription,
      } as ScoredPage
    }
    return {
      ...page,
      score: 0,
      included: false,
      section: 'Key Pages',
      includeReasons: [],
      excludeReasons: ['Not selected'],
    } as ScoredPage
  })
}
