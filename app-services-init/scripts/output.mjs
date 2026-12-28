import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Diagnostic, inside, join, read, requireValue, stat } from '../runtime/files.mjs';

const home = fileURLToPath(new URL('../', import.meta.url));
const assets = ['files.mjs', 'discover.mjs', 'project.mjs', 'lifecycle.mjs', 'jar.mjs', 'posix.mjs', 'worker.mjs', 'windows.mjs', 'windows-job.cs', 'vendor/sax.cjs', 'vendor/LICENSE.md'];
const marker = '<!-- app-services-init:v1 ';
const end = '<!-- /app-services-init -->';
export const lf = text => text.replaceAll('\r\n', '\n');
const hash = text => createHash('sha256').update(lf(text)).digest('hex');

// 已交付生成物的 LF 摘要，只允许原版配套文件自动升级。
const previous = new Map([
  ['scripts/project.mjs', '978ba06920ec0020aa630a09d6fbba033351f9ed260e01ebcfdef615ea5a5fb3'],
  ['scripts/discover.mjs', 'd4f93cc29d51d96cecd2ca42f18b2bbc7001bc0e6349fc3675a555d8ad273a0d'],
  ['scripts/windows-job.cs', 'c6d7ba2a4d74ba004c2e4bf05951d5949ba64f464d67c9ac234d63b084313e16'],
]);
export const canUpgrade = (name, content) => previous.has(name) && previous.get(name) === hash(content);

function section(skill, services) {
  const command = "node '" + skill.replaceAll("'", "'\\''") + "/scripts/asm.mjs'";
  const types = new Set(Object.values(services).map(s => s.type));
  const lines = ['# 本项目服务', '', '在仓库根目录列出服务，或按服务键解析、启动和停止。将“服务键”替换为列表中的名称。', '',
    '~~~sh', command + ' list', command + ' resolve "服务键"', command + ' start "服务键"', command + ' stop "服务键"', '~~~', ''];
  if (types.has('spring-boot')) lines.push('Spring Boot 解析构建模块或共享 IDEA 配置。services.json 的 jvmArgs 逐项追加到源参数之后。',
    'Java 需要已构建且主类匹配的可执行 JAR；Maven 构建前先确认项目没有运行中的 Java 服务。');
  if (types.has('node')) lines.push('Node.js 从当前包解析脚本正文及包管理器。');
  lines.push('启停按工作树和服务键隔离。started 表示启动进程度过观察期，业务就绪需另行确认。',
    'stop 可在清单或入口失效后停止受管进程树。解析结果可能包含本机参数。');
  const body = lines.join('\n') + '\n';
  return marker + hash(body) + ' -->\n' + body + end;
}

export function managedDoc(existing, skill, services) {
  const block = section(skill, services);
  const description = '列出和解析当前工作树服务，启动或停止指定服务。';
  if (existing === undefined) return '---\nname: app-services\ndescription: ' + description + '\n---\n\n' +
    block + '\n\n<!-- 可在此补充团队说明。 -->\n';
  const start = existing.indexOf(marker);
  const header = /^<!-- app-services-init:v1 ([a-f0-9]{64}) -->\r?\n/.exec(existing.slice(start));
  const bodyStart = start + (header?.[0].length ?? 0);
  const stop = existing.indexOf(end, bodyStart);
  const valid = start >= 0 && header && stop > bodyStart && existing.indexOf(marker, start + 1) < 0 &&
    existing.indexOf(end, stop + 1) < 0 && header[1] === hash(existing.slice(bodyStart, stop));
  requireValue(valid, '同名 Skill 或生成段已人工修改，请先移走同名目录，或恢复生成段并把团队说明放在标记外。', 'needs_input');
  if (lf(existing.slice(start, stop + end.length)) === block) return existing;
  const prefix = existing.slice(0, start).replace(
    /^(---\r?\nname: app-services\r?\ndescription: )列出当前工作树服务，解析选定服务的入口和参数。(?=\r?\n---)/,
    '$1' + description);
  return prefix + block + existing.slice(stop + end.length);
}

export function outputs(skill, doc, manifest) {
  const files = new Map([['SKILL.md', doc], ['services.json', manifest]]);
  const climb = '../'.repeat(skill.split('/').length + 1);
  const script = [
    "import { fileURLToPath } from 'node:url';",
    "import { runProject } from './project.mjs';",
    'const root = fileURLToPath(new URL(' + JSON.stringify(climb) + ', import.meta.url));',
    'runProject(root, ' + JSON.stringify(skill) + ', process.argv.slice(2));', '',
  ].join('\n');
  files.set('scripts/asm.mjs', script);
  for (const name of assets) files.set('scripts/' + name, lf(read(home, 'runtime/' + name)));
  const schema = 'references/services.schema.json';
  files.set(schema, lf(read(home, schema)));
  return files;
}

// 创建时发布完整目录。刷新只替换变化的文件，失败时按相反顺序恢复原件。
export function publish(root, skill, edits, created) {
  const parent = path.dirname(inside(root, skill));
  const stage = fs.mkdtempSync(path.join(parent, '.app-services-stage-'));
  const fresh = path.join(stage, 'new');
  const completed = [];
  let cleanup = true;
  try {
    for (const [name, data] of edits) {
      const temp = path.join(fresh, name);
      fs.mkdirSync(path.dirname(temp), { recursive: true });
      fs.writeFileSync(temp, data, { flag: 'wx' });
    }
    if (created) {
      fs.renameSync(fresh, inside(root, skill));
      return;
    }
    for (const [name] of edits) {
      const dest = inside(root, join(skill, name));
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      const backup = path.join(stage, 'backup', name);
      const existed = stat(dest);
      if (existed) {
        fs.mkdirSync(path.dirname(backup), { recursive: true });
        fs.copyFileSync(dest, backup, fs.constants.COPYFILE_EXCL);
      }
      fs.renameSync(path.join(fresh, name), dest);
      completed.push({ dest, backup, existed });
    }
  } catch (cause) {
    try {
      for (const { dest, backup, existed } of completed.reverse()) {
        if (existed) fs.renameSync(backup, dest);
        else fs.unlinkSync(dest);
      }
    } catch {
      cleanup = false;
      throw new Diagnostic('恢复文件失败，原件已保存在技能父目录的 ' + path.basename(stage) + '。');
    }
    throw cause;
  } finally {
    if (cleanup) fs.rmSync(stage, { recursive: true, force: true });
  }
}
