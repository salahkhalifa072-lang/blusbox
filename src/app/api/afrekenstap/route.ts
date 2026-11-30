import { NextResponse } from "next/server";
import { telAfrekenstap } from "@/db/afrekentelling";

/**
 * Telt de stappen van het afrekenen die alleen de browser kan zien: de
 * pagina geopend, begonnen met invullen, en teruggekomen van de
 * betaalpagina zonder te betalen.
 *
 * "Doorgestuurd" en "betaald" komen hier bewust niet binnen. Die telt de
 * server zelf, op het moment dat het gebeurt; anders kan iedereen met één
 * verzoek een betaling bijtellen.
 *
 * Net als bij de cookievraag: naar onze eigen server, en alleen een teller
 * per dag. Er wordt niets over de bezoeker vastgelegd.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") {
    return new NextResponse(null, { status: 204 });
  }

  let stap: unknown;
  try {
    stap = ((await request.json()) as { stap?: unknown })?.stap;
  } catch {
    return new NextResponse(null, { status: 400 });
  }
  if (stap !== "geopend" && stap !== "begonnen" && stap !== "terug") {
    return new NextResponse(null, { status: 400 });
  }

  try {
    await telAfrekenstap(stap);
  } catch (fout) {
    // Een teller die hapert mag de bezoeker nooit raken.
    console.error("[afrekenteller] niet geteld:", fout);
  }
  return new NextResponse(null, { status: 204 });
}
