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
AFTER_RENEWAL = f"After each renewal, record the new expiry date in `{DATES}` and fill in missing names and access."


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


def renewal(entry):
    for field in ("Name", "Access", "Renew"):
        if not (entry.get(field) or "").strip():
            raise ValueError(f"{entry['Credential']} needs {field}.")
    name, access = entry["Name"], entry["Access"]
    details = "" if name == access == "-" else f"Name: {name}. Access: {access}. "
    if name == "not recorded" or "not recorded" in access:
        details += "Copy the missing details from the old key at the vendor before creating the new one. "
    return f"{details}Renew: {entry['Renew']}"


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
        name, scope, expires = (entry[key] for key in ("Credential", "Environment", "Expires"))
        if scope not in ("dev", "prod") or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", expires):
            raise ValueError(f"Invalid environment or expiry date for {name}.")
        steps = renewal(entry)
        days_left = (date.fromisoformat(expires) - today).days
        if days_left > 30:
            continue
        if scope == "prod":
            environment = "prod"
        due.append(expires)
        status = "Expired" if days_left < 0 else "Expires"
        level = "error" if days_left < 0 else "warning"
        print(f"::{level}::{name} ({scope}) {status.lower()} on {expires}.")
        alerts.append(f"- `{name}` ({scope}). {status} on {expires}. {steps}")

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
