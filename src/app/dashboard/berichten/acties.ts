"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { geldigEmail } from "@/lib/adres";
import { vereisDashboard } from "@/lib/sessie";
import { stuurContactantwoord } from "@/lib/mail";
import { BIJLAGEN_MAX_AANTAL, controleerBijlagen } from "@/lib/bijlagen";
import { wisUploads, zetUploadsInElkaar } from "@/db/bijlage-uploads";
import {
  contactberichtMetAntwoorden,
  legAntwoordVast,
  legKlantreactieVast,
  slaContactberichtOp,
  zetContactStatus,
  type ContactStatus,
} from "@/db/contact";

export type AntwoordStaat =
  | { fase: "leeg" }
  | {
      fase: "fout";
      melding: string;
      /** Wat er getypt was: React leegt het formulier na elke verzending. */
      waarden?: Record<string, string>;
      /** De geüploade bijlagen zijn weg: de browser moet ze opnieuw sturen. */
      opnieuwUploaden?: boolean;
    }
  | { fase: "klaar"; melding: string };

/**
 * Antwoord versturen vanaf info@blusbox.nl en vastleggen bij het bericht.
 * Het adres komt uit het opgeslagen bericht, nooit uit het formulier.
 */
export async function beantwoord(_: AntwoordStaat, formData: FormData): Promise<AntwoordStaat> {
  const actor = await vereisDashboard();
  const id = String(formData.get("id") ?? "");
  const onderwerp = String(formData.get("onderwerp") ?? "").trim().slice(0, 200);
  const tekst = String(formData.get("tekst") ?? "").trim().slice(0, 10000);

  if (!onderwerp) return { fase: "fout", waarden: { onderwerp, tekst }, melding: "Vul een onderwerp in." };
  if (tekst.length < 5) return { fase: "fout", waarden: { onderwerp, tekst }, melding: "Schrijf eerst je antwoord." };

  // De bijlagen zijn vooraf in stukken geüpload (bijlage-acties.ts); hier
  // komen alleen de id's binnen. Ophalen kan alleen wat deze beheerder zelf
  // uploadde.
  const ids = [...new Set(formData.getAll("bijlageIds").map(String))];
  if (ids.length > BIJLAGEN_MAX_AANTAL || ids.some((i) => !/^[0-9a-f-]{36}$/i.test(i))) {
    return { fase: "fout", waarden: { onderwerp, tekst }, melding: "Ongeldige bijlagen.", opnieuwUploaden: true };
  }
  const opgehaald = await zetUploadsInElkaar(ids, actor.id);
  if (!opgehaald.ok) return { fase: "fout", waarden: { onderwerp, tekst }, melding: opgehaald.melding, opnieuwUploaden: true };
  // Opnieuw volledig controleren: soort, grootte en naam, nu het hele bestand er is.
  const gecontroleerd = await controleerBijlagen(
    opgehaald.bestanden.map((b) => ({
      name: b.naam,
      size: b.bytes.byteLength,
      arrayBuffer: async () => b.bytes.slice().buffer,
    })),
  );
  if (!gecontroleerd.ok) {
    await wisUploads(ids, actor.id);
    return { fase: "fout", waarden: { onderwerp, tekst }, melding: gecontroleerd.melding, opnieuwUploaden: true };
  }
  const bijlagen = gecontroleerd.bijlagen;

  const gevonden = await contactberichtMetAntwoorden(id);
  if (!gevonden) return { fase: "fout", waarden: { onderwerp, tekst }, melding: "Bericht niet gevonden." };
  const { bericht, antwoorden } = gevonden;

  // Onder het antwoord staat wat de klant het laatst schreef: na een
  // reactie is dat die reactie, niet meer de eerste vraag.
  const laatsteVanKlant = [...antwoorden].reverse().find((a) => a.richting === "in");
  const origineel = laatsteVanKlant
    ? { naam: bericht.naam, bericht: laatsteVanKlant.tekst, ontvangenOp: laatsteVanKlant.verstuurdOp }
    : { naam: bericht.naam, bericht: bericht.bericht, ontvangenOp: bericht.ontvangenOp };

  const mail = await stuurContactantwoord({
    naar: bericht.email,
    onderwerp,
    tekst,
    origineel,
    bijlagen: bijlagen.map((b) => ({ filename: b.filename, content: b.content })),
  });
  if (!mail.verstuurd) return { fase: "fout", waarden: { onderwerp, tekst }, melding: `Niet verstuurd: ${mail.reden}` };

  await legAntwoordVast({
    berichtId: id,
    onderwerp,
    tekst,
    verstuurdDoor: actor.email,
    bijlagen: bijlagen.map((b) => ({ naam: b.filename, grootte: b.grootte })),
  });
  // Verstuurd: de bestanden hoeven nergens meer te staan.
  await wisUploads(ids, actor.id);
  revalidatePath("/dashboard/berichten");
  revalidatePath(`/dashboard/berichten/${id}`);
  const met =
    bijlagen.length === 0 ? "" : bijlagen.length === 1 ? " met 1 bijlage" : ` met ${bijlagen.length} bijlagen`;
  return { fase: "klaar", melding: `Verstuurd aan ${bericht.email}${met}, vanaf info@blusbox.nl.` };
}

