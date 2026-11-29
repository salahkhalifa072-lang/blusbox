import { describe, expect, it, vi } from "vitest";

// De regel is puur; de databasekoppeling hoeft er niet voor te bestaan.
vi.mock("./index", () => ({ db: {} }));

const { magWeg } = await import("./bestelling-verwijderen");

const basis = { verzondenOp: null, geleverdOp: null };

describe("magWeg", () => {
  it("laat nooit-betaalde bestellingen toe", () => {
    expect(magWeg({ ...basis, status: "nieuw" })).toEqual({ ok: true });
    expect(magWeg({ ...basis, status: "geannuleerd" })).toEqual({ ok: true });
  });

  it("weigert alles waar geld voor is binnengekomen", () => {
    for (const status of ["betaald", "in_behandeling", "verzonden", "geleverd", "terugbetaald"]) {
      expect(magWeg({ ...basis, status }).ok).toBe(false);
    }
  });

  it("weigert wat al de deur uit is, ook als de status anders zegt", () => {
    expect(magWeg({ status: "nieuw", verzondenOp: new Date(), geleverdOp: null }).ok).toBe(false);
    expect(magWeg({ status: "geannuleerd", verzondenOp: null, geleverdOp: new Date() }).ok).toBe(false);
  });
});
