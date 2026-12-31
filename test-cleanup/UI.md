# Extra for batches of `tests/ui-contracts`

Read this after BRIEF.md. These specs mount a real component in a browser with stubbed boundaries. Read the spec, its fixture and boundaries, and the component it mounts.

- A case earns its place when it shows a user-visible rule: what an action saves, what a role may see or do, what happens on a failed or late answer, double presses, focus and keyboard, a value that must stay while data refreshes, a state a person can be stuck in.
- Usually not worth a test: CSS classes or exact pixels, spacing, the exact wording of a harmless label, the order of decoration, a picture taken without a comparison, a state the type system or a registry component already guarantees, the same registry control tested again in another feature, several near-identical states where one shows the rule.
- Before you call something covered elsewhere, search the other places that can prove it: another spec here, a unit test of the pure function, a browser journey in `tests/acceptance`, the audits in `tests/audit` (contrast, accessibility, layout, skeletons, visual references), the lint rules. Name it.
- Protected here includes what a page writes for money, invoices, recorded time, and what a role is refused.
- Accessibility behaviour (focus, names, keyboard, announcements) that the audits do not check stays.
- `drift-layouts.spec.ts`: a kept unit test, `lib/testing/drift-layouts.test.ts#13`, relies on a browser case there. Say so if you delete that browser case.
- Say in your final message which whole files could go, and which cases take long because they wait or loop.
