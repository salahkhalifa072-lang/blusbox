import { describe, expect, it } from "vitest";
import {
  BIJLAGEN_MAX_AANTAL,
  BIJLAGEN_MAX_BYTES,
  controleerBijlagen,
  leesbareGrootte,
  soortVan,
  veiligeBestandsnaam,
} from "./bijlagen";

const PDF = [0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0x0a];
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00];
const JPG = [0xff, 0xd8, 0xff, 0xe0, 0x00];
const EXE = [0x4d, 0x5a, 0x90, 0x00];

const bestand = (naam: string, bytes: number[], extra = 0) =>
  new File([new Uint8Array([...bytes, ...new Array(extra).fill(0x20)])], naam);

describe("soortVan", () => {
  it("herkent PDF, PNG en JPG aan de inhoud", () => {
    expect(soortVan(new Uint8Array(PDF))).toBe("pdf");
    expect(soortVan(new Uint8Array(PNG))).toBe("png");
    expect(soortVan(new Uint8Array(JPG))).toBe("jpg");
  });
  it("weigert al het andere", () => {
    expect(soortVan(new Uint8Array(EXE))).toBeNull();
    expect(soortVan(new Uint8Array([]))).toBeNull();
    expect(soortVan(new TextEncoder().encode("<html><script>"))).toBeNull();
    // zip (docx, xlsx) kan van alles bevatten
    expect(soortVan(new Uint8Array([0x50, 0x4b, 0x03, 0x04]))).toBeNull();
  });
});

describe("veiligeBestandsnaam", () => {
  it("houdt een gewone naam heel", () => {
    expect(veiligeBestandsnaam("Testrapport Blusbox 2026.pdf", "pdf")).toBe("Testrapport Blusbox 2026.pdf");
  });
  it("haalt mappen en padtrucs weg", () => {
    expect(veiligeBestandsnaam("../../etc/passwd.pdf", "pdf")).toBe("passwd.pdf");
    expect(veiligeBestandsnaam("C:\\Users\\x\\rapport.pdf", "pdf")).toBe("rapport.pdf");
  });
  it("zet de extensie die bij de inhoud hoort", () => {
    expect(veiligeBestandsnaam("factuur.exe", "pdf")).toBe("factuur.pdf");
    expect(veiligeBestandsnaam("foto.JPEG", "jpg")).toBe("foto.jpg");
  });
  it("haalt stuurtekens, omgekeerde-leesrichtingtekens en lastige tekens weg", () => {
    expect(veiligeBestandsnaam("rap\r\nport\u202Efdp.exe", "pdf")).toBe("rapportfdp.pdf");
    expect(veiligeBestandsnaam('a<b>"c|d?.pdf', "pdf")).toBe("abcd.pdf");
  });
  it("valt terug op 'document' en kort lange namen in", () => {
    expect(veiligeBestandsnaam("....pdf", "pdf")).toBe("document.pdf");
    expect(veiligeBestandsnaam("", "png")).toBe("document.png");
    expect(veiligeBestandsnaam(`${"x".repeat(300)}.pdf`, "pdf")).toHaveLength(84);
  });
});

describe("leesbareGrootte", () => {
  it("schrijft groottes in het Nederlands", () => {
    expect(leesbareGrootte(500)).toBe("500 B");
    expect(leesbareGrootte(2048)).toBe("2 kB");
    expect(leesbareGrootte(4 * 1024 * 1024)).toBe("4,0 MB");
  });
});

describe("controleerBijlagen", () => {
  it("niets gekozen is goed: geen bijlagen", async () => {
    // zo stuurt de browser een leeg bestandsveld mee
    const r = await controleerBijlagen([new File([], ""), "tekst", null]);
    expect(r).toEqual({ ok: true, bijlagen: [] });
  });

  it("maakt geldige bestanden klaar voor de mail", async () => {
    const r = await controleerBijlagen([bestand("rapport.pdf", PDF), bestand("foto.png", PNG)]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.bijlagen.map((b) => [b.filename, b.soort, b.grootte])).toEqual([
      ["rapport.pdf", "pdf", PDF.length],
      ["foto.png", "png", PNG.length],
    ]);
    expect(Buffer.from(r.bijlagen[0].content, "base64")).toEqual(Buffer.from(PDF));
  });

  it("weigert een programma met een pdf-naam", async () => {
    const r = await controleerBijlagen([bestand("testrapport.pdf", EXE)]);
    expect(r).toEqual({ ok: false, melding: expect.stringContaining("geen PDF, JPG of PNG") });
  });

  it("weigert een leeg bestand met een naam", async () => {
    const r = await controleerBijlagen([new File([], "leeg.pdf")]);
    expect(r).toEqual({ ok: false, melding: expect.stringContaining("leeg") });
  });

  it("weigert te veel bestanden", async () => {
    const veel = Array.from({ length: BIJLAGEN_MAX_AANTAL + 1 }, (_, i) => bestand(`${i}.pdf`, PDF));
    const r = await controleerBijlagen(veel);
    expect(r).toEqual({ ok: false, melding: expect.stringContaining(`Maximaal ${BIJLAGEN_MAX_AANTAL}`) });
  });

  it("weigert samen te groot, zonder de inhoud te lezen", async () => {
    let gelezen = false;
    const groot = {
      name: "groot.pdf",
      size: BIJLAGEN_MAX_BYTES + 1,
      arrayBuffer: async () => {
        gelezen = true;
        return new ArrayBuffer(0);
      },
    };
    const r = await controleerBijlagen([groot]);
    expect(r).toEqual({ ok: false, melding: expect.stringContaining("maximaal 15,0 MB") });
    expect(gelezen).toBe(false);
  });

  it("vertrouwt de opgegeven grootte niet: telt de echte bytes", async () => {
    const liegt = {
      name: "klein.pdf",
      size: 10,
      arrayBuffer: async () => new Uint8Array([...PDF, ...new Array(BIJLAGEN_MAX_BYTES).fill(0)]).buffer,
    };
    const r = await controleerBijlagen([liegt]);
    expect(r).toEqual({ ok: false, melding: expect.stringContaining("te groot") });
  });

  it("nummert dubbele namen", async () => {
    const r = await controleerBijlagen([bestand("a.pdf", PDF), bestand("a.pdf", PDF, 1)]);
    expect(r.ok && r.bijlagen.map((b) => b.filename)).toEqual(["a.pdf", "a (2).pdf"]);
  });
});
