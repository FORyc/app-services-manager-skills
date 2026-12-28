import { windows } from './windows.mjs';
import { servePosix } from './posix.mjs';
import { Diagnostic } from './files.mjs';

process.once('message', async request => {
  function report(result) {
    if (process.connected) process.send(result, () => { if (process.connected) process.disconnect(); });
  }
  try {
    if (process.platform === 'win32') report({ status: await windows(request) });
    else await servePosix(request, report);
  } catch (error) {
    report({ error: error instanceof Diagnostic ? error.message : '本机进程管理失败。请检查控制目录和工具权限。' });
  }
});
