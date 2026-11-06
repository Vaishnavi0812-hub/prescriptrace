"""Counting logic behind the Insights and Medicine profile screens (plain data)."""

from datetime import date

from app.core.insights import add_months, monthly_series, summarise_partners, top_counts


def test_monthly_series_fills_every_month_with_zeros() -> None:
    rows = [(date(2026, 1, 5), "NSQ"), (date(2026, 1, 20), "Spurious"), (date(2026, 3, 1), "NSQ")]
    series = monthly_series(rows, date(2026, 1, 1), date(2026, 3, 31))
    assert [(p.month, p.total) for p in series] == [
        (date(2026, 1, 1), 2),
        (date(2026, 2, 1), 0),
        (date(2026, 3, 1), 1),
    ]
    assert series[0].by_class == {"NSQ": 1, "Spurious": 1}
    assert series[1].by_class == {}


def test_add_months_crosses_years() -> None:
    assert add_months(date(2026, 1, 15), -1) == date(2025, 12, 1)
    assert add_months(date(2025, 11, 1), 14) == date(2027, 1, 1)


def test_partners_counted_once_at_their_most_severe_level() -> None:
    facts = [
        ("1", "amiodarone", "major", "ddinter"),
        ("1", "amiodarone", "contraindicated", "medrt"),
        ("2", "aspirin", "moderate", "ddinter"),
        ("3", "Zinc", "unknown", "ddinter"),
    ]
    summary = summarise_partners(facts)
    assert summary.counts == {"contraindicated": 1, "moderate": 1, "unknown": 1}
    first = summary.partners[0]
    assert (first.name, first.severity) == ("amiodarone", "contraindicated")
    assert first.datasets == ("ddinter", "medrt")
    assert [p.name for p in summary.partners] == ["amiodarone", "aspirin", "Zinc"]


def test_top_counts_ranks_by_count_then_name() -> None:
    pairs = [("a", "Beta"), ("b", "Alpha"), ("a", "Beta"), ("b", "Alpha"), ("c", "Gamma")]
    assert top_counts(pairs, 2) == [("b", "Alpha", 2), ("a", "Beta", 2)]
