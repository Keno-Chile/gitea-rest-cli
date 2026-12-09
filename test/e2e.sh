#!/usr/bin/env bash
# End-to-end test: starts a temporary Gitea in Docker, runs every CLI
# command against it, then removes the container.
#
# Usage:  bash test/e2e.sh
# Env:    PORT (default 3000), IMAGE (default gitea/gitea:1.26),
#         CONTAINER (default gitea-e2e), KEEP=1 to keep the container.
set -uo pipefail

PORT=${PORT:-3000}
IMAGE=${IMAGE:-gitea/gitea:1.26}
NAME=${CONTAINER:-gitea-e2e}
URL="http://127.0.0.1:${PORT}"
USER_NAME=ci
PASSWORD=ci-password-123
OWNER_REPO="${USER_NAME}/e2e"

cd "$(dirname "$0")/.." || exit 1

PASS=0
FAIL=0
FAILED=()

cleanup() {
  if [ "${KEEP:-0}" != "1" ]; then
    docker rm -f "$NAME" >/dev/null 2>&1
  else
    echo "Container kept: $NAME (http://127.0.0.1:${PORT})"
  fi
}
trap cleanup EXIT

say()  { printf '\n== %s\n' "$*"; }
ok()   { PASS=$((PASS + 1)); printf '  ok   %s\n' "$1"; }
bad()  { FAIL=$((FAIL + 1)); FAILED+=("$1"); printf '  FAIL %s\n      %s\n' "$1" "$2"; }

# run <label> <expected text in output, or ""> <command...>
run() {
  local label=$1 expect=$2
  shift 2
  local output status
  output=$(node gitea.mjs "$@" 2>&1)
  status=$?
  if [ $status -ne 0 ]; then
    bad "$label" "exit $status: $(printf '%s' "$output" | head -c 300)"
  elif [ -n "$expect" ] && ! printf '%s' "$output" | grep -qF -- "$expect"; then
    bad "$label" "output has no '$expect': $(printf '%s' "$output" | head -c 300)"
  else
    ok "$label"
  fi
}

# run_fail <label> <command...>  (must exit non-zero)
run_fail() {
  local label=$1
  shift 1
  local output
  output=$(node gitea.mjs "$@" 2>&1)
  if [ $? -eq 0 ]; then
    bad "$label" "unexpected success"
  else
    ok "$label"
  fi
}

# run_until <label> <expected text> <seconds> <command...>
# Retries, because the search index of Gitea can lag behind a new item.
run_until() {
  local label=$1 expect=$2 secs=$3
  shift 3
  local i output
  for i in $(seq 1 "$secs"); do
    output=$(node gitea.mjs "$@" 2>&1)
    if printf '%s' "$output" | grep -qF -- "$expect"; then
      ok "$label"
      return
    fi
    sleep 1
  done
  bad "$label" "no '$expect' after ${secs}s: $(printf '%s' "$output" | head -c 300)"
}

say "Starting $IMAGE on port $PORT"
docker rm -f "$NAME" >/dev/null 2>&1
docker run -d --name "$NAME" -p "${PORT}:3000" \
  -e GITEA__database__DB_TYPE=sqlite3 \
  -e GITEA__security__INSTALL_LOCK=true \
  -e GITEA__service__DISABLE_REGISTRATION=false \
  -e GITEA__server__ROOT_URL="${URL}/" \
  -e GITEA__server__HTTP_PORT=3000 \
  "$IMAGE" >/dev/null || { echo "docker run failed"; exit 1; }

printf 'Waiting for Gitea'
for _ in $(seq 1 90); do
  if curl -fsS "${URL}/api/v1/version" >/dev/null 2>&1; then break; fi
  printf '.'
  sleep 2
done
printf '\n'
if ! curl -fsS "${URL}/api/v1/version"; then
  echo "Gitea did not start"
  docker logs --tail 40 "$NAME"
  exit 1
fi

say "Creating user and token"
docker exec -u git "$NAME" gitea admin user create \
  --username "$USER_NAME" --password "$PASSWORD" \
  --email "${USER_NAME}@example.com" --admin \
  --must-change-password=false >/dev/null || { echo "user create failed"; exit 1; }

export GITEA_TOKEN
GITEA_TOKEN=$(docker exec -u git "$NAME" gitea admin user generate-access-token \
  --username "$USER_NAME" --token-name e2e --scopes all --raw 2>/dev/null | tr -d '\r' | tail -1)
