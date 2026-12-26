"""Check the dates recorded for Health without reading any credential values."""

import argparse
import csv
import os
import re
import sys
from datetime import date, datetime, timezone
from pathlib import Path

DATES = ".github/scripts/credential-expiry.tsv"
# Without the new date, the next warning comes for a key that is gone.
AFTER_RENEWAL = f"After each renewal, record the new expiry date in `{DATES}`."


def documented_credentials():
    documented = []
    for filename, names_column in (("environments.md", 0), ("machine-setup.md", 1)):
        for line in Path("docs/technical", filename).read_text(encoding="utf-8").splitlines():
            if not line.startswith("| "):
                continue
            cells = [cell.strip() for cell in re.split(r"(?<!\\)\|", line.strip().strip("|"))]
            if len(cells) < 3 or f"](../../{DATES})" not in cells[-2]:
                continue
            # Deployment rows have one label. The agent row lists each machine's key.
            names = (
                [cells[names_column].replace("`", "")]
                if names_column == 0
                else re.findall(r"`([^`]+)`", cells[names_column])
            )
            documented += names
    return documented


def check(today):
    with Path(DATES).open(encoding="utf-8", newline="") as file:
        entries = list(csv.DictReader(file, delimiter="\t"))
    names = [entry["Credential"] for entry in entries]
    if not names or len(set(names)) != len(names) or sorted(names) != sorted(documented_credentials()):
        raise ValueError("Credential dates and the rows that link them must match one to one.")

    alerts = []
    environment = "dev"
    due = []
    for entry in entries:
        name, scope, expires, renew = (entry[key] for key in ("Credential", "Environment", "Expires", "Renew"))
        if scope not in ("dev", "prod") or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", expires):
            raise ValueError(f"Invalid environment or expiry date for {name}.")
        if not renew:
            raise ValueError(f"{name} needs its renewal steps.")
        days_left = (date.fromisoformat(expires) - today).days
        if days_left > 30:
            continue
        if scope == "prod":
            environment = "prod"
        due.append(expires)
        status = "Expired" if days_left < 0 else "Expires"
        level = "error" if days_left < 0 else "warning"
        print(f"::{level}::{name} ({scope}) {status.lower()} on {expires}.")
        alerts.append(f"- `{name}` ({scope}). {status} on {expires}. Renew: {renew}")

    if not alerts:
        return 0
    first = min(due)
    with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as output:
        print(f"expiry_environment={environment}", file=output)
        # The same title after the date, so that the day a key expires continues its issue.
        print(f"expiry_title=Owner action: keys expire on {first}", file=output)
        print("expiry_alerts<<EOF", *alerts, "", AFTER_RENEWAL, "EOF", sep="\n", file=output)
    return int(date.fromisoformat(first) < today)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--today", type=date.fromisoformat)
    try:
        sys.exit(check(parser.parse_args().today or datetime.now(timezone.utc).date()))
    except (OSError, KeyError, TypeError, ValueError) as error:
        sys.exit(f"::error::{error}")
