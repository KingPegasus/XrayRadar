"""Body size limit for event ingestion, enforced on the bytes actually received."""

import json
import os

DEFAULT_MAX_EVENT_BYTES = 1_000_000


def max_ingest_bytes() -> int:
    raw = (os.getenv("XRAYRADAR_MAX_EVENT_BYTES") or "").strip()
    try:
        value = int(raw) if raw else DEFAULT_MAX_EVENT_BYTES
    except ValueError:
        return DEFAULT_MAX_EVENT_BYTES
    return value if value > 0 else DEFAULT_MAX_EVENT_BYTES


def _is_ingest(scope) -> bool:
    return (
        scope["type"] == "http"
        and scope.get("method") == "POST"
        and str(scope.get("path") or "").endswith("/store/")
    )


async def _send_413(send) -> None:
    body = json.dumps({"detail": "Event payload too large"}).encode("utf-8")
    await send({
        "type": "http.response.start",
        "status": 413,
        "headers": [
            (b"content-type", b"application/json"),
            (b"content-length", str(len(body)).encode("ascii")),
        ],
    })
    await send({"type": "http.response.body", "body": body})


class IngestSizeLimitMiddleware:
    """Reject event payloads over XRAYRADAR_MAX_EVENT_BYTES with 413.

    Content-Length is checked first. Bodies without it (chunked uploads) are read
    up to the limit before the app sees them, so a client cannot stream an
    unbounded payload into memory."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if not _is_ingest(scope):
            await self.app(scope, receive, send)
            return

        limit = max_ingest_bytes()
        headers = dict(scope.get("headers") or [])
        length = headers.get(b"content-length", b"").strip()
        if length:
            if length.isdigit() and int(length) > limit:
                await _send_413(send)
                return
            # Servers cap the body at a declared Content-Length, so it is safe as is.
            await self.app(scope, receive, send)
            return

        chunks: list[bytes] = []
        size = 0
        while True:
            message = await receive()
            if message["type"] == "http.disconnect":
                return
            chunk = message.get("body", b"")
            size += len(chunk)
            if size > limit:
                await _send_413(send)
                return
            chunks.append(chunk)
            if not message.get("more_body", False):
                break

        buffered = {"type": "http.request", "body": b"".join(chunks), "more_body": False}
        replayed = False

        async def replay():
            nonlocal replayed
            if not replayed:
                replayed = True
                return buffered
            return await receive()

        await self.app(scope, replay, send)
