# The phone's store

Read this before you store anything on the phone or change what is stored. The phone app keeps today's visits and the clock's unsent taps in one encrypted database (`apps/mobile/src/store/`), so both survive a dead spot ([decision 0013](../decisions/0013-native-mobile-app.md#local-data-on-a-lost-phone)). What the phone may keep, and how long, is [decision 0010](../decisions/0010-offline-field-sync-contract.md#device-data)'s.

- **At rest.** `expo-sqlite` is built with SQLCipher, a switch of its config plugin. `package.json` has Xcode build it from source, because Expo's precompiled one has no SQLCipher. `device-store.ts` makes the key on the phone and keeps it in `expo-secure-store`; it leaves the phone in no backup and outlives a sign-out. SQLite without SQLCipher ignores a key without a word, so the store reads `PRAGMA cipher_version` first and refuses to open without it.
- **Unreadable.** A file without its key, a key without its file, a key that does not fit and a damaged file mean that what was stored is lost. „Heute“ says so beside the server's day, and only the person's tap starts a new store. A key counts only once its database is finished, so a first start that breaks off is no loss. A key store that is locked or a file that is busy passes: the app offers another try and deletes nothing. Opening reads only the first page. SQLCipher answers a damaged page behind it with changing errors or with zeros, but from then on that connection takes its file for no database. So after each failure the store asks the connection once more. An unreadable store and its key stay on the phone, also after the session ([why](../decisions/0013-native-mobile-app.md#amendment-2026-12-25-leaving-with-unsent-time)). A sign-out by a tap first says that unsent time may be lost.
- **The day.** `day-store.ts` holds one day, of the person signed in last. A reader names person and organization, and the read deletes every other day. So a change of organization wipes the old one's day before the new one's shows. If that fails, „Heute“ says that the day is not stored, and each later load repeats the wipe. The day is also deleted at its `validUntil`, and with the session, however that ends: `clearingDay` ties both deletions together, so a failed one shows and repeats as the session's does. If the app is closed before that worked, the next start without a session repeats the deletion and shows a failure, as does a sign-in whose organization is not known yet. A deletion that meets a store it cannot read leaves it.
- **When the day loads.** `day.ts` follows the session: it shows the stored day at once, and asks the server after each check that confirmed the person's access. A day the phone could not store it stores again on the next load, also without signal.
- **Unsent time.** `outbox/outbox-store.ts` keeps each tap on the clock until the server answers that it recorded it. These rows are work, not a cache: they outlive the session, and no wipe names them. [Decision 0010](../decisions/0010-offline-field-sync-contract.md#amendment-2026-11-12-the-time-outbox) owns the rules and `@werkflow/domain` the record's format. While this app version cannot read one of a person's records there, a tap or their clock, it sends none of their taps and changes no stored row. Two exceptions change the rows it can read: a stop the server just answered, and the person's own „Erneut senden“ and „Löschen“. It still stores new taps behind it. „Löschen“ waits for a send in flight, because the server may still record that tap.
- **The clock.** `clock/clock.ts` keeps the server's last clock beside the unsent time, for a start without signal. The phone keeps one, of the live session's person and organization, and any other only while unsent time stands on it. It outlives midnight without its minutes ([why](../decisions/0010-offline-field-sync-contract.md#amendment-2026-12-25-the-clock-a-phone-keeps)). A tap the store did not take stays in the open app until it is saved, and the person is asked before they leave it. If their session ends by itself, the tap waits for their next sign-in; closing the app loses it.
- **When unsent time goes out.** `outbox/outbox.ts` sends one event at a time, in the order of the taps, and only for the person and the organization of the live session ([decision 0013](../decisions/0013-native-mobile-app.md#amendment-2026-12-24-what-binds-an-unsent-time-event-to-its-person)). `outbox/leaving.ts` asks before a person leaves some behind.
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
