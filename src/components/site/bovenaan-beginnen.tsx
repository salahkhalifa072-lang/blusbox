"use client";

import { useEffect } from "react";

/**
 * Zet de pagina bij het openen bovenaan.
 *
 * "Koop nu" en "In winkelwagen" zijn server actions die doorsturen. Na
 * zo'n doorsturing zet Next de pagina niet bovenaan, zoals bij een gewone
 * link wel: de nieuwe pagina opent op de hoogte waar je op de vorige was.
 * Wie op de productpagina halverwege op "Koop nu" drukte, kwam dus
 * halverwege de afrekenpagina uit, en via de onderste knop zelfs bij de
 * voettekst.
 *
 * Alleen bij het openen. Wijzigt de pagina daarna (een ander aantal, de
 * rookmelder erbij), dan blijft de bezoeker staan waar hij was.
 */
export function BovenaanBeginnen() {
  useEffect(() => {
    // "instant": de site scrolt verder vloeiend, en dat hoort hier niet.
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  }, []);
  return null;
}
