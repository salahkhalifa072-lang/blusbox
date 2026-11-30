/**
 * Kortingscodes: de rekenkern en het oordeel.
 *
 * Niets in dit bestand raakt de database of een verzoek aan, zodat elke
 * regel hieronder te testen is zonder iets op te starten. Het ophalen
 * staat in db/korting.ts, het toepassen in lib/winkelwagen.ts.
 *
 * Percentages in basispunten, net als bij het affiliateprogramma: 2000 is
 * 20,00%. Een percentage als kommagetal bewaren is vragen om 19,999999%,
 * en dat soort afwijkingen komen pas boven water op een factuur.
 *
 * De code wordt nergens als geheim behandeld. Hij staat in een mailing of
 * op een folder en wordt doorverteld — dat is precies de bedoeling. De
 * bescherming zit in de geldigheidsregels, niet in geheimhouding.
 */

/** Zoals de code in de database staat en zoals hij vergeleken wordt. */
export type Kortingscode = {
  code: string;
  omschrijving: string | null;
  percentageBp: number;
  actief: boolean;
  geldigTot: Date | null;
  /** null betekent onbeperkt */
  maxGebruik: number | null;
  aantalGebruikt: number;
};

export type KortingOordeel =
  | { geldig: true; code: string; percentageBp: number }
  | { geldig: false; reden: string };

/** Hoogste korting die we accepteren; daarboven is het vrijwel zeker een typefout. */
export const MAX_PERCENTAGE_BP = 5000;

/**
 * Invoer omzetten naar de vorm waarin codes worden opgeslagen.
 *
 * Kleine letters, geen spaties, geen streepjes. Iemand die GLASVEZEL 20
 * overtypt van een folder hoort niet op een foutmelding te stuiten omdat
 * hij een spatie meenam — dat is onze administratie, niet zijn probleem.
 */
export function normaliseerCode(invoer: string): string {
  return invoer
    .trim()
    .toLowerCase()
    .replace(/[\s._-]+/g, "")
    .slice(0, 40);
}

/**
 * Mag deze code nu gebruikt worden?
 *
 * `null` betekent: niet gevonden. Dat levert dezelfde melding op als een
 * uitgeschakelde code. Onderscheid maken zou een bezoeker laten raden
 * welke codes bestaan, en dat is precies hoe mensen andermans
 * kortingscodes vinden.
 */
export function beoordeelCode(
  rij: Kortingscode | null,
  nu: Date = new Date(),
): KortingOordeel {
  const onbekend = {
    geldig: false as const,
    reden: "Deze kortingscode is niet geldig.",
  };

  if (!rij) return onbekend;
  if (!rij.actief) return onbekend;

  if (rij.geldigTot && rij.geldigTot.getTime() <= nu.getTime()) {
    return { geldig: false, reden: "Deze kortingscode is verlopen." };
  }

  if (rij.maxGebruik !== null && rij.aantalGebruikt >= rij.maxGebruik) {
    return {
      geldig: false,
      reden: "Deze kortingscode is niet meer beschikbaar.",
    };
  }

  // Een code met 0% is geen korting maar wel een belofte aan de klant.
  // Die laten we niet door: beter een nette fout dan een bon waarop
  // "korting: € 0,00" staat.
  if (rij.percentageBp <= 0 || rij.percentageBp > MAX_PERCENTAGE_BP) {
    return { geldig: false, reden: "Deze kortingscode is niet geldig." };
  }

  return { geldig: true, code: rij.code, percentageBp: rij.percentageBp };
}

/**
 * Het kortingsbedrag over een bedrag in centen.
 *
 * Eén keer afronden, op het einde. Per regel afronden en dan optellen
 * loopt bij meerdere stuks uiteen met het bedrag dat de klant op de
 * bevestiging ziet, en dat verschil moet iemand later uitleggen.
 */
export function kortingCenten(bedragCenten: number, percentageBp: number): number {
  if (bedragCenten <= 0 || percentageBp <= 0) return 0;
  return Math.round((bedragCenten * percentageBp) / 10_000);
}

/** Wat er overblijft. Nooit onder nul, ook niet bij een onzinnig percentage. */
export function naKorting(bedragCenten: number, percentageBp: number): number {
  return Math.max(0, bedragCenten - kortingCenten(bedragCenten, percentageBp));
}

/** 2000 → "20%". Hele procenten waar het kan, anders met komma. */
export function toonPercentage(percentageBp: number): string {
  const procent = percentageBp / 100;
  return Number.isInteger(procent)
    ? `${procent}%`
    : `${procent.toString().replace(".", ",")}%`;
}

/* ------------------------------------------------------ nieuwe codes */

/** Vanaf dit percentage moet de beheerder het percentage expliciet bevestigen. */
export const BEVESTIG_VANAF_BP = 2500;

