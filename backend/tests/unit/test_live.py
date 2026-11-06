"""Live alert watch: first-seen bookkeeping and the publish/subscribe hub (no network)."""

import asyncio
from datetime import UTC, datetime
from typing import Any

from app.ingest.common import FirstSeen
from app.services.live_alerts import Hub


class _Rows:
    def __init__(self, rows: list[tuple[str, Any]]) -> None:
        self.rows = rows

    def tuples(self) -> "_Rows":
        return self

    def all(self) -> list[tuple[str, Any]]:
        return self.rows


class _Session:
    def __init__(self, rows: list[tuple[str, Any]]) -> None:
        self.rows = rows

    def execute(self, _query: Any) -> _Rows:
        return _Rows(self.rows)


def test_first_load_marks_nothing_new() -> None:
    seen = FirstSeen(_Session([]), dataset_id=1)  # type: ignore[arg-type]
    assert seen.stamp("a") is None and seen.new_ids == []


def test_only_records_not_seen_before_are_new() -> None:
    earlier = datetime(2026, 10, 1, tzinfo=UTC)
    seen = FirstSeen(_Session([("old", earlier), ("legacy", None)]), dataset_id=1)  # type: ignore[arg-type]
    assert seen.stamp("old") == earlier  # kept across re-ingests
    assert seen.stamp("legacy") is None  # present before tracking began: not "new"
    assert seen.stamp("fresh") == seen.now
    assert seen.new_ids == ["fresh"]


def test_hub_streams_status_then_published_events() -> None:
    async def scenario() -> list[str]:
        hub = Hub()
        hub.bind(asyncio.get_running_loop())
        stream = hub.stream(heartbeat=0.05)
        first = await anext(stream)
        assert hub.listeners == 1
        hub.publish("alert", {"id": 1, "product_description": "Telma 40"})
        second = await anext(stream)
        third = await anext(stream)  # nothing published: a keep-alive comment
        await stream.aclose()
        assert hub.listeners == 0
        return [first, second, third]

    first, second, third = asyncio.run(scenario())
    assert first.startswith("event: status\n")
    assert second == 'event: alert\ndata: {"id": 1, "product_description": "Telma 40"}\n\n'
    assert third == ": keep-alive\n\n"
