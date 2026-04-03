/**
 * E2E eval suite — runs the pipeline against 8 real websites and checks
 * spec compliance + quality criteria. Run with: bun run eval
 */

import { runPipeline } from '../lib/pipeline'
import { validateLlmsTxt } from '../lib/generator/validate'

const TEST_SITES = [
  { url: 'https://nextjs.org',            label: 'Next.js',      archetype: 'docs-heavy' },
  { url: 'https://vitejs.dev',            label: 'Vite',         archetype: 'docs-small' },
  { url: 'https://linear.app',            label: 'Linear',       archetype: 'saas-marketing' },
  { url: 'https://stripe.com',            label: 'Stripe',       archetype: 'saas-enterprise' },
  { url: 'https://paulgraham.com',        label: 'Paul Graham',  archetype: 'blog-minimal' },
  { url: 'https://www.ycombinator.com',   label: 'YC',           archetype: 'institutional' },
  { url: 'https://tailwindcss.com',       label: 'Tailwind CSS', archetype: 'docs-marketing' },
  { url: 'https://simonwillison.net',     label: 'Simon Willison', archetype: 'personal-blog' },
]

interface CheckResult {
  name: string
  pass: boolean
  detail?: string
}

function checkSpec(markdown: string, pages: { url: string; included: boolean; title: string | null }[]): CheckResult[] {
  const lines = markdown.split('\n')
  const checks: CheckResult[] = []

  // SPEC: has H1
  const h1Lines = lines.filter(l => l.startsWith('# ') && !l.startsWith('## '))
  checks.push({ name: 'SPEC: has H1', pass: h1Lines.length === 1, detail: h1Lines[0] })

  // SPEC: has blockquote summary
  const bqLines = lines.filter(l => l.startsWith('> '))
  checks.push({ name: 'SPEC: has blockquote summary', pass: bqLines.length > 0, detail: bqLines[0]?.slice(2, 80) })

  // SPEC: has at least one H2 section
  const h2Lines = lines.filter(l => l.startsWith('## '))
  checks.push({ name: 'SPEC: has ≥1 H2 section', pass: h2Lines.length > 0, detail: h2Lines.join(', ') })

  // SPEC: no empty sections (every H2 must have at least one link)
  let hasEmptySection = false
  let inSection = false
  let sectionLinks = 0
  for (const line of lines) {
    if (line.startsWith('## ')) {
      if (inSection && sectionLinks === 0) { hasEmptySection = true; break }
      inSection = true; sectionLinks = 0
    } else if (line.startsWith('- [')) {
      sectionLinks++
    }
  }
  if (inSection && sectionLinks === 0) hasEmptySection = true
  checks.push({ name: 'SPEC: no empty sections', pass: !hasEmptySection })

  // SPEC: no duplicate URLs in included pages
  const includedUrls = pages.filter(p => p.included).map(p => p.url)
  const uniqueUrls = new Set(includedUrls)
  checks.push({ name: 'SPEC: no duplicate URLs', pass: uniqueUrls.size === includedUrls.length,
    detail: uniqueUrls.size < includedUrls.length ? `${includedUrls.length - uniqueUrls.size} duplicates` : undefined })

  // INTEGRITY: all included URLs are non-empty
  const emptyUrls = pages.filter(p => p.included && !p.url)
  checks.push({ name: 'INTEGRITY: no empty URLs', pass: emptyUrls.length === 0 })

  // INTEGRITY: no login/cart/search pages included
  const badPatterns = /\/(login|signin|signup|register|cart|checkout|search|admin)(\/|$|\?)/i
  const badPages = pages.filter(p => p.included && badPatterns.test(p.url))
  checks.push({ name: 'INTEGRITY: no utility pages included', pass: badPages.length === 0,
    detail: badPages.map(p => p.url).join(', ') || undefined })

  // QUALITY: homepage is included
  const siteOrigin = pages[0]?.url ? new URL(pages[0].url).origin : ''
  const hasHomepage = pages.some(p => p.included && (p.url === siteOrigin + '/' || p.url === siteOrigin))
  checks.push({ name: 'QUALITY: homepage included', pass: hasHomepage })

  // QUALITY: has ≥3 pages total
  const includedCount = pages.filter(p => p.included).length
  checks.push({ name: 'QUALITY: ≥3 pages selected', pass: includedCount >= 3,
    detail: `${includedCount} pages selected` })

  // validate() agrees
  const siteOriginForValidation = pages[0]?.url ? new URL(pages[0].url).origin : ''
  const validation = validateLlmsTxt(markdown, siteOriginForValidation)
  checks.push({ name: 'VALIDATE: passes spec check', pass: validation.valid,
    detail: validation.errors.join('; ') || undefined })

  return checks
}

