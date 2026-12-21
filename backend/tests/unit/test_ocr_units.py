"""OCR building blocks that need no Tesseract and no database."""

import pytest

from app.core.normalise import Normaliser
from app.core.normalise.vocab import Entry, Vocabulary
from app.core.ocr import ImageError, OcrLine, decode, group_words, prepare, scan
from app.core.ocr.preprocess import estimate_skew
from app.core.ocr.synthetic import render
from app.core.text import norm


def test_group_words_into_lines_in_reading_order() -> None:
    data = {
        "text": ["Tab.", "Dolo", "650", "", "Cap", "Omez"],
        "conf": [91, 88, 95, -1, 70, 80],
        "page_num": [1] * 6, "block_num": [1] * 6, "par_num": [1] * 6,
        "line_num": [2, 2, 2, 2, 1, 1],
        "left": [10, 60, 140, 0, 10, 60], "top": [50, 52, 51, 0, 10, 11],
        "width": [40, 70, 50, 0, 40, 60], "height": [20, 20, 20, 0, 20, 20],
    }  # fmt: skip
    lines = group_words(data)
    assert [line.text for line in lines] == ["Cap Omez", "Tab. Dolo 650"]
    assert lines[1].box == (10, 50, 180, 22)
    assert lines[1].confidence == pytest.approx(91.3, abs=0.1)


@pytest.mark.parametrize("angle", [-6.0, -2.5, 3.0, 7.0])
def test_skew_is_estimated_and_corrected(angle: float) -> None:
    image = decode(render(["Tab Dolo 650", "Cap Omez 20", "Tab Telma 40"], rotate=angle))
    from cv2 import COLOR_BGR2GRAY, cvtColor

    gray = cvtColor(image, COLOR_BGR2GRAY)
    # The estimate is the correction: the opposite of the tilt that was applied.
    assert estimate_skew(gray) == pytest.approx(-angle, abs=1.0)
    prepared = prepare(image)
    assert prepared.skew_degrees == pytest.approx(-angle, abs=1.0)
    assert estimate_skew(prepared.gray) == pytest.approx(0.0, abs=0.5)  # level after correction


def test_small_photos_are_upscaled() -> None:
    prepared = prepare(decode(render(["Tab Dolo 650"], width=600, font_size=16)))
    assert prepared.scale > 2.5
    assert prepared.binary.shape[1] >= 1700


def test_non_images_are_rejected() -> None:
    with pytest.raises(ImageError):
        decode(b"%PDF-1.7 not an image")
    with pytest.raises(ImageError):
        decode(b"")


# ---------------------------------------------------------------- printed-only gates (ADR-025)

VOCAB = Normaliser(Vocabulary({"161": "acetaminophen"}, [
    Entry("acetaminophen", "acetaminophen", "ingredient", ("161",), "ingredient:161", "t"),
    Entry("Dolo 650", norm("Dolo 650"), "india_brand", ("161",), "india_brand:3", "t"),
]))  # fmt: skip


class FakeEngine:
    """Returns fixed lines with chosen confidences (the image is real but not read)."""

    name = "fake"
    sends_image_off_device = False

    def __init__(self, lines: list[tuple[str, float]]) -> None:
        self.lines = lines

    def recognise(self, _prepared: object) -> list[OcrLine]:
        return [OcrLine(t, c, (10, 10 + 40 * i, 300, 30)) for i, (t, c) in enumerate(self.lines)]


IMAGE = render(["Tab. Dolo 650 1-0-1"])


def test_a_page_that_reads_badly_gives_no_suggestions_at_all() -> None:
    engine = FakeEngine([("Dr. Sharma", 70.0), ("1. Tab Dolo 650", 72.0), ("Review", 60.0)])
    result = scan(IMAGE, engine, VOCAB)  # type: ignore[arg-type]
    assert result.lines == () and result.warnings == ("not_printed",)


def test_a_badly_read_line_on_a_printed_page_is_not_guessed() -> None:
    engine = FakeEngine([("Patient name", 95.0), ("1. Tab Dolo 650", 96.0),
                         ("2. Tab Dolo 650", 70.0), ("Review after 1 week", 94.0)])  # fmt: skip
    result = scan(IMAGE, engine, VOCAB)  # type: ignore[arg-type]
    good, bad = result.lines[1], result.lines[2]
    assert good.status == "resolved" and good.normalised and good.normalised.best
    assert (bad.status, bad.text, bad.normalised, bad.likely_medicine) == (
        "unreadable",
        "",
        None,
        True,
    )
    assert bad.crop_png_b64  # the user sees the photo of the line and types it
    assert "unreadable_lines" in result.warnings


def test_an_unclear_header_line_is_dropped_without_a_warning() -> None:
    engine = FakeEngine([("Patient: Test Person", 66.0), ("1. Tab Dolo 650", 95.0)])
    result = scan(IMAGE, engine, VOCAB)  # type: ignore[arg-type]
    assert "unreadable_lines" not in result.warnings
    assert result.lines[0].text == "" and not result.lines[0].likely_medicine


def test_a_medicine_read_with_middling_confidence_needs_confirming() -> None:
    result = scan(IMAGE, FakeEngine([("1. Tab Dolo 650", 82.0)]), VOCAB)  # type: ignore[arg-type]
    assert result.lines[0].status == "confirm"
