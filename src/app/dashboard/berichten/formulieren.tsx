"use client";

import { startTransition, useActionState, useEffect, useRef, useState, type FormEvent } from "react";
import { useFormStatus } from "react-dom";
import {
  BIJLAGE_STUK_BYTES,
  BIJLAGEN_ACCEPT,
  BIJLAGEN_MAX_AANTAL,
  BIJLAGEN_MAX_BYTES,
  aantalStukken,
  leesbareGrootte,
} from "@/lib/bijlagen";
import { startBijlage, stuurBijlageStuk } from "./bijlage-acties";
import { beantwoord, voegReactieToe, voegToe, type AntwoordStaat } from "./acties";

const LEEG: AntwoordStaat = { fase: "leeg" };
const waarde = (s: AntwoordStaat, naam: string, standaard = "") =>
  s.fase === "fout" ? (s.waarden?.[naam] ?? standaard) : standaard;
const veld =
  "w-full rounded-[var(--radius-control)] border border-railstaal bg-kastwit px-3 py-2.5 text-sm";

function Knop({ tekst, bezig }: { tekst: string; bezig: string }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="rounded-full bg-antraciet px-5 py-2.5 text-sm text-kastwit transition-opacity hover:opacity-85 disabled:opacity-60"
    >
      {pending ? bezig : tekst}
    </button>
  );
}

function Fout({ staat }: { staat: AntwoordStaat }) {
  if (staat.fase !== "fout") return null;
  return (
    <p role="alert" className="text-sm text-blusrood-op-licht">
      {staat.melding}
    </p>
  );
}

/** Wat de browser al kan zeggen, zodat je niet hoeft te wachten op een upload die toch geweigerd wordt. De server controleert alles opnieuw. */
function bijlagenProbleem(bestanden: File[]): string | null {
  if (bestanden.length > BIJLAGEN_MAX_AANTAL) return `Maximaal ${BIJLAGEN_MAX_AANTAL} bijlagen per antwoord.`;
  const fout = bestanden.find((b) => !/\.(pdf|jpe?g|png)$/i.test(b.name));
  if (fout) return `"${fout.name}" is geen PDF, JPG of PNG.`;
  const leeg = bestanden.find((b) => b.size === 0);
  if (leeg) return `"${leeg.name}" is leeg.`;
  const totaal = bestanden.reduce((s, b) => s + b.size, 0);
  if (totaal > BIJLAGEN_MAX_BYTES) {
    return `Samen ${leesbareGrootte(totaal)}; maximaal ${leesbareGrootte(BIJLAGEN_MAX_BYTES)}.`;
  }
  return null;
}

/**
 * Na versturen verdwijnt het formulier: blijft de tekst met de knop staan,
 * dan is één klik genoeg om hetzelfde antwoord twee keer te sturen.
 *
 * Het formulier wordt zelf verstuurd in plaats van via `action`: React
 * leegt een formulier na elke actie, en bij een fout zou je dan ook alle
 * gekozen bijlagen opnieuw moeten zoeken.
 *
 * Bijlagen gaan eerst in stukken naar de server (Vercel neemt per verzoek
 * maximaal 4,5 MB aan), daarna gaat het antwoord met alleen de id's. Wat
 * al geüpload is, wordt bij opnieuw proberen niet nog eens gestuurd.
 */
