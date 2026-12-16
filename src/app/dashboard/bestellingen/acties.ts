"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { orders } from "@/db/schema";
import { vereisDashboard } from "@/lib/sessie";
import { magBestellingVerwijderen, magFactureren, vereis } from "@/lib/rollen";
import { verwijderOnbetaaldeBestelling } from "@/db/bestelling-verwijderen";
import { laatSessieVerlopen, stripeBeschikbaar } from "@/lib/stripe";
import {
  stuurBerichtAanKlant,
  stuurBerichtkopie,
  stuurBezorgbericht,
  stuurFactuurKopie,
  stuurVerzendbericht,
  stuurWebshopFactuur,
} from "@/lib/mail";
import { factureerWebshopbestelling } from "@/db/facturen";
import { contactadresVanBestelling } from "@/db/queries";

/**
 * §9.5 afhandeling: een bestelling doorzetten naar verzonden of geleverd.
 *
 * Operations mag dit — het is dagelijks werk, geen terugroepactie. De
 * rolcontrole zit in `vereisDashboard`; alleen recall is admin-only (§9.7).
 *
 * De mail volgt op de statuswijziging en niet andersom. Blijft de mail
 * steken, dan is de bestelling nog steeds verzonden en kan het bericht
 * opnieuw. Zou het omgekeerd zijn, dan zou een storing bij de mailprovider
 * de afhandeling blokkeren.
 */

export type AfhandelStaat =
  | { fase: "leeg" }
  | { fase: "fout"; melding: string }
  | { fase: "klaar"; melding: string };

/**
 * "2026-12-03" uit het datumveld naar een tijdstip midden op die dag
 * (Nederlandse tijd), zodat de datum in elke weergave dezelfde dag blijft.
 * Een datum in de toekomst of onleesbare invoer geeft null.
 */
function verzenddatum(tekst: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(tekst)) return null;
  const datum = new Date(`${tekst}T12:00:00+01:00`);
  if (Number.isNaN(datum.getTime())) return null;
  if (datum.getTime() > Date.now() + 24 * 60 * 60 * 1000) return null;
  return datum;
}

export async function markeerVerzonden(
  _vorige: AfhandelStaat,
  formData: FormData,
): Promise<AfhandelStaat> {
  await vereisDashboard();

  const ordernummer = String(formData.get("ordernummer") ?? "").trim();
  const track = String(formData.get("trackAndTrace") ?? "").trim();
  // Achteraf bijwerken: een pakket dat al dagen onderweg of bezorgd is,
  // hoeft de klant niet alsnog een verzendmail te geven.
  const zonderMail = formData.get("zonderMail") === "on";
  const datumTekst = String(formData.get("verzondenOp") ?? "").trim();
  if (!ordernummer) return { fase: "fout", melding: "Geen bestelling gekozen." };

  const verzondenOp = datumTekst ? verzenddatum(datumTekst) : new Date();
  if (!verzondenOp) {
    return { fase: "fout", melding: "Ongeldige verzenddatum (niet in de toekomst)." };
  }

  const [order] = await db
    .select({ status: orders.status, verzondenOp: orders.verzondenOp })
    .from(orders)
    .where(eq(orders.ordernummer, ordernummer))
    .limit(1);

  if (!order) return { fase: "fout", melding: "Bestelling niet gevonden." };
  if (order.status === "nieuw") {
    return {
      fase: "fout",
      melding: "Deze bestelling is nog niet betaald. Niet verzenden.",
    };
  }
  if (order.verzondenOp) {
    return { fase: "fout", melding: "Al als verzonden gemarkeerd." };
  }

  await db
    .update(orders)
    .set({
      status: "verzonden",
      verzondenOp,
      trackAndTrace: track || null,
    })
    .where(eq(orders.ordernummer, ordernummer));

  revalidatePath("/dashboard/bestellingen");
  revalidatePath("/dashboard");

  if (zonderMail) {
    return { fase: "klaar", melding: `${ordernummer} staat op verzonden, zonder mail aan de klant.` };
  }

  const mail = await stuurVerzendbericht(ordernummer);

  return {
    fase: "klaar",
    melding: mail.verstuurd
      ? `${ordernummer} staat op verzonden, bericht verstuurd.`
      : `${ordernummer} staat op verzonden, maar het bericht ging niet weg: ${mail.reden}`,
  };
}

