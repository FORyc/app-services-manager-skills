import { discover, resolveService } from './discover.mjs';
import { Diagnostic, join, json, matches, parseJson, read, requireValue } from './files.mjs';

export function manifestAt(root, file, schema) {
  const manifest = parseJson(read(root, file), file);
  requireValue(matches(manifest, schema, schema.$defs), '服务清单不符合 v1 格式：' + file);
  return manifest;
}

export function runProject(root, skill, args) {
  try {
    const [action, id] = args;
    requireValue((action === 'list' && args.length === 1) || (action === 'resolve' && args.length === 2),
      '用法：node scripts/asm.mjs list 或 node scripts/asm.mjs resolve 服务键');
    const schema = parseJson(read(root, join(skill, 'references/services.schema.json')), '服务结构');
    const { services } = manifestAt(root, join(skill, 'services.json'), schema);
    if (action === 'resolve') requireValue(Object.hasOwn(services, id), '未知的服务键。');
    const ids = action === 'list' ? Object.keys(services).sort() : [id];
    const groups = ids.some(key => services[key].type === 'spring-boot') ? discover(root, skill) : [];
    const data = ids.map(key => {
      const resolved = resolveService(root, services[key], groups);
      if (action === 'resolve') return { id: key, ...resolved };
      return { id: key, type: resolved.type, modulePath: resolved.modulePath };
    });
    process.stdout.write(json(action === 'list' ? data : data[0]));
  } catch (error) {
    process.stderr.write((error instanceof Diagnostic ? error.message : '读取项目失败，请检查文件权限和目录。') + '\n');
    process.exitCode = 1;
  }
}
