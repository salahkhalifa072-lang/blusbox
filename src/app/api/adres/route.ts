import { NextResponse } from "next/server";
import { zoekAdres, zoekHuisnummer, zoekPostcode } from "@/lib/adres-opzoeken";

/**
 * Straat en plaats bij postcode en huisnummer, voor het afrekenformulier.
 *
 * Via onze eigen server en niet rechtstreeks vanuit de browser naar PDOK:
 * zo krijgt PDOK alleen een postcode en een huisnummer te zien, en niet
 * het IP-adres van de klant erbij.
 *
 * POST en niet GET: een adres hoort niet in een URL, want die belandt in
 * serverlogs.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NIETS = { gevonden: false as const };

export async function POST(request: Request) {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") {
    return NextResponse.json(NIETS, { status: 403 });
  }

  let invoer: { postcode?: unknown; huisnummer?: unknown };
  try {
    invoer = (await request.json()) as typeof invoer;
  } catch {
    return NextResponse.json(NIETS, { status: 400 });
  }

  const postcode = typeof invoer.postcode === "string" ? zoekPostcode(invoer.postcode) : null;
  const huisnummer =
    typeof invoer.huisnummer === "string" ? zoekHuisnummer(invoer.huisnummer) : null;
  if (!postcode || !huisnummer) {
    return NextResponse.json(NIETS, { status: 400 });
  }

  const adres = await zoekAdres(postcode, huisnummer);
  return NextResponse.json(adres ? { gevonden: true, ...adres } : NIETS, {
    headers: { "Cache-Control": "no-store" },
  });
}
