"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

const EXAMPLE_URLS = [
  "https://docs.stripe.com",
  "https://linear.app",
  "https://www.notion.so/help",
  "https://supabase.com/docs",
];

export default function UrlForm() {
  const router = useRouter();
  const [url, setUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");

    const trimmed = url.trim();
    if (!trimmed.startsWith("http://") && !trimmed.startsWith("https://")) {
      setError("Use a full URL starting with http:// or https://");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/sites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: trimmed }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Something went wrong.");
        return;
      }
      router.push("/sites/" + data.id);
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="editorial-panel p-4 sm:p-5">
      <form onSubmit={handleSubmit} className="flex flex-col gap-5">
        <div className="rounded-[24px] border border-[var(--border)] bg-[rgba(255,255,255,0.68)] p-3 sm:p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="flex min-w-0 flex-1 items-center gap-3 rounded-[20px] bg-white/70 px-4 py-4">
              <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-[var(--muted)]">
                URL
              </span>
              <input
                type="text"
                value={url}
                onChange={(e) => {
                  setUrl(e.target.value);
                  setError("");
                }}
                placeholder="https://example.com"
                disabled={loading}
                className="min-w-0 flex-1 bg-transparent font-mono text-sm text-[var(--foreground)] placeholder:text-[var(--muted)] focus:outline-none"
                autoFocus
              />
            </div>
            <button
              type="submit"
              disabled={loading || !url.trim()}
              className="rounded-[20px] bg-[var(--accent)] px-6 py-4 font-mono text-sm font-medium text-white transition hover:bg-[var(--accent-strong)] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {loading ? "Generating..." : "Generate draft"}
            </button>
          </div>
        </div>

        <div className="text-sm leading-6 text-[var(--foreground-soft)]">
          Try an example:
        </div>

        <div className="flex flex-wrap justify-center gap-2">
          {EXAMPLE_URLS.map((exampleUrl) => (
            <button
              key={exampleUrl}
              type="button"
              onClick={() => {
                setUrl(exampleUrl);
                setError("");
              }}
              disabled={loading}
              className="rounded-full border border-[var(--border)] bg-white/50 px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.12em] text-[var(--foreground-soft)] transition hover:border-[var(--accent-soft)] hover:text-[var(--accent-strong)] disabled:opacity-50"
            >
              {exampleUrl.replace(/^https?:\/\//, "")}
            </button>
          ))}
        </div>

        <p className="text-xs leading-5 text-[var(--muted)]">
          Works best with docs, SaaS sites, blogs, and help centers.
        </p>

        {error ? (
          <p className="rounded-2xl border border-[var(--accent-soft)] bg-[rgba(200,93,51,0.08)] px-4 py-3 font-mono text-xs text-[var(--accent-strong)]">
            {error}
          </p>
        ) : null}
      </form>
    </div>
  );
}
