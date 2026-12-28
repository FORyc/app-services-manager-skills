import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { discover } from '../runtime/discover.mjs';
import { Diagnostic, inside, join, json, matches, parseJson, read, relativeName, requireValue, stat } from '../runtime/files.mjs';
import { canUpgrade, lf, managedDoc, outputs, publish } from './output.mjs';
import { manifestText, selectServices } from './services.mjs';

const home = fileURLToPath(new URL('../', import.meta.url));
const schema = name => parseJson(read(home, 'references/' + name + '.schema.json'), name);
const requestSchema = schema('init');
const serviceSchema = schema('services');

function projectRoot(request) {
  let dir = request.projectRoot;
  if (dir === undefined) {
    try {
      dir = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trimEnd();
    } catch {
      throw new Diagnostic('无法定位当前 Git 工作树，请指定 projectRoot。', 'needs_input');
    }
  }
  requireValue(fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory(), 'projectRoot 必须指向已有目录。');
  return fs.realpathSync(dir);
}

function skillDirectory(root, selected) {
  const native = { codex: '.agents/skills', claude: '.claude/skills' };
  const host = process.env.ASM_HOST || (home.split(path.sep).includes('.claude') ? 'claude' :
    home.split(path.sep).includes('.agents') ? 'codex' : undefined);
  requireValue(!host || Object.hasOwn(native, host), 'ASM_HOST 应为 codex 或 claude。');
  const custom = parseJson(process.env.ASM_SKILL_DIRS ?? '[]', 'ASM_SKILL_DIRS');
  requireValue(Array.isArray(custom) && custom.every(relativeName), '宿主发现目录列表无效。');
  const allowed = [...new Set([...(host ? [native[host]] : Object.values(native)), ...custom])];
  if (selected !== undefined) {
    requireValue(allowed.includes(selected), 'skillDir 未列入当前宿主发现目录，请选择已配置的路径。', 'needs_input');
    return selected;
  }
  const existing = allowed.filter(name => stat(inside(root, name))?.isDirectory());
  const installed = existing.filter(name => stat(inside(root, join(name, 'app-services'))));
  const candidates = installed.length ? installed : existing;
  requireValue(candidates.length <= 1, '存在多个技能父目录，请指定 skillDir：' + candidates.join('、'), 'needs_input');
  return candidates[0] ?? native[host ?? 'codex'];
}

function prepare(root, skill, bindings) {
  const dir = inside(root, skill);
  const created = !stat(dir);
  requireValue(created || stat(dir).isDirectory(), '目标位置已被占用：' + skill, 'needs_input');
  const manifest = join(skill, 'services.json');
  const original = read(root, manifest);
  const old = original === undefined ? undefined : parseJson(original, manifest);
  requireValue(original === undefined || matches(old, serviceSchema, serviceSchema.$defs), '已有服务清单不符合 v1 格式：' + manifest);
  const doc = read(root, join(skill, 'SKILL.md'));
  if (!created) {
    requireValue(old || doc !== undefined, '已有同名目录，请先移走或更名：' + skill, 'needs_input');
    if (doc !== undefined) managedDoc(doc, skill, {});
    requireValue(old, '缺少已有服务清单。请恢复清单或移走原目录。', 'needs_input');
  }

  const result = selectServices(root, discover(root, skill), old?.services ?? {}, bindings, serviceSchema);
  if (result.status) return { receipt: result };
  const { ids, services, changes } = result;
  const content = Object.values(changes).some(list => list.length) ? manifestText(ids, services) : original;
  const edits = new Map();
  for (const [name, data] of outputs(skill, managedDoc(doc, skill, services), content)) {
    const before = read(root, join(skill, name));
    if (before !== undefined && lf(data) === lf(before)) continue;
    requireValue(before === undefined || name === 'services.json' || name === 'SKILL.md' || canUpgrade(name, before),
      '项目执行文件与发行版本不一致。请先备份并移走该文件，再刷新：' + name, 'needs_input');
    edits.set(name, data);
  }
  const status = created ? 'created' : edits.size ? 'updated' : 'unchanged';
  return { edits, created, receipt: { status, manifest, serviceIds: ids, changes } };
}

function initialize(request) {
  requireValue(matches(request, requestSchema.$defs.request, requestSchema.$defs), '初始化请求不符合 v1 格式。');
  const root = projectRoot(request);
  const parent = skillDirectory(root, request.skillDir);
  const skill = join(parent, 'app-services');
  const bindings = request.bindings ?? {};
  const first = prepare(root, skill, bindings);
  if (!first.edits?.size) return first.receipt;
  fs.mkdirSync(inside(root, parent), { recursive: true });
  const lock = inside(root, join(parent, '.app-services-init.lock'));
  try {
    fs.mkdirSync(lock);
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    throw new Diagnostic('目标正在初始化，请稍后重试。如果上次进程已退出，请先检查暂存目录，再清理遗留的 .app-services-init.lock。');
  }
  try {
    const next = prepare(root, skill, bindings);
    if (next.edits?.size) publish(root, skill, next.edits, next.created);
    return next.receipt;
  } finally {
    fs.rmdirSync(lock);
  }
}

try {
  const args = process.argv.slice(2);
  requireValue(args.length <= 1, '请通过标准输入或单个参数传入 JSON 请求。');
  const input = args[0] ?? (process.stdin.isTTY ? '' : fs.readFileSync(0, 'utf8'));
  const receipt = initialize(parseJson(input.trim() || '{}', '初始化请求'));
  process.stdout.write(json(receipt));
  if (receipt.status === 'error') process.exitCode = 1;
} catch (error) {
  const status = error instanceof Diagnostic ? error.status : 'error';
  const message = error instanceof Diagnostic ? error.message : '项目文件读写失败，请检查权限、磁盘空间和文件占用后重试。';
  process.stdout.write(json({ status, messages: [message] }));
  if (status === 'error') process.exitCode = 1;
}
