"""World Bank Indicators API adapter (keyless official source)."""

from __future__ import annotations

import json
from datetime import UTC, datetime
from typing import Any

import httpx

from ..services.canonical import sha256_hex

BASE = "https://api.worldbank.org/v2"
SOURCE_ID = "src-worldbank-wdi"
PUBLISHER = "World Bank, World Development Indicators"
LICENSE = "CC BY 4.0 (World Bank Open Data terms of use)"
ISO3 = {"US": "USA", "BD": "BGD"}
ISO2 = {v: k for k, v in ISO3.items()}
INDICATORS: dict[str, dict[str, str]] = {
    "PA.NUS.FCRF": {"unit": "LCU per USD, period average", "category": "fx"},
    "PA.NUS.PPP": {"unit": "LCU per international $, GDP", "category": "ppp"},
    "PA.NUS.PRVT.PP": {"unit": "LCU per international $, household consumption", "category": "ppp"},
    "NY.GDP.PCAP.CD": {"unit": "current USD per person", "category": "income"},
    "NY.GNP.PCAP.PP.CD": {"unit": "current international $ per person (PPP)", "category": "income"},
    "SP.POP.TOTL": {"unit": "persons", "category": "population"},
    "IT.NET.USER.ZS": {"unit": "% of population", "category": "digital"},
    "FX.OWN.TOTL.ZS": {"unit": "% of population ages 15+", "category": "finance"},
}


class WorldBankUnavailable(Exception):
    pass


def indicator_url(code: str, countries: list[str]) -> str:
    c = ";".join(ISO3[x] for x in countries)
    return f"{BASE}/country/{c}/indicator/{code}?format=json&mrnev=1&per_page=50"


def observation_line(obs: dict[str, Any]) -> str:
    return f"{obs['country_name']} ({obs['iso3']}) {obs['period']}: {obs['indicator_name']} = {obs['value']}"


def fetch_indicators(
    countries: list[str], codes: list[str] | None = None, client: httpx.Client | None = None
) -> dict[str, Any]:
    codes = codes or list(INDICATORS)
    own = client is None
    client = client or httpx.Client(timeout=20.0, headers={"User-Agent": "VentureDecisionOS/0.1"})
    observations: list[dict[str, Any]] = []
    raw_parts: list[dict[str, Any]] = []
    failures: list[dict[str, str]] = []
    try:
        for code in codes:
            url = indicator_url(code, countries)
            try:
                r = client.get(url)
                r.raise_for_status()
                data = r.json()
            except (httpx.HTTPError, json.JSONDecodeError) as exc:
                failures.append({"indicator": code, "url": url, "error": type(exc).__name__})
                continue
            if not isinstance(data, list) or len(data) < 2 or data[1] is None:
                failures.append({"indicator": code, "url": url, "error": "no data returned"})
                continue
            meta, rows = data[0], data[1]
            raw_parts.append({"url": url, "response": data})
            for row in rows:
                iso3 = row.get("countryiso3code")
                if iso3 not in ISO2:
                    continue
                value = row.get("value")
                observations.append(
                    {
                        "indicator": code,
                        "indicator_name": row["indicator"]["value"],
                        "country": ISO2[iso3],
                        "iso3": iso3,
                        "country_name": row["country"]["value"],
                        "period": row.get("date"),
                        "value": None if value is None else repr(value) if isinstance(value, float) else str(value),
                        "unit": INDICATORS.get(code, {}).get("unit", row.get("unit") or ""),
                        "category": INDICATORS.get(code, {}).get("category", "other"),
                        "source_last_updated": meta.get("lastupdated"),
                        "url": url,
                        "human_url": f"https://data.worldbank.org/indicator/{code}?locations={'-'.join(countries)}",
                    }
                )
    finally:
        if own:
            client.close()
    if not observations:
        raise WorldBankUnavailable(f"World Bank API returned no observations ({len(failures)} failures)")
    raw = json.dumps(raw_parts, sort_keys=True, separators=(",", ":"))
    text = "\n".join(observation_line(o) for o in observations)
    return {
        "source_id": SOURCE_ID,
        "publisher": PUBLISHER,
        "license": LICENSE,
        "adapter": "worldbank-indicators-v2",
        "retrieved_at": datetime.now(UTC).isoformat(timespec="seconds"),
        "raw_sha256": sha256_hex(raw),
        "text_sha256": sha256_hex(text),
        "transformation": [
            "GET each indicator with mrnev=1 (most recent non-empty value) for the listed countries",
            "keep countryiso3code, date, value, indicator name and lastupdated",
            "render one text line per observation: '<country> (<iso3>) <year>: <indicator> = <value>'",
        ],
        "text": text,
        "observations": observations,
        "failures": failures,
        "raw": raw_parts,
    }
