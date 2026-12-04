// The namespace `z` for the package's schema modules and for another package
// (`import { z } from '@werkflow/contracts/zod'`). lib/zod.ts builds the app's
// `z` from the members module the same way. A schema module never imports the
// members module itself: `import * as z` of it let the bundler take only the
// members a module uses, which split Zod's coerce, iso and compat modules out
// of the Zod chunk, and the field cold start loaded more scripts
// (lib/conventions/zod-entry.test.ts).
export * as z from './zod-members';
