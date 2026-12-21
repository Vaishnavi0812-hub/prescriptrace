"""/api/v1 routes. Thin: validation and serialisation only; logic lives in core/services."""

from __future__ import annotations

import asyncio
import gzip
from dataclasses import asdict
from typing import Annotated, Any, Literal

from fastapi import (
    APIRouter,
    Depends,
    File,
    HTTPException,
    Path,
    Query,
    Request,
    Response,
    UploadFile,
)
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.limiter import limiter
from app.config import get_settings
from app.core.insights import Partner
from app.core.normalise import Normaliser
from app.core.ocr import ImageError, scan
from app.core.patient import load_conditions
from app.db import get_session
from app.models import Dataset, IngestRun
from app.repo.insights import alert_insights, ingredient_profile
from app.schemas import api
from app.services.check_service import (
    ABSENCE_NOTE,
    DISCLAIMER,
    SelectionError,
    check_stock,
    run_check,
)
from app.services.live_alerts import hub, load_alerts
from app.services.ocr_service import OcrUnavailableError, get_engine
from app.services.offline_service import get_pack
from app.services.state import get_state

router = APIRouter(prefix="/api/v1")
settings = get_settings()
SessionDep = Annotated[Session, Depends(get_session)]


def get_normaliser() -> Normaliser:
    """Called inside handlers (not as a dependency) so that invalid input is always reported as
    422, even before the data has been loaded (FastAPI resolves dependencies before it reports
    body validation errors)."""
    state = get_state()
    if state.normaliser is None:
        raise HTTPException(503, "Drug data is not loaded yet. Run the data ingestion first.")
    return state.normaliser


@router.get("/drugs/search", response_model=api.SearchResponse, tags=["drugs"])
@limiter.limit(lambda: settings.rate_limit_search)
def search_drugs(
    request: Request,
    q: Annotated[str, Query(min_length=1, max_length=60)],
    limit: Annotated[int, Query(ge=1, le=20)] = 10,
) -> api.SearchResponse:
    """Autocomplete: brand and generic names, typo-tolerant."""
    hits = [api.SearchHit.model_validate(c) for c in get_normaliser().suggest(q, limit)]
    return api.SearchResponse(query=q, hits=hits)


@router.post("/normalise", response_model=api.NormaliseResponse, tags=["drugs"])
@limiter.limit(lambda: settings.rate_limit_normalise)
def normalise_lines(request: Request, body: api.NormaliseRequest) -> api.NormaliseResponse:
    """Resolve typed or OCR'd lines to ingredients, with a confidence and candidates."""
    normaliser = get_normaliser()
    results = [api.NormalisedLine.model_validate(normaliser.normalise(x)) for x in body.lines]
    return api.NormaliseResponse(results=results)


@router.post("/check", response_model=api.CheckResponse, tags=["check"])
@limiter.limit(lambda: settings.rate_limit_check)
def check_medicines(
    request: Request, body: api.CheckRequest, session: SessionDep
) -> api.CheckResponse:
    """One prioritised safety summary: interactions, duplicates, rules, context, recalls."""
    normaliser = get_normaliser()
    try:
        out = run_check(session, normaliser, body)
    except SelectionError as exc:
        raise HTTPException(422, str(exc)) from exc
    names = normaliser.vocab.ingredient_names
    result, recalls = out.result, out.recalls
    versions = _dataset_versions(session)
    return api.CheckResponse(
        summary=api.Summary.model_validate(out.summary),
        medicines=[
            api.CheckedMedicine(
                id=r.item.id,
                text=r.item.text,
                label=r.label,
                ingredients=[
                    api.Ingredient(rxcui=rx, name=names.get(rx, rx)) for rx in r.ingredients
                ],
                how=r.how,
                confidence=r.confidence,
                batch=r.item.batch,
            )
            for r in out.medicines
        ],
        unresolved=[
            api.UnresolvedMedicine(
                id=item.id,
                text=item.text,
                status=line.status,
                candidates=[api.Candidate.model_validate(c) for c in line.candidates],
            )
            for item, line in out.unresolved
        ],
        findings=[api.Finding.model_validate(f) for f in (result.findings if result else ())],
        notes=[api.CheckNote.model_validate(n) for n in (result.notes if result else ())],
        recalls=(
            api.Recalls.model_validate(recalls)
            if recalls
            else api.Recalls(flags=[], ingredient_summaries=[], checklist=[], coverage_notes=[])
        ),
        no_known_issue_pairs=[list(p) for p in (result.no_known_issue_pairs if result else ())],
        patient=out.patient,
        no_interaction_data=[
            api.Ingredient(rxcui=rx, name=names.get(rx, rx)) for rx in out.no_interaction_data
        ],
        disclaimer=DISCLAIMER,
        absence_note=ABSENCE_NOTE,
        data_versions=versions,
    )


