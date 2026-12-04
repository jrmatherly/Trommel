#!/usr/bin/env bash
# Prints version=<major>.<minor>.<patch> and exits 0 when the ref is a tag (REF_TYPE), REF_NAME is a
# plain release tag (v1.2.3, nothing before or after) and that version is the one in package.json.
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

echo "version=$version"
