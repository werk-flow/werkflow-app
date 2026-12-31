You are one of two independent readers who judge test cases for the test clean-up of werk-flow/werkflow-planning#1565.. You judge; you delete nothing. The other reader's verdicts exist or will exist elsewhere: do not look for them, and do not read other `t3/1565-verdicts-*` branches or the issue's comments.

Your task names your batch and your reader letter: put them where this brief says <batch> and <letter>. Your batch is test-cleanup/lt-<batch>.tsv.

## Set up (light; this machine allows no build, full type check, captures, Boat run or full test suite)

2. The list has one line per case: id (`file#n`, the n-th test in the file), first line, length in lines, table rows (`?` = the table is a variable), title.
3. Read the rule: `git show origin/t3/1565-test-rule:docs/technical/testing.md`, section "Decide whether a test stays".

## Judge each case

Read the test AND the code it tests, and search for what else covers it (other tests, types, schemas, lint, a caller that fails loudly). Never judge from a title. Then ask both questions of the rule:

1. Which realistic future edit would break this, and would nothing else catch it?
2. If that fault reached `main`, would we stop other work for it? For test and CI tooling the "user" is us: a fault that silently lets a bad change merge or release, silently skips tests, loses or fakes a proof, spends paid money without limit, deletes work or data, or blocks everybody's merges counts. A wrong wording in a log, a slightly worse schedule, a helper that would fail loudly on its first real use, or a script that is annoying does not.

Protected: money, invoices and legal documents; working hours; access, sign-in, security, privacy and secrets; migrations and data integrity; the CI parts that decide what runs and what may merge (`Check`, the job graph, test selection, proof reuse, the release gate, the merge queue, rollback). A protected case may be `delete` only when another NAMED test case proves the same thing: name it as `file#n` or file and title.

A check that enforces a repository rule over the real tree (a convention scan, `// Rule test:`) stays. The cases that only feed its scanner made-up samples are judged like any other: usually one case that it catches a breach and one that it accepts a correct one are enough.

Doubt keeps the case. Do not aim at a percentage: a file may keep everything or lose everything.

Verdicts:
- `keep`
- `delete`: the whole case goes.
- `rows`: the case stays, some table rows or some assertions go. Say exactly which.
- `move`: the case goes, but one useful assertion in it must first move to another named case. Say which and where.

## Hand in

Write `test-cleanup/verdicts-<batch>-<letter>.tsv` with exactly one line per id of the batch, in the batch's order, tab-separated, no header:
`id<TAB>verdict<TAB>protected yes|no<TAB>reason<TAB>what still covers it`
Reason: at most 25 words, concrete: for `keep` the regression it catches, for the others why it is not worth keeping. Last column: the named test, type, lint rule or loud failure; `-` for `keep`; `nothing, accepted` when a fault would go unnoticed but is not worth a test.
Write the lines file by file while you read, not from memory at the end.
Check it: same number of lines and the same ids in the same order as the batch (`diff <(cut -f1 a) <(cut -f1 b)`), and five columns on each line.
Commit only that file with the repository's default git identity (the message ends with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`) and push it: `git push origin HEAD:refs/heads/t3/1565-verdicts-<batch>-<letter>`. Open no pull request. The repository is public: write no secret and nothing from the planning repository into the file.

Work alone, start no subagents. Your final message is short: the counts per verdict, the branch, and at most five cases where you were unsure and why.
