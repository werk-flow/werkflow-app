You are the third reader of the test clean-up. Two readers judged every case of a batch independently. You decide the cases in `test-cleanup/decide-<batch>.tsv`: those where they differ, those where one of them was unsure, those where both would cut only a part, and deletions in a protected area. For a deletion in a protected area, confirm that another named test which stays proves the same; without one the verdict is `keep`.

Columns: id, first line, title, then reader a's verdict, protected, reason, cover, then reader b's verdict, protected, reason, cover.

First read test-cleanup/BRIEF.md: its set-up limits, its two questions, its protected areas and its verdicts apply to you. Only its hand-in differs, below.

For each case read the test and the code it tests yourself, and check what each reader claims: open the named cover and confirm that it proves the same thing. A verdict whose named cover does not hold loses. When a doubt remains, the verdict is `keep`. For `rows` and `move`, give one exact instruction that somebody else can carry out without asking: which rows or assertions go, by their text, and what stays.

The first reviews of the finished deletions found one kind of mistake again and again: a named cover that runs the same function but skips the exact branch. Before a deletion, name the one line of code the case guards and ask whether the cover still fails when that line is wrong. Look at these above all: the edge of a time or a size, the second role, device or machine, the second caller or path (a snapshot next to a run, a foreign organization next to a missing right), one half of a two-part condition, a batch next to a single item, what is printed next to what is passed on, and a cover that itself goes. If the fault matters and the cover does not fail, the verdict is `keep`, or `rows` that leaves the one assertion.

Several cases can guard one mechanism. If every one of them would go and the fault matters by the rule, keep the one that proves the most.

Hand in `test-cleanup/decided-<batch>.tsv`: one line per id, same order, tab-separated, no header: `id<TAB>verdict<TAB>protected yes|no<TAB>reason (at most 30 words)<TAB>cover, or the exact instruction for rows and move`. Check the ids and the five columns. Commit only that file and push it: `git push origin HEAD:refs/heads/t3/1565-decided-<batch>`. No pull request, no subagents, nothing secret in the file. Your final message: the counts per verdict, the branch, and at most three doubts.
