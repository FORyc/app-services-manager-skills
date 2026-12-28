import fs from 'node:fs';
import path from 'node:path';

export class Diagnostic extends Error {
  constructor(message, status = 'error') {
    super(message);
    this.status = status;
  }
}

export function requireValue(ok, message, status) {
  if (!ok) throw new Diagnostic(message, status);
}

export function parseJson(source, label) {
  try {
    const value = JSON.parse(source);
    // JSON.parse 已检查语法；再按对象作用域检查解码后的键，包括 Unicode 转义。
    const objects = [];
    for (const m of source.matchAll(/"(?:\\.|[^"\\])*"|[{}]/gs)) {
      const token = m[0];
      if (token === '{') objects.push(new Set());
      else if (token === '}') objects.pop();
      else if (/^\s*:/.test(source.slice(m.index + token.length))) {
        const keys = objects.at(-1);
        const key = JSON.parse(token);
        if (keys.has(key)) throw new Error();
        keys.add(key);
      }
    }
    return value;
  } catch {
    throw new Diagnostic(label + ' 的 JSON 无效或含重复键。');
  }
}

export function relativeName(name) {
  return typeof name === 'string' && name.length > 0 &&
    !/[\\:\x00-\x1f\x7f]/u.test(name) &&
    name.split('/').every(part => part && part !== '.' && part !== '..');
}

export function label(name) {
  return typeof name === 'string' && name.length > 0 && name === name.trim() &&
    !/[\x00-\x1f\x7f]/u.test(name);
}

export function stat(file) {
  return fs.lstatSync(file, { throwIfNoEntry: false });
}

// 每级检查，包括悬空链接和 Windows junction；缺失的末级允许随后创建。
export function inside(root, name) {
  if (name === '.') return root;
  requireValue(relativeName(name), '项目相对路径无效。');
  let file = root;
  for (const part of name.split('/')) {
    if (process.platform === 'win32') {
      requireValue(!/[. ]$|[<>"|?*]|^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part), 'Windows 路径段无效。');
    }
    file = path.join(file, part);
    requireValue(!stat(file)?.isSymbolicLink(), '路径经过链接，请改用工作树内的真实路径：' + name);
  }
  return file;
}

export function read(root, name) {
  const file = inside(root, name);
  const info = stat(file);
  if (!info) return undefined;
  requireValue(info.isFile(), '需要普通文件：' + name);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(fs.readFileSync(file));
  } catch {
    throw new Diagnostic('无法读取 UTF-8 文件：' + name);
  }
}

export const join = (...parts) => path.posix.join(...parts);
export const json = value => JSON.stringify(value, null, 2) + '\n';
export const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);

// 只解释随发行包提供的两份 schema 所用关键字；请求和清单共用结构约束。
export function matches(value, rule, defs) {
  if (rule.$ref) return matches(value, defs[rule.$ref.split('/').pop()], defs);
  if ('const' in rule && value !== rule.const) return false;
  if (rule.enum && !rule.enum.includes(value)) return false;
  if (rule.not && matches(value, rule.not, defs)) return false;
  if (rule.allOf && !rule.allOf.every(r => matches(value, r, defs))) return false;
  if (rule.anyOf && !rule.anyOf.some(r => matches(value, r, defs))) return false;
  if (rule.oneOf && rule.oneOf.filter(r => matches(value, r, defs)).length !== 1) return false;
  if (rule.type === 'null') return value === null;
  if (rule.type === 'string' && typeof value !== 'string') return false;
  if (rule.pattern && !new RegExp(rule.pattern, 'u').test(value)) return false;
  if (rule.minLength && value.length < rule.minLength) return false;
  if (rule.type === 'array') return Array.isArray(value) && value.every(v => matches(v, rule.items, defs));
  if (rule.type !== 'object') return true;
  if (!record(value) || Object.keys(value).length < (rule.minProperties ?? 0)) return false;
  if (rule.required?.some(k => !Object.hasOwn(value, k))) return false;
  return Object.entries(value).every(([k, v]) => {
    if (rule.propertyNames && !matches(k, rule.propertyNames, defs)) return false;
    if (Object.hasOwn(rule.properties ?? {}, k)) return matches(v, rule.properties[k], defs);
    return rule.additionalProperties !== false &&
      (!record(rule.additionalProperties) || matches(v, rule.additionalProperties, defs));
  });
}
