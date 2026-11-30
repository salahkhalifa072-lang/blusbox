"use client";

import { useEffect } from "react";
import { meldTerugkeer, telEenmaal } from "@/lib/afrekenteller";

/**
 * Op de afrekenpagina: telt "geopend" en een terugkeer van de betaalpagina.
 *
 * Komt de pagina uit het geheugen van de browser (de terugknop op de
 * betaalpagina, vooral in Safari), dan laden we hem opnieuw. Zo'n
 * teruggehaalde pagina staat er nog precies bij als op het moment van
 * vertrek: de knop op "Bezig…" en uitgeschakeld. Opnieuw betalen kon dan
 * alleen na zelf verversen.
 */
export function AfrekenpaginaGeteld() {
  useEffect(() => {
    meldTerugkeer();
    telEenmaal("geopend");

    function bijTonen(e: PageTransitionEvent) {
      if (e.persisted) window.location.reload();
    }
    window.addEventListener("pageshow", bijTonen);
    return () => window.removeEventListener("pageshow", bijTonen);
  }, []);
  return null;
}

/** In de winkelwagen: daar stuurt "terug" op de betaalpagina naartoe. */
export function TerugkeerGeteld() {
  useEffect(() => {
    meldTerugkeer();
  }, []);
  return null;
}
