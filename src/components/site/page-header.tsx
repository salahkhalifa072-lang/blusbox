import { SiteHeader } from "@/components/site/header";

/**
 * Dark band at the top of every subpage: sits under the floating pill
 * header, carries an eyebrow, the condensed display title and a lead.
 * `accentFrom` splits the title so the tail renders in --blusrood.
 */
export function PageHeader({
  eyebrow,
  title,
  accent,
  lead,
  compact = false,
  zonderBestelknop = false,
}: {
  eyebrow: string;
  title: string;
  /** Optional second half of the title, rendered in blusrood */
  accent?: string;
  lead?: string;
  /**
   * Op een telefoon een lage band zonder inleiding. Voor pagina's waar de
   * bezoeker iets komt dóen (afrekenen): daar hoort het werk in het eerste
   * scherm te staan, niet een titel van een half scherm hoog. Vanaf een
   * tablet is de band gewoon.
   */
  compact?: boolean;
  /** Zie SiteHeader. */
  zonderBestelknop?: boolean;
}) {
  return (
    <>
      <SiteHeader zonderBestelknop={zonderBestelknop} />
      {/* Not a <header>: SiteHeader above is already the page banner, and two
          banner landmarks is a WCAG failure. A named <section> is a region, so
          the title still sits inside a landmark rather than loose in the body. */}
      <section
        aria-labelledby="paginatitel"
        className={`bg-antraciet text-kastwit sm:pb-16 sm:pt-40 ${
          compact ? "pb-4 pt-[8.5rem]" : "pb-16 pt-36"
        }`}
      >
        <div className="mx-auto max-w-6xl px-6">
          <p
            className={`data text-xs uppercase tracking-widest text-railstaal ${
              compact ? "max-sm:sr-only" : ""
            }`}
          >
            {eyebrow}
          </p>
          <h1
            id="paginatitel"
            className={`font-display max-w-4xl hyphens-auto break-words sm:mt-4 sm:text-[clamp(2.5rem,7vw,5rem)] ${
              compact ? "text-[1.75rem] leading-tight" : "mt-4 text-[clamp(2.5rem,7vw,5rem)]"
            }`}
          >
            {title}
            {accent ? <span className="accent"> {accent}</span> : null}
          </h1>
          {lead ? (
            <p
              className={`mt-6 max-w-2xl text-lg text-kastwit/70 ${
                compact ? "max-sm:hidden" : ""
              }`}
            >
              {lead}
            </p>
          ) : null}
        </div>
      </section>
    </>
  );
}

/** Section heading used across the marketing pages. */
export function SectionTitle({
  children,
  accent,
  className = "",
}: {
  children: React.ReactNode;
  accent?: string;
  className?: string;
}) {
  return (
    <h2
      className={`font-display text-[clamp(1.75rem,4vw,3rem)] ${className}`}
    >
      {children}
      {accent ? <span className="accent"> {accent}</span> : null}
    </h2>
  );
}
