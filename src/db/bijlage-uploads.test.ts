import { beforeAll, describe, expect, it } from "vitest";
import { maakTestDb } from "./testdb";
import {
  ruimOudeUploadsOp,
  slaStukOp,
  startUpload,
  wisUploads,
  zetUploadsInElkaar,
} from "./bijlage-uploads";
import { bijlageStukken, bijlageUploads } from "./schema";
import { BIJLAGE_STUK_BYTES, BIJLAGEN_MAX_BYTES } from "@/lib/bijlagen";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let db: any;
beforeAll(async () => {
  ({ db } = await maakTestDb());
});

const ADMIN = "admin-1";
const ANDER = "admin-2";

/** Een "PDF" van precies `grootte` bytes, met een herkenbaar patroon. */
function pdf(grootte: number): Uint8Array {
  const b = new Uint8Array(grootte);
  for (let i = 0; i < grootte; i++) b[i] = i % 251;
  b.set([0x25, 0x50, 0x44, 0x46, 0x2d]);
  return b;
}

async function uploadHeel(bytes: Uint8Array, naam = "rapport.pdf", wie = ADMIN) {
  const start = await startUpload({ gebruikerId: wie, naam, grootte: bytes.byteLength }, db);
  if (!start.ok) throw new Error(start.melding);
  for (let i = 0; i * BIJLAGE_STUK_BYTES < bytes.byteLength; i++) {
    const uit = await slaStukOp(
      { uploadId: start.id, gebruikerId: wie, volgnummer: i, inhoud: bytes.slice(i * BIJLAGE_STUK_BYTES, (i + 1) * BIJLAGE_STUK_BYTES) },
      db,
    );
    expect(uit).toBe("ok");
  }
  return start.id;
}

describe("bijlagen in stukken", () => {
  it("zet een groot bestand van meerdere stukken byte voor byte terug in elkaar", async () => {
    const origineel = pdf(BIJLAGE_STUK_BYTES * 2 + 12345); // 3 stukken
    const id = await uploadHeel(origineel);
    const r = await zetUploadsInElkaar([id], ADMIN, db);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.bestanden[0].naam).toBe("rapport.pdf");
    expect(Buffer.from(r.bestanden[0].bytes).equals(Buffer.from(origineel))).toBe(true);
  });

  it("houdt de volgorde van de id's aan", async () => {
    const a = await uploadHeel(pdf(100), "a.pdf");
    const b = await uploadHeel(pdf(200), "b.pdf");
    const r = await zetUploadsInElkaar([b, a], ADMIN, db);
    expect(r.ok && r.bestanden.map((x) => x.naam)).toEqual(["b.pdf", "a.pdf"]);
  });

  it("een andere beheerder kan andermans upload niet aanvullen of versturen", async () => {
    const id = await uploadHeel(pdf(100));
    expect(await slaStukOp({ uploadId: id, gebruikerId: ANDER, volgnummer: 0, inhoud: pdf(100) }, db)).toBe("onbekend");
    const r = await zetUploadsInElkaar([id], ANDER, db);
    expect(r.ok).toBe(false);
  });

  it("weigert een stuk met de verkeerde grootte of een volgnummer buiten bereik", async () => {
    const start = await startUpload({ gebruikerId: ADMIN, naam: "x.pdf", grootte: BIJLAGE_STUK_BYTES + 10 }, db);
    if (!start.ok) throw new Error();
    const s = (volgnummer: number, inhoud: Uint8Array) =>
      slaStukOp({ uploadId: start.id, gebruikerId: ADMIN, volgnummer, inhoud }, db);
    expect(await s(0, pdf(10))).toBe("ongeldig"); // eerste stuk moet vol zijn
    expect(await s(1, pdf(11))).toBe("ongeldig"); // laatste stuk precies de rest
    expect(await s(2, pdf(10))).toBe("ongeldig"); // bestaat niet
    expect(await s(-1, pdf(10))).toBe("ongeldig");
    expect(await s(1.5, pdf(10))).toBe("ongeldig");
  });

  it("weigert meteen bij het eerste stuk als het geen document is", async () => {
    const start = await startUpload({ gebruikerId: ADMIN, naam: "rapport.pdf", grootte: 4 }, db);
    if (!start.ok) throw new Error();
    const exe = new Uint8Array([0x4d, 0x5a, 0x90, 0x00]);
    expect(await slaStukOp({ uploadId: start.id, gebruikerId: ADMIN, volgnummer: 0, inhoud: exe }, db)).toBe("geen-document");
  });

  it("een half geüpload bestand gaat niet de deur uit", async () => {
    const origineel = pdf(BIJLAGE_STUK_BYTES + 10);
    const start = await startUpload({ gebruikerId: ADMIN, naam: "half.pdf", grootte: origineel.byteLength }, db);
    if (!start.ok) throw new Error();
    await slaStukOp({ uploadId: start.id, gebruikerId: ADMIN, volgnummer: 0, inhoud: origineel.slice(0, BIJLAGE_STUK_BYTES) }, db);
    const r = await zetUploadsInElkaar([start.id], ADMIN, db);
    expect(r).toEqual({ ok: false, melding: expect.stringContaining("niet helemaal") });
  });

  it("hetzelfde stuk nog eens sturen doet niets", async () => {
    const bytes = pdf(50);
    const id = await uploadHeel(bytes);
    expect(await slaStukOp({ uploadId: id, gebruikerId: ADMIN, volgnummer: 0, inhoud: bytes }, db)).toBe("ok");
    const r = await zetUploadsInElkaar([id], ADMIN, db);
    expect(r.ok && r.bestanden[0].bytes.byteLength).toBe(50);
  });

  it("weigert een opgegeven grootte boven het maximum of nul", async () => {
    expect((await startUpload({ gebruikerId: ADMIN, naam: "x.pdf", grootte: BIJLAGEN_MAX_BYTES + 1 }, db)).ok).toBe(false);
    expect((await startUpload({ gebruikerId: ADMIN, naam: "x.pdf", grootte: 0 }, db)).ok).toBe(false);
    expect((await startUpload({ gebruikerId: ADMIN, naam: "x.pdf", grootte: 1.5 }, db)).ok).toBe(false);
  });

  it("wissen haalt upload én stukken weg, maar alleen die van jezelf", async () => {
    const mijn = await uploadHeel(pdf(100));
    const zijn = await uploadHeel(pdf(100), "z.pdf", ANDER);
    await wisUploads([mijn, zijn], ADMIN, db);
    const over = await db.select().from(bijlageUploads);
    expect(over.some((u: { id: string }) => u.id === mijn)).toBe(false);
    expect(over.some((u: { id: string }) => u.id === zijn)).toBe(true);
    const stukken = await db.select().from(bijlageStukken);
    expect(stukken.some((s: { uploadId: string }) => s.uploadId === mijn)).toBe(false);
  });

  it("ruimt uploads ouder dan een dag op", async () => {
    const id = await uploadHeel(pdf(100));
    await ruimOudeUploadsOp(db, new Date(Date.now() + 25 * 60 * 60 * 1000));
    const r = await zetUploadsInElkaar([id], ADMIN, db);
    expect(r.ok).toBe(false);
  });
});
