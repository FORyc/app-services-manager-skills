import fs from 'node:fs';
import path from 'node:path';
import { fork } from 'node:child_process';
import { selectJar } from './jar.mjs';
import { windowsStatuses } from './windows.mjs';
import { posixControl, posixStatus } from './posix.mjs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Diagnostic, inside, join, label, requireValue, stat } from './files.mjs';

export function executable(name, extensions) {
  for (const dir of (process.env.PATH ?? '').split(path.delimiter)) {
    const base = dir.replace(/^"|"$/g, '');
    if (!path.isAbsolute(base)) continue;
    for (const ext of extensions) {
      const file = path.join(base, name + ext);
      if (fs.statSync(file, { throwIfNoEntry: false })?.isFile()) {
        try { fs.accessSync(file, fs.constants.X_OK); return file; } catch { continue; }
      }
    }
  }
  throw new Diagnostic('找不到 ' + name + '，请安装项目指定的工具并加入 PATH 后重试。');
}

function launch(root, service) {
  const { type, modulePath, entry } = service;
  const cwd = inside(root, modulePath);
  if (type === 'node') {
    const win = process.platform === 'win32';
    const manager = executable(service.packageManager, win ? ['.exe', '.cmd', '.bat'] : ['']);
    if (!win || manager.toLowerCase().endsWith('.exe')) return { cwd, exe: manager, args: ['run', entry.script] };
    requireValue(/^[\p{L}\p{M}\p{N} _:@./-]+$/u.test(entry.script) && !/[%!"\r\n]/.test(manager),
      '批处理包装器需要普通脚本名和路径，请使用简单的 package.json 脚本别名。');
    return { cwd, exe: path.join(process.env.SystemRoot, 'System32', 'cmd.exe'), batch: manager, script: entry.script };
  }

  const buildFiles = entry.kind === 'boot-module' ? [entry.buildFile] :
    ['pom.xml', 'build.gradle', 'build.gradle.kts'].filter(f => stat(inside(root, join(modulePath, f)))?.isFile());
  const jars = [];
  for (const folder of new Set(buildFiles.map(f => f === 'pom.xml' ? 'target' : 'build/libs'))) {
    const directory = join(modulePath, folder);
    const local = inside(root, directory);
    if (!stat(local)?.isDirectory()) continue;
    for (const file of fs.readdirSync(local)) {
      if (!file.toLowerCase().endsWith('.jar')) continue;
      const jar = inside(root, join(directory, file));
      if (stat(jar)?.isFile()) jars.push(jar);
    }
  }
  const instructions = [];
  if (buildFiles.includes('pom.xml')) instructions.push('先确认本项目没有运行中的 Java 服务，再为所选模块执行 mvnw package 或 mvn package');
  if (buildFiles.some(f => f.startsWith('build.gradle'))) instructions.push('为所选模块执行 gradlew bootJar');
  const buildHint = instructions.join('；') + '，再重试 start。';
  requireValue(jars.length, '没有找到模块的可执行 JAR。' + buildHint);
  const suffix = process.platform === 'win32' ? '.exe' : '';
  const settings = service.launchSettings ?? {};
  const home = settings.jdkHome ?? process.env.JAVA_HOME;
  const jdk = name => {
    if (!home) return executable(name, [suffix]);
    const file = path.join(home, 'bin', name + suffix);
    try {
      if (!fs.statSync(file).isFile()) throw new Error();
      fs.accessSync(file, fs.constants.X_OK);
    } catch {
      const setting = settings.jdkHome ? '共享 IDEA 的替代 JDK 目录' : 'JAVA_HOME';
      throw new Diagnostic(setting + ' 中无法执行 bin/' + name + suffix + '，请检查目录、执行权限和 JDK 是否完整。');
    }
    return file;
  };
  const exe = jdk('java');
  validateJvmArgs(service.jvmArgs);
  const jar = selectJar(jdk('jar'), jars, service.mainClass, buildHint);
  return { exe, args: [...service.jvmArgs, '-jar', jar, ...(settings.programArgs ?? [])], cwd: settings.cwd ?? cwd,
    envNames: Object.keys(settings.env ?? {}), envValues: Object.values(settings.env ?? {}) };
}

function validateJvmArgs(args) {
  const paired = new Set(['--add-opens', '--add-exports', '--add-reads', '--add-modules', '--limit-modules',
    '--module-path', '-p', '--upgrade-module-path', '--patch-module', '--enable-native-access', '-cp', '-classpath', '--class-path']);
  const message = 'JVM 选项格式无效或尝试替换应用入口。双元素选项须紧跟独立值。';
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    requireValue(arg.startsWith('-') && !arg.includes('\0') && !/^(?:-jar|-m|--module|--source)(?:=|$)|^--?$/.test(arg), message);
    if (paired.has(arg)) {
      const value = args[++i];
      requireValue(value && !/^[-@]/.test(value) && !value.includes('\0'), message);
    }
  }
}

