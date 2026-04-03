/**
 * Concurrent load test — submits N URLs simultaneously and polls until all complete.
 * Usage: bun run scripts/load-test.ts [base-url]
 * Default base-url: http://localhost:3001
 */

const BASE = process.argv[2] ?? 'http://localhost:3001'

const SITES = [
  'https://vitejs.dev',
  'https://tailwindcss.com',
  'https://linear.app',
]

async function submit(url: string): Promise<string> {
  const res = await fetch(`${BASE}/api/sites`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url }),
  })
  const data = await res.json() as { id: string }
  return data.id
}

async function pollUntilDone(id: string, label: string): Promise<{ id: string; ok: boolean; status: string; pages?: number; ms: number }> {
  const start = Date.now()
  while (true) {
    const res = await fetch(`${BASE}/api/sites/${id}/status`)
    const data = await res.json() as { status: string; error?: string }
    if (data.status === 'done') {
      const result = await fetch(`${BASE}/api/sites/${id}/result`).then(r => r.json()) as { pages?: { included: boolean }[] }
      const included = result.pages?.filter((p: { included: boolean }) => p.included).length ?? 0
      console.log(`  ✓ ${label.padEnd(22)} ${included} pages  ${Date.now() - start}ms`)
      return { id, ok: true, status: 'done', pages: included, ms: Date.now() - start }
    }
    if (data.status === 'error') {
      console.log(`  ✗ ${label.padEnd(22)} ERROR: ${data.error}`)
      return { id, ok: false, status: 'error', ms: Date.now() - start }
    }
    await new Promise(r => setTimeout(r, 2000))
  }
}

async function main() {
  console.log(`\nLoad test → ${BASE}`)
  console.log(`Submitting ${SITES.length} URLs simultaneously...\n`)

  const submitStart = Date.now()
  const ids = await Promise.all(SITES.map(url => submit(url)))
  console.log(`All ${ids.length} jobs submitted in ${Date.now() - submitStart}ms\n`)

  console.log('Polling until all complete:')
  const results = await Promise.all(ids.map((id, i) => pollUntilDone(id, SITES[i])))

  const passed = results.filter(r => r.ok).length
  const totalMs = Math.max(...results.map(r => r.ms))
  console.log(`\n${passed}/${results.length} jobs succeeded  |  wall time: ${totalMs}ms`)

  if (passed < results.length) process.exit(1)
}

main().catch(err => { console.error(err); process.exit(1) })