@router.post("/stock/check", response_model=api.StockResponse, tags=["check"])
@limiter.limit(lambda: settings.rate_limit_check)
def stock_check(request: Request, body: api.StockRequest, session: SessionDep) -> api.StockResponse:
    """Shelf stock against official recall and quality alerts (batch and product level)."""
    try:
        results = check_stock(session, get_normaliser(), body.items)
    except SelectionError as exc:
        raise HTTPException(422, str(exc)) from exc
    return api.StockResponse(results=results, data_versions=_dataset_versions(session))


ALLOWED_IMAGE_TYPES = {"image/jpeg", "image/png", "image/webp"}


@router.post("/ocr", response_model=api.ScanResponse, tags=["ocr"])
@limiter.limit(lambda: settings.rate_limit_ocr)
def scan_prescription(
    request: Request, file: Annotated[UploadFile, File(description="Photo of a prescription")]
) -> api.ScanResponse:
    """Read a prescription photo. Lines are suggestions only: nothing is added automatically.

    The image is processed in memory and never stored or logged.
    """
    if file.content_type not in ALLOWED_IMAGE_TYPES:
        raise HTTPException(415, "Please upload a JPEG, PNG or WebP photo.")
    data = file.file.read(settings.ocr_max_bytes + 1)
    if len(data) > settings.ocr_max_bytes:
        raise HTTPException(413, "The photo is too large (maximum 8 MB).")
    normaliser = get_normaliser()
    try:
        engine = get_engine()
        result = scan(data, engine, normaliser)
    except ImageError as exc:
        raise HTTPException(422, "This file could not be read as an image.") from exc
    except OcrUnavailableError as exc:
        raise HTTPException(503, f"Prescription reading is unavailable: {exc}") from exc
    finally:
        del data  # do not keep the image around longer than needed
    return api.ScanResponse.model_validate(result)


@router.get("/offline-pack/meta", response_model=api.OfflinePackMeta, tags=["offline"])
def offline_pack_meta() -> api.OfflinePackMeta:
    """Version and size of the offline pack, so the app can tell whether its copy is current."""
    pack = get_pack(get_normaliser().vocab)
    return api.OfflinePackMeta(
        version=pack.version,
        generated_at=pack.generated_at,
        download_bytes=len(pack.gzipped),
        raw_bytes=pack.raw_size,
    )


@router.get("/offline-pack", tags=["offline"], response_class=Response)
@limiter.limit(lambda: settings.rate_limit_offline_pack)
def offline_pack(request: Request) -> Response:
    """Data for offline typed checks: names, serious/moderate pairs with their source records,
    rule groups and wording. No recalls, label quotes or patient-context data (ADR-018)."""
    pack = get_pack(get_normaliser().vocab)
    headers = {"ETag": f'"{pack.version}"', "Cache-Control": "no-cache"}
    if request.headers.get("if-none-match") == headers["ETag"]:
        return Response(status_code=304, headers=headers)
    if "gzip" in request.headers.get("accept-encoding", ""):
        headers["Content-Encoding"] = "gzip"
        return Response(pack.gzipped, media_type="application/json", headers=headers)
    return Response(gzip.decompress(pack.gzipped), media_type="application/json", headers=headers)


_background: set[asyncio.Task[Any]] = set()  # keep references so tasks are not collected


