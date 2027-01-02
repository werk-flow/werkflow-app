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

# health-check.sh refuses every address refused here, so Health finds it before a release does.
URL = re.compile(r"postgres(?:ql)?://([^:/@]+)(?::([^@]*))?@([^:/?@,%]+)(?::(\d+))?(?:/([^?@]*))?(?:\?([^@]*))?")
URL_OPTIONS = {
    "sslmode": "PGSSLMODE",
    "connect_timeout": "PGCONNECT_TIMEOUT",
    "application_name": "PGAPPNAME",
}

# The files the CLI runs statement by statement (its migration-apply.ts, migration-file.ts and
# sql-split.ts). There `set local` has no effect, and a retry would meet what an earlier statement
# left behind.
NO_TRANSACTION = "-- pg-delta: transaction=false"
# Comments, strings and function bodies. Comments nest, so their end is found by COMMENT_EDGE.
NOT_CODE = re.compile(
    r"""--[^\r\n]*|/\*
    |\b[eE]'(?:[^'\\]|\\.|'')*'(?:(?:\s|--[^\r\n]*[\r\n])*'(?:[^'\\]|\\.|'')*')*
    |'(?:[^']|'')*'|"[^"]*"|(?<![\w$])(\$\w*\$).*?\1""",
    re.DOTALL | re.VERBOSE,
)
COMMENT_EDGE = re.compile(r"/\*|\*/")
ATOMIC_BODY = re.compile(r"\bbegin\s+atomic\b(?:.*?;)??\s*end\b", re.IGNORECASE | re.DOTALL)
RUNS_ALONE = re.compile(
    r"""(?:begin|start\s+transaction|commit|end|abort|prepare\s+transaction
    |rollback(?!\s+(?:(?:work|transaction)\s+)?to\b)
    |create\s+(?:unique\s+)?index\s+concurrently|drop\s+index\s+concurrently|reindex\b.*\sconcurrently
    |vacuum|cluster|alter\s+system)\b""",
    re.IGNORECASE | re.DOTALL | re.VERBOSE,
)

APPLYING = re.compile(r"Applying migration (.+\.sql)\.\.\.")
SQL_ERROR = re.compile(r"[A-Z]+: .*\(SQLSTATE ([0-9A-Z]{5})\)")
AT_STATEMENT = re.compile(r"At statement: (\d{1,4})")
ADDRESS = re.compile(r"\d+(?:\.\d+){3}(?::\d+)?|[0-9a-f]*:[0-9a-f]*:[0-9a-f:.]*", re.IGNORECASE)


def connection(url):
    """The PG* variables for the URL, so that no program gets it as an argument, and its parts to hide."""
    match = URL.fullmatch(url.strip())
    options = parse_qsl(match[6] or "", keep_blank_values=True) if match else []
    names = [name for name, _ in options]
    if not match or not URL_OPTIONS.keys() >= set(names) or len(names) != len(set(names)):
        sys.exit("::error::DATABASE_URL has a shape this script does not know. No migration ran.")
    user, password, host, port, database = (unquote(part or "") for part in match.groups()[:5])
    variables = {"PGUSER": user, "PGPASSWORD": password, "PGHOST": host, "PGPORT": port, "PGDATABASE": database}
    variables |= {URL_OPTIONS[name]: value for name, value in options}
    # The pooler's user name ends in the project, which it can report alone.
    hidden = {url.strip(), match[2] or "", user, password, host, database, *user.split(".")}
    return variables, sorted(hidden - {""}, key=len, reverse=True)


def code_only(sql):
    """The SQL with a space for every comment, string and function body."""
    code, at = "", 0
    while match := NOT_CODE.search(sql, at):
        code += sql[at : match.start()] + " "
        at = match.end()
        depth = match[0] == "/*"
        while depth:
            # The CLI lets two edges share a character, as in `/*/`.
            edge = COMMENT_EDGE.search(sql, at - 1)
            if not edge:
                return code
            depth += 1 if edge[0] == "/*" else -1
            at = edge.end()
    return ATOMIC_BODY.sub(" ", code + sql[at:])


def protect(migrations):
    """Put the lock timeout into every file the CLI runs in one transaction; return their names."""
    protected = set()
    for path in migrations.glob("*.sql"):
        content = path.read_bytes()
        sql = content.decode("utf-8-sig")
        marked = sql.split("\n")[0].removesuffix("\r") == NO_TRANSACTION
        if not marked and not any(RUNS_ALONE.match(part.strip()) for part in code_only(sql).split(";")):
            path.write_bytes(LOCK_TIMEOUT + content)
            protected.add(path.name)
    return protected


def hide(line, hidden):
    for part in hidden:
        line = line.replace(part, "***")
    return ADDRESS.sub("***", line)


def push(folder, environment, hidden, protected):
    """Run the CLI once; return its exit code and whether a new try is safe."""
    file = code = statement = None
    applied = False
    with subprocess.Popen(
        ["supabase", "db", "push", "--include-all", "--db-url", "postgresql://", "--workdir", folder],
        env=environment,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        encoding="utf-8",
        errors="replace",
    ) as cli:
        for line in map(str.rstrip, cli.stdout):
            applying = None if applied else APPLYING.fullmatch(line)
            if applying:
                file = applying[1]
                print(line)
                if file not in protected:
                    print(f"{file} runs without a lock timeout: not all of it can run in one transaction.")
            elif file is None:
                print(hide(line, hidden))
            elif not applied:
                # The CLI prints nothing between two files, so this line is the end or the error.
                # Every later line can quote data.
                applied = True
                error = SQL_ERROR.fullmatch(line)
                code = error and error[1]
            elif statement is None and (at := AT_STATEMENT.fullmatch(line)):
                statement = int(at[1])
    if cli.returncode and file:
        # The CLI counts from 0, and the lock timeout is statement 0 of a protected file.
        number = "unknown" if statement is None else statement + (file not in protected)
        print(f"{file} failed: SQLSTATE {code or 'unknown'}, statement {number}.")
        print("The database's own text can quote customer data, so it stays out of this log. Supabase's Postgres log has it.")
    locked = code == "55P03"
    if locked and file not in protected:
        print(f"::error::{file} did not get a lock, and parts of it may be applied already. Check them before the next push.")
    # A negative code is the signal that ended the CLI.
    return cli.returncode if cli.returncode >= 0 else 1, locked and file in protected


def main():
    sys.stdout.reconfigure(line_buffering=True)
    variables, hidden = connection(os.environ["DATABASE_URL"])
    inherited = {name: value for name, value in os.environ.items() if name != "DATABASE_URL" and name[:2] != "PG"}
    environment = inherited | {name: value for name, value in variables.items() if value}
    with tempfile.TemporaryDirectory() as folder:
        # Everything the CLI can read beside the migrations: config.toml, the templates it names, roles.sql.
        shutil.copytree("supabase", Path(folder, "supabase"))
        protected = protect(Path(folder, "supabase/migrations"))
        for tries, pause in enumerate((*PAUSES, None), start=1):
            status, again = push(folder, environment, hidden, protected)
            if status == 0 or not again:
                return status
            if pause is None:
                print(f"::error::A migration did not get its lock in {tries} tries. Nothing of it stays; those before it do.")
                return status
            print(f"::warning::A migration did not get its lock and gave it back. Try {tries + 1} starts in {pause} s.")
            subprocess.run(["sleep", str(pause)], check=True)


if __name__ == "__main__":
    sys.exit(main())
