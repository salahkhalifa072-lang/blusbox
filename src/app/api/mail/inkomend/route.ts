import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { alleenNieuweTekst, handtekeningKlopt, leesInkomendeMail } from "@/lib/inkomende-mail";
import {
  berichtBestaatAl,
  gesprekVanAfzender,
  isBekendeKlant,
  legKlantreactieVast,
  slaContactberichtOp,
} from "@/db/contact";

/**
 * Inkomende mail van info@blusbox.nl, via MailerSend inbound routing.
 *
 * Wat ermee gebeurt:
 * - afzender heeft al een gesprek in Berichten: de mail komt daar als
 *   reactie van de klant onder, en het gesprek gaat weer open;
 * - afzender heeft geen gesprek maar wel ooit besteld: er komt een nieuw
 *   bericht (dit vangt antwoorden op berichten vanuit Bestellingen);
 * - alle andere mail wordt genegeerd. Die blijft gewoon in de mailbox.
 *
 * De handtekening is de beveiliging: zonder geheim (MAILERSEND_INBOUND_SECRET)
 * neemt deze route niets aan. Antwoord 200 op alles wat bewust genegeerd
 * wordt, anders blijft MailerSend het drie dagen opnieuw proberen.
 */
export async function POST(request: Request) {
  const body = await request.text();

  // MailerSend stuurt bij het opslaan van de route een testaanroep, en
  // slaat alleen op als die slaagt. Die aanroep doet hier niets, dus mag
  // hij ook slagen vóór het geheim in Vercel staat (dat geheim krijg je
  // pas na het opslaan).
  if (/^\s*\{\s*"type"\s*:\s*"webhook\.test"/.test(body)) {
    return NextResponse.json({ ok: true, test: true });
  }

  const geheim = process.env.MAILERSEND_INBOUND_SECRET ?? "";
  if (!geheim) return NextResponse.json({ ok: false, reden: "niet ingesteld" }, { status: 503 });

  if (!handtekeningKlopt(body, request.headers.get("signature"), geheim)) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(body);
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  const mail = leesInkomendeMail(payload);
  if (!mail) return NextResponse.json({ ok: true, genegeerd: "geen inkomend bericht" });

  // Eigen post (bijvoorbeeld een kopie of een bounce via ons domein) nooit
  // als klantreactie opnemen: dat zou een lus kunnen worden.
  if (mail.van.endsWith("@blusbox.nl")) {
    return NextResponse.json({ ok: true, genegeerd: "eigen domein" });
  }

  const tekst = alleenNieuweTekst(mail.tekst).slice(0, 10000);
  const gesprek = await gesprekVanAfzender(mail.van);

  if (gesprek) {
    await legKlantreactieVast({
      berichtId: gesprek,
      onderwerp: mail.onderwerp.slice(0, 200),
      tekst,
      van: mail.van,
      ontvangenOp: mail.ontvangenOp,
      externId: mail.id,
    });
  } else if (await isBekendeKlant(mail.van)) {
    if (await berichtBestaatAl(mail.van, mail.ontvangenOp)) {
      return NextResponse.json({ ok: true, genegeerd: "al ontvangen" });
    }
    await slaContactberichtOp({
      naam: mail.naam || mail.van,
      email: mail.van,
      onderwerp: mail.onderwerp.slice(0, 200),
      bericht: tekst,
      bron: "mail",
      ontvangenOp: mail.ontvangenOp,
    });
  } else {
    return NextResponse.json({ ok: true, genegeerd: "onbekende afzender" });
  }

  revalidatePath("/dashboard/berichten");
  return NextResponse.json({ ok: true });
}
