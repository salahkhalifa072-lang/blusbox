import { desc, gte, sql } from "drizzle-orm";
import { db } from "./index";
import { afrekenTellingen } from "./schema";

export type Afrekenstap = "geopend" | "begonnen" | "formulier" | "snel" | "terug" | "betaald";

/** Vandaag in Nederland, als JJJJ-MM-DD. */
function vandaag(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Amsterdam" }).format(new Date());
}

/** Eén stap bijtellen. Eén rij per dag per stap. */
export async function telAfrekenstap(stap: Afrekenstap): Promise<void> {
  await db
    .insert(afrekenTellingen)
    .values({ dag: vandaag(), stap, aantal: 1 })
    .onConflictDoUpdate({
      target: [afrekenTellingen.dag, afrekenTellingen.stap],
      set: { aantal: sql`${afrekenTellingen.aantal} + 1` },
    });
}

/**
 * Bijtellen zonder dat een haperende teller iets tegenhoudt. Voor de
 * plekken waar er een klant of een betaling op het spel staat.
 */
export async function telAfrekenstapStil(stap: Afrekenstap): Promise<void> {
  try {
    await telAfrekenstap(stap);
  } catch (fout) {
    console.error(`[afrekenteller] ${stap} niet geteld:`, fout);
  }
}

export type AfrekenDag = {
  /** JJJJ-MM-DD, Nederlandse tijd. */
  dag: string;
  geopend: number;
  begonnen: number;
  /** Doorgestuurd naar de betaalpagina, formulier en snel afrekenen samen. */
  doorgestuurd: number;
  /** Het deel daarvan dat via "Snel afrekenen" ging. */
  snel: number;
  terug: number;
  betaald: number;
};

/** Per dag, nieuwste eerst. */
export async function afrekenenPerDag(dagen = 14): Promise<AfrekenDag[]> {
  const som = (stap: Afrekenstap) =>
    sql<number>`coalesce(sum(${afrekenTellingen.aantal}) filter (where ${afrekenTellingen.stap} = ${stap}), 0)`.mapWith(Number);

  const rijen = await db
    .select({
      dag: afrekenTellingen.dag,
      geopend: som("geopend"),
      begonnen: som("begonnen"),
      formulier: som("formulier"),
      snel: som("snel"),
      terug: som("terug"),
      betaald: som("betaald"),
    })
    .from(afrekenTellingen)
    .where(gte(afrekenTellingen.dag, sql`(current_date - ${dagen}::int)`))
    .groupBy(afrekenTellingen.dag)
    .orderBy(desc(afrekenTellingen.dag));

  return rijen.map(({ formulier, ...r }) => ({
    ...r,
    dag: String(r.dag),
    doorgestuurd: formulier + r.snel,
  }));
}
