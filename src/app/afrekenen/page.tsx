import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/site/page-header";
import { SiteFooter } from "@/components/site/footer";
import { leesWagen } from "@/lib/winkelwagen-cookie";
import { berekenWagen, regelKortingBp } from "@/lib/winkelwagen";
import { naKorting } from "@/lib/korting";
import { euro, verzendwaarde } from "@/lib/pricing";
import { stripeBeschikbaar, stripeTestmodus } from "@/lib/stripe";
import { AfrekenFormulier } from "./formulier";
import { Kortingsveld } from "@/components/winkel/kortingsveld";
import { Samenvatting } from "@/components/winkel/samenvatting";
import { Bestelregel } from "@/components/winkel/bestelregel";
import { SnelAfrekenen } from "@/components/winkel/snel-afrekenen";
import { ROOKMELDER_SLUG } from "@/lib/catalogus";
import { verwijder, voegToe } from "@/lib/winkelwagen";
import { AfrekenpaginaGeteld } from "@/components/meting/afrekenteller";
import { BovenaanBeginnen } from "@/components/site/bovenaan-beginnen";
import { leesKortingscode } from "@/lib/kortingscode-cookie";
import { beoordeelInvoer } from "@/db/korting";
import { AfrekenenGestart } from "@/components/meting/trechter";
import { trechterStap } from "@/lib/trechter-server";

export const metadata: Metadata = {
  title: "Afrekenen",
  robots: { index: false },
};

