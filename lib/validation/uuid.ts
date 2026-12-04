// The app's entry to the one uuid validator, which the contracts package owns so the phone app
// validates ids by the same rule (packages/contracts/src/uuid.ts).
export { isUuid, uuidSchema } from '@werkflow/contracts/uuid';
