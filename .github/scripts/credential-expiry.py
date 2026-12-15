"""Check the dates recorded for Health without reading any credential values."""

import argparse
import csv
import os
import re
import sys
from datetime import date, datetime, timezone
from pathlib import Path

DATES = ".github/scripts/credential-expiry.tsv"
# Each rotation step ends with the new date, or the next warning comes for a key that is gone.
UPDATE_STEP = "`credential-expiry.tsv` date"


def rotation_steps():
    steps = {}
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
            if UPDATE_STEP not in cells[-1]:
                raise ValueError(f"{filename}: the rotation step of {', '.join(names)} must say to update its {UPDATE_STEP}.")
            for name in names:
                if name in steps:
                    raise ValueError(f"{filename} needs one rotation entry for {name}.")
                steps[name] = cells[-1].replace(r"\|", "|")
    return steps


def check(today):
    with Path(DATES).open(encoding="utf-8", newline="") as file:
        entries = list(csv.DictReader(file, delimiter="\t"))
    rotate = rotation_steps()
    names = {entry["Credential"] for entry in entries}
    if not names or len(names) != len(entries) or names != rotate.keys():
        raise ValueError("Credential dates and linked rotation rows must match one to one.")

    alerts = []
    environment = "dev"
    expired = False
    for entry in entries:
        name, scope, expires = (entry[key] for key in ("Credential", "Environment", "Expires"))
        if scope not in ("dev", "prod") or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", expires):
            raise ValueError(f"Invalid environment or expiry date for {name}.")
        days_left = (date.fromisoformat(expires) - today).days
        if days_left > 30:
            continue
        if scope == "prod":
            environment = "prod"
        if days_left < 0:
            expired = True
        status = "Expired" if days_left < 0 else "Expires"
        level = "error" if days_left < 0 else "warning"
        print(f"::{level}::{name} ({scope}) {status.lower()} on {expires}.")
        alerts.append(f"- `{name}` ({scope}). {status} on {expires}. Rotate: {rotate[name]}")

    if alerts:
        with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as output:
            print(f"environment={environment}", file=output)
            print("expiry_alerts<<EOF", *alerts, "EOF", sep="\n", file=output)
    return int(expired)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--today", type=date.fromisoformat)
    try:
        sys.exit(check(parser.parse_args().today or datetime.now(timezone.utc).date()))
    except (OSError, KeyError, TypeError, ValueError) as error:
        sys.exit(f"::error::{error}")
