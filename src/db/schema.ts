import {
  boolean,
  customType,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";
import type { Herkomst } from "../lib/herkomst";

/**
 * §10 data model. Two conventions applied throughout:
 *
 * 1. Money is stored as integer eurocents, never float or numeric — the
 *    same unit lib/pricing.ts uses, so nothing is converted in between.
 * 2. Anything that must survive a product recall (lot, order line,
 *    registered unit) is linked by a real foreign key with an index, so
 *    "which customers hold units from lot X" is one indexed join (§9.2).
 */

/* ---------------------------------------------------------------- enums */

/** §9.7 — enforced at the data layer, not only in the UI. */
export const rolEnum = pgEnum("rol", [
  "admin",
  "operations",
  "installateur",
  "affiliate",
  "klant",
  /** Deurverkoop: alleen eigen verkopen invoeren en laten afrekenen. */
  "verkoper",
]);

/** §2 — je/u is a token on the account, never duplicated copy. */
export const aanspreekvormEnum = pgEnum("aanspreekvorm", ["je", "u"]);

export const orderStatusEnum = pgEnum("order_status", [
  "nieuw",
  "betaald",
  "in_behandeling",
  "verzonden",
  "geleverd",
  "geannuleerd",
  "terugbetaald",
]);

export const retourStatusEnum = pgEnum("retour_status", [
  "aangemeld",
  "goedgekeurd",
  "ontvangen",
  "terugbetaald",
  "afgewezen",
]);

/** §9.4 — the activation log is the field data nobody else in this niche has. */
export const locatieTypeEnum = pgEnum("locatie_type", [
  "woning",
  "appartement",
  "bedrijfspand",
  "vve_algemene_ruimte",
  "technische_ruimte",
  "anders",
]);

/* ---------------------------------------------------------------- users */

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // name/image/emailVerified are named in English because the Auth.js
    // adapter addresses them by those exact keys. Domain columns below
    // keep the Dutch naming used everywhere else.
    email: text("email").notNull(),
    emailVerified: timestamp("email_verified", { withTimezone: true }),
    name: text("name"),
    image: text("image"),
    rol: rolEnum("rol").notNull().default("klant"),

    // Business accounts (§8): drives excl.-btw pricing and reverse charge
    bedrijfsnaam: text("bedrijfsnaam"),
    kvk: text("kvk"),
    btwId: text("btw_id"),
    /** VIES check result; null = never validated */
    btwIdGevalideerdOp: timestamp("btw_id_gevalideerd_op", {
      withTimezone: true,
    }),

    aanspreekvorm: aanspreekvormEnum("aanspreekvorm").notNull().default("je"),

    aangemaaktOp: timestamp("aangemaakt_op", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [uniqueIndex("users_email_uniek").on(t.email)],
);

/* ------------------------------------------------------------- products */

export const products = pgTable(
  "products",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    slug: text("slug").notNull(),
    naam: text("naam").notNull(),
    omschrijving: text("omschrijving"),

    /** Eurocents, excl. btw. Consumer price is derived, never stored twice. */
    prijsExclBtwCenten: integer("prijs_excl_btw_centen").notNull(),
    /** 0.21 stored as 21 to keep it an integer percentage */
    btwPercentage: integer("btw_percentage").notNull().default(21),

    /**
     * Vrije voorraad. Het afrekenen mag niet meer verkopen dan er ligt;
     * een backorder op een veiligheidsproduct is een belofte die je niet
     * waar kunt maken.
     */
    voorraad: integer("voorraad").notNull().default(0),

    actief: boolean("actief").notNull().default(true),

    /**
     * Geen affiliatecommissie over dit product. Bedoeld voor artikelen met
     * een te dunne marge om er nog twintig procent af te halen. Staat hier
     * en niet in de affiliate-instellingen omdat het een eigenschap van het
     * product is, niet van het programma.
     */
    commissieUitgesloten: boolean("commissie_uitgesloten")
      .notNull()
      .default(false),

    aangemaaktOp: timestamp("aangemaakt_op", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [uniqueIndex("products_slug_uniek").on(t.slug)],
);

/* ----------------------------------------------------------------- lots */

/** §9.2 the core: every unit is traceable to a production batch. */
export const lots = pgTable(
  "lots",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    lotNummer: text("lot_nummer").notNull(),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "restrict" }),
    productiedatum: date("productiedatum").notNull(),
    aantal: integer("aantal").notNull(),
    leverancier: text("leverancier"),
    testrapportRef: text("testrapport_ref"),
    docRef: text("doc_ref"),
    /** [{ naam, url, geuploadOp }] — versioned document library (§9.5) */
    documenten: jsonb("documenten").$type<LotDocument[]>().default([]),
    aangemaaktOp: timestamp("aangemaakt_op", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("lots_lotnummer_uniek").on(t.lotNummer),
    index("lots_product_idx").on(t.productId),
  ],
);