/**
 * Een reactie van de klant zelf in het gesprek zetten, geplakt uit de
 * mailbox. Voor als de automatische koppeling (nog) niet aan staat, of een
 * reactie via een andere weg binnenkwam.
 */
export async function voegReactieToe(_: AntwoordStaat, formData: FormData): Promise<AntwoordStaat> {
  await vereisDashboard();
  const id = String(formData.get("id") ?? "");
  const tekst = String(formData.get("tekst") ?? "").trim().slice(0, 10000);
  const datum = String(formData.get("datum") ?? "");
  if (tekst.length < 2) return { fase: "fout", waarden: { tekst, datum }, melding: "Plak eerst de reactie van de klant." };

  const gevonden = await contactberichtMetAntwoorden(id);
  if (!gevonden) return { fase: "fout", waarden: { tekst, datum }, melding: "Bericht niet gevonden." };

  const ontvangenOp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(datum) ? new Date(`${datum}:00+01:00`) : new Date();
  if (ontvangenOp.getTime() > Date.now() + 60_000) {
    return { fase: "fout", waarden: { tekst, datum }, melding: "Die datum ligt in de toekomst." };
  }

  await legKlantreactieVast({
    berichtId: id,
    onderwerp: `Re: ${gevonden.bericht.onderwerp}`,
    tekst,
    van: gevonden.bericht.email,
    ontvangenOp,
  });
  revalidatePath("/dashboard/berichten");
  revalidatePath(`/dashboard/berichten/${id}`);
  return { fase: "klaar", melding: "Reactie toegevoegd." };
}

export async function zetStatus(formData: FormData): Promise<void> {
  await vereisDashboard();
  const id = String(formData.get("id") ?? "");
  const status = String(formData.get("status") ?? "") as ContactStatus;
  if (!["nieuw", "beantwoord", "gearchiveerd"].includes(status)) return;
  await zetContactStatus(id, status);
  revalidatePath("/dashboard/berichten");
  revalidatePath(`/dashboard/berichten/${id}`);
}

/**
 * Een bericht overnemen dat niet via het formulier binnenkwam: een mail,
 * een telefoontje, een WhatsApp. Daarna is het te beantwoorden zoals elk
 * ander bericht.
 */
export async function voegToe(_: AntwoordStaat, formData: FormData): Promise<AntwoordStaat> {
  await vereisDashboard();
  const naam = String(formData.get("naam") ?? "").trim().slice(0, 120);
  const email = String(formData.get("email") ?? "").trim().slice(0, 200);
  const onderwerp = String(formData.get("onderwerp") ?? "").trim().slice(0, 200) || "Vraag";
  const bericht = String(formData.get("bericht") ?? "").trim().slice(0, 10000);
  const datum = String(formData.get("datum") ?? "");

  if (!naam) return { fase: "fout", waarden: { naam, email, onderwerp, bericht, datum }, melding: "Vul de naam in." };
  if (!geldigEmail(email)) return { fase: "fout", waarden: { naam, email, onderwerp, bericht, datum }, melding: "Vul een geldig e-mailadres in." };
  if (bericht.length < 2) return { fase: "fout", waarden: { naam, email, onderwerp, bericht, datum }, melding: "Plak het bericht." };

  const ontvangenOp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(datum)
    ? new Date(`${datum}:00+01:00`)
    : new Date();

  const id = await slaContactberichtOp({ naam, email, onderwerp, bericht, bron: "handmatig", ontvangenOp });
  revalidatePath("/dashboard/berichten");
  redirect(`/dashboard/berichten/${id}`);
}
