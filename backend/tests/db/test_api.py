"""HTTP API end to end (TestClient + real database)."""

from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.api.limiter import limiter
from app.api.v1 import settings
from app.main import app
from app.services.state import get_state

pytestmark = [pytest.mark.db, pytest.mark.usefixtures("require_db")]


@pytest.fixture(scope="module")
def client() -> Iterator[TestClient]:
    with TestClient(app) as c:  # runs the lifespan: loads the vocabulary
        yield c


@pytest.fixture
def ready(client: TestClient) -> TestClient:
    if not get_state().ready:
        pytest.skip("drug data not loaded")
    return client


def check(client: TestClient, *items: dict[str, Any], **context: Any) -> dict[str, Any]:
    body = {"items": [{"id": f"m{i}", **it} for i, it in enumerate(items)], "context": context}
    response = client.post("/api/v1/check", json=body)
    assert response.status_code == 200, response.text
    return response.json()


# ------------------------------------------------------------------ search / normalise


def test_search_shows_brand_and_generic(ready: TestClient) -> None:
    hits = ready.get("/api/v1/drugs/search", params={"q": "dolo"}).json()["hits"]
    assert hits[0]["label"] == "Dolo 650"
    assert hits[0]["ingredient_names"] == ["acetaminophen"]


def test_search_is_typo_tolerant(ready: TestClient) -> None:
    hits = ready.get("/api/v1/drugs/search", params={"q": "paracetmol"}).json()["hits"]
    assert any(h["ingredient_names"] == ["acetaminophen"] for h in hits)


def test_normalise_reports_status_and_candidates(ready: TestClient) -> None:
    body = {"lines": ["Crocin 650", "itopride 50", "Augmentin 625"]}
    results = ready.post("/api/v1/normalise", json=body).json()["results"]
    assert [r["status"] for r in results] == ["resolved", "unknown", "resolved"]
    assert set(results[2]["best"]["ingredient_names"]) == {"amoxicillin", "clavulanate"}
    assert results[2]["strengths"] == [{"value": "625", "unit": None}]


# ------------------------------------------------------------------ check


def test_check_full_response(ready: TestClient) -> None:
    out = check(
        ready,
        {"text": "Warfarin 5mg"},
        {"text": "Ecosprin 75"},
        {"text": "Combiflam"},
        age_group="older",
    )
    summary = out["summary"]
    assert summary["checked_medicines"] == 3 and summary["unresolved"] == 0
    assert summary["needs_attention"] >= 2
    assert summary["headline"].endswith("need attention")
    top = out["findings"][0]
    assert top["severity"] in ("contraindicated", "major")
    assert top["evidence"] and top["evidence"][0]["dataset_name"]
    assert any(f["rule_id"] == "BLEEDING_STACK" for f in out["findings"])
    assert out["notes"] and {n["context"] for n in out["notes"]} == {"geriatric"}
    assert out["recalls"]["checklist"]
    assert "not proof" in out["absence_note"]
    assert any(d["code"] == "ddinter" for d in out["data_versions"])


def test_unresolved_items_are_never_guessed(ready: TestClient) -> None:
    out = check(ready, {"text": "Warfarin 5mg"}, {"text": "itopride 50"})
    assert out["summary"]["checked_medicines"] == 1
    (unresolved,) = out["unresolved"]
    assert unresolved["id"] == "m1" and unresolved["status"] == "unknown"
    assert all("m1" not in f["medicines"] for f in out["findings"])


def test_allergy_check_on_real_classes(ready: TestClient) -> None:
    amoxil = {"label": "Amoxil", "ingredients": ["723"]}  # amoxicillin
    out = check(ready, {"text": "Ampicillin 500"}, {"text": "Cephalexin 500"}, allergies=[amoxil])
    allergy = [f for f in out["findings"] if f["type"] == "allergy"]
    # Ampicillin is a penicillin like amoxicillin; cephalexin is a different group.
    assert [f["ingredients"] for f in allergy] == [["ampicillin"]]
    assert allergy[0]["severity"] == "major"
    assert {e["dataset"] for e in allergy[0]["evidence"]} >= {"rules"}
    assert len(allergy[0]["evidence"]) >= 3  # class records for both medicines + the rule

    same = check(ready, {"text": "Amoxicillin 500"}, allergies=[amoxil])
    assert [f["severity"] for f in same["findings"] if f["type"] == "allergy"] == [
        "contraindicated"
    ]

    bad = {"items": [{"id": "a", "text": "Dolo 650"}],
           "context": {"allergies": [{"label": "x", "ingredients": ["999999999"]}]}}  # fmt: skip
    assert ready.post("/api/v1/check", json=bad).status_code == 422


