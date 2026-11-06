/**
 * Read the batch number and expiry from the code printed on a medicine pack.
 *
 * Handles GS1 element strings (DataMatrix / GS1-128 on pharma packs: (01) GTIN, (17) expiry
 * YYMMDD, (10) batch, (11) manufacturing date, (21) serial), with or without brackets and with
 * the FNC1 separator, plus the free text / URL format of the QR codes Indian brands print under
 * Schedule H2 ("Batch No: ...", "Exp: 05/2027", "?batch=...&exp=..."). Whatever is read is shown
 * to the user to confirm. A readable code does NOT prove a pack is genuine: codes can be copied.
 */

export interface PackCode {
  format: "gs1" | "text";
  gtin?: string;
  batch?: string;
  expiry?: { year: number; month: number };
  manufactured?: { year: number; month: number };
  serial?: string;
  product?: string;
  raw: string;
}

const GS = "\u001d"; // FNC1 group separator in decoded GS1 data
const FIXED: Record<string, number> = { "01": 14, "11": 6, "13": 6, "15": 6, "17": 6 };
const VARIABLE = new Set(["10", "21", "240", "241"]);

export function parsePackCode(input: string): PackCode {
  const raw = input.trim();
  return parseGs1(raw) ?? parseText(raw);
}

function yymm(digits: string): { year: number; month: number } | undefined {
  const year = 2000 + Number(digits.slice(0, 2));
  const month = Number(digits.slice(2, 4));
  return month >= 1 && month <= 12 ? { year, month } : undefined;
}

function parseGs1(raw: string): PackCode | null {
  let text = raw.replace(/^\]d2|^\]C1|^\]Q3/, ""); // symbology identifiers some scanners add
  const fields: Record<string, string> = {};
  if (/^\(\d{2,3}\)/.test(text)) {
    // Human-readable form: (01)08901234567890(17)270531(10)AB123
    for (const m of text.matchAll(/\((\d{2,3})\)([^(]*)/g)) fields[m[1]!] = m[2]!.trim();
  } else if (/^01\d{14}/.test(text)) {
    // Raw element string: fixed-length AIs run on; variable ones end at FNC1 or the end.
    while (text.length > 0) {
      const ai = text.startsWith("24") ? text.slice(0, 3) : text.slice(0, 2);
      text = text.slice(ai.length);
      if (FIXED[ai] !== undefined) {
        fields[ai] = text.slice(0, FIXED[ai]);
        text = text.slice(FIXED[ai]);
      } else if (VARIABLE.has(ai)) {
        const end = text.indexOf(GS);
        fields[ai] = end === -1 ? text : text.slice(0, end);
        text = end === -1 ? "" : text.slice(end + 1);
      } else {
        break; // an AI we do not know: stop rather than mis-read the rest
      }
      if (text.startsWith(GS)) text = text.slice(1);
    }
  } else {
    return null;
  }
  if (!fields["01"] && !fields["10"] && !fields["17"]) return null;
  return {
    format: "gs1",
    gtin: fields["01"],
    batch: fields["10"],
    expiry: fields["17"] ? yymm(fields["17"]) : undefined,
    manufactured: fields["11"] ? yymm(fields["11"]) : undefined,
    serial: fields["21"],
    raw,
  };
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

function parseDate(text: string): { year: number; month: number } | undefined {
  const t = text.trim().toLowerCase();
  let m = /^(\d{1,2})[/.\- ](\d{2,4})$/.exec(t); // 05/2027, 5-27
  if (m) return fix(Number(m[1]), Number(m[2]));
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/.exec(t); // 31/05/2027
  if (m) return fix(Number(m[2]), Number(m[3]));
  m = /^([a-z]{3})[a-z]*[\s.\-/,]*(\d{2,4})$/.exec(t); // May 2027, MAY-27
  if (m && MONTHS.includes(m[1]!)) return fix(MONTHS.indexOf(m[1]!) + 1, Number(m[2]));
  m = /^(\d{4})[-/](\d{1,2})/.exec(t); // 2027-05
  if (m) return fix(Number(m[2]), Number(m[1]));
  return undefined;
}

function fix(month: number, year: number): { year: number; month: number } | undefined {
  const y = year < 100 ? 2000 + year : year;
  return month >= 1 && month <= 12 && y >= 2000 && y <= 2100 ? { year: y, month } : undefined;
}

function field(raw: string, names: string): string | undefined {
  // "Batch No: AB123", "B.No.-AB123", "batch=AB123" (URL), "LOT AB123"
  // The label must end there ("Batch", not the start of "Brand"); a date may be "May 2024".
  const re = new RegExp(`(?:^|[\\s,;|&?/])(?:${names})\\s*(?:no\\.?|number)?\\s*[:=.#\\-]?\\s*([^\\s,;|&]+(?:[ \\-/]\\d{2,4})?)`, "i");
  const m = re.exec(raw);
  return m ? decodeURIComponent(m[1]!).replace(/[.,;]+$/, "") : undefined;
}

function parseText(raw: string): PackCode {
  // Each label must end where it ends ("Batch", not the start of "Brand"): (?![a-z]).
  const batch = field(raw, "batch(?![a-z])|b\\.(?=\\s*no)|lot(?![a-z])");
  const exp = field(raw, "exp(?:iry)?(?:\\s*date)?(?![a-z])|exp\\.?\\s*dt|use before|expires");
  const mfg = field(raw, "mfg(?:\\.?\\s*dt)?(?![a-z])|mfd|manufactured|mfg\\.?\\s*date");
  const product = /(?:product|brand|name)\s*[:=]\s*([^\n;|&]{3,60})/i.exec(raw)?.[1]?.trim();
  return {
    format: "text",
    batch: batch && /\d/.test(batch) ? batch : undefined, // a batch always has a digit
    expiry: exp ? parseDate(exp) : undefined,
    manufactured: mfg ? parseDate(mfg) : undefined,
    product: product ? decodeURIComponent(product) : undefined,
    raw,
  };
}

/** expired: the expiry month is over; soon: within the next 3 months (packs are commonly
 *  checked at dispensing). */
export function expiryStatus(expiry: { year: number; month: number }, today = new Date()): "expired" | "soon" | "ok" {
  const months = (expiry.year - today.getFullYear()) * 12 + (expiry.month - (today.getMonth() + 1));
  if (months < 0) return "expired";
  return months <= 3 ? "soon" : "ok";
}
