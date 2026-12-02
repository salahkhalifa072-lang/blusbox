import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { maakTestDb } from "./testdb";
import {
  FactuurGeweigerd,
  factureerWebshopbestelling,
  factuurLijst,
  haalFactuur,
  koppelBetaalsessie,
  maakBalieFactuur,
  markeerFactuurBetaald,
  type BalieFactuurInvoer,
} from "./facturen";
import { orderLines, orders, products } from "./schema";

type Db = Awaited<ReturnType<typeof maakTestDb>>["db"];
let db: Db;

const invoer: BalieFactuurInvoer = {
  klantNaam: "Anna de Vries",
  email: "anna@example.nl",
  straat: "Kerkstraat",
  huisnummer: "12",
  postcode: "3511 AB",
  plaats: "Utrecht",
  leverdatum: "2026-09-23",
  regels: [{ slug: "blusbox", aantal: 2, stukprijsInclBtwCenten: 2999 }],
};

beforeAll(async () => {
  ({ db } = await maakTestDb());
  await db.insert(products).values({
    slug: "blusbox",
    naam: "Blusbox blusmodule",
    prijsExclBtwCenten: 2479,
    btwPercentage: 21,
  });
});

describe("balieverkoop met factuur", () => {
  it("maakt een bestelling met doorlopend factuurnummer", async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const eerste = await maakBalieFactuur(invoer, db as any);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const tweede = await maakBalieFactuur(invoer, db as any);

    const jaar = new Date().getFullYear();
    expect(eerste.factuurnummer).toBe(`F-${jaar}-0001`);
    expect(tweede.factuurnummer).toBe(`F-${jaar}-0002`);
    expect(eerste.ordernummer).not.toBe(tweede.ordernummer);
    expect(eerste.betaaltoken).not.toBe(tweede.betaaltoken);
    expect(eerste.betaaltoken.length).toBeGreaterThanOrEqual(30);
    expect(eerste.totaalInclBtwCenten).toBe(5998);

    const [order] = await db
      .select()
      .from(orders)
      .where(eq(orders.id, eerste.orderId));
    expect(order.balieverkoop).toBe(true);
    expect(order.status).toBe("nieuw");
    expect(order.gastEmail).toBe("anna@example.nl");
    expect(order.subtotaalExclBtwCenten + order.btwBedragCenten).toBe(5998);

    // De regel hangt aan het product: nodig voor lot en terugroepactie.
    const regels = await db
      .select()
      .from(orderLines)
      .where(eq(orderLines.orderId, eerste.orderId));
    expect(regels).toHaveLength(1);
    expect(regels[0].aantal).toBe(2);
  });

  it("leest de factuur terug met exact hetzelfde bedrag", async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const nieuw = await maakBalieFactuur(invoer, db as any);
    const viaNummer = await haalFactuur(
      { factuurnummer: nieuw.factuurnummer },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      db as any,
    );
    const viaToken = await haalFactuur(
      { betaaltoken: nieuw.betaaltoken },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      db as any,
    );

    expect(viaNummer?.totalen.totaalInclBtwCenten).toBe(5998);
    expect(viaNummer?.totalen.btwBedragCenten).toBe(1041);
    expect(viaNummer?.leverdatum).toBe("2026-09-23");
    expect(viaToken?.factuurnummer).toBe(nieuw.factuurnummer);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(await haalFactuur({ betaaltoken: "bestaat-niet" }, db as any)).toBeNull();
  });

  it("zet een betaalde factuur één keer op geleverd", async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const f = await maakBalieFactuur(invoer, db as any);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(await markeerFactuurBetaald(f.orderId, "cs_1", db as any)).toBe("voldaan");
    // Stripe levert een gebeurtenis soms twee keer: dan niet opnieuw mailen.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(await markeerFactuurBetaald(f.orderId, "cs_1", db as any)).toBe("herhaald");
    // Een tweede, andere sessie op dezelfde factuur is een dubbele betaling.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(await markeerFactuurBetaald(f.orderId, "cs_2", db as any)).toBe("dubbel");

    const [order] = await db.select().from(orders).where(eq(orders.id, f.orderId));
    expect(order.status).toBe("geleverd");
    expect(order.mollieId).toBe("cs_1");
  });

  it("zet een betaalde factuur nooit terug op openstaand bij een nieuwe sessie", async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const f = await maakBalieFactuur(invoer, db as any);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(await koppelBetaalsessie(f.orderId, "cs_a", db as any)).toBe(true);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await markeerFactuurBetaald(f.orderId, "cs_a", db as any);
    // Een tweede tabblad start daarna nog een betaling:
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(await koppelBetaalsessie(f.orderId, "cs_b", db as any)).toBe(false);

    const [order] = await db.select().from(orders).where(eq(orders.id, f.orderId));
    expect(order.status).toBe("geleverd");
    expect(order.mollieId).toBe("cs_a");
  });

  it("weigert een factuur zonder regels of met een onbekend artikel", async () => {
    await expect(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      maakBalieFactuur({ ...invoer, regels: [] }, db as any),
    ).rejects.toBeInstanceOf(FactuurGeweigerd);
    await expect(
      maakBalieFactuur(
        { ...invoer, regels: [{ slug: "bestaat-niet", aantal: 1, stukprijsInclBtwCenten: 100 }] },
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        db as any,
      ),
    ).rejects.toBeInstanceOf(FactuurGeweigerd);
  });

  it("toont alleen bestellingen met een factuur in de lijst", async () => {
    await db.insert(orders).values({
      ordernummer: "BB-2000-000001",
      subtotaalExclBtwCenten: 1,
      btwBedragCenten: 0,
      totaalInclBtwCenten: 1,
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const lijst = await factuurLijst(100, db as any);
    expect(lijst.every((f) => f.factuurnummer)).toBe(true);
    expect(lijst.length).toBeGreaterThan(0);
  });
});

