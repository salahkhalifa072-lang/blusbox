"use client";

import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import {
  markeerGeleverd,
  markeerVerzonden,
  verwijderBestelling,
  type AfhandelStaat,
} from "./acties";

function Knop({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="data rounded-full border border-antraciet px-3 py-1 text-xs transition-colors hover:bg-antraciet hover:text-kastwit disabled:opacity-60"
    >
      {pending ? "Bezig…" : label}
    </button>
  );
}

/**
 * Een nooit-betaalde bestelling verwijderen, in twee stappen: eerst de
 * knop, dan het bestelnummer overtypen. Verwijderen is definitief, en een
 * verkeerde klik in een lange lijst is zo gemaakt.
 */
function Verwijderen({ ordernummer }: { ordernummer: string }) {
  const [open, setOpen] = useState(false);
  const [staat, actie] = useActionState<AfhandelStaat, FormData>(verwijderBestelling, {
    fase: "leeg",
  });

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="data text-xs text-blusrood-op-licht underline underline-offset-4 hover:text-antraciet"
      >
        Verwijderen
      </button>
    );
  }

  return (
    <form action={actie} className="space-y-1.5 rounded-xl border border-blusrood-op-licht/50 p-2.5">
      <input type="hidden" name="ordernummer" value={ordernummer} />
      <label htmlFor={`weg-${ordernummer}`} className="block text-xs leading-snug">
        Definitief verwijderen, niet terug te draaien. Typ{" "}
        <span className="data font-medium">{ordernummer}</span> over:
      </label>
      <input
        id={`weg-${ordernummer}`}
        name="bevestiging"
        autoComplete="off"
        className="data w-40 rounded-[var(--radius-control)] border border-railstaal bg-kastwit px-2 py-1 text-xs"
      />
      <div className="flex items-center gap-2">
        <Knop label="Verwijder definitief" />
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="data text-xs underline underline-offset-4"
        >
          Annuleren
        </button>
      </div>
      {staat.fase === "fout" ? (
        <p role="alert" className="text-xs text-blusrood-op-licht">
          {staat.melding}
        </p>
      ) : null}
    </form>
  );
}

/**
 * Afhandeling per bestelling.
 *
 * Het track-and-tracenummer is optioneel: niet elke zending heeft er een op
 * het moment dat iemand hier op de knop drukt, en dan is "verzonden zonder
 * nummer" beter dan "nog niet verzonden".
 */
export function Afhandelen({
  ordernummer,
  status,
  verzonden,
  geleverd,
  balieverkoop = false,
  magVerwijderen = false,
}: {
  ordernummer: string;
  status: string;
  verzonden: boolean;
  geleverd: boolean;
  /** Meegenomen aan de balie: er valt niets te verzenden of te bezorgen. */
  balieverkoop?: boolean;
  /** Alleen de admin, en alleen bij een bestelling die nooit betaald is. */
  magVerwijderen?: boolean;
}) {
  const [verzendStaat, verzendActie] = useActionState<AfhandelStaat, FormData>(
    markeerVerzonden,
    { fase: "leeg" },
  );
  const [bezorgStaat, bezorgActie] = useActionState<AfhandelStaat, FormData>(
    markeerGeleverd,
    { fase: "leeg" },
  );

  const staat =
    verzendStaat.fase !== "leeg" ? verzendStaat : bezorgStaat;

  if (status === "nieuw" || status === "geannuleerd") {
    return (
      <div className="space-y-1.5">
        <span className="data block text-xs text-staal-tekst">
          {status === "nieuw" ? "wacht op betaling" : "niet betaald"}
        </span>
        {magVerwijderen && !verzonden && !geleverd ? <Verwijderen ordernummer={ordernummer} /> : null}
      </div>
    );
  }

  if (balieverkoop) {
    return (
      <span className="data text-xs text-staal-tekst">balieverkoop · meegenomen</span>
    );
  }

  return (
    <div className="space-y-1.5">
      {!verzonden ? (
        <form action={verzendActie} className="flex flex-wrap items-center gap-1.5">
          <input type="hidden" name="ordernummer" value={ordernummer} />
          <label className="sr-only" htmlFor={`tt-${ordernummer}`}>
            Zendingnummer voor {ordernummer}
          </label>
          <input
            id={`tt-${ordernummer}`}
            name="trackAndTrace"
            placeholder="zendingnr."
            className="data w-28 rounded-[var(--radius-control)] border border-railstaal bg-kastwit px-2 py-1 text-xs"
          />
          <Knop label="Verzonden" />
          <details className="w-full text-xs">
            <summary className="data cursor-pointer text-staal-tekst">achteraf bijwerken</summary>
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-1">
                <input type="checkbox" name="zonderMail" />
                geen mail aan klant
              </label>
              <label className="flex items-center gap-1">
                verzonden op
                <input
                  type="date"
                  name="verzondenOp"
                  className="data rounded-[var(--radius-control)] border border-railstaal bg-kastwit px-1.5 py-0.5 text-xs"
                />
              </label>
            </div>
          </details>
        </form>
      ) : !geleverd ? (
        <form action={bezorgActie}>
          <input type="hidden" name="ordernummer" value={ordernummer} />
          <Knop label="Geleverd" />
        </form>
      ) : (
        <span className="data text-xs text-staal-tekst">afgehandeld</span>
      )}

      {staat.fase === "fout" ? (
        <p role="alert" className="text-xs text-blusrood-op-licht">
          {staat.melding}
        </p>
      ) : null}
      {staat.fase === "klaar" ? (
        <p role="status" className="text-xs text-staal-tekst">
          {staat.melding}
        </p>
      ) : null}
    </div>
  );
}
