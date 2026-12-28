import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { requireValue } from './files.mjs';

// 使用同一 JDK 的 jar 工具；只在私有临时目录提取清单，业务类和依赖始终留在原包。
export function selectJar(tool, files, main, hint) {
  const matches = [];
  const clazz = main.replaceAll('.', '/') + '.class';
  for (const file of files) {
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'asm-jar-'));
    try {
      const inspect = args => {
        const proc = spawnSync(tool, ['-J-Dfile.encoding=UTF-8', ...args], {
          cwd: temp, encoding: 'utf8', windowsHide: true, maxBuffer: 32 * 1024 * 1024, timeout: 30000,
        });
        requireValue(proc.status === 0, '读取模块 JAR 失败，请检查 JDK 的 jar 工具与构建产物。');
        return proc.stdout;
      };
      const names = new Set(inspect(['tf', file]).split(/\r?\n/));
      if (!names.has('META-INF/MANIFEST.MF')) continue;
      inspect(['xf', file, 'META-INF/MANIFEST.MF']);
      const manifest = fs.readFileSync(path.join(temp, 'META-INF/MANIFEST.MF'), 'utf8')
        .replaceAll('\r\n', '\n').replaceAll('\n ', '').split('\n\n')[0];
      const attributes = new Map(manifest.split('\n').map(line => {
        const i = line.indexOf(': ');
        return [line.slice(0, i).toLowerCase(), line.slice(i + 2)];
      }));
      const launcher = attributes.get('main-class') ?? '';
      const boot = /^org\.springframework\.boot\.loader\.(?:launch\.)?(?:JarLauncher|PropertiesLauncher)$/.test(launcher);
      const correct = boot ? attributes.get('start-class') === main && names.has('BOOT-INF/classes/' + clazz) &&
        names.has(launcher.replaceAll('.', '/') + '.class') : launcher === main && names.has(clazz);
      if (correct) matches.push(file);
    } finally {
      fs.rmSync(temp, { recursive: true, force: true });
    }
  }
  requireValue(matches.length, '没有与选定主类匹配的可执行 JAR。' + hint);
  requireValue(matches.length === 1, '多个可执行 JAR 与选定主类匹配，请移走过期版本后重试。');
  return matches[0];
}
