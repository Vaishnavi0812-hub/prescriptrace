"""Offline pack builder, and the shared test vectors for the TypeScript offline engine.

The vectors file holds a pack built from the hand-made snapshot in test_engine.py plus, for a
set of medicine lists, the exact result of the Python engine on the same data. The frontend
test (src/lib/offline/engine.test.ts) runs the TypeScript engine on that pack and must produce
identical findings. If the engine or pack changes, regenerate with:

    UPDATE_VECTORS=1 pytest tests/unit/test_offline_pack.py
"""

from __future__ import annotations

import json
import os
from dataclasses import asdict, replace
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from app.core.engine import Allergy, ContextFact, InteractionFact, Medicine, check, load_rules
from app.core.normalise.vocab import Entry
from app.core.offline_pack import build_pack
from app.core.patient import CI_PREFIX
from app.schemas import api
from app.services.check_service import build_context
from tests.unit.test_engine import KB, fact

VECTORS = Path(__file__).parent.parent / "vectors" / "offline_engine.json"
FIXED_TIME = datetime(2026, 1, 1, tzinfo=UTC)


def _disease(rx: str, mesh: str, name: str) -> ContextFact:
    text = f"{CI_PREFIX}{name}"
    ref = f"MED-RT CI_with {mesh}"
    return ContextFact(rx, f"disease:{mesh}", "contraindication", text, "medrt", ref, name)


# Offline data never includes label quotes; the snapshot gets two extra pairs that must be left
# out (a moderate pair with an uncommon ingredient, a minor pair) and one disease nobody can pick.
CONTEXT = [
    *(f for f in KB.context if f.kind == "contraindication"),
    ContextFact("MET", "renal", "contraindication", f"{CI_PREFIX}Kidney Failure, Chronic",
                "medrt", "MED-RT CI_with D007676"),
    ContextFact("PCM", "hepatic", "contraindication", f"{CI_PREFIX}Liver Failure", "medrt",
                "MED-RT CI_with D017093"),
    _disease("IB", "D001249", "Asthma"),
    _disease("IB", "D000368", "Aged"),
    _disease("TRA", "D007774", "Lactation"),
    _disease("TRA", "D002648", "Child"),
    _disease("W", "D999999", "A disease the form does not offer"),
]  # fmt: skip
SNAPSHOT = replace(
    KB,
    context=CONTEXT,
    labels={},
    interactions=[*KB.interactions, fact("MET", "FUR", "moderate"), fact("TEL", "FUR", "minor")],
)
COMMON = set(KB.names) - {"MET"}
ENTRIES = [
    Entry("Warfarin", "warfarin", "ingredient", ("W",), "ingredient:W", "rxnorm"),
    Entry("Brufen", "brufen", "india_brand", ("IB",), "india_brand:1", "india_brands"),
    Entry("Zerodol-P", "zerodol p", "india_brand", ("ACE", "PCM"), "india_brand:2", "india_brands"),
    Entry("Paracetamol", "paracetamol", "synonym", ("PCM",), "synonym:PCM", "inn_synonyms"),
    Entry("warfarin sodium", "warfarin sodium", "precise", ("W",), "x:1", "rxnorm"),  # not fuzzy
]

CASES: list[tuple[str, list[tuple[str, str, tuple[str, ...]]]]] = [
    ("major pair", [("1", "Warfarin 5", ("W",)), ("2", "Brufen 400", ("IB",))]),
    ("two sources", [("1", "Amiodarone", ("AMI",)), ("2", "Levofloxacin", ("LEV",))]),
    ("moderate common", [("1", "Warfarin", ("W",)), ("2", "Crocin", ("PCM",))]),
    ("moderate uncommon left out", [("1", "Metformin", ("MET",)), ("2", "Lasix", ("FUR",))]),
    (
        "minor and unknown left out",
        [
            ("1", "Telma", ("TEL",)),
            ("2", "Lasix", ("FUR",)),
            ("3", "Brufen", ("IB",)),
            ("4", "Zerodol", ("ACE",)),
        ],
    ),
    ("duplicate ingredient", [("1", "Crocin", ("PCM",)), ("2", "Zerodol-P", ("ACE", "PCM"))]),
    (
        "duplicate class + merge",
        [("1", "Brufen", ("IB",)), ("2", "Zerodol", ("ACE",)), ("3", "Warfarin", ("W",))],
    ),
    (
        "bleeding cumulative",
        [
            ("1", "Warfarin", ("W",)),
            ("2", "Ecosprin", ("AS",)),
            ("3", "Clopilet", ("CL",)),
            ("4", "Brufen", ("IB",)),
        ],
    ),
    (
        "serotonergic",
        [
            ("1", "Sertraline", ("SER",)),
            ("2", "Tramadol", ("TRA",)),
            ("3", "Ondansetron", ("OND",)),
        ],
    ),
    (
        "qt with rejected flag",
        [("1", "Azithral", ("AZI",)), ("2", "Ondansetron", ("OND",)), ("3", "Metformin", ("MET",))],
    ),
    (
        "sedation",
        [("1", "Valium", ("DIA",)), ("2", "Morphine", ("MOR",)), ("3", "Tramadol", ("TRA",))],
    ),
    (
        "potassium",
        [("1", "Lisinopril", ("LIS",)), ("2", "Aldactone", ("SPI",)), ("3", "Telma", ("TEL",))],
    ),
    ("merge: potassium pair", [("1", "Lisinopril", ("LIS",)), ("2", "Aldactone", ("SPI",))]),
    ("merge: bleeding pair", [("1", "Warfarin", ("W",)), ("2", "Ecosprin", ("AS",))]),
    ("merge: serotonin pair", [("1", "Sertraline", ("SER",)), ("2", "Tramadol", ("TRA",))]),
    ("nothing known", [("1", "Metformin", ("MET",)), ("2", "Telma", ("TEL",))]),
    ("single medicine", [("1", "Warfarin", ("W",))]),
]


