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

## Install staging on the owner's Android phone

Use only invented people and jobs on DEV. This temporary install lets the owner try **WerkFlow Staging** before the Play account is ready. Keep the installer private. A managed phone can refuse it. Leave that policy and Play Protect in place.

### Set up signing and delivery once

The owner does this on a trusted computer with an encrypted disk, outside an agent session. Use Bash, OpenSSL 3, a JDK with `keytool`, and GitHub CLI signed in as the repository administrator.

1. In GitHub, open **Settings → Environments**. Open **phone-staging**, then **Production**. For each, under **Deployment branches and tags**, select **Selected branches and tags**. Keep only the branch rule `main`, with no tag rule. Confirm that `main` has branch protection.
2. From the reviewed `main` checkout, run `bash scripts/ops/create-upload-keys.sh`. Type `CREATE`. The script makes a separate Android upload key for each environment and a key for file delivery.
3. Attach the displayed archive to a private entry in your password manager. It contains **both upload keys and their passwords** as well as the delivery key. Save just `delivery.crt` and `delivery.key` from the same directory in a separate private entry for downloads. Verify you can retrieve the attachments. Type `SAVED`. The script deletes its temporary files on exit, even if an upload fails.
4. Under **Settings → Environments**, check that each environment lists `ANDROID_UPLOAD_STORE` and `ANDROID_UPLOAD_PASSWORD`. Only **phone-staging** gets `STAGING_APK_KEY`. Under **Settings → Secrets and variables → Actions → Variables**, check for the public certificate `STAGING_APK_CERT`. The installer can use only the staging environment.

If setup stops during upload, keep the backup. Restore only missing entries from that archive. Use `gh secret set NAME --repo werk-flow/werkflow-app --env ENV` with the value on standard input. For each environment use its matching `ENV.p12` encoded with `base64 | tr -d '\r\n'` and its `ENV.password` unchanged. Use `delivery.key` for the staging delivery secret and `gh variable set STAGING_APK_CERT --repo werk-flow/werkflow-app < delivery.crt` for the public certificate. Never replace a signing key to retry an install.

### Build and transfer the installer

1. Check that the [staging deployment](environments.md#vercel) of the current `main` commit succeeded. In **Actions → Android staging installer → Run workflow**, select **main**. Start a new run for each build. Compare the commit in its summary with the deployed commit before installing.
2. On the same trusted computer, make a private temporary directory outside the checkout with `umask 077` and `cd "$(mktemp -d)"`. Save only `delivery.crt` and `delivery.key` there from the password manager. Leave the upload backup in the vault.
3. In the successful run's **Summary → Artifacts**, download **staging** within a day. Both artifacts contain only encrypted files. Extract `staging.cms` into that directory. Run these commands in Bash.

   ```bash
   openssl cms -decrypt -binary -inform DER -in staging.cms \
     -recip delivery.crt -inkey delivery.key -out staging.apk &&
     shasum -a 256 staging.apk
   ```

4. Stop if decryption fails or the hash differs from `staging.apk` in the run summary. Copy only `staging.apk` by USB to the phone. Open it in **Files**. If prompted, allow installs from this source, install **WerkFlow Staging**, then turn that permission off in **Settings → Apps → Special app access → Install unknown apps → Files**. Delete the transferred file. Even on failure, delete the temporary directory including the delivery key.
5. Sign in with a DEV test account. Check today's invented visits and the build under **Mehr**. To update, install a newer direct build over this one. If Android refuses an update, stop and check the signing key and build number. Keep the installed app and its data.

### Switch to Play internal testing

Play signs the same staging package with a different key. First confirm that the internal track offers the replacement. Finish recordings and drafts. Get online and start signing out to check for [unsent work](phone-store.md#never). Tap **Jetzt senden** where offered. Resolve refusals and check every person and organization that used the phone, including time, materials, reports, signatures, photos and visit outcomes. Confirm receipt on DEV. If anything is waiting, unreadable or uncertain, **keep the app installed**. Never clear storage to get past a warning.

Only when all work has arrived, uninstall **WerkFlow Staging**, join the internal test with the invited Google account and install it from Play. Check the same visits after signing in again.
