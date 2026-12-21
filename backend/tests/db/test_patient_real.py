"""Patient profile against the real MED-RT data and the real API."""

from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.core.patient import CI_PREFIX, load_conditions
from app.db import _session_factory
from app.main import app
from app.models import ContextNote
from app.services.state import get_state

pytestmark = [pytest.mark.db, pytest.mark.usefixtures("require_db")]


@pytest.fixture(scope="module")
def client() -> Iterator[TestClient]:
    with TestClient(app) as c:
        yield c


@pytest.fixture
def ready(client: TestClient) -> TestClient:
    if not get_state().ready:
        pytest.skip("drug data not loaded")
    return client


def test_every_condition_name_exists_in_med_rt() -> None:
    session = _session_factory()()
    try:
        rows = session.scalars(
            select(ContextNote.text).where(ContextNote.context.like("disease:%")).distinct()
        ).all()
    finally:
        session.close()
    if not rows:
        pytest.skip("MED-RT disease contraindications not loaded")
    known = {r.removeprefix(CI_PREFIX) for r in rows}
    missing = sorted(load_conditions().all_medrt_names() - known)
    assert not missing, f"conditions.yaml names not in MED-RT data: {missing}"


def check(client: TestClient, *texts: str, **context: Any) -> dict[str, Any]:
    body = {"items": [{"id": f"m{i}", "text": t} for i, t in enumerate(texts)], "context": context}
    response = client.post("/api/v1/check", json=body)
    assert response.status_code == 200, response.text
    return response.json()


BASE = {"age_years": 45, "sex": "male", "kidney": "no", "liver": "no"}


def test_asthma_flags_propranolol_with_its_med_rt_record(ready: TestClient) -> None:
    out = check(ready, "Propranolol 40", "Dolo 650", **BASE, conditions=["asthma"])
    ctx = [f for f in out["findings"] if f["type"] == "context"]
    assert [f["ingredients"] for f in ctx] == [["propranolol"]]
    assert ctx[0]["evidence"][0]["record_id"].startswith("MED-RT CI_with")
    assert "with asthma" in out["patient"]["checked_for"]
    # Without asthma there is no such warning.
    plain = check(ready, "Propranolol 40", "Dolo 650", **BASE)
    assert not [f for f in plain["findings"] if f["type"] == "context"]


def test_unknown_kidney_status_is_checked_as_impaired_and_said_so(ready: TestClient) -> None:
    out = check(ready, "Metformin 500", **{**BASE, "kidney": "unknown"})
    assert any("Kidney function not known" in a for a in out["patient"]["assumptions"])
    assert "with kidney problems" in out["patient"]["checked_for"]


def test_creatinine_gives_an_egfr_and_low_egfr_counts_as_kidney_problems(ready: TestClient) -> None:
    out = check(ready, "Metformin 500", **{**BASE, "age_years": 70, "creatinine_mg_dl": 2.0})
    patient = out["patient"]
    assert patient["egfr"] is not None and patient["egfr"] < 60
    assert "CKD-EPI 2021" in patient["egfr_note"]
    assert "with kidney problems" in patient["checked_for"]


def test_a_measured_egfr_replaces_dont_know_for_the_kidneys(ready: TestClient) -> None:
    low = check(ready, "Metformin 500", **{**BASE, "kidney": "unknown", "creatinine_mg_dl": 2.0})
    assert not any("not known" in a for a in low["patient"]["assumptions"])
    assert "with kidney problems" in low["patient"]["checked_for"]  # eGFR below 60
    normal = check(ready, "Metformin 500", **{**BASE, "kidney": "unknown", "creatinine_mg_dl": 0.9})
    assert normal["patient"]["egfr"] > 60
    assert "with kidney problems" not in normal["patient"]["checked_for"]


def test_pregnancy_not_known_is_checked_as_pregnant(ready: TestClient) -> None:
    out = check(ready, "Warfarin 5", **{**BASE, "sex": "female", "pregnancy": "unknown"})
    assert any("Pregnancy not known" in a for a in out["patient"]["assumptions"])
    assert "during pregnancy" in out["patient"]["checked_for"]


def test_unknown_condition_keys_are_rejected(ready: TestClient) -> None:
    body = {"items": [{"id": "a", "text": "Dolo 650"}], "context": {"conditions": ["made_up"]}}
    assert ready.post("/api/v1/check", json=body).status_code == 422


def test_conditions_endpoint_lists_the_form_groups(ready: TestClient) -> None:
    data = ready.get("/api/v1/patient/conditions").json()
    keys = {c["key"] for g in data["groups"] for c in g["conditions"]}
    assert {"asthma", "heart_failure", "seizures", "diabetes"} <= keys
    assert "MED-RT" in data["source"]
