"""Scan files for credential patterns. Used on the repo and on the exported demo (apps/web/out*).

  python scripts/check_no_secrets.py [paths...]
Exit code 1 on any finding. Placeholders in .env.example are allowed (empty values).
"""

import re
import sys
from pathlib import Path

PATTERNS = {
    "openrouter key": re.compile(r"sk-or-v1-[A-Za-z0-9]{20,}"),
    "openai-style key": re.compile(r"\bsk-[A-Za-z0-9]{32,}\b"),
    "github token": re.compile(r"\bgh[pousr]_[A-Za-z0-9]{30,}\b"),
    "aws access key": re.compile(r"\bAKIA[0-9A-Z]{16}\b"),
    "private key block": re.compile(r"-----BEGIN (RSA |EC |OPENSSH |)PRIVATE KEY-----"),
    "assigned api key": re.compile(r"(OPENROUTER_API_KEY|FRED_API_KEY)[ \t]*[=:][ \t]*['\"]?[A-Za-z0-9_\-]{12,}"),
    "bearer literal": re.compile(r"Bearer\s+[A-Za-z0-9_\-]{24,}"),
}
SKIP_DIRS = {"node_modules", ".git", ".venv", ".next", "__pycache__", "test-results", "playwright-report"}
SKIP_SUFFIX = {".png", ".jpg", ".woff", ".woff2", ".ico", ".duckdb", ".lock"}


def scan(root: Path) -> list[str]:
    hits = []
    files = [root] if root.is_file() else [p for p in root.rglob("*") if p.is_file() and not (set(p.parts) & SKIP_DIRS)]
    for f in files:
        if f.suffix in SKIP_SUFFIX or f.name == "check_no_secrets.py" or f.stat().st_size > 5_000_000:
            continue
        try:
            text = f.read_text(errors="ignore")
        except OSError:
            continue
        for name, rx in PATTERNS.items():
            for m in rx.finditer(text):
                hits.append(f"{f}: {name}: {m.group(0)[:12]}…")
    return hits


if __name__ == "__main__":
    roots = [Path(p) for p in sys.argv[1:]] or [Path(".")]
    found = [h for r in roots for h in scan(r)]
    for h in found:
        print(h)
    print(f"secret scan: {len(found)} finding(s) in {', '.join(map(str, roots))}")
    sys.exit(1 if found else 0)
