import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { resolveService } from '../runtime/discover.mjs';
import { Diagnostic, label, matches, requireValue } from '../runtime/files.mjs';

const ref = ({ type, modulePath }, entry) => ({ type, modulePath, entry });
const sameModule = (a, b) => a.type === b.type && a.modulePath === b.modulePath;
const binding = (id, value) => JSON.stringify({ bindings: { [id]: value } });

function options(id, groups) {
  return groups.flatMap(group => group.entries.map(entry => binding(id, ref(group, entry)))).join(' 或 ');
}

export function selectServices(root, groups, previous, bindings, schema) {
  const services = Object.create(null);
  const messages = [];
  const unresolved = [];
  const check = service => resolveService(root, service, groups);
  for (const [id, choice] of Object.entries(bindings)) {
    const old = Object.hasOwn(previous, id) ? previous[id] : undefined;
    if (choice === null) {
      requireValue(old, '只能移除已有的失效绑定：' + id);
      try {
        check(old);
      } catch (error) {
        if (error instanceof Diagnostic && error.status === 'needs_input') continue;
        throw error;
      }
      throw new Diagnostic('绑定仍然有效：' + id);
    }
    const service = { ...choice };
    if (service.type === 'spring-boot') {
      if (old?.type !== 'spring-boot') service.jvmArgs = [];
      else if (Object.hasOwn(old, 'jvmArgs')) service.jvmArgs = old.jvmArgs;
    }
    requireValue(matches({ schemaVersion: 1, services: { [id]: service } }, schema, schema.$defs), '绑定格式无效：' + id);
    check(service);
    services[id] = service;
  }

  for (const [id, old] of Object.entries(previous)) {
    if (Object.hasOwn(bindings, id)) continue;
    try {
      check(old);
      services[id] = old;
    } catch (error) {
      if (!(error instanceof Diagnostic) || error.status !== 'needs_input') throw error;
      unresolved.push(old);
      const local = groups.filter(g => sameModule(g, old));
      const choices = options(id, local.length ? local : groups.filter(g => g.type === old.type));
      const message = old.type === 'node' ? ' 的默认启动引用已失效。请选择以后直接启动时使用的脚本，或确认移除：' :
        ' 的引用已失效。请确认重新绑定或移除：';
      messages.push(id + message + [choices, binding(id, null)].filter(Boolean).join(' 或 '));
    }
  }

  const used = new Set([...Object.keys(previous), ...Object.keys(services)]);
  for (const group of groups) {
    if ([...Object.values(services), ...unresolved].some(s => sameModule(s, group))) continue;
    let id = label(group.id) ? group.id : path.basename(group.modulePath === '.' ? root : group.modulePath);
    if (!label(id)) id = group.type;
    if (used.has(id)) id = id + '@' + group.modulePath;
    const base = id;
    for (let n = 2; used.has(id); n++) id = base + '-' + n;
    used.add(id);
    const idea = group.entries.filter(e => e.kind === 'idea-run');
    const candidates = idea.length ? idea : group.entries;
    if (candidates.length > 1) {
      const prompt = group.type === 'node'
        ? ' 请选择默认启动脚本，以后直接启动 ' + id + ' 将使用所选脚本：' + candidates.map(e => e.script).join('、') + '。'
        : ' 有多个启动入口。';
      messages.push(group.modulePath + prompt + '请在请求中加入一个绑定：' + options(id, [{ ...group, entries: candidates }]));
      continue;
    }
    const service = ref(group, candidates[0]);
    if (group.type === 'spring-boot') service.jvmArgs = [];
    check(service);
    services[id] = service;
  }
  if (messages.length) return { status: 'needs_input', messages };
  const ids = Object.keys(services).sort();
  if (!ids.length) return { status: Object.keys(previous).length ? 'needs_input' : 'no_services',
    messages: ['未发现可管理服务，请检查工作树和项目原生启动入口。'] };
  requireValue(matches({ schemaVersion: 1, services }, schema, schema.$defs), '发现的服务不能写入 v1 清单。');
  const changes = {
    added: ids.filter(id => !Object.hasOwn(previous, id)),
    changed: ids.filter(id => Object.hasOwn(previous, id) && !isDeepStrictEqual(previous[id], services[id])),
    removed: Object.keys(previous).filter(id => !Object.hasOwn(services, id)).sort(),
  };
  return { ids, services, changes };
}
