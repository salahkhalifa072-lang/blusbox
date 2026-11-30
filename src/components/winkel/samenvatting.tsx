"use client";

import { useState } from "react";

/**
 * "Je bestelling" bij het afrekenen.
 *
 * Op een telefoon één regel die je kunt openklappen: wat je bestelt en
 * wat het kost. Zo begint het formulier in het eerste scherm in plaats van
 * twee schermen lager. Wie het aantal wil wijzigen of een kortingscode
 * heeft, klapt de regel open. Op een laptop staat alles gewoon open, in de
 * kolom naast het formulier.
 *
 * De inhoud blijft ook dichtgeklapt in de pagina staan (alleen verborgen),
 * zodat een half ingevulde kortingscode niet verdwijnt.
 */
export function Samenvatting({
  kort,
  totaal,
  children,
  vast,
  staart,
}: {
  /** Bijvoorbeeld "1 × Blusbox". */
  kort: string;
  /** Totaal inclusief btw, al opgemaakt. */
  totaal: string;
  /** Artikelen, totalen en kortingscode. */
  children: React.ReactNode;
  /** Altijd in beeld, ook dichtgeklapt: snel afrekenen. */
  vast?: React.ReactNode;
  /** Kleine lettertjes onderaan; klappen mee. */
  staart?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const verborgen = open ? "" : "max-lg:hidden";

  return (
    <>
      <h2 className="font-display text-xl max-lg:hidden">Je bestelling</h2>
      <h2 className="lg:hidden">
        <button
          type="button"
          aria-expanded={open}
          aria-controls="bestelling-inhoud"
          onClick={() => setOpen((o) => !o)}
          className="flex w-full items-center gap-2 text-left text-sm"
        >
          <span className="font-medium">Je bestelling</span>
          <span className="min-w-0 flex-1 truncate text-staal-tekst">· {kort}</span>
          <span className="data shrink-0">{totaal}</span>
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.25"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden
            className={`shrink-0 transition-transform ${open ? "rotate-180" : ""}`}
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
          <span className="sr-only">{open ? "Inklappen" : "Uitklappen"}</span>
        </button>
      </h2>

      <div id="bestelling-inhoud" className={verborgen}>
        {children}
      </div>
      {vast}
      {staart ? <div className={verborgen}>{staart}</div> : null}
    </>
  );
}