# Patient cases (ADR-027): (name, medicines, the request's context). Same build_context as online.
IBU = [("1", "Brufen", ("IB",)), ("2", "Metformin", ("MET",))]
PATIENT_CASES: list[tuple[str, list[tuple[str, str, tuple[str, ...]]], dict[str, Any]]] = [
    ("healthy adult", IBU, {"age_years": 40, "sex": "male", "kidney": "no", "liver": "no"}),
    ("pregnant", IBU, {"age_years": 28, "sex": "female", "pregnancy": "yes"}),
    ("pregnancy unknown", IBU, {"age_years": 28, "sex": "female", "pregnancy": "unknown"}),
    ("asthma and older", IBU, {"age_years": 70, "sex": "male", "conditions": ["asthma"]}),
    ("kidney unknown", IBU, {"age_years": 50, "sex": "male", "kidney": "unknown"}),
    (
        "kidney unknown but measured normal",
        IBU,
        {"age_years": 50, "sex": "male", "kidney": "unknown", "creatinine_mg_dl": 0.9},
    ),
    (
        "low egfr",
        IBU,
        {"age_years": 68, "sex": "female", "kidney": "no", "creatinine_mg_dl": 1.6},
    ),
    ("creatinine in a child", IBU, {"age_years": 9, "sex": "female", "creatinine_mg_dl": 0.5}),
    ("liver unknown", [("1", "Crocin", ("PCM",))], {"age_years": 50, "liver": "unknown"}),
    (
        "breastfeeding",
        [("1", "Tramadol", ("TRA",))],
        {"age_years": 30, "sex": "female", "breastfeeding": True},
    ),
    ("child", [("1", "Tramadol", ("TRA",))], {"age_years": 4, "sex": "male"}),
    (
        "allergy same ingredient",
        IBU,
        {"age_years": 40, "allergies": [{"label": "Combiflam", "ingredients": ["91", "92"]}]},
    ),
    (
        "allergy same group",
        [("1", "Zerodol-P", ("ACE", "PCM")), ("2", "Warfarin", ("W",))],
        {"age_years": 40, "allergies": [{"label": "Brufen", "ingredients": ["91"]}]},
    ),
]
# The API accepts only digits as RxCUIs; the hand-made snapshot uses letters.
RX = {"91": "IB", "92": "PCM"}


def _pack() -> dict[str, Any]:
    return build_pack(SNAPSHOT, ENTRIES, load_rules(), COMMON, generated_at=FIXED_TIME)


def _pairs_in(pack: dict[str, Any]) -> set[tuple[str, str]]:
    rx = [row[0] for row in pack["ingredients"]]
    return {(rx[a], rx[b]) for a, b, _ in pack["pairs"]}


def _facts_from(pack: dict[str, Any]) -> list[InteractionFact]:
    """Decode the pack's pairs back into engine facts (also checks the encoding is lossless)."""
    rx = [row[0] for row in pack["ingredients"]]
    out = []
    for a, b, facts in pack["pairs"]:
        for ds, sev, ref, url, *quote in facts:
            out.append(
                InteractionFact(
                    rx[a],
                    rx[b],
                    pack["severities"][sev],
                    "structured",
                    pack["pair_datasets"][ds],
                    ref,
                    None if url is None else pack["url_prefixes"][ds] + url,
                    quote[0] if quote else None,
                )
            )
    return out


