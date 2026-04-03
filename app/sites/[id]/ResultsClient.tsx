"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

interface PageData {
  url: string;
  title: string | null;
  h1: string | null;
  section: string | null;
  included: boolean;
  includeReasons: string[];
  excludeReasons: string[];
}

interface ResultData {
  id: string;
  url: string;
  name: string | null;
  monitoring: boolean;
  markdown: string;
  summary: string | null;
  pages: PageData[];
}

interface ProgressData {
  discoveredUrls: string[];
  extractedPages: { url: string; title: string }[];
  summarizing: string[];
  summarized: string[];
  cached: string[];
}

interface DraftIssue {
  level: "warning" | "tip";
  message: string;
}

interface PreviewLink {
  label: string;
  url: string;
  note: string | null;
}

interface PreviewSection {
  heading: string;
  isOptional: boolean;
  paragraphs: string[];
  links: PreviewLink[];
}

interface PreviewDocument {
  title: string;
  summary: string;
  intro: string[];
  sections: PreviewSection[];
}

const REASON_LABELS: Record<string, string> = {
  TOP_NAV: "top navigation",
  HOMEPAGE: "homepage",
  PRICING_PAGE: "pricing",
  DOCS_PAGE: "documentation",
  ABOUT_PAGE: "about",
  SUPPORT_PAGE: "support",
  SECURITY_PAGE: "security/trust",
  CONTENT_RICH: "rich content",
  SHALLOW_DEPTH: "shallow depth",
  FOOTER_LINK: "footer link",
  THIN_CONTENT: "thin content",
  UTILITY_PAGE: "utility page",
  DUPLICATE: "duplicate",
  ARCHIVE_PAGE: "archive",
};

const PIPELINE_STEPS = [
  {
    key: "discovering",
    label: "discovering pages",
    desc: "Reading sitemaps, nav links, and the site's visible structure.",
  },
  {
    key: "extracting",
    label: "extracting content",
    desc: "Fetching pages, parsing metadata, and building the raw source map.",
  },
  {
    key: "summarizing",
    label: "summarizing pages",
    desc: "Writing compact page summaries that the curator can reason over.",
  },
  {
    key: "synthesizing",
    label: "synthesizing draft",
    desc: "Selecting the right pages, grouping them, and drafting section notes.",
  },
  {
    key: "rendering",
    label: "rendering llms.txt",
    desc: "Producing a valid draft and preparing the editable publication view.",
  },
] as const;

type Stage = (typeof PIPELINE_STEPS)[number]["key"] | null;
type ActiveTab = "source" | "draft";
type DraftView = "edit" | "preview";

function getHostname(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeLabel(page: PageData) {
  return (page.title || page.h1 || getHostname(page.url)).replace(/[\[\]]/g, "").trim();
}

function markdownContainsPage(markdown: string, page: PageData) {
  return markdown.includes(`](${page.url})`);
}

function findPagePosition(markdown: string, page: PageData) {
  return markdown.indexOf(`](${page.url})`);
}


function buildDraftIssues(markdown: string): DraftIssue[] {
  const lines = markdown.split("\n");
  const issues: DraftIssue[] = [];

  if (!lines.some((line) => line.startsWith("# "))) {
    issues.push({
      level: "warning",
      message: "Add a `#` title at the top so the document names the site clearly.",
    });
  }

  if (!lines.some((line) => line.startsWith("> "))) {
    issues.push({
      level: "warning",
      message: "Add a `>` summary line. This is usually the fastest way for an LLM to understand the site.",
    });
  }

  if (!lines.some((line) => line.startsWith("## "))) {
    issues.push({
      level: "warning",
      message: "Add at least one `##` section to group links into meaningful categories.",
    });
  }

  const malformedLinks = lines.filter(
    (line) =>
      line.startsWith("- ") &&
      !/^- \[[^\]]+\]\([^)]+\)(?::\s*.+)?$/.test(line),
  ).length;

  if (malformedLinks > 0) {
    issues.push({
      level: "warning",
      message: `${malformedLinks} link row${malformedLinks > 1 ? "s" : ""} do not match \`- [Title](url): note\`.`,
    });
  }

  return issues;
}

