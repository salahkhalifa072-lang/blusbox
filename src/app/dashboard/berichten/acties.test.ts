import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * De antwoordactie met bijlagen, los van database en MailerSend: wat gaat
 * er mee de mail in, wat wordt er bewaard, en komt iemand zonder
 * beheerrechten ergens?
 */

const h = vi.hoisted(() => ({
  vereisDashboard: vi.fn(),
  stuurContactantwoord: vi.fn(),
  legAntwoordVast: vi.fn(),
  contactberichtMetAntwoorden: vi.fn(),
  zetUploadsInElkaar: vi.fn(),
  wisUploads: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/sessie", () => ({ vereisDashboard: h.vereisDashboard }));
vi.mock("@/lib/mail", () => ({ stuurContactantwoord: h.stuurContactantwoord }));
vi.mock("@/db/bijlage-uploads", () => ({
  zetUploadsInElkaar: h.zetUploadsInElkaar,
  wisUploads: h.wisUploads,
}));
vi.mock("@/db/contact", () => ({
  contactberichtMetAntwoorden: h.contactberichtMetAntwoorden,
  legAntwoordVast: h.legAntwoordVast,
  legKlantreactieVast: vi.fn(),
  slaContactberichtOp: vi.fn(),
  zetContactStatus: vi.fn(),
}));

const { beantwoord } = await import("./acties");

const ID = "92cb3099-c82c-4adc-b590-4a20240205e9";
const U1 = "11111111-1111-4111-8111-111111111111";
const U2 = "22222222-2222-4222-8222-222222222222";
const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);

function formulier(bijlageIds: string[] = []) {
  const f = new FormData();
  f.set("id", ID);
  f.set("onderwerp", "Re: Testrapport");
  f.set("tekst", "Hierbij het testrapport.");
  for (const b of bijlageIds) f.append("bijlageIds", b);
  return f;
}

const opgehaald = (...b: { id: string; naam: string; bytes: Uint8Array }[]) => ({ ok: true, bestanden: b });

beforeEach(() => {
  vi.clearAllMocks();
  h.vereisDashboard.mockResolvedValue({ id: "a", rol: "admin", email: "admin@blusbox.nl" });
  h.stuurContactantwoord.mockResolvedValue({ verstuurd: true, id: "m1" });
  h.contactberichtMetAntwoorden.mockResolvedValue({
    bericht: {
      id: ID,
      naam: "René",
      email: "klant@example.nl",
      onderwerp: "Testrapport",
      bericht: "Graag het rapport",
      ontvangenOp: new Date("2026-12-22T08:00:00Z"),
    },
    antwoorden: [],
  });
  h.zetUploadsInElkaar.mockResolvedValue(opgehaald());
});

describe("beantwoord met bijlagen", () => {
  it("stuurt de bijlage mee, bewaart alleen naam en grootte en wist de upload", async () => {
    h.zetUploadsInElkaar.mockResolvedValue(opgehaald({ id: U1, naam: "Testrapport.pdf", bytes: PDF }));
    const uit = await beantwoord({ fase: "leeg" }, formulier([U1]));
    expect(uit).toEqual({ fase: "klaar", melding: expect.stringContaining("met 1 bijlage") });

    expect(h.zetUploadsInElkaar).toHaveBeenCalledWith([U1], "a");
    const mail = h.stuurContactantwoord.mock.calls[0][0];
    expect(mail.naar).toBe("klant@example.nl");
    expect(mail.bijlagen).toEqual([{ filename: "Testrapport.pdf", content: Buffer.from(PDF).toString("base64") }]);

    const vast = h.legAntwoordVast.mock.calls[0][0];
    expect(vast.bijlagen).toEqual([{ naam: "Testrapport.pdf", grootte: PDF.length }]);
    expect(JSON.stringify(vast)).not.toContain(Buffer.from(PDF).toString("base64"));
    expect(h.wisUploads).toHaveBeenCalledWith([U1], "a");
  });

  it("zonder bijlagen werkt alles als vroeger", async () => {
    const uit = await beantwoord({ fase: "leeg" }, formulier());
    expect(uit.fase).toBe("klaar");
    expect(h.stuurContactantwoord.mock.calls[0][0].bijlagen).toEqual([]);
  });

  it("controleert het hele bestand nog eens: geen document, dan niets verstuurd en upload weg", async () => {
    const exe = new Uint8Array([0x4d, 0x5a, 0x90, 0x00]);
    h.zetUploadsInElkaar.mockResolvedValue(
      opgehaald({ id: U1, naam: "goed.pdf", bytes: PDF }, { id: U2, naam: "rapport.pdf", bytes: exe }),
    );
    const uit = await beantwoord({ fase: "leeg" }, formulier([U1, U2]));
    expect(uit).toEqual({
      fase: "fout",
      melding: expect.stringContaining("geen PDF, JPG of PNG"),
      waarden: { onderwerp: "Re: Testrapport", tekst: "Hierbij het testrapport." },
      opnieuwUploaden: true,
    });
    expect(h.stuurContactantwoord).not.toHaveBeenCalled();
    expect(h.legAntwoordVast).not.toHaveBeenCalled();
    expect(h.wisUploads).toHaveBeenCalledWith([U1, U2], "a");
  });

  it("weigert rommel als id zonder iets op te halen", async () => {
    const uit = await beantwoord({ fase: "leeg" }, formulier(["../../etc", U1]));
    expect(uit).toMatchObject({ fase: "fout", opnieuwUploaden: true });
    expect(h.zetUploadsInElkaar).not.toHaveBeenCalled();
    expect(h.stuurContactantwoord).not.toHaveBeenCalled();
  });

  it("verlopen of andermans upload: niet versturen, opnieuw laten uploaden", async () => {
    h.zetUploadsInElkaar.mockResolvedValue({ ok: false, melding: "Een bijlage is verlopen of niet gevonden." });
    const uit = await beantwoord({ fase: "leeg" }, formulier([U1]));
    expect(uit).toMatchObject({ fase: "fout", opnieuwUploaden: true });
    expect(h.stuurContactantwoord).not.toHaveBeenCalled();
  });

  it("mail mislukt: niets vastgelegd en de upload blijft staan voor een nieuwe poging", async () => {
    h.zetUploadsInElkaar.mockResolvedValue(opgehaald({ id: U1, naam: "a.pdf", bytes: PDF }));
    h.stuurContactantwoord.mockResolvedValue({ verstuurd: false, reden: "MailerSend gaf 422" });
    const uit = await beantwoord({ fase: "leeg" }, formulier([U1]));
    expect(uit.fase).toBe("fout");
    expect(h.legAntwoordVast).not.toHaveBeenCalled();
    expect(h.wisUploads).not.toHaveBeenCalled();
  });

  it("zonder beheerrechten wordt er niets opgehaald of verstuurd", async () => {
    h.vereisDashboard.mockRejectedValue(new Error("Geen toegang"));
    await expect(beantwoord({ fase: "leeg" }, formulier([U1]))).rejects.toThrow("Geen toegang");
    expect(h.zetUploadsInElkaar).not.toHaveBeenCalled();
    expect(h.contactberichtMetAntwoorden).not.toHaveBeenCalled();
    expect(h.stuurContactantwoord).not.toHaveBeenCalled();
  });
});
