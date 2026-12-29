import fs from 'node:fs';
import path from 'node:path';
import { Diagnostic, inside, join, matches, parseJson, read, requireValue } from './files.mjs';
import { nodeMode } from './discover.mjs';

export function manifestAt(root, file, schema) {
  const manifest = parseJson(read(root, file), file);
  requireValue(matches(manifest, schema, schema.$defs), '服务清单不符合 v1 格式：' + file);
  return manifest;
}

// JSON.stringify 对整型键另行排序。逐项序列化以保持 v1 的 UTF-16 顺序。
export function manifestText(ids, services) {
  const rows = ids.map(id => '    ' + JSON.stringify(id) + ': ' +
    JSON.stringify(services[id], null, 2).replaceAll('\n', '\n    '));
  return '{\n  "schemaVersion": 1,\n  "services": {\n' + rows.join(',\n') + '\n  }\n}\n';
}

// 初始化刷新和默认模式修改共用同一把锁，均在持锁后重新读取清单。
export function withManifestLock(root, parent, change) {
  const lock = inside(root, join(parent, '.app-services-init.lock'));
  try {
    fs.mkdirSync(lock);
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    throw new Diagnostic('清单正在更新，请稍后重试。如果上次进程已退出，请先检查暂存目录，再清理遗留的 .app-services-init.lock。');
  }
  try {
    return change(lock);
  } finally {
    fs.rmdirSync(lock);
  }
}

export function projectMode(root, skill, id, requested) {
  const file = join(skill, 'services.json');
  const schema = parseJson(read(root, join(skill, 'references/services.schema.json')), '服务结构');
  function inspect(lock) {
    const { services } = manifestAt(root, file, schema);
    requireValue(Object.hasOwn(services, id), '未知的服务键。');
    const item = services[id];
    const result = nodeMode(root, item, requested);
    if (requested !== undefined && requested !== item.entry.script) {
      item.entry.script = requested;
      const dest = inside(root, file);
      const temp = path.join(lock, 'services.json');
      try {
        fs.writeFileSync(temp, manifestText(Object.keys(services).sort(), services), { flag: 'wx', mode: fs.statSync(dest).mode });
        fs.renameSync(temp, dest);
      } finally {
        fs.rmSync(temp, { force: true });
      }
    }
    return { id, ...result };
  }
  return requested === undefined ? inspect() : withManifestLock(root, path.posix.dirname(skill), inspect);
}
