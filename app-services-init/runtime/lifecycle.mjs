import fs from 'node:fs';
import path from 'node:path';
import { fork } from 'node:child_process';
import { selectJar } from './jar.mjs';
import { posixControl } from './posix.mjs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Diagnostic, inside, join, requireValue, stat } from './files.mjs';

function executable(name, extensions) {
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
  const jdk = name => {
    if (!process.env.JAVA_HOME) return executable(name, [suffix]);
    const file = path.join(process.env.JAVA_HOME, 'bin', name + suffix);
    requireValue(fs.statSync(file, { throwIfNoEntry: false })?.isFile(), 'JAVA_HOME 中缺少 ' + name + '，请设置完整 JDK。');
    return file;
  };
  const exe = jdk('java');
  validateJvmArgs(service.jvmArgs);
  const jar = selectJar(jdk('jar'), jars, service.mainClass, buildHint);
  const settings = service.launchSettings ?? {};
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

export async function control(root, action, id, service) {
  const realRoot = fs.realpathSync.native(path.resolve(root));
  const key = createHash('sha256').update(realRoot + '\0' + id).digest('hex');
  const request = { action, key, exe: '', args: [], envNames: [], envValues: [],
    helper: fileURLToPath(new URL('./windows-job.cs', import.meta.url)) };
  if (action === 'start') Object.assign(request, launch(realRoot, service));
  const status = process.platform === 'win32' ? await startWorker(request) : await posixControl(request, startWorker);
  return { id, status };
}