export async function markeerGeleverd(
  _vorige: AfhandelStaat,
  formData: FormData,
): Promise<AfhandelStaat> {
  await vereisDashboard();

  const ordernummer = String(formData.get("ordernummer") ?? "").trim();
  if (!ordernummer) return { fase: "fout", melding: "Geen bestelling gekozen." };

  const [order] = await db
    .select({ geleverdOp: orders.geleverdOp })
    .from(orders)
    .where(eq(orders.ordernummer, ordernummer))
    .limit(1);

  if (!order) return { fase: "fout", melding: "Bestelling niet gevonden." };
  if (order.geleverdOp) {
    return { fase: "fout", melding: "Al als geleverd gemarkeerd." };
  }

  // Deze datum bepaalt wanneer de herroepingstermijn afloopt; hem later
  // aanpassen verschuift een wettelijke termijn, dus dat kan hier niet.
  await db
    .update(orders)
    .set({ status: "geleverd", geleverdOp: new Date() })
    .where(eq(orders.ordernummer, ordernummer));

  const mail = await stuurBezorgbericht(ordernummer);

  revalidatePath("/dashboard/bestellingen");
  revalidatePath("/dashboard");

  return {
    fase: "klaar",
    melding: mail.verstuurd
      ? `${ordernummer} staat op geleverd, bericht met de bedenktijd verstuurd.`
      : `${ordernummer} staat op geleverd, maar het bericht ging niet weg: ${mail.reden}`,
  };
}

/**
 * Een zelfgeschreven bericht aan de klant van één bestelling.
 *
 * Het ordernummer bepaalt de ontvanger; het formulier heeft geen
 * "aan"-veld. Dat is geen vergetelheid maar de begrenzing: hiermee kun je
 * je eigen klanten aanschrijven over hun eigen bestelling, en niets
 * anders. Een vrij adresveld zou dit een verzendmachine maken waarmee
 * iemand met dashboardtoegang post namens blusbox.nl rond kan sturen.
 *
 * De ondergrens op de berichtlengte vangt de lege verzending af die je
 * krijgt als iemand per ongeluk op Enter drukt in het onderwerpveld.
 */
export async function stuurKlantbericht(
  _vorige: AfhandelStaat,
  formData: FormData,
): Promise<AfhandelStaat> {
  await vereisDashboard();

  const ordernummer = String(formData.get("ordernummer") ?? "").trim();
  const onderwerp = String(formData.get("onderwerp") ?? "").trim();
  const bericht = String(formData.get("bericht") ?? "").trim();

  if (!ordernummer) return { fase: "fout", melding: "Geen bestelling gekozen." };
  if (!onderwerp) return { fase: "fout", melding: "Vul een onderwerp in." };
  if (bericht.length < 10) {
    return { fase: "fout", melding: "Schrijf eerst een bericht." };
  }

  const [order] = await db
    .select({ ordernummer: orders.ordernummer })
    .from(orders)
    .where(eq(orders.ordernummer, ordernummer))
    .limit(1);
  if (!order) return { fase: "fout", melding: "Bestelling niet gevonden." };

  const klantEmail = await contactadresVanBestelling(ordernummer);
  if (!klantEmail) {
    return { fase: "fout", melding: "Geen e-mailadres bij deze bestelling." };
  }

  const mail = await stuurBerichtAanKlant(ordernummer, onderwerp, bericht);
  if (!mail.verstuurd) {
    return { fase: "fout", melding: `Niet verstuurd: ${mail.reden}` };
  }

  // De kopie volgt pas na een geslaagde klantmail, en telt niet mee voor
  // het slagen ervan: het bericht ís verstuurd, dat kan een mislukte
  // kopie niet meer ongedaan maken. Wel benoemen, anders denk je straks
  // dat er niets gestuurd is omdat je niets in je eigen postvak ziet.
  const kopie = await stuurBerichtkopie(
    ordernummer,
    klantEmail,
    onderwerp,
    bericht,
  );

  return {
    fase: "klaar",
    melding: kopie.verstuurd
      ? `Verstuurd aan ${klantEmail}. Kopie staat in je postvak.`
      : `Verstuurd aan ${klantEmail}. Kopie mislukte: ${kopie.reden}`,
  };
}

