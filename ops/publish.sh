#!/bin/bash
# Called by hPanel cron from a private folder next to public_html.
set -euo pipefail
export GIT_TERMINAL_PROMPT=0
umask 077

private_dir=$(cd "$(dirname "$0")" && pwd -P)
domain_dir=$(dirname "$private_dir")
live="$domain_dir/public_html/admin"
source_url=https://github.com/andriuscesnauskas/movementlab.git
cache="$private_dir/git-cache"
marker="$private_dir/last-release"

if [[ $(basename "$private_dir") != movementlab-deploy || ! -d "$live" || -L "$live" || ! -f "$live/index.php" ]]; then
    echo 'Unexpected deployment directory' >&2
    exit 1
fi

exec 9>"$private_dir/publish.lock"
flock -n 9 || exit 0
if [[ ! -d "$cache" ]]; then git init --bare -q "$cache"; fi
git --git-dir="$cache" fetch -q --no-tags --depth=1 "$source_url" refs/heads/hostinger
release=$(git --git-dir="$cache" rev-parse FETCH_HEAD)
previous=''
if [[ -f "$marker" ]]; then previous=$(cat "$marker"); fi
if [[ "$previous" == "$release" ]]; then exit 0; fi

stage=$(mktemp -d "$private_dir/stage.XXXXXXXX")
trap 'rm -rf -- "$stage"' EXIT
mkdir "$stage/new" "$stage/backup"
git --git-dir="$cache" ls-tree -r "$release" | awk '$1 != "100644" && $1 != "100755" { invalid=1 } END { exit invalid }'
git --git-dir="$cache" archive "$release" | tar -xf - -C "$stage/new"
for required in .htaccess index.php init.php tracking.php app.js app.css revision.txt; do
    test -s "$stage/new/$required"
done
grep -Eq '^[0-9a-f]{40}$' "$stage/new/revision.txt"

# The old and new manifests limit file removal to paths owned by this application.
git --git-dir="$cache" ls-tree -r --name-only -z "$release" > "$stage/new-files"
: > "$stage/old-files"
if [[ -n "$previous" ]]; then
    git --git-dir="$cache" ls-tree -r --name-only -z "$previous" > "$stage/old-files"
fi

cat "$stage/old-files" "$stage/new-files" > "$stage/managed-files"
while IFS= read -r -d '' file; do
    case "/$file/" in */.well-known/*|*/.git/*|*/../*|*/./*|*//*|*.sqlite/*|*.sqlite-*/*) exit 1 ;; esac
    target="$live/$file"
    parent="$target"
    while [[ "$parent" != "$live" ]]; do
        if [[ -L "$parent" ]]; then echo "Unexpected symlink: $file" >&2; exit 1; fi
        parent=${parent%/*}
    done
    if [[ -e "$target" && ! -f "$target" ]]; then echo "Path conflict: $file" >&2; exit 1; fi
    if [[ -f "$target" && ! -f "$stage/backup/$file" ]]; then
        mkdir -p -- "$(dirname "$stage/backup/$file")"
        cp -p -- "$target" "$stage/backup/$file"
    fi
done < "$stage/managed-files"

rollback() {
    local file
    while IFS= read -r -d '' file; do
        if [[ ! -e "$stage/backup/$file" && -f "$live/$file" ]]; then rm -f -- "$live/$file"; fi
    done < "$stage/new-files"
    rsync -rt --perms --chmod=D755,F644 --omit-dir-times --checksum "$stage/backup/" "$live/"
}
publish() {
    # rsync stages changed files and switches them into place at the end.
    rsync -rt --perms --chmod=D755,F644 --omit-dir-times --checksum --delay-updates \
        --exclude='/revision.txt' "$stage/new/" "$live/" || return 1
    while IFS= read -r -d '' file; do
        if [[ ! -e "$stage/new/$file" ]]; then rm -f -- "$live/$file" || return 1; fi
    done < "$stage/old-files"
    rsync -t --perms --checksum --chmod=F644 "$stage/new/revision.txt" "$live/revision.txt" || return 1
}
if ! publish; then rollback; echo 'Deployment failed and was rolled back' >&2; exit 1; fi
git --git-dir="$cache" update-ref refs/last-deployed "$release"
printf '%s\n' "$release" > "$stage/last-release"
mv -f -- "$stage/last-release" "$marker"
printf 'Published %s\n' "$release"