function parsePreviewDocument(markdown: string): PreviewDocument {
  const lines = markdown.split("\n");
  let title = "";
  let summary = "";
  const intro: string[] = [];
  const sections: PreviewSection[] = [];
  let currentSection: PreviewSection | null = null;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      continue;
    }

    if (!title && line.startsWith("# ")) {
      title = line.slice(2).trim();
      continue;
    }

    if (!summary && line.startsWith("> ")) {
      summary = line.slice(2).trim();
      continue;
    }

    if (line.startsWith("## ")) {
      currentSection = {
        heading: line.slice(3).trim(),
        isOptional: /optional/i.test(line),
        paragraphs: [],
        links: [],
      };
      sections.push(currentSection);
      continue;
    }

    const linkMatch = line.match(/^- \[(.+?)\]\((.+?)\)(?::\s*(.+))?$/);
    if (linkMatch) {
      const link = {
        label: linkMatch[1],
        url: linkMatch[2],
        note: linkMatch[3] ?? null,
      };
      if (currentSection) {
        currentSection.links.push(link);
      } else {
        intro.push(`${link.label} - ${link.note ?? link.url}`);
      }
      continue;
    }

    if (currentSection) {
      currentSection.paragraphs.push(line);
    } else {
      intro.push(line);
    }
  }

  return { title, summary, intro, sections };
}

function insertPageIntoMarkdown(markdown: string, page: PageData) {
  const sectionName = (page.section || "Optional").trim();
  const linkLine = `- [${normalizeLabel(page)}](${page.url})`;

  if (markdown.includes(linkLine)) {
    return markdown;
  }

  if (!markdown.trim()) {
    return `# ${getHostname(page.url)}\n\n## ${sectionName}\n${linkLine}\n`;
  }

  const sectionPattern = new RegExp(
    `(^## ${escapeRegExp(sectionName)}\\n)([\\s\\S]*?)(?=\\n## |$)`,
    "m",
  );

  if (sectionPattern.test(markdown)) {
    return markdown.replace(sectionPattern, (_match, header: string, body: string) => {
      const trimmedBody = body.replace(/\s+$/, "");
      const nextBody = trimmedBody ? `${trimmedBody}\n${linkLine}` : linkLine;
      return `${header}${nextBody}\n`;
    });
  }

  return `${markdown.trimEnd()}\n\n## ${sectionName}\n${linkLine}\n`;
}

function ReasonChip({
  reason,
  isInclude,
}: {
  reason: string;
  isInclude: boolean;
}) {
  const label = REASON_LABELS[reason] || reason.toLowerCase().replace(/_/g, " ");

  return (
    <span
      className="inline-flex border-l-2 pl-2 font-mono text-[10px] uppercase tracking-[0.12em]"
      style={{
        borderColor: isInclude ? "rgba(95, 109, 95, 0.5)" : "rgba(200, 93, 51, 0.4)",
        color: isInclude ? "var(--moss)" : "var(--accent-strong)",
      }}
    >
      {label}
    </span>
  );
}

function PageCard({
  page,
  isInDraft,
  onInsert,
}: {
  page: PageData;
  isInDraft: boolean;
  onInsert: (page: PageData) => void;
}) {
  return (
    <article
      className="rounded-3xl border bg-white/60 p-4 shadow-[0_10px_30px_rgba(86,55,29,0.05)]"
      style={{
        borderColor: page.included ? "rgba(204, 185, 166, 0.82)" : "rgba(220, 205, 188, 0.55)",
        opacity: page.included ? 1 : 0.72,
      }}
    >
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="font-mono text-[10px] uppercase tracking-[0.14em]"
              style={{
                color: page.included ? "var(--accent-strong)" : "var(--muted)",
              }}
            >
              {page.included ? page.section || "Suggested" : "Excluded"}
            </span>
            <span className="text-[11px] text-[var(--muted)]">
              {isInDraft
                ? "already in draft"
                : page.included
                  ? "selected for draft"
                  : "available as override"}
            </span>
          </div>

          <h3 className="mt-3 text-sm font-semibold leading-6 text-[var(--foreground)]">
            {normalizeLabel(page)}
          </h3>
          <p className="mt-1 break-all font-mono text-[11px] leading-5 text-[var(--muted)]">
            {page.url}
          </p>

          {page.includeReasons.length > 0 || page.excludeReasons.length > 0 ? (
            <div className="mt-3 flex flex-wrap gap-2">
              {page.includeReasons.map((reason) => (
                <ReasonChip key={`${page.url}-${reason}`} reason={reason} isInclude={true} />
              ))}
              {page.excludeReasons.map((reason) => (
                <ReasonChip key={`${page.url}-${reason}`} reason={reason} isInclude={false} />
              ))}
            </div>
          ) : null}
        </div>

        <button
          type="button"
          onClick={() => onInsert(page)}
          className="rounded-full border border-[var(--border)] bg-[var(--surface-strong)] px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.12em] text-[var(--foreground-soft)] transition hover:border-[var(--accent-soft)] hover:text-[var(--accent-strong)]"
        >
          {isInDraft ? "Locate" : "Add"}
        </button>
      </div>
    </article>
  );
}