export type LotDocument = {
  naam: string;
  url: string;
  geuploadOp: string;
};

/* --------------------------------------------------------------- orders */

export const orders = pgTable(
  "orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Human-facing order number, e.g. BB-2026-000123 */
    ordernummer: text("ordernummer").notNull(),

    /** Guest checkout is the default (§8): userId may be null. */
    userId: uuid("user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    gastEmail: text("gast_email"),
    /**
     * Naam van de klant, zoals Stripe hem bij het afrekenen heeft
     * opgehaald. Stond hier lang niet in omdat de webshop hem nergens
     * nodig had — tot er verzendlabels gemaakt moesten worden, en daar is
     * een naam op verplicht. Blijft leeg bij oudere bestellingen.
     */
    klantNaam: text("klant_naam"),

    status: orderStatusEnum("status").notNull().default("nieuw"),

    // Totals frozen at order time — prices may change later
    subtotaalExclBtwCenten: integer("subtotaal_excl_btw_centen").notNull(),
    btwBedragCenten: integer("btw_bedrag_centen").notNull(),
    verzendkostenCenten: integer("verzendkosten_centen").notNull().default(0),
    totaalInclBtwCenten: integer("totaal_incl_btw_centen").notNull(),
    /** True when btw is reverse-charged to an EU business buyer */
    btwVerlegd: boolean("btw_verlegd").notNull().default(false),

    mollieId: text("mollie_id"),
    verzendregelToegepast: text("verzendregel_toegepast"),

    /*
     * De kortingscode zoals hij gebruikt is, plus wat hij opleverde.
     *
     * De code als tekst en niet als verwijzing naar de kortingscodetabel:
     * een bestelling moet over twee jaar nog te verklaren zijn, ook als
     * de actie allang verwijderd is. Het bedrag staat er los bij om
     * dezelfde reden — het percentage van vandaag hoeft niet het
     * percentage van toen te zijn, en de factuur moet kloppen met wat er
     * werkelijk is afgeschreven.
     */
    kortingscode: text("kortingscode"),
    kortingBedragCenten: integer("korting_bedrag_centen").notNull().default(0),

    // Delivery address
    landcode: text("landcode").notNull().default("NL"),
    postcode: text("postcode"),
    huisnummer: text("huisnummer"),
    straat: text("straat"),
    plaats: text("plaats"),

    geplaatstOp: timestamp("geplaatst_op", { withTimezone: true })
      .notNull()
      .defaultNow(),
    verzondenOp: timestamp("verzonden_op", { withTimezone: true }),
    /**
     * De herroepingstermijn van veertien dagen loopt vanaf ontvangst, niet
     * vanaf de bestelling. Dit veld bepaalt dus wanneer die termijn afloopt.
     */
    geleverdOp: timestamp("geleverd_op", { withTimezone: true }),
    /** Zendingnummer van de vervoerder, gaat mee in de verzendmail */
    trackAndTrace: text("track_and_trace"),

    /**
     * Verkocht aan de balie: de klant heeft de module al in handen, er gaat
     * niets de deur uit en er is geen bedenktijd (geen koop op afstand).
     * De betaling volgt achteraf, via de factuur.
     */
    balieverkoop: boolean("balieverkoop").notNull().default(false),
    /**
     * Wie deze verkoop aan de deur invoerde. Alleen bij deurverkoop; een
     * balieverkoop uit het dashboard en een webshopbestelling laten hem
     * leeg. De factuur krijgt pas een nummer als er betaald is, zodat een
     * afgebroken verkoop geen gat in de factuurreeks achterlaat.
     */
    verkoperId: uuid("verkoper_id").references(() => users.id, {
      onDelete: "set null",
    }),
    /** Alleen bij een zakelijke afnemer; staat dan op de factuur */
    bedrijfsnaam: text("bedrijfsnaam"),
    /**
     * F-2026-0001. Een eigen reeks naast de ordernummers: art. 35a Wet OB
     * vraagt een doorlopend nummer, en de ordernummers hebben gaten van
     * bestellingen die nooit betaald zijn.
     */
    factuurnummer: text("factuurnummer"),
    gefactureerdOp: timestamp("gefactureerd_op", { withTimezone: true }),
    /**
     * Willekeurig en niet te raden; staat in de betaallink in de factuurmail.
     * Het ordernummer daarvoor gebruiken zou iedereen elke open factuur
     * laten bekijken door een nummer op te hogen.
     */
    betaaltoken: text("betaaltoken"),
    /**
     * Waar de klant vandaan kwam (zie lib/herkomst.ts): bron, soort en
     * campagne uit de link, en het domein van de verwijzende site. Leeg
     * bij bestellingen van vóór 20 november 2026 en bij balie- en
     * deurverkoop.
     */
    herkomst: jsonb("herkomst").$type<Herkomst>(),
  },
  (t) => [
    uniqueIndex("orders_ordernummer_uniek").on(t.ordernummer),
    uniqueIndex("orders_factuurnummer_uniek").on(t.factuurnummer),
    uniqueIndex("orders_betaaltoken_uniek").on(t.betaaltoken),
    index("orders_user_idx").on(t.userId),
    index("orders_status_idx").on(t.status),
    index("orders_gast_email_idx").on(t.gastEmail),
  ],
);

