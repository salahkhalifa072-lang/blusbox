/**
 * De eigen teller van het afrekenen, aan de kant van de browser.
 *
 * Staat los van Google en Meta en van de cookievraag: er gaat alleen een
 * stapnaam naar onze eigen server, die er een teller per dag mee ophoogt.
 * Zie db/afrekentelling.
 *
 * Twee geheugensteuntjes, allebei zonder iets over de bezoeker:
 *
 *  - in sessionStorage welke stappen dit bezoek al geteld zijn, zodat
 *    herladen of terugkomen niet opnieuw telt. Weg zodra de browser sluit;
 *  - het cookie hieronder, dat de server zet op het moment dat hij de
 *    klant naar de betaalpagina stuurt. Komt de klant daarna weer op de
 *    afrekenpagina of in de winkelwagen terecht, dan is hij teruggekomen
 *    zonder te betalen. De bevestigingspagina ruimt het op.
 */

/** Gezet door de server vlak voor het doorsturen naar de betaalpagina. */
export const BETAALPAGINA_COOKIE = "blusbox-betaalpagina";

/** Twee uur: daarna zegt een terugkeer niets meer over die betaalpoging. */
export const BETAALPAGINA_MAX_LEEFTIJD = 60 * 60 * 2;

const SLEUTEL = "blusbox-afrekenstappen";

type BrowserStap = "geopend" | "begonnen" | "terug";

function stuur(stap: BrowserStap, poging = 0): void {
  const opnieuw = () => {
    if (poging === 0) setTimeout(() => stuur(stap, 1), 2000);
  };
  try {
    fetch("/api/afrekenstap", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ stap }),
      keepalive: true,
    })
      .then((antwoord) => {
        if (antwoord.status >= 500) opnieuw();
      })
      .catch(opnieuw);
  } catch {
    // Geen fetch, geen teller.
  }
}

function geteld(): string[] {
  try {
    return (sessionStorage.getItem(SLEUTEL) ?? "").split(",").filter(Boolean);
  } catch {
    return [];
  }
}

/** Eén keer per bezoek: de pagina geopend, of begonnen met invullen. */
export function telEenmaal(stap: "geopend" | "begonnen"): void {
  if (typeof window === "undefined") return;
  const al = geteld();
  if (al.includes(stap)) return;
  try {
    sessionStorage.setItem(SLEUTEL, [...al, stap].join(","));
  } catch {
    /* privémodus: dan maar niet ontdubbeld */
  }
  stuur(stap);
}

function wisBetaalpaginaCookie(): void {
  document.cookie = `${BETAALPAGINA_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`;
}

/**
 * Terug op de site terwijl de server de klant net naar de betaalpagina
 * stuurde: teruggekomen zonder te betalen. Telt per betaalpoging, want het
 * cookie verdwijnt bij de eerste melding.
 */
export function meldTerugkeer(): void {
  if (typeof document === "undefined") return;
  const staat = document.cookie.split("; ").some((c) => c.startsWith(`${BETAALPAGINA_COOKIE}=`));
  if (!staat) return;
  wisBetaalpaginaCookie();
  stuur("terug");
}

/** Na een betaling: een volgende bestelling telt weer vanaf het begin. */
export function wisAfrekenGeheugen(): void {
  if (typeof document === "undefined") return;
  wisBetaalpaginaCookie();
  try {
    sessionStorage.removeItem(SLEUTEL);
  } catch {
    /* niets te wissen */
  }
}
