import { discover, resolveService } from './discover.mjs';
import { Diagnostic, join, json, label, matches, parseJson, read, requireValue } from './files.mjs';
import { control } from './lifecycle.mjs';

export function manifestAt(root, file, schema) {
  const manifest = parseJson(read(root, file), file);
  requireValue(matches(manifest, schema, schema.$defs), '服务清单不符合 v1 格式：' + file);
  return manifest;
}

export async function runProject(root, skill, args) {
  try {
    const [action, id] = args;
    requireValue((action === 'list' && args.length === 1) ||
      (['resolve', 'start', 'stop'].includes(action) && args.length === 2 && label(id)),
      '用法：node scripts/asm.mjs list 或 node scripts/asm.mjs resolve|start|stop 服务键');
    if (action === 'stop') {
      process.stdout.write(json(await control(root, action, id)));
      return;
    }
    const schema = parseJson(read(root, join(skill, 'references/services.schema.json')), '服务结构');
    const { services } = manifestAt(root, join(skill, 'services.json'), schema);
    if (action !== 'list') requireValue(Object.hasOwn(services, id), '未知的服务键。');
    const ids = action === 'list' ? Object.keys(services).sort() : [id];
    const groups = ids.some(key => services[key].type === 'spring-boot') ? discover(root, skill) : [];
    if (action === 'list') {
      process.stdout.write(json(ids.map(key => {
        const { type, modulePath } = resolveService(root, services[key], groups);
        return { id: key, type, modulePath };
      })));
      return;
    }
    const resolved = resolveService(root, services[id], groups, action);
    process.stdout.write(json(action === 'start' ? await control(root, action, id, resolved) : { id, ...resolved }));
  } catch (error) {
    process.stderr.write((error instanceof Diagnostic ? error.message : '读取项目失败，请检查文件权限和目录。') + '\n');
    process.exitCode = 1;
  }
}
