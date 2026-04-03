"use client";

import dynamic from "next/dynamic";

const ResultsClient = dynamic(() => import("./ResultsClient"), {
  ssr: false,
  loading: () => (
    <div className="flex min-h-screen flex-1 items-center justify-center px-6 py-12">
      <div className="editorial-panel max-w-lg p-8 text-center">
        <p className="eyebrow">Loading workspace</p>
        <p className="mt-3 text-sm leading-7 text-[var(--foreground-soft)]">
          Preparing the llms.txt results view.
        </p>
      </div>
    </div>
  ),
});

export default function SiteClientShell({ id }: { id: string }) {
  return <ResultsClient id={id} />;
}
