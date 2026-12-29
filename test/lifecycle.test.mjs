import assert from 'node:assert/strict';
import { execFile, execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const repo = fileURLToPath(new URL('../', import.meta.url));
const init = path.join(repo, 'app-services-init/scripts/init.mjs');
const skill = '.agents/skills/app-services';
const manifest = skill + '/services.json';
const win = process.platform === 'win32';
const homeTool = name => process.env.JAVA_HOME ? path.join(process.env.JAVA_HOME, 'bin', name + (win ? '.exe' : '')) : name;
const javac = homeTool('javac'), jar = homeTool('jar');
const javaVersion = spawnSync(homeTool('java'), ['-version'], { encoding: 'utf8' }).stderr ?? '';
const hasJdk = spawnSync(javac, ['-version']).status === 0;
const modern = hasJdk && !/version "1\.8/.test(javaVersion);
const put = (root, name, text) => {
  const file = path.join(root, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof text === 'string' ? text : JSON.stringify(text));
};
const read = (root, name) => fs.readFileSync(path.join(root, name), 'utf8');
const readJson = (root, name) => JSON.parse(read(root, name));
async function initialize(root, script = init) {
  const { stdout } = await exec(process.execPath, [script, JSON.stringify({ projectRoot: root, skillDir: '.agents/skills' })],
    { env: { ...process.env, ASM_HOST: 'codex' } });
  return JSON.parse(stdout);
}
async function command(root, action, ...ids) {
  const { stdout } = await exec(process.execPath, [path.join(root, skill, 'scripts/asm.mjs'), action, ...ids],
    { cwd: os.tmpdir(), timeout: 60000 });
  return JSON.parse(stdout);
}
function fixture(t, id) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'asm run-'));
  t.after(async () => {
    if (id && fs.existsSync(path.join(root, skill, 'scripts/asm.mjs'))) await command(root, 'stop', id);
    fs.rmSync(root, { recursive: true, force: true });
  });
  return root;
}
async function eventually(check) {
  for (let i = 0; i < 80; i++) {
    if (check()) return;
    await sleep(100);
  }
  assert.ok(check(), '未观察到预期的进程状态');
}
function alive(pid) {
  try {
    process.kill(pid, 0);
    if (process.platform === 'linux') return !/\) Z /.test(fs.readFileSync('/proc/' + pid + '/stat', 'utf8'));
    return true;
  } catch (e) { if (e.code === 'ESRCH' || e.code === 'ENOENT') return false; throw e; }
}

test('两个工作树通过 npm 中文脚本启动同名服务，重复与并发启停均隔离', async t => {
  const id = 'web', first = fixture(t, id), second = fixture(t, id);
  for (const root of [first, second]) {
    put(root, 'ui/package.json', { name: id, scripts: { 'dev:本地 测试': 'node app.cjs' } });
    put(root, 'ui/app.cjs', "require('fs').appendFileSync('pids',process.pid+'\\n');setInterval(()=>{},1000)");
    assert.equal((await initialize(root)).status, 'created');
  }
  const attempts = await Promise.all([command(first, 'start', id), command(first, 'start', id), command(second, 'start', id)]);
  assert.deepEqual(attempts.slice(0, 2).map(r => r.status).sort(), ['already_running', 'started']);
  assert.equal(attempts[2].status, 'started');
  for (const root of [first, second]) await eventually(() => fs.existsSync(path.join(root, 'ui/pids')));
  const pids = [first, second].map(root => Number(read(root, 'ui/pids').trim()));
  assert.ok(pids.every(pid => Number.isInteger(pid) && pid > 1 && alive(pid)));
  assert.notEqual(pids[0], pids[1]);
  fs.unlinkSync(path.join(first, manifest));
  fs.unlinkSync(path.join(first, 'ui/package.json'));
  assert.deepEqual(await command(first, 'status', id), { id, status: 'running' });
  const stops = await Promise.all([command(first, 'stop', id), command(first, 'stop', id)]);
  assert.deepEqual(stops.map(r => r.status).sort(), ['not_running', 'stopped']);
  await eventually(() => !alive(pids[0]));
  assert.ok(alive(pids[1]));
  assert.equal((await command(first, 'status', id)).status, 'not_running');
  assert.equal((await command(second, 'status', id)).status, 'running');
  assert.equal((await command(second, 'stop', id)).status, 'stopped');
  await eventually(() => !alive(pids[1]));
});

