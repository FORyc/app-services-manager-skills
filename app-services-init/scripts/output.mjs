import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Diagnostic, inside, join, read, requireValue, stat } from '../runtime/files.mjs';

const home = fileURLToPath(new URL('../', import.meta.url));
const assets = ['files.mjs', 'discover.mjs', 'project.mjs', 'build.mjs', 'select-task.gradle', 'lifecycle.mjs', 'jar.mjs', 'posix.mjs', 'worker.mjs', 'windows.mjs', 'windows-job.cs', 'vendor/sax.cjs', 'vendor/LICENSE.md'];
const marker = '<!-- app-services-init:v1 ';
const end = '<!-- /app-services-init -->';
export const lf = text => text.replaceAll('\r\n', '\n');
const hash = text => createHash('sha256').update(lf(text)).digest('hex');

// 已交付生成物的 LF 摘要，只允许原版配套文件自动升级。
const previous = [
  ['scripts/project.mjs', '353adae618ce1777b161aae33b26451a8adf72cf4d1c6feee7ad4a5c2684e2ab'],
  ['scripts/discover.mjs', '4313af4f11cf856d3e9da2b9a2fc9e7197fd19c3bab4ffa881ba501c5bf9ebd7'],
  ['scripts/lifecycle.mjs', '153ecf34380dae3187be32316a0fe7128f1a62cf997315d5b18e909154188394'],
  ['scripts/project.mjs', '978ba06920ec0020aa630a09d6fbba033351f9ed260e01ebcfdef615ea5a5fb3'],
  ['scripts/discover.mjs', 'd4f93cc29d51d96cecd2ca42f18b2bbc7001bc0e6349fc3675a555d8ad273a0d'],
  ['scripts/windows-job.cs', 'c6d7ba2a4d74ba004c2e4bf05951d5949ba64f464d67c9ac234d63b084313e16'],
  ['scripts/project.mjs', 'd4e5c626728a73c3a846e0663eac90f0b6078056b2b411e5e8bda241a669287a'],
  ['scripts/discover.mjs', '4a1e3397f3e2b98a56b2ef055cf85d2b37f7e45d35bdf6a5c2211be9302f53cd'],
  ['scripts/lifecycle.mjs', '4ce097787394ddd7c702d125ff1a16c6719107b1dfd907db494ad1b3afa148d8'],
  ['scripts/posix.mjs', '3cee3c9e438e912b02305df6cbf06241fc5deca80416b9629ca6b03cefd577e1'],
  ['scripts/windows-job.cs', '88072076fd63a4fdef63bd91db9a702a88275b2350ef5762f98e852a59bc44f4'],
  ['scripts/windows.mjs', '3d017ed7644d3a144641c8c7ad48280639b34929cba8bdf894c20508dac4b500'],
];
export const canUpgrade = (name, content) => {
  const digest = hash(content);
  return previous.some(([file, known]) => file === name && digest === known);
};

function section(skill, services) {
  const command = "node '" + skill.replaceAll("'", "'\\''") + "/scripts/asm.mjs'";
  const types = new Set(Object.values(services).map(s => s.type));
  const lines = ['# 本项目服务', '', '收到“编译 worker”或“把 apps/worker 加进来并编译”时，先按服务名查 services.json 的键，或按项目相对目录查 modulePath。唯一命中就复用实际服务键，保留入口和 jvmArgs。', '',
    '新项先读目标包的脚本正文或模块的 Spring Boot 启动类、共享 IDEA 配置。只给目录时，按项目命名约定用原生包名或模块名取键。入口明确时替用户按 references/services.schema.json 只新增 services 下的一项，用新增的键运行 resolve 核验。用户点名的非常规脚本在包中确实存在时，采用该脚本。勿把 build/test/lint 等维护脚本当作默认启动入口。', '',
    '若 resolve 失败，重读清单，只撤回自己刚新增且仍未被他人改动的那一项，保留其余内容并报告原因。若仅编译失败，保留已验证的绑定。', '',
    '有多个候选、缺少关键信息或发生冲突时，简短列出候选或缺项，等确认再操作。已登记或补录核验通过后，按编译请求直接运行 build，只传目标的实际服务键，完成后报告构建结果。', '',
    '~~~sh', command + ' list', command + ' status', command + ' status "服务键"', command + ' resolve "服务键"', command + ' build "服务键"', command + ' start "服务键"', command + ' stop "服务键"', '~~~', ''];
  if (types.has('spring-boot')) lines.push('Spring Boot 解析构建模块或共享 IDEA 配置。services.json 的 jvmArgs 逐项追加到源参数之后。',
    'Java 启动需要主类匹配的可执行 JAR。');
  if (types.has('node')) lines.push('Node.js 从当前包解析脚本正文及包管理器。');
  lines.push('build 执行包的 build 脚本、Maven package 或 Gradle bootJar。构建日志写入标准错误。',
    'Maven 构建前须确认 IDE 和外部启动的本项目 Java 服务已停止。自动检查只覆盖当前清单中的受管 Java 服务。', 'status 单查不依赖清单，全查按清单服务键排序。running 仅表示受管实例存活。unknown 带原因，退出码为 1。',
    'build、start 和 stop 至少指定一项，可连续给出多个服务键。按首次出现顺序执行，某项失败仍返回完整数组，退出码为 1。',
    '启停按工作树和服务键隔离。started 表示启动进程度过观察期，业务就绪需另行确认。',
    'stop 可在清单或入口失效后停止受管进程树。解析结果可能包含本机参数。');
  const body = lines.join('\n') + '\n';
  return marker + hash(body) + ' -->\n' + body + end;
}

export function managedDoc(existing, skill, services) {
  const block = section(skill, services);
  const description = '按服务名或项目相对目录补录服务，并按请求编译目标服务。支持列出、解析、查询状态和启停。';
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
    /^(---\r?\nname: app-services\r?\ndescription: )(?:列出当前工作树服务，解析选定服务的入口和参数。|列出和解析当前工作树服务，(?:构建、)?启动或停止指定服务。)(?=\r?\n---)/,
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
