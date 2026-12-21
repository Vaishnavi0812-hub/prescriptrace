"""Run one safety check: resolve items → interaction engine → recall flags → headline.

Items that are not confidently resolved and have no user selection are NOT guessed: they are
returned as unresolved (with candidates) and left out of the check until the user picks one.
"""

from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy.orm import Session

from app.core.engine import Allergy, Medicine, PatientContext, check
from app.core.engine import templates as t
from app.core.engine.model import CheckResult
from app.core.normalise import NormalisedLine, Normaliser
from app.core.patient import REDUCED_EGFR, egfr_ckd_epi_2021, patient_conditions
from app.core.recalls import MedicineRef, RecallResult, check_recalls
from app.core.recalls.match import normalise_batch
from app.core.summary import Summary, summarise
from app.repo.knowledge import load_snapshot, without_interaction_data
from app.repo.recalls import load_recalls
from app.schemas import api

DISCLAIMER = (
    "PrescripTrace is decision support, not a diagnostic or prescribing tool. It does not detect "
    "fake medicines; it checks official alert lists. Consider confirming with the prescriber."
)
ABSENCE_NOTE = (
    '"No known issues" means nothing was found in the datasets we use. It is not proof that a '
    "combination is safe."
)


class SelectionError(ValueError):
    """The client sent an ingredient we do not know."""


@dataclass
class _Resolved:
    item: api.CheckItem
    label: str
    ingredients: tuple[str, ...]
    how: str
    confidence: float | None
    ref: str | None


@dataclass
class CheckOutcome:
    summary: Summary
    medicines: list[_Resolved]
    unresolved: list[tuple[api.CheckItem, NormalisedLine]]
    result: CheckResult | None
    recalls: RecallResult | None
    no_interaction_data: tuple[str, ...] = ()  # RxCUIs with no interaction record at all
    patient: api.PatientSummary | None = None


def run_check(session: Session, normaliser: Normaliser, req: api.CheckRequest) -> CheckOutcome:
    known = normaliser.vocab.ingredient_names
    resolved: list[_Resolved] = []
    unresolved: list[tuple[api.CheckItem, NormalisedLine]] = []
    for item in req.items:
        if item.selection is not None:
            unknown = [rx for rx in item.selection.ingredients if rx not in known]
            if unknown:
                raise SelectionError(f"unknown ingredient id(s) {unknown} in item {item.id}")
            ingredients = tuple(sorted(set(item.selection.ingredients)))
            resolved.append(
                _Resolved(
                    item, item.selection.label, ingredients, "selected", None, item.selection.ref
                )
            )
            continue
        line = normaliser.normalise(item.text)
        if line.status == "resolved" and line.best is not None:
            best = line.best
            resolved.append(
                _Resolved(item, best.label, best.ingredients, "resolved", line.confidence, best.ref)
            )
        else:
            unresolved.append((item, line))

    allergies = tuple(
        Allergy(a.label, tuple(sorted(set(a.ingredients)))) for a in req.context.allergies
    )
    unknown_allergy = [rx for a in allergies for rx in a.ingredients if rx not in known]
    if unknown_allergy:
        raise SelectionError(f"unknown ingredient id(s) {unknown_allergy} in allergies")

    result: CheckResult | None = None
    recalls: RecallResult | None = None
    patient: api.PatientSummary | None = None
    if resolved:
        rxcuis = {rx for r in resolved for rx in r.ingredients}
        meds = [Medicine(r.item.id, r.item.text, r.ingredients) for r in resolved]
        ctx, patient = build_context(req.context, allergies)
        # Allergy ingredients are loaded too: their drug classes drive the same-group check.
        allergy_rxcuis = {rx for a in allergies for rx in a.ingredients}
        result = check(meds, load_snapshot(session, rxcuis | allergy_rxcuis), ctx)
        refs = [_medicine_ref(r) for r in resolved]
        records, datasets = load_recalls(session, rxcuis, [b for m in refs for b in m.brand_names])
        recalls = check_recalls(refs, records, datasets)
    gaps: tuple[str, ...] = ()
    if result is not None and len(resolved) > 1:
        flagged = {rx for f in result.findings for rx in f.ingredient_ids}
        gaps = tuple(sorted(without_interaction_data(session, rxcuis) - flagged))
    summary = summarise(result, recalls, len(resolved), len(unresolved))
    return CheckOutcome(summary, resolved, unresolved, result, recalls, gaps, patient)