def test_medicines_without_any_interaction_data_are_named(ready: TestClient) -> None:
    out = check(ready, {"text": "Warfarin 5"}, {"text": "Zinc oxide"})
    assert [i["name"] for i in out["no_interaction_data"]] == ["zinc oxide"]
    # Warfarin has many interaction records, so it is not listed.
    assert check(ready, {"text": "Warfarin 5"}, {"text": "Aspirin 75"})["no_interaction_data"] == []


def test_user_selection_is_used(ready: TestClient) -> None:
    pick = ready.post("/api/v1/normalise", json={"lines": ["amlodipin"]}).json()["results"][0]
    best = pick["best"]
    item = {
        "text": "amlodipin",
        "selection": {
            "ref": best["ref"],
            "label": best["label"],
            "ingredients": best["ingredients"],
        },
    }
    out = check(ready, item, {"text": "Simvastatin 40"})
    assert out["medicines"][0]["how"] == "selected"
    assert out["summary"]["unresolved"] == 0


def test_counterfeit_batch_flag_via_api(ready: TestClient) -> None:
    out = check(ready, {"text": "Telma 40", "batch": "K18230707"})
    flags = out["recalls"]["flags"]
    if not flags:
        pytest.skip("CDSCO alerts not loaded")
    assert flags[0]["match"] == "batch" and flags[0]["level"] == "serious"
    assert out["summary"]["needs_attention"] >= 1


def test_no_issues_headline_is_careful(ready: TestClient) -> None:
    out = check(ready, {"text": "Metformin 500"})
    if out["summary"]["needs_attention"] == 0 and out["summary"]["worth_checking"] == 0:
        assert out["summary"]["headline"] == "No known issues found in our data"


# ------------------------------------------------------------------ validation & limits


@pytest.mark.parametrize(
    "body",
    [
        {"items": []},
        {"items": [{"id": "a", "text": ""}]},
        {"items": [{"id": "a", "text": "x" * 121}]},
        {"items": [{"id": "a", "text": "x"}, {"id": "a", "text": "y"}]},
        {"items": [{"id": "a", "text": f"d{i}"} for i in range(21)]},
        {"items": [{"id": "a b", "text": "x"}]},
        {"items": [{"id": "a", "text": "x", "batch": "<script>"}]},
        {"items": [{"id": "a", "text": "x", "selection": {"label": "x", "ingredients": ["DROP"]}}]},
        {"items": [{"id": "a", "text": "x"}], "context": {"age_group": "baby"}},
    ],
)
def test_invalid_requests_are_rejected(client: TestClient, body: dict[str, Any]) -> None:
    assert client.post("/api/v1/check", json=body).status_code == 422


def test_unknown_selected_ingredient_is_rejected(ready: TestClient) -> None:
    body = {
        "items": [
            {"id": "a", "text": "x", "selection": {"label": "x", "ingredients": ["999999999"]}}
        ]
    }
    assert ready.post("/api/v1/check", json=body).status_code == 422


def test_rate_limit_returns_429(ready: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "rate_limit_search", "2/minute")
    monkeypatch.setattr(limiter, "enabled", True)
    limiter.reset()
    codes = [ready.get("/api/v1/drugs/search", params={"q": "dolo"}).status_code for _ in range(3)]
    limiter.reset()
    assert codes == [200, 200, 429]


# ------------------------------------------------------------------ meta


