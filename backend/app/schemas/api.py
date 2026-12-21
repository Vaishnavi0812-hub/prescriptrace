"""Request/response models for /api/v1. Responses mirror the pure core dataclasses."""

from __future__ import annotations

import re
from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

MAX_ITEMS = 20
MAX_STOCK = 100
TEXT = Field(min_length=1, max_length=120)


class Model(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# ------------------------------------------------------------------ requests


class Selection(Model):
    """A candidate the user picked (from /normalise or /drugs/search)."""

    ref: str | None = Field(default=None, max_length=200)
    label: str = Field(min_length=1, max_length=200)
    ingredients: list[str] = Field(min_length=1, max_length=10)

    @field_validator("ingredients")
    @classmethod
    def _rxcuis(cls, value: list[str]) -> list[str]:
        if not all(v.isdigit() and len(v) <= 12 for v in value):
            raise ValueError("ingredients must be RxCUIs (digits)")
        return value


class CheckItem(Model):
    id: str = Field(min_length=1, max_length=40, pattern=r"^[A-Za-z0-9_-]+$")
    text: str = TEXT
    selection: Selection | None = None
    batch: str | None = Field(default=None, max_length=40, pattern=r"^[A-Za-z0-9 ./_-]*$")


class AllergyIn(Model):
    """An allergy, entered as a medicine the user picked (so it maps to ingredients)."""

    label: str = Field(min_length=1, max_length=120)
    ingredients: list[str] = Field(min_length=1, max_length=10)

    @field_validator("ingredients")
    @classmethod
    def _rxcuis(cls, value: list[str]) -> list[str]:
        if not all(v.isdigit() and len(v) <= 12 for v in value):
            raise ValueError("ingredients must be RxCUIs (digits)")
        return value


YesNoUnknown = Literal["no", "yes", "unknown"]


class Context(Model):
    """Clinical facts about the patient. Never names, ID numbers or free text (rule 5).

    Older clients send only age_group/pregnant/renal/hepatic; newer ones send the full profile
    (age, sex, kidney/liver answers, conditions). "unknown" kidney or liver status is checked as
    if impaired, and the answer says so."""

    age_group: Literal["child", "adult", "older"] | None = None
    pregnant: bool = False
    renal: bool = False
    hepatic: bool = False
    allergies: list[AllergyIn] = Field(default_factory=list, max_length=10)
    age_years: int | None = Field(default=None, ge=0, le=125)
    sex: Literal["female", "male", "other"] | None = None
    pregnancy: YesNoUnknown | None = None
    breastfeeding: bool = False
    kidney: YesNoUnknown | None = None
    liver: YesNoUnknown | None = None
    creatinine_mg_dl: float | None = Field(default=None, gt=0, le=25)
    conditions: list[str] = Field(default_factory=list, max_length=60)

    @field_validator("conditions")
    @classmethod
    def _condition_keys(cls, value: list[str]) -> list[str]:
        if not all(re.fullmatch(r"[a-z0-9_]{1,40}", v) for v in value):
            raise ValueError("conditions must be condition keys from /patient/conditions")
        return list(dict.fromkeys(value))


class CheckRequest(Model):
    items: list[CheckItem] = Field(min_length=1, max_length=MAX_ITEMS)
    context: Context = Context()

    @field_validator("items")
    @classmethod
    def _unique_ids(cls, items: list[CheckItem]) -> list[CheckItem]:
        if len({i.id for i in items}) != len(items):
            raise ValueError("item ids must be unique")
        return items


class StockItem(Model):
    """One pack on the shelf: what it is and its batch. Nothing about any patient."""

    id: str = Field(min_length=1, max_length=40, pattern=r"^[A-Za-z0-9_-]+$")
    selection: Selection
    batch: str | None = Field(default=None, max_length=40, pattern=r"^[A-Za-z0-9 ./_-]*$")


class StockRequest(Model):
    items: list[StockItem] = Field(min_length=1, max_length=MAX_STOCK)


class NormaliseRequest(Model):
    lines: list[str] = Field(min_length=1, max_length=MAX_ITEMS)

    @field_validator("lines")
    @classmethod
    def _line_length(cls, lines: list[str]) -> list[str]:
        if any(not line.strip() or len(line) > 120 for line in lines):
            raise ValueError("each line must be 1-120 characters")
        return lines


# ------------------------------------------------------------------ normalisation


class Strength(Model):
    value: str
    unit: str | None


class Candidate(Model):
    label: str
    kind: str
    ingredients: list[str]
    ingredient_names: list[str]
    confidence: float
    method: str
    ref: str
    source: str


class NormalisedLine(Model):
    raw: str
    query: str
    status: Literal["resolved", "confirm", "unknown"]
    confidence: float
    best: Candidate | None
    candidates: list[Candidate]
    strengths: list[Strength]
    dose_form: str | None


class NormaliseResponse(Model):
    results: list[NormalisedLine]


class SearchHit(Model):
    label: str
    kind: str
    ingredients: list[str]
    ingredient_names: list[str]
    ref: str
    source: str


class SearchResponse(Model):
    query: str
    hits: list[SearchHit]


# ------------------------------------------------------------------ check


class Evidence(Model):
    dataset: str
    dataset_name: str
    dataset_version: str | None
    record_id: str
    url: str | None
    quote: str | None


class Finding(Model):
    id: str
    type: str
    severity: str
    medicines: list[str]
    drug_labels: list[str]
    ingredients: list[str]
    ingredient_ids: list[str]
    title: str
    simple: str
    professional: str
    consider: str
    evidence: list[Evidence]
    provenance: str
    confidence: str
    rule_id: str | None
    related: list[str]
    related_rules: list[str]


class CheckNote(Model):
    context: str
    medicine: str
    ingredient: str
    text: str
    evidence: Evidence


class RecallFlag(Model):
    medicine_id: str
    medicine_label: str
    match: str
    level: str
    region: str
    kind: str
    title: str
    simple: str
    consider: str
    product_description: str
    reason: str | None
    firm: str | None
    status: str | None
    report_date: date | None
    lot_info: str | None
    evidence: Evidence


class IngredientSummary(Model):
    medicine_id: str
    medicine_label: str
    region: str
    total: int
    recent: list[RecallFlag]


class ChecklistItem(Model):
    id: str
    check: str
    why: str
    source: str
    source_url: str | None


class Recalls(Model):
    flags: list[RecallFlag]
    ingredient_summaries: list[IngredientSummary]
    checklist: list[ChecklistItem]
    coverage_notes: list[str]


class StockResult(Model):
    id: str
    batch_checked: bool  # False: no batch, or too short to compare without false matches
    batch_flags: list[RecallFlag]  # official alerts that list this batch
    product_alerts: int  # alerts for the same product, other batches


class StockResponse(Model):
    results: list[StockResult]
    data_versions: list[DatasetVersion]


class Summary(Model):
    headline: str
    needs_attention: int
    worth_checking: int
    other: int
    checked_medicines: int
    unresolved: int


class Ingredient(Model):
    rxcui: str
    name: str


class CheckedMedicine(Model):
    id: str
    text: str
    label: str
    ingredients: list[Ingredient]
    how: str  # resolved | selected
    confidence: float | None
    batch: str | None


class UnresolvedMedicine(Model):
    id: str
    text: str
    status: Literal["confirm", "unknown"]
    candidates: list[Candidate]


class DatasetVersion(Model):
    code: str
    name: str
    version: str | None
    licence: str


class PatientSummary(Model):
    """What was checked for this patient, and any assumption made."""

    checked_for: list[str]  # plain phrases: "with asthma", "for older adults", ...
    egfr: float | None  # from creatinine, CKD-EPI 2021, adults only
    egfr_note: str | None
    assumptions: list[str]


class CheckResponse(Model):
    summary: Summary
    medicines: list[CheckedMedicine]
    unresolved: list[UnresolvedMedicine]
    findings: list[Finding]
    notes: list[CheckNote]
    recalls: Recalls
    no_known_issue_pairs: list[list[str]]
    # Ingredients with no interaction record in any dataset: their combinations could not be
    # checked, so silence about them is not reassurance.
    no_interaction_data: list[Ingredient] = []
    patient: PatientSummary | None = None
    disclaimer: str
    absence_note: str
    data_versions: list[DatasetVersion]


class ConditionOut(Model):
    key: str
    label: str


class ConditionGroupOut(Model):
    key: str
    label: str
    conditions: list[ConditionOut]


class ConditionsResponse(Model):
    groups: list[ConditionGroupOut]
    source: str


# ------------------------------------------------------------------ datasets


class DatasetInfo(Model):
    code: str
    name: str
    version: str | None
    source_url: str
    licence: str
    licence_url: str | None
    region: str | None
    downloaded_at: datetime | None
    record_count: int | None
    limitations: str | None
    last_ingest_status: str | None
    last_ingest_at: datetime | None


class DatasetsResponse(Model):
    datasets: list[DatasetInfo]
    non_commercial_notice: str


class OfflinePackMeta(Model):
    version: str
    generated_at: str
    download_bytes: int
    raw_bytes: int


# ------------------------------------------------------------------ OCR


class ScannedLine(Model):
    text: str
    ocr_confidence: float
    box: list[int]
    likely_medicine: bool
    status: Literal["resolved", "confirm", "unknown", "unreadable"]
    normalised: NormalisedLine | None
    crop_png_b64: str | None


class ScanResponse(Model):
    engine: str
    sends_image_off_device: bool
    lines: list[ScannedLine]
    warnings: list[str]
    skew_degrees: float
    millis: int


# ------------------------------------------------------------------ insights


class MonthCount(Model):
    month: date
    total: int
    by_class: dict[str, int]


class TopIngredient(Model):
    rxcui: str
    name: str
    alerts: int


class AlertInsightsResponse(Model):
    region: Literal["IN", "US"]
    start: date
    end: date
    total: int
    by_class: dict[str, int]
    months: list[MonthCount]
    top_ingredients: list[TopIngredient]
    linked_share: float
    sources: list[DatasetVersion]
    caveat: str


# ------------------------------------------------------------------ medicine profile


class ProfilePartner(Model):
    rxcui: str
    name: str
    severity: Literal["contraindicated", "major", "moderate", "minor", "unknown"]
    datasets: list[str]


class ProfileAlert(Model):
    region: str
    classification: str | None
    product_description: str
    lot_info: str | None
    reason: str | None
    report_date: date | None
    dataset: str
    record_id: str
    url: str | None


class IngredientProfileResponse(Model):
    rxcui: str
    name: str
    other_names: list[str]
    india_brands: list[str]
    us_brands: list[str]
    us_brand_total: int
    classes: list[dict[str, str]]
    rule_groups: list[str]
    interaction_counts: dict[str, int]
    serious_partners: list[ProfilePartner]  # contraindicated + major
    moderate_partners: list[ProfilePartner]
    context_contraindications: list[str]
    alerts_by_year: dict[str, dict[int, int]]
    recent_alerts: list[ProfileAlert]
    sources: list[DatasetVersion]
    absence_note: str
