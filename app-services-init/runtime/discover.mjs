import fs from 'node:fs';
import path from 'node:path';
import sax from './vendor/sax.cjs';
import { Diagnostic, inside, join, label, parseJson, read, record, requireValue, stat } from './files.mjs';

const ignored = new Set(['node_modules', 'target', 'build', 'dist', 'out', 'coverage', 'vendor']);
const builds = ['pom.xml', 'build.gradle', 'build.gradle.kts'];

function entries(root, dir) {
  return fs.readdirSync(inside(root, dir), { withFileTypes: true }).sort((a, b) =>
    a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
}

function walk(root, dir, visit, omit) {
  const children = entries(root, dir);
  visit(dir, children);
  for (const child of children) {
    if (!child.isDirectory() || child.isSymbolicLink() || child.name.startsWith('.') || ignored.has(child.name)) continue;
    const sub = join(dir, child.name);
    if (sub !== omit && !stat(path.join(root, sub, '.git'))) walk(root, sub, visit, omit);
  }
}

export function xml(source, file) {
  const stack = [{ children: [] }];
  try {
    const parser = sax.parser(true);
    parser.ondoctype = () => { throw new Error(); };
    parser.onopentag = ({ name, attributes }) => {
      const node = { name, attributes, children: [], text: '' };
      stack.at(-1).children.push(node);
      stack.push(node);
    };
    parser.ontext = parser.oncdata = text => { stack.at(-1).text += text; };
    parser.onclosetag = () => stack.pop();
    parser.write(source).close();
    requireValue(stack[0].children.length === 1, '');
    return stack[0].children[0];
  } catch {
    throw new Diagnostic('XML 无效或含不支持的文档类型：' + file);
  }
}

function mainClasses(root, dir) {
  const result = new Set();
  for (const lang of ['java', 'kotlin']) {
    const src = join(dir, 'src/main', lang);
    if (!stat(inside(root, src))?.isDirectory()) continue;
    walk(root, src, (base, children) => {
      for (const child of children) {
        if (!/\.(?:java|kt)$/.test(child.name) || !child.isFile()) continue;
        const source = read(root, join(base, child.name)).replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
        const pkg = /^\s*package\s+([\w$.]+)/m.exec(source)?.[1];
        const qualify = name => pkg ? pkg + '.' + name : name;
        if (!/@(?:[\w.]+\.)?SpringBootApplication\b|\bSpringApplication\s*\.\s*run\s*\(|\brunApplication\s*</.test(source)) continue;
        if (child.name.endsWith('.java') && /\bstatic\s+(?:public\s+)?void\s+main\s*\(\s*(?:final\s+)?(?:java\.lang\.)?String\s*(?:\[\s*\]|\.\.\.|\s+\w+\s*\[\s*\])/.test(source)) {
          const cls = /\b(?:class|record|enum)\s+([\w$]+)/.exec(source)?.[1];
          if (cls) result.add(qualify(cls));
        }
        if (child.name.endsWith('.kt') && /\bfun\s+main\s*\(/.test(source)) {
          const cls = /@file:JvmName\("([\w$]+)"\)/.exec(source)?.[1] ?? child.name.slice(0, -3) + 'Kt';
          result.add(qualify(cls));
        }
      }
    });
  }
  return [...result].sort();
}

export function bootModule(root, dir, classes) {
  const entries = [];
  let id;
  for (const buildFile of builds) {
    const file = join(dir, buildFile);
    const source = read(root, file);
    if (source === undefined) continue;
    if (buildFile === 'pom.xml') {
      const pom = xml(source, file);
      requireValue(pom.name === 'project', 'Maven 项目描述无效：' + file);
      const field = name => pom.children.find(n => n.name === name)?.text.trim();
      if (field('packaging') === 'pom') continue;
      id = field('artifactId');
    }
    classes ??= mainClasses(root, dir);
    for (const mainClass of classes) entries.push({ kind: 'boot-module', buildFile, mainClass });
  }
  return { type: 'spring-boot', modulePath: dir, id, entries };
}

function configurations(root, file) {
  const source = read(root, file);
  if (source === undefined) return [];
  const doc = xml(source, file);
  const nodes = doc.name === 'configuration' ? [doc] : doc.children.filter(n => n.name === 'configuration');
  return nodes.flatMap(({ attributes, children }) => {
    if (attributes.default === 'true' || attributes.temporary === 'true') return [];
    if (!['SpringBootApplicationConfigurationType', 'Application'].includes(attributes.type) || !label(attributes.name)) return [];
    const opts = new Map(children.filter(n => n.name === 'option').map(n => [n.attributes.name, n.attributes.value]));
    const mainClass = opts.get('SPRING_BOOT_MAIN_CLASS') ?? opts.get('MAIN_CLASS_NAME');
    if (!mainClass) return [];
    return [{ name: attributes.name, mainClass, module: children.find(n => n.name === 'module')?.attributes.name,
      vm: opts.get('VM_PARAMETERS') ?? '', opts, envs: children.find(n => n.name === 'envs')?.children ?? [] }];
  });
}

function ideaModules(config, modules) {
  const possible = modules.filter(m => m.entries.some(e => e.kind === 'boot-module' && e.mainClass === config.mainClass));
  if (possible.length <= 1) return possible;
  const name = config.module?.replace(/\.main$/, '');
  return possible.filter(m => name && [m.id, path.posix.basename(m.modulePath), m.modulePath.replaceAll('/', '.')].some(
    alias => alias && (name === alias || name.endsWith('.' + alias))));
}

function candidatesForIdea(root, omit, modulePath, mainClass) {
  const modules = [];
  walk(root, '.', (dir, children) => {
    if (!children.some(child => builds.includes(child.name))) return;
    if (dir === modulePath) modules.push(bootModule(root, dir));
    else {
      const classes = mainClasses(root, dir);
      if (classes.includes(mainClass)) modules.push(bootModule(root, dir, classes));
    }
  }, omit);
  return modules;
}

function nodePackage(root, dir) {
  const file = join(dir, 'package.json');
  const source = read(root, file);
  if (source === undefined) return;
  const pkg = parseJson(source, file);
  requireValue(record(pkg) && (!Object.hasOwn(pkg, 'scripts') || record(pkg.scripts)), '包清单无效：' + file);
  return pkg;
}

function runnable(command) {
  return typeof command === 'string' && command.trim().length > 0;
}

function launchScripts(scripts) {
  return Object.entries(scripts).filter(([name, command]) =>
    label(name) && /^(?:dev|start|serve)(?::|$)/.test(name) && runnable(command) &&
    !/\b(?:turbo(?:run)? (?:run )?|nx run-many\b|npm\b.* --workspaces\b|pnpm (?:-r|--recursive)\b|yarn workspaces foreach\b)/.test(command)
  ).map(([name]) => name);
}

export function nodeMode(root, service, requested) {
  requireValue(service.type === 'node', '启动模式只适用于 Node.js 服务。');
  const pkg = nodePackage(root, service.modulePath);
  requireValue(pkg, '找不到目标模块的 package.json，请核对清单中的模块目录。');
  const scripts = pkg.scripts ?? {};
  const valid = key => label(key) && !key.startsWith('-') && Object.hasOwn(scripts, key) && runnable(scripts[key]);
  if (requested !== undefined) requireValue(valid(requested), '请在 ' + join(service.modulePath, 'package.json') + ' 的 scripts 中选择非空脚本，名称不能以短横线开头。');
  const defaultScript = requested ?? service.entry.script;
  const availableScripts = new Set(launchScripts(scripts));
  if (valid(defaultScript)) availableScripts.add(defaultScript);
  return { defaultScript, availableScripts: [...availableScripts].sort(), defaultValid: valid(defaultScript) };
}

export function discover(root, omit) {
  const groups = [];
  walk(root, '.', (dir, children) => {
    const names = new Set(children.map(c => c.name));
    if (builds.some(file => names.has(file))) {
      const mod = bootModule(root, dir);
      if (mod.entries.length) groups.push(mod);
    }
    if (names.has('package.json')) {
      const pkg = nodePackage(root, dir);
      const entries = launchScripts(pkg.scripts ?? {}).map(script => ({ kind: 'package-script', script }));
      if (entries.length) groups.push({ type: 'node', modulePath: dir, id: pkg.name, entries });
    }
  }, omit);
  const seenNames = new Set();
  for (const folder of ['.run', '.idea/runConfigurations']) {
    if (!stat(inside(root, folder))?.isDirectory()) continue;
    for (const child of entries(root, folder)) {
      if (!child.name.endsWith('.xml')) continue;
      const file = join(folder, child.name);
      const configs = configurations(root, file);
      for (const config of configs) {
        if (seenNames.has(config.name)) continue;
        seenNames.add(config.name);
        const matching = ideaModules(config, groups.filter(g => g.type === 'spring-boot'));
        if (matching.length === 1) matching[0].entries.push({ kind: 'idea-run', file, name: config.name });
      }
    }
  }
  return groups;
}

function vmArguments(text) {
  const args = [];
  let word = '', quote = '', active = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '\\' && ['"', "'", '\\'].includes(text[i + 1])) word += text[++i];
    else if (quote && c === quote) quote = '';
    else if (!quote && (c === '"' || c === "'")) quote = c;
    else if (!quote && /\s/.test(c)) {
      if (active) args.push(word);
      word = ''; active = false;
      continue;
    } else word += c;
    active = true;
  }
  requireValue(!quote, '共享 IDEA VM 参数中有未闭合的引号。');
  if (active) args.push(word);
  return args;
}

function buildVmArgs(root, dir, file) {
  const source = read(root, join(dir, file));
  const unsupported = '无法静态解析构建入口的 JVM 参数，请选择共享 IDEA 入口，或将参数明确写入 services.json 并移除动态设置。';
  if (file === 'pom.xml') {
    const pom = xml(source, file);
    const field = (node, key) => node?.children.find(c => c.name === key);
    const plugins = field(field(pom, 'build'), 'plugins')?.children ?? [];
    const boot = plugins.find(p => field(p, 'artifactId')?.text.trim() === 'spring-boot-maven-plugin');
    const vm = field(field(boot, 'configuration'), 'jvmArguments')?.text ??
      field(field(pom, 'properties'), 'spring-boot.run.jvmArguments')?.text ?? '';
    requireValue(!vm.includes('$' + '{'), unsupported);
    return vmArguments(vm);
  }
  // 只解释 bootRun 块中的字面量 jvmArgs；不执行 Gradle 构建语言。
  const args = [];
  const clean = source.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/[^\n]*/gm, '');
  for (const block of clean.matchAll(/(?:\bbootRun\b|["']bootRun["']\s*\))\s*\{([^}]*)(?:\}|$)/g)) {
    for (const line of block[1].split(/\r?\n|;/)) {
      if (!/\bjvmArgs\b/.test(line)) continue;
      const match = /^\s*jvmArgs\s*(?:=\s*)?(?:listOf\s*)?(?:[\[(]\s*)?(.*?)\s*[\])]?\s*$/.exec(line);
      requireValue(match, unsupported);
      const literal = /"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'/g;
      requireValue(!match[1].replace(literal, '').replace(/[\s,]/g, ''), unsupported);
      for (const word of match[1].matchAll(literal)) {
        const value = word[1] ?? word[2];
        requireValue(!(word[1] && value.includes('$')) && !/\\(?![\\"'])/.test(value), unsupported);
        args.push(value.replace(/\\([\\"'])/g, '$1'));
      }
    }
  }
  return args;
}

function manager(root, dir) {
  for (;;) {
    const pkg = nodePackage(root, dir);
    const specified = /^(npm|yarn|pnpm|bun)@/.exec(pkg?.packageManager)?.[1];
    if (specified) return specified;
    for (const [name, lock] of [['pnpm', 'pnpm-lock.yaml'], ['yarn', 'yarn.lock'], ['bun', 'bun.lock'], ['bun', 'bun.lockb'], ['npm', 'package-lock.json']]) {
      if (stat(inside(root, join(dir, lock)))?.isFile()) return name;
    }
    if (dir === '.') return 'npm';
    dir = path.posix.dirname(dir);
  }
}

export function resolveService(root, service, groups, action, omit) {
  const { type, modulePath, entry } = service;
  const stale = () => { throw new Diagnostic('服务引用已失效，请刷新清单：' + modulePath, 'needs_input'); };
  if (type === 'node') {
    const scripts = nodePackage(root, modulePath)?.scripts ?? {};
    if (!Object.hasOwn(scripts, entry.script) || !runnable(scripts[entry.script])) stale();
    if (action === 'build') requireValue(runnable(scripts.build), '请在 ' + join(modulePath, 'package.json') + ' 中配置非空 scripts.build。');
    return { type, modulePath, entry, packageManager: manager(root, modulePath), command: scripts[entry.script] };
  }
  let mainClass;
  let sourceArgs = [];
  let launchSettings;
  if (entry.kind === 'boot-module') {
    const mod = groups.find(g => g.type === type && g.modulePath === modulePath);
    if (!mod) stale();
    const candidates = mod.entries.filter(e => e.buildFile === entry.buildFile &&
      (!entry.mainClass || entry.mainClass === e.mainClass));
    if (candidates.length !== 1) stale();
    mainClass = candidates[0].mainClass;
    if (action === 'resolve' || action === 'start') sourceArgs = buildVmArgs(root, modulePath, entry.buildFile);
  } else {
    const config = configurations(root, entry.file).find(c => c.name === entry.name);
    if (!config) stale();
    const modules = groups ? groups.filter(g => g.type === type) : candidatesForIdea(root, omit, modulePath, config.mainClass);
    const matching = ideaModules(config, modules);
    if (matching.length !== 1 || matching[0].modulePath !== modulePath) stale();
    mainClass = config.mainClass;
    sourceArgs = vmArguments(config.vm);
    const profiles = config.opts.get('ACTIVE_PROFILES');
    if (profiles) sourceArgs.unshift('-Dspring.profiles.active=' + profiles);
    if (action === 'start') {
      const moduleDir = inside(root, modulePath);
      const expand = text => text.replaceAll('$PROJECT_DIR$', () => root).replaceAll('$MODULE_DIR$', () => moduleDir);
      const target = path.resolve(moduleDir, expand(config.opts.get('WORKING_DIRECTORY') || moduleDir));
      const relative = path.relative(root, target).split(path.sep).join('/') || '.';
      const cwd = inside(root, relative);
      requireValue(stat(cwd)?.isDirectory(), '共享 IDEA 工作目录不存在。');
      const sdk = config.opts.get('ALTERNATIVE_JRE_PATH')?.trim() ?? '';
      const disabled = /^(?:false|0)$/i.test(config.opts.get('ALTERNATIVE_JRE_PATH_ENABLED')?.trim() ?? '');
      let jdkHome;
      if (!disabled && /[\\/]|^[A-Za-z]:|\$[^$]+\$|^\.{1,2}$|^~/.test(sdk)) {
        jdkHome = expand(sdk);
        requireValue(path.isAbsolute(jdkHome) && !/\$[^$]+\$/.test(jdkHome),
          '无法识别共享 IDEA 的替代 JDK 目录，请使用本机绝对路径、$PROJECT_DIR$ 或 $MODULE_DIR$。');
      }
      sourceArgs = sourceArgs.map(expand);
      launchSettings = { cwd, jdkHome, programArgs: vmArguments(config.opts.get('PROGRAM_PARAMETERS') ?? '').map(expand),
        env: Object.fromEntries(config.envs.filter(n => n.name === 'env').map(({ attributes: a }) => {
          requireValue(a.name && !/[=\0]/.test(a.name) && typeof a.value === 'string', '共享 IDEA 环境变量无效。');
          return [a.name, expand(a.value)];
        })) };
    }
  }
  return { type, modulePath, entry, mainClass, jvmArgs: [...sourceArgs, ...(service.jvmArgs ?? [])], ...(launchSettings && { launchSettings }) };
}
