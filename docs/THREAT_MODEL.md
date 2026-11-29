# Threat model

Scope: single-user local MVP plus a static public demo. No authentication or multi-tenancy is claimed.

| Threat | Mitigation | Test |
| --- | --- | --- |
| SSRF through submitted URLs | https only, port 443, host allowlist (`ALLOWED_SOURCE_DOMAINS`), IP literals, localhost and metadata hosts rejected, DNS resolved and every address checked against private, loopback, link-local, CGNAT, reserved and IPv4-mapped ranges at every hop, manual redirects (max 3) re-validated, size cap, MIME allowlist | `tests/test_security.py` |
| DNS rebinding | Resolution check per hop; fails closed when DNS cannot be resolved locally (for example behind a forward-only proxy) | `test_dns_resolving_to_private_is_blocked` |
| Prompt injection in sources | Source text is wrapped as untrusted data, scripts and styles stripped, no tool use, typed schemas only, code audits every citation; injected instructions cannot change allowlists, scores or trust | `test_scripts_stripped_and_injection_is_inert_text`, eval cases `prompt_injection` |
| Hallucinated citations | Evidence and claim IDs validated against the frozen bundle; SUPPORTED needs linked evidence | `test_invented_citation_rejected...`, model eval |
| Record tampering | Append-only triggers; forecast versions hash-chained over canonical JSON and verified in browser and backend | `test_forecast_append_only`, parity chain tests |
| SQL injection | SQLAlchemy Core with bound parameters; analytics only run allowlisted queries; no model-generated SQL | `test_duckdb_analytics_allowlist` |
| Credential leakage | Keys only in backend environment; capabilities endpoint reports `key_configured` but never the key; `.env` git-ignored; secret scan on repo and exported bundle in CI | `scripts/check_no_secrets.py`, `test_health_and_capabilities` |
| Demo reaching a local backend | Demo build selects `DemoGateway` explicitly; `API_BASE` is empty in demo; E2E fails on any off-origin request; CI greps the bundle for backend URLs | `demo.spec.ts` |
| Cross-origin calls to the local API | CORS allows only `http://localhost:3000` and `http://127.0.0.1:3000`, no credentials | `test_cors_only_local_origins` |
| Sensitive idea disclosure | Local storage and local DB by default; hosted reviewer disabled until explicitly enabled with a user key; no analytics | settings UI, `HostedProvider.availability` |

Residual risks: the local API has no authentication (bind it to 127.0.0.1 only); HTML-to-text conversion is regex-based and only feeds inert text; Ollama itself is trusted local software.
