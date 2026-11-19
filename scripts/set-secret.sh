#!/usr/bin/env bash
# Saves one secret into env files without printing it.
#   scripts/set-secret.sh NAME [file...]            paste at a hidden prompt
#   GENERATE=1 scripts/set-secret.sh NAME [file...] generate a random hex secret
#   URL_PASSWORD=1 scripts/set-secret.sh NAME [file...] paste only a new password;
#     it replaces the password inside the existing connection URL
# Files default to .env.production. Existing lines are replaced in place;
# a missing name is appended. Run from anywhere inside the repo.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
name="${1:?usage: set-secret.sh NAME [file...]}"
shift
files=("$@")
[ ${#files[@]} -eq 0 ] && files=(.env.production)

if [ "${GENERATE:-}" = 1 ]; then
  value="$(openssl rand -hex 32)"
else
  read -rsp "Paste the new $name (hidden), then press Enter: " value
  echo
fi
value="$(printf '%s' "$value" | tr -d '\r\n' | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//')"
[ -n "$value" ] || { echo "Nothing pasted; $name unchanged."; exit 1; }

for file in "${files[@]}"; do
  SECRET_VALUE="$value" python3 - "$file" "$name" <<'PY'
import os, re, sys
path, name = sys.argv[1], sys.argv[2]
value = os.environ["SECRET_VALUE"]
url_password = os.environ.get("URL_PASSWORD") == "1"
lines = open(path).read().splitlines(True) if os.path.exists(path) else []
pattern = re.compile(rf"^(\s*{re.escape(name)}\s*=\s*)(['\"]?)(.*?)(['\"]?)\s*$")
found = False
for i, line in enumerate(lines):
    m = pattern.match(line)
    if m:
        quote = m.group(2) if m.group(2) == m.group(4) else ""
        if url_password:
            from urllib.parse import quote as encode
            current = m.group(3)
            new = re.sub(r"^([a-z0-9+]+://[^:/@]+:)[^@]*(@)", lambda u: u.group(1) + encode(value, safe="") + u.group(2), current, count=1)
            if new == current:
                sys.exit(f"{name} in {path} has no user:password@ to replace; unchanged.")
            value = new
        lines[i] = f"{m.group(1)}{quote}{value}{quote}\n"
        found = True
if not found and url_password:
    sys.exit(f"{name} is not in {path}; unchanged.")
if not found:
    if lines and not lines[-1].endswith("\n"):
        lines[-1] += "\n"
    lines.append(f"{name}={value}\n")
open(path, "w").write("".join(lines))
print(f"{name}: saved in {path}" + ("" if found else " (added)"))
PY
done
unset value
