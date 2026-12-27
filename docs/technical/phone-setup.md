# The phone app's accounts and addresses

Read this before you change how the phone app reaches staging or gets its updates. The release lanes that use this setup are planned in `werk-flow/werkflow-planning#705`.

## Expo

Expo sends updates to installed apps without a store release. The owner chose its Free plan.

- **Names.** Organization `werk-flow`, shown as "WerkFlow". Project "WerkFlow App", slug `werkflow`, id `bf08a3e9-a3ef-4ce4-bb22-8f9573a9cb79`.
- **Channels.** Each [app variant](architecture.md#phone-app) uses its own name as the Expo channel. Only `test` checks for updates, against the local stand-in. Development, staging and production builds have updates disabled.
- **Robots.** `github-staging` has the role Developer. `github-production` has the role Release Manager. Both are under Access tokens in the organization's settings. A Developer can publish to every channel except a protected one, so protect the customer channel when you create it: `eas channel:protect <channel>`. Until then the roles separate nothing.
- **Tokens.** GitHub environment `phone-staging` holds the staging robot's token, `production` the production robot's. Both environments accept only `main`, and both tokens are named `EXPO_TOKEN`. Expo names no expiry date.
- **New token.** Under Access tokens, create a token for the same robot. Run `gh secret set EXPO_TOKEN --env <environment>`, then delete the old token.

## The staging address for the app

`https://werkflow-staging-app.vercel.app` serves `main`, like staging in the browser. The staging app uses this address for data and the browser's staging address for web links such as **Passwort vergessen**. `apps/mobile/src/variant.ts` sets both addresses.

Vercel Authentication guards the browser address, and an installed app cannot sign in to Vercel. A bypass secret inside the app could be read by anyone who has the app. So Vercel allows only the phone's own routes on the app address.

- A Deployment Protection Exception takes the address out of Vercel Authentication.
- The project's firewall rule "Staging app" denies each path on this address that does not start with `/api/field-sync/v1/`. The routes behind it check the person's session themselves.

To check it, request `/login` and `/api/field-sync/v1/me` without a session. Vercel denies the first with `x-vercel-mitigated: deny`. The app answers the second with 403 and JSON. `health.yml` asks both every Monday (`.github/scripts/staging-door.sh`), because the exception and the rule are two switches: with the rule off alone, all of staging is public.

To undo it, remove the exception first and the rule second.