export const orderLines = pgTable(
  "order_lines",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "restrict" }),
    /** Assigned at fulfilment by scan or by hand (§9.2) */
    lotId: uuid("lot_id").references(() => lots.id, { onDelete: "restrict" }),
    aantal: integer("aantal").notNull(),
    stukprijsExclBtwCenten: integer("stukprijs_excl_btw_centen").notNull(),
    btwBedragCenten: integer("btw_bedrag_centen").notNull(),
  },
  (t) => [
    index("order_lines_order_idx").on(t.orderId),
    // the recall path: lot -> order lines -> orders -> customers
    index("order_lines_lot_idx").on(t.lotId),
  ],
);

/* ------------------------------------------------------- registeredUnits */

/** §9.3 end-of-life register — the entire repeat-purchase model. */
export const registeredUnits = pgTable(
  "registered_units",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orderLineId: uuid("order_line_id").references(() => orderLines.id, {
      onDelete: "set null",
    }),
    serienummer: text("serienummer"),
    lotId: uuid("lot_id")
      .notNull()
      .references(() => lots.id, { onDelete: "restrict" }),

    /** Who holds it now — set for account holders, null for guests */
    userId: uuid("user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    /** The installer who placed it, for the dealer register (§9.6) */
    installateurId: uuid("installateur_id").references(() => users.id, {
      onDelete: "set null",
    }),

    installatiedatum: date("installatiedatum").notNull(),
    /** installatiedatum + 10 jaar, stored so reminder queries stay cheap */
    vervaldatum: date("vervaldatum").notNull(),
    locatieType: locatieTypeEnum("locatie_type").notNull().default("woning"),
    postcode: text("postcode"),

    /** Set once the 12/6/1-month reminders have gone out */
    herinnering12Op: timestamp("herinnering_12_op", { withTimezone: true }),
    herinnering6Op: timestamp("herinnering_6_op", { withTimezone: true }),
    herinnering1Op: timestamp("herinnering_1_op", { withTimezone: true }),

    aangemaaktOp: timestamp("aangemaakt_op", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("registered_units_lot_idx").on(t.lotId),
    index("registered_units_user_idx").on(t.userId),
    index("registered_units_installateur_idx").on(t.installateurId),
    // drives the expiry-reminder scheduler
    index("registered_units_vervaldatum_idx").on(t.vervaldatum),
  ],
);

/* ---------------------------------------------------------- activations */

export const activations = pgTable(
  "activations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    registeredUnitId: uuid("registered_unit_id")
      .notNull()
      .references(() => registeredUnits.id, { onDelete: "cascade" }),
    gebeurdOp: timestamp("gebeurd_op", { withTimezone: true }).notNull(),
    oorzaak: text("oorzaak"),
    afloop: text("afloop"),
    fotos: jsonb("fotos").$type<string[]>().default([]),
    gemeldOp: timestamp("gemeld_op", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("activations_unit_idx").on(t.registeredUnitId)],
);

/* -------------------------------------------------------------- recalls */

export const recalls = pgTable(
  "recalls",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    lotId: uuid("lot_id")
      .notNull()
      .references(() => lots.id, { onDelete: "restrict" }),
    reden: text("reden").notNull(),
    geopendOp: timestamp("geopend_op", { withTimezone: true })
      .notNull()
      .defaultNow(),
    geslotenOp: timestamp("gesloten_op", { withTimezone: true }),
  },
  (t) => [index("recalls_lot_idx").on(t.lotId)],
);

