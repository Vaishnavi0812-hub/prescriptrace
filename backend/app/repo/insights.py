"""Database reads for the Insights and Medicine profile screens (aggregation lives in core)."""

from __future__ import annotations

from collections import Counter, defaultdict
from dataclasses import dataclass
from datetime import UTC, date, datetime
from typing import Any

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, aliased

from app.core.engine import load_rules
from app.core.engine.engine import group_memberships
from app.core.insights import (
    InteractionSummary,
    MonthPoint,
    add_months,
    month_start,
    monthly_series,
    summarise_partners,
    top_counts,
)
from app.models import (
    Brand,
    BrandIngredient,
    ContextNote,
    Dataset,
    DrugClass,
    DrugName,
    IndiaBrand,
    IndiaBrandIngredient,
    Ingredient,
    IngredientClass,
    Interaction,
    Recall,
    RecallLink,
)
from app.repo.knowledge import load_snapshot

# ---------------------------------------------------------------- alert insights


@dataclass(frozen=True)
class AlertInsights:
    region: str
    start: date
    end: date
    series: list[MonthPoint]
    by_class: dict[str, int]
    total: int
    top_ingredients: list[tuple[str, str, int]]  # (rxcui, name, alerts)
    linked_share: float  # share of alerts linked to an ingredient (the rest: name not resolved)
    dataset_codes: list[str]


def alert_insights(session: Session, region: str, months: int) -> AlertInsights | None:
    newest = session.scalar(select(func.max(Recall.report_date)).where(Recall.region == region))
    oldest = session.scalar(select(func.min(Recall.report_date)).where(Recall.region == region))
    if newest is None or oldest is None:
        return None
    end = month_start(newest)
    start = max(month_start(oldest), add_months(end, -(months - 1))) if months else oldest
    in_range = (Recall.region == region, Recall.report_date >= month_start(start))
    rows = session.execute(select(Recall.report_date, Recall.classification).where(*in_range))
    series = monthly_series(((d, c) for d, c in rows.tuples() if d is not None), start, end)
    by_class: Counter[str] = Counter()
    for point in series:
        by_class.update(point.by_class)

    # One count per (alert, ingredient): an alert for a combination counts for each ingredient.
    linked = (
        session.execute(
            select(RecallLink.recall_id, Ingredient.rxcui, Ingredient.name)
            .join(Recall, Recall.id == RecallLink.recall_id)
            .join(Ingredient, Ingredient.rxcui == RecallLink.ingredient_rxcui)
            .where(*in_range)
            .distinct()
        )
        .tuples()
        .all()
    )
    top = top_counts(((rx, name) for _, rx, name in linked), limit=10)
    total = sum(by_class.values())
    codes = session.scalars(
        select(Dataset.code)
        .join(Recall, Recall.dataset_id == Dataset.id)
        .where(Recall.region == region)
        .distinct()
    ).all()
    return AlertInsights(
        region=region,
        start=month_start(start),
        end=end,
        series=series,
        by_class=dict(sorted(by_class.items())),
        total=total,
        top_ingredients=top,
        linked_share=round(len({r for r, _, _ in linked}) / total, 3) if total else 0.0,
        dataset_codes=sorted(codes),
    )


# ---------------------------------------------------------------- medicine profile


@dataclass(frozen=True)
class IngredientProfile:
    rxcui: str
    name: str
    other_names: list[str]
    india_brands: list[str]
    us_brands: list[str]
    us_brand_total: int
    classes: list[tuple[str, str]]  # (source, class name)
    rule_groups: list[str]  # labels of combination-rule groups this ingredient belongs to
    interactions: InteractionSummary
    context_contraindications: list[str]  # pregnancy | renal | hepatic ...
    alerts_by_year: dict[str, dict[int, int]]  # region -> year -> alerts (history, incl. expired)
    recent_alerts: list[dict[str, Any]]  # current (unexpired) alerts, newest first
    datasets: dict[str, tuple[str, str | None]]  # code -> (name, version)


