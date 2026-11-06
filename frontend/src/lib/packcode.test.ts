import { describe, expect, it } from "vitest";

import { expiryStatus, parsePackCode } from "./packcode";

describe("pack codes", () => {
  it("reads GS1 element strings with FNC1 separators", () => {
    const code = parsePackCode("]d201089012345678901727053110AB12C3\u001d21SN998877");
    expect(code).toMatchObject({ format: "gs1", gtin: "08901234567890", batch: "AB12C3", serial: "SN998877",
                                 expiry: { year: 2027, month: 5 } });
  });

  it("reads the human-readable bracket form", () => {
    expect(parsePackCode("(01)08901234567890(11)250101(17)270430(10)K18230707")).toMatchObject({
      batch: "K18230707", expiry: { year: 2027, month: 4 }, manufactured: { year: 2025, month: 1 },
    });
  });

  it("reads the text printed in Indian QR codes", () => {
    const code = parsePackCode("Brand: Telma 40\nBatch No: 18240413\nMfg: May 2024\nExp: Apr-2027");
    expect(code).toMatchObject({ format: "text", batch: "18240413", product: "Telma 40",
                                 expiry: { year: 2027, month: 4 }, manufactured: { year: 2024, month: 5 } });
  });

  it("reads B.No. and lot labels", () => {
    expect(parsePackCode("B.No.: K18230707 Exp. 05/27").batch).toBe("K18230707");
    expect(parsePackCode("LOT 24I-T1956E").batch).toBe("24I-T1956E");
  });

  it("reads URL-style codes", () => {
    expect(parsePackCode("https://verify.example.in/p?gtin=8901&batch=AB%2D99&exp=05/2027")).toMatchObject({
      batch: "AB-99", expiry: { year: 2027, month: 5 },
    });
  });

  it("does not invent a batch or expiry", () => {
    const code = parsePackCode("https://example.in/product/12");
    expect(code.batch).toBeUndefined();
    expect(code.expiry).toBeUndefined();
    expect(parsePackCode("Batch: none").batch).toBeUndefined();
  });

  it("classifies expiry relative to today", () => {
    const today = new Date(2026, 10, 6); // 6 Nov 2026
    expect(expiryStatus({ year: 2026, month: 10 }, today)).toBe("expired");
    expect(expiryStatus({ year: 2026, month: 11 }, today)).toBe("soon");
    expect(expiryStatus({ year: 2027, month: 2 }, today)).toBe("soon");
    expect(expiryStatus({ year: 2027, month: 6 }, today)).toBe("ok");
  });
});
