import { installWithRoom } from '../lib/testing/runner/setup-turn';

// Run from a scratch checkout before node_modules exists.
process.exitCode = await installWithRoom(process.cwd(), (waiting) => {
  if (waiting) console.log(`[install] waits: ${waiting.reason}`);
});