def test_datasets_lists_licences_and_limitations(client: TestClient) -> None:
    body = client.get("/api/v1/datasets").json()
    if not body["datasets"]:
        pytest.skip("no datasets loaded")
    ddinter = next(d for d in body["datasets"] if d["code"] == "ddinter")
    assert "non-commercial" in ddinter["licence"].lower()
    assert "CC BY-NC-SA" in body["non_commercial_notice"]
    assert all(d["licence"] for d in body["datasets"])


def test_health_reports_search_readiness(client: TestClient) -> None:
    body = client.get("/api/v1/health").json()
    assert body["database"] is True and "search_ready" in body


def test_openapi_documents_all_endpoints(client: TestClient) -> None:
    paths = set(client.get("/api/openapi.json").json()["paths"])
    assert {
        "/api/v1/check",
        "/api/v1/normalise",
        "/api/v1/drugs/search",
        "/api/v1/datasets",
        "/api/v1/health",
    } <= paths


def test_generic_names_are_not_brand_matched_to_recalls(ready: TestClient) -> None:
    out = check(ready, {"text": "Warfarin 5mg"}, {"text": "Sertraline 50"})
    assert out["recalls"]["flags"] == []  # only same-ingredient summaries, never "related"


# ------------------------------------------------------------------ OCR


def test_ocr_reads_a_printed_prescription(ready: TestClient) -> None:
    import shutil

    if shutil.which("tesseract") is None:
        pytest.skip("tesseract not installed")
    from app.core.ocr.synthetic import render

    image = render(["Tab. Dolo 650 1-0-1", "Cap. Omez 20 mg OD"])
    response = ready.post("/api/v1/ocr", files={"file": ("rx.png", image, "image/png")})
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["engine"] == "tesseract" and body["sends_image_off_device"] is False
    meds = [line for line in body["lines"] if line["likely_medicine"]]
    names = [
        set(line["normalised"]["best"]["ingredient_names"])
        for line in meds
        if line["normalised"] and line["normalised"]["best"]
    ]
    assert names == [{"acetaminophen"}, {"omeprazole"}]
    assert all(line["crop_png_b64"] for line in meds)
    assert all(
        line["crop_png_b64"] is None for line in body["lines"] if not line["likely_medicine"]
    )


@pytest.mark.parametrize(
    ("content", "ctype", "status"),
    [(b"%PDF-1.7", "application/pdf", 415), (b"not really a png", "image/png", 422)],
)
def test_ocr_rejects_non_images(ready: TestClient, content: bytes, ctype: str, status: int) -> None:
    response = ready.post("/api/v1/ocr", files={"file": ("x", content, ctype)})
    assert response.status_code == status


def test_ocr_rejects_oversized_uploads(ready: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "ocr_max_bytes", 1000)
    response = ready.post("/api/v1/ocr", files={"file": ("x.png", b"0" * 2000, "image/png")})
    assert response.status_code == 413


# ------------------------------------------------------------------ offline pack


def test_offline_pack_is_sourced_and_cacheable(ready: TestClient) -> None:
    meta = ready.get("/api/v1/offline-pack/meta").json()
    response = ready.get("/api/v1/offline-pack")
    assert response.status_code == 200
    assert response.headers["etag"] == f'"{meta["version"]}"'
    pack = response.json()
    assert pack["version"] == meta["version"]
    assert "CC BY-NC-SA" in pack["licence_notice"]
    rx = {name: i for i, (_, name) in enumerate(pack["ingredients"])}
    # Warfarin + aspirin is a serious DDInter pair; every fact keeps its record id and URL.
    pair = next(p for p in pack["pairs"] if {p[0], p[1]} == {rx["warfarin"], rx["aspirin"]})
    for ds, sev, ref, url, *_ in pair[2]:
        assert ref and pack["severities"][sev] in ("contraindicated", "major", "moderate", "minor")
        if pack["pair_datasets"][ds] == "ddinter":
            assert (pack["url_prefixes"][ds] + url).startswith("https://ddinter2.scbdd.com/")
    assert any(row[0] == "Dolo 650" for row in pack["names"])
    not_modified = ready.get(
        "/api/v1/offline-pack", headers={"If-None-Match": response.headers["etag"]}
    )
    assert not_modified.status_code == 304


# ------------------------------------------------------------------ insights & profiles