export const recallNotices = pgTable(
  "recall_notices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    recallId: uuid("recall_id")
      .notNull()
      .references(() => recalls.id, { onDelete: "cascade" }),
    userId: uuid("user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    /** Guests get notified too — they bought a safety product */
    email: text("email").notNull(),
    verzondenOp: timestamp("verzonden_op", { withTimezone: true }),
    bevestigdOp: timestamp("bevestigd_op", { withTimezone: true }),
  },
  (t) => [
    index("recall_notices_recall_idx").on(t.recallId),
    index("recall_notices_user_idx").on(t.userId),
  ],
);

/* -------------------------------------------------------------- returns */

export const returns = pgTable(
  "returns",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "restrict" }),
    reden: text("reden"),
    aangevraagdOp: timestamp("aangevraagd_op", { withTimezone: true })
      .notNull()
      .defaultNow(),
    /** Frozen at request time: whether it fell inside the 14-day window */
    binnenHerroepingstermijn: boolean("binnen_herroepingstermijn").notNull(),
    status: retourStatusEnum("status").notNull().default("aangemeld"),
    afgehandeldOp: timestamp("afgehandeld_op", { withTimezone: true }),
  },
  (t) => [index("returns_order_idx").on(t.orderId)],
);

/* -------------------------------------------------------- contentBlocks */

