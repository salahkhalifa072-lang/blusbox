"use server";

import { revalidatePath } from "next/cache";
import { vereisDashboard } from "@/lib/sessie";
import { maakCode, zetActief } from "@/db/korting";
import { controleerNieuweCode, normaliseerCode, toonPercentage } from "@/lib/korting";
import { magKortingscodesMaken, vereis } from "@/lib/rollen";

/**
 * Een kortingscode aan- of uitzetten.
 *
 * Uitzetten en niet verwijderen. Een verwijderde code laat bestellingen
 * achter met een kortingsbedrag dat nergens meer op terug te voeren is;
 * een uitgezette code blijft verklaarbaar en is met één klik terug.
 */

export type CodeStaat =
  | { fase: "leeg" }
  | { fase: "fout"; melding: string }
  | { fase: "klaar"; melding: string };

export async function wisselActief(
  _vorige: CodeStaat,
  formData: FormData,
): Promise<CodeStaat> {
  await vereisDashboard();

  const code = normaliseerCode(String(formData.get("code") ?? ""));
  const naar = formData.get("naar") === "aan";

  if (!code) return { fase: "fout", melding: "Geen code opgegeven." };

  try {
    await zetActief(code, naar);
  } catch (fout) {
    return {
      fase: "fout",
      melding: `Niet gelukt: ${(fout as Error).message}`,
    };
  }

  revalidatePath("/dashboard/kortingscodes");
  revalidatePath("/afrekenen");

  return {
    fase: "klaar",
    melding: naar
      ? `${code} staat weer aan.`
      : `${code} is uitgezet; nieuwe bestellingen krijgen geen korting meer.`,
  };
}

export type NieuweCodeStaat =
  | { fase: "leeg" }
  | { fase: "fout"; velden: Record<string, string>; melding?: string }
  | { fase: "klaar"; melding: string; code: string };

/** Een nieuwe kortingscode aanmaken vanuit het beheer. Alleen de admin. */
export async function maakKortingscode(
  _vorige: NieuweCodeStaat,
  formData: FormData,
): Promise<NieuweCodeStaat> {
  const actor = await vereisDashboard();
  vereis(magKortingscodesMaken(actor.rol), "kortingscodes aanmaken");

  const lees = (k: string) => String(formData.get(k) ?? "");
  const oordeel = controleerNieuweCode({
    code: lees("code"),
    omschrijving: lees("omschrijving"),
    percentage: lees("percentage"),
    geldigTot: lees("geldigTot"),
    maxGebruik: lees("maxGebruik"),
    bevestigd: formData.get("bevestigd") === "ja",
  });
  if (!oordeel.goed) return { fase: "fout", velden: oordeel.velden };

  const { code } = oordeel;
  try {
    if ((await maakCode(code)) === "bestaat") {
      return {
        fase: "fout",
        velden: {
          code: `${code.code.toUpperCase()} bestaat al (zie de tabel hieronder). Kies een andere naam, of zet de bestaande weer aan als hij uit staat.`,
        },
      };
    }
  } catch (fout) {
    console.error("Kortingscode niet aangemaakt:", fout);
    return { fase: "fout", velden: {}, melding: "Opslaan mislukte. Probeer het opnieuw." };
  }

  revalidatePath("/dashboard/kortingscodes");
  return {
    fase: "klaar",
    code: code.code,
    melding: `${code.code.toUpperCase()} staat aan: ${toonPercentage(code.percentageBp)} korting op de Blusbox.`,
  };
}
