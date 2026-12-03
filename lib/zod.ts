// The one Zod entry point of product code (lib/conventions/zod-entry.test.ts). Its members and the
// jitless setting live in the contracts package, whose schemas the phone app shares. This module
// builds the namespace itself, as the package's zod.ts does: a re-export of that `z` did not build.
export * as z from '@werkflow/contracts/zod-members';
