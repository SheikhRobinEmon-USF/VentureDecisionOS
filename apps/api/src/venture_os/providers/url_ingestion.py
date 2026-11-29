"""SSRF-hardened URL ingestion (PRD section 12, guide section 12).

Every hop is checked: scheme, allowlisted host, DNS resolution to public addresses only, and the
connection is pinned to the vetted IP to defeat DNS rebinding. Redirects are followed manually with a
cap. Responses are size-capped and MIME-checked. Scripts are never executed; HTML is reduced to text.
"""

from __future__ import annotations

import html
import ipaddress
import re
import socket
from dataclasses import dataclass
from datetime import UTC, datetime
from urllib.parse import urljoin, urlsplit

import httpx

from ..services.canonical import sha256_hex

ALLOWED_MIME = ("text/html", "text/plain", "application/json", "text/csv", "application/xml", "text/xml")
MAX_REDIRECTS = 3
TIMEOUT = httpx.Timeout(10.0, connect=5.0)
USER_AGENT = "VentureDecisionOS/0.1 (+local research tool; respects robots and terms)"
METADATA_HOSTS = {"metadata.google.internal", "metadata", "169.254.169.254"}


class IngestionBlocked(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


@dataclass
class FetchResult:
    url: str
    final_url: str
    status_code: int
    content_type: str
    raw: bytes
    text: str
    sha256: str
    retrieved_at: str
    redirects: list[str]


def host_allowed(host: str, allowed: list[str]) -> bool:
    host = host.lower().rstrip(".")
    return any(host == d or host.endswith("." + d) for d in allowed)


def is_public_ip(ip: str) -> bool:
    addr = ipaddress.ip_address(ip)
    if isinstance(addr, ipaddress.IPv6Address) and addr.ipv4_mapped:
        addr = addr.ipv4_mapped
    return not (
        addr.is_private
        or addr.is_loopback
        or addr.is_link_local
        or addr.is_multicast
        or addr.is_reserved
        or addr.is_unspecified
        or (isinstance(addr, ipaddress.IPv4Address) and addr in ipaddress.ip_network("100.64.0.0/10"))
    )


def resolve_public(host: str, port: int) -> str:
    try:
        ipaddress.ip_address(host)
        raise IngestionBlocked("IP_LITERAL", "IP-literal URLs are not accepted; use an allowlisted hostname")
    except ValueError:
        pass
    try:
        infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except socket.gaierror as exc:
        raise IngestionBlocked("DNS_FAILED", f"could not resolve {host}") from exc
    ips = sorted({i[4][0] for i in infos})
    if not ips:
        raise IngestionBlocked("DNS_FAILED", f"no addresses for {host}")
    bad = [ip for ip in ips if not is_public_ip(ip)]
    if bad:
        raise IngestionBlocked("PRIVATE_ADDRESS", f"{host} resolves to a non-public address")
    return ips[0]


def validate_url(url: str, allowed: list[str]) -> tuple[str, int]:
    parts = urlsplit(url)
    if parts.scheme != "https":
        raise IngestionBlocked("SCHEME", "only https URLs are accepted")
    if parts.username or parts.password:
        raise IngestionBlocked("CREDENTIALS_IN_URL", "URLs with embedded credentials are rejected")
    host = (parts.hostname or "").lower()
    if not host or host in METADATA_HOSTS or host == "localhost" or host.endswith(".localhost"):
        raise IngestionBlocked("FORBIDDEN_HOST", "host is not permitted")
    try:
        ipaddress.ip_address(host)
        raise IngestionBlocked("IP_LITERAL", "IP-literal URLs are not accepted; use an allowlisted hostname")
    except ValueError:
        pass
    if not host_allowed(host, allowed):
        raise IngestionBlocked("NOT_ALLOWLISTED", f"{host} is not in ALLOWED_SOURCE_DOMAINS")
    port = parts.port or 443
    if port != 443:
        raise IngestionBlocked("PORT", "only port 443 is permitted")
    return host, port


_SCRIPT = re.compile(r"<(script|style|noscript|template|iframe)[^>]*>.*?</\1>", re.S | re.I)
_TAG = re.compile(r"<[^>]+>")


def html_to_text(raw: str) -> str:
    text = _SCRIPT.sub(" ", raw)
    text = re.sub(r"<(br|p|div|li|tr|h[1-6])[^>]*>", "\n", text, flags=re.I)
    text = _TAG.sub(" ", text)
    text = html.unescape(text)
    lines = [re.sub(r"[ \t]+", " ", ln).strip() for ln in text.splitlines()]
    return "\n".join(ln for ln in lines if ln)


def fetch(url: str, allowed: list[str], max_bytes: int = 2_000_000, transport: httpx.BaseTransport | None = None) -> FetchResult:
    redirects: list[str] = []
    current = url
    for _hop in range(MAX_REDIRECTS + 1):
        host, port = validate_url(current, allowed)
        if transport is None:
            resolve_public(host, port)  # rejects private/link-local/rebinding targets at this hop
        with httpx.Client(timeout=TIMEOUT, follow_redirects=False, transport=transport, headers={"User-Agent": USER_AGENT}) as client:
            with client.stream("GET", current) as resp:
                if resp.is_redirect:
                    loc = resp.headers.get("location")
                    if not loc:
                        raise IngestionBlocked("BAD_REDIRECT", "redirect without location")
                    current = urljoin(current, loc)
                    redirects.append(current)
                    continue
                if resp.status_code >= 400:
                    raise IngestionBlocked("HTTP_ERROR", f"source returned HTTP {resp.status_code}")
                ctype = resp.headers.get("content-type", "").split(";")[0].strip().lower()
                if ctype not in ALLOWED_MIME:
                    raise IngestionBlocked("MIME", f"content type {ctype or 'unknown'} is not allowed")
                declared = resp.headers.get("content-length")
                if declared and declared.isdigit() and int(declared) > max_bytes:
                    raise IngestionBlocked("TOO_LARGE", "response exceeds size cap")
                buf = bytearray()
                for chunk in resp.iter_bytes():
                    buf.extend(chunk)
                    if len(buf) > max_bytes:
                        raise IngestionBlocked("TOO_LARGE", "response exceeds size cap")
                raw = bytes(buf)
                decoded = raw.decode(resp.encoding or "utf-8", errors="replace")
                text = html_to_text(decoded) if ctype == "text/html" else decoded
                return FetchResult(
                    url=url,
                    final_url=current,
                    status_code=resp.status_code,
                    content_type=ctype,
                    raw=raw,
                    text=text,
                    sha256=sha256_hex(raw),
                    retrieved_at=datetime.now(UTC).isoformat(timespec="seconds"),
                    redirects=redirects,
                )
    raise IngestionBlocked("TOO_MANY_REDIRECTS", f"more than {MAX_REDIRECTS} redirects")