test('POSIX 陈旧记录指向其他活跃进程组时拒绝启停，原进程继续运行', { skip: win && '需要 Linux 或 macOS' }, async t => {
  const root = fixture(t);
  put(root, 'package.json', { name: 'web', scripts: { dev: 'node app.cjs' } });
  await initialize(root);
  const foreign = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { detached: true, stdio: 'ignore' });
  const exit = once(foreign, 'exit');
  const key = createHash('sha256').update(fs.realpathSync.native(root) + '\0web').digest('hex').slice(0, 48);
  const folder = '/tmp/app-services-skills-' + process.getuid();
  const file = path.join(folder, key + '.json');
  try {
    assert.equal((await command(root, 'stop', 'web')).status, 'not_running');
    fs.writeFileSync(file, JSON.stringify({ pid: foreign.pid, token: randomUUID() }), { flag: 'wx', mode: 0o600 });
    const before = fs.readFileSync(file);
    await assert.rejects(command(root, 'status', 'web'), e => e.code === 1 && JSON.parse(e.stdout).status === 'unknown');
    assert.deepEqual(fs.readFileSync(file), before);
    for (const action of ['stop', 'start']) {
      await assert.rejects(command(root, action, 'web'), e => /原进程组仍存在/.test(e.stderr));
      assert.ok(alive(foreign.pid));
    }
  } finally {
    foreign.kill();
    await exit;
    fs.rmSync(file, { force: true });
  }
});

test('快速退出返回失败，随后可重试', async t => {
  const root = fixture(t, 'web');
  put(root, 'package.json', { name: 'web', scripts: { dev: 'node -e "process.exit(23)"' } });
  await initialize(root);
  await assert.rejects(command(root, 'start', 'web'), e => /观察期内退出/.test(e.stderr));
  put(root, 'package.json', { name: 'web', scripts: { dev: 'node app.cjs' } });
  put(root, 'app.cjs', 'setInterval(()=>{},1000)');
  // POSIX 组长为退出中的后代留出正常停止时间。
  await command(root, 'stop', 'web');
  assert.equal((await command(root, 'start', 'web')).status, 'started');
});