/** Wat het formulier in het beheer instuurt, nog onbewerkt. */
export type NieuweCodeInvoer = {
  code: string;
  omschrijving: string;
  /** In procenten, zoals getypt: "10", "12,5". */
  percentage: string;
  /** JJJJ-MM-DD of leeg: geldig tot en met die dag, Nederlandse tijd. */
  geldigTot: string;
  /** Leeg is onbeperkt. */
  maxGebruik: string;
  /** Aangevinkt "ja, dit percentage klopt". */
  bevestigd: boolean;
};

export type NieuweCode = {
  code: string;
  omschrijving: string | null;
  percentageBp: number;
  geldigTot: Date | null;
  maxGebruik: number | null;
};

export type NieuweCodeOordeel =
  | { goed: true; code: NieuweCode }
  | { goed: false; velden: Record<string, string> };

/**
 * Het einde van een dag in Nederland: het begin van de dag erna, in
 * Amsterdamse tijd. "Geldig tot 31 december" moet tot en met oudejaarsavond
 * werken, ook om 23:30, en niet om 01:00 (winter) of 02:00 (zomer) 's
 * nachts ervoor al verlopen.
 */
export function eindeVanDag(isoDatum: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDatum);
  if (!m) return null;
  const [j, mnd, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const middernachtUtc = Date.UTC(j, mnd - 1, d + 1);
  // Bestaat de datum niet (31 februari), dan schuift Date.UTC hem door.
  const controle = new Date(Date.UTC(j, mnd - 1, d));
  if (controle.getUTCMonth() !== mnd - 1 || controle.getUTCDate() !== d) return null;

  const verschuiving = (moment: number) => {
    const deel = new Intl.DateTimeFormat("en-US", {
      timeZone: "Europe/Amsterdam",
      timeZoneName: "shortOffset",
    })
      .formatToParts(new Date(moment))
      .find((p) => p.type === "timeZoneName")?.value;
    const uren = /GMT([+-]\d+)/.exec(deel ?? "")?.[1];
    return (uren ? Number(uren) : 0) * 3_600_000;
  };
  return new Date(middernachtUtc - verschuiving(middernachtUtc));
}

/**
 * Een nieuwe code uit het beheerformulier controleren.
 *
 * Los van de database en daardoor los te testen. Of de code al bestaat,
 * beslist de database (unieke index); dat kan hier niet betrouwbaar.
 */
export function controleerNieuweCode(
  invoer: NieuweCodeInvoer,
  nu: Date = new Date(),
): NieuweCodeOordeel {
  const velden: Record<string, string> = {};

  const code = normaliseerCode(invoer.code);
  if (!/^[a-z0-9]{3,40}$/.test(code)) {
    velden.code =
      "Gebruik 3 tot 40 letters en cijfers. Spaties en streepjes mogen, die vallen weg.";
  }

  const percentage = Number(invoer.percentage.trim().replace(",", "."));
  const percentageBp = Math.round(percentage * 100);
  if (!invoer.percentage.trim() || !Number.isFinite(percentage) || percentageBp <= 0) {
    velden.percentage = "Vul een percentage in, bijvoorbeeld 10.";
  } else if (percentageBp > MAX_PERCENTAGE_BP) {
    velden.percentage = `Meer dan ${toonPercentage(MAX_PERCENTAGE_BP)} kan niet.`;
  } else if (Math.abs(percentage * 100 - percentageBp) > 1e-6) {
    velden.percentage = "Hooguit twee cijfers achter de komma.";
  } else if (percentageBp >= BEVESTIG_VANAF_BP && !invoer.bevestigd) {
    velden.percentage = `${toonPercentage(percentageBp)} is veel. Vink aan dat dit klopt.`;
  }

  let geldigTot: Date | null = null;
  if (invoer.geldigTot.trim()) {
    geldigTot = eindeVanDag(invoer.geldigTot.trim());
    if (!geldigTot) velden.geldigTot = "Kies een geldige datum.";
    else if (geldigTot.getTime() <= nu.getTime()) {
      velden.geldigTot = "Deze datum is al voorbij.";
    }
  }

  let maxGebruik: number | null = null;
  if (invoer.maxGebruik.trim()) {
    maxGebruik = Number(invoer.maxGebruik.trim());
    if (!Number.isInteger(maxGebruik) || maxGebruik < 1 || maxGebruik > 100_000) {
      velden.maxGebruik = "Een heel getal vanaf 1, of leeg voor onbeperkt.";
    }
  }

  if (Object.keys(velden).length > 0) return { goed: false, velden };

  return {
    goed: true,
    code: {
      code,
      omschrijving: invoer.omschrijving.trim().slice(0, 120) || null,
      percentageBp,
      geldigTot,
      maxGebruik,
    },
  };
}
