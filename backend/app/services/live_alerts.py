"""Live alert watch: re-check CDSCO's official alert database on a schedule and push new alerts
to every open app (Server-Sent Events).

Only alerts that appear in the official source after we last looked are announced (see
`FirstSeen`). Matching against a user's medicines happens on their device, so the server never
learns what anyone is taking.
"""

from __future__ import annotations

import asyncio
import json
import logging
import threading
from collections.abc import AsyncIterator, Iterable
from dataclasses import asdict, dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.db import _session_factory
from app.ingest import cdsco
from app.models import Dataset, Ingredient, Recall, RecallLink

log = logging.getLogger(__name__)
NEW_FOR = timedelta(days=7)  # an alert counts as "new" in the feed for a week


@dataclass
class LiveStatus:
    source: str = "CDSCO alert database (cdscoonline.gov.in)"
    checking: bool = False
    last_check_at: str | None = None
    last_new: int | None = None
    last_error: str | None = None
    next_check_at: str | None = None
    interval_hours: float = 0.0


@dataclass
class Hub:
    """In-process publish/subscribe. Each connected app has its own queue."""

    status: LiveStatus = field(default_factory=LiveStatus)
    _subscribers: set[asyncio.Queue[str]] = field(default_factory=set)
    _loop: asyncio.AbstractEventLoop | None = None
    _lock: threading.Lock = field(default_factory=threading.Lock)

    def bind(self, loop: asyncio.AbstractEventLoop) -> None:
        self._loop = loop

    def publish(self, kind: str, data: Any) -> None:
        """Thread-safe: called from the refresh thread."""
        message = f"event: {kind}\ndata: {json.dumps(data, default=str)}\n\n"
        loop = self._loop
        if loop is None:
            return
        for queue in list(self._subscribers):
            loop.call_soon_threadsafe(queue.put_nowait, message)

    async def stream(self, heartbeat: float = 20.0) -> AsyncIterator[str]:
        queue: asyncio.Queue[str] = asyncio.Queue()
        self._subscribers.add(queue)
        try:
            yield f"event: status\ndata: {json.dumps(asdict(self.status))}\n\n"
            while True:
                try:
                    yield await asyncio.wait_for(queue.get(), timeout=heartbeat)
                except TimeoutError:
                    yield ": keep-alive\n\n"  # comment line: keeps proxies from closing the stream
        finally:
            self._subscribers.discard(queue)

    @property
    def listeners(self) -> int:
        return len(self._subscribers)

    def refresh(self) -> list[dict[str, Any]]:
        """Re-load CDSCO alerts now and announce the new ones. Runs in a worker thread; returns
        the new alerts (empty if another refresh is already running)."""
        if not self._lock.acquire(blocking=False):
            return []
        try:
            self.status.checking = True
            self.status.last_error = None
            self.publish("status", asdict(self.status))
            session = _session_factory()()
            try:
                new_ids = cdsco.run(session)
                alerts = load_alerts(session, record_ids=new_ids)
            finally:
                session.close()
            self.status.last_new = len(alerts)
            for alert in alerts:
                self.publish("alert", alert)
            return alerts
        except Exception as exc:  # network down, source changed: report it, keep serving
            log.warning("live alert refresh failed: %s", exc)
            self.status.last_error = "The official alert source could not be reached. Will retry."
            return []
        finally:
            self.status.checking = False
            self.status.last_check_at = datetime.now(UTC).isoformat(timespec="seconds")
            self.publish("status", asdict(self.status))
            self._lock.release()


hub = Hub()


async def run_scheduler() -> None:
    """Background task: first check shortly after start-up, then every N hours."""
    settings = get_settings()
    hours = settings.live_refresh_hours
    hub.status.interval_hours = hours
    if hours <= 0:
        return
    delay = settings.live_refresh_initial_delay
    while True:
        hub.status.next_check_at = (datetime.now(UTC) + timedelta(seconds=delay)).isoformat(
            timespec="seconds"
        )
        await asyncio.sleep(delay)
        await asyncio.to_thread(hub.refresh)
        delay = hours * 3600


# ---------------------------------------------------------------- reading alerts


def load_alerts(
    session: Session,
    *,
    record_ids: Iterable[str] | None = None,
    region: str | None = None,
    limit: int = 50,
) -> list[dict[str, Any]]:
    """Current (unexpired) alerts as plain dicts, newest first: first seen by us, then report
    date. With `record_ids`, just those CDSCO records (the ones a refresh found)."""
    this_month = datetime.now(UTC).date().replace(day=1)
    query = select(Recall).where(or_(Recall.expires_on.is_(None), Recall.expires_on >= this_month))
    if record_ids is not None:
        ids = list(record_ids)
        if not ids:
            return []
        query = query.join(Dataset, Dataset.id == Recall.dataset_id).where(
            Dataset.code == "cdsco_alerts", Recall.source_record_id.in_(ids)
        )
    if region:
        query = query.where(Recall.region == region)
    query = query.order_by(
        Recall.first_seen_at.desc().nulls_last(), Recall.report_date.desc(), Recall.id.desc()
    ).limit(limit)
    recalls = list(session.scalars(query))
    if not recalls:
        return []
    datasets = {d.id: d for d in session.scalars(select(Dataset))}
    links: dict[int, list[tuple[str | None, str | None, str | None]]] = {}
    rows = session.execute(
        select(
            RecallLink.recall_id,
            RecallLink.ingredient_rxcui,
            Ingredient.name,
            RecallLink.brand_text,
        )
        .outerjoin(Ingredient, Ingredient.rxcui == RecallLink.ingredient_rxcui)
        .where(RecallLink.recall_id.in_([r.id for r in recalls]))
    ).tuples()
    for recall_id, rxcui, name, brand in rows:
        links.setdefault(recall_id, []).append((rxcui, name, brand))
    now = datetime.now(UTC)
    out = []
    for r in recalls:
        own = links.get(r.id, [])
        out.append(
            {
                "id": r.id,
                "region": r.region,
                "classification": r.classification,
                "product_description": r.product_description or "",
                "lot_info": r.lot_info,
                "reason": r.reason,
                "firm": r.firm,
                "report_date": r.report_date.isoformat() if r.report_date else None,
                "first_seen_at": r.first_seen_at.isoformat() if r.first_seen_at else None,
                "is_new": bool(r.first_seen_at and now - r.first_seen_at < NEW_FOR),
                "ingredients": [
                    {"rxcui": rx, "name": n}
                    for rx, n in sorted(
                        {(rx, n) for rx, n, _ in own if rx and n}, key=lambda x: x[1]
                    )
                ],
                "brands": sorted({b for _, _, b in own if b}),
                "dataset": datasets[r.dataset_id].code,
                "dataset_name": datasets[r.dataset_id].name,
                "record_id": r.source_record_id,
                "url": r.source_url,
            }
        )
    return out