export function Antwoordformulier({
  id,
  email,
  onderwerp,
  automatisch,
}: {
  id: string;
  email: string;
  onderwerp: string;
  /** Staat de koppeling met de mailbox aan, dan komen reacties vanzelf hier. */
  automatisch: boolean;
}) {
  const [staat, actie, versturen] = useActionState(beantwoord, LEEG);
  const [bestanden, zetBestanden] = useState<File[]>([]);
  const [voortgang, zetVoortgang] = useState<number | null>(null);
  const [uploadFout, zetUploadFout] = useState<string | null>(null);
  const geupload = useRef(new Map<File, string>());
  const kiezer = useRef<HTMLInputElement>(null);
  const probleem = bijlagenProbleem(bestanden);
  const totaal = bestanden.reduce((s, b) => s + b.size, 0);
  const bezig = versturen || voortgang !== null;

  // Zegt de server dat de uploads weg zijn, dan de volgende keer opnieuw.
  useEffect(() => {
    if (staat.fase === "fout" && staat.opnieuwUploaden) geupload.current.clear();
  }, [staat]);

  if (staat.fase === "klaar") {
    return (
      <p role="status" className="rounded-xl border border-antraciet/20 bg-kastwit-dim px-4 py-3 text-sm">
        {staat.melding}{" "}
        {automatisch
          ? "Reageert de klant, dan verschijnt dat hier in het gesprek en staat het weer bij Open."
          : "Reageert de klant, dan komt dat in je mailbox van info@blusbox.nl; zet het hier met \u201cReactie van klant toevoegen\u201d."}
      </p>
    );
  }

  function voegBestandenToe(lijst: FileList | null) {
    if (!lijst?.length) return;
    const nieuw = Array.from(lijst);
    // Hetzelfde bestand twee keer kiezen voegt het niet dubbel toe.
    zetBestanden((oud) => [
      ...oud,
      ...nieuw.filter((n) => !oud.some((o) => o.name === n.name && o.size === n.size && o.lastModified === n.lastModified)),
    ]);
    if (kiezer.current) kiezer.current.value = "";
  }

  async function upload(bestand: File, klaar: () => void): Promise<string> {
    const al = geupload.current.get(bestand);
    if (al) {
      for (let i = 0; i < aantalStukken(bestand.size); i++) klaar();
      return al;
    }
    const start = await startBijlage(bestand.name, bestand.size);
    if (!start.ok) throw new Error(start.melding);
    for (let i = 0; i < aantalStukken(bestand.size); i++) {
      const stuk = new FormData();
      stuk.set("id", start.id);
      stuk.set("volgnummer", String(i));
      stuk.set("stuk", bestand.slice(i * BIJLAGE_STUK_BYTES, (i + 1) * BIJLAGE_STUK_BYTES), "stuk");
      const r = await stuurBijlageStuk(stuk);
      if (!r.ok) throw new Error(`${bestand.name}: ${r.melding}`);
      klaar();
    }
    geupload.current.set(bestand, start.id);
    return start.id;
  }

  async function verstuur(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (bezig || probleem) return;
    const formData = new FormData(e.currentTarget);
    zetUploadFout(null);
    const ids: string[] = [];
    if (bestanden.length) {
      const alle = bestanden.reduce((s, b) => s + aantalStukken(b.size), 0);
      let gedaan = 0;
      zetVoortgang(0);
      try {
        for (const b of bestanden) {
          ids.push(await upload(b, () => zetVoortgang(Math.round((++gedaan / alle) * 100))));
        }
      } catch (fout) {
        zetUploadFout(fout instanceof Error && fout.message ? fout.message : "Uploaden mislukt. Probeer het opnieuw.");
        zetVoortgang(null);
        return;
      }
      zetVoortgang(null);
    }
    for (const id of ids) formData.append("bijlageIds", id);
    startTransition(() => actie(formData));
  }

  return (
    <form onSubmit={verstuur} className="space-y-3">
      <input type="hidden" name="id" value={id} />
      <p className="data text-xs text-staal-tekst">
        Aan {email} · vanaf info@blusbox.nl · het laatste bericht van de klant staat eronder
      </p>
      <label htmlFor="onderwerp" className="sr-only">Onderwerp</label>
      <input id="onderwerp" name="onderwerp" required defaultValue={waarde(staat, "onderwerp", `Re: ${onderwerp}`)} className={veld} />
      <label htmlFor="tekst" className="sr-only">Antwoord</label>
      <textarea
        id="tekst"
        name="tekst"
        required
        rows={10}
        defaultValue={waarde(staat, "tekst")}
        placeholder="Typ hier je antwoord. Een lege regel begint een nieuwe alinea."
        className={veld}
      />

      <div className="rounded-xl border border-dashed border-railstaal px-4 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <label className="cursor-pointer rounded-full border border-antraciet/30 px-4 py-2 text-xs hover:bg-antraciet hover:text-kastwit">
            Document bijvoegen
            <input
              ref={kiezer}
              type="file"
              multiple
              accept={BIJLAGEN_ACCEPT}
              onChange={(e) => voegBestandenToe(e.currentTarget.files)}
              disabled={bezig}
              className="sr-only"
            />
          </label>
          <span className="data text-xs text-staal-tekst">
            PDF, JPG of PNG · max. {BIJLAGEN_MAX_AANTAL} · samen max. {leesbareGrootte(BIJLAGEN_MAX_BYTES)}
          </span>
        </div>
        {bestanden.length > 0 ? (
          <ul className="mt-3 space-y-1.5">
            {bestanden.map((b, i) => (
              <li key={`${b.name}-${b.size}-${b.lastModified}`} className="flex items-center justify-between gap-3 text-sm">
                <span className="min-w-0 truncate">
                  {b.name} <span className="data text-xs text-staal-tekst">· {leesbareGrootte(b.size)}</span>
                </span>
                <button
                  type="button"
                  onClick={() => zetBestanden((oud) => oud.filter((_, j) => j !== i))}
                  disabled={bezig}
                  className="shrink-0 text-xs text-staal-tekst underline underline-offset-4 hover:text-antraciet"
                  aria-label={`${b.name} weghalen`}
                >
                  Weghalen
                </button>
              </li>
            ))}
            {bestanden.length > 1 ? (
              <li className="data text-xs text-staal-tekst">Samen {leesbareGrootte(totaal)}</li>
            ) : null}
          </ul>
        ) : null}
        {probleem || uploadFout ? (
          <p role="alert" className="mt-2 text-sm text-blusrood-op-licht">{probleem ?? uploadFout}</p>
        ) : null}
      </div>

      <Fout staat={staat} />
      <button
        type="submit"
        disabled={bezig || Boolean(probleem)}
        className="rounded-full bg-antraciet px-5 py-2.5 text-sm text-kastwit transition-opacity hover:opacity-85 disabled:opacity-60"
      >
        {voortgang !== null
          ? `Bijlagen uploaden… ${voortgang}%`
          : versturen
            ? bestanden.length
              ? "Versturen met bijlagen…"
              : "Versturen…"
            : "Versturen"}
      </button>
    </form>
  );
}

