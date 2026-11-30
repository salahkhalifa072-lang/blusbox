import { cookies } from "next/headers";
import { telAfrekenstapStil } from "@/db/afrekentelling";
import { BETAALPAGINA_COOKIE, BETAALPAGINA_MAX_LEEFTIJD } from "./afrekenteller";

/**
 * Vlak voor het doorsturen naar de betaalpagina: tellen, en het cookie
 * achterlaten waaraan de browser een terugkeer zonder betaling herkent.
 *
 * Hier en niet bij de klik op de knop: een klik die op een invoerfout
 * strandt, is niet doorgestuurd.
 *
 * Mag nooit het afrekenen tegenhouden; fouten worden gelogd en geslikt.
 */
export async function noteerNaarBetaalpagina(via: "formulier" | "snel"): Promise<void> {
  await telAfrekenstapStil(via);
  try {
    (await cookies()).set(BETAALPAGINA_COOKIE, "1", {
      // Leesbaar voor de browser: die telt en wist hem.
      httpOnly: false,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: BETAALPAGINA_MAX_LEEFTIJD,
    });
  } catch (fout) {
    console.error("[afrekenteller] cookie niet gezet:", fout);
  }
}
