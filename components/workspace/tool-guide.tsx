import type { ToolGuide as Guide } from "@/lib/registry/guides"

/**
 * "How to" steps and common questions under a tool, below the fold. It's for people who want to check what a tool
 * does before they drop a file in, and it gives search engines real text about the page. Rendered on the server.
 */
export function ToolGuide({ guide }: { guide: Guide }) {
  return (
    <section aria-labelledby="tool-guide-heading" data-testid="tool-guide" className="@container w-full px-5 pb-20 sm:px-7">
      <div className="mx-auto grid w-full max-w-[1124px] gap-12 border-t border-border pt-12 @3xl:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] @3xl:gap-16">
        <div>
          <h2 id="tool-guide-heading" className="text-xl font-semibold tracking-[-0.03em] text-foreground">{guide.heading}</h2>
          <ol className="mt-6 space-y-4">
            {guide.steps.map((step, index) => (
              <li key={step} className="flex gap-3.5 text-[14px] leading-6 text-muted-foreground">
                <span aria-hidden="true" className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border border-border text-[11px] font-medium text-foreground tabular-nums">{index + 1}</span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
        </div>
        <div>
          <h2 className="text-xl font-semibold tracking-[-0.03em] text-foreground">Questions</h2>
          <dl className="mt-6 divide-y divide-border">
            {guide.faq.map(({ q, a }) => (
              <div key={q} className="py-4 first:pt-0">
                <dt className="text-[14px] font-medium text-foreground">{q}</dt>
                <dd className="mt-1.5 text-[14px] leading-6 text-muted-foreground">{a}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </section>
  )
}