const javaSource = 'package demo;\n' + String.raw`
import java.lang.management.*;
import java.nio.file.*;
import java.nio.charset.*;
import java.util.*;
@SpringBootApplication
public class Api {
  public static void main(String[] args) throws Exception {
    Runtime.getRuntime().addShutdownHook(new Thread(() -> {
      try { Files.write(Paths.get("fixture-graceful.txt"), Arrays.asList("ok"), StandardCharsets.UTF_8); }
      catch (Exception failure) { throw new RuntimeException(failure); }
    }));
    List<String> report = new ArrayList<String>();
    report.add(ManagementFactory.getRuntimeMXBean().getName().split("@")[0]);
    report.add(System.getProperty("sample"));
    report.addAll(ManagementFactory.getRuntimeMXBean().getInputArguments());
    report.addAll(Arrays.asList(args));
    if (System.getenv("ASM_SAMPLE") != null) report.add(System.getenv("ASM_SAMPLE"));
    Files.write(Paths.get("observed.tmp"), report, StandardCharsets.UTF_8);
    Files.move(Paths.get("observed.tmp"), Paths.get("observed"));
    Thread.sleep(180000);
  }
}
@interface SpringBootApplication {}
`;
for (const kind of ['Maven', 'Gradle', 'IDEA', 'IDEA 指定 JDK']) {
  test(kind + ' 真实应用 JVM 验证参数边界与退出', { skip: !hasJdk && '需要 JDK' }, async t => {
    const root = fixture(t, 'api');
    const src = 'api/src/main/java/demo/Api.java';
    put(root, src, javaSource);
    const gradle = kind === 'Gradle';
    const idea = kind.startsWith('IDEA');
    const explicitJdk = kind === 'IDEA 指定 JDK';
    if (gradle) put(root, 'api/build.gradle', "bootRun { jvmArgs '-Dsample=source value' }\n");
    else put(root, 'api/pom.xml', '<project><artifactId>api</artifactId><build><plugins><plugin><artifactId>spring-boot-maven-plugin</artifactId>' +
      '<configuration><jvmArguments>-Dsample="source value"</jvmArguments></configuration></plugin></plugins></build></project>');
    if (idea) put(root, '.run/api.xml', '<component><configuration type="SpringBootApplicationConfigurationType" name="Api">' +
      '<option name="SPRING_BOOT_MAIN_CLASS" value="demo.Api"/><option name="VM_PARAMETERS" value="-Dsample=&quot;source value&quot;"/>' +
      '<option name="ALTERNATIVE_JRE_PATH_ENABLED" value="true"/><option name="ALTERNATIVE_JRE_PATH" value="' + (explicitJdk ? '$MODULE_DIR$/fixture jdk' : 'Fixture SDK 8') + '"/>' +
      '<option name="WORKING_DIRECTORY" value="$PROJECT_DIR$"/><option name="PROGRAM_PARAMETERS" value="&quot;程序 参数&quot;"/>' +
      '<envs><env name="ASM_SAMPLE" value="共享环境"/></envs></configuration></component>');
    assert.equal((await initialize(root)).status, 'created');
    const data = readJson(root, manifest);
    const extra = ['-Dsample=中文 空格', '-Dquote=a"b', '-Dsample=重复 值', '-Dsample=重复 值'];
    if (modern) extra.push('--add-opens', 'java.base/java.lang=ALL-UNNAMED');
    data.services.api.jvmArgs = extra;
    put(root, manifest, data);
    await assert.rejects(command(root, 'start', 'api'), e => /可执行 JAR/.test(e.stderr));
    const classes = path.join(root, 'classes');
    fs.mkdirSync(classes);
    execFileSync(javac, ['-encoding', 'UTF-8', '-d', classes, path.join(root, src)]);
    const artifacts = 'api/' + (gradle ? 'build/libs' : 'target');
    const file = path.join(root, artifacts, 'app.jar');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    execFileSync(jar, ['cfe', file, 'demo.Api', '-C', classes, '.']);
    execFileSync(jar, ['cfe', path.join(root, artifacts, 'unrelated.jar'), 'demo.Other', '-C', classes, '.']);
    if (kind === 'Maven') {
      const copy = path.join(root, artifacts, 'old.jar');
      fs.copyFileSync(file, copy);
      await assert.rejects(command(root, 'start', 'api'), e => /多个可执行 JAR/.test(e.stderr));
      fs.unlinkSync(copy);
      data.services.api.jvmArgs = ['-jar', 'other.jar'];
      put(root, manifest, data);
      await assert.rejects(command(root, 'start', 'api'), e => /替换应用入口/.test(e.stderr));
      data.services.api.jvmArgs = extra;
      put(root, manifest, data);
    }
    if (explicitJdk) {
      await assert.rejects(command(root, 'start', 'api'), e => /替代 JDK 目录.*bin\/java/.test(e.stderr));
      const settings = spawnSync(javac, ['-J-XshowSettings:properties', '-version'], { encoding: 'utf8' }).stderr;
      let home = /^\s*java\.home = (.+)$/m.exec(settings)[1].trim();
      if (path.basename(home) === 'jre') home = path.dirname(home);
      const relative = 'api/fixture jdk';
      fs.symlinkSync(home, path.join(root, relative), win ? 'junction' : 'dir');
      // 让 JAVA_HOME 明确不可用，以验证 jar 和 java 均来自共享入口。
      const { stdout } = await exec(process.execPath, [path.join(root, skill, 'scripts/asm.mjs'), 'start', 'api'],
        { env: { ...process.env, JAVA_HOME: path.join(root, 'absent') } });
      assert.equal(JSON.parse(stdout).status, 'started');
      assert.ok(!read(root, manifest).includes(relative));
    } else assert.equal((await command(root, 'start', 'api')).status, 'started');
    if (kind === 'Maven') {
      data.services.second = data.services.api;
      put(root, manifest, data);
      const report = await command(root, 'build', 'second').catch(e => JSON.parse(e.stdout));
      assert.equal(report.status, 'error');
      assert.match(report.reason, /api running/);
      assert.match(report.reason, /静态.*手动重启/);
    }
    const output = idea ? 'observed' : 'api/observed';
    await eventually(() => fs.existsSync(path.join(root, output)));
    const [pidText, effective, ...observed] = read(root, output).trimEnd().split(/\r?\n/);
    const pid = Number(pidText);
    assert.ok(alive(pid));
    assert.equal(effective, '重复 值');
    assert.deepEqual(observed.filter(s => s.startsWith('-Dsample=') || s.startsWith('-Dquote=')),
      ['-Dsample=source value', ...extra.filter(s => s.startsWith('-D'))]);
    if (modern) assert.ok(observed.join(' ').includes('java.base/java.lang=ALL-UNNAMED'));
    if (idea) assert.deepEqual(observed.slice(-2), ['程序 参数', '共享环境']);
    fs.unlinkSync(path.join(root, gradle ? 'api/build.gradle' : 'api/pom.xml'));
    assert.equal((await command(root, 'stop', 'api')).status, 'stopped');
    await eventually(() => !alive(pid));
    assert.equal(read(root, path.posix.join(path.posix.dirname(output), 'fixture-graceful.txt')).trim(), 'ok');
  });
}

