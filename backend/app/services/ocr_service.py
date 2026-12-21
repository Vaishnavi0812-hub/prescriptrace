"""The OCR engine: Tesseract, on our own server (prescription photos never leave it).

Handwritten prescriptions are not supported (ADR-025), so there is no engine choice: an earlier
optional vision-LLM engine, whose only advantage was handwriting, was removed.
"""

from __future__ import annotations

from app.core.ocr import OcrEngine, TesseractEngine


class OcrUnavailableError(RuntimeError):
    pass


def get_engine() -> OcrEngine:
    return TesseractEngine()