export default async function AfrekenenPage() {
  const wagen = await leesWagen();

  /*
   * De code elke keer opnieuw beoordelen en niet vertrouwen op wat er in
   * de cookie staat. Een code die inmiddels is uitgezet of op is, moet
   * hier vandaag al vervallen — ook bij iemand die hem gisteren invoerde
   * en de pagina open liet staan.
   */
  const bewaardeCode = await leesKortingscode();
  const oordeel = bewaardeCode ? await beoordeelInvoer(bewaardeCode) : null;
  const korting = oordeel?.geldig
    ? { code: oordeel.code, percentageBp: oordeel.percentageBp }
    : null;

  const overzicht = berekenWagen(wagen, {
    landcode: "NL",
    isZakelijk: false,
    btwIdGevalideerd: false,
    korting,
  });

  // Nothing to pay for — send them back rather than showing an empty form.
  if (overzicht.leeg) redirect("/winkelwagen");

  /*
   * Wat het totaal wordt met en zonder rookmelder, vooraf uitgerekend.
   *
   * Het vinkje staat in het formulier, vlak boven de betaalknop. Met beide
   * bedragen bij de hand kan de knop het nieuwe totaal tonen op het moment
   * van aanvinken, zonder op de server te wachten. De server rekent het
   * daarna zelf nog eens uit; dit is alleen wat er intussen op de knop
   * staat.
   */
  const instellingen = {
    landcode: "NL",
    isZakelijk: false,
    btwIdGevalideerd: false,
    korting,
  } as const;
  const wagenZonder = verwijder(wagen, ROOKMELDER_SLUG);
  const totaalZonder = berekenWagen(wagenZonder, instellingen).totalen.totaalInclBtwCenten;
  const totaalMet = berekenWagen(voegToe(wagenZonder, ROOKMELDER_SLUG, 1), instellingen).totalen
    .totaalInclBtwCenten;
  const rookmelderAan = wagen.regels.some((r) => r.slug === ROOKMELDER_SLUG);

  // Modules eerst: de Blusbox is waar de klant voor kwam.
  const regels = [...overzicht.regels].sort(
    (a, b) => Number(b.item.isModule) - Number(a.item.isModule),
  );

  return (
    <>
      <AfrekenenGestart {...trechterStap(overzicht)} />
      <AfrekenpaginaGeteld />
      <BovenaanBeginnen />
      <PageHeader
        eyebrow="afrekenen"
        title="Bestelling afronden"
        lead="Gast bestellen kan gewoon; een account is niet nodig. Verzending is altijd gratis."
        compact
        zonderBestelknop
      />
      <main className="mx-auto max-w-5xl px-4 py-5 sm:px-6 sm:py-16">
        {!stripeBeschikbaar() ? (
          <div
            role="note"
            className="mb-10 rounded-2xl border border-signaal bg-signaal/15 p-5"
          >
            <p className="data text-xs uppercase tracking-widest">
              Betalen nog niet actief
            </p>
            <p className="mt-2 text-sm leading-relaxed">
              De betaalkoppeling is nog niet ingesteld. Je bestelling wordt wel
              vastgelegd en je krijgt een bestelnummer, maar afrekenen kan pas
              zodra de koppeling live staat.
            </p>
          </div>
        ) : stripeTestmodus() ? (
          <div
            role="note"
            className="mb-5 rounded-2xl border border-signaal bg-signaal/15 px-4 py-3 sm:mb-10 sm:p-5"
          >
            <p className="data text-xs uppercase tracking-widest">Testmodus</p>
            <p className="mt-2 text-sm">
              Er wordt geen echt geld afgeschreven. Gebruik de iDEAL-testbank op de betaalpagina.
            </p>
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-7 lg:grid-cols-[1.3fr_1fr] lg:gap-12">
          <AfrekenFormulier
            bedrag={euro(overzicht.totalen.totaalInclBtwCenten)}
            bedragAnders={euro(rookmelderAan ? totaalZonder : totaalMet)}
            rookmelderAan={rookmelderAan}
            rookmelderPlus={euro(totaalMet - totaalZonder)}
          />

          {/* Op mobiel bovenaan, als één regel: wie afrekent wil zien wát hij
              betaalt, maar het formulier hoort in het eerste scherm te
              beginnen. Snel afrekenen staat er direct onder. */}
          <aside className="order-first h-fit rounded-2xl border border-railstaal/50 p-4 sm:p-6 lg:order-none lg:sticky lg:top-32">
            <Samenvatting
              kort={regels.map((r) => `${r.aantal} × ${r.item.korteNaam}`).join(", ")}
              totaal={euro(overzicht.totalen.totaalInclBtwCenten)}
              vast={stripeBeschikbaar() ? <SnelAfrekenen /> : null}
              staart={
                <>
                  <p className="data mt-5 text-xs leading-relaxed text-staal-tekst">
                    Verzending is gratis. Besteld op een werkdag vóór 16:00, dan
                    gaat je pakket dezelfde dag de deur uit.
                  </p>

                  <Link
                    href="/winkelwagen"
                    className="data mt-4 inline-block text-xs underline underline-offset-4"
                  >
                    Winkelwagen aanpassen
                  </Link>
                </>
              }
            >
              {/* De Blusbox krijgt de grote weergave; meeverkochte
                  artikelen eronder. */}
              <ul className="mt-5 space-y-5">
                {regels.map((r) => {
                  const stuk = naKorting(
                    r.item.prijsInclBtwCenten ?? r.item.prijsExclBtwCenten,
                    regelKortingBp(r.item, korting?.percentageBp ?? 0),
                  );
                  return (
                    <Bestelregel
                      key={r.item.slug}
                      slug={r.item.slug}
                      naam={r.item.naam}
                      foto={r.item.foto}
                      aantal={r.aantal}
                      stukprijs={euro(stuk)}
                      regelprijs={euro(stuk * r.aantal)}
                      groot={r.item.isModule}
                    />
                  );
                })}
              </ul>

              <dl className="hairline-t mt-5 space-y-2 pt-4 text-sm">
                <div className="flex justify-between">
                  <dt className="text-staal-tekst">Subtotaal excl. btw</dt>
                  <dd className="data">
                    {euro(overzicht.totalen.subtotaalExclBtwCenten)}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-staal-tekst">Btw</dt>
                  <dd className="data">
                    {euro(overzicht.totalen.btwBedragCenten)}
                  </dd>
                </div>
                {overzicht.korting && (
                  <div className="flex justify-between">
                    <dt className="text-staal-tekst">
                      Korting{" "}
                      <span className="data uppercase">
                        {overzicht.korting.code}
                      </span>
                    </dt>
                    <dd className="data text-blusrood-op-licht">
                      −{euro(overzicht.korting.bedragCenten)}
                    </dd>
                  </div>
                )}
                <div className="flex justify-between">
                  <dt className="text-staal-tekst">Verzending</dt>
                  <dd className="data">
                    <span className="text-staal-tekst line-through">
                      {verzendwaarde}
                    </span>{" "}
                    gratis
                  </dd>
                </div>
                <div className="hairline-t flex justify-between pt-3">
                  <dt className="font-medium">Totaal incl. btw</dt>
                  <dd className="data text-lg">
                    {euro(overzicht.totalen.totaalInclBtwCenten)}
                  </dd>
                </div>
              </dl>

              <Kortingsveld toegepast={korting} />
            </Samenvatting>
          </aside>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