function stepSubInfo(
  step: (typeof PIPELINE_STEPS)[number],
  done: boolean,
  active: boolean,
  progress: ProgressData | null,
) {
  if (!progress || (!done && !active)) return null;

  if (step.key === "discovering") {
    return progress.discoveredUrls.length > 0
      ? `${progress.discoveredUrls.length} URLs discovered`
      : null;
  }

  if (step.key === "extracting") {
    const total = progress.discoveredUrls.length;
    const extracted = progress.extractedPages.length;
    if (!total && !extracted) return null;
    return total > 0 ? `${extracted} / ${total} pages parsed` : `${extracted} pages parsed`;
  }

  if (step.key === "summarizing") {
    const summarized = progress.summarized.length;
    const cached = progress.cached.length;
    if (summarized + cached === 0) return null;
    return cached > 0
      ? `${summarized} summarized / ${cached} reused from cache`
      : `${summarized} pages summarized`;
  }

  return active ? step.desc : null;
}

function PipelineProgress({
  stage,
  startedAt,
  progress,
}: {
  stage: Stage;
  startedAt: number;
  progress: ProgressData | null;
}) {
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  useEffect(() => {
    const timer = setInterval(
      () =>
        setElapsedSeconds(
          Math.max(0, Math.round((Date.now() - startedAt) / 1000)),
        ),
      1000,
    );
    return () => clearInterval(timer);
  }, [startedAt]);

  const activeIdx = PIPELINE_STEPS.findIndex((step) => step.key === stage);

  return (
    <div className="space-y-4">
      {PIPELINE_STEPS.map((step, index) => {
        const done = activeIdx !== -1 && index < activeIdx;
        const active = index === activeIdx;
        const info = stepSubInfo(step, done, active, progress);

        return (
          <div
            key={step.key}
            className="rounded-3xl border p-4 transition-colors"
            style={{
              borderColor: active
                ? "rgba(200, 93, 51, 0.32)"
                : done
                  ? "rgba(95, 109, 95, 0.22)"
                  : "var(--border)",
              background: active
                ? "rgba(200, 93, 51, 0.08)"
                : done
                  ? "rgba(95, 109, 95, 0.06)"
                  : "rgba(255, 255, 255, 0.55)",
              boxShadow: active ? "0 10px 30px rgba(200, 93, 51, 0.08)" : "none",
            }}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[var(--muted)]">
                  {step.key}
                </p>
                <p
                  className="mt-1 text-sm font-semibold"
                  style={{
                    color: active
                      ? "var(--accent-strong)"
                      : "var(--foreground)",
                  }}
                >
                  {step.label}
                </p>
                <p className="mt-2 text-sm leading-6 text-[var(--foreground-soft)]">
                  {info ?? step.desc}
                </p>
              </div>
              <span
                className="shrink-0 font-mono text-[10px] uppercase tracking-[0.12em]"
                style={{
                  color: active
                    ? "var(--accent-strong)"
                    : done
                      ? "var(--moss)"
                      : "var(--muted)",
                }}
              >
                {active ? "current" : done ? "done" : "queued"}
              </span>
            </div>
          </div>
        );
      })}

      <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-[var(--muted)]">
        {elapsedSeconds}s elapsed
      </p>
    </div>
  );
}

