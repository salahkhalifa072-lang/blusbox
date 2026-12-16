import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { alleenNieuweTekst, handtekeningKlopt, leesInkomendeMail } from "./inkomende-mail";

describe("handtekening", () => {
  const geheim = "test-geheim";
  const body = '{"type":"inbound.message"}';
  const goed = createHmac("sha256", geheim).update(body).digest("hex");

  it("accepteert de juiste HMAC", () => {
    expect(handtekeningKlopt(body, goed, geheim)).toBe(true);
  });
  it("weigert een andere body, een fout geheim of geen kop", () => {
    expect(handtekeningKlopt(body + " ", goed, geheim)).toBe(false);
    expect(handtekeningKlopt(body, goed, "ander")).toBe(false);
    expect(handtekeningKlopt(body, null, geheim)).toBe(false);
    expect(handtekeningKlopt(body, goed, "")).toBe(false);
  });
});

describe("payload uitlezen", () => {
  const payload = {
    type: "inbound.message",
    inbound_id: "in1",
    data: {
      id: "msg-123",
      from: { raw: "Jan <Jan@Example.nl>", name: "Jan Jansen", email: "Jan@Example.nl" },
      subject: "Re: Vraag over montage",
      date: "Wed, 16 Dec 2026 14:00:00 +0100",
      text: "Dank je, het werkt!\r\n",
      html: "<p>Dank je</p>",
    },
  };

  it("haalt afzender, onderwerp, tekst en datum eruit", () => {
    const m = leesInkomendeMail(payload)!;
    expect(m.id).toBe("msg-123");
    expect(m.van).toBe("jan@example.nl");
    expect(m.naam).toBe("Jan Jansen");
    expect(m.onderwerp).toBe("Re: Vraag over montage");
    expect(m.tekst).toContain("het werkt");
    expect(m.ontvangenOp.toISOString()).toBe("2026-12-16T13:00:00.000Z");
  });
  it("valt terug op html als er geen tekstdeel is", () => {
    const m = leesInkomendeMail({ ...payload, data: { ...payload.data, text: "", html: "<p>Hallo<br>daar</p>" } })!;
    expect(m.tekst.trim()).toBe("Hallo\ndaar");
  });
  it("negeert de testaanroep en mail zonder afzender", () => {
    expect(leesInkomendeMail({ type: "webhook.test" })).toBeNull();
    expect(leesInkomendeMail({ type: "inbound.message", data: { from: {} } })).toBeNull();
  });
});

describe("alleen de nieuwe tekst", () => {
  it("knipt een Gmail-citaat weg, ook als de aanhef over twee regels loopt", () => {
    const t = "Top, bedankt!\n\nOp wo 16 dec 2026 om 14:00 schreef Blusbox <\ninfo@blusbox.nl>:\n> Hallo Jan,\n> eerder antwoord";
    expect(alleenNieuweTekst(t)).toBe("Top, bedankt!");
  });
  it("knipt een Gmail-aanhef op één regel weg", () => {
    const t = "Top, dan bestel ik er twee.\r\n\r\nOp wo 16 dec 2026 om 21:00 schreef Blusbox <info@blusbox.nl>:\r\n> Ja, dat kan.\r\n";
    expect(alleenNieuweTekst(t)).toBe("Top, dan bestel ik er twee.");
  });
  it("laat een gewone zin die met 'Op' begint staan", () => {
    expect(alleenNieuweTekst("Op zaterdag ben ik thuis.\nDan kan hij komen.")).toBe("Op zaterdag ben ik thuis.\nDan kan hij komen.");
  });
  it("knipt Engelse en Outlook-citaten weg", () => {
    expect(alleenNieuweTekst("Thanks\nOn Wed, Dec 16, 2026 at 2:00 PM Blusbox wrote:\n> x")).toBe("Thanks");
    expect(alleenNieuweTekst("Prima\n\n-----Oorspronkelijk bericht-----\nVan: Blusbox")).toBe("Prima");
    expect(alleenNieuweTekst("Prima\n________________________________\nVan: Blusbox")).toBe("Prima");
  });
  it("knipt onze eigen voettekst weg als die zonder citaattekens terugkomt", () => {
    expect(alleenNieuweTekst("Ja graag\n\n—\nBlusbox.nl, een merk van Zuidwest Techniek\ninfo@blusbox.nl")).toBe("Ja graag");
  });
  it("laat een gewone tekst heel, en geeft bij alleen citaat de hele tekst", () => {
    expect(alleenNieuweTekst("Op de foto zie je de kast.\nGroet, Jan")).toBe("Op de foto zie je de kast.\nGroet, Jan");
    expect(alleenNieuweTekst("> alleen citaat")).toBe("> alleen citaat");
  });
});
