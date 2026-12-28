import path from 'node:path';
import { spawn } from 'node:child_process';
import { Diagnostic } from './files.mjs';

// PowerShell 只执行固定代码。项目路径、参数和环境值通过标准输入传递。
const bridge = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
try {
  $p = [Console]::In.ReadToEnd() | ConvertFrom-Json
  Add-Type -TypeDefinition ([IO.File]::ReadAllText($p.helper))
  $words = @($p.args)
  $line = [AppServiceJob]::Quote($p.exe)
  if ($p.batch) {
    $line += ' /d /v:off /s /c ""' + $p.batch + '" run "' + $p.script + '""'
  } elseif ($p.action -eq 'start') {
    foreach ($word in $words) { $line += ' ' + [AppServiceJob]::Quote($word) }
  }
  [AppServiceJob]::Run($p.action, $p.key, $p.exe, $line, $p.cwd, [string[]]$p.envNames, [string[]]$p.envValues)
} catch {
  $err = $_.Exception.GetBaseException()
  if ($err.Message -match '^(busy|ownership|stop_timeout|exit_[0-9]+)$') {
    [Console]::WriteLine('error ' + $err.Message)
  } elseif ($err -is [UnauthorizedAccessException]) {
    [Console]::WriteLine('error permissions')
  } elseif ($err -is [IO.FileNotFoundException] -or $err -is [Threading.WaitHandleCannotBeOpenedException]) {
    [Console]::WriteLine('error ownership')
  } elseif ($err -is [ComponentModel.Win32Exception]) {
    [Console]::WriteLine('error win32_' + $err.NativeErrorCode)
  } else {
    [Console]::WriteLine('error helper')
  }
}
`;

export async function windows(request) {
  const shell = path.join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe');
  const result = await new Promise((resolve, reject) => {
    const child = spawn(shell, ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(bridge, 'utf16le').toString('base64')], {
      detached: false, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'],
    });
    let output = '';
    const timer = setTimeout(() => {
      child.kill();
      finish(new Diagnostic('等待本机进程管理器超时，请重试 stop 核验该实例。'));
    }, 45000);
    function finish(error, value) {
      clearTimeout(timer);
      child.stdout.destroy();
      child.stdin.destroy();
      // Windows 上保持父进程，直到 PowerShell 释放作业。
      if (error) reject(error);
      else resolve(value);
    }
    child.on('error', () => finish(new Diagnostic('无法运行 Windows PowerShell 5.1，请检查本机配置。')));
    child.stdin.on('error', () => {});
    child.stdout.setEncoding('utf8').on('data', data => {
      output += data;
      if (output.includes('\n')) finish(null, output.split('\n')[0].trim());
    });
    child.once('close', () => finish(new Diagnostic('本机进程管理器在确认前退出。')));
    child.stdin.end(JSON.stringify(request), 'utf8');
  });
  if (['started', 'already_running', 'stopped', 'not_running'].includes(result)) return result;
  const code = result.replace(/^error /, '');
  const messages = {
    busy: '该服务的其他启停操作尚未完成，请稍后重试。',
    ownership: '无法核对实例的会话凭据，请用启动时的 Windows 用户和登录会话重试。',
    permissions: '本机账号无权访问实例内核对象或 PowerShell 编译临时目录，请核对当前用户会话及 TEMP 写权限。',
    stop_timeout: '未能确认受管进程树退出，请重试 stop。',
  };
  if (/^exit_\d+$/.test(code)) throw new Diagnostic('启动进程在观察期内退出，退出码为 ' + code.slice(5) + '。请检查入口、依赖与应用配置。');
  throw new Diagnostic(messages[code] ?? ('本机启停失败，请检查 Windows 作业权限、PowerShell 和模块产物（' + code + '）。'));
}
