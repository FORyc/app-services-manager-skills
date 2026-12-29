import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import Ajv2020 from 'ajv/dist/2020.js';
import { publish } from '../app-services-init/scripts/output.mjs';

const source = fileURLToPath(new URL('../app-services-init/', import.meta.url));
const folder = '.agents/skills/app-services';
const manifest = folder + '/services.json';
const entry = folder + '/scripts/asm.mjs';
const ajv = new Ajv2020();
ajv.addSchema(JSON.parse(fs.readFileSync(path.join(source, 'references/init.schema.json'))), 'init');
const receiptValid = ajv.getSchema('init#/$defs/result');
const noChanges = { added: [], changed: [], removed: [] };

function write(root, file, value) {
  const dest = path.join(root, file);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, typeof value === 'string' ? value : JSON.stringify(value, null, 2) + '\n');
}
const read = (root, file) => fs.readFileSync(path.join(root, file), 'utf8');
const load = (root, file) => JSON.parse(read(root, file));

function call(script, args, cwd, input, env = {}) {
  const proc = spawnSync(process.execPath, [script, ...args], { cwd, input: input ?? '', encoding: 'utf8',
    env: { ...process.env, ASM_HOST: 'codex', ASM_SKILL_DIRS: '[]', ...env } });
  assert.ifError(proc.error);
  return proc;
}

function setup(t) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'asm-init-'));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const root = path.join(temp, 'work');
  fs.mkdirSync(root);
  const installed = path.join(temp, 'user', '.agents/skills/app-services-init');
  fs.cpSync(source, installed, { recursive: true });
  const script = path.join(installed, 'scripts/init.mjs');
  function init(req = { projectRoot: '.' }, env, cwd = root) {
    const run = call(script, [], cwd, typeof req === 'string' ? req : JSON.stringify(req), env);
    const result = JSON.parse(run.stdout);
    assert.equal(receiptValid(result), true, ajv.errorsText(receiptValid.errors));
    assert.equal(run.status, result.status === 'error' ? 1 : 0, run.stderr);
    return result;
  }
  return { temp, root, installed, init, script };
}

function boot(root, dir, buildFile, main = 'Api') {
  const file = p => path.posix.join(dir, p);
  write(root, file(buildFile), buildFile === 'pom.xml'
    ? '<project><modelVersion>4.0.0</modelVersion><artifactId>api</artifactId></project>'
    : "plugins { id 'org.springframework.boot' }\n");
  write(root, file('src/main/java/demo/' + main + '.java'), 'package demo;\n@SpringBootApplication\npublic class ' +
    main + ' { public static void main(String[] args) { SpringApplication.run(' + main + '.class, args); } }\n');
}
function idea(root, name = 'Api Dev') {
  write(root, '.run/' + name + '.run.xml', '<component name="ProjectRunConfigurationManager"><configuration type="SpringBootApplicationConfigurationType" name="' + name + '">' +
    '<option name="SPRING_BOOT_MAIN_CLASS" value="demo.Api"/><module name="demo.api.main"/>' +
    '<option name="VM_PARAMETERS" value="-Dlocal=&quot;source value&quot; -ea"/></configuration></component>');
}
function pkg(root, dir, name, scripts, other) {
  write(root, path.posix.join(dir, 'package.json'), { name, scripts, ...other });
}
function run(root, ...args) {
  const proc = call(path.join(root, entry), args, os.tmpdir());
  assert.equal(proc.status, 0, proc.stderr);
  return JSON.parse(proc.stdout);
}
const node = (modulePath, script) => ({ type: 'node', modulePath, entry: { kind: 'package-script', script } });

