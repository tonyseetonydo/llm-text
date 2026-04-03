/**
 * Extended E2E eval — 16 sites across diverse archetypes.
 * Documents expectations per archetype and checks them automatically.
 * Run with: bun run scripts/eval-extended.ts
 */

import { runPipeline } from '../lib/pipeline'
import { validateLlmsTxt } from '../lib/generator/validate'
import type { ScoredPage } from '../lib/types'

const GENERIC_SUMMARY_RE = /^curated overview of key pages from/i

interface SiteSpec {
  url: string
  label: string
  archetype: string
  // Per-site expectations (checked in addition to universal spec checks)
  expect: {
    minPages?: number            // minimum included pages
    maxPages?: number            // maximum included pages (quality cap)
    mustIncludeSection?: string  // a section name that must appear in output
    mustIncludePath?: string     // a URL path substring that must be in selected pages
    knownEdgeCase?: string       // known limitation — skip C8 homepage check
  }
}

const TEST_SITES: SiteSpec[] = [
  // --- DOCS SITES ---
  {
    url: 'https://nextjs.org',
    label: 'Next.js',
    archetype: 'docs-heavy',
    expect: { minPages: 10, mustIncludeSection: 'Documentation', mustIncludePath: '/docs' },
  },
  {
    url: 'https://vitejs.dev',
    label: 'Vite',
    archetype: 'docs-small',
    expect: { minPages: 5, mustIncludeSection: 'Documentation', mustIncludePath: '/guide' },
  },
  {
    url: 'https://tailwindcss.com',
    label: 'Tailwind CSS',
    archetype: 'docs-marketing',
    expect: { minPages: 5, mustIncludeSection: 'Documentation', mustIncludePath: '/docs' },
  },
  {
    url: 'https://docs.python.org/3',
    label: 'Python Docs',
    archetype: 'docs-large-stdlib',
    expect: { minPages: 3, mustIncludeSection: 'Documentation' },
  },
  // --- SAAS / PRODUCT ---
  {
    url: 'https://linear.app',
    label: 'Linear',
    archetype: 'saas-product',
    expect: { minPages: 10, mustIncludeSection: 'Pricing', mustIncludePath: '/pricing' },
  },
  {
    url: 'https://stripe.com',
    label: 'Stripe',
    archetype: 'saas-enterprise',
    expect: { minPages: 10, mustIncludeSection: 'Pricing', mustIncludePath: '/pricing' },
  },
  {
    url: 'https://vercel.com',
    label: 'Vercel',
    archetype: 'saas-devtools',
    expect: { minPages: 8, mustIncludeSection: 'Pricing', mustIncludePath: '/pricing' },
  },
  {
    url: 'https://github.com',
    label: 'GitHub',
    archetype: 'saas-platform',
    expect: { minPages: 5, mustIncludePath: '/features' },
  },
  // --- INSTITUTIONAL / COMPANY ---
  {
    url: 'https://www.ycombinator.com',
    label: 'Y Combinator',
    archetype: 'institutional',
    expect: { minPages: 5, mustIncludeSection: 'Company' },
  },
  {
    url: 'https://www.anthropic.com',
    label: 'Anthropic',
    archetype: 'ai-company',
    expect: { minPages: 5, mustIncludePath: '/claude' },
  },
  // --- BLOGS / EDITORIAL ---
  {
    url: 'https://simonwillison.net',
    label: 'Simon Willison',
    archetype: 'personal-blog',
    expect: { minPages: 3 },
  },
  {
    url: 'https://paulgraham.com',
    label: 'Paul Graham',
    archetype: 'blog-minimal',
    expect: { minPages: 3, knownEdgeCase: 'bare domain redirects to www — homepage URL mismatch' },
  },
  {
    url: 'https://www.theverge.com',
    label: 'The Verge',
    archetype: 'editorial-news',
    expect: { minPages: 3, maxPages: 25 },
  },
  // --- HELP CENTER / SUPPORT ---
  {
    url: 'https://help.shopify.com',
    label: 'Shopify Help',
    archetype: 'help-center',
    expect: { minPages: 3, mustIncludeSection: 'Support' },
  },
  // --- SMALL / MINIMAL ---
  {
    url: 'https://prettier.io',
    label: 'Prettier',
    archetype: 'oss-tool-small',
    expect: { minPages: 3 },
  },
  {
    url: 'https://bun.sh',
    label: 'Bun',
    archetype: 'oss-tool-docs',
    expect: { minPages: 5 },
  },
]

interface CheckResult {
  name: string
  pass: boolean
  detail?: string
}

