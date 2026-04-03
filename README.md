# llms.txt Generator

**Live**: https://llm-txt-sooty.vercel.app

Generate spec-compliant [`llms.txt`](https://llmstxt.org/) files for any public website. Automated discovery, LLM-powered curation, an editable draft workspace, and change monitoring in one place.

## What It Does

1. **Crawls** a website via sitemap, navigation links, and bounded BFS (max 60 pages, depth ≤ 3)
2. **Filters** hard-excludes utility pages (login, cart, admin, search) and deduplicates by canonical URL and content hash
3. **Summarizes** each filtered page with an LLM (`gpt-5.4-nano`), reading up to 2000 chars of content — summaries are cached in the DB by `canonicalUrl + contentHash` so unchanged pages are never re-summarized
4. **Synthesizes** a single LLM call over all page summaries — selects the 20–25 most representative pages, assigns sections, and writes descriptions
5. **Renders** a Markdown file deterministically from a typed struct — URLs and titles come from crawled data, never hallucinated
6. **Monitors** for changes — re-crawls the full site, reuses cached summaries for unchanged pages, regenerates the llms.txt only when markdown output actually differs

The LLM is used in two stages (per-page summarization, final synthesis). Everything else is deterministic. If either LLM call fails, the crawl errors out — there is no heuristic fallback.

## Product Experience

The frontend is designed as a lightweight curation studio rather than a one-shot generator:

1. **Homepage**: A warm editorial landing page explains the format visually and invites a user to generate a first draft from any public URL.
2. **Results workspace**: The generated output opens in a simpler two-part workflow:
   - a **Source Map** showing included and excluded pages with reasoning chips
   - a **draft panel** where the user edits the raw markdown and can toggle into a plain rendered preview
3. **Monitoring**: Users can toggle monitoring and refresh the site when content changes.

This matches the product premise: generation gets the draft most of the way there, but llms.txt is ultimately an editorial artifact that benefits from a human pass before publication.

## Quick Start

```bash
# Install dependencies
bun install

# Set up environment
cp .env.example .env.local
# Fill in OPENAI_API_KEY (and optionally DATABASE_URL for local SQLite)

# Initialize database (creates dev.db)
bunx prisma migrate dev

# Start development server
bun dev
```

Open [http://localhost:3000](http://localhost:3000), paste a URL, and generate.

## Environment Variables

| Variable | Description | Required |
|----------|-------------|----------|
| `OPENAI_API_KEY` | OpenAI API key for LLM curation | Yes |
| `OPENAI_MODEL` | Model override (default: `gpt-5.4-nano`) | No |
| `DATABASE_URL` | Database connection string | Yes |

For local development: `DATABASE_URL=file:./dev.db` (SQLite, auto-selected by `prisma.config.ts`).
For production: `DATABASE_URL=postgresql://...` (Neon Postgres, same schema).

## Running Tests

```bash
# Unit tests (87 tests across 6 files)
bun test

# E2E eval suite — 8 sites, 10 checks each
bun run eval

# Extended eval — 16 sites, semantic quality checks per archetype
bun run scripts/eval-extended.ts

# Single site
bun run eval vitejs
```

See [`docs/evaluation.md`](./docs/evaluation.md) for what each check verifies.

## Deployment (Vercel + Neon)

### First-time setup

```bash
# 1. Push the repo to GitHub, then link it to a Vercel project
vercel link

# 2. Create a Neon project at neon.tech, copy the postgresql:// connection string
#    Set it as DATABASE_URL in Vercel (Production + Preview environments)
vercel env add DATABASE_URL production
vercel env add OPENAI_API_KEY production

# 3. Pull env vars locally to test against Neon before deploying
vercel env pull .env.local   # overwrites local file — keep SQLite for local dev

# 4. Push the schema to Neon (prisma.config.ts auto-selects Postgres when DATABASE_URL starts with postgresql://)
#    Use db push, NOT migrate deploy — Prisma v7 with better-sqlite3 uses db push
DATABASE_URL=<neon-url> bunx prisma db push

# 5. Deploy to production
vercel --prod
```

### Subsequent deploys

```bash
git push        # triggers automatic Vercel deploy via Git integration
# — or —
vercel --prod   # manual production deploy from CLI
```

### Local dev (no Neon needed)

```bash
bun dev         # uses SQLite (dev.db), no external dependencies
vercel dev      # same — .env.local has DATABASE_URL=file:./dev.db which takes precedence
```

To test locally against Neon: run `vercel env pull` to sync production env vars into `.env.local`, then `bun dev`. Restore `DATABASE_URL=file:./dev.db` in `.env.local` afterwards to go back to SQLite.

> **Note**: Vercel cron (`/api/cron`) is configured in `vercel.json` and runs automatically in production. It does not run locally.

## API

| Route | Method | Description |
|-------|--------|-------------|
| `/api/sites` | POST | Submit a URL; returns `{ id }` immediately, pipeline runs in background |
| `/api/sites/:id/status` | GET | Poll crawl status (`pending` / `running` / `done` / `error`) |
| `/api/sites/:id/result` | GET | Generated llms.txt Markdown + page details |
| `/api/sites/:id/refresh` | POST | Trigger manual refresh |
| `/api/sites/:id/refresh` | PUT | Toggle monitoring on/off |
| `/api/sites/:id/versions` | GET | Version history |
| `/api/cron` | GET | Vercel cron endpoint — refreshes all monitored sites |

The POST `/api/sites` route uses `waitUntil` from `@vercel/functions` and `maxDuration = 300` to run the pipeline as a background task after the HTTP response is sent.

## How Curation Works

URL-pattern heuristics assume importance is encoded in the URL path. That's true for conventional sites (`/pricing` → Pricing) but false for anything non-standard (Google's products at `/drive?hl=en`, Shopify's docs at `/en/manual/`).

The pipeline uses two LLM stages:

**Stage 1 — Per-page summarization** (`lib/generator/page-summarizer.ts`): Each filtered page is summarized individually. The LLM reads up to 2000 chars of body content and returns a 3–5 sentence description. Summaries are cached in the `PageSummary` table by `canonicalUrl + contentHash` — unchanged pages are reused on every subsequent crawl or refresh with no LLM call.

**Stage 2 — Synthesis** (`lib/generator/curate.ts`): One LLM call receives all page summaries:

```
URL: https://linear.app/pricing
Title: Pricing – Linear
H1: Simple, transparent pricing
Summary: The Linear pricing page details subscription plans for its project
management platform, covering Free, Pro, and Enterprise tiers...
```

Returns structured JSON selecting pages, assigning sections from a fixed list, writing descriptions, and generating the site summary.

**Monitoring stability**: On refresh, unchanged pages reuse cached summaries — the synthesis LLM sees identical input for identical content, producing stable output. Content that actually changes gets a fresh summary, surfacing as a meaningful diff.

**Self-correction**: If the synthesis output fails spec validation, error messages are fed back into a retry prompt (up to 3 attempts total).

**Fallback**: If LLM calls fail, `lib/generator/select.ts` heuristic scoring runs instead.

## Project Structure

```
lib/
  crawler/
    discover.ts       # Sitemap + BFS URL discovery
    extract.ts        # Per-page HTML extraction + content hash
  generator/
    filter.ts         # Hard exclusion + deduplication
    curate.ts         # LLM curation (primary path)
    select.ts         # Heuristic scorer (fallback)
    render.ts         # Deterministic Markdown renderer
    validate.ts       # Spec compliance checker
  monitor/
    refresh.ts        # Change detection + selective re-fetch
  pipeline.ts         # Orchestrates all stages; pure function
  types.ts            # Shared TypeScript interfaces

app/
  page.tsx            # Homepage with editorial hero and URL submission form
  sites/[id]/         # Results workspace: source map, editor, rendered preview
  api/                # Next.js route handlers

prisma/
  schema.prisma       # SQLite schema
  schema.pg.prisma    # Neon Postgres schema
  prisma.config.ts    # Auto-selects schema based on DATABASE_URL

scripts/
  eval.ts             # Standard E2E eval (8 sites)
  eval-extended.ts    # Extended eval (16 sites, semantic checks)

docs/
  architecture.md     # System design and request flows
  pipeline.md         # Per-stage pipeline documentation
  decisions.md        # Design decisions and alternatives
  evaluation.md       # Eval methodology and check descriptions
  eval-results.md     # Latest eval run results
  presentation.md     # Final-round interview prep
```

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Framework | Next.js 16 App Router + TypeScript |
| UI | Tailwind CSS v4 |
| Database | Prisma v7 + SQLite (dev) / Neon Postgres (prod) |
| HTML Parsing | Cheerio |
| AI | OpenAI API (`gpt-5.4-nano`, fallback: `gpt-4.1-nano`) |
| Tests | Vitest (90 unit tests + E2E eval suite), run via `bun run test` |
| Runtime | Bun |
| Deployment | Vercel Fluid Compute + `waitUntil` for background pipeline |

## Known Limitations

| Limitation | Detail | Example Sites |
|-----------|--------|--------------|
| JS-rendered pages | Cheerio only parses static HTML; JS-only content is invisible | React SPAs without SSR |
| Gzip sitemaps | `.xml.gz` child sitemaps are skipped (no decompression dep) | `shopify.dev` |
| Cloudflare-protected sitemaps | JS challenge instead of XML → treated as missing | `help.shopify.com` |
| Large sites (10,000+ pages) | Crawl capped at 60 pages; deep reference pages may be missed | `docs.python.org` |
| No concurrent pipeline limit | Multiple users each spawn independent pipelines; no queue | — |
| Cron at scale | All monitored sites refresh simultaneously with no concurrency cap | — |
| Multi-language sites | No locale preference; primary-language pages may lose to translated pages | — |

## Documentation

- [`docs/architecture.md`](./docs/architecture.md) — system overview, request flows, database schema
- [`docs/pipeline.md`](./docs/pipeline.md) — each pipeline stage in detail
- [`docs/decisions.md`](./docs/decisions.md) — key design decisions and alternatives considered
- [`docs/evaluation.md`](./docs/evaluation.md) — eval methodology, check descriptions
- [`docs/eval-results.md`](./docs/eval-results.md) — latest eval results
