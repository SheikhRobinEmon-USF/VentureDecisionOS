# Source registry

| Source | Adapter | Key | Status | License and reuse |
| --- | --- | --- | --- | --- |
| World Bank Indicators API v2 (`api.worldbank.org`) | `providers/worldbank.py` | none | Active. Pinned snapshot `packages/fixtures/sources/worldbank_wdi_us_bd.json`, retrieved 2026-11-29 (`lastupdated` 2026-11-11) | CC BY 4.0; values and short excerpts with attribution |
| User-submitted URLs on the allowlist | `providers/url_ingestion.py` | none | Active in local mode | Unknown per page; only short excerpts are shown; review terms before reuse |
| FRED | interface only | free key (`FRED_API_KEY`) | Optional, not used by seed flows | FRED terms |
| U.S. Census CBP, BLS | not implemented | none | Listed as missing (ClinicFlow clinic counts stay UNVERIFIED) | Public domain |
| IMF WEO | not implemented | none | Needs a checked SDMX endpoint and revision metadata; no guessed endpoint | IMF terms |
| Bangladesh Bank, Bangladesh Bureau of Statistics | not implemented | none | Reuse terms not reviewed; listed as missing | To be reviewed |
| Open-web search | none | n/a | Not available; never simulated | n/a |

## Indicators in the pinned snapshot (US and BD)
`PA.NUS.FCRF` official exchange rate (LCU per USD, period average), `PA.NUS.PPP` and `PA.NUS.PRVT.PP` PPP conversion factors, `NY.GDP.PCAP.CD`, `NY.GNP.PCAP.PP.CD`, `SP.POP.TOTL` (2025), `IT.NET.USER.ZS`, `FX.OWN.TOTL.ZS` (2024). The ICP benchmark is 2021; later PPP years are World Bank extrapolations.

Re-check offline or live:

```bash
uv run --project apps/api python scripts/verify_fixture_sources.py --live
```

New vintages are reported, never merged silently. Refresh deliberately with `scripts/fetch_worldbank_snapshot.py`, then `scripts/build_seed.py` and `scripts/build_golden.py`.