def test_alert_insights_monthly_series(ready: TestClient) -> None:
    body = ready.get("/api/v1/insights/alerts", params={"region": "IN", "months": 12}).json()
    assert len(body["months"]) == 12  # every month present, zeros included
    assert body["total"] == sum(m["total"] for m in body["months"])
    assert set(body["by_class"]) <= {"NSQ", "Spurious"}
    assert body["top_ingredients"] and body["caveat"]
    assert all(s["code"] == "cdsco_alerts" for s in body["sources"])
    us = ready.get("/api/v1/insights/alerts", params={"region": "US", "months": 0}).json()
    assert len(us["months"]) > 100 and any(k.startswith("Class") for k in us["by_class"])
    assert ready.get("/api/v1/insights/alerts", params={"region": "XX"}).status_code == 422


def test_ingredient_profile(ready: TestClient) -> None:
    body = ready.get("/api/v1/ingredients/11289").json()  # warfarin
    assert body["name"] == "warfarin"
    assert body["interaction_counts"]["major"] >= 50
    assert all(p["severity"] in ("contraindicated", "major") for p in body["serious_partners"])
    assert "aspirin" in {p["name"] for p in body["serious_partners"]}
    assert body["rule_groups"]  # counted in the anticoagulant / bleeding rules
    assert body["absence_note"]
    assert ready.get("/api/v1/ingredients/999999999").status_code == 404
    assert ready.get("/api/v1/ingredients/abc").status_code == 422


# ------------------------------------------------------------------ live alert watch


def test_live_recent_and_status(ready: TestClient) -> None:
    body = ready.get("/api/v1/live/recent", params={"region": "IN", "limit": 5}).json()
    assert 0 < len(body["alerts"]) <= 5
    first = body["alerts"][0]
    assert first["region"] == "IN" and first["record_id"] and "ingredients" in first
    assert {"checking", "last_check_at", "interval_hours"} <= set(body["status"])
    assert ready.get("/api/v1/live/status").json()["interval_hours"] == 0  # disabled in tests


def test_live_stream_starts_with_status(ready: TestClient) -> None:
    with ready.stream("GET", "/api/v1/live/stream") as response:
        assert response.headers["content-type"].startswith("text/event-stream")
        lines = response.iter_lines()
        assert next(lines) == "event: status"
        assert next(lines).startswith("data: {")


# ------------------------------------------------------------------ shelf stock


def stock_item(client: TestClient, item_id: str, name: str, batch: str | None) -> dict[str, Any]:
    hit = client.get("/api/v1/drugs/search", params={"q": name}).json()["hits"][0]
    selection = {k: hit[k] for k in ("ref", "label", "ingredients")}
    return {"id": item_id, "selection": selection, "batch": batch}


def test_stock_check_finds_listed_batches_and_says_what_it_could_not_check(
    ready: TestClient,
) -> None:
    items = [
        stock_item(ready, "listed", "Telma 40", "K18230707"),
        stock_item(ready, "other", "Telma 40", "ZZ99887766"),
        stock_item(ready, "short", "Telma 40", "A1"),
        stock_item(ready, "none", "Dolo 650", None),
    ]
    response = ready.post("/api/v1/stock/check", json={"items": items})
    assert response.status_code == 200, response.text
    out = {r["id"]: r for r in response.json()["results"]}
    assert out["listed"]["batch_flags"] and out["listed"]["batch_checked"]
    assert all(f["evidence"]["record_id"] for f in out["listed"]["batch_flags"])
    assert out["other"]["batch_flags"] == [] and out["other"]["batch_checked"]
    assert out["other"]["product_alerts"] > 0  # other batches of the same product were listed
    assert not out["short"]["batch_checked"] and not out["none"]["batch_checked"]


def test_stock_check_rejects_unknown_medicines_and_patient_fields_are_not_part_of_it(
    ready: TestClient,
) -> None:
    bad = {"id": "a", "selection": {"label": "x", "ingredients": ["99999999"]}, "batch": "ABCDE1"}
    assert ready.post("/api/v1/stock/check", json={"items": [bad]}).status_code == 422
    assert ready.post("/api/v1/stock/check", json={"items": []}).status_code == 422
