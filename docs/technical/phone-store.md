# The phone's store

Read this before you store anything on the phone or change what is stored. The phone app keeps today's visits, their work packs and the clock's unsent taps in one encrypted database (`apps/mobile/src/store/`), so all of it survives a dead spot ([decision 0013](../decisions/0013-native-mobile-app.md#local-data-on-a-lost-phone)). What the phone may keep, and how long, is [decision 0010](../decisions/0010-offline-field-sync-contract.md#device-data)'s.

- **At rest.** `expo-sqlite` is built with SQLCipher, a switch of its config plugin. `package.json` has Xcode build it from source, because Expo's precompiled one has no SQLCipher. `device-store.ts` makes the key on the phone and keeps it in `expo-secure-store`; it leaves the phone in no backup and outlives a sign-out. SQLite without SQLCipher ignores a key without a word, so the store reads `PRAGMA cipher_version` first and refuses to open without it.
- **Unreadable.** A file without its key, a key without its file and a key that does not fit mean that what was stored is lost. „Heute“ says so beside the server's day, and only the person's tap starts a new store. A key counts only once its database is finished, so a first start that breaks off is no loss. A key store that is locked or a file that is busy passes: the app offers another try and deletes nothing.
- **The day.** `day-store.ts` holds one day, of the person signed in last. A reader names person and organization, and the read deletes every other day. So a change of organization wipes the old one's day before the new one's shows. If that fails, „Heute“ says that the day is not stored, and each later load repeats the wipe. The day is also deleted at its `validUntil`, and with the session, however that ends: `clearingDay` ties both deletions together, so a failed one shows and repeats as the session's does. If the app is closed before that worked, the day stays encrypted until its end or until somebody signs in.
- **When the day loads.** `day.ts` follows the session: it shows the stored day at once, and asks the server after each check that confirmed the person's access, so a pull from the top of „Heute“ is such a check too. Beside the day the phone keeps when the server last confirmed it, which „Heute“ shows while no answer comes. A day the phone could not store it stores again on the next load, also without signal.
- **The work packs.** `pack-store.ts` holds one pack for each of today's jobs, so an Einsatz opens without signal that nobody opened before. A pack goes with its job's visit, its person, its organization and its own `validUntil`, whichever comes first, and the session's end wipes it together with the day. The one exception is the job the person is clocked in on ([decision 0013](../decisions/0013-native-mobile-app.md#what-the-phone-keeps-offline)): the server lets its pack outlive the day, and the phone keeps it until the clock leaves the job.
- **When a pack loads.** `packs.ts` asks for a pack when the phone has none for the job, when the day's version changed, when it is three hours old and the server answers a day anew, when a screen opens on the job, and once the server recorded that the clock started on it. The day's jobs go one after the other, and the first one without signal ends the round. So a day with four jobs costs four requests at its start, and about twenty in all with each job opened and clocked once and two refreshes. A job the server refuses is not asked for again until the day changes: each refusal loads the day anew, and asking again would never end.
- **Documents.** The phone keeps their names alone. A tap asks for the signed address, which the browser opens.
- **Unsent time.** `outbox/outbox-store.ts` keeps each tap on the clock until the server answers that it recorded it. These rows are work, not a cache: they outlive the session, and no wipe names them. [Decision 0010](../decisions/0010-offline-field-sync-contract.md#amendment-2026-11-12-the-time-outbox) owns the rules and `@werkflow/domain` the record's format. A record this app version cannot read stops every tap after it, and stays as it is.
- **The clock.** `clock/clock.ts` keeps the server's last clock beside the unsent time, for a start without signal ([decision 0013](../decisions/0013-native-mobile-app.md#amendment-2026-12-24-the-phones-clock)). It is deleted with the session, except while unsent time stands on it.
- **When unsent time goes out.** `outbox/outbox.ts` sends one event at a time, in the order of the taps, and only for the person and the organization of the live session ([decision 0013](../decisions/0013-native-mobile-app.md#amendment-2026-12-24-what-binds-an-unsent-time-event-to-its-person)). While the server no longer answers this version of the app, nothing goes out and every row stays as it is. `outbox/leaving.ts` asks before a person leaves some behind, and before a sign-out while their clock runs.
- **A newer server.** The server may add a field in `/v1/`, so `day-schema.ts` drops what this app does not know. The server itself builds the day with the contract's strict schema.

## How to work

1. Reach the database only through `use` of `device-store.ts`, which runs one piece of work after the other.
2. To change the schema, append an entry to `MIGRATIONS`. After an update is taken back, older code runs on the newer schema, so an entry only adds what that code can leave alone. A change that cannot is a new runtime ([decision 0013](../decisions/0013-native-mobile-app.md#local-store-versions-and-over-the-air-rollback)).
3. Let every row name its person and organization, and every reader ask for both.

## Never

- Change an entry of `MIGRATIONS` that shipped.
- Replace a store that cannot be read without the person's tap.
- Delete an unsent time event before the server recorded it, except when its person decides so.
- Say that a time is recorded because the phone holds it. `save` answers `on_device`.
- Use `withExclusiveTransactionAsync` of `expo-sqlite`: it opens a second connection, which has no key. Use `inTransaction`.

## Verify your work

1. Run `bun run mobile:test`. Its tests use a real SQLite, but only play SQLCipher.
2. [Run the app on a device](architecture.md#run-the-app-on-a-device). After the flows, `apps/mobile/e2e/stored-file.ts` reads the store's files from the phone, the journal and the write-ahead log included. The run fails if they are missing, start as a plain SQLite file or show a customer's name. On Android this needs an emulator whose adb may become root, such as the pinned one. A run of one flow skips it.
3. After a change to the outbox, run `bun run test:audit:focused --grep "@AUDIT-SECURITY-PHONE-OUTBOX"`. It runs the app's own session and outbox against the real server and reads for whom each time was recorded.
