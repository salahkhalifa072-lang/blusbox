import { desc, eq, isNotNull } from "drizzle-orm";
import { db } from "./index";
import { orders, verwijderdeBestellingen } from "./schema";

/**
 * Een bestelling definitief verwijderen.
 *
 * Alleen wat nooit betaald is: status "nieuw" (wacht op betaling) of
 * "geannuleerd", en niet verzonden of geleverd. Alles waar geld voor is
 * binnengekomen blijft staan, wat er ook wordt aangeroepen: de controle
 * zit hier, bij de database, en niet alleen in de knop.
 *
 * De bestelregels gaan mee (cascade). Hangt er toch iets aan dat op een
 * betaalde bestelling wijst (een retour, een commissie), dan weigert de
 * database het verwijderen en blijft alles zoals het was.
 */

export const VERWIJDERBARE_STATUSSEN = ["nieuw", "geannuleerd"] as const;

/** De regel zelf, los van de database, zodat hij te testen is. */
export function magWeg(order: {
  status: string;
  verzondenOp: Date | null;
  geleverdOp: Date | null;
}): { ok: true } | { ok: false; reden: string } {
  if (!(VERWIJDERBARE_STATUSSEN as readonly string[]).includes(order.status)) {
    return {
      ok: false,
      reden: `Deze bestelling staat op "${order.status}". Alleen bestellingen die nooit betaald zijn kunnen weg.`,
    };
  }
  if (order.verzondenOp || order.geleverdOp) {
    return { ok: false, reden: "Deze bestelling is al verzonden of geleverd en blijft daarom staan." };
  }
  return { ok: true };
}

export type VerwijderUitkomst =
  | { ok: true; ordernummer: string; factuurnummer: string | null; sessieId: string | null }
  | { ok: false; reden: string };

export async function verwijderOnbetaaldeBestelling(
  ordernummer: string,
  door: string,
): Promise<VerwijderUitkomst> {
  try {
    return await db.transaction(async (tx) => {
      // FOR UPDATE: komt de betaling precies nu binnen, dan wacht de een op
      // de ander en ziet deze controle de echte stand.
      const [order] = await tx
        .select()
        .from(orders)
        .where(eq(orders.ordernummer, ordernummer))
        .limit(1)
        .for("update");

      if (!order) return { ok: false as const, reden: "Deze bestelling bestaat niet (meer)." };

      const oordeel = magWeg(order);
      if (!oordeel.ok) return oordeel;

      await tx.insert(verwijderdeBestellingen).values({
        ordernummer: order.ordernummer,
        factuurnummer: order.factuurnummer,
        totaalInclBtwCenten: order.totaalInclBtwCenten,
        status: order.status,
        geplaatstOp: order.geplaatstOp,
        verwijderdDoor: door,
      });
      await tx.delete(orders).where(eq(orders.id, order.id));

      return {
        ok: true as const,
        ordernummer: order.ordernummer,
        factuurnummer: order.factuurnummer,
        sessieId: order.mollieId,
      };
    });
  } catch (fout) {
    console.error(`[verwijderen] ${ordernummer} niet verwijderd:`, fout);
    return {
      ok: false,
      reden: "Verwijderen is niet gelukt; er hangt nog iets aan deze bestelling. Er is niets gewijzigd.",
    };
  }
}

/** Verwijderde facturen, voor de verklaring bij gaten in de factuurreeks. */
export async function verwijderdeFacturen() {
  return db
    .select()
    .from(verwijderdeBestellingen)
    .where(isNotNull(verwijderdeBestellingen.factuurnummer))
    .orderBy(desc(verwijderdeBestellingen.factuurnummer));
}
