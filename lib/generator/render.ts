import type { LlmsDoc } from '../types'

const OPTIONAL_SECTION = 'Optional'

export function renderLlmsDoc(doc: LlmsDoc): string {
  const lines: string[] = []

  // H1
  lines.push(`# ${doc.title}`)
  lines.push('')

  // Blockquote summary
  lines.push(`> ${doc.summary}`)
  lines.push('')

  // Optional notes
  if (doc.notes) {
    lines.push(doc.notes)
    lines.push('')
  }

  // Sort sections: Optional always last
  const sorted = [...doc.sections].sort((a, b) => {
    if (a.name === OPTIONAL_SECTION) return 1
    if (b.name === OPTIONAL_SECTION) return -1
    return 0
  })

  for (const section of sorted) {
    // Skip empty sections
    if (section.links.length === 0) continue

    lines.push(`## ${section.name}`)
    lines.push('')

    for (const link of section.links) {
      const desc = link.description ? `: ${link.description}` : ''
      lines.push(`- [${link.title}](${link.url})${desc}`)
    }

    lines.push('')
  }

  // Trim trailing blank line
  while (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop()
  }
  lines.push('')

  return lines.join('\n')
}
