#!/usr/bin/env bash
# Keyless login to quay.io for GitHub Actions: exchanges the job's OIDC token (needs
# `permissions: id-token: write`) for a one-hour token of the Quay robot $QUAY_ROBOT, whose
# federation trusts this repository's `quay-publish` environment. No stored secret.
#
# Quay checks the token's issuer, subject and audience against the robot's federation entry.
# The token is requested for the audience $QUAY_AUDIENCE (default `quay`, Quay's default for a
# federation entry without explicit audiences); if Quay rejects it, GitHub's default audience is
# tried too. The claims (not the token) and Quay's answer are logged to diagnose a mismatch.
set -euo pipefail

: "${QUAY_ROBOT:?QUAY_ROBOT is required, e.g. observability-lab+github-builder}"
: "${ACTIONS_ID_TOKEN_REQUEST_URL:?no OIDC token available: the job needs permissions id-token: write}"
QUAY_AUDIENCE="${QUAY_AUDIENCE:-quay}"

github_oidc_token() {  # $1: audience, empty for GitHub's default
  local url="${ACTIONS_ID_TOKEN_REQUEST_URL}"
  [ -n "$1" ] && url="${url}&audience=$1"
  curl -sSf -H "Authorization: bearer ${ACTIONS_ID_TOKEN_REQUEST_TOKEN}" "${url}" | jq -r .value
}

claims() {  # issuer, subject and audience of a JWT (public identity data, not the signature)
  local payload
  payload=$(cut -d. -f2 <<<"$1" | tr '_-' '/+')
  while [ $(( ${#payload} % 4 )) -ne 0 ]; do payload="${payload}="; done
  base64 -d <<<"${payload}" | jq -c '{iss, sub, aud}'
}

for audience in "${QUAY_AUDIENCE}" ""; do
  oidc_token=$(github_oidc_token "${audience}")
  echo "::add-mask::${oidc_token}"
  echo "GitHub OIDC token claims: $(claims "${oidc_token}")"

  response=$(curl -sS -w '\n%{http_code}' "https://quay.io/oauth2/federation/robot/token" \
    -u "${QUAY_ROBOT}:${oidc_token}")
  status=$(tail -n1 <<<"${response}")
  body=$(sed '$d' <<<"${response}")
  quay_token=$(jq -r '.token // empty' <<<"${body}" 2>/dev/null || true)
  if [ "${status}" = 200 ] && [ -n "${quay_token}" ]; then
    echo "::add-mask::${quay_token}"
    echo "${quay_token}" | docker login quay.io -u "${QUAY_ROBOT}" --password-stdin
    exit 0
  fi
  echo "Quay rejected the token for audience '${audience:-GitHub default}': HTTP ${status}: ${body}" >&2
done

echo "::error::No Quay robot token. Compare the claims above with the robot's federation entry (issuer https://token.actions.githubusercontent.com, subject, audience)." >&2
exit 1
