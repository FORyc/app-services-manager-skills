import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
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

test("skills distribution directory is 100% pure Markdown with 6 installable skill folders", () => {
  const expected = [
    "asm-init/SKILL.md",
    "asm-init/references/core.md",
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

test("core.md and 5 action skills reuse _asm-core/services.json, _asm-core/rules/*, and stay slim", () => {
  const coreText = fs.readFileSync(coreDocPath, "utf8").replace(/\r\n/g, "\n");
  assert.ok(coreText.includes("_asm-core/services.json"));
  assert.ok(coreText.includes(".agents/skills/_asm-core/"));
  assert.ok(coreText.includes("aliases"));
  assert.ok(coreText.includes("VM_PARAMETERS"));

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

test("examples/services.example.json is valid v1 manifest with description and aliases", () => {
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
});

test("all repository text files are UTF-8 without BOM", () => {
  const files = walkFiles(repoRoot).filter((f) => /\.(md|json|mjs|js|yml|yaml)$/.test(f));
  for (const file of files) {
    const buf = fs.readFileSync(file);
    const hasBom = buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf;
    assert.ok(!hasBom, `UTF-8 BOM found in ${path.relative(repoRoot, file)}`);
  }
});
