import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { describe, it } from 'node:test';
import Ajv2020 from 'ajv/dist/2020.js';
import { parse } from 'yaml';

const root = new URL('../', import.meta.url);
const skill = 'app-services-init/SKILL.md';
const references = 'app-services-init/references/';
const read = path => readFileSync(new URL(path, root));
const json = name => JSON.parse(read(references + name));
const init = json('init.schema.json');
const mixed = json('services.example.json');
const ajv = new Ajv2020();
ajv.addSchema(init, 'init');

function cases(title, validate, positive, negative) {
  describe(title, () => {
    for (const [expected, rows] of [[true, positive], [false, negative]]) {
      for (const [name, input] of rows) {
        it(`${expected ? '正例' : '反例'} · ${name}`, () => {
          assert.equal(validate(input), expected, ajv.errorsText(validate.errors));
        });
      }
    }
  });
}

const { api, web } = mixed.services;
const manifest = services => ({ schemaVersion: 1, services });
const nodeAt = modulePath => manifest({ web: { ...web, modulePath } });
const springEntry = entry => manifest({ api: { ...api, entry } });
const nodeEntry = entry => manifest({ web: { ...web, entry } });
const idea = { kind: 'idea-run', file: '.run/Api.run.xml', name: 'Api Dev' };
const config = { kind: 'asm-config', file: '.app-services-mcp.yaml', name: 'api' };

cases('服务清单', ajv.compile(json('services.schema.json')), [
  ['混合项目', mixed],
  ['根目录 Node.js 服务', nodeAt('.')],
  ['带作用域的服务名与含空格的路径', manifest({ '@team/web': { ...web, modulePath: 'apps/web ui' } })],
  ['共享 IDEA 配置', springEntry(idea)],
  ['Gradle 模块', springEntry({ kind: 'boot-module', buildFile: 'build.gradle.kts' })],
  ['Java 可省略附加参数', manifest({ api: { type: api.type, modulePath: api.modulePath, entry: api.entry } })],
  ['Java 附加参数保留空格、重复', manifest({ api: { ...api, jvmArgs: ['-Da=x y', '-ea', '-ea'] } })],
], [
  ['版本 2', { ...mixed, schemaVersion: 2 }],
  ['字符串版本', { ...mixed, schemaVersion: '1' }],
  ['空服务映射', manifest({})],
  ['不支持的服务类型', manifest({ api: { ...api, type: 'other' } })],
  ['服务中保存环境值', manifest({ web: { ...web, env: { MODE: 'dev' } } })],
  ['入口中保存命令正文', nodeEntry({ ...web.entry, command: 'npm run dev' })],
  ['Spring Boot 使用包脚本', springEntry(web.entry)],
  ['Node.js 使用构建模块入口', nodeEntry(api.entry)],
  ['绝对路径', nodeAt('/apps/web')],
  ['盘符', nodeAt('C:/apps/web')],
  ['反斜线', nodeAt('apps\\web')],
  ['上级目录段', nodeAt('apps/../web')],
  ['空路径段', nodeAt('apps//web')],
  ['启动类名含斜线', springEntry({ ...api.entry, mainClass: 'org/example/Api' })],
  ['私有 IDEA 配置', springEntry({ ...idea, file: '.idea/workspace.xml' })],
  ['缺少 IDEA 配置名', springEntry({ kind: idea.kind, file: idea.file })],
  ['已撤出的入口', springEntry(config)],
  ['Node.js 不接受 JVM 参数', manifest({ web: { ...web, jvmArgs: [] } })],
  ['Java 参数必须逐项为字符串', manifest({ api: { ...api, jvmArgs: [1] } })],
  ['空白脚本名', nodeEntry({ ...web.entry, script: ' ' })],
  ['路径含换行', nodeAt('apps/\nweb')],
  ['额外进程号', manifest({ web: { ...web, pid: 42 } })],
  ['空服务键', manifest({ '': web })],
]);

const [defaults, relativeRoot] = init.$defs.request.examples;
cases('初始化请求', ajv.getSchema('init#/$defs/request'), [
  ['默认请求', defaults],
  ['显式相对项目根', relativeRoot],
  ['显式绝对项目根与自定义技能父目录', { projectRoot: '/work/demo', skillDir: '.team/skills' }],
], [
  ['技能目录越界', { skillDir: '../skills' }],
  ['技能目录含盘符', { skillDir: 'C:/skills' }],
  ['空项目根', { projectRoot: '' }],
  ['未知 force 字段', { force: true }],
]);

const [created, needsInput] = init.$defs.result.examples;
const noChanges = { added: [], changed: [], removed: [] };
const unchanged = { ...created, status: 'unchanged', changes: noChanges };
cases('初始化回执', ajv.getSchema('init#/$defs/result'), [
  ['created', created],
  ['updated', { ...created, status: 'updated', changes: { ...noChanges, changed: ['web'] } }],
  ['unchanged', unchanged],
  ['needs_input', needsInput],
  ['no_services', { status: 'no_services', messages: ['未发现可管理服务。'] }],
  ['error', { status: 'error', messages: ['配置无效。'] }],
], [
  ['空回执', {}],
  ['unchanged 含变化', { ...unchanged, changes: { ...noChanges, removed: ['old'] } }],
  ['created 无新增', { ...created, changes: noChanges }],
  ['完整列表中的重复服务键', { ...created, serviceIds: ['api', 'api'] }],
  ['非法清单路径', { ...created, manifest: '../app-services/services.json' }],
  ['空消息列表', { ...needsInput, messages: [] }],
  ['错误状态使用成功回执形状', { ...created, status: 'error' }],
]);

const markdown = ['README.md', 'docs/initialization-flow.md', 'docs/format-v1.md', skill, 'app-services-init/templates/app-services.md'];
it('文本采用 UTF-8 无 BOM、LF 和末尾换行', () => {
  const files = [...markdown, ...['init.schema.json', 'services.schema.json', 'services.example.json']
    .map(name => references + name), 'package.json', 'package-lock.json', 'test/format.test.mjs'];
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  for (const file of files) {
    const content = decoder.decode(read(file));
    assert.ok(!content.startsWith('\uFEFF') && !content.includes('\r') && content.endsWith('\n'), file);
  }
});

it('入口 YAML 元数据与 v1 定稿一致', () => {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(read(skill).toString('utf8'));
  assert.ok(match, skill);
  assert.deepEqual(parse(match[1]), {
    name: 'app-services-init',
    description: '首次接入或刷新 Spring Boot 和 Node.js 项目的服务清单。接入或刷新时可按服务名或项目相对目录补录，并按请求调用项目入口编译。',
  });
});

it('文档中的本地链接均指向仓内文件', () => {
  for (const page of markdown) {
    const links = read(page).toString('utf8').matchAll(/\[[^\]]*\]\(([^)]+)\)/g);
    for (const [, href] of links) {
      if (/^https?:\/\//.test(href)) continue;
      assert.doesNotMatch(href, /^(?:[a-z][a-z\d+.-]*:|\/)|\\/i);
      const file = new URL(href, new URL(page, root));
      assert.ok(file.href.startsWith(root.href) && statSync(file).isFile(), `${page} → ${href}`);
    }
  }
});