for (const base of ['ba7934a', 'e1cbfad', 'fa36ff6', 'e4778d1']) test('从 ' + base + ' 公开初始化器升级 CRLF 项目并保护手改脚本', async t => {
  const root = fixture(t);
  const files = spawnSync('git', ['ls-tree', '-r', '--name-only', base, 'app-services-init'], { cwd: repo, encoding: 'utf8' });
  if (files.status !== 0) return t.skip('迁移回归需要 Git 历史中的 ' + base);
  const old = path.join(fixture(t), 'installed');
  for (const item of files.stdout.trimEnd().split(/\r?\n/)) {
    put(old, item, execFileSync('git', ['show', base + ':' + item], { cwd: repo, encoding: 'utf8' }));
  }
  put(root, 'pom.xml', '<project><artifactId>api</artifactId></project>');
  put(root, 'src/main/java/demo/Api.java', javaSource);
  assert.equal((await initialize(root, path.join(old, 'app-services-init/scripts/init.mjs'))).status, 'created');
  const data = readJson(root, manifest);
  data.services.chosen = { ...data.services.api, jvmArgs: ['-Dname=本地 测试'] };
  delete data.services.api;
  put(root, manifest, JSON.stringify(data, null, 2).replaceAll('\n', '\r\n'));
  const original = read(root, manifest);
  const entry = skill + '/scripts/project.mjs';
  const oldScript = read(root, entry).replaceAll('\n', '\r\n');
  put(root, entry, oldScript + '// 人工调整\r\n');
  put(root, skill + '/SKILL.md', read(root, skill + '/SKILL.md').replaceAll('\n', '\r\n') + '团队指引\r\n');
  assert.equal((await initialize(root)).status, 'needs_input');
  put(root, entry, oldScript);
  assert.equal((await initialize(root)).status, 'updated');
  assert.equal(read(root, manifest), original);
  assert.ok(read(root, skill + '/SKILL.md').endsWith('团队指引\r\n'));
  assert.ok(read(root, skill + '/SKILL.md').includes('stop "服务键"'));
  assert.match(read(root, skill + '/SKILL.md'), /^description: .*默认启动模式.*本次模式/m);
  assert.equal((await command(root, 'resolve', 'chosen')).jvmArgs[0], '-Dname=本地 测试');
  put(root, 'mvnw' + (win ? '.cmd' : ''), win ? '@exit /b 0\r\n' : '#!/bin/sh\nexit 0\n');
  fs.chmodSync(path.join(root, 'mvnw' + (win ? '.cmd' : '')), 0o755);
  assert.equal((await command(root, 'build', 'chosen')).status, 'built');
  assert.equal((await initialize(root)).status, 'unchanged');
});

