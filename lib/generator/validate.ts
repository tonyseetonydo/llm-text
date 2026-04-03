export interface ValidationResult {
  valid: boolean
  errors: string[]
  warnings: string[]
}

export function validateLlmsTxt(markdown: string, siteUrl: string): ValidationResult {
  const errors: string[] = []
  const warnings: string[] = []

  const lines = markdown.split('\n')

  // Check H1
  const h1Line = lines.find(l => l.startsWith('# '))
  if (!h1Line) {
    errors.push('Missing required H1 heading (# Site Name)')
  }

  // Check blockquote summary
  const blockquoteLine = lines.find(l => l.startsWith('> '))
  if (!blockquoteLine) {
    errors.push('Missing required summary (> blockquote)')
  }

  // Check at least one H2 section
  const h2Lines = lines.filter(l => l.startsWith('## '))
  if (h2Lines.length === 0) {
    errors.push('Missing required sections (## Section Name with links)')
  }

  // Extract all URLs from link list items
  const linkRegex = /- \[.*?\]\((https?:\/\/[^\s)]+)\)/g
  const urls: string[] = []
  let match: RegExpExecArray | null
  while ((match = linkRegex.exec(markdown)) !== null) {
    urls.push(match[1])
  }

  // Check for duplicate URLs
  const seen = new Set<string>()
  for (const url of urls) {
    if (seen.has(url)) {
      errors.push(`Duplicate URL detected: ${url}`)
    }
    seen.add(url)
  }

  // Check for cross-origin URLs (warn, not error)
  try {
    const base = new URL(siteUrl)
    for (const url of urls) {
      try {
        const u = new URL(url)
        if (u.hostname !== base.hostname) {
          warnings.push(`Cross-origin URL found: ${url} (expected ${base.hostname})`)
        }
      } catch {
        // ignore invalid URLs
      }
    }
  } catch {
    // ignore invalid siteUrl
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  }
}