function renderTable(rows: { site: string; archetype: string; checks: CheckResult[]; durationMs: number; error?: string }[]) {
  const checkNames = rows[0]?.checks.map(c => c.name) ?? []

  // Header
  const sitePad = 16
  const archPad = 14
  const checkPad = 6

  const header = [
    'Site'.padEnd(sitePad),
    'Archetype'.padEnd(archPad),
    ...checkNames.map((_, i) => `C${i + 1}`.padStart(checkPad)),
    'Pass'.padStart(6),
    'ms'.padStart(7),
  ].join(' ')
  console.log('\n' + header)
  console.log('─'.repeat(header.length))

  for (const row of rows) {
    const passCount = row.checks.filter(c => c.pass).length
    const line = [
      row.site.slice(0, sitePad).padEnd(sitePad),
      row.archetype.slice(0, archPad).padEnd(archPad),
      ...row.checks.map(c => (c.pass ? '✓' : '✗').padStart(checkPad)),
      `${passCount}/${row.checks.length}`.padStart(6),
      `${row.durationMs}`.padStart(7),
    ].join(' ')
    console.log(line)

    // Show failures inline
    if (row.error) {
      console.log(`  ERROR: ${row.error}`)
    } else {
      for (const c of row.checks.filter(ch => !ch.pass)) {
        console.log(`  ✗ ${c.name}${c.detail ? ': ' + c.detail : ''}`)
      }
    }
  }

  console.log('─'.repeat(header.length))
  const legend = checkNames.map((n, i) => `C${i + 1}=${n.replace(/^(SPEC|INTEGRITY|QUALITY|VALIDATE): /, '')}`).join('  ')
  console.log('\nLegend: ' + legend)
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
  const siteArg = args.find(a => !a.startsWith('-'))

  const sites = siteArg
    ? TEST_SITES.filter(s => s.url.includes(siteArg) || s.label.toLowerCase().includes(siteArg.toLowerCase()))
    : TEST_SITES

  console.log(`\nllms.txt Generator — E2E Eval Suite`)
  console.log(`Running ${sites.length} site(s) with concurrency=${concurrency}...\n`)

  let done = 0
  const tasks = sites.map(site => () => {
    const start = Date.now()
    return runPipeline(site.url, { maxPages: 60, maxDepth: 3 })
      .then(result => {
        const durationMs = Date.now() - start
        const checks = checkSpec(result.markdown, result.pages)
        const pass = checks.filter(c => c.pass).length
        process.stdout.write(`  ${site.label.padEnd(18)} ${pass}/${checks.length} checks  ${durationMs}ms  [${++done}/${sites.length}]\n`)
        return { site: site.label, archetype: site.archetype, checks, durationMs }
      })
      .catch(err => {
        const durationMs = Date.now() - start
        process.stdout.write(`  ${site.label.padEnd(18)} ERROR  ${durationMs}ms  [${++done}/${sites.length}]\n`)
        const failChecks: CheckResult[] = Array.from({ length: 10 }, (_, i) => ({ name: `check-${i + 1}`, pass: false }))
        return { site: site.label, archetype: site.archetype, checks: failChecks, durationMs, error: String(err) }
      })
  })

  const settled = await runPool(tasks, concurrency)
  const results = settled.map(s => s.status === 'fulfilled' ? s.value : (s as PromiseRejectedResult).reason)

  let totalPass = 0, totalChecks = 0
  for (const r of results) { totalPass += r.checks.filter((c: CheckResult) => c.pass).length; totalChecks += r.checks.length }

  renderTable(results)

  const sitesWithAllPass = results.filter((r: { checks: CheckResult[] }) => r.checks.every(c => c.pass)).length
  console.log(`\nSummary: ${sitesWithAllPass}/${results.length} sites fully passed  |  ${totalPass}/${totalChecks} total checks passed`)

  if (sitesWithAllPass < Math.ceil(results.length * 0.75)) {
    console.log('\n⚠  Less than 75% of sites fully passed. Review failures above.\n')
    process.exit(1)
  } else {
    console.log('\n✓  Eval passed.\n')
  }
}

main().catch(err => {
  console.error('Eval crashed:', err)
  process.exit(1)
})
