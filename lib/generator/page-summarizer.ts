import OpenAI from 'openai'
import type { RawPage } from '../types'

export const SUMMARY_PROMPT_VERSION = 1

const MODEL = process.env.OPENAI_MODEL ?? 'gpt-5.4-nano'
const FALLBACK_MODEL = 'gpt-4.1-nano'

let client: OpenAI | null = null
function getClient(): OpenAI | null {
  const apiKey = process.env.OPENAI_API_KEY
  if (!apiKey) return null
  if (!client) client = new OpenAI({ apiKey })
  return client
}

export async function summarizePage(page: RawPage): Promise<string | null> {
  const ai = getClient()
  if (!ai) return null

  const content = page.normalizedText.slice(0, 2000).trim()
  if (!content) return null

  const prompt = `Summarize this web page in 3-5 sentences for an AI reading assistant.
Cover what the page is about, who it is for, and what key information it contains.
Be specific — avoid phrases like "this page explains" or "you can find".

URL: ${page.url}
Title: ${page.title || '(no title)'}
H1: ${page.h1 || '(none)'}
Headings: ${page.headings.slice(0, 5).join(' | ') || '(none)'}
Content:
${content}`

  for (const model of [MODEL, FALLBACK_MODEL]) {
    try {
      const res = await ai.chat.completions.create({
        model,
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.2,
        max_tokens: 200,
      })
      const text = res.choices[0]?.message?.content?.trim()
      if (text) return text
    } catch (err: unknown) {
      const status = (err as { status?: number }).status
      if (status === 404 || status === 400) continue
      // Network or rate-limit errors: return null, let caller handle fallback
      return null
    }
  }

  return null
}
