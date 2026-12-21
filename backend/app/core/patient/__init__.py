"""Patient profile → what the engine checks (pure: no database or web imports).

The profile holds clinical facts only, never names or ID numbers (CLAUDE.md rule 5). Each answer
maps to sourced data: conditions to VA MED-RT "contraindicated with" diseases (conditions.yaml),
breastfeeding and age to MED-RT concepts, and an optional serum creatinine to an eGFR with the
published CKD-EPI 2021 equation. Nothing here predicts outcomes; it decides which sourced
warnings apply to this patient (ADR-026).
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Any

import yaml

CONDITIONS_FILE = Path(__file__).with_name("conditions.yaml")
# Text of a MED-RT disease contraindication note; the disease name follows it.
CI_PREFIX = "Listed as contraindicated in: "
REDUCED_EGFR = 60.0  # mL/min/1.73m², below this: CKD stage 3 or worse (KDIGO)
EGFR_MIN_AGE = 18  # CKD-EPI is validated for adults only


@dataclass(frozen=True)
class Condition:
    key: str
    label: str
    group: str
    when: str  # finishes "<medicine> is listed as not suitable ..."
    medrt: tuple[str, ...]


@dataclass(frozen=True)
class AgeRule:
    min: int
    max: int
    when: str
    medrt: tuple[str, ...]


@dataclass(frozen=True)
class ConditionCatalogue:
    version: int
    groups: tuple[tuple[str, str], ...]  # (key, label) in display order
    conditions: dict[str, Condition]
    breastfeeding: Condition
    ages: tuple[AgeRule, ...]

    def all_medrt_names(self) -> set[str]:
        names = {n for c in self.conditions.values() for n in c.medrt}
        names |= set(self.breastfeeding.medrt)
        return names | {n for a in self.ages for n in a.medrt}


@dataclass(frozen=True)
class PatientCondition:
    """One thing about this patient that MED-RT diseases are checked against."""

    key: str
    when: str
    medrt: tuple[str, ...]


@lru_cache
def load_conditions(path: Path = CONDITIONS_FILE) -> ConditionCatalogue:
    with path.open(encoding="utf-8") as fh:
        raw: dict[str, Any] = yaml.safe_load(fh)
    groups, conditions = [], {}
    for group in raw["groups"]:
        groups.append((str(group["key"]), str(group["label"])))
        for c in group["conditions"]:
            key = str(c["key"])
            if key in conditions:
                raise ValueError(f"duplicate condition key {key}")
            conditions[key] = Condition(
                key, str(c["label"]), str(group["key"]), str(c["when"]), tuple(c["medrt"])
            )
    derived = raw["derived"]
    bf = derived["breastfeeding"]
    return ConditionCatalogue(
        version=int(raw["version"]),
        groups=tuple(groups),
        conditions=conditions,
        breastfeeding=Condition(
            "breastfeeding", "Breastfeeding", "derived", str(bf["when"]), tuple(bf["medrt"])
        ),
        ages=tuple(
            AgeRule(int(a["min"]), int(a["max"]), str(a["when"]), tuple(a["medrt"]))
            for a in derived["ages"]
        ),
    )


def patient_conditions(
    keys: list[str],
    *,
    age_years: int | None,
    breastfeeding: bool,
    catalogue: ConditionCatalogue | None = None,
) -> tuple[PatientCondition, ...]:
    """The selected conditions plus those implied by age and breastfeeding."""
    cat = catalogue or load_conditions()
    unknown = [k for k in keys if k not in cat.conditions]
    if unknown:
        raise ValueError(f"unknown condition(s): {unknown}")
    out = [PatientCondition(k, cat.conditions[k].when, cat.conditions[k].medrt) for k in keys]
    if breastfeeding:
        out.append(
            PatientCondition("breastfeeding", cat.breastfeeding.when, cat.breastfeeding.medrt)
        )
    if age_years is not None:
        out += [
            PatientCondition(f"age:{a.min}-{a.max}", a.when, a.medrt)
            for a in cat.ages
            if a.min <= age_years <= a.max
        ]
    return tuple(dict.fromkeys(out))


def egfr_ckd_epi_2021(creatinine_mg_dl: float, age_years: int, sex: str) -> float | None:
    """eGFR (mL/min/1.73m²) by the race-free CKD-EPI 2021 creatinine equation (Inker et al.,
    N Engl J Med 2021;385:1737-49). None for children or when sex is not female/male, since the
    equation is defined only for adults with a sex coefficient."""
    if age_years < EGFR_MIN_AGE or sex not in ("female", "male") or creatinine_mg_dl <= 0:
        return None
    female = sex == "female"
    kappa, alpha = (0.7, -0.241) if female else (0.9, -0.302)
    ratio = creatinine_mg_dl / kappa
    egfr = (
        142
        * math.pow(min(ratio, 1.0), alpha)
        * math.pow(max(ratio, 1.0), -1.200)
        * math.pow(0.9938, age_years)
        * (1.012 if female else 1.0)
    )
    return round(egfr, 1)
