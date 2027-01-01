import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const skillsDir = path.join(repoRoot, "skills");
const initSkillPath = path.join(skillsDir, "asm-init", "SKILL.md");
const coreDocPath = path.join(skillsDir, "asm-init", "references", "core.md");
const readmePath = path.join(repoRoot, "README.md");
const examplePath = path.join(repoRoot, "examples", "services.example.json");

const ACTION_SKILLS = [
  { name: "asm-status", rule: "_asm-core/rules/status.md" },
  { name: "asm-build", rule: "_asm-core/rules/build.md" },
  { name: "asm-start", rule: "_asm-core/rules/start.md" },
  { name: "asm-stop", rule: "_asm-core/rules/stop.md" },
  { name: "asm-logs", rule: "_asm-core/rules/logs.md" },
];

function walkFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === ".git" || entry.name === "node_modules") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full));
    } else if (entry.isFile()) {
      results.push(full);
    }
  }
  return results;
}

function parseFrontmatter(text, label) {
  const normalized = text.replace(/\r\n/g, "\n");
  const match = normalized.match(/^---\n([\s\S]*?)\n---\n/);
  assert.ok(match, `Missing valid YAML frontmatter block in ${label}`);
  const fields = {};
  for (const line of match[1].split("\n")) {
    const idx = line.indexOf(":");
    if (idx > 0) {
      fields[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
    }
  }
  return fields;
}

function assertNoDuplicateJsonKeys(jsonText) {
  let i = 0;
  const len = jsonText.length;
  function skipWs() {
    while (i < len && /\s/.test(jsonText[i])) i++;
  }
  function readString() {
    assert.equal(jsonText[i], '"');
    i++;
    let out = "";
    while (i < len && jsonText[i] !== '"') {
      if (jsonText[i] === "\\") {
        i++;
        assert.ok(i < len);
      }
      out += jsonText[i++];
    }
    assert.equal(jsonText[i], '"');
    i++;
    return out;
  }
  function parseValue() {
    skipWs();
    const ch = jsonText[i];
    if (ch === "{") {
      i++;
      const keys = new Set();
      skipWs();
      if (jsonText[i] === "}") {
        i++;
        return;
      }
      while (true) {
        skipWs();
        const key = readString();
        assert.ok(!keys.has(key), `Duplicate JSON key detected: ${key}`);
        keys.add(key);
        skipWs();
        assert.equal(jsonText[i], ":");
        i++;
        parseValue();
        skipWs();
        if (jsonText[i] === ",") {
          i++;
          continue;
        }
        assert.equal(jsonText[i], "}");
        i++;
        return;
      }
    } else if (ch === "[") {
      i++;
      skipWs();
      if (jsonText[i] === "]") {
        i++;
        return;
      }
      while (true) {
        parseValue();
        skipWs();
        if (jsonText[i] === ",") {
          i++;
          continue;
        }
        assert.equal(jsonText[i], "]");
        i++;
        return;
      }
    } else if (ch === '"') {
      readString();
    } else {
      while (i < len && !/[\s,\]}]/.test(jsonText[i])) i++;
    }
  }
  parseValue();
}

test("skills distribution directory has 6 installable skill folders and zero Node.js runtime dependencies", () => {
  const expected = [
    "asm-init/SKILL.md",
    "asm-init/references/core.md",
    "asm-start/scripts/build-classpath-manifest.ps1",
    "asm-start/scripts/build-classpath-manifest.sh",
    ...ACTION_SKILLS.map((s) => `${s.name}/SKILL.md`),
  ].sort();

  const actual = walkFiles(skillsDir)
    .map((f) => path.relative(skillsDir, f).replace(/\\/g, "/"))
    .sort();

  assert.deepEqual(actual, expected);
});

test("all 6 SKILL.md files have valid frontmatter matching directory names", () => {
  const initFm = parseFrontmatter(fs.readFileSync(initSkillPath, "utf8"), "skills/asm-init/SKILL.md");
  assert.equal(initFm.name, "asm-init");
  assert.ok(initFm.description && initFm.description.length > 10);

  for (const { name } of ACTION_SKILLS) {
    const filePath = path.join(skillsDir, name, "SKILL.md");
    const fm = parseFrontmatter(fs.readFileSync(filePath, "utf8"), filePath);
    assert.equal(fm.name, name);
    assert.ok(fm.description && fm.description.length > 10);
  }
});