/**
 * Een reactie van de klant uit de mailbox in het gesprek plakken. Dicht
 * zolang het niet nodig is: met de automatische koppeling komt dit vanzelf.
 */
export function Reactieformulier({ id }: { id: string }) {
  const [staat, actie] = useActionState(voegReactieToe, LEEG);
  return (
    <details className="rounded-xl border border-railstaal/50 bg-kastwit px-4 py-3" open={staat.fase === "fout"}>
      <summary className="cursor-pointer text-sm">Reactie van klant toevoegen</summary>
      <form action={actie} className="mt-3 space-y-3">
        <input type="hidden" name="id" value={id} />
        <label className="block text-sm">
          Reactie van de klant
          <textarea
            name="tekst"
            required
            rows={6}
            defaultValue={waarde(staat, "tekst")}
            placeholder="Plak hier wat de klant terugschreef."
            className={`${veld} mt-1.5`}
          />
        </label>
        <label className="block text-sm">
          Ontvangen op <span className="text-staal-tekst">(leeg = nu)</span>
          <input name="datum" type="datetime-local" defaultValue={waarde(staat, "datum")} className={`${veld} mt-1.5 max-w-xs`} />
        </label>
        <Fout staat={staat} />
        {staat.fase === "klaar" ? (
          <p role="status" className="text-sm text-staal-tekst">{staat.melding}</p>
        ) : null}
        <Knop tekst="Toevoegen aan gesprek" bezig="Toevoegen…" />
      </form>
    </details>
  );
}

export function Toevoegformulier() {
  const [staat, actie] = useActionState(voegToe, LEEG);
  return (
    <form action={actie} className="max-w-xl space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-sm">
          Naam
          <input name="naam" defaultValue={waarde(staat, "naam")} required className={`${veld} mt-1.5`} />
        </label>
        <label className="block text-sm">
          E-mailadres
          <input name="email" defaultValue={waarde(staat, "email")} type="email" required className={`${veld} mt-1.5`} />
        </label>
        <label className="block text-sm">
          Onderwerp
          <input name="onderwerp" defaultValue={waarde(staat, "onderwerp")} placeholder="Vraag over het product" className={`${veld} mt-1.5`} />
        </label>
        <label className="block text-sm">
          Ontvangen op
          <input name="datum" defaultValue={waarde(staat, "datum")} type="datetime-local" className={`${veld} mt-1.5`} />
        </label>
      </div>
      <label className="block text-sm">
        Bericht
        <textarea name="bericht" defaultValue={waarde(staat, "bericht")} required rows={8} placeholder="Plak hier het bericht van de klant." className={`${veld} mt-1.5`} />
      </label>
      <Fout staat={staat} />
      <Knop tekst="Toevoegen" bezig="Toevoegen…" />
    </form>
  );
}
