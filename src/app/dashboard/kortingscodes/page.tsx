import type { Metadata } from "next";
import { Cel, Leeg, Paneel, Rij, Tabel, Tegel } from "@/components/dashboard/ui";
import { alleCodes } from "@/db/korting";
import { toonPercentage } from "@/lib/korting";
import { formatteerNl } from "@/lib/levensduur";
import { ActiefKnop } from "@/components/dashboard/kortingscode-knop";
import { NieuweKortingscode } from "@/components/dashboard/nieuwe-kortingscode";
import { vereisDashboard } from "@/lib/sessie";
import { magKortingscodesMaken } from "@/lib/rollen";

export const metadata: Metadata = {
  title: "Kortingscodes",
  robots: { index: false },
};

export const dynamic = "force-dynamic";

/** Zelfde notatie als op de andere beheerpagina's. */
const datum = (d: Date | null) =>
  d ? formatteerNl(d.toISOString().slice(0, 10)) : "geen einddatum";

/**
 * Beheer van de kortingscodes: aanmaken (alleen de admin) en aan- of
 * uitzetten.
 *
 * Verwijderen kan niet: een verwijderde code laat bestellingen achter met
 * een korting die nergens meer op terug te voeren is. Uitzetten volstaat.
 */
export default async function KortingscodesPagina() {
  const [actor, codes] = await Promise.all([vereisDashboard(), alleCodes()]);

  const actief = codes.filter((c) => c.actief);
  const ingewisseld = codes.reduce((som, c) => som + c.aantalGebruikt, 0);

  return (
    <div className="space-y-10">
      <div>
        <h1 className="font-display text-2xl max-lg:sr-only sm:text-3xl">Kortingscodes</h1>
        <p className="mt-2 max-w-prose text-sm text-staal-tekst">
          De korting gaat op de stukprijs, vóór de btw. Daardoor loopt hij mee
          in het bedrag dat Stripe int, op de factuur en in de grondslag van de
          affiliatecommissie — een partner verdient dus over wat er
          binnenkomt, niet over de winkelprijs.
        </p>
      </div>

      <div className="grid grid-cols-3 gap-3 sm:gap-4">
        <Tegel label="Codes" waarde={String(codes.length)} />
        <Tegel label="Actief" waarde={String(actief.length)} />
        <Tegel label="Keer ingewisseld" waarde={String(ingewisseld)} />
      </div>

      {magKortingscodesMaken(actor.rol) && (
        <Paneel titel="Nieuwe code">
          <NieuweKortingscode />
        </Paneel>
      )}

      <Paneel titel="Alle codes">
        {codes.length === 0 ? (
          <Leeg tekst="Er zijn nog geen kortingscodes." />
        ) : (
          <Tabel
            koppen={[
              "Code",
              "Korting",
              "Geldig tot",
              "Gebruikt",
              "Status",
              "Actie",
            ]}
          >
            {codes.map((c) => (
              <Rij key={c.id}>
                <Cel mono>
                  {c.code.toUpperCase()}
                  {c.omschrijving && (
                    <span className="block font-sans text-xs normal-case text-staal-tekst">
                      {c.omschrijving}
                    </span>
                  )}
                </Cel>
                <Cel mono>{toonPercentage(c.percentageBp)}</Cel>
                <Cel mono>
                  {datum(c.geldigTot)}
                </Cel>
                <Cel mono>
                  {c.aantalGebruikt}
                  {c.maxGebruik !== null && ` / ${c.maxGebruik}`}
                </Cel>
                <Cel mono>{c.actief ? "actief" : "uit"}</Cel>
                <Cel>
                  <ActiefKnop code={c.code} actief={c.actief} />
                </Cel>
              </Rij>
            ))}
          </Tabel>
        )}
      </Paneel>
    </div>
  );
}
