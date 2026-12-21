"""Photo of a PRINTED or TYPED prescription → candidate medicine lines, each with a crop.

Handwritten prescriptions are not supported (ADR-025): a misread medicine name could give a
dangerously wrong safety answer. OCR confidence cannot reliably tell neat handwriting from print,
so the user must confirm the prescription is printed before scanning, and on top of that:
  * a page that reads badly overall gets NO suggestions at all ("not_printed");
  * a single line that reads badly (e.g. a medicine added by hand to a printed form) gets no
    guessed text or name, only its crop and a request to type it ("unreadable");
  * a line is "resolved" only if BOTH the OCR confidence and the name match are high;
  * nothing is ever added to the medicine list automatically (the UI asks per line);
  * the image is processed in memory and never stored.
"""

from __future__ import annotations

import base64
import re
import statistics
import time
from dataclasses import dataclass, replace

from app.core.normalise import NormalisedLine, Normaliser
from app.core.ocr.engine import OcrEngine, OcrLine
from app.core.ocr.preprocess import crop_png, decode, prepare

OCR_MIN_CONFIDENCE = 85.0  # below this, a perfect name match still needs confirming
LOW_CONTRAST = 25.0
# Thresholds from evaluation/eval_ocr.py (Tesseract, synthetic pages): printed pages had a median
# line confidence of 94.0 or more and every printed medicine line scored 84.8 or more, through
# blur, speckle, rotation, small text and a serif font. Handwriting-style fonts scored lower but
# overlap, which is why the user's "printed" confirmation is required as well.
PAGE_MIN_CONFIDENCE = 75.0  # median line confidence below this: no suggestions for the page
LINE_MIN_CONFIDENCE = 80.0  # a line below this is not read out or matched: the user types it

# Prescription lines that start like a medicine order: "Tab.", "Cap", "Syp", "Inj", "1)", "Rx".
_MED_PREFIX = re.compile(
    r"^\s*(?:\d{1,2}\s*[.)]\s*)?(?:rx\.?\s*)?(tab|cap|syp|syr|inj|susp|oint|drops?)\b", re.I
)
# Numbered list items ("1.", "2)") on a prescription are almost always medicine orders.
_NUMBERED = re.compile(r"^\s*\d{1,2}\s*[.)]\s*[A-Za-z]")
# Lines about the patient, prescriber or clinic: never treated as medicines, and never cropped.
_HEADER = re.compile(
    r"\b(dr\.?|doctor|reg(?:istration)?\.?\s*no|mbbs|md\b|clinic|hospital|phone|mobile|tel|"
    r"address|patient|name|age|sex|gender|date|diagnosis|signature|follow[- ]?up|advice)\b",
    re.I,
)
_PHONE = re.compile(r"\d[\d\s-]{8,}\d")


@dataclass(frozen=True)
class ScannedLine:
    text: str
    ocr_confidence: float
    box: tuple[int, int, int, int]
    likely_medicine: bool
    status: str  # resolved | confirm | unknown | unreadable
    normalised: NormalisedLine | None
    crop_png_b64: str | None


@dataclass(frozen=True)
class ScanResult:
    engine: str
    sends_image_off_device: bool
    lines: tuple[ScannedLine, ...]
    warnings: tuple[str, ...]
    skew_degrees: float
    millis: int


def scan(data: bytes, engine: OcrEngine, normaliser: Normaliser) -> ScanResult:
    started = time.perf_counter()
    prepared = prepare(decode(data))
    raw_lines = [line for line in engine.recognise(prepared) if line.text.strip()]
    confidences = [line.confidence for line in raw_lines]
    if confidences and statistics.median(confidences) < PAGE_MIN_CONFIDENCE:
        # Handwritten, or too blurred to read safely: return nothing that could be mistaken
        # for a reading of the prescription.
        return ScanResult(
            engine=engine.name,
            sends_image_off_device=engine.sends_image_off_device,
            lines=(),
            warnings=("not_printed",),
            skew_degrees=prepared.skew_degrees,
            millis=int((time.perf_counter() - started) * 1000),
        )
    lines = tuple(_classify(line, normaliser, prepared.gray) for line in raw_lines)

    warnings = []
    if not raw_lines:
        warnings.append("no_text")
    if prepared.contrast < LOW_CONTRAST:
        warnings.append("low_contrast")
    if any(line.status == "unreadable" and line.likely_medicine for line in lines):
        warnings.append("unreadable_lines")
    if raw_lines and not any(line.likely_medicine for line in lines):
        warnings.append("no_medicines_found")
    return ScanResult(
        engine=engine.name,
        sends_image_off_device=engine.sends_image_off_device,
        lines=lines,
        warnings=tuple(warnings),
        skew_degrees=prepared.skew_degrees,
        millis=int((time.perf_counter() - started) * 1000),
    )


def _classify(line: OcrLine, normaliser: Normaliser, gray: object) -> ScannedLine:
    text = " ".join(line.text.split())
    header = bool(_HEADER.search(text) or _PHONE.search(text))
    normalised = None if header else normaliser.normalise(text)
    # A medicine line either looks like an order ("Tab …", "2) …") or fully resolves to a
    # medicine. A weak match on an ordinary line ("Review after 1 week" → "After-bug") is not
    # enough; such lines stay under "other text", where the user can still add them.
    ordered = bool(_MED_PREFIX.match(text) or _NUMBERED.match(text))
    resolved = normalised is not None and normalised.status == "resolved"
    likely = not header and (ordered or resolved)

    if line.confidence < LINE_MIN_CONFIDENCE:
        # Read too unsure to show: no text, no name match. A possible medicine line keeps its
        # crop so the user can read it themselves and type it; other text is simply dropped.
        crop = None
        if not header and line.box[2] > 0 and line.box[3] > 0:
            crop = base64.b64encode(crop_png(gray, line.box)).decode("ascii")  # type: ignore[arg-type]
        return ScannedLine("", line.confidence, line.box, not header, "unreadable", None, crop)

    status = "unknown"
    if normalised is not None and likely:
        status = normalised.status
        if status == "resolved" and line.confidence < OCR_MIN_CONFIDENCE:
            # The name matched, but the OCR itself was unsure: never auto-accept.
            status = "confirm"
            normalised = replace(normalised, status="confirm")
        if len(normalised.query.replace(" ", "")) < 4 and status == "resolved":
            status = "confirm"  # "Pan", "mg" … too short to trust from OCR
            normalised = replace(normalised, status="confirm")
    crop = None
    if likely and line.box[2] > 0 and line.box[3] > 0:  # engines without positions: no crop
        crop = base64.b64encode(crop_png(gray, line.box)).decode("ascii")  # type: ignore[arg-type]
    return ScannedLine(text, line.confidence, line.box, likely, status, normalised, crop)
