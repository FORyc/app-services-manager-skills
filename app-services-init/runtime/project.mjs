import { manifestAt, projectMode } from './manifest.mjs';
import { bootModule, discover, nodeMode, resolveService } from './discover.mjs';
import { Diagnostic, join, json, label, matches, parseJson, read, requireValue } from './files.mjs';
import { buildService } from './build.mjs';
import { control, serviceStatuses } from './lifecycle.mjs';

// 分隔符后的参数只按服务键处理，包括名称恰好为 --mode 的旧服务。
function targets(action, args) {
  if (!['start', 'stop', 'build'].includes(action)) return { keys: args };
  const separator = args.indexOf('--');
  const before = separator < 0 ? args : args.slice(0, separator);
  const literal = separator < 0 ? [] : args.slice(separator + 1);
  let override;
  if (action === 'start') {
    const option = before.findIndex(key => key === '--mode' || key.startsWith('--mode='));
    if (option >= 0) {
      requireValue(before[option] === '--mode' && option === before.length - 2 &&
        label(before[option + 1]) && !before[option + 1].startsWith('-'),
        '用法：start 服务键 [其他服务键...] --mode 脚本名。服务键本身为 --mode 时使用 start -- --mode。');
      override = before.pop();
      before.pop();
    }
  }
  const keys = before.concat(literal);
  requireValue(keys.length <= 1 || !before.some(key => key.startsWith('-')),
    '批量操作中以短横线开头的服务键请放到 -- 后面，请核对选项后重试。');
  return { keys, override };
}

export async function runProject(root, skill, args) {
  try {
    const [action, ...rest] = args;
    const { keys, override } = targets(action, rest);
    if (action === 'mode') {
      requireValue((keys.length === 1 || keys.length === 2) && label(keys[0]), '用法：mode 服务键 [实际脚本名]');
      process.stdout.write(json(projectMode(root, skill, ...keys)));
      return;
    }
    const batch = keys.length > 1;
    const changing = action === 'start' || action === 'stop';
    requireValue((action === 'list' && !keys.length) || (action === 'resolve' && keys.length === 1) ||
      (action === 'status' && keys.length <= 1) || ((changing || action === 'build') && keys.length),
      '用法：list、resolve 服务键、status [服务键]、mode 服务键 [脚本名]、build|start|stop 服务键 [其他服务键...]、start 可追加 --mode 脚本名');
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
          let item = services[id];
          if (batch) requireValue(matches({ schemaVersion: 1, services: { [id]: item } }, schema, schema.$defs), '服务定义不符合 v1 格式。');
          if (override !== undefined) {
            nodeMode(root, item, override);
            item = { ...item, entry: { ...item.entry, script: override } };
          }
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
    process.stderr.write((error instanceof Diagnostic ? error.message : '项目文件操作失败，请检查文件权限和目录。') + '\n');
    process.exitCode = 1;
  }
}
