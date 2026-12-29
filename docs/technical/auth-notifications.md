# Set up account change notifications

The owner changes these settings in the Supabase dashboard. A deployment does not copy the [local settings](../../supabase/config.toml) to hosted projects.

- **Password changed** alerts the account owner after a password change or reset.
- **Email address changed** alerts the old mailbox when Supabase verifies the address change. WerkFlow’s two-code wizard completes the change separately and sends no extra receipt.

Leave the confirmation and recovery templates, other switches and SMTP settings alone.

## Set up staging before merge

1. In the [Supabase dashboard](https://supabase.com/dashboard), select **WerkFlow App Staging**. Check the project against the [staging column](environments.md#the-two-cloud-backends).
2. Click **Authentication → Emails → Templates**. Scroll to **Security**.
3. Before editing, privately save both switch positions and each template’s **Subject** and **Body → Source**. Label the backup with the project name.
4. Click the template name or its arrow. Paste the subject below into **Subject**. Open the linked HTML file in raw view and copy its entire contents into **Body → Source**.
5. Click **Save changes**. Return to **Templates → Security** and repeat for the other template.
6. Turn on both switches under **Security** and click **Save changes** there too.

| Template | Subject | Body |
| --- | --- | --- |
| Password changed | Dein WerkFlow-Passwort wurde geändert | [Password HTML](../../supabase/templates/password_changed_notification.html) |
| Email address changed | Die E-Mail-Adresse für dein WerkFlow-Konto wurde geändert | [Email HTML](../../supabase/templates/email_changed_notification.html) |

Reload **Templates**. Check both switches, reopen each template and compare the saved subject and source with the table. Check **Preview** for the German instructions. If editing is unavailable, stop and check [Supabase’s template requirements](https://supabase.com/docs/guides/auth/auth-email-templates) before changing any provider settings.

Tell the lead when staging is ready. From the app checkout with the proposed settings, the lead runs `bun run auth:check`. Expect `[auth:check] staging matches the reviewed state.` This checks the switches. It cannot verify the wording or mail delivery.

## Set up production only after merge

The owner selects the [production project](environments.md#the-two-cloud-backends), makes a separate backup and repeats the dashboard steps and visual checks with the merged files. Run the following read-only comparison from the app checkout.

```sh
gh workflow run prod-inspect.yml --ref main -f auth=compare
```

In [Actions → PROD inspection](https://github.com/werk-flow/werkflow-app/actions/workflows/prod-inspect.yml), open that run and select **Compare or sync the Auth configuration**. Expect `Unexpected divergences: none.` If it reports differences, compare the named settings in both projects. Avoid `auth=apply`, which copies production mail settings and selected Auth flags to staging.

## Roll back

In each affected project, restore its own saved subjects, HTML and switch positions. Save each template and the switch list, then reload and check against that project’s backup. Coordinate a matching revert of the local settings and checks with the lead. Repeat the staging check against the reverted version and the comparison if production changed.
