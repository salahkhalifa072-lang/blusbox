/**
 * Bijlagen bij een antwoord uit Berichten: controleren vóór ze de deur uit
 * gaan.
 *
 * De bestanden worden nergens opgeslagen. Ze gaan rechtstreeks als bijlage
 * mee met de mail; in het gesprek blijven alleen naam en grootte staan.
 * Wat niet bewaard wordt, kan ook niet uitlekken.
 *
 * Het soort bestand wordt bepaald aan de eerste bytes, niet aan de naam of
 * aan wat de browser opgeeft: allebei zijn vrij in te vullen. Een .exe die
 * "rapport.pdf" heet, komt hier niet door.
 */

/**
 * Samen niet meer dan dit. MailerSend neemt tot 25 MB aan, maar een
 * bijlage wordt in de mail een derde groter (base64), en Gmail en Outlook
 * weigeren een bericht rond de 20 à 25 MB. Met 15 MB komt het overal aan.
 */
export const BIJLAGEN_MAX_BYTES = 15 * 1024 * 1024;
export const BIJLAGEN_MAX_AANTAL = 10;

/**
 * Vercel neemt per verzoek maximaal 4,5 MB aan; de browser stuurt grotere
 * bestanden daarom in stukken van deze grootte.
 */
export const BIJLAGE_STUK_BYTES = 3 * 1024 * 1024;

export function aantalStukken(grootte: number): number {
  return Math.max(1, Math.ceil(grootte / BIJLAGE_STUK_BYTES));
}

export type BijlageSoort = "pdf" | "png" | "jpg";

const EXTENSIE: Record<BijlageSoort, string> = { pdf: ".pdf", png: ".png", jpg: ".jpg" };

/** Voor het kiesvenster in de browser. Alleen gemak: de server beslist. */
export const BIJLAGEN_ACCEPT = ".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png";

export type GecontroleerdeBijlage = {
  filename: string;
  /** base64, zonder data:-prefix, zoals MailerSend het wil */
  content: string;
  grootte: number;
  soort: BijlageSoort;
};

/** Wat in het gesprek bewaard blijft: geen inhoud. */
export type BijlageInfo = { naam: string; grootte: number };

export function soortVan(bytes: Uint8Array): BijlageSoort | null {
  const begint = (...b: number[]) => b.every((v, i) => bytes[i] === v);
  if (begint(0x25, 0x50, 0x44, 0x46, 0x2d)) return "pdf"; // %PDF-
  if (begint(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "png";
  if (begint(0xff, 0xd8, 0xff)) return "jpg";
  return null;
}

/**
 * Een naam die overal veilig is: geen map ervoor, geen stuurtekens, geen
 * tekens die Windows of een mailprogramma verkeerd leest, en altijd de
 * extensie die bij de inhoud hoort.
 */
export function veiligeBestandsnaam(naam: string, soort: BijlageSoort): string {
  const basis = naam.split(/[\\/]/).pop() ?? "";
  const schoon = basis
    .normalize("NFC")
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, "")
    .replace(/[<>:"|?*;]/g, "")
    .replace(/\s+/g, " ")
    .replace(/\.[a-z0-9]{1,5}$/i, "")
    .replace(/^[.\s-]+|[.\s]+$/g, "")
    .slice(0, 80)
    .trim();
  return (schoon || "document") + EXTENSIE[soort];
}

export function leesbareGrootte(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} kB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
}

type Invoer = { name: string; size: number; arrayBuffer(): Promise<ArrayBuffer> };

/**
 * De bestanden uit het formulier controleren en klaarmaken voor de mail.
 * Een leeg bestandsveld (niets gekozen) stuurt de browser mee als bestand
 * zonder naam van 0 bytes; dat telt niet mee.
 */
export async function controleerBijlagen(
  invoer: unknown[],
): Promise<{ ok: true; bijlagen: GecontroleerdeBijlage[] } | { ok: false; melding: string }> {
  const bestanden = invoer.filter(
    (b): b is Invoer =>
      typeof b === "object" &&
      b !== null &&
      typeof (b as Invoer).arrayBuffer === "function" &&
      typeof (b as Invoer).size === "number" &&
      !((b as Invoer).size === 0 && !(b as Invoer).name),
  );
  if (bestanden.length === 0) return { ok: true, bijlagen: [] };
  if (bestanden.length > BIJLAGEN_MAX_AANTAL) {
    return { ok: false, melding: `Maximaal ${BIJLAGEN_MAX_AANTAL} bijlagen per antwoord.` };
  }

  // Eerst de opgegeven groottes, zodat een te groot bestand niet eens
  // ingelezen wordt.
  const opgegeven = bestanden.reduce((s, b) => s + b.size, 0);
  if (opgegeven > BIJLAGEN_MAX_BYTES) {
    return {
      ok: false,
      melding: `De bijlagen zijn samen ${leesbareGrootte(opgegeven)}; dat mag maximaal ${leesbareGrootte(BIJLAGEN_MAX_BYTES)} zijn.`,
    };
  }

  const klaar: GecontroleerdeBijlage[] = [];
  let totaal = 0;
  for (const b of bestanden) {
    const naam = String(b.name ?? "");
    if (b.size === 0) return { ok: false, melding: `"${naam || "bestand"}" is leeg.` };
    const bytes = new Uint8Array(await b.arrayBuffer());
    totaal += bytes.byteLength;
    if (totaal > BIJLAGEN_MAX_BYTES) {
      return { ok: false, melding: `De bijlagen zijn samen te groot; maximaal ${leesbareGrootte(BIJLAGEN_MAX_BYTES)}.` };
    }
    const soort = soortVan(bytes);
    if (!soort) {
      return {
        ok: false,
        melding: `"${veiligeWeergave(naam)}" is geen PDF, JPG of PNG. Alleen die soorten kunnen mee.`,
      };
    }
    klaar.push({
      filename: veiligeBestandsnaam(naam, soort),
      content: Buffer.from(bytes).toString("base64"),
      grootte: bytes.byteLength,
      soort,
    });
  }

  // Twee keer dezelfde naam is verwarrend voor de klant: nummeren.
  const gezien = new Map<string, number>();
  for (const b of klaar) {
    const n = (gezien.get(b.filename) ?? 0) + 1;
    gezien.set(b.filename, n);
    if (n > 1) b.filename = b.filename.replace(/(\.[a-z]+)$/, ` (${n})$1`);
  }
  return { ok: true, bijlagen: klaar };
}

/** Voor in een foutmelding: kort en zonder stuurtekens. */
function veiligeWeergave(naam: string): string {
  return (naam.split(/[\\/]/).pop() ?? "").replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 60) || "bestand";
}
