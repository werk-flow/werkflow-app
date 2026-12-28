# The phone app's accounts and addresses

Read this before you change how the phone app reaches staging or gets its updates.

## Expo

Expo sends updates to installed apps without a store release. The owner chose its Free plan.

- **Names.** Organization `werk-flow`, shown as "WerkFlow". Project "WerkFlow App", slug `werkflow`, id `bf08a3e9-a3ef-4ce4-bb22-8f9573a9cb79`.
- **Channels.** Staging and production builds check Expo on their own [variant's](architecture.md#phone-app) channel. Test checks the local stand-in. Development checks neither.
- **Robots.** `github-staging` has the role Developer. `github-production` has the role Release Manager. Both are under Access tokens in the organization's settings. A Developer can publish to any unprotected channel.
- **Tokens.** GitHub environment `phone-staging` holds the staging robot's token, `production` the production robot's. Both environments accept only `main`, and both tokens are named `EXPO_TOKEN`. Expo names no expiry date.
- **New token.** Under Access tokens, create a token for the same robot. Run `gh secret set EXPO_TOKEN --env <environment>`, then delete the old token.

## Test an update without Expo access

The nightly checks that unsent clock taps survive an Android upgrade, an over-the-air update, and its rollback. The stand-in must receive the original operation ids once each, in order. To run this check alone, use `gh workflow run phone-update-proof.yml --ref main`.

## Staging updates

Before the first update, the owner runs `eas project:info` in `apps/mobile` with the CLI version in `phone-update.yml`. Check the full name and id above. If missing, create the staging channel with `eas channel:create staging`. Keep each channel on its own branch of the same name. When creating the customer channel, run `eas channel:protect production` immediately. To suspend delivery, run `eas channel:pause staging`. Resume with `eas channel:resume staging`.

After a [staging deploy](environments.md#vercel), check the export summary for each platform. A store build records its runtime in an annotated `phone/<platform>/staging/<number>` tag. Put `variant=staging`, `channel=staging` and `runtime=<fingerprint>` on separate lines. A missing match needs a new store build and opens an alert once a first store build exists. After a phone failure, fix the cause and dispatch staging again. The nightly skips a commit the web already deployed.

To undo an update, find its platform, runtime and latest group id in Expo's staging branch. Run `gh workflow run phone-update.yml --ref main -f platform=<platform> -f runtime=<fingerprint> -f undo=<group-id>` with those values. This republishes the previous group or returns to the installed code if there was none. If you paused delivery, resume it only after the undo succeeds. Automatic updates skip the withdrawn bundle until the phone code or assets change. Check the update id after two cold starts. Keep [unsent work](phone-store.md#never) on the device.

## The staging address for the app

`https://werkflow-staging-app.vercel.app` serves `main`, like staging in the browser. The staging app uses this address for data and the browser's staging address for web links such as **Passwort vergessen**. `apps/mobile/src/variant.ts` sets both addresses.

Vercel Authentication guards the browser address, and an installed app cannot sign in to Vercel. A bypass secret inside the app could be read by anyone who has the app. So Vercel allows only the phone's own routes on the app address.

- A Deployment Protection Exception takes the address out of Vercel Authentication.
- The project's firewall rule "Staging app" denies each path on this address that does not start with `/api/field-sync/v1/`. The routes behind it check the person's session themselves.

To check it, request `/login` and `/api/field-sync/v1/me` without a session. Vercel denies the first with `x-vercel-mitigated: deny`. The app answers the second with 403 and JSON. `health.yml` asks both every Monday (`.github/scripts/staging-door.sh`), because the exception and the rule are two switches: with the rule off alone, all of staging is public.

To undo it, remove the exception first and the rule second.
