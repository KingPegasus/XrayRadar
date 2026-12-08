"""Rate limiting for public endpoints using slowapi."""

import ipaddress
import os

from fastapi import Request
from slowapi import Limiter
from slowapi.util import get_remote_address


def _trusted_proxy_hops() -> int:
    """How many reverse proxies in front of the app append to X-Forwarded-For.

    XRAYRADAR_TRUSTED_PROXY_HOPS (default 1). 0 ignores the header entirely
    (app exposed directly to the internet)."""
    raw = (os.getenv("XRAYRADAR_TRUSTED_PROXY_HOPS") or "").strip()
    try:
        return max(0, int(raw)) if raw else 1
    except ValueError:
        return 1


def _peer_can_be_proxy(request: Request) -> bool:
    """Whether the direct peer could be a reverse proxy we put in front of the app.

    Proxies reach the app over loopback or a private network. A peer with a public
    address is a client talking to the app directly, so its X-Forwarded-For is
    forged and must be ignored. Non-IP peers (unix sockets, test clients) count as
    local."""
    host = request.client.host if request.client else None
    if not host:
        return True
    try:
        ip = ipaddress.ip_address(host)
    except ValueError:
        return True
    return ip.is_private or ip.is_loopback


def get_client_ip(request: Request) -> str:
    """Client IP for rate limiting.

    Each proxy appends the address it received the request from, so the entries
    a client can forge are on the left. We take the entry added by the outermost
    trusted proxy (counting from the right) rather than the first one, which the
    client controls. The header is ignored when the request did not come from a
    loopback/private peer (the app is exposed directly)."""
    hops = _trusted_proxy_hops()
    forwarded = request.headers.get("X-Forwarded-For")
    if forwarded and hops > 0 and _peer_can_be_proxy(request):
        parts = [p.strip() for p in forwarded.split(",") if p.strip()]
        if parts:
            return parts[-hops] if len(parts) >= hops else parts[0]
    if request.client:
        return request.client.host
    return "127.0.0.1"


def get_rate_limit_key_auth(request: Request) -> str:
    """Key function for IP-based rate limiting on auth endpoints."""
    return get_client_ip(request)


def get_rate_limit_key_token(request: Request) -> str:
    """Key function for token-based rate limiting on event ingestion."""
    token = (request.headers.get("X-Xrayradar-Token") or "").strip()
    return token or "no-token"


limiter = Limiter(key_func=get_remote_address, headers_enabled=False)
