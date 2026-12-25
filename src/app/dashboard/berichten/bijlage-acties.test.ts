import { beforeEach, describe, expect, it, vi } from "vitest";
import { BIJLAGE_STUK_BYTES } from "@/lib/bijlagen";

const h = vi.hoisted(() => ({
  vereisDashboard: vi.fn(),
  startUpload: vi.fn(),
  slaStukOp: vi.fn(),
}));
vi.mock("@/lib/sessie", () => ({ vereisDashboard: h.vereisDashboard }));
vi.mock("@/db/bijlage-uploads", () => ({ startUpload: h.startUpload, slaStukOp: h.slaStukOp }));

const { startBijlage, stuurBijlageStuk } = await import("./bijlage-acties");
const U = "11111111-1111-4111-8111-111111111111";

function stuk(id: string, volgnummer: number, inhoud: Blob | string) {
  const f = new FormData();
  f.set("id", id);
  f.set("volgnummer", String(volgnummer));
  f.set("stuk", inhoud);
  return f;
}

beforeEach(() => {
  vi.clearAllMocks();
  h.vereisDashboard.mockResolvedValue({ id: "a", rol: "admin", email: "admin@blusbox.nl" });
  h.startUpload.mockResolvedValue({ ok: true, id: U });
  h.slaStukOp.mockResolvedValue("ok");
});

describe("bijlagen uploaden", () => {
  it("start een upload op naam van de ingelogde beheerder", async () => {
    expect(await startBijlage("Rapport.pdf", 5_000_000)).toEqual({ ok: true, id: U });
    expect(h.startUpload).toHaveBeenCalledWith({ gebruikerId: "a", naam: "Rapport.pdf", grootte: 5_000_000 });
  });

  it("weigert verkeerde soorten en te groot al bij de start", async () => {
    expect((await startBijlage("setup.exe", 10)).ok).toBe(false);
    expect((await startBijlage("x.pdf", 16 * 1024 * 1024)).ok).toBe(false);
    expect((await startBijlage({ naam: "x" }, "10")).ok).toBe(false);
    expect(h.startUpload).not.toHaveBeenCalled();
  });

  it("slaat een stuk op voor de ingelogde beheerder", async () => {
    const r = await stuurBijlageStuk(stuk(U, 0, new Blob([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d])])));
    expect(r).toEqual({ ok: true });
    expect(h.slaStukOp.mock.calls[0][0]).toMatchObject({ uploadId: U, gebruikerId: "a", volgnummer: 0 });
  });

  it("weigert een te groot stuk zonder het in te lezen, en rare id's", async () => {
    expect((await stuurBijlageStuk(stuk(U, 0, new Blob([new Uint8Array(BIJLAGE_STUK_BYTES + 1)])))).ok).toBe(false);
    expect((await stuurBijlageStuk(stuk("../x", 0, new Blob(["%PDF-"])))).ok).toBe(false);
    expect(h.slaStukOp).not.toHaveBeenCalled();
  });

  it("geeft een duidelijke melding als het geen document is", async () => {
    h.slaStukOp.mockResolvedValue("geen-document");
    expect(await stuurBijlageStuk(stuk(U, 0, new Blob(["MZ"])))).toEqual({ ok: false, melding: expect.stringContaining("geen echte PDF") });
  });

  it("zonder beheerrechten gebeurt er niets", async () => {
    h.vereisDashboard.mockRejectedValue(new Error("Geen toegang"));
    await expect(startBijlage("a.pdf", 10)).rejects.toThrow("Geen toegang");
    await expect(stuurBijlageStuk(stuk(U, 0, new Blob(["%PDF-"])))).rejects.toThrow("Geen toegang");
    expect(h.startUpload).not.toHaveBeenCalled();
    expect(h.slaStukOp).not.toHaveBeenCalled();
  });
});
