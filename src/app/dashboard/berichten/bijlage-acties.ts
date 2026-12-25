"use server";

import { vereisDashboard } from "@/lib/sessie";
import { BIJLAGE_STUK_BYTES, BIJLAGEN_MAX_BYTES } from "@/lib/bijlagen";
import { slaStukOp, startUpload } from "@/db/bijlage-uploads";

/**
 * Bijlagen in stukken uploaden voor een antwoord in Berichten. Elk stuk is
 * een eigen verzoek onder de 4,5 MB die Vercel aanneemt. Versturen gebeurt
 * daarna in `beantwoord`, met alleen de upload-id's.
 */

export type UploadUitkomst = { ok: true; id: string } | { ok: false; melding: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function startBijlage(naam: unknown, grootte: unknown): Promise<UploadUitkomst> {
  const actor = await vereisDashboard();
  if (typeof naam !== "string" || typeof grootte !== "number") return { ok: false, melding: "Ongeldige bijlage." };
  if (!/\.(pdf|jpe?g|png)$/i.test(naam)) return { ok: false, melding: `"${naam.slice(0, 60)}" is geen PDF, JPG of PNG.` };
  if (grootte > BIJLAGEN_MAX_BYTES) return { ok: false, melding: `"${naam.slice(0, 60)}" is te groot.` };
  return startUpload({ gebruikerId: actor.id, naam, grootte });
}

export async function stuurBijlageStuk(formData: FormData): Promise<{ ok: true } | { ok: false; melding: string }> {
  const actor = await vereisDashboard();
  const id = String(formData.get("id") ?? "");
  const volgnummer = Number(formData.get("volgnummer"));
  const stuk = formData.get("stuk");
  if (!UUID.test(id) || !(stuk instanceof Blob) || stuk.size > BIJLAGE_STUK_BYTES) {
    return { ok: false, melding: "Ongeldig stuk van een bijlage." };
  }
  const uitkomst = await slaStukOp({
    uploadId: id,
    gebruikerId: actor.id,
    volgnummer,
    inhoud: new Uint8Array(await stuk.arrayBuffer()),
  });
  switch (uitkomst) {
    case "ok":
      return { ok: true };
    case "geen-document":
      return { ok: false, melding: "Dit bestand is geen echte PDF, JPG of PNG." };
    case "onbekend":
      return { ok: false, melding: "Upload verlopen. Kies de bijlage opnieuw." };
    default:
      return { ok: false, melding: "Upload mislukt. Probeer het opnieuw." };
  }
}