test('安装副本的 Markdown 模板决定项目说明，渲染与工作树位置无关', t => {
  const { installed, init, temp } = setup(t);
  const file = 'templates/app-services.md';
  const note = '默认请求为 `{}`。显式请求可写为 `{"bindings":{}}`。';
  const template = read(installed, file).replace('# 本项目服务', '# 团队模板测试\n\n' + note);
  write(installed, file, template);
  for (const [host, skillDir] of [['codex', '.agents/skills'], ['claude', '.claude/skills']]) {
    const docs = ['first', 'second'].map(name => {
      const root = path.join(temp, host, name);
      pkg(root, 'web', 'client', { 'queue:run': 'node worker.js' });
      const request = { projectRoot: '.', bindings: { jobs: node('web', 'queue:run') } };
      if (host === 'claude') boot(root, 'api', 'pom.xml');
      assert.equal(init(request, { ASM_HOST: host }, root).status, 'created');
      return read(root, skillDir + '/app-services/SKILL.md');
    });
    assert.equal(docs[0], docs[1]);
    assert.ok(docs[0].includes(note));
    assert.ok(docs[0].includes("node '" + skillDir + "/app-services/scripts/asm.mjs' list"));
    assert.ok(docs[0].includes('Node.js 从当前包'));
    assert.equal(docs[0].includes('同一 Spring Boot 模块可以有多个服务键'), host === 'claude');
  }
  const fresh = path.join(temp, 'invalid');
  pkg(fresh, '.', 'web', { start: 'node .' });
  write(installed, file, template.replace('<!-- /if:node -->', ''));
  assert.equal(init({ projectRoot: '.' }, {}, fresh).status, 'error');
  fs.unlinkSync(path.join(installed, file));
  assert.equal(init({ projectRoot: '.' }, {}, fresh).status, 'error');
  assert.ok(!fs.existsSync(path.join(fresh, '.agents')));
});

test('隔离分发、混合发现和工作树迁移，解析 IDEA、Maven、Gradle、workspace 的实际参数', t => {
  const { temp, root, installed, init } = setup(t);
  boot(root, 'apps/api', 'pom.xml');
  boot(root, 'worker', 'build.gradle.kts', 'Worker');
  idea(root);
  write(root, 'pom.xml', '<project><packaging>pom</packaging><modules><module>apps/api</module></modules></project>');
  write(root, 'libs/core/build.gradle', "plugins { id 'java-library' }");
  pkg(root, '.', 'monorepo', { dev: 'turbo run dev' }, { workspaces: ['apps/*'], packageManager: 'pnpm@10.0.0' });
  pkg(root, 'apps/web', '@team/web', { dev: 'echo before' });
  pkg(root, 'libs/js', 'js-lib', { test: 'node test.js' });
  pkg(root, 'node_modules/hidden', 'hidden', { start: 'node hidden.js' });
  write(root, '.idea/workspace.xml', '<not-shared');
  for (const name of ['.app-services-mcp.yaml', '.app-services-mcp.yml', '.spring-mcp.yaml', '.spring-mcp.yml']) {
    write(root, name, '!!invalid [\nservices: {injected: true}\n');
  }
  const ids = ['@team/web', 'api', 'worker'];
  assert.deepEqual(init(), { status: 'created', manifest, serviceIds: ids, changes: { ...noChanges, added: ids } });
  const data = load(root, manifest);
  assert.deepEqual(data.services.api.entry, { kind: 'idea-run', file: '.run/Api Dev.run.xml', name: 'Api Dev' });
  assert.deepEqual(data.services.worker.entry, { kind: 'boot-module', buildFile: 'build.gradle.kts', mainClass: 'demo.Worker' });
  assert.deepEqual(data.services.api.jvmArgs, []);
  const extra = ['-Dlabel=中文 空格', '-Dquoted="hello"', '-ea', '-ea'];
  data.services.api.jvmArgs = extra;
  data.services.worker.jvmArgs = extra;
  write(root, manifest, data);
  const doc = read(root, folder + '/SKILL.md') + '\n团队排查说明。\n';
  write(root, folder + '/SKILL.md', doc);
  const time = fs.statSync(path.join(root, manifest)).mtimeMs;
  assert.deepEqual(init(), { status: 'unchanged', manifest, serviceIds: ids, changes: noChanges });
  assert.equal(fs.statSync(path.join(root, manifest)).mtimeMs, time);
  assert.equal(read(root, folder + '/SKILL.md'), doc);
  assert.ok(!read(root, manifest).includes('source value'));
  pkg(root, 'apps/web', '@team/web', { dev: 'echo after' });
  const moved = path.join(temp, 'relocated worktree');
  fs.cpSync(root, moved, { recursive: true });
  fs.rmSync(installed, { recursive: true });
  fs.rmSync(root, { recursive: true });
  assert.deepEqual(run(moved, 'list').map(s => s.id), ids);
  assert.deepEqual(run(moved, 'resolve', 'api').jvmArgs, ['-Dlocal=source value', '-ea', ...extra]);
  assert.deepEqual(run(moved, 'resolve', 'worker').jvmArgs, extra);
  assert.deepEqual(run(moved, 'mode', '@team/web'), { id: '@team/web', defaultScript: 'dev', availableScripts: ['dev'], defaultValid: true });
  const web = run(moved, 'resolve', '@team/web');
  assert.equal(web.packageManager, 'pnpm');
  assert.equal(web.command, 'echo after');
  assert.ok(!('jvmArgs' in web));
});

