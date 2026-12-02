"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { maakWebshopFactuur, mailWebshopFactuur, type AfhandelStaat } from "./acties";

/**
 * Btw-factuur bij een bestelling.
 *
 * Zonder factuur: één knop om hem te maken. Met factuur: de pdf om te
 * bekijken of te downloaden, en bij een webshopbestelling een knop om hem
 * naar de klant te mailen. Balie- en deurfacturen worden al automatisch
 * verstuurd, dus daar alleen de pdf.
 *
 * Na het mailen verdwijnt de knop: één klik te veel is een tweede
 * factuurmail in de inbox van de klant.
 */

function Knop({ tekst, bezig, vol }: { tekst: string; bezig: string; vol?: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className={`data whitespace-nowrap rounded-full px-3 py-1 text-xs transition-colors disabled:opacity-60 ${
        vol
          ? "bg-antraciet text-kastwit hover:opacity-85"
          : "border border-antraciet hover:bg-antraciet hover:text-kastwit"
      }`}
    >
      {pending ? bezig : tekst}
    </button>
  );
}

function Fout({ staat }: { staat: AfhandelStaat }) {
  return staat.fase === "fout" ? (
    <p role="alert" className="mt-1 max-w-[14rem] text-xs text-blusrood-op-licht">
      {staat.melding}
    </p>
  ) : null;
}

export function Factuur({
  ordernummer,
  factuurnummer,
  webshop,
  betaald,
}: {
  ordernummer: string;
  factuurnummer: string | null;
  webshop: boolean;
  betaald: boolean;
}) {
  const [maakStaat, maak] = useActionState<AfhandelStaat, FormData>(maakWebshopFactuur, {
    fase: "leeg",
  });
  const [mailStaat, mail] = useActionState<AfhandelStaat, FormData>(mailWebshopFactuur, {
    fase: "leeg",
  });

  if (!factuurnummer) {
    if (!webshop || !betaald) {
      return <span className="data text-xs text-staal-tekst">—</span>;
    }
    return (
      <form action={maak}>
        <input type="hidden" name="ordernummer" value={ordernummer} />
        <Knop tekst="Btw-factuur maken" bezig="Bezig…" />
        <Fout staat={maakStaat} />
      </form>
    );
  }

  return (
    <div className="space-y-1.5">
      <a
        href={`/dashboard/facturen/${factuurnummer}/pdf`}
        target="_blank"
        rel="noopener"
        className="data block whitespace-nowrap text-xs underline underline-offset-4"
      >
        {factuurnummer} (pdf)
      </a>
      {webshop ? (
        mailStaat.fase === "klaar" ? (
          <p role="status" className="data text-xs text-staal-tekst">
            {mailStaat.melding}
          </p>
        ) : (
          <form action={mail}>
            <input type="hidden" name="factuurnummer" value={factuurnummer} />
            <Knop tekst="Mailen naar klant" bezig="Versturen…" vol />
            <Fout staat={mailStaat} />
          </form>
        )
      ) : null}
    </div>
  );
}