test("core.md and 5 action skills enforce no-code-edit boundary, deterministic project-hash, and stay slim", () => {
  const coreText = fs.readFileSync(coreDocPath, "utf8").replace(/\r\n/g, "\n");
  assert.ok(coreText.includes("_asm-core/services.json"));
  assert.ok(coreText.includes(".agents/skills/_asm-core/"));
  assert.ok(coreText.includes("aliases"));
  assert.ok(coreText.includes("VM_PARAMETERS"));
  assert.ok(coreText.includes("<project-hash>"));
  assert.ok(coreText.includes("SHA-256"));
  assert.ok(coreText.includes("firstFatalError"));
  assert.ok(coreText.includes("errLogFile"));
  assert.ok(coreText.includes("严禁修改任何业务源码"));

  for (const { name, rule } of ACTION_SKILLS) {
    const filePath = path.join(skillsDir, name, "SKILL.md");
    const content = fs.readFileSync(filePath, "utf8").replace(/\r\n/g, "\n");
    const lines = content.trimEnd().split("\n").length;

    assert.ok(content.includes("_asm-core/services.json"), `${name} must reference _asm-core/services.json`);
    assert.ok(content.includes(rule), `${name} must reference ${rule}`);
    assert.ok(content.includes("../asm-init/references/core.md"), `${name} must reference ../asm-init/references/core.md`);
    assert.ok(lines >= 14 && lines <= 26, `${name}/SKILL.md has ${lines} lines, expected 14..26`);
  }
});

test("all relative Markdown links resolve to existing repository targets", () => {
  const mdFiles = [
    readmePath,
    initSkillPath,
    coreDocPath,
    ...ACTION_SKILLS.map((s) => path.join(skillsDir, s.name, "SKILL.md")),
  ];
  const linkRe = /\[[^\]]+\]\(([^)]+)\)/g;

  for (const file of mdFiles) {
    const content = fs.readFileSync(file, "utf8");
    for (const match of content.matchAll(linkRe)) {
      const target = match[1].trim();
      if (/^(https?:|mailto:|#)/.test(target)) continue;
      const cleanTarget = target.split("#")[0];
      const resolved = path.resolve(path.dirname(file), cleanTarget);
      assert.ok(
        fs.existsSync(resolved),
        `Broken relative link in ${path.relative(repoRoot, file)}: ${target}`
      );
    }
  }
});

