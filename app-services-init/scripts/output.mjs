import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Diagnostic, inside, join, read, requireValue, stat } from '../runtime/files.mjs';

const home = fileURLToPath(new URL('../', import.meta.url));
const assets = ['files.mjs', 'discover.mjs', 'project.mjs', 'manifest.mjs', 'build.mjs', 'select-task.gradle', 'lifecycle.mjs', 'jar.mjs', 'posix.mjs', 'worker.mjs', 'windows.mjs', 'windows-job.cs', 'vendor/sax.cjs', 'vendor/LICENSE.md'];
const marker = '<!-- app-services-init:v1 ';
const end = '<!-- /app-services-init -->';
export const lf = text => text.replaceAll('\r\n', '\n');
const hash = text => createHash('sha256').update(lf(text)).digest('hex');

// 已交付生成物的 LF 摘要，只允许原版配套文件自动升级。
const previous = [
  ['scripts/lifecycle.mjs', 'dc4c532b0e1a923f21226216bfb9f4031a9a56ccef9d4b8aa99a86f55f9426be'],
  ['scripts/discover.mjs', 'e10fa5c0e4e72bf2aee0731ef40c46e65f83b14ef69a2de321465d42499472a1'],
  ['scripts/project.mjs', '3a4381d31a580fe3e5a32af28455da7307fcfbe35e216770ba01d5ef390eb079'],
  ['scripts/discover.mjs', 'ef58eb95aa0415b35cba9f22c411f8aa3805bd97e6a22906e49d68ebac1c42d4'],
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

// 只升级已发布的标准描述，保留团队自定义的前言。
const previousDescriptions = new Set([
  '列出当前工作树服务，解析选定服务的入口和参数。',
  '列出和解析当前工作树服务，启动或停止指定服务。',
  '列出和解析当前工作树服务，构建、启动或停止指定服务。',
  '按服务名或项目相对目录补录服务，并按请求编译目标服务。支持列出、解析、查询状态和启停。',
]);

function renderDoc(skill, services) {
  const file = 'templates/app-services.md';
  const source = read(home, file);
  const invalid = '项目 Skill 模板缺失或格式无效，请检查 ' + file + '。';
  requireValue(source, invalid);
  const template = lf(source);
  const header = marker + '{{digest}} -->\n';
  const [prefix, region, extra] = template.split(header);
  const [body, suffix, duplicate] = (region ?? '').split(end);
  const description = /^---\nname: app-services\ndescription: ([^\n]+)\n---\n/.exec(prefix)?.[1];
  requireValue(description && extra === undefined && suffix !== undefined && duplicate === undefined &&
    template.indexOf(marker) === template.lastIndexOf(marker) && !prefix.includes(end) &&
    body.includes('{{command}}') && body.endsWith('\n'), invalid);

  const types = new Set(Object.values(services).map(service => service.type));
  const seen = new Set();
  const conditional = /^<!-- if:(spring-boot|node) -->\n([\s\S]+?)^<!-- \/if:\1 -->\n/gm;
  const content = body.replace(conditional, (_, type, lines) => {
    requireValue(!seen.has(type) && !/<!-- \/?if:/.test(lines), invalid);
    seen.add(type);
    return types.has(type) ? lines : '';
  });
  requireValue(seen.size === 2 && !/<!-- \/?if:/.test(content) &&
    !/\{\{[\w-]+\}\}/.test(prefix + body.replaceAll('{{command}}', '') + suffix), invalid);
  const command = "node '" + skill.replaceAll("'", "'\\''") + "/scripts/asm.mjs'";
  const rendered = content.replaceAll('{{command}}', () => command);
  const block = marker + hash(rendered) + ' -->\n' + rendered + end;
  return { block, description, doc: prefix + block + suffix };
}

export function managedDoc(existing, skill, services) {
  const { block, description, doc } = renderDoc(skill, services);
  if (existing === undefined) return doc;
  const start = existing.indexOf(marker);
  const header = /^<!-- app-services-init:v1 ([a-f0-9]{64}) -->\r?\n/.exec(existing.slice(start));
  const bodyStart = start + (header?.[0].length ?? 0);
  const stop = existing.indexOf(end, bodyStart);
  const valid = start >= 0 && header && stop > bodyStart && existing.indexOf(marker, start + 1) < 0 &&
    existing.indexOf(end, stop + 1) < 0 && header[1] === hash(existing.slice(bodyStart, stop));
  requireValue(valid, '同名 Skill 或生成段已人工修改，请先移走同名目录，或恢复生成段并把团队说明放在标记外。', 'needs_input');
  const prefix = existing.slice(0, start).replace(
    /^(---\r?\nname: app-services\r?\ndescription: )([^\r\n]+)(?=\r?\n---)/,
    (line, key, value) => previousDescriptions.has(value) ? key + description : line);
  const current = existing.slice(start, stop + end.length);
  return prefix + (lf(current) === block ? current : block) + existing.slice(stop + end.length);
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
