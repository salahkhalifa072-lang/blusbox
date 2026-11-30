"use client";

import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";

/**
 * Een rij kaarten die je op een telefoon opzij veegt en die vanaf tablet
 * een gewoon raster is. De opmaak komt van de aanroeper; dit regelt alleen
 * dat je er ook zonder aanraakscherm bij kunt.
 *
 * Zonder focuspunt is de rij met een toetsenbord niet te bereiken: er zit
 * niets klikbaars in de kaarten, dus Tab slaat alles over en de kaarten
 * buiten beeld blijven onleesbaar (WCAG 2.1.1, axe:
 * scrollable-region-focusable). Met tabIndex krijgt de rij de focus en
 * schuiven de pijltjestoetsen hem op.
 *
 * Alleen zolang er echt iets te schuiven valt. Als raster past alles, en
 * dan zou het een focuspunt zijn dat niets doet. De html van de server
 * heeft het tabIndex wél: zo blijft de rij bereikbaar als de bundel nooit
 * aankomt, en haalt de browser het pas weg als blijkt dat het niet nodig is.
 */
export function Veegrij({
  als = "div",
  label,
  className = "",
  children,
}: {
  /** Lijsten blijven lijsten; een div wordt een benoemde groep. */
  als?: "ol" | "ul" | "div";
  /** Wat voorleessoftware zegt als de rij de focus krijgt. */
  label: string;
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLElement>(null);
  const [veegbaar, setVeegbaar] = useState(true);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // Meldt zich meteen bij het aanhaken en daarna bij elke verandering
    // van breedte, dus ook als iemand zijn telefoon kantelt.
    const waarnemer = new ResizeObserver(() => {
      setVeegbaar(el.scrollWidth > el.clientWidth + 1);
    });
    waarnemer.observe(el);
    return () => waarnemer.disconnect();
  }, []);

  // Eén tag voor de types; de html-attributen hieronder gelden voor alle drie.
  const Tag = als as "div";

  return (
    <Tag
      ref={ref as RefObject<HTMLDivElement | null>}
      role={als === "div" ? "group" : undefined}
      aria-label={label}
      tabIndex={veegbaar ? 0 : undefined}
      // Naar binnen: de rij loopt tot de schermrand, een rand eromheen
      // zou daar buiten beeld vallen.
      className={`${className} focus-visible:outline-offset-[-2px]`}
    >
      {children}
    </Tag>
  );
}
