import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { maakTestDb } from "./testdb";
import {
  berichtBestaatAl,
  contactberichtMetAntwoorden,
  gesprekVanAfzender,
  isBekendeKlant,
  legAntwoordVast,
  legKlantreactieVast,
  slaContactberichtOp,
} from "./contact";
import { contactberichten, orders } from "./schema";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let db: any;

beforeAll(async () => {
  ({ db } = await maakTestDb());
});

describe("gesprek met reacties van de klant", () => {
  it("hangt een reactie aan het gesprek en zet het weer open en ongelezen", async () => {
    const id = await slaContactberichtOp(
      { naam: "Jan", email: "Jan@Example.nl", onderwerp: "Montage", bericht: "Hoe hang ik hem op?", ontvangenOp: new Date("2026-12-01T10:00:00Z") },
      db,
    );
    await legAntwoordVast({ berichtId: id, onderwerp: "Re: Montage", tekst: "Op de DIN-rail.", verstuurdDoor: "admin@blusbox.nl" }, db);

    let [b] = await db.select().from(contactberichten).where(eq(contactberichten.id, id));
    expect(b.status).toBe("beantwoord");

    const toegevoegd = await legKlantreactieVast(
      { berichtId: id, onderwerp: "Re: Montage", tekst: "Gelukt, dank!", van: "jan@example.nl", ontvangenOp: new Date(Date.now() + 1000), externId: "msg-1" },
      db,
    );
    expect(toegevoegd).toBe(true);

    [b] = await db.select().from(contactberichten).where(eq(contactberichten.id, id));
    expect(b.status).toBe("nieuw");
    expect(b.gelezenOp).toBeNull();
    expect(b.laatsteReactieOp).not.toBeNull();

    const gesprek = await contactberichtMetAntwoorden(id, db);
    expect(gesprek!.antwoorden.map((a: { richting: string }) => a.richting)).toEqual(["uit", "in"]);
  });

  it("neemt dezelfde mail maar één keer op", async () => {
    const id = await gesprekVanAfzender("jan@example.nl", db);
    const nogEens = await legKlantreactieVast(
      { berichtId: id!, onderwerp: "Re: Montage", tekst: "Gelukt, dank!", van: "jan@example.nl", externId: "msg-1" },
      db,
    );
    expect(nogEens).toBe(false);
    const gesprek = await contactberichtMetAntwoorden(id!, db);
    expect(gesprek!.antwoorden).toHaveLength(2);
  });

  it("een achteraf geplakte oudere reactie zet de laatste-reactietijd niet terug", async () => {
    const id = (await gesprekVanAfzender("jan@example.nl", db))!;
    const [voor] = await db.select().from(contactberichten).where(eq(contactberichten.id, id));
    await legKlantreactieVast(
      { berichtId: id, onderwerp: "Re: Montage", tekst: "Oud", van: "jan@example.nl", ontvangenOp: new Date("2026-01-01T00:00:00Z") },
      db,
    );
    const [na] = await db.select().from(contactberichten).where(eq(contactberichten.id, id));
    expect(na.laatsteReactieOp.getTime()).toBe(voor.laatsteReactieOp.getTime());
  });

  it("vindt het gesprek op afzender, ongeacht hoofdletters", async () => {
    expect(await gesprekVanAfzender("JAN@example.NL", db)).not.toBeNull();
    expect(await gesprekVanAfzender("onbekend@example.nl", db)).toBeNull();
  });

  it("slaat een tweede gesprek op", async () => {
    await slaContactberichtOp(
      { naam: "Piet", email: "piet@example.nl", onderwerp: "Prijs", bericht: "Wat kost het?", ontvangenOp: new Date("2026-12-01T12:00:00Z") },
      db,
    );
    expect(await gesprekVanAfzender("piet@example.nl", db)).not.toBeNull();
  });

  it("herkent een dubbel binnengekomen nieuw bericht", async () => {
    expect(await berichtBestaatAl("piet@example.nl", new Date("2026-12-01T12:00:00Z"), db)).toBe(true);
    expect(await berichtBestaatAl("piet@example.nl", new Date("2026-12-01T12:00:01Z"), db)).toBe(false);
  });
});

describe("bekende klant", () => {
  it("herkent een gastbestelling op e-mailadres", async () => {
    await db.insert(orders).values({
      ordernummer: "BB-2026-999001",
      gastEmail: "Klant@Example.nl",
      status: "betaald",
      subtotaalExclBtwCenten: 4091,
      btwBedragCenten: 859,
      verzendkostenCenten: 0,
      totaalInclBtwCenten: 4950,
    });
    expect(await isBekendeKlant("klant@example.nl", db)).toBe(true);
    expect(await isBekendeKlant("spam@example.nl", db)).toBe(false);
  });
});
