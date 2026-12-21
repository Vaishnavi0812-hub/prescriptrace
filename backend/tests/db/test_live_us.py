"""Live US refresh: only reports we do not have are added (inside a rolled-back transaction, so
the real data is never changed by this test)."""

from collections.abc import Iterator
from typing import Any

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import get_engine
from app.ingest import openfda_recalls
from app.models import Dataset, Recall, RecallLink
from app.services.live_alerts import load_alerts


@pytest.fixture
def session(require_db: None) -> Iterator[Session]:
    conn = get_engine().connect()
    outer = conn.begin()
    s = Session(bind=conn, join_transaction_mode="create_savepoint")
    try:
        yield s
    finally:
        s.close()
        outer.rollback()
        conn.close()


def report(number: str, description: str) -> dict[str, Any]:
    return {
        "recall_number": number,
        "product_type": "Drugs",
        "classification": "Class II",
        "reason_for_recall": "Failed dissolution specifications",
        "recalling_firm": "Example Firm",
        "status": "Ongoing",
        "report_date": "20261101",
        "product_description": description,
        "code_info": "Lot 123",
    }


def test_only_new_reports_are_added_and_announced(session: Session) -> None:
    dataset = session.scalar(select(Dataset).where(Dataset.code == "openfda_enforcement"))
    if dataset is None:
        pytest.skip("openFDA recalls not loaded")
    existing = session.scalar(
        select(Recall.source_record_id).where(Recall.dataset_id == dataset.id)
    )
    before = dataset.record_count
    records = [
        report(existing, "already stored"),  # must be left alone
        report("TEST-LIVE-0001", "Metformin Hydrochloride Extended-Release Tablets, 500 mg"),
        report("TEST-LIVE-0001", "duplicate in the same answer"),
        {**report("TEST-LIVE-0002", "a device"), "product_type": "Devices"},
    ]
    assert openfda_recalls.add_recent(session, records) == ["TEST-LIVE-0001"]
    assert openfda_recalls.add_recent(session, records) == []  # second run: nothing new

    [alert] = load_alerts(
        session, record_ids=["TEST-LIVE-0001"], dataset_code="openfda_enforcement"
    )
    assert alert["region"] == "US" and alert["is_new"]
    assert [i["name"] for i in alert["ingredients"]] == ["metformin"]
    assert session.get(Dataset, dataset.id).record_count == before + 1  # type: ignore[union-attr]
    links = session.scalars(select(RecallLink).where(RecallLink.recall_id == alert["id"])).all()
    assert links


def test_recent_url_asks_for_the_last_90_days() -> None:
    from datetime import date

    url = openfda_recalls.recent_url(date(2026, 11, 20))
    assert "report_date:[20260822+TO+20261120]" in url and "limit=1000" in url