/** §1 — every block can carry its claim source, rendered as a footnote. */
export const contentBlocks = pgTable(
  "content_blocks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    pagina: text("pagina").notNull(),
    sleutel: text("sleutel").notNull(),
    tekstNl: text("tekst_nl").notNull(),
    bronUrl: text("bron_url"),
    bronOmschrijving: text("bron_omschrijving"),
    bijgewerktOp: timestamp("bijgewerkt_op", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [uniqueIndex("content_blocks_pagina_sleutel").on(t.pagina, t.sleutel)],
);

/* ---------------------------------------------------- wachtwoordherstel */

/**
 * Eenmalige tokens om een vergeten wachtwoord opnieuw te zetten.
 *
 * Alleen een hash van het token staat erin, nooit het token zelf. Een
 * gelekte databasekopie levert dan geen bruikbare herstellinks op — het
 * verschil tussen een vervelend incident en overgenomen accounts.
 *
 * Rijen blijven staan na gebruik. Dat is met opzet: `gebruikt_op` is het
 * enige spoor dat er een herstel heeft plaatsgevonden, en bij een vraag
 * over een overgenomen account is dat precies wat je wil kunnen nakijken.
 */
export const wachtwoordHerstel = pgTable(
  "wachtwoord_herstel",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    verlooptOp: timestamp("verloopt_op", { withTimezone: true }).notNull(),
    gebruiktOp: timestamp("gebruikt_op", { withTimezone: true }),
    aangemaaktOp: timestamp("aangemaakt_op", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    // Opzoeken gebeurt altijd op de hash; dat is de enige ingang.
    uniqueIndex("wachtwoord_herstel_token_uniek").on(t.tokenHash),
    // Voor de telling "hoeveel aanvragen deed dit account het afgelopen uur".
    index("wachtwoord_herstel_user_idx").on(t.userId, t.aangemaaktOp),
  ],
);

/* -------------------------------------------------------- kortingscodes */

/**
 * Kortingscodes voor bij het afrekenen.
 *
 * In de database en niet in de code, om dezelfde reden als de
 * affiliate-instellingen: een actie stopzetten of een percentage
 * bijstellen hoort geen deploy te kosten. Dat is het verschil tussen een
 * code die je dezelfde middag uitzet en een code die blijft lopen tot
 * iemand tijd heeft.
 *
 * Percentage in basispunten (2000 = 20,00%), net als bij de commissies.
 */
export const kortingscodes = pgTable(
  "kortingscodes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Altijd genormaliseerd opgeslagen: kleine letters, zonder scheidingstekens. */
    code: text("code").notNull(),
    omschrijving: text("omschrijving"),
    percentageBp: integer("percentage_bp").notNull(),
    actief: boolean("actief").notNull().default(true),
    /** null = geen einddatum */
    geldigTot: timestamp("geldig_tot", { withTimezone: true }),
    /** null = onbeperkt inwisselbaar */
    maxGebruik: integer("max_gebruik"),
    aantalGebruikt: integer("aantal_gebruikt").notNull().default(0),
    aangemaaktOp: timestamp("aangemaakt_op", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    // Twee rijen met dezelfde code zouden betekenen dat het van de
    // volgorde van de query afhangt welk percentage een klant krijgt.
    uniqueIndex("kortingscodes_code_uniek").on(t.code),
  ],
);

/* ------------------------------------------------------------ relations */

export const usersRelations = relations(users, ({ many }) => ({
  orders: many(orders),
  units: many(registeredUnits, { relationName: "eigenaar" }),
}));

export const productsRelations = relations(products, ({ many }) => ({
  lots: many(lots),
  orderLines: many(orderLines),
}));

export const lotsRelations = relations(lots, ({ one, many }) => ({
  product: one(products, {
    fields: [lots.productId],
    references: [products.id],
  }),
  orderLines: many(orderLines),
  units: many(registeredUnits),
  recalls: many(recalls),
}));

export const ordersRelations = relations(orders, ({ one, many }) => ({
  user: one(users, { fields: [orders.userId], references: [users.id] }),
  lines: many(orderLines),
  returns: many(returns),
}));

export const orderLinesRelations = relations(orderLines, ({ one, many }) => ({
  order: one(orders, { fields: [orderLines.orderId], references: [orders.id] }),
  product: one(products, {
    fields: [orderLines.productId],
    references: [products.id],
  }),
  lot: one(lots, { fields: [orderLines.lotId], references: [lots.id] }),
  units: many(registeredUnits),
}));

export const registeredUnitsRelations = relations(
  registeredUnits,
  ({ one, many }) => ({
    orderLine: one(orderLines, {
      fields: [registeredUnits.orderLineId],
      references: [orderLines.id],
    }),
    lot: one(lots, {
      fields: [registeredUnits.lotId],
      references: [lots.id],
    }),
    eigenaar: one(users, {
      fields: [registeredUnits.userId],
      references: [users.id],
      relationName: "eigenaar",
    }),
    activations: many(activations),
  }),
);

export const activationsRelations = relations(activations, ({ one }) => ({
  unit: one(registeredUnits, {
    fields: [activations.registeredUnitId],
    references: [registeredUnits.id],
  }),
}));

export const recallsRelations = relations(recalls, ({ one, many }) => ({
  lot: one(lots, { fields: [recalls.lotId], references: [lots.id] }),
  notices: many(recallNotices),
}));

export const recallNoticesRelations = relations(recallNotices, ({ one }) => ({
  recall: one(recalls, {
    fields: [recallNotices.recallId],
    references: [recalls.id],
  }),
  user: one(users, {
    fields: [recallNotices.userId],
    references: [users.id],
  }),
}));

export const returnsRelations = relations(returns, ({ one }) => ({
  order: one(orders, { fields: [returns.orderId], references: [orders.id] }),
}));

/* --------------------------------------------------------- contact */

/**
 * Berichten via het contactformulier.
 *
 * Eerst gingen ze alleen per mail naar het postvak. Nu staan ze ook hier,
 * zodat ze in het beheer te lezen en te beantwoorden zijn, en zodat een
 * haperende mailprovider geen bericht meer kan laten verdwijnen.
 */
export const contactberichten = pgTable(
  "contactberichten",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    naam: text("naam").notNull(),
    email: text("email").notNull(),
    /** Leesbaar onderwerp, zoals in het formulier gekozen. */
    onderwerp: text("onderwerp").notNull(),
    bericht: text("bericht").notNull(),
    /** formulier | handmatig (overgenomen uit de mail, telefoon, ...) */
    bron: text("bron").notNull().default("formulier"),
    /** nieuw | beantwoord | gearchiveerd */
    status: text("status").notNull().default("nieuw"),
    gelezenOp: timestamp("gelezen_op", { withTimezone: true }),
    ontvangenOp: timestamp("ontvangen_op", { withTimezone: true })
      .notNull()
      .defaultNow(),
    /**
     * Wanneer de klant voor het laatst reageerde op ons antwoord. Zet het
     * gesprek in de lijst weer bovenaan; leeg zolang er geen reactie is.
     */
    laatsteReactieOp: timestamp("laatste_reactie_op", { withTimezone: true }),
  },
  (t) => [index("contactberichten_status_ontvangen").on(t.status, t.ontvangenOp)],
);

