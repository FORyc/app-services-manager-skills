#!/usr/bin/env bash
set -euo pipefail

PROJECT_ROOT=""
MODULE_PATH="."
SERVICE_ID=""
STATE_DIR=""
MAVEN_BIN="mvn"
MAVEN_SETTINGS=""
MAVEN_LOCAL_REPO=""
FORCE=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --project-root) PROJECT_ROOT="$2"; shift 2 ;;
    --module-path) MODULE_PATH="$2"; shift 2 ;;
    --service-id) SERVICE_ID="$2"; shift 2 ;;
    --state-dir) STATE_DIR="$2"; shift 2 ;;
    --maven-bin) MAVEN_BIN="$2"; shift 2 ;;
    --maven-settings) MAVEN_SETTINGS="$2"; shift 2 ;;
    --maven-local-repo) MAVEN_LOCAL_REPO="$2"; shift 2 ;;
    --force) FORCE=1; shift ;;
    *) echo "Unknown argument: $1" >&2; exit 2 ;;
  esac
done

if [[ -z "$PROJECT_ROOT" || -z "$SERVICE_ID" || -z "$STATE_DIR" ]]; then
  echo "Usage: $0 --project-root <dir> --module-path <rel> --service-id <id> --state-dir <dir> [--maven-bin mvn] [--maven-settings file] [--maven-local-repo dir] [--force]" >&2
  exit 2
fi

python3 - "$PROJECT_ROOT" "$MODULE_PATH" "$SERVICE_ID" "$STATE_DIR" "$MAVEN_BIN" "$MAVEN_SETTINGS" "$MAVEN_LOCAL_REPO" "$FORCE" <<'PY'
import datetime
import hashlib
import json
import os
import pathlib
import re
import subprocess
import sys
import zipfile

project_root = os.path.realpath(sys.argv[1])
module_path = sys.argv[2] or "."
service_id = sys.argv[3]
state_dir = os.path.abspath(sys.argv[4])
maven_bin = sys.argv[5] or "mvn"
maven_settings = sys.argv[6]
maven_local_repo = sys.argv[7]
force = sys.argv[8] == "1"

module_dir = project_root if module_path == "." else os.path.realpath(os.path.join(project_root, module_path))
classes_dir = os.path.join(module_dir, "target", "classes")
module_pom = os.path.join(module_dir, "pom.xml")
root_pom = os.path.join(project_root, "pom.xml")

if not os.path.isfile(module_pom):
    raise SystemExit(f"pom.xml not found: {module_pom}")

os.makedirs(state_dir, exist_ok=True)

def sha256_file(p: str) -> str:
    return hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()

fp_parts = ["dfs-v2", f"modulePom:{sha256_file(module_pom)}"]
if root_pom != module_pom and os.path.isfile(root_pom):
    fp_parts.append(f"rootPom:{sha256_file(root_pom)}")
if maven_settings and os.path.isfile(maven_settings):
    fp_parts.append(f"settings:{sha256_file(maven_settings)}")
if maven_local_repo:
    fp_parts.append(f"localRepo:{maven_local_repo}")
fingerprint = hashlib.sha256("\n".join(fp_parts).encode("utf-8")).hexdigest()

meta_file = os.path.join(state_dir, f"{service_id}.cp.meta.json")
manifest_jar = os.path.join(state_dir, f"{service_id}-classpath.jar")

if not force and os.path.isfile(meta_file) and os.path.isfile(manifest_jar):
    try:
        meta = json.loads(pathlib.Path(meta_file).read_text(encoding="utf-8"))
        if meta.get("fingerprint") == fingerprint:
            print(json.dumps({
                "cached": True,
                "manifestJar": manifest_jar,
                "entriesCount": int(meta.get("entriesCount", 0)),
                "droppedCount": int(meta.get("droppedCount", 0)),
            }, ensure_ascii=False))
            sys.exit(0)
    except Exception:
        pass

tmp_tree = os.path.join(state_dir, f"{service_id}.tmp.tree")
tmp_raw_cp = os.path.join(state_dir, f"{service_id}.tmp.raw.cp")

cmd = [maven_bin]
if maven_settings:
    cmd += ["-s", maven_settings]
if maven_local_repo:
    cmd += [f"-Dmaven.repo.local={maven_local_repo}"]
if module_path != ".":
    cmd += ["-pl", module_path]
cmd += [
    "dependency:tree",
    "-Dscope=runtime",
    f"-DoutputFile={tmp_tree}",
    "dependency:build-classpath",
    f"-Dmdep.outputFile={tmp_raw_cp}",
    "-DincludeScope=runtime",
    "-q",
]