test('批量按顺序去重并隔离失败，全查只读清单索引', async t => {
  const root = fixture(t, 'web');
  put(root, 'package.json', { name: 'web', scripts: { dev: 'node app.cjs' } });
  put(root, 'app.cjs', "setInterval(()=>{if(require('fs').existsSync('quit'))process.exit()},50)");
  await initialize(root);
  const data = readJson(root, manifest);
  data.services.absent = { ...data.services.web, modulePath: 'missing' };
  put(root, manifest, data);
  const time = fs.statSync(path.join(root, manifest)).mtimeMs;
  const idle = [{ id: 'absent', status: 'not_running' }, { id: 'web', status: 'not_running' }];
  assert.deepEqual(await command(root, 'status'), idle);
  assert.deepEqual(await command(root, 'status'), idle);
  assert.equal(fs.statSync(path.join(root, manifest)).mtimeMs, time);
  for (const action of ['start', 'stop']) await assert.rejects(command(root, action), e => e.code === 1);
  await assert.rejects(command(root, 'start', 'absent', 'web', 'absent'), e => {
    assert.equal(e.code, 1);
    const [bad, ok] = JSON.parse(e.stdout);
    assert.equal(bad.id, 'absent');
    assert.equal(bad.status, 'error');
    assert.ok(bad.reason);
    assert.deepEqual(ok, { id: 'web', status: 'started' });
    return true;
  });
  assert.deepEqual(await command(root, 'start', 'web', 'web'), [{ id: 'web', status: 'already_running' }]);
  assert.deepEqual(await command(root, 'stop', 'absent', 'web', 'absent'), [idle[0], { id: 'web', status: 'stopped' }]);
  await command(root, 'start', 'web');
  data.services.second = data.services.web;
  put(root, manifest, data);
  try {
    assert.deepEqual(await command(root, 'start', 'second', 'web', 'second'), [
      { id: 'second', status: 'started' }, { id: 'web', status: 'already_running' },
    ]);
    assert.deepEqual(await command(root, 'stop', 'web', 'second'), [
      { id: 'web', status: 'stopped' }, { id: 'second', status: 'stopped' },
    ]);
  } finally { await command(root, 'stop', 'second'); }
  delete data.services.second;
  await command(root, 'start', 'web');
  data.services.absent = null;
  put(root, manifest, data);
  fs.unlinkSync(path.join(root, 'package.json'));
  assert.deepEqual(await command(root, 'status'), [idle[0], { id: 'web', status: 'running' }]);
  put(root, 'quit', '');
  for (let i = 0; i < 20; i++) {
    try { if ((await command(root, 'status', 'web')).status === 'not_running') return; }
    catch (error) { assert.equal(JSON.parse(error.stdout).status, 'unknown'); }
    await sleep(250);
  }
  assert.fail('自然退出未被观察到');
});

test('升级 957789f 仍可查询并停止旧实例，全查保留不确定项', async t => {
  const root = fixture(t, 'web');
  const base = '957789f';
  const files = spawnSync('git', ['ls-tree', '-r', '--name-only', base, 'app-services-init'], { cwd: repo, encoding: 'utf8' });
  if (files.status !== 0) return t.skip('需要 957789f 历史');
  const old = fixture(t);
  for (const item of files.stdout.trimEnd().split(/\r?\n/)) {
    put(old, item, execFileSync('git', ['show', base + ':' + item], { cwd: repo, encoding: 'utf8' }));
  }
  put(root, 'package.json', { name: 'web', scripts: { dev: 'node app.cjs' } });
  put(root, 'app.cjs', "require('fs').writeFileSync('pid',String(process.pid));setInterval(()=>{},1000)");
  await initialize(root, path.join(old, 'app-services-init/scripts/init.mjs'));
  await command(root, 'start', 'web');
  assert.equal((await initialize(root)).status, 'updated');
  assert.equal((await initialize(root)).status, 'unchanged');
  const data = readJson(root, manifest);
  data.services.zz = data.services.web;
  put(root, manifest, data);
  if (win) {
    await assert.rejects(command(root, 'status'), e => {
      const [oldItem, next] = JSON.parse(e.stdout);
      return e.code === 1 && oldItem.status === 'unknown' && /旧实例.*下次主动/.test(oldItem.reason) && next.status === 'not_running';
    });
  } else assert.equal((await command(root, 'status', 'web')).status, 'running');
  assert.ok(alive(Number(read(root, 'pid'))));
  assert.equal((await command(root, 'stop', 'web')).status, 'stopped');
  await eventually(() => !alive(Number(read(root, 'pid'))));
});

test('Windows 全查 16 个停止实例只启动一次 PowerShell', { skip: !win && '需要 Windows' }, async t => {
  const root = fixture(t);
  put(root, 'package.json', { name: 'web', scripts: { dev: 'node app.cjs' } });
  await initialize(root);
  const data = readJson(root, manifest);
  const ids = Array.from({ length: 16 }, (_, i) => 'web-' + String(i).padStart(2, '0'));
  data.services = Object.fromEntries(ids.map(id => [id, data.services.web]));
  put(root, manifest, data);
  const probe = fixture(t);
  put(probe, 'count.cjs', [
    "const cp = require('node:child_process'), spawn = cp.spawn;",
    "cp.spawn = function(file, ...args) {",
    "  if (require('node:path').basename(file).toLowerCase() === 'powershell.exe') require('node:fs').appendFileSync(__dirname + '/calls', '1');",
    "  return spawn.call(this, file, ...args);",
    "};",
    "require('node:module').syncBuiltinESMExports();",
  ].join('\n'));
  const start = Date.now();
  const { stdout } = await exec(process.execPath, ['--require', path.join(probe, 'count.cjs'), path.join(root, skill, 'scripts/asm.mjs'), 'status']);
  assert.deepEqual(JSON.parse(stdout), ids.map(id => ({ id, status: 'not_running' })));
  assert.equal(read(probe, 'calls'), '1');
  t.diagnostic('16 项完整 CLI 查询耗时 ' + (Date.now() - start) + ' 毫秒');
  fs.unlinkSync(path.join(root, skill, 'scripts/windows-job.cs'));
  await assert.rejects(command(root, 'status', ids[0]), error => {
    const result = JSON.parse(error.stdout);
    return error.code === 1 && result.status === 'unknown' && /运行新版初始化器补齐助手/.test(result.reason);
  });
  assert.equal((await initialize(root)).status, 'updated');
  assert.deepEqual(await command(root, 'status', 'web'), { id: 'web', status: 'not_running' });

});

