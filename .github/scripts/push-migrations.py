"""Apply pending migrations, and give a lock back instead of holding up every reader behind it.

staging.yml and release.yml run this from the repository root with DATABASE_URL and the pinned
Supabase CLI. The CLI runs a migration and its ledger row in one transaction, so `set local` as
the first statement covers the whole file and ends with it. A lock timeout in the connection
options never arrives: Supabase's pooler drops it.
"""

import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from urllib.parse import parse_qsl, unquote

LOCK_TIMEOUT = b"set local lock_timeout = '5s';\n"
# Seconds before the 2nd to 5th try.
PAUSES = (5, 10, 20, 40)

# The shape health-check.sh accepts.
URL = re.compile(r"postgres(?:ql)?://([^:/@]+)(?::([^@]*))?@([^:/?@]+)(?::(\d+))?(?:/([^?@]*))?(?:\?([^@]*))?")
URL_OPTIONS = {
    "sslmode": "PGSSLMODE",
    "connect_timeout": "PGCONNECT_TIMEOUT",
    "application_name": "PGAPPNAME",
}

# The files the CLI runs statement by statement (its migration-apply.ts and migration-file.ts).
# There `set local` has no effect, and a retry would meet what an earlier statement left behind.
NO_TRANSACTION = "-- pg-delta: transaction=false"
NOT_CODE = re.compile(
    r"""--[^\r\n]*|/\*.*?\*/|\be'(?:[^'\\]|\\.|'')*'|'(?:[^']|'')*'|"[^"]*"|(?<![\w$])(\$\w*\$).*?\1""",
    re.IGNORECASE | re.DOTALL,
)
RUNS_ALONE = re.compile(
    r"""(?:begin|start\s+transaction|commit|abort|prepare\s+transaction
    |rollback(?!\s+(?:(?:work|transaction)\s+)?to\b)
    |create\s+(?:unique\s+)?index\s+concurrently|drop\s+index\s+concurrently|reindex\b.*\sconcurrently
    |vacuum|cluster|alter\s+system)\b""",
    re.IGNORECASE | re.DOTALL | re.VERBOSE,
)

APPLYING = re.compile(r"Applying migration (\S+\.sql)\.\.\.")
SQL_ERROR = re.compile(r"[A-Z]+: .*\(SQLSTATE ([0-9A-Z]{5})\)")
ADDRESS = re.compile(r"\d+(?:\.\d+){3}(?::\d+)?|[0-9a-f]*:[0-9a-f]*:[0-9a-f:.]*", re.IGNORECASE)


def connection(url):
    """The PG* variables for the URL, so that no program gets it as an argument, and its parts to hide."""
    match = URL.fullmatch(url.strip())
    options = parse_qsl(match[6] or "", keep_blank_values=True) if match else []
    if not match or any(name not in URL_OPTIONS for name, _ in options):
        sys.exit("::error::DATABASE_URL has a shape this script does not know. No migration ran.")
    user, password, host, port, database = (unquote(part or "") for part in match.groups()[:5])
    variables = {"PGUSER": user, "PGPASSWORD": password, "PGHOST": host, "PGPORT": port, "PGDATABASE": database}
    variables |= {URL_OPTIONS[name]: value for name, value in options}
    # The pooler's user name ends in the project, which it can report alone.
    hidden = {url.strip(), match[2] or "", user, password, host, database, *user.split(".")}
    return variables, sorted(hidden - {""}, key=len, reverse=True)


def protect(migrations):
    """Put the lock timeout into every file the CLI runs in one transaction; return the others' names."""
    unchanged = set()
    for path in migrations.glob("*.sql"):
        content = path.read_bytes()
        sql = content.decode("utf-8-sig")
        statements = NOT_CODE.sub(" ", sql).split(";")
        if sql.split("\n")[0].removesuffix("\r") == NO_TRANSACTION or any(
            RUNS_ALONE.match(statement.strip()) for statement in statements
        ):
            unchanged.add(path.name)
        else:
            path.write_bytes(LOCK_TIMEOUT + content)
    return unchanged


def hide(line, hidden):
    connecting = "connect" in line.lower()
    for part in hidden:
        # The default name also stands in every other statement the CLI quotes.
        if connecting or part != "postgres":
            line = line.replace(part, "***")
    return ADDRESS.sub("***", line) if connecting else line


def push(folder, environment, hidden, unchanged):
    """Run the CLI once; return its exit code and whether a new try is safe."""
    file = code = None
    with subprocess.Popen(
        ["supabase", "db", "push", "--include-all", "--db-url", "postgresql://", "--workdir", folder],
        env=environment,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        encoding="utf-8",
        errors="replace",
    ) as cli:
        for line in cli.stdout:
            print(hide(line.rstrip("\n"), hidden))
            applying = APPLYING.search(line)
            file = applying[1] if applying else file
            if applying and file in unchanged:
                print(f"{file} runs without a lock timeout: not all of it can run in one transaction.")
            # Only the first error line counts. The CLI quotes the failed statement after it.
            error = SQL_ERROR.fullmatch(line.strip())
            code = code or (error and error[1])
    locked = code == "55P03" and file is not None
    if locked and file in unchanged:
        print(f"::error::{file} did not get a lock, and parts of it may be applied already. Check them before the next push.")
    # A negative code is the signal that ended the CLI.
    return cli.returncode if cli.returncode >= 0 else 1, locked and file not in unchanged


def main():
    sys.stdout.reconfigure(line_buffering=True)
    variables, hidden = connection(os.environ["DATABASE_URL"])
    inherited = {name: value for name, value in os.environ.items() if name != "DATABASE_URL" and name[:2] != "PG"}
    environment = inherited | {name: value for name, value in variables.items() if value}
    with tempfile.TemporaryDirectory() as folder:
        # Everything the CLI can read beside the migrations: config.toml, the templates it names, roles.sql.
        shutil.copytree("supabase", Path(folder, "supabase"))
        unchanged = protect(Path(folder, "supabase/migrations"))
        for tries, pause in enumerate((*PAUSES, None), start=1):
            status, again = push(folder, environment, hidden, unchanged)
            if status == 0 or not again:
                return status
            if pause is None:
                print(f"::error::A migration did not get its lock in {tries} tries. Nothing of it stays; those before it do.")
                return status
            print(f"::warning::A migration did not get its lock and gave it back. Try {tries + 1} starts in {pause} s.")
            subprocess.run(["sleep", str(pause)], check=True)


if __name__ == "__main__":
    sys.exit(main())
