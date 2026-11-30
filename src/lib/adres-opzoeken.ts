/**
 * Straat en plaats opzoeken bij een Nederlandse postcode en huisnummer.
 *
 * Bron: de Locatieserver van PDOK, het adressenbestand van de overheid
 * (BAG). Gratis en zonder sleutel.
 *
 * Alleen een exacte treffer telt. De vrije zoekvraag van PDOK ("1071ZC 1")
 * geeft bij een onbekend adres gewoon het adres dat er het meest op lijkt:
 * een andere straat, een ander huisnummer. Dat is voor een zoekbalk prima
 * en voor een bezorgadres gevaarlijk, want de klant ziet een ingevuld veld
 * en leest eroverheen. Daarom filteren we op postcode én huisnummer, en
 * geven we bij geen treffer niets terug. Dan typt de klant het zelf.
 *
 * De toevoeging (12A, 12-2) gaat niet mee: straat en plaats zijn voor alle
 * toevoegingen op één huisnummer dezelfde.
 */

const PDOK = "https://api.pdok.nl/bzk/locatieserver/search/v3_1/free";

/** 1234AB, zonder spatie, hoofdletters. */
const POSTCODE = /^[1-9][0-9]{3}[A-Z]{2}$/;
const NUMMER = /^[1-9][0-9]{0,4}$/;

/** Postcode zoals PDOK hem kent, of null als het geen Nederlandse postcode is. */
export function zoekPostcode(ruw: string): string | null {
  const schoon = ruw.replace(/\s+/g, "").toUpperCase();
  return POSTCODE.test(schoon) ? schoon : null;
}

/** Het getal vooraan het huisnummer: "12A" → "12", "12-2" → "12". */
export function zoekHuisnummer(ruw: string): string | null {
  const getal = /^\d+/.exec(ruw.trim())?.[0].replace(/^0+/, "") ?? "";
  return NUMMER.test(getal) ? getal : null;
}

export type GevondenAdres = { straat: string; plaats: string };

export async function zoekAdres(
  postcode: string,
  huisnummer: string,
  timeoutMs = 2500,
): Promise<GevondenAdres | null> {
  const pc = zoekPostcode(postcode);
  const nr = zoekHuisnummer(huisnummer);
  if (!pc || !nr) return null;

  const vraag = new URLSearchParams({ q: "*:*", rows: "1", fl: "straatnaam,woonplaatsnaam" });
  vraag.append("fq", "type:adres");
  vraag.append("fq", `postcode:${pc}`);
  vraag.append("fq", `huisnummer:${nr}`);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const antwoord = await fetch(`${PDOK}?${vraag}`, {
      signal: controller.signal,
      cache: "no-store",
    });
    if (!antwoord.ok) return null;

    const data = (await antwoord.json()) as {
      response?: { docs?: { straatnaam?: unknown; woonplaatsnaam?: unknown }[] };
    };
    const treffer = data.response?.docs?.[0];
    if (typeof treffer?.straatnaam !== "string" || typeof treffer.woonplaatsnaam !== "string") {
      return null;
    }
    return { straat: treffer.straatnaam, plaats: treffer.woonplaatsnaam };
  } catch {
    // PDOK traag of onbereikbaar: dan vult de klant het zelf in.
    return null;
  } finally {
    clearTimeout(timer);
  }
}
