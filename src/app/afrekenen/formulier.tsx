"use client";

import {
  useActionState,
  useEffect,
  useMemo,
  useOptimistic,
  useRef,
  useState,
  useTransition,
} from "react";
import { useFormStatus } from "react-dom";
import { rekenAf, type AfrekenFout } from "./acties";
import { zetRookmelder } from "./rookmelder-acties";
import { LANDKEUZE } from "@/lib/verzending";
import { zoekHuisnummer, zoekPostcode } from "@/lib/adres-opzoeken";
import { telEenmaal } from "@/lib/afrekenteller";
import { meldToevoeging } from "@/lib/trechter";
import { RookmelderVenster } from "@/components/winkel/rookmelderaanbod";
import { WAGEN_GEWIJZIGD } from "@/components/site/wagen-badge";

function Verzendknop({ bedrag }: { bedrag: string }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="w-full rounded-full bg-blusrood-vlak px-7 py-4 text-base font-medium text-kastwit transition-colors hover:bg-[#9e1b18] disabled:opacity-60 sm:text-sm"
    >
      {pending ? "Bezig…" : `Betalen — ${bedrag}`}
    </button>
  );
}

function Veld({
  naam,
  label,
  fout,
  ...rest
}: {
  naam: string;
  label: string;
  fout?: string;
} & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div>
      <label htmlFor={naam} className="block text-sm font-medium">
        {label}
      </label>
      <input
        id={naam}
        name={naam}
        aria-invalid={fout ? true : undefined}
        aria-describedby={fout ? `${naam}-fout` : undefined}
        // 16 px op een telefoon: bij kleinere letters zoomt Safari de
        // pagina in zodra je het veld aantikt, en dan staat alles scheef.
        className={`mt-1.5 w-full rounded-[var(--radius-control)] border bg-kastwit px-4 py-3 text-base sm:text-sm ${
          fout ? "border-blusrood-op-licht" : "border-railstaal"
        }`}
        {...rest}
      />
      {/* §12: the error sits next to its field and is linked to it */}
      {fout ? (
        <p id={`${naam}-fout`} className="mt-1 text-sm text-blusrood-op-licht">
          {fout}
        </p>
      ) : null}
    </div>
  );
}

type Opgezocht = { sleutel: string; gevonden: boolean };

