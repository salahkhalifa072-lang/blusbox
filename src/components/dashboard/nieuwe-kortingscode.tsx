"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import {
  maakKortingscode,
  type NieuweCodeStaat,
} from "@/app/dashboard/kortingscodes/acties";
import { BEVESTIG_VANAF_BP, normaliseerCode } from "@/lib/korting";
import { PRIJS_INCL_CENTEN, euro } from "@/lib/pricing";

/**
 * Een nieuwe kortingscode aanmaken.
 *
 * Wat de klant gaat betalen staat live onder het percentage, zodat een
 * typefout (50 in plaats van 5) opvalt vóór het opslaan. Vanaf 25% moet
 * het percentage bovendien expliciet worden aangevinkt; boven de 50% kan
 * het niet. De server controleert alles opnieuw.
 */

const veldKlasse =
  "mt-1.5 w-full rounded-[var(--radius-control)] border bg-kastwit px-3 py-2.5 text-base sm:text-sm";

function Opslaan() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="rounded-full bg-antraciet px-5 py-2.5 text-sm font-medium text-kastwit transition-opacity hover:opacity-85 disabled:opacity-60"
    >
      {pending ? "Bezig…" : "Code aanmaken"}
    </button>
  );
}

function Fout({ id, tekst }: { id: string; tekst?: string }) {
  return tekst ? (
    <p id={id} className="mt-1 text-xs text-blusrood-op-licht">
      {tekst}
    </p>
  ) : null;
}

export function NieuweKortingscode() {
  const [staat, actie] = useActionState<NieuweCodeStaat, FormData>(maakKortingscode, {
    fase: "leeg",
  });
  const [code, setCode] = useState("");
  const [percentage, setPercentage] = useState("");
  const [bevestigd, setBevestigd] = useState(false);
  const formulier = useRef<HTMLFormElement>(null);

  // Na het aanmaken leeg, klaar voor de volgende.
  useEffect(() => {
    if (staat.fase === "klaar") {
      formulier.current?.reset();
      setCode("");
      setPercentage("");
      setBevestigd(false);
    }
  }, [staat]);

  const fout = staat.fase === "fout" ? staat.velden : {};
  const getal = Number(percentage.trim().replace(",", "."));
  const bp = Number.isFinite(getal) ? Math.round(getal * 100) : 0;
  const voorbeeld =
    bp > 0 && bp <= 5000
      ? `Blusbox van ${euro(PRIJS_INCL_CENTEN)} voor ${euro(
          Math.max(0, PRIJS_INCL_CENTEN - Math.round((PRIJS_INCL_CENTEN * bp) / 10_000)),
        )}`
      : null;
  const genormaliseerd = normaliseerCode(code);

  return (
    <form ref={formulier} action={actie} className="space-y-5 p-4 sm:p-5">
      {staat.fase === "klaar" && (
        <p role="status" className="rounded-xl border border-railstaal/60 bg-kastwit-dim px-4 py-3 text-sm">
          {staat.melding}
        </p>
      )}
      {staat.fase === "fout" && staat.melding && (
        <p role="alert" className="text-sm text-blusrood-op-licht">
          {staat.melding}
        </p>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="nk-code" className="block text-sm font-medium">
            Code
          </label>
          <input
            id="nk-code"
            name="code"
            required
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={60}
            placeholder="KERST10"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            aria-invalid={fout.code ? true : undefined}
            aria-describedby="nk-code-uitleg nk-code-fout"
            className={`${veldKlasse} data uppercase ${fout.code ? "border-blusrood-op-licht" : "border-railstaal"}`}
          />
          <p id="nk-code-uitleg" className="mt-1 text-xs text-staal-tekst">
            {genormaliseerd && genormaliseerd !== code.toLowerCase()
              ? `Wordt opgeslagen als ${genormaliseerd.toUpperCase()}. Klanten mogen hem met of zonder spaties, streepjes en hoofdletters typen.`
              : "Hoofdletters, spaties en streepjes maken voor de klant niet uit."}
          </p>
          <Fout id="nk-code-fout" tekst={fout.code} />
        </div>

        <div>
          <label htmlFor="nk-percentage" className="block text-sm font-medium">
            Korting in procenten
          </label>
          <input
            id="nk-percentage"
            name="percentage"
            required
            inputMode="decimal"
            autoComplete="off"
            placeholder="10"
            value={percentage}
            onChange={(e) => {
              setPercentage(e.target.value);
              setBevestigd(false);
            }}
            aria-invalid={fout.percentage ? true : undefined}
            aria-describedby="nk-percentage-uitleg nk-percentage-fout"
            className={`${veldKlasse} data ${fout.percentage ? "border-blusrood-op-licht" : "border-railstaal"}`}
          />
          <p id="nk-percentage-uitleg" className="data mt-1 text-xs text-staal-tekst">
            {voorbeeld ?? "Hooguit 50%."}
          </p>
          <Fout id="nk-percentage-fout" tekst={fout.percentage} />
          {bp >= BEVESTIG_VANAF_BP && bp <= 5000 && (
            <label className="mt-2 flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                name="bevestigd"
                value="ja"
                checked={bevestigd}
                onChange={(e) => setBevestigd(e.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0 accent-antraciet"
              />
              Ja, {percentage.trim()}% korting klopt.
            </label>
          )}
        </div>

        <div>
          <label htmlFor="nk-tot" className="block text-sm font-medium">
            Geldig tot en met <span className="font-normal text-staal-tekst">(optioneel)</span>
          </label>
          <input
            id="nk-tot"
            name="geldigTot"
            type="date"
            aria-invalid={fout.geldigTot ? true : undefined}
            aria-describedby="nk-tot-fout"
            className={`${veldKlasse} ${fout.geldigTot ? "border-blusrood-op-licht" : "border-railstaal"}`}
          />
          <p className="mt-1 text-xs text-staal-tekst">Leeg: geen einddatum. Werkt tot middernacht.</p>
          <Fout id="nk-tot-fout" tekst={fout.geldigTot} />
        </div>

        <div>
          <label htmlFor="nk-max" className="block text-sm font-medium">
            Hoe vaak te gebruiken <span className="font-normal text-staal-tekst">(optioneel)</span>
          </label>
          <input
            id="nk-max"
            name="maxGebruik"
            inputMode="numeric"
            autoComplete="off"
            placeholder="onbeperkt"
            aria-invalid={fout.maxGebruik ? true : undefined}
            aria-describedby="nk-max-fout"
            className={`${veldKlasse} data ${fout.maxGebruik ? "border-blusrood-op-licht" : "border-railstaal"}`}
          />
          <p className="mt-1 text-xs text-staal-tekst">
            Telt bij elke bestelling, ook als de betaling daarna niet doorgaat.
          </p>
          <Fout id="nk-max-fout" tekst={fout.maxGebruik} />
        </div>
      </div>

      <div>
        <label htmlFor="nk-omschrijving" className="block text-sm font-medium">
          Notitie voor jezelf <span className="font-normal text-staal-tekst">(optioneel, klant ziet dit niet)</span>
        </label>
        <input
          id="nk-omschrijving"
          name="omschrijving"
          maxLength={120}
          autoComplete="off"
          placeholder="Bijvoorbeeld: flyer december, Facebook-actie"
          className={`${veldKlasse} border-railstaal`}
        />
      </div>

      <div className="flex flex-wrap items-center gap-4">
        <Opslaan />
        <p className="text-xs text-staal-tekst">
          De code staat meteen aan. Korting geldt op de Blusbox, niet op de rookmelder.
        </p>
      </div>
    </form>
  );
}
