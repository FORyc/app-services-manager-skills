import { bootModule, discover, resolveService } from './discover.mjs';
import { Diagnostic, join, json, label, matches, parseJson, read, requireValue } from './files.mjs';
import { buildService } from './build.mjs';
import { control, serviceStatuses } from './lifecycle.mjs';

export function manifestAt(root, file, schema) {
  const manifest = parseJson(read(root, file), file);
  requireValue(matches(manifest, schema, schema.$defs), '服务清单不符合 v1 格式：' + file);
  return manifest;
}

export async function runProject(root, skill, args) {
  try {
    const [action, ...keys] = args;
    const batch = keys.length > 1;
    const changing = action === 'start' || action === 'stop';
    requireValue((action === 'list' && !keys.length) || (action === 'resolve' && keys.length === 1) ||
      (action === 'status' && keys.length <= 1) || ((changing || action === 'build') && keys.length),
      '用法：list、resolve 服务键、status [服务键]、build|start|stop 服务键 [其他服务键...]');
    let services, schema;
    function loadServices() {
      if (!services) {
        schema = parseJson(read(root, join(skill, 'references/services.schema.json')), '服务结构');
        const indexOnly = action === 'status' || batch;
        const structure = indexOnly ? { ...schema, properties: { ...schema.properties,
          services: { type: 'object', minProperties: 1 } } } : schema;
        services = manifestAt(root, join(skill, 'services.json'), structure).services;
      }
      return services;
    }
    const ids = keys.length ? [...new Set(keys)] : Object.keys(loadServices()).sort();
    if (action === 'status') {
      const rows = await serviceStatuses(root, ids);
      if (rows.some(row => row.status === 'unknown')) process.exitCode = 1;
      process.stdout.write(json(keys.length ? rows[0] : rows));
      return;
    }
    if (action === 'list') {
      const groups = ids.some(id => services[id].type === 'spring-boot') ? discover(root, skill) : [];
      process.stdout.write(json(ids.map(id => {
        const { type, modulePath } = resolveService(root, services[id], groups);
        return { id, type, modulePath };
      })));
      return;
    }
    const results = [];
    for (const id of ids) {
      try {
        requireValue(label(id), '服务键格式无效。');
        if (action === 'stop') results.push(await control(root, action, id));
        else {
          requireValue(Object.hasOwn(loadServices(), id), '未知的服务键。');
          const item = services[id];
          if (batch) requireValue(matches({ schemaVersion: 1, services: { [id]: item } }, schema, schema.$defs), '服务定义不符合 v1 格式。');
          const groups = item.entry.kind === 'boot-module' ? [bootModule(root, item.modulePath)] : undefined;
          const resolved = resolveService(root, item, groups, action, skill);
          if (action === 'build') results.push(await buildService(root, id, resolved, services));
          else results.push(changing ? await control(root, action, id, resolved) : { id, ...resolved });
        }
      } catch (error) {
        if (!batch && action !== 'build') throw error;
        process.exitCode = 1;
        results.push({ id, status: 'error', reason: error instanceof Diagnostic ? error.message : '服务操作失败，请检查项目配置和本机权限。' });
      }
    }
    process.stdout.write(json(batch || !keys.length ? results : results[0]));
  } catch (error) {
    process.stderr.write((error instanceof Diagnostic ? error.message : '读取项目失败，请检查文件权限和目录。') + '\n');
    process.exitCode = 1;
  }
}
