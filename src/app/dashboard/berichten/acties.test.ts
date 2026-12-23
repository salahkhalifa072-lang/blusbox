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
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/sessie", () => ({ vereisDashboard: h.vereisDashboard }));
vi.mock("@/lib/mail", () => ({ stuurContactantwoord: h.stuurContactantwoord }));
vi.mock("@/db/contact", () => ({
  contactberichtMetAntwoorden: h.contactberichtMetAntwoorden,
  legAntwoordVast: h.legAntwoordVast,
  legKlantreactieVast: vi.fn(),
  slaContactberichtOp: vi.fn(),
  zetContactStatus: vi.fn(),
}));

const { beantwoord } = await import("./acties");

const ID = "92cb3099-c82c-4adc-b590-4a20240205e9";
const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);

function formulier(bijlagen: File[] = []) {
  const f = new FormData();
  f.set("id", ID);
  f.set("onderwerp", "Re: Testrapport");
  f.set("tekst", "Hierbij het testrapport.");
  for (const b of bijlagen) f.append("bijlagen", b);
  return f;
}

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
});

describe("beantwoord met bijlagen", () => {
  it("stuurt de bijlage mee en bewaart alleen naam en grootte", async () => {
    const uit = await beantwoord({ fase: "leeg" }, formulier([new File([PDF], "Testrapport.pdf")]));
    expect(uit).toEqual({ fase: "klaar", melding: expect.stringContaining("met 1 bijlage") });

    const mail = h.stuurContactantwoord.mock.calls[0][0];
    expect(mail.naar).toBe("klant@example.nl");
    expect(mail.bijlagen).toEqual([{ filename: "Testrapport.pdf", content: Buffer.from(PDF).toString("base64") }]);

    const vast = h.legAntwoordVast.mock.calls[0][0];
    expect(vast.bijlagen).toEqual([{ naam: "Testrapport.pdf", grootte: PDF.length }]);
    expect(JSON.stringify(vast)).not.toContain(Buffer.from(PDF).toString("base64"));
  });

  it("zonder bijlagen werkt alles als vroeger", async () => {
    const uit = await beantwoord({ fase: "leeg" }, formulier());
    expect(uit.fase).toBe("klaar");
    expect(h.stuurContactantwoord.mock.calls[0][0].bijlagen).toEqual([]);
  });

  it("verstuurt niets als een bijlage niet deugt, en houdt de tekst vast", async () => {
    const exe = new File([new Uint8Array([0x4d, 0x5a, 0x90, 0x00])], "rapport.pdf");
    const uit = await beantwoord({ fase: "leeg" }, formulier([new File([PDF], "goed.pdf"), exe]));
    expect(uit).toEqual({
      fase: "fout",
      melding: expect.stringContaining("geen PDF, JPG of PNG"),
      waarden: { onderwerp: "Re: Testrapport", tekst: "Hierbij het testrapport." },
    });
    expect(h.stuurContactantwoord).not.toHaveBeenCalled();
    expect(h.legAntwoordVast).not.toHaveBeenCalled();
  });

  it("legt niets vast als de mail niet weg kon", async () => {
    h.stuurContactantwoord.mockResolvedValue({ verstuurd: false, reden: "MailerSend gaf 422" });
    const uit = await beantwoord({ fase: "leeg" }, formulier([new File([PDF], "a.pdf")]));
    expect(uit.fase).toBe("fout");
    expect(h.legAntwoordVast).not.toHaveBeenCalled();
  });

  it("zonder beheerrechten wordt er niets gelezen of verstuurd", async () => {
    h.vereisDashboard.mockRejectedValue(new Error("Geen toegang"));
    let gelezen = false;
    const f = formulier();
    const lokaas = new File([PDF], "a.pdf");
    lokaas.arrayBuffer = async () => {
      gelezen = true;
      return PDF.buffer;
    };
    f.append("bijlagen", lokaas);
    await expect(beantwoord({ fase: "leeg" }, f)).rejects.toThrow("Geen toegang");
    expect(gelezen).toBe(false);
    expect(h.contactberichtMetAntwoorden).not.toHaveBeenCalled();
    expect(h.stuurContactantwoord).not.toHaveBeenCalled();
  });
});
