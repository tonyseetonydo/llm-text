# Architecture

## System Overview

```
  +----------+          +---------------------+          +------------------+
  |          |          |                     |          |                  |
  | Browser  |          | Vercel Fluid        |          | Neon Postgres    |
  |          |          | Compute             |          | (SQLite in dev)  |
  +----+-----+          +----------+----------+          +--------+---------+
       |                           |                              |
       |-- POST /api/sites ------->|-- create Site + CrawlRun --> |
       |<-- { id }  (~200ms) ------|                              |
       |                           |                              |
       |                           +-- waitUntil() --------------------------------.
       |                           |                              |                |
       |-- GET /status (poll 2s) ->|-- read CrawlRun.stage -----> |                |
       |<-- { stage, progress } ---|-- read in-memory progress    |                |
       |                           |                              |                |
       |-- GET /result ----------->|-- read Site + snapshots ----> |                |
       |<-- { markdown, pages } ---|                              |                |
                                                                                   |
  +----------+          +---------------------+                    pipeline.ts    |
  |          |          |                     |          <--------------------------'
  | Vercel   |          | /api/cron           |          |
  | Cron     |-- daily->| runs runRefresh()   |          |-- crawl ---------> Target Website
  | 0 0 * * *|          | for each monitored  |          |-- summarize+curate-> OpenAI API
  +----------+          | site                |          |-- read/write -----> Neon Postgres
                        +---------------------+          |   (Site, CrawlRun, PageSnapshot,
                                                         |    PageSummary summary cache)
                                                         +-- progress -------> in-memory store
```

## Pipeline Flow

```
  Pipeline                          Target Site     OpenAI API    DB (Neon / SQLite)
  --------                          -----------     ----------    ------------------
  +---------------------+
  |      siteUrl        |
  +----------+----------+
             |
             v
  +---------------------+
  |    1. Discover      |--fetch robots.txt, sitemap.xml -------->|
  |    BFS + sitemap    |<-200 / 404 ----------------------------|
  |                     |--fetch pages (BFS) -------------------->|
  +----------+----------+<-HTML -------------------------------|
             |
             v
  +---------------------+
  |    2. Extract       |--fetch pages (5 concurrent) ----------->|
  |    Cheerio          |<-HTML -------------------------------|
  +----------+----------+
             |
             v
  +---------------------+
  |  3. Filter+Dedupe   |  (in-memory only)
  +----------+----------+
             |
             v
  +---------------------+
  |  4. Cache Lookup    |--SELECT (canonicalUrl, contentHash) ----------------->|
  +---+-------------+---+<-summary / null ---------------------------------------|
      |             |
    hit           miss
  (reuse)    (new/changed)
      |             |
      |             v
      |  +---------------------+
      |  |   5. Summarize      |--chat.completions() -------->|
      |  |   5 concurrent      |<-summary text --------------|
      |  |                     |--UPSERT PageSummary ------------------------->|
      |  +----------+----------+
      |             |
      +------------>+
                    |
                    v
         +---------------------+
         |    6. Curate        |--chat.completions() -------->|
         |    1 LLM call       |<-JSON selection ------------|
         +----------+----------+
                    |
             fail --+-- ok
               |          |
               v          v
           [throw]  +---------------------+
                    |    7. Render        |  (in-memory only)
                    +----------+----------+
                               |
                               v
                    +---------------------+
                    |  8. Persist         |--INSERT PageSnapshot[] ----------->|
                    |  (API route)        |--UPDATE Site.markdown ------------>|
                    +---------------------+--UPDATE CrawlRun.status ---------->|
```

## Database Schema

```mermaid
erDiagram
    Site {
        string id PK
        string url
        string name
        string markdown
        string summary
        bool monitoring
        datetime createdAt
    }
    CrawlRun {
        string id PK
        string siteId FK
        string status
        string stage
        string error
        datetime startedAt
        datetime finishedAt
    }
    PageSnapshot {
        string id PK
        string crawlRunId FK
        string siteId
        string url
        string canonicalUrl
        string title
        string h1
        string metaDescription
        string normalizedText
        string contentHash
        string section
        bool included
        string includeReasons
        string excludeReasons
        int score
    }
    PageSummary {
        string id PK
        string canonicalUrl
        string contentHash
        string summary
        string summaryModel
        int summaryPromptVersion
        datetime createdAt
    }

    Site ||--o{ CrawlRun : "has many"
    CrawlRun ||--o{ PageSnapshot : "has many"
```

## Request Flow: Initial Generation

```mermaid
sequenceDiagram
    participant B as Browser
    participant A as API Route
    participant P as Pipeline (waitUntil)
    participant M as Memory Store
    participant D as Database
    participant AI as OpenAI

    B->>A: POST /api/sites { url }
    A->>D: INSERT Site, CrawlRun
    A->>B: 200 { id }  ← immediate
    A-)P: waitUntil(runPipeline)

    loop BFS crawl
        P->>P: fetch page
        P->>M: addDiscoveredUrl()
    end
    P->>D: UPDATE stage = "extracting"

    loop extract pages
        P->>M: addExtractedPage()
    end
    P->>D: UPDATE stage = "summarizing"

    loop uncached pages (5 concurrent)
        P->>AI: summarizePage()
        P->>D: UPSERT PageSummary
        P->>M: addSummarized()
    end
    P->>D: UPDATE stage = "synthesizing"

    P->>AI: curateSite() — 1 call
    P->>D: INSERT PageSnapshot[]
    P->>D: UPDATE Site (markdown, summary, name)
    P->>D: UPDATE CrawlRun status = "done"

    loop poll every 2s
        B->>A: GET /api/sites/:id/status
        A->>D: read CrawlRun.stage
        A->>M: getProgress()
        A->>B: { status, stage, progress }
    end

    B->>A: GET /api/sites/:id/result
    A->>D: read Site + PageSnapshot[]
    A->>B: { markdown, pages, ... }
```