test('批量启动隔离无关坏 POM，保留 IDEA 同主类消歧', { skip: !hasJdk && '需要 JDK' }, async t => {
  const root = fixture(t);
  const mod = 'services/catalog';
  const src = mod + '/src/main/java/demo/Api.java';
  const pom = '<project><artifactId>catalog</artifactId></project>';
  put(root, mod + '/pom.xml', pom);
  put(root, src, javaSource);
  put(root, '.run/catalog.xml', '<component><configuration type="Application" name="catalog"><module name="catalog"/>' +
    '<option name="MAIN_CLASS_NAME" value="demo.Api"/><option name="VM_PARAMETERS" value="-Dsample=catalog"/></configuration></component>');
  put(root, 'worker/package.json', { name: 'worker', scripts: { dev: 'node app.cjs' } });
  put(root, 'worker/app.cjs', "require('fs').writeFileSync('pid',String(process.pid));setInterval(()=>{},1000)");
  await initialize(root);
  const classes = path.join(root, mod, 'target/classes');
  fs.mkdirSync(classes, { recursive: true });
  execFileSync(javac, ['-encoding', 'UTF-8', '-d', classes, path.join(root, src)]);
  execFileSync(jar, ['cfe', path.join(root, mod, 'target/catalog.jar'), 'demo.Api', '-C', classes, '.']);
  put(root, 'services/bad/pom.xml', '<not-a-project/>');
  const data = readJson(root, manifest);
  data.services['bad-java'] = { type: 'spring-boot', modulePath: 'services/bad', entry: { kind: 'boot-module', buildFile: 'pom.xml' } };
  put(root, manifest, data);
  await assert.rejects(initialize(root), e => e.code === 1);
  try {
    await assert.rejects(command(root, 'start', 'bad-java', 'catalog', 'worker'), e => {
      const [bad, catalog, worker] = JSON.parse(e.stdout);
      assert.match(bad.reason, /services\/bad\/pom\.xml/);
      assert.deepEqual(catalog, { id: 'catalog', status: 'started' });
      assert.deepEqual(worker, { id: 'worker', status: 'started' });
      return e.code === 1;
    });
    assert.ok(alive(Number(read(root, mod + '/observed').split(/\r?\n/)[0])));
    await eventually(() => fs.existsSync(path.join(root, 'worker/pid')));
    assert.ok(alive(Number(read(root, 'worker/pid'))));
  } finally { await command(root, 'stop', 'catalog', 'worker'); }
  put(root, 'other/catalog/pom.xml', pom);
  put(root, 'other/catalog/src/main/java/demo/Api.java', javaSource);
  await assert.rejects(command(root, 'resolve', 'catalog'), e => /已失效/.test(e.stderr));
});