test('根 Maven 启动类、合法旧清单、手工键及新模块差异', t => {
  const { root, init } = setup(t);
  boot(root, '.', 'pom.xml');
  const old = { type: 'spring-boot', modulePath: '.', entry: { kind: 'boot-module', buildFile: 'pom.xml' } };
  write(root, manifest, { schemaVersion: 1, services: { backend: old } });
  assert.equal(init().status, 'updated');
  assert.deepEqual(load(root, manifest).services.backend, old);
  assert.equal(run(root, 'resolve', 'backend').mainClass, 'demo.Api');
  assert.deepEqual(run(root, 'resolve', 'backend').jvmArgs, []);
  pkg(root, 'app', 'front', { start: 'node .' });
  assert.deepEqual(init().changes, { ...noChanges, added: ['front'] });
  assert.equal(init().status, 'unchanged');
});

test('歧义可用回执给出的绑定解除，改名和移除必须确认', t => {
  const { root, init } = setup(t);
  pkg(root, '.', 'web', { 'dev:local': 'node a', 'dev:mock': 'node b' });
  const first = init();
  assert.equal(first.status, 'needs_input');
  const choice = { bindings: { web: node('.', 'dev:mock') } };
  assert.ok(first.messages[0].includes(JSON.stringify(choice)));
  assert.ok(!fs.existsSync(path.join(root, '.agents')));
  assert.equal(init({ projectRoot: '.', ...choice }).status, 'created');
  assert.equal(init().status, 'unchanged');
  pkg(root, '.', 'new-name', { serve: 'node c' });
  const before = read(root, manifest);
  assert.equal(init().status, 'needs_input');
  assert.equal(read(root, manifest), before);
  const rebind = init({ projectRoot: '.', bindings: { web: node('.', 'serve') } });
  assert.deepEqual(rebind.changes, { ...noChanges, changed: ['web'] });
  pkg(root, '.', 'new-name', {});
  assert.equal(init().status, 'needs_input');
  pkg(root, 'other', 'other', { start: 'node .' });
  assert.deepEqual(init({ projectRoot: '.', bindings: { web: null } }).changes,
    { ...noChanges, added: ['other'], removed: ['web'] });
});

