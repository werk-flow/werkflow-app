# Extra for batches of `apps/mobile`

Read this after BRIEF.md. These are unit tests of the field app (React Native, Android and iOS): state machines, messages, and a few rendered controls. The users are field workers, often offline, often with gloves, on old phones.

- Line numbers and code count on `origin/main` at `d505900456`. Read the tests and the code there. The rule text is in `docs/technical/testing.md`, "Decide whether a test stays", at that commit.
- The whole area takes about 50 s of unit test time, so speed is no reason to delete here. A case goes only when it costs upkeep and protects nothing: it repeats another case, states what the types already exclude, or fixes harmless wording.
- A case earns its place when it shows what a worker sees or may do, what is sent, what survives a lost connection, a restart, a killed app, a refused or late answer, or that one tap has one effect.
- Protected, in addition to the brief: anything that could lose, double or falsify a report, a photo, a dictation, a material line, a visit outcome, a signature or a recorded time; offline saves and their retries; access and sign-in; personal data on the phone. Such a case is `keep` with `yes` in the third column. The files about the clock, own time, outbox, store, session and customer decisions are not in your batch for this reason.
- Few other tests reach this code. Native behaviour is checked only by the journeys in `apps/mobile/e2e`, which don't run for each change. Before you call something covered, open the cover at `d505900456` and check that it runs the same branch: same caller, input and order of answers. Name the concrete fault you would plant for each `delete`, and check in your head that the cover fails on it. Never name a case you judge `delete` yourself.
- German messages to the worker: one case per distinct meaning is enough. Keep the case when a wrong message would send the worker the wrong way (for example "gespeichert" for something not saved).
- Say in your final message which whole files could go.