export function AfrekenFormulier({
  bedrag,
  bedragAnders,
  rookmelderAan,
  rookmelderPlus,
}: {
  /** Het totaal van de wagen zoals hij nu is, al opgemaakt. */
  bedrag: string;
  /** Het totaal zodra de rookmelder erbij komt, of juist eruit gaat. */
  bedragAnders: string;
  rookmelderAan: boolean;
  /** Wat één rookmelder aan het totaal toevoegt. */
  rookmelderPlus: string;
}) {
  const [staat, actie] = useActionState<AfrekenFout | null, FormData>(
    rekenAf,
    null,
  );
  const fout = staat?.velden ?? {};

  /*
   * Alle velden houden hun waarde in de pagina zelf. Een formulier met een
   * server action maakt zijn velden na het versturen leeg; bij een
   * afgekeurde postcode moest de klant dan alles opnieuw typen.
   */
  const [email, setEmail] = useState("");
  const [land, setLand] = useState("NL");
  const [postcode, setPostcode] = useState("");
  const [huisnummer, setHuisnummer] = useState("");
  const [straat, setStraat] = useState("");
  const [plaats, setPlaats] = useState("");
  const [zakelijk, setZakelijk] = useState(false);
  const [bedrijfsnaam, setBedrijfsnaam] = useState("");
  const [btwId, setBtwId] = useState("");

  /* ---------------------------------------------------- adres opzoeken */

  // Wat wij zelf invulden. Alleen dat mogen we later overschrijven of
  // weghalen; wat de klant typte blijft staan.
  const ingevuld = useRef<{ straat: string; plaats: string } | null>(null);
  const [opgezocht, setOpgezocht] = useState<Opgezocht | null>(null);

  // Alleen het getal van het huisnummer telt: van 12 naar 12A is hetzelfde
  // adres en hoeft niet opnieuw opgezocht.
  const sleutel = useMemo(() => {
    if (land !== "NL") return null;
    const pc = zoekPostcode(postcode);
    const nr = zoekHuisnummer(huisnummer);
    return pc && nr ? `${pc} ${nr}` : null;
  }, [land, postcode, huisnummer]);

  useEffect(() => {
    /** Haalt weg wat wij invulden, tenzij de klant het heeft aangepast. */
    function ruimOp() {
      const vorige = ingevuld.current;
      if (!vorige) return;
      ingevuld.current = null;
      setStraat((nu) => (nu === vorige.straat ? "" : nu));
      setPlaats((nu) => (nu === vorige.plaats ? "" : nu));
    }

    if (!sleutel) {
      // Postcode of huisnummer is weer onvolledig: de straat die erbij
      // hoorde klopt dan niet meer.
      ruimOp();
      return;
    }

    const [pc, nr] = sleutel.split(" ");
    const afbreken = new AbortController();
    const timer = setTimeout(async () => {
      let adres: { straat: string; plaats: string } | null = null;
      let gelukt = false;
      try {
        const antwoord = await fetch("/api/adres", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ postcode: pc, huisnummer: nr }),
          signal: afbreken.signal,
        });
        if (antwoord.ok) {
          gelukt = true;
          const data = (await antwoord.json()) as {
            gevonden: boolean;
            straat?: string;
            plaats?: string;
          };
          if (data.gevonden && data.straat && data.plaats) {
            adres = { straat: data.straat, plaats: data.plaats };
          }
        }
      } catch {
        /* geen verbinding of afgebroken: de klant typt het zelf */
      }
      if (afbreken.signal.aborted) return;

      if (adres) {
        const vorige = ingevuld.current;
        const nieuw = adres;
        ingevuld.current = nieuw;
        setStraat((nu) => (!nu.trim() || nu === vorige?.straat ? nieuw.straat : nu));
        setPlaats((nu) => (!nu.trim() || nu === vorige?.plaats ? nieuw.plaats : nu));
      } else {
        ruimOp();
      }
      // Bij een storing geen melding: dan weten we niet óf het adres bestaat.
      if (gelukt) setOpgezocht({ sleutel, gevonden: adres !== null });
    }, 350);

    return () => {
      clearTimeout(timer);
      afbreken.abort();
    };
  }, [sleutel]);

  const nietGevonden =
    sleutel !== null && opgezocht?.sleutel === sleutel && !opgezocht.gevonden;

  /* --------------------------------------------------------- rookmelder */

  const venster = useRef<HTMLDialogElement>(null);
  const [, startWissel] = useTransition();
  // Het vinkje en het bedrag op de knop lopen vooruit op de server; zodra
  // die klaar is, geldt weer wat er echt in de wagen ligt.
  const [aan, zetAan] = useOptimistic(rookmelderAan);

  function wisselRookmelder(nieuw: boolean) {
    startWissel(async () => {
      zetAan(nieuw);
      const gegevens = new FormData();
      gegevens.set("aan", nieuw ? "ja" : "nee");
      await zetRookmelder(gegevens);
      // Zelfde moment als voorheen bij de knop "Voeg toe": na het antwoord
      // van de server, want hier is geen paginawissel.
      meldToevoeging();
      window.dispatchEvent(new Event(WAGEN_GEWIJZIGD));
    });
  }

  /* ----------------------------------------------------------- de teller */

  /** Het eerste veld aangeraakt: begonnen met invullen. Eén keer per bezoek. */
  function begonnen(e: React.SyntheticEvent<HTMLFormElement>) {
    const doel = e.target;
    if (
      doel instanceof HTMLSelectElement ||
      (doel instanceof HTMLInputElement && doel.type !== "checkbox" && doel.type !== "hidden")
    ) {
      telEenmaal("begonnen");
    }
  }

  return (
    <div>
      <form
        action={actie}
        onFocusCapture={begonnen}
        onInputCapture={begonnen}
        className="space-y-6"
      >
        {staat?.algemeen ? (
          <div
            role="alert"
            className="rounded-2xl border border-signaal bg-signaal/15 p-4"
          >
            <p className="text-sm font-medium">Bestelling niet geplaatst</p>
            <p className="mt-1 text-sm">{staat.algemeen}</p>
            {staat.oplossing ? (
              <p className="mt-2 text-sm">{staat.oplossing}</p>
            ) : null}
          </div>
        ) : null}

        <fieldset className="space-y-3 sm:space-y-4">
          <legend className="font-display text-lg sm:text-xl">Contact</legend>
          <Veld
            naam="email"
            label="E-mailadres"
            type="email"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="none"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            fout={fout.email}
          />
          <p className="text-xs text-staal-tekst">
            Hierop ontvang je de bevestiging, de factuur en later de
            vervangingsherinnering.
          </p>
        </fieldset>

        <fieldset className="space-y-3 sm:space-y-4">
          <legend className="font-display text-lg sm:text-xl">Bezorgadres</legend>

          {/* Eén land is geen keuze: dan gaat het ongezien mee. */}
          {LANDKEUZE.length > 1 ? (
            <div>
              <label htmlFor="landcode" className="block text-sm font-medium">
                Land
              </label>
              <select
                id="landcode"
                name="landcode"
                value={land}
                onChange={(e) => setLand(e.target.value)}
                className="mt-1.5 w-full rounded-[var(--radius-control)] border border-railstaal bg-kastwit px-4 py-3 text-base sm:text-sm"
              >
                {LANDKEUZE.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.naam}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <input type="hidden" name="landcode" value={land} />
          )}

          {/* Postcode en huisnummer eerst: in Nederland volgen straat en
              plaats daaruit, en die vullen we dan zelf in. */}
          <div className="grid grid-cols-2 gap-3 sm:gap-4">
            <Veld
              naam="postcode"
              label="Postcode"
              autoComplete="postal-code"
              inputMode="text"
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              maxLength={land === "NL" ? 7 : 12}
              placeholder={land === "NL" ? "1011AB" : undefined}
              required
              value={postcode}
              onChange={(e) => setPostcode(e.target.value.toUpperCase())}
              fout={fout.postcode}
            />
            <Veld
              naam="huisnummer"
              label="Huisnummer"
              inputMode="text"
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              placeholder="12A"
              required
              value={huisnummer}
              onChange={(e) => setHuisnummer(e.target.value)}
              fout={fout.huisnummer}
            />
          </div>

          <div className="grid grid-cols-[1.35fr_1fr] gap-3 sm:grid-cols-2 sm:gap-4">
            <Veld
              naam="straat"
              label="Straat"
              autoComplete="address-line1"
              value={straat}
              onChange={(e) => setStraat(e.target.value)}
              fout={fout.straat}
            />
            <Veld
              naam="plaats"
              label="Plaats"
              autoComplete="address-level2"
              value={plaats}
              onChange={(e) => setPlaats(e.target.value)}
              fout={fout.plaats}
            />
          </div>

          <p aria-live="polite" className="text-xs text-staal-tekst empty:hidden">
            {nietGevonden
              ? "Dit adres vinden wij niet. Controleer postcode en huisnummer, of vul straat en plaats zelf in."
              : null}
          </p>
        </fieldset>

        <fieldset className="space-y-4">
          <legend className="sr-only">Zakelijk bestellen</legend>
          <label className="flex items-center gap-3 text-sm">
            <input
              type="checkbox"
              name="zakelijk"
              value="ja"
              checked={zakelijk}
              onChange={(e) => setZakelijk(e.target.checked)}
              className="h-5 w-5 shrink-0 accent-antraciet"
            />
            Ik bestel namens een bedrijf
          </label>

          {zakelijk ? (
            <div className="space-y-4">
              <Veld
                naam="bedrijfsnaam"
                label="Bedrijfsnaam"
                autoComplete="organization"
                value={bedrijfsnaam}
                onChange={(e) => setBedrijfsnaam(e.target.value)}
                fout={fout.bedrijfsnaam}
              />
              <Veld
                naam="btwId"
                label="Btw-identificatienummer (optioneel)"
                placeholder="NL123456789B01"
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
                value={btwId}
                onChange={(e) => setBtwId(e.target.value)}
                fout={fout.btwId}
              />
              <p className="text-xs text-staal-tekst">
                Bij een geldig btw-nummer uit een ander EU-land verleggen wij de
                btw. Binnen Nederland rekenen wij gewoon btw.
              </p>
            </div>
          ) : null}
        </fieldset>

        <div className="space-y-3">
          {/* De rookmelder als één regel met een vinkje, vlak boven de
              betaalknop. Zonder naam: hij hoort niet bij wat rekenAf
              ontvangt, de wagen zelf is de waarheid. */}
          <div className="flex items-start gap-3 rounded-2xl border border-railstaal/60 px-4 py-3">
            <input
              id="rookmelder-erbij"
              type="checkbox"
              checked={aan}
              onChange={(e) => wisselRookmelder(e.target.checked)}
              className="mt-0.5 h-5 w-5 shrink-0 accent-antraciet"
            />
            <p className="min-w-0 text-sm leading-snug">
              <label htmlFor="rookmelder-erbij" className="cursor-pointer">
                <span className="font-medium">Rookmelder erbij</span>{" "}
                <span className="text-staal-tekst">(ELRO FS1801)</span>{" "}
                <span className="data whitespace-nowrap">+ {rookmelderPlus}</span>
              </label>{" "}
              <button
                type="button"
                onClick={() => venster.current?.showModal()}
                className="data ml-1.5 whitespace-nowrap text-xs text-staal-tekst underline underline-offset-4 hover:text-antraciet"
              >
                meer info
              </button>
            </p>
          </div>

          <Verzendknop bedrag={aan === rookmelderAan ? bedrag : bedragAnders} />
        </div>

        <p className="text-xs leading-relaxed text-staal-tekst">
          Door te bestellen ga je akkoord met de algemene voorwaarden. Je hebt
          veertien dagen bedenktijd. Verzending is gratis.
        </p>
      </form>

      {/* Buiten het formulier: in het venster zit een eigen formulier. */}
      <RookmelderVenster venster={venster} inWagen={rookmelderAan} />
    </div>
  );
}