test('同模块多份共享配置按名称登记，重复名取第一条，保留手选键和独立参数', t => {
  const { root, init } = setup(t);
  boot(root, 'modules/api', 'pom.xml');
  boot(root, 'modules/jobs', 'pom.xml', 'Jobs');
  write(root, 'modules/api/src/main/resources/bootstrap.properties', 'spring.application.name=bootstrap-name');
  write(root, 'modules/api/src/main/resources/application.yml', 'spring:\n  application:\n    name: resource-name');
  write(root, 'modules/api/config/application.yaml', 'spring.application.name: inventory\n---\nspring.config.activate.on-profile: test\nspring.application.name: ignored');
  write(root, 'modules/jobs/src/main/resources/application.yml', 'spring:\n  application:\n    name: jobs-dev');
  write(root, 'modules/jobs/config/application-prod.properties', 'spring.application.name=ignored');
  const cfg = (name, value, attr = '') => '<configuration type="Application" name="' + name + '" ' + attr + '>' +
    '<option name="MAIN_CLASS_NAME" value="demo.Api"/><option name="VM_PARAMETERS" value="-Dfixture=' + value + '"/></configuration>';
  const file = '.run/a.xml';
  write(root, file, '<component>' + cfg('Primary', 'ignored', 'default="true"') +
    cfg('Primary', 'one') + cfg('Primary', 'duplicate') + cfg('Temp', 'ignored', 'temporary="true"') +
    cfg('jobs-dev', 'two') + '</component>');
  write(root, '.run/b.xml', '<component>' + cfg('Primary', 'later-file') + '</component>');
  write(root, '.idea/runConfigurations/legacy.xml', '<component>' + cfg('Primary', 'shadowed') + cfg('Third', 'three') + '</component>');
  const variants = ['Third', 'inventory', 'jobs-dev', 'jobs-dev@modules/api'];
  const receipt = init();
  assert.equal(receipt.status, 'created');
  assert.deepEqual(receipt.serviceIds, variants);
  assert.deepEqual(run(root, 'list').map(s => s.id), variants);
  for (const [id, value] of [['inventory', 'one'], ['jobs-dev@modules/api', 'two'], ['Third', 'three']])
    assert.deepEqual(run(root, 'resolve', id).jvmArgs, ['-Dfixture=' + value]);
  assert.equal(run(root, 'resolve', 'jobs-dev').mainClass, 'demo.Jobs');
  const data = load(root, manifest);
  data.services.chosen = { ...data.services['jobs-dev@modules/api'], jvmArgs: ['-Dextra=keep'] };
  delete data.services['jobs-dev@modules/api'];
  delete data.services.Third;
  write(root, manifest, data);
  assert.deepEqual(init().changes.added, ['Third']);
  assert.equal(init().status, 'unchanged');
  assert.deepEqual(run(root, 'resolve', 'chosen').jvmArgs, ['-Dfixture=two', '-Dextra=keep']);
  assert.deepEqual(run(root, 'resolve', 'Third').jvmArgs, ['-Dfixture=three']);
  assert.ok(!read(root, manifest).includes('-Dfixture'));
});

test('应用名独立于无关的锚点、日志通配符和 properties 转义键', t => {
  const { root, init } = setup(t);
  boot(root, 'catalog', 'pom.xml');
  boot(root, 'queue', 'pom.xml', 'Queue');
  write(root, 'catalog/src/main/resources/application.yml', [
    'spring.application.name: public-catalog',
    'logging.pattern.console: "prefix *event*"',
    'sample: &tag "other"',
    'another: *tag # *unrelated',
  ].join('\n'));
  write(root, 'queue/config/bootstrap.properties', 'custom\\ key=other\nspring.application.name=public-queue');
  assert.deepEqual(init().serviceIds, ['public-catalog', 'public-queue']);
});

test('动态应用名回退到 artifactId，普通库不因应用名或共享配置成为服务', t => {
  const { root, init } = setup(t);
  boot(root, 'api', 'pom.xml');
  write(root, 'api/src/main/resources/bootstrap.properties', 'spring.application.name=lower-priority');
  write(root, 'api/config/application.properties', 'spring.application.name=$' + '{ENV:ignored}');
  write(root, 'lib/pom.xml', '<project><artifactId>lib</artifactId></project>');
  write(root, 'lib/src/main/java/demo/Library.java', 'package demo; class Library { public static void main(String[] args) {} }');
  write(root, 'lib/config/application.yml', 'spring.application.name: ignored');
  write(root, '.run/lib.xml', '<configuration type="Application" name="Library"><option name="MAIN_CLASS_NAME" value="demo.Library"/></configuration>');
  boot(root, 'other', 'pom.xml', 'Worker');
  write(root, 'other/pom.xml', '<project><artifactId>other</artifactId></project>');
  write(root, 'other/config/application.yml', 'internal: &value private\nspring.application.name: *value');
  boot(root, 'legacy', 'build.gradle');
  write(root, 'legacy/config/bootstrap.properties', 'spring.application.name=lower');
  fs.writeFileSync(path.join(root, 'legacy/config/application.yml'), Buffer.from([0xff]));
  assert.deepEqual(init().serviceIds, ['api', 'legacy', 'other']);
});

test('构建入口拒绝清单中非字符串的 JVM 参数，保留原文件', t => {
  const { root, init } = setup(t);
  boot(root, '.', 'pom.xml');
  assert.equal(init().status, 'created');
  const data = load(root, manifest);
  data.services.api.jvmArgs = ['-ea', 12];
  write(root, manifest, data);
  const before = read(root, manifest);
  assert.equal(call(path.join(root, entry), ['resolve', 'api'], root).status, 1);
  assert.equal(init().status, 'error');
  assert.equal(read(root, manifest), before);
});