/**
 * Een nooit-betaalde bestelling definitief verwijderen (testbestelling,
 * vergissing). Alleen de admin, en alleen na het overtypen van het
 * bestelnummer: dit is niet terug te draaien.
 *
 * Of het mag, beslist db/bestelling-verwijderen: betaalde, verzonden of
 * geleverde bestellingen blijven altijd staan.
 */
export async function verwijderBestelling(
  _vorige: AfhandelStaat,
  formData: FormData,
): Promise<AfhandelStaat> {
  const actor = await vereisDashboard();
  vereis(magBestellingVerwijderen(actor.rol), "bestelling verwijderen");

  const ordernummer = String(formData.get("ordernummer") ?? "").trim();
  const bevestiging = String(formData.get("bevestiging") ?? "").trim().toUpperCase();
  if (!ordernummer) return { fase: "fout", melding: "Geen bestelnummer." };
  if (bevestiging !== ordernummer.toUpperCase()) {
    return { fase: "fout", melding: "Het overgetypte bestelnummer klopt niet. Er is niets verwijderd." };
  }

  const uitkomst = await verwijderOnbetaaldeBestelling(ordernummer, actor.email);
  if (!uitkomst.ok) return { fase: "fout", melding: uitkomst.reden };

  console.warn(
    `[verwijderen] ${uitkomst.ordernummer}${uitkomst.factuurnummer ? ` (${uitkomst.factuurnummer})` : ""} verwijderd door ${actor.email}`,
  );

  // De betaallink onbruikbaar maken: niemand mag nog kunnen betalen voor
  // een bestelling die niet meer bestaat. Lukt dat niet, dan is de
  // bestelling evengoed weg; een open sessie verloopt vanzelf.
  if (uitkomst.sessieId?.startsWith("cs_") && stripeBeschikbaar()) {
    await laatSessieVerlopen(uitkomst.sessieId);
  }

  revalidatePath("/dashboard", "layout");
  return { fase: "klaar", melding: `${uitkomst.ordernummer} is verwijderd.` };
}

/**
 * Btw-factuur achteraf voor een betaalde webshopbestelling.
 *
 * Twee stappen, bewust: eerst maken (dan staat de pdf klaar om te
 * bekijken of zelf door te sturen), pas daarna mailen. Zo gaat er niets
 * naar de klant voordat je de factuur hebt kunnen zien.
 */
export async function maakWebshopFactuur(
  _vorige: AfhandelStaat,
  formData: FormData,
): Promise<AfhandelStaat> {
  const actor = await vereisDashboard();
  vereis(magFactureren(actor.rol), "facturen maken");

  const ordernummer = String(formData.get("ordernummer") ?? "").trim();
  if (!ordernummer) return { fase: "fout", melding: "Geen bestelling gekozen." };

  const uitkomst = await factureerWebshopbestelling(ordernummer);
  if (!uitkomst.ok) return { fase: "fout", melding: uitkomst.reden };

  revalidatePath("/dashboard/bestellingen");
  revalidatePath("/dashboard/facturen");
  return {
    fase: "klaar",
    melding: uitkomst.nieuw
      ? `Factuur ${uitkomst.factuurnummer} staat klaar.`
      : `Er was al factuur ${uitkomst.factuurnummer}.`,
  };
}

/** De webshopfactuur naar de klant, met een kopie voor de administratie. */
export async function mailWebshopFactuur(
  _vorige: AfhandelStaat,
  formData: FormData,
): Promise<AfhandelStaat> {
  const actor = await vereisDashboard();
  vereis(magFactureren(actor.rol), "facturen versturen");

  const factuurnummer = String(formData.get("factuurnummer") ?? "").trim();
  if (!factuurnummer) return { fase: "fout", melding: "Geen factuur gekozen." };

  const mail = await stuurWebshopFactuur(factuurnummer);
  if (!mail.verstuurd) return { fase: "fout", melding: `Niet verstuurd: ${mail.reden}` };

  const kopie = await stuurFactuurKopie(factuurnummer);
  if (!kopie.verstuurd) {
    console.error(`Kopie van factuur ${factuurnummer} niet verstuurd: ${kopie.reden}`);
  }
  return { fase: "klaar", melding: "Gemaild naar de klant." };
}
