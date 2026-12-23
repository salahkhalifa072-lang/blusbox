import { and, asc, count, desc, eq, isNull, or, sql } from "drizzle-orm";
import type { PgDatabase } from "drizzle-orm/pg-core";
import { contactantwoorden, contactberichten, orders, users } from "@/db/schema";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Handle = PgDatabase<any, any, any>;

/** De app-database pas laden als hij nodig is, zodat tests een eigen kunnen meegeven. */
async function appDb(): Promise<Handle> {
  const { db } = await import("./index");
  return db as unknown as Handle;
}

/**
 * Contactberichten: opslaan vanuit het formulier, lezen en beantwoorden
 * vanuit het beheer. De rolcontrole zit in de pagina's en acties
 * (vereisDashboard); dit bestand doet alleen de database.
 */

export type ContactStatus = "nieuw" | "beantwoord" | "gearchiveerd";

export async function slaContactberichtOp(bericht: {
  naam: string;
  email: string;
  onderwerp: string;
  bericht: string;
  bron?: "formulier" | "handmatig" | "mail";
  ontvangenOp?: Date;
}, handle?: Handle): Promise<string> {
  const h = handle ?? (await appDb());
  const [rij] = await h
    .insert(contactberichten)
    .values({ ...bericht, email: bericht.email.trim().toLowerCase() })
    .returning({ id: contactberichten.id });
  return rij.id;
}

export async function contactberichtenLijst(status: ContactStatus) {
  const db = await appDb();
  return db
    .select({
      id: contactberichten.id,
      naam: contactberichten.naam,
      onderwerp: contactberichten.onderwerp,
      bericht: contactberichten.bericht,
      status: contactberichten.status,
      gelezenOp: contactberichten.gelezenOp,
      ontvangenOp: contactberichten.ontvangenOp,
      laatsteReactieOp: contactberichten.laatsteReactieOp,
      /** Wat de klant het laatst schreef, voor de regel in de lijst. */
      // Tabelnamen voluit: in een query op één tabel laat drizzle ze weg,
      // en dan wijst "id" in de subquery naar de verkeerde tabel.
      laatsteReactie: sql<string | null>`(
        select ca.tekst from contactantwoorden ca
        where ca.bericht_id = contactberichten.id and ca.richting = 'in'
        order by ca.verstuurd_op desc limit 1
      )`,
    })
    .from(contactberichten)
    .where(eq(contactberichten.status, status))
    // Een gesprek waar de klant net op reageerde hoort bovenaan, ook al
    // begon het weken geleden.
    .orderBy(
      desc(sql`coalesce(${contactberichten.laatsteReactieOp}, ${contactberichten.ontvangenOp})`),
    )
    .limit(200);
}

export async function contactAantallen(): Promise<Record<ContactStatus, number> & { ongelezen: number }> {
  const db = await appDb();
  const rijen = await db
    .select({ status: contactberichten.status, n: count() })
    .from(contactberichten)
    .groupBy(contactberichten.status);
  const [{ n: ongelezen }] = await db
    .select({ n: count() })
    .from(contactberichten)
    .where(and(eq(contactberichten.status, "nieuw"), isNull(contactberichten.gelezenOp)));
  const per = Object.fromEntries(rijen.map((r) => [r.status, r.n]));
  return {
    nieuw: per.nieuw ?? 0,
    beantwoord: per.beantwoord ?? 0,
    gearchiveerd: per.gearchiveerd ?? 0,
    ongelezen,
  };
}

/** Openstaande berichten: voor de menuteller en "Te doen". */
export async function openContactberichten(): Promise<number> {
  const db = await appDb();
  const [{ n }] = await db
    .select({ n: count() })
    .from(contactberichten)
    .where(eq(contactberichten.status, "nieuw"));
  return n;
}

export async function contactberichtMetAntwoorden(id: string, handle?: Handle) {
  const h = handle ?? (await appDb());
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [bericht] = await h
    .select()
    .from(contactberichten)
    .where(eq(contactberichten.id, id))
    .limit(1);
  if (!bericht) return null;
  const antwoorden = await h
    .select()
    .from(contactantwoorden)
    .where(eq(contactantwoorden.berichtId, id))
    .orderBy(asc(contactantwoorden.verstuurdOp));
  return { bericht, antwoorden };
}

export async function markeerGelezen(id: string): Promise<void> {
  const db = await appDb();
  await db
    .update(contactberichten)
    .set({ gelezenOp: new Date() })
    .where(and(eq(contactberichten.id, id), isNull(contactberichten.gelezenOp)));
}