/**
 * Het vervolg van een gesprek: wat er vanuit het beheer is teruggestuurd
 * (richting "uit") en wat de klant daarop weer schreef (richting "in").
 */
export const contactantwoorden = pgTable("contactantwoorden", {
  id: uuid("id").primaryKey().defaultRandom(),
  berichtId: uuid("bericht_id")
    .notNull()
    .references(() => contactberichten.id, { onDelete: "cascade" }),
  onderwerp: text("onderwerp").notNull(),
  tekst: text("tekst").notNull(),
  /** Bij "uit" de beheerder die het verstuurde, bij "in" het adres van de klant. */
  verstuurdDoor: text("verstuurd_door").notNull(),
  verstuurdOp: timestamp("verstuurd_op", { withTimezone: true })
    .notNull()
    .defaultNow(),
  /** uit = antwoord van Blusbox, in = reactie van de klant */
  richting: text("richting").notNull().default("uit"),
  /**
   * Kenmerk van de inkomende mail bij de mailprovider. Een webhook kan
   * dezelfde mail twee keer afleveren; dit houdt hem enkel.
   */
  externId: text("extern_id").unique(),
  /**
   * Bijlagen die met een antwoord meegingen: alleen naam en grootte. De
   * bestanden zelf worden niet bewaard.
   */
  bijlagen: jsonb("bijlagen").$type<{ naam: string; grootte: number }[]>().notNull().default([]),
});

/* ------------------------------------------- bijlagen in uploadstukken */

const bytea = customType<{ data: Uint8Array; driverData: Uint8Array }>({
  dataType() {
    return "bytea";
  },
});

/**
 * Bijlagen voor een antwoord in Berichten, tijdelijk.
 *
 * Vercel neemt per verzoek maximaal 4,5 MB aan. Grotere documenten stuurt
 * de browser daarom in stukken; die staan hier tot de mail weg is en worden
 * dan gewist. Wat blijft hangen (venster dicht, mail mislukt) ruimt de
 * volgende upload na 24 uur op. Nooit een openbare link: alleen de
 * beheerder die het uploadde, kan het als bijlage versturen.
 */
export const bijlageUploads = pgTable(
  "bijlage_uploads",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    gebruikerId: text("gebruiker_id").notNull(),
    naam: text("naam").notNull(),
    /** Opgegeven bij de start; bij versturen moet het precies kloppen. */
    grootte: integer("grootte").notNull(),
    aangemaaktOp: timestamp("aangemaakt_op", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("bijlage_uploads_gebruiker_idx").on(t.gebruikerId, t.aangemaaktOp)],
);

export const bijlageStukken = pgTable(
  "bijlage_stukken",
  {
    uploadId: uuid("upload_id")
      .notNull()
      .references(() => bijlageUploads.id, { onDelete: "cascade" }),
    volgnummer: integer("volgnummer").notNull(),
    inhoud: bytea("inhoud").notNull(),
  },
  (t) => [primaryKey({ columns: [t.uploadId, t.volgnummer] })],
);

