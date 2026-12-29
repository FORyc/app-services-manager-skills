import fs from 'node:fs';
import { CORE_SCHEMA, loadAll } from './vendor/js-yaml.mjs';
import { inside, join, record, requireValue, stat } from '../runtime/files.mjs';

const unresolved = Symbol('引用');

// 支持完全展开、点分键和两者混用。同一字段有多种写法时不猜优先级。
function field(doc, path) {
  if (doc === unresolved) return unresolved;
  if (!record(doc)) return undefined;
  const keys = path.split('.');
  const values = [];
  for (let n = 1; n <= keys.length; n++) {
    const key = keys.slice(0, n).join('.');
    if (!Object.hasOwn(doc, key)) continue;
    const value = n === keys.length ? doc[key] : field(doc[key], keys.slice(n).join('.'));
    if (value !== undefined) values.push(value);
  }
  if (values.length) return values.length === 1 ? values[0] : null;
  return Object.hasOwn(doc, '<<') ? unresolved : undefined;
}

function properties(text) {
  const doc = Object.create(null);
  let pending = '';
  for (const line of text.split(/\r?\n/)) {
    if (!pending && /^\s*[#!]/.test(line)) continue;
    pending += line.trimStart();
    if (/(?:^|[^\\])(?:\\\\)*\\$/.test(pending)) {
      pending = pending.slice(0, -1);
      continue;
    }
    const pair = /^((?:\\.|[^\\:=\s])+)(?:\s*[:=]\s*|\s+|$)(.*)$/.exec(pending);
    pending = '';
    if (pair) {
      const key = pair[1].replace(/\\(?:u([\da-fA-F]{4})|(.))/g, (_, hex, ch) =>
        hex ? String.fromCharCode(parseInt(hex, 16)) : ({ t: '\t', n: '\n', r: '\r', f: '\f' }[ch] ?? ch));
      doc[key] = pair[2].trim();
    }
  }
  return doc;
}

function literalName(source, ext) {
  let docs;
  try {
    docs = ext === 'properties' ? source.split(/^[#!]---[ \t]*\r?$/m).map(properties) :
      loadAll(source, undefined, { schema: CORE_SCHEMA, listener(event, node) {
        // 别名没有自己的节点类型，保留“引用”而不把其他字段的值当作名称。
        if (event === 'close' && node.kind === null && node.result !== null) node.result = unresolved;
      } });
  } catch {
    return null;
  }
  let name;
  for (const doc of docs) {
    const profile = field(doc, 'spring.profiles');
    if ((profile !== undefined && !record(profile)) || field(doc, 'spring.config.activate.on-profile') !== undefined ||
      field(doc, 'spring.config.activate.on-cloud-platform') !== undefined) continue;
    const value = field(doc, 'spring.application.name');
    if (value !== undefined) name = typeof value === 'string' && /^[\p{L}\p{N}_.-]+$/u.test(value) ? value : null;
  }
  return name;
}

export function springName(root, modulePath) {
  let name;
  for (const dir of ['src/main/resources', 'config']) {
    for (const base of ['bootstrap', 'application']) {
      for (const ext of ['properties', 'yaml', 'yml']) {
        const relative = join(modulePath, dir, base + '.' + ext);
        const file = inside(root, relative);
        const info = stat(file);
        if (!info) continue;
        requireValue(info.isFile(), '需要普通文件：' + relative);
        const source = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
        const value = source.includes('\uFFFD') ? null : literalName(source, ext);
        if (value !== undefined) name = value;
      }
    }
  }
  return name;
}