test("examples/services.example.json is valid v1 manifest with description, aliases, port, and readiness fields", () => {
  const raw = fs.readFileSync(examplePath, "utf8");
  assertNoDuplicateJsonKeys(raw);
  const data = JSON.parse(raw);

  assert.equal(data.schemaVersion, 1);
  assert.ok(data.runtimeDefaults && typeof data.runtimeDefaults === "object");
  assert.ok(data.services && typeof data.services === "object");

  let hasJava = false;
  let hasNode = false;
  let hasRuntimeOverride = false;
  let hasJvmArgs = false;
  let hasDescription = false;
  let hasAliases = false;
  let hasPort = false;
  let hasReadyPattern = false;

  for (const [key, svc] of Object.entries(data.services)) {
    assert.ok(key.trim() === key && key.length > 0);
    assert.ok(["spring-boot", "node"].includes(svc.type));
    assert.equal(typeof svc.modulePath, "string");
    assert.ok(!svc.modulePath.includes("\\") && !svc.modulePath.includes(".."));
    assert.ok(svc.entry && typeof svc.entry === "object");

    if (svc.description !== undefined) {
      assert.equal(typeof svc.description, "string");
      assert.ok(svc.description.trim().length > 0);
      hasDescription = true;
    }

    if (svc.port !== undefined) {
      assert.ok(Number.isInteger(svc.port) && svc.port > 0 && svc.port <= 65535);
      hasPort = true;
    }

    if (svc.readyPattern !== undefined) {
      assert.equal(typeof svc.readyPattern, "string");
      new RegExp(svc.readyPattern);
      hasReadyPattern = true;
    }

    if (svc.aliases !== undefined) {
      assert.ok(Array.isArray(svc.aliases) && svc.aliases.length > 0);
      const seen = new Set();
      for (const alias of svc.aliases) {
        assert.equal(typeof alias, "string");
        assert.ok(alias.trim().length > 0);
        const norm = alias.toLowerCase();
        assert.ok(!seen.has(norm), `Duplicate alias "${alias}" on service "${key}"`);
        seen.add(norm);
      }
      hasAliases = true;
    }

    if (svc.type === "spring-boot") {
      hasJava = true;
      assert.ok(["boot-module", "idea-run"].includes(svc.entry.kind));
      if (Array.isArray(svc.jvmArgs) && svc.jvmArgs.length > 0) hasJvmArgs = true;
    } else if (svc.type === "node") {
      hasNode = true;
      assert.equal(svc.entry.kind, "package-script");
      assert.equal(typeof svc.entry.script, "string");
      assert.ok(svc.entry.script.length > 0);
    }

    if (svc.runtime && Object.keys(svc.runtime).length > 0) {
      hasRuntimeOverride = true;
      for (const val of Object.values(svc.runtime)) {
        assert.equal(typeof val, "string");
        assert.ok(val.trim().length > 0);
      }
    }
  }

  assert.ok(hasJava && hasNode, "Example must cover both Spring Boot and Node services");
  assert.ok(hasRuntimeOverride, "Example must demonstrate service-level runtime overrides");
  assert.ok(hasJvmArgs, "Example must demonstrate Java jvmArgs");
  assert.ok(hasDescription, "Example must demonstrate description");
  assert.ok(hasAliases, "Example must demonstrate aliases");
  assert.ok(hasPort, "Example must demonstrate optional port");
  assert.ok(hasReadyPattern, "Example must demonstrate optional readyPattern");
});

