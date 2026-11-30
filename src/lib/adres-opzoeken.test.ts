import { describe, expect, it } from "vitest";
import { zoekHuisnummer, zoekPostcode } from "./adres-opzoeken";

describe("zoekPostcode", () => {
  it("accepteert met en zonder spatie, in kleine letters", () => {
    expect(zoekPostcode("1071 xx")).toBe("1071XX");
    expect(zoekPostcode("1071XX")).toBe("1071XX");
    expect(zoekPostcode(" 1071xx ")).toBe("1071XX");
  });

  it("weigert wat geen Nederlandse postcode is", () => {
    expect(zoekPostcode("0123AB")).toBeNull();
    expect(zoekPostcode("1071")).toBeNull();
    expect(zoekPostcode("1071X")).toBeNull();
    expect(zoekPostcode("1071XX AND type:weg")).toBeNull();
    expect(zoekPostcode("")).toBeNull();
  });
});

describe("zoekHuisnummer", () => {
  it("neemt alleen het getal, de toevoeging blijft buiten de zoekvraag", () => {
    expect(zoekHuisnummer("12")).toBe("12");
    expect(zoekHuisnummer("12A")).toBe("12");
    expect(zoekHuisnummer("12-2")).toBe("12");
    expect(zoekHuisnummer(" 12 hs")).toBe("12");
    expect(zoekHuisnummer("012")).toBe("12");
  });

  it("weigert wat niet met een getal begint", () => {
    expect(zoekHuisnummer("A12")).toBeNull();
    expect(zoekHuisnummer("")).toBeNull();
    expect(zoekHuisnummer("0")).toBeNull();
    expect(zoekHuisnummer("123456")).toBeNull();
  });
});