test('空项目、手写 Skill 和已修改执行文件均保留原件', t => {
  const { root, init } = setup(t);
  assert.equal(init().status, 'no_services');
  assert.ok(!fs.existsSync(path.join(root, '.agents')));
  pkg(root, '.', 'web', { dev: 'node .' });
  write(root, folder + '/SKILL.md', '# 我的说明\n');
  assert.equal(init().status, 'needs_input');
  assert.equal(read(root, folder + '/SKILL.md'), '# 我的说明\n');
  assert.ok(!fs.existsSync(path.join(root, manifest)));
  fs.renameSync(path.join(root, folder), path.join(root, 'notes'));
  assert.equal(init().status, 'created');
  write(root, entry, '// 手改内容\n');
  assert.equal(init().status, 'needs_input');
  assert.equal(read(root, entry), '// 手改内容\n');
});

test('无效版本、重复键、已撤出的入口和 Node JVM 参数拒收且保留清单', t => {
  const { root, init } = setup(t);
  pkg(root, '.', 'web', { dev: 'node .' });
  assert.equal(init().status, 'created');
  const web = node('.', 'dev');
  for (const invalid of [
    { schemaVersion: 2, services: { web } },
    { schemaVersion: 1, services: { web: { ...web, jvmArgs: [] } } },
    { schemaVersion: 1, services: { web: { ...web, entry: { kind: 'asm-config', file: '.spring-mcp.yml', name: 'web' } } } },
    '{"schemaVersion":1,"services":{"a":{},"\\u0061":{}}}',
  ]) {
    write(root, manifest, invalid);
    const before = read(root, manifest);
    assert.equal(init().status, 'error');
    assert.equal(read(root, manifest), before);
    assert.equal(call(path.join(root, entry), ['resolve', 'web'], root).status, 1);
  }
});

test('发现目录和真实路径边界，支持自定义父目录且拒绝越界 junction', t => {
  const { temp, root, init } = setup(t);
  pkg(root, '.', 'web', { dev: 'node .' });
  assert.equal(init({ projectRoot: '.', skillDir: '../other' }).status, 'error');
  assert.equal(init({ projectRoot: '.', skillDir: '.team/skills' }).status, 'needs_input');
  const external = path.join(temp, 'other');
  fs.mkdirSync(external);
  fs.symlinkSync(external, path.join(root, '.agents'), 'junction');
  assert.equal(init().status, 'error');
  assert.deepEqual(fs.readdirSync(external), []);
  const env = { ASM_HOST: 'claude', ASM_SKILL_DIRS: '[".team/skills"]' };
  assert.equal(init({ projectRoot: '.', skillDir: '.team/skills' }, env).manifest, '.team/skills/app-services/services.json');
  fs.symlinkSync(external, path.join(root, 'alias'), 'junction');
  const chosen = init({ projectRoot: '.', skillDir: '.team/skills', bindings: { bad: node('alias', 'dev') } }, env);
  assert.equal(chosen.status, 'error');
});

test('Git 子目录默认根、脚本实存、特殊服务键和键顺序', t => {
  const { root, init } = setup(t);
  assert.equal(spawnSync('git', ['init', '-q'], { cwd: root }).status, 0);
  for (const id of ['2', '10', '__proto__']) pkg(root, 'apps/' + id, id, { start: 'node .' });
  const result = init({}, {}, path.join(root, 'apps'));
  assert.deepEqual(result.serviceIds, ['10', '2', '__proto__']);
  assert.ok(read(root, manifest).indexOf('"10"') < read(root, manifest).indexOf('"2"'));
  assert.equal(run(root, 'resolve', '__proto__').id, '__proto__');
  assert.equal(init({ projectRoot: '.', bindings: { bad: node('apps/2', 'constructor') } }).status, 'needs_input');
});

