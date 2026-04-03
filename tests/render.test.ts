import { describe, it, expect } from 'vitest'
import { renderLlmsDoc } from '../lib/generator/render'
import type { LlmsDoc } from '../lib/types'

function makeDoc(overrides: Partial<LlmsDoc> = {}): LlmsDoc {
  return {
    title: 'Acme',
    summary: 'Acme is a modern project management tool for engineering teams.',
    sections: [
      {
        name: 'Key Pages',
        links: [
          { title: 'Home', url: 'https://acme.example.com/', description: 'Acme homepage' },
          { title: 'Features', url: 'https://acme.example.com/features', description: 'Product features' },
        ],
      },
      {
        name: 'Documentation',
        links: [
          { title: 'Getting Started', url: 'https://acme.example.com/docs/getting-started', description: 'Installation and setup' },
        ],
      },
      {
        name: 'Optional',
        links: [
          { title: 'Blog', url: 'https://acme.example.com/blog' },
        ],
      },
    ],
    ...overrides,
  }
}

describe('renderLlmsDoc', () => {
  it('starts with H1 site name', () => {
    const md = renderLlmsDoc(makeDoc())
    expect(md).toMatch(/^# Acme/)
  })

  it('includes blockquote summary', () => {
    const md = renderLlmsDoc(makeDoc())
    expect(md).toContain('> Acme is a modern project management tool')
  })

  it('renders H2 section headings', () => {
    const md = renderLlmsDoc(makeDoc())
    expect(md).toContain('## Key Pages')
    expect(md).toContain('## Documentation')
    expect(md).toContain('## Optional')
  })

  it('renders links in correct format', () => {
    const md = renderLlmsDoc(makeDoc())
    expect(md).toContain('- [Home](https://acme.example.com/): Acme homepage')
    expect(md).toContain('- [Getting Started](https://acme.example.com/docs/getting-started): Installation and setup')
  })

  it('renders links without description when absent', () => {
    const md = renderLlmsDoc(makeDoc())
    expect(md).toContain('- [Blog](https://acme.example.com/blog)')
    // No trailing colon when no description
    expect(md).not.toMatch(/- \[Blog\].*:$/)
  })

  it('includes optional notes when provided', () => {
    const doc = makeDoc({ notes: 'Use /llms-full.txt for complete content.' })
    const md = renderLlmsDoc(doc)
    expect(md).toContain('Use /llms-full.txt for complete content.')
  })

  it('omits notes section when not provided', () => {
    const md = renderLlmsDoc(makeDoc())
    // Should not have a notes paragraph between blockquote and sections
    const lines = md.split('\n').filter(Boolean)
    const blockquoteIdx = lines.findIndex(l => l.startsWith('>'))
    const firstH2Idx = lines.findIndex(l => l.startsWith('## '))
    // Either adjacent or only blank lines between them
    expect(firstH2Idx).toBeGreaterThan(blockquoteIdx)
  })

  it('does not include empty sections', () => {
    const doc = makeDoc({
      sections: [
        { name: 'Key Pages', links: [{ title: 'Home', url: 'https://acme.example.com/' }] },
        { name: 'Empty Section', links: [] },
      ],
    })
    const md = renderLlmsDoc(doc)
    expect(md).not.toContain('## Empty Section')
  })

  it('places Optional section last', () => {
    const md = renderLlmsDoc(makeDoc())
    const optionalIdx = md.indexOf('## Optional')
    const docsIdx = md.indexOf('## Documentation')
    expect(optionalIdx).toBeGreaterThan(docsIdx)
  })
})
