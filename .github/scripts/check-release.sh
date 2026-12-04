#!/usr/bin/env bash
# Prints version=<major>.<minor>.<patch> and exits 0 when the ref is a tag (REF_TYPE), REF_NAME is a
# plain release tag (v1.2.3, nothing before or after), that version is the one in package.json, and
# ci.yml has a successful run for the commit (GITHUB_SHA, asked of GitHub with gh and GH_TOKEN).
# Otherwise exits 1 and says why on stderr.
# The tag filter on the trigger is a glob and a manual run can start from any ref, so this is the gate.
# Run from the repository root.
set -euo pipefail

ref=${REF_NAME:-}
# A branch can be named v1.2.3 too, and a manual run from it would publish the branch.
if [[ "${REF_TYPE:-}" != tag ]]; then
  echo "\"$ref\" is not a release tag: the ref is a ${REF_TYPE:-ref of unknown type}. Run from a tag of the form v1.2.3." >&2
  exit 1
fi
if [[ ! "$ref" =~ ^v([0-9]+)\.([0-9]+)\.([0-9]+)$ ]]; then
  echo "\"$ref\" is not a release tag. Push a tag of the form v1.2.3." >&2
  exit 1
fi
version="${BASH_REMATCH[1]}.${BASH_REMATCH[2]}.${BASH_REMATCH[3]}"

package=$(node -p "require('./package.json').version")
if [[ "$version" != "$package" ]]; then
  echo "The tag says $version and package.json says $package. Bump the version literals, or tag v$package." >&2
  exit 1
fi

# CI must have passed on this exact commit. The release does not run the tests itself, and a tag
# can be pushed before CI finishes, or on a commit that never reached a branch and so has no run.
# The run's own conclusion is what counts: some CI jobs are allowed to fail. Only a run that a
# push started counts: a pull request run tests a merge commit, not the commit it is listed under.
sha=${GITHUB_SHA:-}
# GitHub ignores an empty head_sha and would then count every successful run.
if [[ ! "$sha" =~ ^[0-9a-f]{40}$ ]]; then
  echo "GITHUB_SHA is \"$sha\", not a full commit SHA, so the CI run for this commit cannot be looked up." >&2
  exit 1
fi
# The runs are filtered here and not with `status=success`: that filter left out a run that had
# finished green twenty minutes earlier (measured 2026-12-04), which refuses a release CI passed.
# The commit and the event are checked again on each run, so a list GitHub filtered wrongly cannot pass.
if ! passed=$(gh api "repos/${GITHUB_REPOSITORY:-}/actions/workflows/ci.yml/runs?head_sha=$sha&event=push&per_page=100" --jq "[.workflow_runs[] | select(.head_sha == \"$sha\" and .event == \"push\" and .status == \"completed\" and .conclusion == \"success\")] | length"); then
  echo "Could not ask GitHub for the CI run of commit $sha (the error is above). Nothing was published. Re-run this workflow." >&2
  exit 1
fi
if [[ ! "$passed" =~ ^[1-9][0-9]*$ ]]; then
  echo "ci.yml has no successful push run for commit $sha." >&2
  echo "If CI is still running, wait for it to pass and re-run this workflow. If CI failed, fix it in a new commit and release that as the next version: do not move this tag." >&2
  echo "CI runs on the last commit of a push, so tag the commit that was pushed last." >&2
  exit 1
fi

echo "version=$version"