try:
    res = subprocess.run(cmd, cwd=project_root)
    if res.returncode != 0:
        raise SystemExit(f"Maven dependency resolution failed with exit code {res.returncode}")

    if not os.path.isfile(tmp_raw_cp):
        raise SystemExit(f"Maven did not produce classpath file: {tmp_raw_cp}")

    raw_cp = pathlib.Path(tmp_raw_cp).read_text(encoding="utf-8").strip()
    remaining = sorted({s.strip() for s in raw_cp.split(os.pathsep) if s.strip()})
    ordered = [classes_dir]

    if os.path.isfile(tmp_tree):
        root_prefix = project_root.replace("\\", "/").rstrip("/") + "/"
        tree_lines = pathlib.Path(tmp_tree).read_text(encoding="utf-8", errors="replace").splitlines()
        for line in tree_lines:
            m = re.search(r"(?:\+-|\\-)\s+([^ ()]+)", line)
            if not m:
                continue
            parts = m.group(1).split(":")
            if len(parts) < 5:
                continue
            scope = parts[-1]
            if scope not in ("compile", "runtime"):
                continue
            version = parts[-2]
            group, artifact = parts[0], parts[1]
            classifier = parts[3] if len(parts) >= 6 else ""
            filename = f"{artifact}-{version}-{classifier}.jar" if classifier else f"{artifact}-{version}.jar"
            suffix = f"/{group.replace('.', '/')}/{artifact}/{version}/{filename}"

            match_idx = None
            for i, val in enumerate(remaining):
                if val.replace("\\", "/").endswith(suffix):
                    match_idx = i
                    break
            if match_idx is None:
                for i, val in enumerate(remaining):
                    vnorm = val.replace("\\", "/")
                    if (
                        os.path.basename(val) == filename
                        and os.path.basename(os.path.dirname(val)) == "target"
                        and vnorm.startswith(root_prefix)
                    ):
                        match_idx = i
                        break
            if match_idx is not None:
                ordered.append(remaining.pop(match_idx))

    ordered.extend(remaining)
finally:
    for tmp in (tmp_tree, tmp_raw_cp):
        if os.path.exists(tmp):
            try:
                os.remove(tmp)
            except OSError:
                pass

def jar_artifact_id(entry: str) -> str:
    base = re.sub(r"\.jar$", "", os.path.basename(entry), flags=re.IGNORECASE)
    return re.sub(r"-\d[\w.-]*$", "", base).lower()

TEST_IDS = {
    "junit", "junit-jupiter", "junit-jupiter-api", "junit-jupiter-engine", "junit-jupiter-params",
    "junit-vintage-engine", "junit-platform-commons", "junit-platform-engine", "junit-platform-launcher",
    "junit-platform-suite-api", "hamcrest", "hamcrest-core", "hamcrest-library", "mockito-core",
    "mockito-inline", "mockito-junit-jupiter", "assertj-core", "testng", "spring-boot-starter-test",
    "spring-test", "jsonassert", "xmlunit-core", "pandora-boot-test",
}
SLF4J_BINDINGS = {
    "logback-classic", "slf4j-log4j12", "slf4j-reload4j", "slf4j-jdk14", "slf4j-simple",
    "slf4j-nop", "slf4j-jcl", "log4j-slf4j-impl", "log4j-slf4j2-impl",
}
LOG4J12_BINDINGS = {"slf4j-log4j12", "slf4j-reload4j"}

dropped = []
kept = []
for entry in ordered:
    base = os.path.basename(entry)
    if re.search(r"\.jar$", entry, re.IGNORECASE) and (
        re.search(r"[-.]tests?\.jar$", base, re.IGNORECASE)
        or re.search(r"[-.]test-sources\.jar$", base, re.IGNORECASE)
        or jar_artifact_id(entry) in TEST_IDS
    ):
        dropped.append({"jar": base, "reason": "test-scoped"})
        continue
    kept.append(entry)

ids = [jar_artifact_id(e) for e in kept]
has_logback = "logback-classic" in ids
has_log4j_over_slf4j = "log4j-over-slf4j" in ids

final_entries = []
for entry, aid in zip(kept, ids):
    if has_logback and aid in SLF4J_BINDINGS and aid != "logback-classic":
        dropped.append({"jar": os.path.basename(entry), "reason": "slf4j-binding-conflict"})
        continue
    if has_log4j_over_slf4j and (aid in LOG4J12_BINDINGS or aid == "log4j"):
        dropped.append({"jar": os.path.basename(entry), "reason": "log4j-over-slf4j-loop"})
        continue
    final_entries.append(entry)

def wrap_manifest_72(line: str) -> str:
    raw = line.encode("utf-8")
    if len(raw) <= 72:
        return line + "\r\n"
    out = []
    offset = 0
    first = True
    while offset < len(raw):
        budget = 72 if first else 71
        take = min(budget, len(raw) - offset)
        while take > 1 and offset + take < len(raw) and (raw[offset + take] & 0xC0) == 0x80:
            take -= 1
        chunk = raw[offset : offset + take].decode("utf-8")
        out.append(("" if first else " ") + chunk + "\r\n")
        offset += take
        first = False
    return "".join(out)

urls = []
for entry in final_entries:
    abs_path = os.path.abspath(entry)
    uri = pathlib.Path(abs_path).as_uri()
    if not re.search(r"\.jar$", abs_path, re.IGNORECASE) and not uri.endswith("/"):
        uri += "/"
    urls.append(uri)

mf_text = (
    wrap_manifest_72("Manifest-Version: 1.0")
    + wrap_manifest_72("Class-Path: " + " ".join(urls))
    + wrap_manifest_72("Created-By: asm-skills")
    + "\r\n"
)

tmp_jar = manifest_jar + ".tmp"
with zipfile.ZipFile(tmp_jar, "w", compression=zipfile.ZIP_STORED) as zf:
    zf.writestr("META-INF/MANIFEST.MF", mf_text.encode("utf-8"))
os.replace(tmp_jar, manifest_jar)

meta_obj = {
    "fingerprint": fingerprint,
    "entriesCount": len(final_entries),
    "droppedCount": len(dropped),
    "updatedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(),
}
pathlib.Path(meta_file).write_text(json.dumps(meta_obj, indent=2) + "\n", encoding="utf-8")

print(json.dumps({
    "cached": False,
    "manifestJar": manifest_jar,
    "entriesCount": len(final_entries),
    "droppedCount": len(dropped),
    "dropped": dropped,
}, ensure_ascii=False))
PY