## Request Flow: Monitoring Refresh

```mermaid
sequenceDiagram
    participant C as Vercel Cron
    participant R as /api/cron
    participant P as runRefresh()
    participant Cache as PageSummary (DB)
    participant S as Site (DB)

    C->>R: GET /api/cron (daily midnight)
    R->>R: find sites where monitoring=true

    loop each monitored site
        R->>P: runRefresh(siteId)
        P->>S: read site.markdown (previous)
        P->>P: runPipeline() — full re-crawl
        P->>Cache: lookup summaries by contentHash
        Note over Cache: unchanged pages = cache hit, no LLM call
        P->>P: summarize only changed pages
        alt markdown unchanged
            P->>P: no-op — skip write
        else markdown changed
            P->>S: UPDATE Site (markdown, summary, name)
        end
    end

    R->>C: { refreshed, unchanged, failed }
```

## Background execution: `waitUntil`

Without `waitUntil`, Vercel would terminate the function after the HTTP response is sent, killing the pipeline mid-run. `waitUntil` from `@vercel/functions` keeps the function instance alive until the passed promise resolves (up to `maxDuration = 300` seconds).

Critically, the function instance that runs the pipeline is **the same instance** that handles status-poll requests. This is why the in-memory progress store works without a database: both the pipeline task and the polling handler share the same Node.js process in Vercel Fluid Compute.

## Database Schema

Five models. SQLite in dev (`prisma/schema.prisma`), Neon Postgres in prod (`prisma/schema.pg.prisma`). `prisma.config.ts` auto-selects based on `DATABASE_URL`.

### Site
```
id          cuid primary key
url         string          — original URL submitted
name        string?         — derived from curation (site display name)
markdown    string?         — current llms.txt output
summary     string?         — blockquote text for the site
monitoring  bool default false
createdAt   datetime
─── relations ───
crawlRuns   CrawlRun[]
```

### CrawlRun
```
id          cuid primary key
siteId      FK → Site (cascade delete)
status      string  — "pending" | "running" | "done" | "error"
stage       string? — "discovering" | "extracting" | "summarizing" | "synthesizing"
error       string?
startedAt   datetime default now
finishedAt  datetime?
─── relations ───
pageSnapshots  PageSnapshot[]
```

### PageSnapshot
One row per crawled page per run. Stores the full page state for the "source map" UI.
```
id              cuid
crawlRunId      FK → CrawlRun (cascade delete)
siteId          string   — denormalized for efficient per-site queries
url             string
canonicalUrl    string?
title, h1, metaDescription, normalizedText (first 5000 chars)
contentHash     string?  — SHA256 of title+h1+desc+normalizedText
section         string?  — assigned section (Key Pages, Pricing, etc.)
included        bool
includeReasons  JSON string array
excludeReasons  JSON string array
score           int
```

### PageSummary
Global LLM summary cache. Not keyed to site or run — shared across all crawls.
```
id                   cuid
canonicalUrl         string
contentHash          string
summary              string
summaryModel         string
summaryPromptVersion int default 1
createdAt            datetime
UNIQUE (canonicalUrl, contentHash)
```

## In-Memory Progress Store

`lib/progress-store.ts` holds a process-local `Map<crawlRunId → CrawlProgress>`:

```typescript
interface CrawlProgress {
  discoveredUrls: string[]
  extractedPages: { url: string; title: string }[]
  summarizing: string[]   // currently being summarized
  summarized: string[]    // completed
  cached: string[]        // reused from cache
}
```

The pipeline fires callbacks as it progresses; the status-poll handler reads from the same map. No DB I/O, no serialization. Works because both the background pipeline and the poll requests land on the same Vercel function instance (Fluid Compute).

Tradeoff: if the instance is recycled mid-crawl (very rare for runs < 300 s), the client loses progress data but the crawl itself continues via DB stage updates.

## Deployment

- **Platform**: Vercel Fluid Compute
- **DB**: Neon Postgres (WebSocket pooling via `@neondatabase/serverless` + `ws`)
- **Cron**: Vercel cron (`0 0 * * *`) → `/api/cron`
- **Max function duration**: 300 s (set via `export const maxDuration = 300` in route files)
- **Schema selection**: `prisma.config.ts` reads `DATABASE_URL` and picks the right schema file

### Why dual schemas?

Prisma v7 with the `better-sqlite3` adapter requires the SQLite schema; Neon requires the Postgres schema with the `neon` adapter. The schemas are identical except for the `datasource` and `generator` blocks. `prisma.config.ts` switches between them at runtime based on `DATABASE_URL`.
