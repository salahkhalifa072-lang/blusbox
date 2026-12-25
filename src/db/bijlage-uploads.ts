import { and, asc, count, eq, inArray, lt } from "drizzle-orm";
import type { PgDatabase } from "drizzle-orm/pg-core";
import { bijlageStukken, bijlageUploads } from "@/db/schema";
import {
  BIJLAGE_STUK_BYTES,
  BIJLAGEN_MAX_AANTAL,
  BIJLAGEN_MAX_BYTES,
  aantalStukken,
  soortVan,
} from "@/lib/bijlagen";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Handle = PgDatabase<any, any, any>;

async function appDb(): Promise<Handle> {
  const { db } = await import("./index");
  return db as unknown as Handle;
}

/**
 * Tijdelijke opslag van bijlagen die in stukken binnenkomen (zie het
 * commentaar bij bijlageUploads in schema.ts). De rolcontrole zit in de
 * acties; hier wordt wel elke keer gecontroleerd dat een upload van
 * dezelfde gebruiker is.
 */

/** Na een dag is een upload die niet verstuurd is, vergeten. */
export const UPLOAD_HOUDBAAR_MS = 24 * 60 * 60 * 1000;

/** Meer openstaande uploads per beheerder dan dit is geen gewoon gebruik. */
const MAX_OPENSTAAND = BIJLAGEN_MAX_AANTAL * 3;

export async function ruimOudeUploadsOp(handle?: Handle, nu = new Date()): Promise<void> {
  const h = handle ?? (await appDb());
  await h
    .delete(bijlageUploads)
    .where(lt(bijlageUploads.aangemaaktOp, new Date(nu.getTime() - UPLOAD_HOUDBAAR_MS)));
}

export async function startUpload(
  upload: { gebruikerId: string; naam: string; grootte: number },
  handle?: Handle,
): Promise<{ ok: true; id: string } | { ok: false; melding: string }> {
  const h = handle ?? (await appDb());
  if (!Number.isInteger(upload.grootte) || upload.grootte < 1 || upload.grootte > BIJLAGEN_MAX_BYTES) {
    return { ok: false, melding: "Dit bestand is te groot of leeg." };
  }
  await ruimOudeUploadsOp(h);
  const [{ n }] = await h
    .select({ n: count() })
    .from(bijlageUploads)
    .where(eq(bijlageUploads.gebruikerId, upload.gebruikerId));
  if (n >= MAX_OPENSTAAND) {
    return { ok: false, melding: "Te veel openstaande uploads. Probeer het over een dag opnieuw." };
  }
  const [rij] = await h
    .insert(bijlageUploads)
    .values({ gebruikerId: upload.gebruikerId, naam: upload.naam.slice(0, 200), grootte: upload.grootte })
    .returning({ id: bijlageUploads.id });
  return { ok: true, id: rij.id };
}

export type StukUitkomst = "ok" | "onbekend" | "ongeldig" | "geen-document";

/**
 * Eén stuk opslaan. Elk stuk heeft een vaste grootte (het laatste de rest),
 * zodat er nooit meer binnenkomt dan bij de start is opgegeven. Het eerste
 * stuk wordt meteen op soort gecontroleerd: een programma met een
 * pdf-naam wordt dan al bij de upload geweigerd, niet pas bij versturen.
 * Nog eens hetzelfde stuk sturen (opnieuw proberen) doet niets.
 */
export async function slaStukOp(
  stuk: { uploadId: string; gebruikerId: string; volgnummer: number; inhoud: Uint8Array },
  handle?: Handle,
): Promise<StukUitkomst> {
  const h = handle ?? (await appDb());
  const [upload] = await h
    .select()
    .from(bijlageUploads)
    .where(and(eq(bijlageUploads.id, stuk.uploadId), eq(bijlageUploads.gebruikerId, stuk.gebruikerId)))
    .limit(1);
  if (!upload) return "onbekend";

  const n = aantalStukken(upload.grootte);
  if (!Number.isInteger(stuk.volgnummer) || stuk.volgnummer < 0 || stuk.volgnummer >= n) return "ongeldig";
  const verwacht = stuk.volgnummer < n - 1 ? BIJLAGE_STUK_BYTES : upload.grootte - BIJLAGE_STUK_BYTES * (n - 1);
  if (stuk.inhoud.byteLength !== verwacht) return "ongeldig";
  if (stuk.volgnummer === 0 && !soortVan(stuk.inhoud)) return "geen-document";

  await h
    .insert(bijlageStukken)
    .values({ uploadId: stuk.uploadId, volgnummer: stuk.volgnummer, inhoud: stuk.inhoud })
    .onConflictDoNothing();
  return "ok";
}

/**
 * De uploads weer in elkaar zetten, in de volgorde van `ids`. Alleen als
 * ze allemaal van deze gebruiker zijn en compleet binnen zijn.
 */
export async function zetUploadsInElkaar(
  ids: string[],
  gebruikerId: string,
  handle?: Handle,
): Promise<{ ok: true; bestanden: { id: string; naam: string; bytes: Uint8Array }[] } | { ok: false; melding: string }> {
  if (ids.length === 0) return { ok: true, bestanden: [] };
  const h = handle ?? (await appDb());
  const uploads = await h
    .select()
    .from(bijlageUploads)
    .where(and(inArray(bijlageUploads.id, ids), eq(bijlageUploads.gebruikerId, gebruikerId)));
  if (uploads.length !== ids.length) {
    return { ok: false, melding: "Een bijlage is verlopen of niet gevonden. Kies de bijlagen opnieuw." };
  }

  const bestanden: { id: string; naam: string; bytes: Uint8Array }[] = [];
  for (const id of ids) {
    const upload = uploads.find((u) => u.id === id)!;
    const stukken = await h
      .select({ volgnummer: bijlageStukken.volgnummer, inhoud: bijlageStukken.inhoud })
      .from(bijlageStukken)
      .where(eq(bijlageStukken.uploadId, id))
      .orderBy(asc(bijlageStukken.volgnummer));
    const n = aantalStukken(upload.grootte);
    const compleet = stukken.length === n && stukken.every((s, i) => s.volgnummer === i);
    const bytes = compleet ? Buffer.concat(stukken.map((s) => Buffer.from(s.inhoud))) : null;
    if (!bytes || bytes.byteLength !== upload.grootte) {
      return { ok: false, melding: `"${upload.naam.slice(0, 60)}" is niet helemaal geüpload. Kies de bijlagen opnieuw.` };
    }
    bestanden.push({ id, naam: upload.naam, bytes: new Uint8Array(bytes) });
  }
  return { ok: true, bestanden };
}

export async function wisUploads(ids: string[], gebruikerId: string, handle?: Handle): Promise<void> {
  if (ids.length === 0) return;
  const h = handle ?? (await appDb());
  await h
    .delete(bijlageUploads)
    .where(and(inArray(bijlageUploads.id, ids), eq(bijlageUploads.gebruikerId, gebruikerId)));
}
