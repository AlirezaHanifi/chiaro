#!/usr/bin/env bash
# One-time GitHub setup for the dev/prod branch flow (see RELEASING.md). Safe to run again.
#
#   - creates prod from dev if prod does not exist yet
#   - makes dev the default branch (new pull requests target it) and deletes merged branches
#   - protects dev and prod: changes only through pull requests whose CI checks pass and are
#     up to date with the target, for admins too; no force pushes, no deletion
#
# Needs: gh (logged in, admin on the repository) and dev already pushed.
# Branch protection on a private repository needs GitHub Pro, Team or Enterprise; on the free
# plan GitHub refuses it (HTTP 403) and the script says so.
#
# Usage: scripts/setup_branches.sh [owner/repo]
set -euo pipefail

repo="${1:-$(gh repo view --json nameWithOwner --jq .nameWithOwner)}"
echo "Repository: $repo"

dev_sha="$(gh api "repos/$repo/git/ref/heads/dev" --jq .object.sha 2>/dev/null)" || {
  echo "dev does not exist on GitHub yet. Push it first: git push -u origin dev" >&2
  exit 1
}

if gh api "repos/$repo/git/ref/heads/prod" >/dev/null 2>&1; then
  echo "prod exists"
else
  gh api -X POST "repos/$repo/git/refs" -f ref=refs/heads/prod -f sha="$dev_sha" >/dev/null
  echo "prod created at ${dev_sha:0:7}"
fi

# Feature branches are squash-merged into dev; dev is merged into prod with a merge commit, so
# prod keeps dev's history and the next release merges cleanly. Rebase merging is off.
gh api -X PATCH "repos/$repo" \
  -f default_branch=dev \
  -F allow_squash_merge=true \
  -F allow_merge_commit=true \
  -F allow_rebase_merge=false \
  -F delete_branch_on_merge=true >/dev/null
echo "dev is the default branch"

# Job names from .github/workflows/ci.yml.
protect() {
  local branch="$1"
  shift
  local checks
  checks="$(printf '"%s",' "$@")"
  if ! gh api -X PUT "repos/$repo/branches/$branch/protection" --input - >/dev/null <<JSON; then
{
  "required_status_checks": {"strict": true, "contexts": [${checks%,}]},
  "enforce_admins": true,
  "required_pull_request_reviews": {
    "required_approving_review_count": 0,
    "dismiss_stale_reviews": true
  },
  "required_conversation_resolution": true,
  "restrictions": null,
  "allow_force_pushes": false,
  "allow_deletions": false
}
JSON
    echo "Could not protect $branch. On a private repository this needs a paid GitHub plan" \
      "(or make the repository public)." >&2
    return 1
  fi
  echo "$branch protected (checks: $*)"
}

protect dev "Python (lint, format, tests)" "Web (tests, typecheck, build)"
protect prod "Branch flow" "Python (lint, format, tests)" "Web (tests, typecheck, build)"

if gh api "repos/$repo/git/ref/heads/main" >/dev/null 2>&1; then
  echo "Note: main still exists on GitHub. dev and prod replace it; delete it with:"
  echo "  gh api -X DELETE repos/$repo/git/refs/heads/main"
fi