export async function zetContactStatus(id: string, status: ContactStatus): Promise<void> {
  const db = await appDb();
  await db.update(contactberichten).set({ status }).where(eq(contactberichten.id, id));
}

export async function legAntwoordVast(antwoord: {
  berichtId: string;
  onderwerp: string;
  tekst: string;
  verstuurdDoor: string;
  bijlagen?: { naam: string; grootte: number }[];
}, handle?: Handle): Promise<void> {
  const h = handle ?? (await appDb());
  await h
    .insert(contactantwoorden)
    .values({ ...antwoord, bijlagen: antwoord.bijlagen ?? [], richting: "uit" });
  await h
    .update(contactberichten)
    .set({ status: "beantwoord", gelezenOp: new Date() })
    .where(eq(contactberichten.id, antwoord.berichtId));
}

/**
 * Een reactie van de klant aan het gesprek hangen. Het gesprek gaat terug
 * naar "open" en ongelezen, zodat het in de lijst opvalt.
 *
 * `externId` is het kenmerk van de mail bij de mailprovider: komt dezelfde
 * mail nog eens binnen, dan gebeurt er niets en is de uitkomst false.
 */
export async function legKlantreactieVast(reactie: {
  berichtId: string;
  onderwerp: string;
  tekst: string;
  van: string;
  ontvangenOp?: Date;
  externId?: string | null;
}, handle?: Handle): Promise<boolean> {
  const h = handle ?? (await appDb());
  const ontvangenOp = reactie.ontvangenOp ?? new Date();
  const toegevoegd = await h
    .insert(contactantwoorden)
    .values({
      berichtId: reactie.berichtId,
      onderwerp: reactie.onderwerp,
      tekst: reactie.tekst,
      verstuurdDoor: reactie.van.trim().toLowerCase(),
      verstuurdOp: ontvangenOp,
      richting: "in",
      externId: reactie.externId ?? null,
    })
    .onConflictDoNothing({ target: contactantwoorden.externId })
    .returning({ id: contactantwoorden.id });
  if (toegevoegd.length === 0) return false;

  await h
    .update(contactberichten)
    .set({
      status: "nieuw",
      gelezenOp: null,
      // Een achteraf geplakte, oudere reactie zet de klok niet terug.
      laatsteReactieOp: sql`greatest(${contactberichten.laatsteReactieOp}, ${ontvangenOp.toISOString()}::timestamptz)`,
    })
    .where(eq(contactberichten.id, reactie.berichtId));
  return true;
}

/**
 * Het gesprek waar een inkomende mail van dit adres bij hoort: het meest
 * recente gesprek met deze afzender. Gearchiveerde gesprekken tellen mee;
 * reageert de klant daarop, dan gaat het gewoon weer open.
 */
export async function gesprekVanAfzender(email: string, handle?: Handle): Promise<string | null> {
  const h = handle ?? (await appDb());
  const adres = email.trim().toLowerCase();
  const [rij] = await h
    .select({ id: contactberichten.id })
    .from(contactberichten)
    .where(eq(contactberichten.email, adres))
    .orderBy(
      desc(sql`coalesce(${contactberichten.laatsteReactieOp}, ${contactberichten.ontvangenOp})`),
    )
    .limit(1);
  return rij?.id ?? null;
}

/**
 * Of dit adres ooit bij ons besteld heeft (als gast of met account). Mail
 * van onbekenden wordt niet automatisch een bericht in het beheer: dat zou
 * het postvak van info@ met reclame en spam in het dashboard kopiëren.
 */
export async function isBekendeKlant(email: string, handle?: Handle): Promise<boolean> {
  const h = handle ?? (await appDb());
  const adres = email.trim().toLowerCase();
  const [rij] = await h
    .select({ id: orders.id })
    .from(orders)
    .leftJoin(users, eq(users.id, orders.userId))
    .where(
      or(
        eq(sql`lower(${orders.gastEmail})`, adres),
        eq(sql`lower(${users.email})`, adres),
      ),
    )
    .limit(1);
  return Boolean(rij);
}

/**
 * Of dit bericht er al staat: zelfde afzender, zelfde ontvangstmoment. Een
 * webhook die na een time-out opnieuw aflevert, maakt zo geen dubbel.
 */
export async function berichtBestaatAl(email: string, ontvangenOp: Date, handle?: Handle): Promise<boolean> {
  const h = handle ?? (await appDb());
  const [rij] = await h
    .select({ id: contactberichten.id })
    .from(contactberichten)
    .where(
      and(
        eq(contactberichten.email, email.trim().toLowerCase()),
        eq(contactberichten.ontvangenOp, ontvangenOp),
      ),
    )
    .limit(1);
  return Boolean(rij);
}