function checkSpec(
  markdown: string,
  pages: (ScoredPage & { title: string | null })[],
  spec: SiteSpec
): CheckResult[] {
  const lines = markdown.split('\n')
  const checks: CheckResult[] = []

  const h1Lines = lines.filter(l => l.startsWith('# ') && !l.startsWith('## '))
  checks.push({ name: 'SPEC: has H1', pass: h1Lines.length === 1, detail: h1Lines[0] })

  const bqLines = lines.filter(l => l.startsWith('> '))
  checks.push({ name: 'SPEC: has blockquote', pass: bqLines.length > 0, detail: bqLines[0]?.slice(2, 80) })

  const h2Lines = lines.filter(l => l.startsWith('## '))
  checks.push({ name: 'SPEC: has ≥1 H2', pass: h2Lines.length > 0, detail: h2Lines.map(l => l.slice(3)).join(', ') })

  // No empty sections
  let hasEmptySection = false
  let inSection = false, sectionLinks = 0
  for (const line of lines) {
    if (line.startsWith('## ')) {
      if (inSection && sectionLinks === 0) { hasEmptySection = true; break }
      inSection = true; sectionLinks = 0
    } else if (line.startsWith('- [')) sectionLinks++
  }
  if (inSection && sectionLinks === 0) hasEmptySection = true
  checks.push({ name: 'SPEC: no empty sections', pass: !hasEmptySection })

  // No duplicate URLs
  const includedUrls = pages.filter(p => p.included).map(p => p.url)
  const uniqueUrls = new Set(includedUrls)
  checks.push({ name: 'SPEC: no duplicate URLs', pass: uniqueUrls.size === includedUrls.length })

  // No utility pages
  const badPatterns = /\/(login|signin|signup|register|cart|checkout|search|admin)(\/|$|\?)/i
  const badPages = pages.filter(p => p.included && badPatterns.test(p.url))
  checks.push({ name: 'INTEGRITY: no utility pages', pass: badPages.length === 0,
    detail: badPages.map(p => p.url).join(', ') || undefined })

  // Homepage included (skip if known edge case)
  if (!spec.expect.knownEdgeCase) {
    const origin = pages[0]?.url ? new URL(pages[0].url).origin : ''
    const hasHome = pages.some(p => p.included && (p.url === origin + '/' || p.url === origin))
    checks.push({ name: 'QUALITY: homepage included', pass: hasHome })
  }

  // Min pages
  const includedCount = pages.filter(p => p.included).length
  const minPages = spec.expect.minPages ?? 3
  checks.push({ name: `QUALITY: ≥${minPages} pages`, pass: includedCount >= minPages,
    detail: `${includedCount} selected` })

  // Max pages (curation cap)
  if (spec.expect.maxPages) {
    checks.push({ name: `QUALITY: ≤${spec.expect.maxPages} pages`, pass: includedCount <= spec.expect.maxPages,
      detail: `${includedCount} selected` })
  }

  // Must include section
  if (spec.expect.mustIncludeSection) {
    const sectionPresent = h2Lines.some(l => l.includes(spec.expect.mustIncludeSection!))
    checks.push({ name: `QUALITY: has ${spec.expect.mustIncludeSection} section`,
      pass: sectionPresent, detail: h2Lines.map(l => l.slice(3)).join(', ') })
  }

  // Must include path
  if (spec.expect.mustIncludePath) {
    const path = spec.expect.mustIncludePath
    const hasPath = pages.some(p => p.included && p.url.includes(path))
    checks.push({ name: `QUALITY: includes *${path}*`, pass: hasPath,
      detail: hasPath ? undefined : `no selected page contains "${path}"` })
  }

  // Description completeness — LLM should write a description for every included page
  const includedPages = pages.filter(p => p.included)
  const missingDesc = includedPages.filter(p => !p.metaDescription || p.metaDescription.trim() === '')
  checks.push({ name: 'QUALITY: all pages have descriptions', pass: missingDesc.length === 0,
    detail: missingDesc.length > 0 ? `${missingDesc.length} pages missing description` : undefined })

  // Non-generic summary — LLM should write a real summary, not the fallback boilerplate
  const summaryText = bqLines[0]?.slice(2) ?? ''
  const isGeneric = GENERIC_SUMMARY_RE.test(summaryText.trim())
  checks.push({ name: 'QUALITY: non-generic summary', pass: !isGeneric,
    detail: isGeneric ? summaryText.slice(0, 80) : undefined })

  // Validate
  const origin = pages[0]?.url ? new URL(pages[0].url).origin : ''
  const validation = validateLlmsTxt(markdown, origin)
  checks.push({ name: 'VALIDATE: spec check', pass: validation.valid,
    detail: validation.errors.join('; ') || undefined })

  return checks
}

/** Run tasks with a bounded worker pool, preserving order of results. */
async function runPool<T>(tasks: Array<() => Promise<T>>, limit: number): Promise<PromiseSettledResult<T>[]> {
  const results: PromiseSettledResult<T>[] = new Array(tasks.length)
  let next = 0
  async function worker() {
    while (next < tasks.length) {
      const i = next++
      try { results[i] = { status: 'fulfilled', value: await tasks[i]() } }
      catch (e) { results[i] = { status: 'rejected', reason: e } }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, worker))
  return results
}

