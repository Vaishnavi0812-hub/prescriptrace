"""Patient profile: condition catalogue, derived conditions, eGFR and engine matching (no DB)."""

import pytest

from app.core.engine import ContextFact, KnowledgeSnapshot, Medicine, PatientContext, check
from app.core.engine.templates import FORBIDDEN_PHRASES
from app.core.patient import CI_PREFIX, egfr_ckd_epi_2021, load_conditions, patient_conditions


def test_catalogue_loads_with_unique_keys_and_groups() -> None:
    cat = load_conditions()
    assert len(cat.conditions) >= 40
    assert {c.group for c in cat.conditions.values()} == {key for key, _ in cat.groups}
    assert all(
        c.medrt and c.when.split()[0] in ("with", "after", "when") for c in cat.conditions.values()
    )


def test_age_and_breastfeeding_add_their_medrt_concepts() -> None:
    keys = lambda cs: [c.key for c in cs]  # noqa: E731
    assert keys(patient_conditions(["asthma"], age_years=40, breastfeeding=False)) == ["asthma"]
    assert keys(patient_conditions([], age_years=70, breastfeeding=False)) == ["age:65-130"]
    assert "breastfeeding" in keys(patient_conditions([], age_years=30, breastfeeding=True))
    assert keys(patient_conditions([], age_years=4, breastfeeding=False)) == ["age:2-5", "age:2-12"]
    with pytest.raises(ValueError):
        patient_conditions(["not_a_condition"], age_years=30, breastfeeding=False)


@pytest.mark.parametrize(
    ("creatinine", "age", "sex", "expected"),
    [(1.0, 50, "female", 68.6), (1.2, 60, "male", 69.2), (0.7, 30, "female", 119.2)],
)
def test_egfr_matches_the_ckd_epi_2021_equation(
    creatinine: float, age: int, sex: str, expected: float
) -> None:
    egfr = egfr_ckd_epi_2021(creatinine, age, sex)
    assert egfr is not None and abs(egfr - expected) < 0.3


def test_egfr_is_not_calculated_where_the_equation_does_not_apply() -> None:
    assert egfr_ckd_epi_2021(0.5, 10, "female") is None  # child
    assert egfr_ckd_epi_2021(1.0, 40, "other") is None  # no sex coefficient


# ---------------------------------------------------------------- engine

KB = KnowledgeSnapshot(
    names={"P": "propranolol", "PCM": "acetaminophen", "OX": "oxaprozin"},
    context=[
        ContextFact("P", "disease:D001249", "contraindication", f"{CI_PREFIX}Asthma", "medrt",
                    "MED-RT CI_with D001249", "Asthma"),
        ContextFact("OX", "disease:D000368", "contraindication", f"{CI_PREFIX}Aged", "medrt",
                    "MED-RT CI_with D000368", "Aged"),
    ],
)  # fmt: skip
MEDS = [Medicine("1", "Inderal 40", ("P",)), Medicine("2", "Dolo 650", ("PCM",)),
        Medicine("3", "Daypro", ("OX",))]  # fmt: skip


def findings(ctx: PatientContext):  # type: ignore[no-untyped-def]
    return [f for f in check(MEDS, KB, ctx).findings if f.type == "context"]


def test_a_condition_flags_only_medicines_contraindicated_with_it() -> None:
    asthma = patient_conditions(["asthma"], age_years=40, breastfeeding=False)
    [f] = findings(PatientContext(conditions=asthma))
    assert f.title == "Propranolol: listed as not suitable with asthma"
    assert f.severity == "contraindicated" and f.drug_labels == ("Inderal 40",)
    assert f.evidence[0].record_id == "MED-RT CI_with D001249"


def test_nothing_is_flagged_without_the_condition() -> None:
    assert findings(PatientContext()) == []
    adult = patient_conditions([], age_years=40, breastfeeding=False)
    assert findings(PatientContext(conditions=adult)) == []


def test_age_alone_can_flag_a_medicine() -> None:
    older = patient_conditions([], age_years=72, breastfeeding=False)
    [f] = findings(PatientContext(conditions=older))
    assert f.simple == "Oxaprozin is listed as not suitable for older adults."


def test_condition_wording_never_tells_anyone_to_stop() -> None:
    cat = load_conditions()
    text = " ".join([c.when for c in cat.conditions.values()] + [a.when for a in cat.ages]).lower()
    assert not [p for p in FORBIDDEN_PHRASES if p in text]
