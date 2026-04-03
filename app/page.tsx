import UrlForm from "./UrlForm";

export default function Home() {
  return (
    <div className="flex flex-1 flex-col">
      <section className="relative flex min-h-[84vh] items-center overflow-hidden px-6 py-8 sm:py-10 lg:py-12">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-14">
          <header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <span className="kicker">llms.txt generator</span>
              <span className="hidden h-1 w-1 rounded-full bg-[var(--accent)] sm:block" />
              <span className="text-sm text-[var(--foreground-soft)]">
                generate, edit, and export
              </span>
            </div>
            <p className="max-w-sm text-sm leading-relaxed text-[var(--muted)]">
              Paste a public URL and turn a site into a clean, spec-compliant
              `llms.txt` draft.
            </p>
          </header>

          <div className="relative z-10 mx-auto max-w-3xl text-center">
            <p className="eyebrow mb-5">Search-first interface</p>
            <h1 className="font-display max-w-4xl text-5xl leading-[0.96] text-[var(--foreground)] sm:text-6xl lg:text-7xl">
              Generate an
              <span className="block text-[var(--accent)]">llms.txt</span>
            </h1>
            <p className="mt-6 max-w-2xl text-lg leading-8 text-[var(--foreground-soft)] sm:text-xl">
              Paste any public website. The app crawls the site, drafts the
              markdown, and opens it in an editor for the final pass.
            </p>

            <div className="mt-10 mx-auto max-w-3xl">
              <UrlForm />
            </div>
          </div>
        </div>
      </section>

    </div>
  );
}
