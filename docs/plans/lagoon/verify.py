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
parser.add_argument("--dashboard", type=Path, help="Dashboard study including manifest.json")
parser.add_argument("--marketing", type=Path, help="Marketing study including manifest.json")
args = parser.parse_args()
dashboard = json.loads((HERE / "dashboard.json").read_text())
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
app = ROOT / "apps/dashboard/src/app"
sources = {str(path.relative_to(ROOT)) for path in app.rglob("page.tsx")}
for route, record in dashboard["routes"].items():
    source = record["source"]
    if source not in sources:
        issues.append(f"Missing dashboard source {source}")
        continue
    sources.remove(source)
    parts = (ROOT / source).parent.relative_to(app).parts
    if route != "/" + "/".join(part for part in parts if not part.startswith("(")):
        issues.append(f"Changed dashboard route {route}")
for source in sorted(sources):
    issues.append(f"Unmapped dashboard source {source}")


def check_assets(folder, expected):
    if not folder:
        return
    actual = {}
    for path in folder.rglob("*"):
        relative = path.relative_to(folder)
        if path.is_file() and not any(part.startswith(".") for part in relative.parts):
            actual[str(relative)] = hashlib.sha256(path.read_bytes()).hexdigest()
    for name in sorted(actual.keys() | expected.keys()):
        if actual.get(name) != expected.get(name):
            issues.append(f"Changed, extra or missing design asset {folder / name}")


check_assets(args.bundle, contract["files"])
check_assets(args.dashboard, dashboard["files"])
check_assets(args.marketing, {
    name: digest for digest, name in (
        line.split("  ", 1) for line in (HERE / "marketing.sha256").read_text().splitlines()
    )
})
if issues:
    sys.exit("\n".join(issues))
print(f"Matched {len(index)} source entries, {len(surfaces)} references and "
      f"{sum(len(s.get('cases', [])) for s in surfaces.values())} named cases. "
      f"Matched {len(dashboard['routes'])} dashboard pages.")
if args.reference:
    key = index.get(args.reference, args.reference)
    if key not in surfaces:
        sys.exit("No mapped reference. Flag the gap before designing.")
    record = surfaces[key]
    print(key, json.dumps(record, indent=2, ensure_ascii=False))
    if "pattern" in record:
        for role in contract["patterns"][record["pattern"]]:
            print(role, contract["primitives"][role])