test('补录未自动识别的包脚本，批量构建按顺序隔离失败且不重复', async t => {
  const root = fixture(t);
  const dir = 'apps/worker space';
  const worker = { type: 'node', modulePath: dir, entry: { kind: 'package-script', script: 'queue:run' } };
  put(root, dir + '/package.json', { scripts: { 'queue:run': 'node queue.cjs', build: 'node compile.cjs' } });
  put(root, dir + '/compile.cjs', "console.log('原生构建日志');require('fs').appendFileSync('compiled','1')");
  put(root, 'bad/package.json', { name: 'bad', scripts: { start: 'node app.cjs', build: 'node -e "process.exit(23)"' } });
  put(root, 'empty/package.json', { name: 'empty', scripts: { dev: 'node app.cjs' } });
  const { stdout } = await exec(process.execPath, [init, JSON.stringify({ projectRoot: root, skillDir: '.agents/skills', bindings: { worker } })]);
  assert.equal(JSON.parse(stdout).status, 'created');
  assert.equal((await initialize(root)).status, 'unchanged');
  assert.equal((await command(root, 'resolve', 'worker')).entry.script, 'queue:run');
  assert.ok((await command(root, 'list')).some(row => row.id === 'worker'));
  await assert.rejects(command(root, 'build'), e => /用法/.test(e.stderr));
  await assert.rejects(command(root, 'build', 'empty', 'bad', 'missing', 'worker', 'worker'), e => {
    const rows = JSON.parse(e.stdout);
    assert.deepEqual(rows.map(r => r.id), ['empty', 'bad', 'missing', 'worker']);
    assert.match(rows[0].reason, /scripts.build/);
    assert.match(rows[1].reason, /退出码 23/);
    assert.match(rows[2].reason, /未知/);
    assert.deepEqual(rows[3], { id: 'worker', status: 'built' });
    assert.match(e.stderr, /原生构建日志/);
    return e.code === 1;
  });
  assert.equal(read(root, dir + '/compiled'), '1');
});

test('选定 IDEA 的 Maven reactor 与 Gradle 包装器在含空格的模块路径构建', async t => {
  const root = fixture(t);
  const dir = 'suite/app one';
  put(root, 'pom.xml', '<project><packaging>pom</packaging><modules><module>suite/app one</module></modules></project>');
  put(root, dir + '/pom.xml', '<project><artifactId>api</artifactId></project>');
  put(root, dir + '/src/main/java/demo/Api.java', javaSource);
  put(root, '.run/api.xml', '<configuration type="Application" name="App"><option name="MAIN_CLASS_NAME" value="demo.Api"/></configuration>');
  const wrappers = win ? ['mvnw.cmd', 'gradlew.bat'] : ['mvnw', 'gradlew'];
  put(root, 'record.cjs', "require('fs').writeFileSync('args.json', JSON.stringify(process.argv.slice(2)))");
  for (const wrapper of wrappers) {
    const record = win ? '@node "%~dp0record.cjs" %*\r\n' : '#!/bin/sh\nexec node "$(dirname "$0")/record.cjs" "$@"\n';
    put(root, wrapper, record);
    fs.chmodSync(path.join(root, wrapper), 0o755);
  }
  await initialize(root);
  assert.equal(readJson(root, manifest).services.api.entry.kind, 'idea-run');
  assert.equal((await command(root, 'build', 'api')).status, 'built');
  assert.deepEqual(readJson(root, 'args.json'), ['-pl', './suite/app one', '-am', 'package']);
  if (win) {
    fs.unlinkSync(path.join(root, 'args.json'));
    fs.unlinkSync(path.join(root, skill, 'scripts/windows-job.cs'));
    await assert.rejects(command(root, 'build', 'api'), e => /unknown/.test(JSON.parse(e.stdout).reason));
    assert.ok(!fs.existsSync(path.join(root, 'args.json')));
    assert.equal((await initialize(root)).status, 'updated');
  }
  put(root, dir + '/build.gradle', 'plugins {}');
  await assert.rejects(command(root, 'build', 'api'), e => /唯一的构建文件/.test(e.stdout));
  fs.unlinkSync(path.join(root, dir, 'pom.xml'));
  assert.equal((await command(root, 'build', 'api')).status, 'built');
  assert.deepEqual(readJson(root, dir + '/args.json'), ['--init-script', path.join(root, skill, 'scripts/select-task.gradle'), 'bootJar']);
});