@router.get("/live/stream", tags=["live"], response_class=StreamingResponse)
async def live_stream() -> StreamingResponse:
    """Server-Sent Events: `status` (when the official source was last checked) and `alert` (a
    new official alert, as soon as a check finds it). Keep-alive comments every 20 s."""
    return StreamingResponse(
        hub.stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.get("/live/status", tags=["live"])
def live_status() -> dict[str, Any]:
    return {**asdict(hub.status), "listeners": hub.listeners}


@router.get("/live/recent", tags=["live"])
@limiter.limit(lambda: settings.rate_limit_search)
def live_recent(
    request: Request,
    session: SessionDep,
    region: Annotated[Literal["IN", "US"] | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 40,
) -> dict[str, Any]:
    """Current (unexpired) alerts, newest first, with the ingredients and brands they name, so
    the app can match them against the user's medicines on the device."""
    return {
        "alerts": load_alerts(session, region=region, limit=limit),
        "status": asdict(hub.status),
    }


@router.post("/live/refresh", tags=["live"], status_code=202)
@limiter.limit(lambda: settings.rate_limit_live_refresh)
async def live_refresh(request: Request) -> dict[str, Any]:
    """Ask for a check of the official source now. Results arrive on the live stream."""
    if hub.status.checking:
        return {"started": False, "reason": "A check is already running."}
    task = asyncio.create_task(asyncio.to_thread(hub.refresh))
    _background.add(task)
    task.add_done_callback(_background.discard)
    return {"started": True}


INSIGHTS_CAVEAT = (
    "These are counts of official alert reports, not quality rates. Medicines that are used and "
    "tested more often appear more often. An alert concerns specific batches, not every pack."
)


@router.get("/insights/alerts", response_model=api.AlertInsightsResponse, tags=["insights"])
@limiter.limit(lambda: settings.rate_limit_search)
def alert_insights_view(
    request: Request,
    session: SessionDep,
    region: Annotated[Literal["IN", "US"], Query()] = "IN",
    months: Annotated[int, Query(ge=0, le=240, description="0 = all months")] = 12,
) -> api.AlertInsightsResponse:
    """Alerts per month and the most-flagged ingredients, for India (CDSCO) or the US (FDA)."""
    data = alert_insights(session, region, months)
    if data is None:
        raise HTTPException(503, "Alert data is not loaded yet. Run the data ingestion first.")
    versions = {v.code: v for v in _dataset_versions(session)}
    return api.AlertInsightsResponse(
        region=region,
        start=data.start,
        end=data.end,
        total=data.total,
        by_class=data.by_class,
        months=[
            api.MonthCount(month=p.month, total=p.total, by_class=p.by_class) for p in data.series
        ],
        top_ingredients=[
            api.TopIngredient(rxcui=rx, name=name, alerts=n) for rx, name, n in data.top_ingredients
        ],
        linked_share=data.linked_share,
        sources=[versions[c] for c in data.dataset_codes if c in versions],
        caveat=INSIGHTS_CAVEAT,
    )


@router.get("/ingredients/{rxcui}", response_model=api.IngredientProfileResponse, tags=["drugs"])
@limiter.limit(lambda: settings.rate_limit_search)
def ingredient_profile_view(
    request: Request,
    session: SessionDep,
    rxcui: Annotated[str, Path(pattern=r"^\d{1,16}$")],
) -> api.IngredientProfileResponse:
    """One ingredient: names, brands, classes, known interactions by severity, alert history."""
    p = ingredient_profile(session, rxcui)
    if p is None:
        raise HTTPException(404, "Unknown ingredient.")

    def partner(x: Partner) -> api.ProfilePartner:
        return api.ProfilePartner(
            rxcui=x.rxcui,
            name=x.name,
            severity=x.severity,
            datasets=list(x.datasets),
        )

    partners = p.interactions.partners
    used = {ds for x in partners for ds in x.datasets} | {a["dataset"] for a in p.recent_alerts}
    used |= {"cdsco_alerts", "openfda_enforcement"} if p.alerts_by_year else set()
    versions = [v for v in _dataset_versions(session) if v.code in used]
    return api.IngredientProfileResponse(
        rxcui=p.rxcui,
        name=p.name,
        other_names=p.other_names,
        india_brands=p.india_brands,
        us_brands=p.us_brands,
        us_brand_total=p.us_brand_total,
        classes=[{"source": s, "name": n} for s, n in p.classes],
        rule_groups=p.rule_groups,
        interaction_counts=p.interactions.counts,
        serious_partners=[
            partner(x) for x in partners if x.severity in ("contraindicated", "major")
        ],
        moderate_partners=[partner(x) for x in partners if x.severity == "moderate"],
        context_contraindications=p.context_contraindications,
        alerts_by_year=p.alerts_by_year,
        recent_alerts=[api.ProfileAlert(**a) for a in p.recent_alerts],
        sources=versions,
        absence_note=ABSENCE_NOTE,
    )


@router.get("/patient/conditions", response_model=api.ConditionsResponse, tags=["check"])
def conditions() -> api.ConditionsResponse:
    """The conditions the patient form offers, grouped. Each maps to VA MED-RT diseases."""
    cat = load_conditions()
    return api.ConditionsResponse(
        groups=[
            api.ConditionGroupOut(
                key=key,
                label=label,
                conditions=[
                    api.ConditionOut(key=c.key, label=c.label)
                    for c in cat.conditions.values()
                    if c.group == key
                ],
            )
            for key, label in cat.groups
        ],
        source="VA MED-RT drug-disease contraindications (via RxClass)",
    )


@router.get("/datasets", response_model=api.DatasetsResponse, tags=["meta"])
def datasets(session: SessionDep) -> api.DatasetsResponse:
    """Every dataset: version, download date, record count, licence, known limitations."""
    out = []
    for d in session.scalars(select(Dataset).order_by(Dataset.id)):
        last = session.scalars(
            select(IngestRun).where(IngestRun.dataset_id == d.id).order_by(IngestRun.id.desc())
        ).first()
        out.append(
            api.DatasetInfo(
                code=d.code,
                name=d.name,
                version=d.version,
                source_url=d.source_url,
                licence=d.licence,
                licence_url=d.licence_url,
                region=d.region,
                downloaded_at=d.downloaded_at,
                record_count=d.record_count,
                limitations=d.limitations,
                last_ingest_status=last.status if last else None,
                last_ingest_at=last.finished_at if last else None,
            )
        )
    return api.DatasetsResponse(
        datasets=out,
        non_commercial_notice=(
            "Interaction data from DDInter 2.0 is licensed CC BY-NC-SA 4.0: non-commercial use "
            "only, and derived data must be shared under the same licence."
        ),
    )


def _dataset_versions(session: Session) -> list[api.DatasetVersion]:
    return [
        api.DatasetVersion(code=d.code, name=d.name, version=d.version, licence=d.licence)
        for d in session.scalars(select(Dataset).order_by(Dataset.id))
    ]
