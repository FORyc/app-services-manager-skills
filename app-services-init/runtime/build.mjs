import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { xml } from './discover.mjs';
import { Diagnostic, inside, join, read, requireValue, stat } from './files.mjs';
import { executable, serviceStatuses } from './lifecycle.mjs';

const win = process.platform === 'win32';
const extensions = win ? ['.exe', '.cmd', '.bat'] : [''];

function* ancestors(dir) {
  for (;;) {
    yield dir;
    if (dir === '.') return;
    dir = path.posix.dirname(dir);
  }
}

function tool(root, modulePath, name, wrapper) {
  for (const dir of ancestors(modulePath)) {
    const file = inside(root, join(dir, wrapper));
    if (!stat(file)) continue;
    requireValue(stat(file).isFile(), '构建包装器必须是普通文件：' + wrapper);
    return file;
  }
  return executable(name, extensions);
}

// 只沿显式 modules 声明向上找到所属 reactor，避免把独立的嵌套项目当成子模块。
function reactor(root, modulePath) {
  let selected = modulePath;
  for (const dir of ancestors(modulePath)) {
    if (dir === modulePath) continue;
    const file = join(dir, 'pom.xml');
    const source = read(root, file);
    if (!source) continue;
    const modules = xml(source, file).children.find(n => n.name === 'modules');
    if (modules?.children.some(n => n.name === 'module' &&
      join(dir, n.text.trim().replaceAll('\\', '/')).replace(/\/pom\.xml$/, '').replace(/\/$/, '') === selected)) selected = dir;
  }
  return selected;
}

function execute(exe, args, cwd, env = process.env) {
  const options = { cwd, env, stdio: ['ignore', 2, 2], windowsHide: true };
  if (win && /\.(cmd|bat)$/i.test(exe)) {
    const words = [exe, ...args];
    requireValue(words.every(w => !/["%!\r\n]/.test(w)), 'Windows 批处理构建路径不能包含引号、百分号、感叹号或换行。');
    const line = words.map(word => '"' + word + '"').join(' ');
    args = ['/d', '/v:off', '/s', '/c', '"' + line + '"'];
    exe = path.join(process.env.SystemRoot, 'System32/cmd.exe');
    options.windowsVerbatimArguments = true;
  }
  const result = spawnSync(exe, args, options);
  if (result.error) throw new Diagnostic('无法运行构建工具，请检查工具路径、包装器的执行权限和解释器。');
  requireValue(result.status === 0, '原生构建失败（' + (result.signal || '退出码 ' + result.status) + '），请检查标准错误中的构建日志。');
}

export async function buildService(root, id, service, services) {
  const { type, modulePath, entry } = service;
  const cwd = inside(root, modulePath);
  if (type === 'node') {
    execute(executable(service.packageManager, extensions), ['run', 'build'], cwd);
  } else {
    const files = entry.kind === 'boot-module' ? [entry.buildFile] :
      ['pom.xml', 'build.gradle', 'build.gradle.kts'].filter(name => stat(inside(root, join(modulePath, name)))?.isFile());
    requireValue(files.length === 1, 'IDEA 入口无法确定唯一的构建文件，请在清单中选择 boot-module 和 buildFile。');
    if (files[0] === 'pom.xml') {
      const ids = Object.keys(services).filter(key => services[key]?.type !== 'node');
      const states = await serviceStatuses(root, ids);
      const blocked = states.filter(row => row.status !== 'not_running');
      requireValue(!blocked.length, '已静态核对所选 POM、模块和启动类。未执行 Maven：' +
        blocked.map(r => r.id + ' ' + r.status + (r.reason ? '（' + r.reason + '）' : '')).join('、') +
        '。请核实状态，停止运行的相关 Java 服务后重试，并在构建后手动重启。');
      const base = reactor(root, modulePath);
      const args = [];
      if (base !== modulePath) {
        const target = path.posix.relative(base, modulePath);
        requireValue(!target.includes(','), 'Maven -pl 不支持模块路径中的逗号，请调整模块目录。');
        args.push('-pl', './' + target, '-am');
      }
      execute(tool(root, modulePath, 'mvn', win ? 'mvnw.cmd' : 'mvnw'), [...args, 'package'], inside(root, base));
    } else {
      const init = fileURLToPath(new URL('./select-task.gradle', import.meta.url));
      execute(tool(root, modulePath, 'gradle', win ? 'gradlew.bat' : 'gradlew'),
        ['--init-script', init, 'bootJar'], cwd, { ...process.env, ASM_BUILD_FILE: inside(root, join(modulePath, files[0])) });
    }
  }
  return { id, status: 'built' };
}