test('Node 模式只覆盖本次启动，保存默认与刷新共用锁，运行中的服务保持原进程', async t => {
  const root = fixture(t, 'web');
  const scripts = { start: 'node server.cjs', 'dev:local': 'node server.cjs', 'queue:run': 'node server.cjs' };
  put(root, 'web/package.json', { name: 'web', scripts });
  put(root, 'web/server.cjs', "require('fs').appendFileSync('runs',process.env.npm_lifecycle_event+'\\n');setInterval(()=>{},1000)");
  put(root, 'api/pom.xml', '<project><artifactId>api</artifactId></project>');
  put(root, 'api/src/main/java/demo/Api.java', javaSource);
  const prompt = await initialize(root);
  assert.equal(prompt.status, 'needs_input');
  assert.match(prompt.messages.join(' '), /默认启动脚本/);
  assert.ok(!prompt.messages.join(' ').includes('server.cjs'));
  const bindings = { web: { type: 'node', modulePath: 'web', entry: { kind: 'package-script', script: 'start' } } };
  const { stdout } = await exec(process.execPath, [init, JSON.stringify({ projectRoot: root, skillDir: '.agents/skills', bindings })]);
  assert.equal(JSON.parse(stdout).status, 'created');
  const data = readJson(root, manifest);
  data.services.api.jvmArgs = ['-Dname=保留'];
  put(root, manifest, data);
  const initial = read(root, manifest);
  assert.deepEqual(await command(root, 'mode', 'web'), { id: 'web', defaultScript: 'start', defaultValid: true, availableScripts: ['dev:local', 'start'] });
  for (const args of [['start', 'web', '--mode'], ['start', '--mode', 'dev:local'], ['start', 'web', '--mode', 'dev:local', 'web'],
    ['start', 'web', '--mdoe', 'dev:local'], ['start', 'web', '--mode', '--unknown'], ['start', 'web', '--mode', 'missing'], ['mode', 'web', 'constructor'], ['mode', 'api']]) {
    await assert.rejects(command(root, ...args), e => e.code === 1);
  }
  assert.equal((await command(root, 'status', 'web')).status, 'not_running');
  const lock = path.join(root, path.dirname(skill), '.app-services-init.lock');
  fs.mkdirSync(lock);
  try {
    await assert.rejects(command(root, 'mode', 'web', 'dev:local'), e => /重试/.test(e.stderr));
  } finally { fs.rmdirSync(lock); }
  assert.equal(read(root, manifest), initial);
  await assert.rejects(command(root, 'start', 'api', 'web', 'web', '--mode', 'queue:run'), e => {
    const [bad, web] = JSON.parse(e.stdout);
    assert.match(bad.reason, /Node.js/);
    assert.deepEqual(web, { id: 'web', status: 'started' });
    return e.code === 1;
  });
  await eventually(() => fs.existsSync(path.join(root, 'web/runs')));
  assert.equal(read(root, manifest), initial);
  assert.equal(read(root, 'web/runs'), 'queue:run\n');
  assert.equal((await command(root, 'mode', 'web', 'dev:local')).defaultScript, 'dev:local');
  assert.equal((await command(root, 'start', 'web', '--mode', 'start')).status, 'already_running');
  assert.equal((await initialize(root)).status, 'unchanged');
  assert.deepEqual(readJson(root, manifest).services.api, data.services.api);
  await command(root, 'stop', 'web');
  assert.equal((await command(root, 'start', 'web')).status, 'started');
  await eventually(() => read(root, 'web/runs') === 'queue:run\ndev:local\n');
  await command(root, 'stop', 'web');
  delete scripts['dev:local'];
  put(root, 'web/package.json', { name: 'web', scripts });
  assert.equal((await command(root, 'mode', 'web')).defaultValid, false);
  assert.equal((await command(root, 'mode', 'web', 'queue:run')).defaultValid, true);
  assert.equal((await initialize(root)).status, 'unchanged');
});

test('保留形似模式标志的服务键，误写批量选项不会部分启停', async t => {
  const root = fixture(t);
  const ids = ['--mode', '--mode=demo'];
  for (const [i, id] of ids.entries()) {
    put(root, i + '/package.json', { name: id, scripts: { start: 'node service.cjs', build: 'node -v' } });
    put(root, i + '/service.cjs', "require('fs').writeFileSync('pid',String(process.pid));setInterval(()=>{},1000)");
  }
  await initialize(root);
  for (const id of ids) assert.equal((await command(root, 'build', id)).status, 'built');
  try {
    assert.deepEqual(await command(root, 'start', '--mode', 'start', '--', ...ids), ids.map(id => ({ id, status: 'started' })));
    for (const i of [0, 1]) await eventually(() => fs.existsSync(path.join(root, String(i), 'pid')));
    const pids = [0, 1].map(i => Number(read(root, i + '/pid')));
    await assert.rejects(command(root, 'stop', ids[1], '--mdoe', 'start'), e => e.code === 1);
    assert.ok(pids.every(alive));
    fs.unlinkSync(path.join(root, manifest));
    for (const id of ids) assert.equal((await command(root, 'stop', id)).status, 'stopped');
    await eventually(() => pids.every(pid => !alive(pid)));
  } finally { await command(root, 'stop', '--', ...ids); }
});
