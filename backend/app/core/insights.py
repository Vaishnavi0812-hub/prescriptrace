"""Aggregations behind the Insights and Medicine profile screens (pure; no web or database).

Everything here counts records that exist in our datasets. A count of alerts is a count of
reports, not a quality rate: commonly used medicines are sampled and tested more often.
"""

from __future__ import annotations

from collections import Counter, defaultdict
from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import date

from app.core.engine.model import SEVERITY_RANK


@dataclass(frozen=True)
class MonthPoint:
    month: date  # first day of the month
    total: int
    by_class: dict[str, int]


def month_start(day: date) -> date:
    return day.replace(day=1)


def add_months(day: date, months: int) -> date:
    index = day.year * 12 + day.month - 1 + months
    return date(index // 12, index % 12 + 1, 1)


def monthly_series(
    rows: Iterable[tuple[date, str | None]], start: date, end: date
) -> list[MonthPoint]:
    """One point per month from start to end inclusive, zero-filled (gaps are real zeros in the
    data we hold, so the axis never skips a month)."""
    counts: dict[date, Counter[str]] = defaultdict(Counter)
    for day, classification in rows:
        counts[month_start(day)][classification or "Unclassified"] += 1
    out = []
    month = month_start(start)
    while month <= month_start(end):
        by_class = dict(sorted(counts.get(month, Counter()).items()))
        out.append(MonthPoint(month, sum(by_class.values()), by_class))
        month = add_months(month, 1)
    return out


@dataclass(frozen=True)
class Partner:
    rxcui: str
    name: str
    severity: str  # most severe level across the pair's records
    datasets: tuple[str, ...]


@dataclass
class InteractionSummary:
    counts: dict[str, int] = field(default_factory=dict)  # severity -> distinct partners
    partners: list[Partner] = field(default_factory=list)  # most severe first, then by name


def summarise_partners(facts: Iterable[tuple[str, str, str, str]]) -> InteractionSummary:
    """facts: (partner rxcui, partner name, severity, dataset code). One partner may have records
    from several datasets with different severities; the most severe one counts (as in the
    interaction engine)."""
    best: dict[str, tuple[str, str, set[str]]] = {}
    for rxcui, name, severity, dataset in facts:
        current = best.get(rxcui)
        if current is None or SEVERITY_RANK[severity] < SEVERITY_RANK[current[1]]:
            best[rxcui] = (name, severity, {dataset} | (current[2] if current else set()))
        else:
            current[2].add(dataset)
    partners = sorted(
        (Partner(rx, name, sev, tuple(sorted(ds))) for rx, (name, sev, ds) in best.items()),
        key=lambda p: (SEVERITY_RANK[p.severity], p.name.lower()),
    )
    counts = Counter(p.severity for p in partners)
    return InteractionSummary({s: counts[s] for s in SEVERITY_RANK if counts[s]}, partners)


def top_counts(pairs: Iterable[tuple[str, str]], limit: int) -> list[tuple[str, str, int]]:
    """(key, label) per record → the most frequent keys: [(key, label, count)], ties by label."""
    counts: Counter[str] = Counter()
    labels: dict[str, str] = {}
    for key, label in pairs:
        counts[key] += 1
        labels[key] = label
    ranked = sorted(counts.items(), key=lambda kv: (-kv[1], labels[kv[0]].lower()))
    return [(key, labels[key], n) for key, n in ranked[:limit]]