def _vectors() -> dict[str, Any]:
    pack = _pack()
    offline_kb = replace(SNAPSHOT, interactions=_facts_from(pack))
    cases = []
    for name, meds in CASES:
        result = check([Medicine(*m) for m in meds], offline_kb)
        cases.append(
            {
                "name": name,
                "medicines": [
                    {"id": i, "label": label, "ingredients": list(rx)} for i, label, rx in meds
                ],
                "expected": {
                    "findings": [asdict(f) for f in result.findings],
                    "checked_pairs": result.checked_pairs,
                    "no_known_issue_pairs": result.no_known_issue_pairs,
                    "counts": result.counts,
                },
            }
        )
    patient_cases = []
    for name, meds, request in PATIENT_CASES:
        req = api.Context(**request)
        allergies = tuple(
            Allergy(a.label, tuple(sorted(RX[i] for i in a.ingredients))) for a in req.allergies
        )
        context, summary = build_context(req, allergies)
        result = check([Medicine(*m) for m in meds], offline_kb, context)
        sent = req.model_dump()
        sent["allergies"] = [
            {"label": a.label, "ingredients": list(a.ingredients)} for a in allergies
        ]
        patient_cases.append(
            {
                "name": name,
                "medicines": [
                    {"id": i, "label": label, "ingredients": list(rx)} for i, label, rx in meds
                ],
                "context": sent,
                "expected": {
                    "findings": [asdict(f) for f in result.findings],
                    "summary": summary.model_dump(),
                },
            }
        )
    # Round-trip through JSON so tuples compare equal to the stored lists.
    return json.loads(json.dumps({"pack": pack, "cases": cases, "patient_cases": patient_cases}))


def test_vectors_are_current() -> None:
    current = _vectors()
    if os.environ.get("UPDATE_VECTORS") == "1":
        VECTORS.parent.mkdir(exist_ok=True)
        text = json.dumps(current, indent=1, sort_keys=True, ensure_ascii=False) + "\n"
        VECTORS.write_text(text, encoding="utf-8", newline="\n")
    stored = json.loads(VECTORS.read_text(encoding="utf-8"))
    assert stored == current, "offline vectors are stale: run with UPDATE_VECTORS=1"


def test_pack_facts_match_the_snapshot() -> None:
    def key(f: InteractionFact) -> tuple[Any, ...]:  # pairs are unordered
        return (*sorted((f.a, f.b)), f.severity, f.dataset, f.source_ref, f.source_url)

    kept = _pairs_in(_pack())
    expected = {key(f) for f in SNAPSHOT.interactions if tuple(sorted((f.a, f.b))) in kept}
    assert {key(f) for f in _facts_from(_pack())} == expected


def test_patient_cases_really_test_something() -> None:
    by_name = {c["name"]: c["expected"] for c in _vectors()["patient_cases"]}
    types = {n: [f["type"] for f in e["findings"]] for n, e in by_name.items()}
    assert "context" not in types["healthy adult"] and "allergy" not in types["healthy adult"]
    for name in ("pregnant", "asthma and older", "low egfr", "liver unknown", "breastfeeding"):
        assert "context" in types[name], name
    assert "context" not in types["kidney unknown but measured normal"]
    rules = {f["rule_id"] for n in types if "allergy" in n for f in by_name[n]["findings"]}
    assert {"ALLERGY_INGREDIENT", "ALLERGY_GROUP"} <= rules


def test_diseases_nobody_can_select_are_left_out() -> None:
    names = {row[2] for row in _pack()["patient"]["facts"]}
    assert "Asthma" in names and "A disease the form does not offer" not in names


def test_pair_selection() -> None:
    kept = _pairs_in(_pack())
    assert ("IB", "W") in kept  # major
    assert ("PCM", "W") in kept  # moderate, both common
    assert ("FUR", "MET") not in kept  # moderate, metformin not common
    assert ("FUR", "TEL") not in kept  # minor
    assert ("ACE", "IB") not in kept  # ungraded


def test_every_source_record_and_url_survive() -> None:
    pack = _pack()
    rx = [row[0] for row in pack["ingredients"]]
    for a, b, facts in pack["pairs"]:
        if {rx[a], rx[b]} == {"AMI", "LEV"}:
            assert sorted(pack["pair_datasets"][f[0]] for f in facts) == ["ddinter", "medrt"]
            for f in facts:
                prefix = pack["url_prefixes"][f[0]]
                assert prefix + f[3] == "https://x/AMI"


def test_group_membership_comes_from_the_engine() -> None:
    pack = _pack()
    rx = [row[0] for row in pack["ingredients"]]
    qt = {rx[i] for i, _ in pack["groups"]["qt_prolonging"]["members"]}
    assert {"AZI", "OND", "SER"} <= qt
    assert "MET" not in qt  # rejected label flag
    assert "AS" not in {rx[i] for i, _ in pack["groups"]["opioid"]["members"]}  # N02AJ trap
    (azi_evidence,) = [ev for i, ev in pack["groups"]["qt_prolonging"]["members"] if rx[i] == "AZI"]
    assert azi_evidence[0]["dataset"] == "openfda_label" and azi_evidence[0]["url"]


def test_names_only_searchable_kinds() -> None:
    names = {row[0] for row in _pack()["names"]}
    assert {"Brufen", "Zerodol-P", "Paracetamol", "Warfarin"} <= names
    assert "warfarin sodium" not in names


def test_version_changes_with_content() -> None:
    a = _pack()
    b = build_pack(SNAPSHOT, ENTRIES[:2], load_rules(), COMMON, generated_at=FIXED_TIME)
    assert a["version"] != b["version"]
    assert a["version"] == _pack()["version"]