def build_context(
    c: api.Context, allergies: tuple[Allergy, ...]
) -> tuple[PatientContext, api.PatientSummary]:
    """The engine's patient context from the form answers, plus a summary of what was checked.
    Unknown kidney or liver status is checked as if impaired (the safer side), and said so."""
    assumptions: list[str] = []
    age_group = c.age_group
    if c.age_years is not None:
        age_group = "child" if c.age_years < 18 else "older" if c.age_years >= 65 else "adult"

    egfr = None
    egfr_note = None
    if c.creatinine_mg_dl is not None:
        if c.age_years is not None and c.sex is not None:
            egfr = egfr_ckd_epi_2021(c.creatinine_mg_dl, c.age_years, c.sex)
        if egfr is None:
            egfr_note = t.PATIENT_SUMMARY["egfr_not_calculated"]
        else:
            egfr_note = t.PATIENT_SUMMARY["egfr"].format(
                egfr=f"{egfr:.0f}", creatinine=f"{c.creatinine_mg_dl:g}"
            )

    pregnant = c.pregnant or c.pregnancy in ("yes", "unknown")
    if c.pregnancy == "unknown":
        assumptions.append(t.PATIENT_SUMMARY["pregnancy_unknown"])
    # A measured eGFR answers "don't know" about the kidneys; otherwise "don't know" is checked
    # as if impaired.
    kidney_unknown = c.kidney == "unknown" and egfr is None
    renal = c.renal or c.kidney == "yes" or kidney_unknown
    if kidney_unknown:
        assumptions.append(t.PATIENT_SUMMARY["kidney_unknown"])
    if egfr is not None and egfr < REDUCED_EGFR and not renal:
        renal = True
        assumptions.append(t.PATIENT_SUMMARY["egfr_low"].format(limit=f"{REDUCED_EGFR:.0f}"))
    hepatic = c.hepatic or c.liver in ("yes", "unknown")
    if c.liver == "unknown":
        assumptions.append(t.PATIENT_SUMMARY["liver_unknown"])

    try:
        conditions = patient_conditions(
            c.conditions, age_years=c.age_years, breastfeeding=c.breastfeeding
        )
    except ValueError as exc:  # a condition key the catalogue does not have
        raise SelectionError(str(exc)) from exc
    context = PatientContext(
        age_group=age_group,
        pregnant=pregnant,
        renal=renal,
        hepatic=hepatic,
        allergies=allergies,
        conditions=conditions,
    )
    checked = [
        *(t.CONTEXT_WHEN[x] for x in sorted(context.active())),
        *(p.when for p in conditions),
    ]
    if allergies:
        checked.append(t.PATIENT_SUMMARY["allergies"])
    summary = api.PatientSummary(
        checked_for=list(dict.fromkeys(checked)),
        egfr=egfr,
        egfr_note=egfr_note,
        assumptions=assumptions,
    )
    return context, summary


def check_stock(
    session: Session, normaliser: Normaliser, items: list[api.StockItem]
) -> list[api.StockResult]:
    """Shelf stock against the official alert lists: batch matches, and how many alerts name the
    same product. Same matching rules as a normal check; no interactions, no patient."""
    known = normaliser.vocab.ingredient_names
    refs = []
    for item in items:
        sel = item.selection
        unknown = [rx for rx in sel.ingredients if rx not in known]
        if unknown:
            raise SelectionError(f"unknown ingredient id(s) {unknown} in item {item.id}")
        as_check = api.CheckItem(id=item.id, text=sel.label, selection=sel, batch=item.batch)
        ingredients = tuple(sorted(set(sel.ingredients)))
        refs.append(
            _medicine_ref(_Resolved(as_check, sel.label, ingredients, "selected", None, sel.ref))
        )
    records, datasets = load_recalls(
        session,
        {rx for r in refs for rx in r.ingredients},
        [b for r in refs for b in r.brand_names],
    )
    flags = check_recalls(refs, records, datasets).flags
    return [
        api.StockResult(
            id=r.id,
            batch_checked=normalise_batch(r.batch) is not None,
            batch_flags=[
                api.RecallFlag.model_validate(f)
                for f in flags
                if f.medicine_id == r.id and f.match == "batch"
            ],
            product_alerts=sum(f.medicine_id == r.id and f.match == "product" for f in flags),
        )
        for r in refs
    ]


BRAND_KINDS = ("brand:", "india_brand:", "product:")


def _medicine_ref(r: _Resolved) -> MedicineRef:
    products = (r.ref.split(":", 1)[1],) if r.ref and r.ref.startswith("product:") else ()
    # Brand matching only for medicines identified as a brand. A generic ("Warfarin 5mg") would
    # otherwise "match" US recall records whose brand field holds the generic name.
    is_brand = bool(r.ref and r.ref.startswith(BRAND_KINDS))
    return MedicineRef(
        id=r.item.id,
        label=r.item.text,
        ingredients=r.ingredients,
        brand_names=(r.item.text, r.label) if is_brand else (),
        product_rxcuis=products,
        batch=r.item.batch,
    )
