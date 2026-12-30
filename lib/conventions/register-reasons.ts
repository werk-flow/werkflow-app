// A register of exceptions names each case with the reason it is right. Its own
// test finds the cases in today's code, so a register may grow without an
// approval, and a case without a reason fails there. Whether the reason is true,
// and whether the code could be fixed instead, is the reviewer's to judge
// (.claude/skills/astra-loop/SKILL.md, the round 1 brief).

/** Shorter than this, a reason names a category at best, not why this case is right. */
export const MINIMUM_REASON_LENGTH = 30;

/** The cases of a register whose reason is missing or too short to be one. */
export const casesWithoutReason = (register: Readonly<Record<string, string>>): string[] =>
  Object.entries(register)
    .filter(([, reason]) => reason.trim().length < MINIMUM_REASON_LENGTH)
    .map(([name]) => name);