test("build-classpath-manifest.sh orders by Maven DFS tree, sanitizes conflicts, wraps at 72 bytes, and caches by pom fingerprint", () => {
  if (process.platform === "win32") return;

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "asm-cp-test-"));
  try {
    const projectRoot = path.join(tmpDir, "proj");
    const moduleDir = path.join(projectRoot, "svc-internal");
    const stateDir = path.join(tmpDir, "state");
    const m2 = path.join(tmpDir, "m2");
    fs.mkdirSync(path.join(moduleDir, "target", "classes"), { recursive: true });
    fs.writeFileSync(path.join(projectRoot, "pom.xml"), "<project>root</project>\n");
    fs.writeFileSync(path.join(moduleDir, "pom.xml"), "<project>internal-v1</project>\n");

    const jarPaths = [
      path.join(m2, "io/netty/netty-common/4.1.42.Final/netty-common-4.1.42.Final.jar"),
      path.join(m2, "io/netty/netty-all/4.1.58.Final/netty-all-4.1.58.Final.jar"),
      path.join(m2, "ch/qos/logback/logback-classic/1.1.11/logback-classic-1.1.11.jar"),
      path.join(m2, "org/slf4j/slf4j-log4j12/1.7.26/slf4j-log4j12-1.7.26.jar"),
      path.join(m2, "log4j/log4j/1.2.17/log4j-1.2.17.jar"),
      path.join(m2, "org/slf4j/log4j-over-slf4j/1.7.26/log4j-over-slf4j-1.7.26.jar"),
      path.join(m2, "com/taobao/pandora/pandora-boot-test/2.1.11.7/pandora-boot-test-2.1.11.7.jar"),
      path.join(m2, "junit/junit/4.12/junit-4.12.jar"),
    ];
    for (const jp of jarPaths) {
      fs.mkdirSync(path.dirname(jp), { recursive: true });
      fs.writeFileSync(jp, "jar");
    }

    const mockMvn = path.join(tmpDir, "mock-mvn.sh");
    fs.writeFileSync(
      mockMvn,
      `#!/usr/bin/env bash
set -euo pipefail
TREE=""
CP=""
for arg in "$@"; do
  case "$arg" in
    -DoutputFile=*) TREE="\${arg#-DoutputFile=}" ;;
    -Dmdep.outputFile=*) CP="\${arg#-Dmdep.outputFile=}" ;;
  esac
done
cat > "$TREE" <<'TREE_EOF'
com.example:svc-internal:jar:1.0.0
+- io.netty:netty-all:jar:4.1.58.Final:compile
+- io.netty:netty-common:jar:4.1.42.Final:compile
+- ch.qos.logback:logback-classic:jar:1.1.11:compile
+- org.slf4j:log4j-over-slf4j:jar:1.7.26:compile
+- org.slf4j:slf4j-log4j12:jar:1.7.26:compile
+- log4j:log4j:jar:1.2.17:compile
+- com.taobao.pandora:pandora-boot-test:jar:2.1.11.7:compile
\\- junit:junit:jar:4.12:compile
TREE_EOF
printf '%s' "${jarPaths.join(path.delimiter)}" > "$CP"
`,
      { mode: 0o755 }
    );

    const scriptPath = path.join(skillsDir, "asm-start", "scripts", "build-classpath-manifest.sh");
    const runScript = (extraArgs = []) =>
      JSON.parse(
        execFileSync(
          scriptPath,
          [
            "--project-root", projectRoot,
            "--module-path", "svc-internal",
            "--service-id", "internal",
            "--state-dir", stateDir,
            "--maven-bin", mockMvn,
            ...extraArgs,
          ],
          { encoding: "utf8" }
        )
      );

    const res1 = runScript();
    assert.equal(res1.cached, false);
    assert.equal(res1.entriesCount, 5); // target/classes + netty-all + netty-common + logback-classic + log4j-over-slf4j
    assert.equal(res1.droppedCount, 4); // pandora-boot-test, junit, slf4j-log4j12, log4j
    assert.ok(fs.existsSync(res1.manifestJar));

    // Inspect MANIFEST.MF inside generated Stored ZIP
    const mfText = execFileSync(
      "python3",
      ["-c", "import sys, zipfile; print(zipfile.ZipFile(sys.argv[1]).read('META-INF/MANIFEST.MF').decode('utf-8'), end='')", res1.manifestJar],
      { encoding: "utf8" }
    );
    for (const line of mfText.split("\r\n")) {
      assert.ok(Buffer.byteLength(line, "utf8") <= 72, `Manifest line exceeds 72 bytes: ${line}`);
    }
    const unfolded = mfText.replace(/\r\n /g, "");
    const idxAll = unfolded.indexOf("netty-all-4.1.58.Final.jar");
    const idxCommon = unfolded.indexOf("netty-common-4.1.42.Final.jar");
    assert.ok(idxAll > 0 && idxCommon > idxAll, "netty-all-4.1.58 must precede netty-common-4.1.42 in DFS order");
    assert.ok(!unfolded.includes("junit-4.12.jar"));
    assert.ok(!unfolded.includes("slf4j-log4j12"));
    assert.ok(!unfolded.includes("log4j-1.2.17.jar"));
    assert.ok(!unfolded.includes("pandora-boot-test"));

    // Second run hits fingerprint cache
    const res2 = runScript();
    assert.equal(res2.cached, true);
    assert.equal(res2.entriesCount, 5);

    // Modifying pom.xml invalidates cache
    fs.writeFileSync(path.join(moduleDir, "pom.xml"), "<project>internal-v2</project>\n");
    const res3 = runScript();
    assert.equal(res3.cached, false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("all repository text files are UTF-8 without BOM", () => {
  const files = walkFiles(repoRoot).filter((f) => /\.(md|json|mjs|js|yml|yaml|ps1|sh)$/.test(f));
  for (const file of files) {
    const buf = fs.readFileSync(file);
    const hasBom = buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf;
    assert.ok(!hasBom, `UTF-8 BOM found in ${path.relative(repoRoot, file)}`);
  }
});