function startWorker(request) {
  return new Promise((resolve, reject) => {
    const child = fork(new URL('./worker.mjs', import.meta.url), [], {
      detached: true, windowsHide: true, stdio: ['ignore', 'ignore', 'ignore', 'ipc'], execArgv: [],
    });
    const timer = setTimeout(() => {
      child.kill();
      reject(new Diagnostic('本机管理器未在期限内确认，请重试 stop。'));
    }, 50000);
    child.once('error', () => { clearTimeout(timer); reject(new Diagnostic('无法创建本机管理进程。')); });
    child.once('disconnect', () => { clearTimeout(timer); reject(new Diagnostic('本机管理器在确认前退出。')); });
    child.once('message', result => {
      clearTimeout(timer);
      child.unref();
      if (result.error) reject(new Diagnostic(result.error));
      else resolve(result.status);
    });
    child.send(request);
  });
}

function requestFor(realRoot, action, id) {
  const key = createHash('sha256').update(realRoot + '\0' + id).digest('hex');
  return { action, key, exe: '', args: [], envNames: [], envValues: [],
    helper: fileURLToPath(new URL('./windows-job.cs', import.meta.url)) };
}

function unknown(error) {
  let reason = '本机状态查询失败，请检查实例记录及控制端点。';
  if (error instanceof Diagnostic) reason = error.message;
  else if (['EACCES', 'EPERM'].includes(error.code)) reason = '当前用户无权读取实例凭据或访问控制端点。';
  return { status: 'unknown', reason };
}

export async function serviceStatuses(root, ids) {
  const rows = ids.map(id => label(id) ? { id } : { id, status: 'unknown', reason: '服务键格式无效。' });
  const pending = rows.filter(row => !row.status);
  if (!pending.length) return rows;
  try {
    const realRoot = fs.realpathSync.native(path.resolve(root));
    const requests = pending.map(row => requestFor(realRoot, 'status', row.id));
    if (process.platform === 'win32') {
      const results = await windowsStatuses({ ...requests[0], keys: requests.map(r => r.key) });
      pending.forEach((row, index) => Object.assign(row, results[index]));
    } else {
      for (const [index, row] of pending.entries()) {
        try { row.status = await posixStatus(requests[index]); }
        catch (error) { Object.assign(row, unknown(error)); }
      }
    }
  } catch (error) {
    for (const row of pending) Object.assign(row, unknown(error));
  }
  return rows;
}

export async function control(root, action, id, service) {
  requireValue(action === 'start' || action === 'stop', '未知的启停操作。');
  const realRoot = fs.realpathSync.native(path.resolve(root));
  const request = requestFor(realRoot, action, id);
  if (action === 'start') Object.assign(request, launch(realRoot, service));
  const status = process.platform === 'win32' ? await startWorker(request) : await posixControl(request, startWorker);
  return { id, status };
}