test('同一目标并发及遗留锁重试后仅有完整生成物', async t => {
  const { root, init, script } = setup(t);
  pkg(root, '.', 'web', { dev: 'node .' });
  const lock = path.join(root, '.agents/skills/.app-services-init.lock');
  fs.mkdirSync(lock, { recursive: true });
  assert.equal(init().status, 'error');
  assert.ok(!fs.existsSync(path.join(root, folder)));
  fs.rmdirSync(lock);
  const requests = await Promise.allSettled(Array.from({ length: 4 }, () => promisify(execFile)(
    process.execPath, [script, '{"projectRoot":".","skillDir":".agents/skills"}'], { cwd: root, env: { ...process.env, ASM_HOST: 'codex' } })));
  const results = requests.map(r => JSON.parse((r.value ?? r.reason).stdout));
  assert.equal(results.filter(r => r.status === 'created').length, 1);
  assert.ok(results.every(r => ['created', 'unchanged', 'error'].includes(r.status)));
  assert.equal(init().status, 'unchanged');
  assert.deepEqual(fs.readdirSync(path.dirname(lock)), ['app-services']);
  assert.equal(run(root, 'resolve', 'web').entry.script, 'dev');
});

test('两个项目入口并发修改不同默认值，成功的写入不会丢失', async t => {
  const { root, init } = setup(t);
  const ids = ['first', 'second'];
  for (const id of ids) pkg(root, id, id, { start: 'node app.js', 'queue:run': 'node queue.js' });
  assert.equal(init().status, 'created');
  const attempts = await Promise.allSettled(ids.map(id => promisify(execFile)(
    process.execPath, [path.join(root, entry), 'mode', id, 'queue:run'])));
  assert.ok(attempts.some(r => r.status === 'fulfilled'));
  for (const [i, result] of attempts.entries()) {
    if (result.status === 'rejected') {
      assert.match(result.reason.stderr, /清单正在更新/);
      run(root, 'mode', ids[i], 'queue:run');
    }
  }
  assert.equal(init().status, 'unchanged');
  for (const id of ids) assert.equal(run(root, 'mode', id).defaultScript, 'queue:run');
});

test('Windows 检出换行不触发刷新或改时间戳，人工说明与内容冲突仍保留', t => {
  const { root, init } = setup(t);
  pkg(root, '.', 'web', { dev: 'node .' });
  assert.equal(init().status, 'created');
  const doc = folder + '/SKILL.md';
  write(root, doc, read(root, doc).replace(/^description: .*$/m, 'description: 团队自己的描述。') + '\n团队说明，保留此行。\n');
  const tree = path.join(root, folder);
  const files = fs.readdirSync(tree, { recursive: true }).map(name => path.join(tree, name))
    .filter(file => fs.statSync(file).isFile());
  const baseline = files.map(file => {
    const content = fs.readFileSync(file, 'utf8').replace(/\r?\n/g, '\r\n');
    fs.writeFileSync(file, content);
    fs.utimesSync(file, new Date(0), new Date('2020-01-01'));
    return [file, content, fs.statSync(file).mtimeMs];
  });
  assert.equal(init().status, 'unchanged');
  for (const [file, content, time] of baseline) {
    assert.equal(fs.readFileSync(file, 'utf8'), content);
    assert.equal(fs.statSync(file).mtimeMs, time);
  }
  const saved = read(root, doc);
  write(root, doc, saved.replace('# 本项目服务', '# 人工改写生成段'));
  assert.equal(init().status, 'needs_input');
  write(root, doc, saved);
  write(root, entry, read(root, entry) + '// 团队改动\r\n');
  assert.equal(init().status, 'needs_input');
  assert.equal(read(root, doc), saved);
  fs.unlinkSync(path.join(root, entry));
  boot(root, 'api', 'build.gradle.kts');
  assert.equal(init().status, 'updated');
  assert.ok(read(root, doc).includes('description: 团队自己的描述。\r\n'));
  assert.ok(read(root, doc).endsWith('\r\n团队说明，保留此行。\r\n'));
});

test('模拟刷新中途写入失败，原文件恢复且可重试', t => {
  const { root } = setup(t);
  write(root, folder + '/SKILL.md', '原件\n');
  write(root, folder + '/occupied', '已存在的文件\n');
  const edits = new Map([['SKILL.md', '新内容\n'], ['occupied/child', '内容']]);
  assert.throws(() => publish(root, folder, edits, false));
  assert.equal(read(root, folder + '/SKILL.md'), '原件\n');
  assert.equal(read(root, folder + '/occupied'), '已存在的文件\n');
  publish(root, folder, new Map([['SKILL.md', '重试成功\n']]), false);
  assert.equal(read(root, folder + '/SKILL.md'), '重试成功\n');
});