describe("webshopbestelling achteraf factureren", () => {
  // 2 × € 29,99 incl. 21% btw, zoals lib/bestelling.ts hem opslaat.
  async function webshopOrder(
    ordernummer: string,
    extra: Partial<typeof orders.$inferInsert> = {},
  ) {
    const [product] = await db.select().from(products).where(eq(products.slug, "blusbox"));
    const [order] = await db
      .insert(orders)
      .values({
        ordernummer,
        status: "betaald",
        klantNaam: "Bert Kramer",
        gastEmail: "bert@example.nl",
        straat: "Dorpsweg",
        huisnummer: "3",
        postcode: "1234AB",
        plaats: "Ergens",
        subtotaalExclBtwCenten: 4958,
        btwBedragCenten: 1040,
        totaalInclBtwCenten: 5998,
        ...extra,
      })
      .returning();
    await db.insert(orderLines).values({
      orderId: order.id,
      productId: product.id,
      aantal: 2,
      stukprijsExclBtwCenten: 2479,
      btwBedragCenten: 1040,
    });
    return order;
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const h = () => db as any;

  it("geeft een betaalde bestelling één factuurnummer uit de reeks", async () => {
    await webshopOrder("BB-2026-900001");
    const eerste = await factureerWebshopbestelling("BB-2026-900001", h());
    const tweede = await factureerWebshopbestelling("BB-2026-900001", h());

    expect(eerste.ok).toBe(true);
    if (!eerste.ok || !tweede.ok) return;
    expect(eerste.nieuw).toBe(true);
    expect(eerste.factuurnummer).toMatch(/^F-\d{4}-\d{4}$/);
    expect(tweede).toEqual({ ok: true, factuurnummer: eerste.factuurnummer, nieuw: false });

    const factuur = await haalFactuur({ factuurnummer: eerste.factuurnummer }, h());
    expect(factuur?.webshop).toBe(true);
    expect(factuur?.email).toBe("bert@example.nl");
    expect(factuur?.totalen.totaalInclBtwCenten).toBe(5998);
    expect(factuur?.totalen.btwBedragCenten).toBe(1040);
  });

  it("weigert wat geen juiste factuur oplevert, zonder een nummer te verbruiken", async () => {
    const jaar = new Date().getFullYear();
    const voor = await db.select({ n: orders.factuurnummer }).from(orders);
    const hoogste = () =>
      db
        .select({ n: orders.factuurnummer })
        .from(orders)
        .then((r) => r.map((x) => x.n).filter((n): n is string => !!n && n.startsWith(`F-${jaar}`)).sort().at(-1));
    const start = await hoogste();

    await webshopOrder("BB-2026-900002", { status: "nieuw" });
    await webshopOrder("BB-2026-900003", { btwVerlegd: true });
    await webshopOrder("BB-2026-900004", { totaalInclBtwCenten: 6493, verzendkostenCenten: 495 });
    await webshopOrder("BB-2026-900005", { postcode: null });
    await webshopOrder("BB-2026-900006", { status: "terugbetaald" });

    for (const nr of ["BB-2026-900002", "BB-2026-900003", "BB-2026-900004", "BB-2026-900005", "BB-2026-900006"]) {
      const uitkomst = await factureerWebshopbestelling(nr, h());
      expect(uitkomst.ok, nr).toBe(false);
    }
    expect(await hoogste()).toBe(start);
    expect(voor.length).toBeGreaterThan(0);
    expect((await factureerWebshopbestelling("BB-2026-999999", h())).ok).toBe(false);
  });

  it("factureert een balieverkoop niet nog een keer als webshop", async () => {
    const balie = await maakBalieFactuur(invoer, h());
    const uitkomst = await factureerWebshopbestelling(balie.ordernummer, h());
    // Heeft al een factuur: die geldt, er komt geen tweede.
    expect(uitkomst).toEqual({ ok: true, factuurnummer: balie.factuurnummer, nieuw: false });
  });
});