def ingredient_profile(session: Session, rxcui: str) -> IngredientProfile | None:
    ingredient = session.get(Ingredient, rxcui)
    if ingredient is None:
        return None
    datasets = {d.id: d for d in session.scalars(select(Dataset))}
    code = {i: d.code for i, d in datasets.items()}

    other_names = sorted(
        set(
            session.scalars(
                select(DrugName.text).where(
                    DrugName.ingredient_rxcui == rxcui, DrugName.kind == "synonym"
                )
            )
        )
    )
    india = sorted(
        set(
            session.scalars(
                select(IndiaBrand.brand)
                .join(IndiaBrandIngredient, IndiaBrandIngredient.india_brand_id == IndiaBrand.id)
                .where(IndiaBrandIngredient.ingredient_rxcui == rxcui)
            )
        )
    )
    us_query = (
        select(Brand.name)
        .join(BrandIngredient, BrandIngredient.brand_rxcui == Brand.rxcui)
        .where(BrandIngredient.ingredient_rxcui == rxcui)
    )
    us_all = sorted(set(session.scalars(us_query)))
    classes = sorted(
        {
            (dc.source, dc.name)
            for ic, dc in session.execute(
                select(IngredientClass, DrugClass)
                .join(DrugClass, DrugClass.id == IngredientClass.drug_class_id)
                .where(
                    IngredientClass.ingredient_rxcui == rxcui,
                    IngredientClass.review_status.in_(("auto", "accepted")),
                    DrugClass.source.in_(("EPC", "ATC", "LABEL_FLAG")),
                )
            ).tuples()
        }
    )
    # The same class can come from FDA (EPC) and WHO ATC with slightly different wording
    # ("Vitamin K Antagonist" / "Vitamin K antagonists"): show it once, FDA name first.
    seen_names: set[str] = set()
    unique_classes = []
    for source, name in sorted(classes, key=lambda c: (c[0] != "EPC", c[1])):
        key = name.casefold().rstrip("s")
        if key not in seen_names:
            seen_names.add(key)
            unique_classes.append((source, name))
    classes = unique_classes
    rules = load_rules()
    memberships = group_memberships(load_snapshot(session, [rxcui]), rules)
    rule_groups = sorted(rules.groups[k].label for k, members in memberships.items() if members)

    partner = aliased(Ingredient)
    facts = []
    for side, other in (
        (Interaction.ingredient_a, Interaction.ingredient_b),
        (Interaction.ingredient_b, Interaction.ingredient_a),
    ):
        rows = session.execute(
            select(partner.rxcui, partner.name, Interaction.severity, Interaction.dataset_id)
            .join(partner, partner.rxcui == other)
            .where(side == rxcui)
        ).tuples()
        facts += [(rx, name, sev, code[ds]) for rx, name, sev, ds in rows]
    interactions = summarise_partners(facts)

    contexts = sorted(
        set(
            session.scalars(
                select(ContextNote.context).where(
                    ContextNote.ingredient_rxcui == rxcui, ContextNote.kind == "contraindication"
                )
            )
        )
    )

    alert_rows = session.execute(
        select(Recall.region, Recall.report_date)
        .join(RecallLink, RecallLink.recall_id == Recall.id)
        .where(RecallLink.ingredient_rxcui == rxcui)
        .distinct()
    ).tuples()
    by_year: dict[str, Counter[int]] = defaultdict(Counter)
    for region, day in alert_rows:
        if day is not None:
            by_year[region][day.year] += 1

    this_month = datetime.now(UTC).date().replace(day=1)
    recent = [
        {
            "region": r.region,
            "classification": r.classification,
            "product_description": r.product_description or "",
            "lot_info": r.lot_info,
            "reason": r.reason,
            "report_date": r.report_date,
            "dataset": code[r.dataset_id],
            "record_id": r.source_record_id,
            "url": r.source_url,
        }
        for r in session.scalars(
            select(Recall)
            .join(RecallLink, RecallLink.recall_id == Recall.id)
            .where(
                RecallLink.ingredient_rxcui == rxcui,
                or_(Recall.expires_on.is_(None), Recall.expires_on >= this_month),
            )
            .order_by(Recall.report_date.desc(), Recall.id)
            .distinct()
            .limit(8)
        )
    ]
    return IngredientProfile(
        rxcui=rxcui,
        name=ingredient.name,
        other_names=other_names,
        india_brands=india,
        us_brands=us_all[:12],
        us_brand_total=len(us_all),
        classes=classes,
        rule_groups=rule_groups,
        interactions=interactions,
        context_contraindications=contexts,
        alerts_by_year={r: dict(sorted(c.items())) for r, c in sorted(by_year.items())},
        recent_alerts=recent,
        datasets={d.code: (d.name, d.version) for d in datasets.values()},
    )
