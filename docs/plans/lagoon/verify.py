"""Read-only Lagoon coverage check and design lookup, run from any checkout."""
import argparse
import hashlib
import json
from pathlib import Path
import runpy
import sys

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("reference", nargs="?", help="L number or exact inventory id")
parser.add_argument("--bundle", type=Path, help="Also verify the archived direction's source folder")
args = parser.parse_args()
contract = json.loads((HERE / "mobile.json").read_text())
tokens = json.loads((HERE / "tokens.json").read_text())
surfaces = contract["surfaces"]
inventory = runpy.run_path(str(ROOT / "scripts/mobile-production-inventory.py"))["inventory"]({})
issues = []
index = {v["id"]: k for k, v in surfaces.items() if "id" in v}
current = {v["id"]: v for v in inventory}
for key in sorted(set(index) ^ set(current)):
    issues.append(f"Inventory mismatch {key}")
for key in index.keys() & current.keys():
    saved = surfaces[index[key]]
    if any(saved[k] != current[key][k] for k in ("source", "kind")):
        issues.append(f"Source mapping changed {key}")
    if not (ROOT / saved["source"]).is_file():
        issues.append(f"Missing source {key}")
for key, design in surfaces.items():
    if design["disposition"] == "router only":
        continue
    if design.get("pattern") not in contract["patterns"]:
        issues.append(f"Missing pattern {key}")
    for rel in ("aliasOf", "parent"):
        if rel in design and design[rel] not in surfaces:
            issues.append(f"Missing {rel} for {key}")
for role, path in contract["primitives"].items():
    if not (ROOT / contract["primitiveBase"] / path).is_file():
        issues.append(f"Missing primitive {role}")
for pattern, roles in contract["patterns"].items():
    for role in roles:
        if role not in contract["primitives"]:
            issues.append(f"Unmapped {pattern} role {role}")
if set(tokens["light"]) != set(tokens["dark"]):
    issues.append("Theme roles differ")
if args.bundle:
    for name, digest in contract["files"].items():
        path = args.bundle / name
        if not path.is_file() or hashlib.sha256(path.read_bytes()).hexdigest() != digest:
            issues.append(f"Unreviewed or missing design asset {name}")
if issues:
    sys.exit("\n".join(issues))
print(f"Matched {len(index)} source entries, {len(surfaces)} references and "
      f"{sum(len(s.get('cases', [])) for s in surfaces.values())} named cases.")
if args.reference:
    key = index.get(args.reference, args.reference)
    if key not in surfaces:
        sys.exit("No mapped reference. Flag the gap before designing.")
    record = surfaces[key]
    print(key, json.dumps(record, indent=2, ensure_ascii=False))
    if "pattern" in record:
        for role in contract["patterns"][record["pattern"]]:
            print(role, contract["primitives"][role])
