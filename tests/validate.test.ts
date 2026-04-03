import { describe, it, expect } from 'vitest'
import { validateLlmsTxt, ValidationResult } from '../lib/generator/validate'

const VALID_MD = `# Acme

> Acme is a modern project management tool.

## Key Pages

- [Home](https://acme.example.com/): The homepage
- [About](https://acme.example.com/about): About us

## Optional

- [Blog](https://acme.example.com/blog): Latest posts
`

describe('validateLlmsTxt', () => {
  it('passes a valid llms.txt', () => {
    const result = validateLlmsTxt(VALID_MD, 'https://acme.example.com')
    expect(result.valid).toBe(true)
    expect(result.errors.length).toBe(0)
  })

  it('fails when H1 is missing', () => {
    const md = `> Summary here\n\n## Key Pages\n\n- [Home](https://acme.example.com/)\n`
    const result = validateLlmsTxt(md, 'https://acme.example.com')
    expect(result.valid).toBe(false)
    expect(result.errors.some(e => e.includes('H1'))).toBe(true)
  })

  it('fails when blockquote summary is missing', () => {
    const md = `# Acme\n\n## Key Pages\n\n- [Home](https://acme.example.com/)\n`
    const result = validateLlmsTxt(md, 'https://acme.example.com')
    expect(result.valid).toBe(false)
    expect(result.errors.some(e => e.toLowerCase().includes('summary'))).toBe(true)
  })

  it('fails when no sections exist', () => {
    const md = `# Acme\n\n> Summary here\n`
    const result = validateLlmsTxt(md, 'https://acme.example.com')
    expect(result.valid).toBe(false)
    expect(result.errors.some(e => e.toLowerCase().includes('section'))).toBe(true)
  })

  it('fails when duplicate URLs are present', () => {
    const md = `# Acme\n\n> Summary\n\n## Key Pages\n\n- [Home](https://acme.example.com/)\n- [Also Home](https://acme.example.com/)\n`
    const result = validateLlmsTxt(md, 'https://acme.example.com')
    expect(result.valid).toBe(false)
    expect(result.errors.some(e => e.toLowerCase().includes('duplicate'))).toBe(true)
  })

  it('warns about cross-origin URLs', () => {
    const md = `# Acme\n\n> Summary\n\n## Key Pages\n\n- [External](https://other.com/page)\n`
    const result = validateLlmsTxt(md, 'https://acme.example.com')
    expect(result.warnings.some(w => w.toLowerCase().includes('origin'))).toBe(true)
  })

  it('returns valid=true for minimal valid doc', () => {
    const md = `# My Site\n\n> A brief summary.\n\n## Key Pages\n\n- [Home](https://mysite.com/)\n`
    const result = validateLlmsTxt(md, 'https://mysite.com')
    expect(result.valid).toBe(true)
  })
})
