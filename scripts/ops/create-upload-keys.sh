#!/usr/bin/env bash
# Owner only, once, from a trusted checkout. See docs/technical/phone-setup.md.
set +x
set -euo pipefail
umask 077
unset GH_DEBUG
export GH_HOST=github.com
repo=werk-flow/werkflow-app
lanes=(phone-staging production)

stop() { echo "$1" >&2; exit 1; }
[[ -z ${CI:-} && -z ${GITHUB_ACTIONS:-} && $# == 0 ]] || stop 'Run locally as the owner, without arguments.'
echo "Create new upload keys for both environments of $repo and a staging delivery key?"
read -r -p 'Owner only. Type CREATE to continue: ' answer
[[ $answer == CREATE ]] || stop 'Cancelled.'

# Check both destinations before generating either key. Never rotate by accident.
for lane in "${lanes[@]}"; do
  selected=$(gh api "repos/$repo/environments/$lane" --jq '.deployment_branch_policy.custom_branch_policies')
  [[ $selected == true ]] || stop "Select deployment branches for $lane first."
  rules=$(gh api "repos/$repo/environments/$lane/deployment-branch-policies" \
    --jq 'if .total_count == 1 and .branch_policies[0].type == "branch" then .branch_policies[0].name else "unsafe" end')
  [[ $rules == main ]] || stop "Restrict $lane to the main branch alone."
  names=$(gh secret list --repo "$repo" --env "$lane" --json name --jq '.[].name')
  if grep -Eq '^(ANDROID_UPLOAD_STORE|ANDROID_UPLOAD_PASSWORD|STAGING_APK_KEY)$' <<< "$names"; then
    stop "Upload or delivery credentials already exist in $lane. Use the original backup."
  fi
done
variables=$(gh variable list --repo "$repo" --json name --jq '.[].name')
if grep -Fxq STAGING_APK_CERT <<< "$variables"; then stop 'The delivery certificate already exists.'; fi

[[ ${TMPDIR:-/tmp} == /* ]] || stop 'Use an absolute temporary directory.'
folder=$(mktemp -d "${TMPDIR:-/tmp}/werkflow-keys.XXXXXXXX")
trap 'rm -rf -- "$folder"' EXIT
cd "$folder"
for lane in "${lanes[@]}"; do
  openssl rand -hex 32 > "$lane.password"
  keytool -genkeypair -alias upload -keyalg RSA -keysize 3072 -validity 10000 \
    -dname "CN=WerkFlow $lane upload" -storetype PKCS12 -keystore "$lane.p12" \
    -storepass:file "$lane.password" -noprompt
done
# This certificate encrypts the two runner handoffs. Neither signing key decrypts files.
openssl req -x509 -newkey rsa:3072 -nodes -days 3650 -subj '/CN=WerkFlow staging delivery' \
  -keyout delivery.key -out delivery.crt
tar -cf upload-backup.tar ./*.password ./*.p12 delivery.key delivery.crt
echo "Save $folder/upload-backup.tar as a private attachment in your password manager."
echo 'Verify you can retrieve it. Exiting deletes the temporary files.'
read -r -p 'Type SAVED to upload to GitHub: ' answer
[[ $answer == SAVED ]] || stop 'Cancelled before upload.'

for lane in "${lanes[@]}"; do
  base64 < "$lane.p12" | tr -d '\r\n' | gh secret set ANDROID_UPLOAD_STORE --repo "$repo" --env "$lane"
  gh secret set ANDROID_UPLOAD_PASSWORD --repo "$repo" --env "$lane" < "$lane.password"
done
gh secret set STAGING_APK_KEY --repo "$repo" --env phone-staging < delivery.key
gh variable set STAGING_APK_CERT --repo "$repo" < delivery.crt
echo 'Upload keys and staging delivery are configured.'