/* ------------------------------------------------- toestemmingstellers */

/**
 * Hoe vaak de cookievraag getoond is ("getoond") en hoe vaak er op
 * "Akkoord" en op "Weigeren" is gedrukt, per dag. Alleen tellers: geen
 * IP-adres, geen cookie, niets over de bezoeker. Wie weigert is voor
 * Google en Meta onzichtbaar; dit getal zegt hoe groot dat onzichtbare
 * deel is, en getoond min de twee keuzes hoeveel er wegging zonder te
 * kiezen.
 */
export const toestemmingTellingen = pgTable(
  "toestemming_tellingen",
  {
    dag: date("dag").notNull(),
    keuze: text("keuze").$type<"verleend" | "geweigerd" | "getoond">().notNull(),
    aantal: integer("aantal").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.dag, t.keuze] })],
);

/* ------------------------------------------------- afrekenen per stap */

/**
 * Waar bezoekers bij het afrekenen afhaken: per dag en per stap een teller.
 *
 * Geen bezoeker, geen bestelnummer, geen bedrag: alleen aantallen. "geopend"
 * en "begonnen" komen uit de browser en tellen één keer per bezoek;
 * "formulier" en "snel" (doorgestuurd naar de betaalpagina, via het
 * formulier of via snel afrekenen), "terug" en "betaald" tellen per
 * bestelling.
 */
export const afrekenTellingen = pgTable(
  "afreken_tellingen",
  {
    dag: date("dag").notNull(),
    stap: text("stap")
      .$type<"geopend" | "begonnen" | "formulier" | "snel" | "terug" | "betaald">()
      .notNull(),
    aantal: integer("aantal").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.dag, t.stap] })],
);

/* --------------------------------------------- verwijderde bestellingen */

/**
 * Wat er overblijft van een verwijderde bestelling: het nummer, het
 * factuurnummer als dat er was, het bedrag en wie hem wanneer weghaalde.
 * Geen naam, adres of e-mailadres.
 *
 * Verwijderen kan alleen bij bestellingen die nooit betaald zijn
 * (testbestellingen, vergissingen). Maar een baliefactuur heeft al een
 * nummer uit de doorlopende reeks, en dan valt er een gat. Deze regel is
 * de verklaring bij dat gat: F-2026-0001 ontbreekt niet zomaar, hij is op
 * die dag door die beheerder verwijderd.
 */
export const verwijderdeBestellingen = pgTable("verwijderde_bestellingen", {
  id: uuid("id").primaryKey().defaultRandom(),
  ordernummer: text("ordernummer").notNull(),
  factuurnummer: text("factuurnummer"),
  totaalInclBtwCenten: integer("totaal_incl_btw_centen").notNull(),
  /** De status op het moment van verwijderen: nieuw of geannuleerd. */
  status: text("status").notNull(),
  geplaatstOp: timestamp("geplaatst_op", { withTimezone: true }).notNull(),
  /** E-mailadres van de beheerder die verwijderde. */
  verwijderdDoor: text("verwijderd_door").notNull(),
  verwijderdOp: timestamp("verwijderd_op", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type Contactbericht = typeof contactberichten.$inferSelect;
export type Contactantwoord = typeof contactantwoorden.$inferSelect;

/* ---------------------------------------------------------------- types */

export type Rol = (typeof rolEnum.enumValues)[number];
export type Aanspreekvorm = (typeof aanspreekvormEnum.enumValues)[number];
export type OrderStatus = (typeof orderStatusEnum.enumValues)[number];
export type LocatieType = (typeof locatieTypeEnum.enumValues)[number];

export type User = typeof users.$inferSelect;
export type Product = typeof products.$inferSelect;
export type Lot = typeof lots.$inferSelect;
export type Order = typeof orders.$inferSelect;
export type OrderLine = typeof orderLines.$inferSelect;
export type RegisteredUnit = typeof registeredUnits.$inferSelect;
export type KortingscodeRij = typeof kortingscodes.$inferSelect;
export type WachtwoordHerstelRij = typeof wachtwoordHerstel.$inferSelect;
