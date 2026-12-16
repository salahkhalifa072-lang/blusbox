import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Inkomende mail via MailerSend inbound routing.
 *
 * Wat hier staat is los te testen: de handtekeningcontrole, het uitlezen
 * van de payload en het wegknippen van de geciteerde voorgeschiedenis. De
 * route in app/api/mail/inkomend doet alleen het koppelen aan de database.
 */

/**
 * MailerSend ondertekent elke webhook met HMAC-SHA256 over de ruwe body,
 * hex-gecodeerd, in de kop `Signature`. Zonder deze controle kan iedereen
 * die de URL kent berichten in het dashboard zetten.
 */
export function handtekeningKlopt(body: string, handtekening: string | null, geheim: string): boolean {
  if (!handtekening || !geheim) return false;
  const verwacht = createHmac("sha256", geheim).update(body, "utf8").digest("hex");
  const a = Buffer.from(verwacht, "utf8");
  const b = Buffer.from(handtekening.trim().toLowerCase(), "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

export type InkomendeMail = {
  id: string;
  van: string;
  naam: string;
  onderwerp: string;
  tekst: string;
  ontvangenOp: Date;
};

type Ruw = Record<string, unknown>;
const tekstVan = (w: unknown): string => (typeof w === "string" ? w : "");
const object = (w: unknown): Ruw => (w && typeof w === "object" ? (w as Ruw) : {});

/** Kaal HTML naar leesbare tekst, voor mails zonder tekstdeel. */
function htmlNaarTekst(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h\d)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

/**
 * De payload van een `inbound.message` uitlezen. Geeft null bij alles wat
 * geen inkomend bericht is (zoals de testaanroep die MailerSend doet bij
 * het opslaan van de route) of waar het afzenderadres ontbreekt.
 */
export function leesInkomendeMail(payload: unknown): InkomendeMail | null {
  const p = object(payload);
  if (p.type !== "inbound.message") return null;
  const d = object(p.data);
  const from = object(d.from);
  const van = tekstVan(from.email).trim().toLowerCase();
  if (!van.includes("@")) return null;

  const datum = new Date(tekstVan(d.date) || tekstVan(d.created_at) || tekstVan(p.created_at));
  const tekst = tekstVan(d.text) || htmlNaarTekst(tekstVan(d.html));
  return {
    id: tekstVan(d.id) || tekstVan(p.inbound_id) || `${van}-${datum.getTime()}`,
    van,
    naam: tekstVan(from.name).trim(),
    onderwerp: tekstVan(d.subject).trim() || "(geen onderwerp)",
    tekst,
    ontvangenOp: Number.isNaN(datum.getTime()) ? new Date() : datum,
  };
}

/**
 * Regels waar de geciteerde voorgeschiedenis begint. Gmail, Apple Mail en
 * Outlook, in het Nederlands en Engels, plus de eigen voettekst van onze
 * antwoordmail.
 */
const CITAATBEGIN: RegExp[] = [
  /^-{2,}\s*(oorspronkelijk bericht|original message|doorgestuurd bericht|forwarded message)/i,
  /^_{10,}\s*$/,
  /^(van|from)\s*:\s*\S/i,
  /^—\s*$/, // scheidingsteken boven de voettekst van onze antwoordmail
];

/** "Op <datum> schreef X:" en varianten, mogelijk over twee regels verdeeld. */
function isAanhef(regel: string, volgende: string): boolean {
  const r = regel.trim();
  if (!/^(op|on|am|le)\s.+/i.test(r)) return false;
  const woord = /\b(schreef|wrote|geschreven|schrieb|a écrit)\b/i;
  // "Op … schreef Blusbox <info@blusbox.nl>:" op één regel
  if (woord.test(r) && /:\s*$/.test(r)) return true;
  // Over twee regels: "Op … schreef Blusbox <" + "info@blusbox.nl>:"
  return woord.test(`${r} ${volgende.trim()}`) && /:\s*$/.test(volgende.trim());
}

/**
 * Alleen wat de klant nu schreef: alles vanaf het citaat van de vorige
 * mail eraf. Blijft er niets over (iemand typte in het citaat), dan de
 * volledige tekst, want liever te veel dan een lege reactie.
 */
export function alleenNieuweTekst(tekst: string): string {
  const regels = tekst.replace(/\r\n?/g, "\n").split("\n");
  let einde = regels.length;
  for (let i = 0; i < regels.length; i++) {
    const r = regels[i].trim();
    if (r.startsWith(">") || CITAATBEGIN.some((re) => re.test(r)) || isAanhef(r, regels[i + 1] ?? "")) {
      einde = i;
      break;
    }
  }
  const nieuw = regels.slice(0, einde).join("\n").trim();
  return nieuw || tekst.trim();
}
