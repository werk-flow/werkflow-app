// For the components only: it goes once the UI overhaul is on `main` (werk-flow/werkflow-planning#692).
// Through helpers.ts, so the app shell still loads that module once for every page that uses it. From
// the package directly, each page carries its own copy and the bundler cuts the shell into one more
// script (lab.field.cold-start, lab.admin.tasks-open).
export { applyTransitionEcho } from './helpers';