function LiveFeed({
  stage,
  progress,
}: {
  stage: Stage;
  progress: ProgressData | null;
}) {
  if (!progress || progress.extractedPages.length === 0) {
    if (progress && progress.discoveredUrls.length > 0) {
      return (
        <div className="space-y-3">
          {progress.discoveredUrls.map((url) => (
            <div
              key={url}
              className="rounded-2xl border border-[var(--border)] bg-white/55 px-4 py-3"
            >
              <p className="break-all font-mono text-[11px] leading-5 text-[var(--muted)]">
                {url}
              </p>
            </div>
          ))}
        </div>
      );
    }

    return (
      <div className="paper-panel flex min-h-[320px] items-center justify-center px-6 py-10 text-center">
        <div>
          <p className="font-display text-3xl text-[var(--foreground)]">
            Assembling the draft
          </p>
          <p className="mt-3 text-sm leading-6 text-[var(--foreground-soft)]">
            {stage === "discovering"
              ? "Scanning the site map and visible navigation."
              : "Preparing the editor workspace."}
            <span className="cursor-blink">_</span>
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {progress.extractedPages.map((page) => {
        const summarizing = progress.summarizing.includes(page.url);
        const summarized = progress.summarized.includes(page.url);
        const cached = progress.cached.includes(page.url);

        let statusLabel = "queued";
        let statusColor = "var(--muted)";

        if (summarizing) {
          statusLabel = "reading";
          statusColor = "var(--accent-strong)";
        } else if (summarized) {
          statusLabel = "summarized";
          statusColor = "var(--moss)";
        } else if (cached) {
          statusLabel = "cached";
          statusColor = "var(--moss)";
        }

        return (
          <div
            key={page.url}
            className="rounded-2xl border border-[var(--border)] bg-white/55 px-4 py-3"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-[var(--foreground)]">
                  {page.title || getHostname(page.url)}
                </p>
                <p className="mt-1 break-all font-mono text-[11px] leading-5 text-[var(--muted)]">
                  {page.url}
                </p>
              </div>
              <span
                className="font-mono text-[10px] uppercase tracking-[0.12em]"
                style={{
                  color: statusColor,
                }}
              >
                {statusLabel}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function MarkdownPreview({
  markdown,
  siteUrl,
}: {
  markdown: string;
  siteUrl: string;
}) {
  const preview = parsePreviewDocument(markdown);

  if (!markdown.trim()) {
    return (
      <div className="flex min-h-[420px] items-center justify-center rounded-[24px] border border-[var(--border)] bg-[rgba(255,255,255,0.72)] px-6 py-10 text-center">
        <div>
          <p className="text-2xl font-semibold text-[var(--foreground)]">
            No draft yet
          </p>
          <p className="mt-3 text-sm leading-6 text-[var(--foreground-soft)]">
            Generate a site first, then preview mode will render the draft as
            plain markdown.
          </p>
        </div>
      </div>
    );
  }

  return (
    <article className="soft-scroll h-full overflow-y-auto rounded-[24px] border border-[var(--border)] bg-[rgba(255,255,255,0.72)] px-6 py-6">
      <div className="border-b border-[var(--border)] pb-5">
        <p className="eyebrow">Preview</p>
        <h2 className="mt-4 text-3xl font-semibold leading-tight text-[var(--foreground)] sm:text-4xl">
          {preview.title || "Untitled llms.txt"}
        </h2>
        <p className="mt-2 break-all font-mono text-xs text-[var(--muted)]">{siteUrl}</p>
      </div>

      <div className="space-y-8 py-6">
        {preview.summary ? (
          <blockquote className="border-l-2 border-[var(--border-strong)] pl-4 text-base leading-7 text-[var(--foreground-soft)]">
            {preview.summary}
          </blockquote>
        ) : null}

        {preview.intro.length > 0 ? (
          <div className="space-y-4 text-sm leading-7 text-[var(--foreground-soft)]">
            {preview.intro.map((paragraph, index) => (
              <p key={`${paragraph}-${index}`}>{paragraph}</p>
            ))}
          </div>
        ) : null}

        {preview.sections.map((section) => (
          <section
            key={section.heading}
            className="space-y-4"
          >
            <h3 className="border-b border-[var(--border)] pb-2 text-lg font-semibold text-[var(--foreground)]">
              {section.heading}
            </h3>

            {section.paragraphs.length > 0 ? (
              <div className="space-y-4 text-sm leading-7 text-[var(--foreground-soft)]">
                {section.paragraphs.map((paragraph, index) => (
                  <p key={`${section.heading}-${index}`}>{paragraph}</p>
                ))}
              </div>
            ) : null}

            {section.links.length > 0 ? (
              <ul className="space-y-3">
                {section.links.map((link) => (
                  <li key={`${section.heading}-${link.url}`} className="text-sm leading-7 text-[var(--foreground-soft)]">
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                      <a
                        href={link.url}
                        target="_blank"
                        rel="noreferrer"
                        className="font-medium text-[var(--foreground)] underline decoration-[var(--border-strong)] underline-offset-4 transition hover:text-[var(--accent-strong)]"
                      >
                        {link.label}
                      </a>
                      <span className="break-all font-mono text-[11px] text-[var(--muted)]">
                        {link.url}
                      </span>
                    </div>
                    {link.note ? (
                      <p className="mt-1">
                        {link.note}
                      </p>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : null}
          </section>
        ))}
      </div>
    </article>
  );
}

export default function ResultsClient({ id }: { id: string }) {
  const [status, setStatus] = useState<"loading" | "running" | "done" | "error">("loading");
  const [stage, setStage] = useState<Stage>(null);
  const [startedAt, setStartedAt] = useState<number>(0);
  const [result, setResult] = useState<ResultData | null>(null);
  const [draftMarkdown, setDraftMarkdown] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [copied, setCopied] = useState(false);
  const [monitoring, setMonitoring] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [showIncluded, setShowIncluded] = useState(true);
  const [showExcluded, setShowExcluded] = useState(false);
  const [activeTab, setActiveTab] = useState<ActiveTab>("draft");
  const [draftView, setDraftView] = useState<DraftView>("edit");
  const [draftFlashActive, setDraftFlashActive] = useState(false);
  const [progress, setProgress] = useState<ProgressData | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const flashTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    async function poll() {
      try {
        const res = await fetch(`/api/sites/${id}/status`);
        const data = await res.json();

        if (data.startedAt) {
          setStartedAt(new Date(data.startedAt).getTime());
        }
        if (data.stage) {
          setStage(data.stage as Stage);
        }
        if (data.progress) {
          setProgress(data.progress as ProgressData);
        }

        if (data.status === "done") {
          if (pollRef.current) {
            clearInterval(pollRef.current);
          }
          setStatus("done");

          const resultRes = await fetch(`/api/sites/${id}/result`);
          const resultData = await resultRes.json();
          setResult(resultData);
          setMonitoring(resultData.monitoring ?? false);
        } else if (data.status === "error") {
          if (pollRef.current) {
            clearInterval(pollRef.current);
          }
          setStatus("error");
          setErrorMsg(data.error || "Crawl failed.");
        } else {
          setStatus("running");
        }
      } catch {
        // Keep polling quietly.
      }
    }

    poll();
    pollRef.current = setInterval(poll, 2000);

    return () => {
      if (pollRef.current) {
        clearInterval(pollRef.current);
      }
    };
  }, [id]);

  useEffect(() => {
    if (result?.markdown) {
      setDraftMarkdown(result.markdown);
    }
  }, [result?.markdown]);

  useEffect(() => {
    return () => {
      if (flashTimeoutRef.current) {
        clearTimeout(flashTimeoutRef.current);
      }
    };
  }, []);

  async function handleCopy() {
    if (!draftMarkdown) return;

    await navigator.clipboard.writeText(draftMarkdown);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  function handleDownload() {
    if (!draftMarkdown) return;

    const blob = new Blob([draftMarkdown], { type: "text/plain" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "llms.txt";
    link.click();
  }

  async function handleMonitoringToggle() {
    const nextMonitoring = !monitoring;
    setMonitoring(nextMonitoring);

    await fetch(`/api/sites/${id}/refresh`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ monitoring: nextMonitoring }),
    });
  }

  async function handleRefresh() {
    setRefreshing(true);

    try {
      await fetch(`/api/sites/${id}/refresh`, { method: "POST" });
      const resultRes = await fetch(`/api/sites/${id}/result`);
      const resultData = await resultRes.json();
      setResult(resultData);
      setMonitoring(resultData.monitoring ?? false);
    } finally {
      setRefreshing(false);
    }
  }

  function flashDraftArea() {
    if (flashTimeoutRef.current) {
      clearTimeout(flashTimeoutRef.current);
    }

    setDraftFlashActive(true);
    flashTimeoutRef.current = setTimeout(() => {
      setDraftFlashActive(false);
    }, 900);
  }

  function focusDraftAt(markdown: string, position: number) {
    requestAnimationFrame(() => {
      const textarea = textareaRef.current;
      if (!textarea) return;
      const lineStart = markdown.lastIndexOf("\n", position - 1) + 1;
      const rawLineEnd = markdown.indexOf("\n", position);
      const lineEnd = rawLineEnd === -1 ? markdown.length : rawLineEnd;
      const lineIndex = markdown.slice(0, lineStart).split("\n").length - 1;
      const computed = window.getComputedStyle(textarea);
      const lineHeight = Number.parseFloat(computed.lineHeight) || 28;

      textarea.focus();
      textarea.setSelectionRange(lineStart, lineEnd);
      textarea.scrollTop = Math.max(
        0,
        lineIndex * lineHeight - textarea.clientHeight / 2 + lineHeight / 2,
      );
      flashDraftArea();
    });
  }

  function handleInsertPage(page: PageData) {
    setActiveTab("draft");
    setDraftView("edit");

    if (markdownContainsPage(draftMarkdown, page)) {
      const existingPosition = findPagePosition(draftMarkdown, page);
      if (existingPosition >= 0) {
        focusDraftAt(draftMarkdown, existingPosition);
      }
      return;
    }

    const nextMarkdown = insertPageIntoMarkdown(draftMarkdown, page);
    setDraftMarkdown(nextMarkdown);

    const nextPosition = findPagePosition(nextMarkdown, page);
    if (nextPosition >= 0) {
      focusDraftAt(nextMarkdown, nextPosition);
    }
  }

  const includedPages = result?.pages.filter((page) => page.included) ?? [];
  const excludedPages = result?.pages.filter((page) => !page.included) ?? [];
  const draftIssues = buildDraftIssues(draftMarkdown);
  const siteUrl = result?.url ?? "";
  const siteLabel = result?.name || getHostname(siteUrl || "site");
  const draftChanged = Boolean(result?.markdown) && draftMarkdown !== result?.markdown;

  if (status === "error") {
    return (
      <div className="flex flex-1 items-center justify-center px-6 py-12">
        <div className="editorial-panel max-w-lg p-8 text-center">
          <p className="eyebrow">Pipeline failed</p>
          <h1 className="font-display mt-4 text-4xl text-[var(--foreground)]">
            We couldn&apos;t assemble this draft.
          </h1>
          <p className="mt-4 text-sm leading-7 text-[var(--foreground-soft)]">
            {errorMsg}
          </p>
          <Link
            href="/"
            className="mt-6 inline-flex rounded-full border border-[var(--border)] bg-white/55 px-4 py-2 font-mono text-[11px] uppercase tracking-[0.12em] text-[var(--foreground-soft)] transition hover:border-[var(--accent-soft)] hover:text-[var(--accent-strong)]"
          >
            Start a new draft
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-1 flex-col">
      <header className="border-b border-[var(--border)] bg-[rgba(248,241,231,0.85)] px-5 py-4 backdrop-blur">
        <div className="mx-auto flex max-w-[1600px] flex-col gap-5">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-3">
                <Link
                  href="/"
                  className="rounded-full border border-[var(--border)] bg-white/55 px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.12em] text-[var(--foreground-soft)] transition hover:border-[var(--accent-soft)] hover:text-[var(--accent-strong)]"
                >
                  Back
                </Link>
                <span
                  className="font-mono text-[11px] uppercase tracking-[0.12em]"
                  style={{
                    color: status === "done" ? "var(--moss)" : "var(--accent-strong)",
                  }}
                >
                  {status === "done" ? "draft ready" : "generating"}
                </span>
                {draftChanged ? (
                  <span className="font-mono text-[11px] uppercase tracking-[0.12em] text-[var(--accent-strong)]">
                    edited draft
                  </span>
                ) : null}
              </div>

              <p className="eyebrow mt-4">llms.txt workspace</p>
              <h1 className="font-display mt-2 text-4xl leading-tight text-[var(--foreground)] sm:text-5xl">
                {siteLabel}
              </h1>
              <p className="mt-2 break-all font-mono text-xs leading-6 text-[var(--muted)]">
                {siteUrl || "Preparing crawl target"}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 lg:justify-end">
              {status === "done" ? (
                <>
                  <button
                    type="button"
                    onClick={handleRefresh}
                    disabled={refreshing}
                    className="rounded-full border border-[var(--border)] bg-white/55 px-4 py-2 font-mono text-[11px] uppercase tracking-[0.12em] text-[var(--foreground-soft)] transition hover:border-[var(--accent-soft)] hover:text-[var(--accent-strong)] disabled:opacity-50"
                  >
                    {refreshing ? "Refreshing..." : "Refresh site"}
                  </button>
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="rounded-full border border-[var(--border)] bg-white/55 px-4 py-2 font-mono text-[11px] uppercase tracking-[0.12em] text-[var(--foreground-soft)] transition hover:border-[var(--accent-soft)] hover:text-[var(--accent-strong)]"
                  >
                    {copied ? "Copied" : "Copy draft"}
                  </button>
                  <button
                    type="button"
                    onClick={handleDownload}
                    className="rounded-full bg-[var(--accent)] px-4 py-2 font-mono text-[11px] uppercase tracking-[0.12em] text-white transition hover:bg-[var(--accent-strong)]"
                  >
                    Download llms.txt
                  </button>
                </>
              ) : null}
            </div>
          </div>

          <div className="grid gap-3 lg:grid-cols-[1fr_auto_auto] lg:items-center">
            <div className="flex flex-wrap gap-2 text-sm text-[var(--foreground-soft)]">
              {status === "done" ? (
                <>
                  <span>{includedPages.length} selected pages</span>
                  <span className="text-[var(--border-strong)]">/</span>
                  <span>{result?.pages.length ?? 0} analyzed</span>
                </>
              ) : (
                <span>
                  Draft is being built from crawl results, summaries, and section decisions.
                </span>
              )}
            </div>

            {status === "done" ? (
              <button
                type="button"
                onClick={() => result?.markdown && setDraftMarkdown(result.markdown)}
                disabled={!draftChanged}
                className="rounded-full border border-[var(--border)] bg-white/55 px-4 py-2 font-mono text-[11px] uppercase tracking-[0.12em] text-[var(--foreground-soft)] transition hover:border-[var(--accent-soft)] hover:text-[var(--accent-strong)] disabled:opacity-40"
              >
                Restore generated
              </button>
            ) : null}

            {status === "done" ? (
              <button
                type="button"
                onClick={handleMonitoringToggle}
                className="rounded-full border border-[var(--border)] bg-white/55 px-4 py-2 font-mono text-[11px] uppercase tracking-[0.12em] text-[var(--foreground-soft)] transition hover:border-[var(--accent-soft)] hover:text-[var(--accent-strong)]"
              >
                Monitoring {monitoring ? "On" : "Off"}
              </button>
            ) : null}
          </div>
        </div>
      </header>

      {(status === "loading" || status === "running") ? (
        <div className="h-1 overflow-hidden bg-[rgba(220,205,188,0.65)]">
          <div
            className="h-full bg-[var(--accent)] transition-all duration-700 ease-out"
            style={{
              width: stage
                ? `${Math.round(((PIPELINE_STEPS.findIndex((step) => step.key === stage) + 1) / PIPELINE_STEPS.length) * 88)}%`
                : "8%",
            }}
          />
        </div>
      ) : null}

      {status === "done" ? (
        <div className="border-b border-[var(--border)] px-5 py-3 xl:hidden">
          <div className="mx-auto flex max-w-[1600px] gap-2">
            {(["source", "draft"] as ActiveTab[]).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setActiveTab(tab)}
                className="flex-1 rounded-full border px-3 py-2 font-mono text-[11px] uppercase tracking-[0.12em] transition"
                style={{
                  borderColor:
                    activeTab === tab ? "rgba(200, 93, 51, 0.24)" : "rgba(220, 205, 188, 0.9)",
                  background:
                    activeTab === tab ? "rgba(200, 93, 51, 0.08)" : "rgba(255, 255, 255, 0.5)",
                  color: activeTab === tab ? "var(--accent-strong)" : "var(--foreground-soft)",
                }}
              >
                {tab === "source" ? "source" : "draft"}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <main className="mx-auto flex w-full max-w-[1600px] flex-1 min-h-0 px-5 py-5">
        {status === "done" ? (
          <div className="flex w-full min-h-0 flex-col gap-5 xl:flex-row">
            <aside
              className={`${
                activeTab === "source" ? "flex" : "hidden"
              } min-h-0 w-full flex-col xl:flex xl:w-[340px]`}
            >
              <div className="paper-panel flex h-[72vh] min-h-0 flex-col overflow-hidden">
                <div className="border-b border-[var(--border)] px-5 py-4">
                  <p className="eyebrow">Source map</p>
                  <h2 className="mt-2 text-lg font-semibold text-[var(--foreground)]">
                    Selected pages and override candidates
                  </h2>
                  <p className="mt-2 text-sm leading-6 text-[var(--foreground-soft)]">
                    Click any page to insert it into the current draft. Suggested pages
                    go to their assigned section; excluded pages land in `Optional` by default.
                  </p>
                </div>

                <div className="flex flex-wrap gap-2 border-b border-[var(--border)] px-5 py-3">
                  <button
                    type="button"
                    onClick={() => setShowIncluded((current) => !current)}
                    className="rounded-full border border-[var(--border)] bg-white/55 px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.12em] text-[var(--foreground-soft)] transition hover:border-[var(--accent-soft)] hover:text-[var(--accent-strong)]"
                  >
                    {showIncluded
                      ? `${includedPages.length} included / hide`
                      : `Show ${includedPages.length} included`}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowExcluded((current) => !current)}
                    className="rounded-full border border-[var(--border)] bg-white/55 px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.12em] text-[var(--foreground-soft)] transition hover:border-[var(--accent-soft)] hover:text-[var(--accent-strong)]"
                  >
                    {showExcluded ? "Hide excluded" : `Show ${excludedPages.length} excluded`}
                  </button>
                </div>

                <div className="soft-scroll flex-1 space-y-3 overflow-y-auto px-4 py-4">
                  {showIncluded
                    ? includedPages.map((page) => (
                        <PageCard
                          key={page.url}
                          page={page}
                          isInDraft={markdownContainsPage(draftMarkdown, page)}
                          onInsert={handleInsertPage}
                        />
                      ))
                    : null}
                  {showExcluded
                    ? excludedPages.map((page) => (
                        <PageCard
                          key={page.url}
                          page={page}
                          isInDraft={markdownContainsPage(draftMarkdown, page)}
                          onInsert={handleInsertPage}
                        />
                      ))
                    : null}
                  {!showIncluded && !showExcluded ? (
                    <div className="rounded-3xl border border-[var(--border)] bg-white/55 px-4 py-6 text-center">
                      <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-[var(--muted)]">
                        Nothing visible
                      </p>
                      <p className="mt-2 text-sm leading-6 text-[var(--foreground-soft)]">
                        Show included or excluded pages to inspect the source map.
                      </p>
                    </div>
                  ) : null}
                </div>
              </div>
            </aside>

            <section
              className={`${
                activeTab === "draft" ? "flex" : "hidden"
              } min-h-0 w-full flex-col xl:flex xl:min-w-[420px] xl:flex-1`}
            >
              <div className="paper-panel flex h-[72vh] min-h-0 flex-col overflow-hidden">
                <div className="border-b border-[var(--border)] px-5 py-4">
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                    <div>
                      <p className="eyebrow">Draft</p>
                      <h2 className="mt-2 text-lg font-semibold text-[var(--foreground)]">
                        Edit the markdown or switch to preview
                      </h2>
                      <p className="mt-2 text-sm leading-6 text-[var(--foreground-soft)]">
                        Keep the output simple: edit the raw `llms.txt`, then use
                        preview mode to sanity-check the rendered markdown.
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {(["edit", "preview"] as DraftView[]).map((view) => (
                        <button
                          key={view}
                          type="button"
                          onClick={() => setDraftView(view)}
                          className="rounded-full px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.12em] transition"
                          style={{
                            background:
                              draftView === view ? "rgba(200, 93, 51, 0.12)" : "transparent",
                            color:
                              draftView === view ? "var(--accent-strong)" : "var(--foreground-soft)",
                          }}
                        >
                          {view}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {draftIssues.length > 0 ? (
                  <div className="grid gap-4 border-b border-[var(--border)] px-5 py-4 lg:grid-cols-[1fr_auto] lg:items-center">
                    <div className="flex flex-wrap gap-2">
                      {draftIssues.map((issue, index) => (
                        <span
                          key={`${issue.message}-${index}`}
                          className="font-mono text-[11px] uppercase tracking-[0.12em]"
                          style={{
                            color:
                              issue.level === "warning"
                                ? "var(--accent-strong)"
                                : "var(--moss)",
                          }}
                        >
                          {issue.level}
                        </span>
                      ))}
                    </div>
                    <p className="text-sm leading-6 text-[var(--foreground-soft)]">
                      {draftIssues[0]?.message}
                    </p>
                  </div>
                ) : null}

                <div className="min-h-0 flex-1 p-4">
                  {draftView === "edit" ? (
                    <textarea
                      ref={textareaRef}
                      value={draftMarkdown}
                      onChange={(event) => setDraftMarkdown(event.target.value)}
                      spellCheck={false}
                      className="soft-scroll h-full min-h-[480px] w-full resize-none rounded-[24px] border px-5 py-5 font-mono text-[13px] leading-7 text-[var(--foreground)] transition"
                      style={{
                        borderColor: draftFlashActive
                          ? "rgba(200, 93, 51, 0.4)"
                          : "var(--border)",
                        background: draftFlashActive
                          ? "rgba(255, 244, 238, 0.92)"
                          : "rgba(255,255,255,0.72)",
                        boxShadow: draftFlashActive
                          ? "0 0 0 3px rgba(200, 93, 51, 0.12)"
                          : "none",
                      }}
                    />
                  ) : (
                    <MarkdownPreview markdown={draftMarkdown} siteUrl={siteUrl} />
                  )}
                </div>
              </div>
            </section>
          </div>
        ) : (
          <div className="grid w-full min-h-0 gap-5 xl:grid-cols-[360px_minmax(0,1fr)]">
            <aside className="min-h-0">
              <div className="paper-panel flex h-[72vh] min-h-0 flex-col overflow-hidden">
                <div className="border-b border-[var(--border)] px-5 py-5">
                  <p className="eyebrow">Pipeline</p>
                  <h2 className="mt-2 text-lg font-semibold text-[var(--foreground)]">
                    Building the first draft
                  </h2>
                  <p className="mt-2 text-sm leading-6 text-[var(--foreground-soft)]">
                    The system is crawling, summarizing, and shaping the source material
                    into an editable `llms.txt` document.
                  </p>
                </div>
                <div className="soft-scroll min-h-0 flex-1 overflow-y-auto px-5 py-5">
                  <PipelineProgress stage={stage} startedAt={startedAt} progress={progress} />
                </div>
              </div>
            </aside>

            <section className="min-h-0">
              <div className="paper-panel flex h-[72vh] min-h-0 flex-col overflow-hidden">
                <div className="border-b border-[var(--border)] px-5 py-5">
                  <p className="eyebrow">Live crawl feed</p>
                  <h2 className="mt-2 text-lg font-semibold text-[var(--foreground)]">
                    Pages being analyzed
                  </h2>
                </div>
                <div className="soft-scroll min-h-0 flex-1 overflow-y-auto px-5 py-5">
                  <LiveFeed stage={stage} progress={progress} />
                </div>
              </div>
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