if [ -z "${GITEA_TOKEN:-}" ]; then
  echo "could not create a token"
  exit 1
fi
export GITEA_URL="$URL"
echo "  token created (hidden)"

say "Configuration checks"
if GITEA_URL= GITEA_TOKEN= node gitea.mjs version >/dev/null 2>&1; then
  bad "stops without GITEA_URL" "exit 0"
else
  ok "stops without GITEA_URL"
fi

say "System"
run "version" "1." version
run "whoami is ci" '"login": "ci"' whoami
run "config shows the URL" "$URL" config
run "config hides the token" "***" config

say "Users and organizations"
run "users search" "$USER_NAME" users --query "$USER_NAME"
run "user shows ci" '"login": "ci"' user "$USER_NAME"
run "orgs is empty" "" orgs
run "org-create" '"username": "team"' org-create team --description "Test team"
run "orgs lists team" "team" orgs

say "Repositories"
run "repo-create" "Repository created" repo-create e2e --description "E2E" --auto-init
run "repo show" "$OWNER_REPO" repo "$OWNER_REPO"
run "repos lists it" "$OWNER_REPO" repos --user "$USER_NAME"
run "branches has main" "main" branches "$OWNER_REPO"
run "commits" "Initial commit" commits "$OWNER_REPO" --limit 5

say "Files and branches"
run "file-put new branch" "File created" file-put "$OWNER_REPO" docs/a.md --content "hello" --message "Add file" --new-branch feature
run "branches has feature" "feature" branches "$OWNER_REPO"
run "file-get" "hello" file-get "$OWNER_REPO" docs/a.md --ref feature
run "files lists dir" "docs/a.md" files "$OWNER_REPO" --path docs --ref feature
run "file-put update" "File updated" file-put "$OWNER_REPO" docs/a.md --content "hello again" --message "Update file" --branch feature
run "file-delete" "File deleted" file-delete "$OWNER_REPO" docs/a.md --message "Remove file" --branch feature
run_fail "file-put rejects both branch flags" file-put "$OWNER_REPO" x.md --content x --message m --branch main --new-branch other

say "Issues and labels"
run "issue-create" "Issue #1 created" issue-create "$OWNER_REPO" --title "First issue" --body "Body"
run "issues lists it" "First issue" issues "$OWNER_REPO"
run "issue show" '"number": 1' issue "$OWNER_REPO" 1
run "issue-comment" "Comment added" issue-comment "$OWNER_REPO" 1 --body "A comment"
run "issue-close" "closed" issue-close "$OWNER_REPO" 1
run "issue-reopen" "open" issue-reopen "$OWNER_REPO" 1
run "label-create" "Label created" label-create "$OWNER_REPO" --name bug --color ff0000
run "labels lists it" "bug" labels "$OWNER_REPO"

say "Pull requests"
# Issues and pull requests share one number sequence in Gitea, so read the
# number from the output instead of assuming #1.
PR_OUT=$(node gitea.mjs pr-create "$OWNER_REPO" --head feature --base main --title "Merge feature" 2>&1)
PR_NUM=$(printf '%s' "$PR_OUT" | grep -oE '#[0-9]+' | head -1 | tr -d '#')
if [ -n "$PR_NUM" ]; then
  ok "pr-create (#$PR_NUM)"
else
  bad "pr-create" "$(printf '%s' "$PR_OUT" | head -c 300)"
  PR_NUM=1
fi
run "pr show" "Merge feature" pr "$OWNER_REPO" "$PR_NUM"
run "pulls lists it" "Merge feature" pulls "$OWNER_REPO"
run "pr-merge" "merged" pr-merge "$OWNER_REPO" "$PR_NUM"

say "Search"
run_until "search-repos" "$OWNER_REPO" 10 search-repos --query e2e
run_until "search-issues" "First issue" 10 search-issues --query "First"

say "Generic api"
run "api GET version" "1." api GET version
run "api GET repo" "$OWNER_REPO" api GET "repos/$OWNER_REPO"
run_fail "unknown command fails" nope

say "Cleanup"
run "repo-delete" "Repository deleted" repo-delete "$OWNER_REPO"
run "repos is empty" "(no repositories)" repos --user "$USER_NAME"

printf '\n----------------------------\n'
printf 'Passed: %d  Failed: %d\n' "$PASS" "$FAIL"
if [ "$FAIL" -gt 0 ]; then
  printf 'Failures:\n'
  printf '  - %s\n' "${FAILED[@]}"
  exit 1
fi
exit 0