async function main() {
  const args = process.argv.slice(2)
  const concurrencyArg = args.find(a => a.startsWith('--concurrency=') || a.startsWith('-c='))
  const concurrency = concurrencyArg ? parseInt(concurrencyArg.split('=')[1]) : 4
  const filter = args.find(a => !a.startsWith('-'))

  const sites = filter
    ? TEST_SITES.filter(s => s.url.includes(filter) || s.label.toLowerCase().includes(filter.toLowerCase()))
    : TEST_SITES

  console.log(`\nllms.txt Generator — Extended E2E Eval (${sites.length} sites, concurrency=${concurrency})\n`)

  type Row = { site: string; archetype: string; checks: CheckResult[]; durationMs: number; included: number; analyzed: number; sections: string; edgeCase?: string; error?: string }

  let done = 0
  const tasks = sites.map(site => () => {
    const start = Date.now()
    return runPipeline(site.url, { maxPages: 60, maxDepth: 3 })
      .then(result => {
        const durationMs = Date.now() - start
        const checks = checkSpec(result.markdown, result.pages as (ScoredPage & { title: string | null })[], site)
        const pass = checks.filter(c => c.pass).length
        const inc = result.pages.filter(p => p.included).length
        const sectionNames = [...new Set(result.pages.filter(p => p.included).map(p => p.section))].filter(Boolean).join(', ')
        process.stdout.write(`  ${site.label.padEnd(20)} ${pass}/${checks.length}  ${inc}pg  ${durationMs}ms  [${++done}/${sites.length}]\n`)
        return { site: site.label, archetype: site.archetype, checks, durationMs, included: inc, analyzed: result.pages.length, sections: sectionNames, edgeCase: site.expect.knownEdgeCase } as Row
      })
      .catch(err => {
        const durationMs = Date.now() - start
        process.stdout.write(`  ${site.label.padEnd(20)} ERROR  ${durationMs}ms  [${++done}/${sites.length}]\n`)
        const failChecks: CheckResult[] = Array.from({ length: 11 }, (_, i) => ({ name: `check-${i+1}`, pass: false }))
        return { site: site.label, archetype: site.archetype, checks: failChecks, durationMs, included: 0, analyzed: 0, sections: '', error: String(err) } as Row
      })
  })

  const settled = await runPool(tasks, concurrency)
  const rows: Row[] = settled.map(s => s.status === 'fulfilled' ? s.value : (s as PromiseRejectedResult).reason)

  let totalPass = 0, totalChecks = 0
  for (const r of rows) { totalPass += r.checks.filter(c => c.pass).length; totalChecks += r.checks.length }

  // Detailed results
  console.log('\n── Results ──────────────────────────────────────────────────────────────────')
  for (const row of rows) {
    const passCount = row.checks.filter(c => c.pass).length
    const allPass = passCount === row.checks.length
    console.log(`\n${allPass ? '✓' : '✗'} ${row.site} [${row.archetype}]`)
    console.log(`  ${row.included} pages selected / ${row.analyzed} analyzed  |  ${row.durationMs}ms`)
    console.log(`  Sections: ${row.sections || 'n/a'}`)
    if (row.edgeCase) console.log(`  ⚠ Known edge case: ${row.edgeCase}`)
    if (row.error) console.log(`  ✗ Error: ${row.error}`)
    for (const c of row.checks.filter(ch => !ch.pass)) {
      console.log(`  ✗ ${c.name}${c.detail ? ': ' + c.detail : ''}`)
    }
  }

  // Summary table
  console.log('\n── Summary ──────────────────────────────────────────────────────────────────')
  console.log(`${'Site'.padEnd(22)} ${'Archetype'.padEnd(20)} Pages  Sections`)
  console.log('─'.repeat(75))
  for (const row of rows) {
    const pass = row.checks.filter(c => c.pass).length
    const icon = pass === row.checks.length ? '✓' : '✗'
    console.log(`${icon} ${row.site.padEnd(20)} ${row.archetype.padEnd(20)} ${String(row.included).padStart(3)}/${String(row.analyzed).padStart(3)}  ${row.sections.slice(0, 35)}`)
  }
  console.log('─'.repeat(75))

  const fullPass = rows.filter(r => r.checks.every(c => c.pass)).length
  console.log(`\n${fullPass}/${rows.length} sites fully passed  |  ${totalPass}/${totalChecks} checks passed`)

  if (fullPass < Math.ceil(rows.length * 0.75)) {
    console.log('⚠  Less than 75% of sites fully passed.\n')
    process.exit(1)
  } else {
    console.log('✓  Eval passed.\n')
  }
}

main().catch(err => { console.error('Eval crashed:', err); process.exit(1) })
