"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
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

/**
 * Na versturen verdwijnt het formulier: blijft de tekst met de knop staan,
 * dan is één klik genoeg om hetzelfde antwoord twee keer te sturen.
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
  const [staat, actie] = useActionState(beantwoord, LEEG);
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
  return (
    <form action={actie} className="space-y-3">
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
      <Fout staat={staat} />
      <Knop tekst="Versturen" bezig="Versturen…" />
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
