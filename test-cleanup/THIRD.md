You are the third reader of the test clean-up. Two readers judged every case of a batch independently. You decide the cases in `test-cleanup/decide-<batch>.tsv`: those where they differ, those where one of them was unsure, those where both would cut only a part, and deletions in a protected area. For a deletion in a protected area, confirm that another named test which stays proves the same; without one the verdict is `keep`.

Columns: id, first line, title, then reader a's verdict, protected, reason, cover, then reader b's verdict, protected, reason, cover.

First read test-cleanup/BRIEF.md: its set-up limits, its two questions, its protected areas and its verdicts apply to you. Only its hand-in differs, below.

For each case read the test and the code it tests yourself, and check what each reader claims: open the named cover and confirm that it proves the same thing. A verdict whose named cover does not hold loses. When a doubt remains, the verdict is `keep`. For `rows` and `move`, give one exact instruction that somebody else can carry out without asking: which rows or assertions go, by their text, and what stays.

Several cases can guard one mechanism. If every one of them would go and the fault matters by the rule, keep the one that proves the most.

Hand in `test-cleanup/decided-<batch>.tsv`: one line per id, same order, tab-separated, no header: `id<TAB>verdict<TAB>protected yes|no<TAB>reason (at most 30 words)<TAB>cover, or the exact instruction for rows and move`. Check the ids and the five columns. Commit only that file and push it: `git push origin HEAD:refs/heads/t3/1565-decided-<batch>`. No pull request, no subagents, nothing secret in the file. Your final message: the counts per verdict, the branch, and at most three doubts.
