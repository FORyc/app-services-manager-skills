import path from 'node:path';
import { spawn } from 'node:child_process';
import { Diagnostic } from './files.mjs';

// PowerShell 只执行固定代码。项目路径、参数和环境值通过标准输入传递。
const bridge = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
function Failure($err) {
  if ($err.Message -match '^(legacy|busy|ownership|stop_timeout|exit_[0-9]+)$') {
    return ('error ' + $err.Message)
  } elseif ($err -is [UnauthorizedAccessException]) {
    return 'error permissions'
  } elseif ($err -is [IO.FileNotFoundException] -or $err -is [Threading.WaitHandleCannotBeOpenedException]) {
    return 'error ownership'
  } elseif ($err -is [ComponentModel.Win32Exception]) {
    return ('error win32_' + $err.NativeErrorCode)
  } else {
    return 'error helper'
  }
}
try {
  $p = [Console]::In.ReadToEnd() | ConvertFrom-Json
  try {
    Add-Type -TypeDefinition ([IO.File]::ReadAllText($p.helper))
  } catch {
    [Console]::WriteLine('error helper_load')
    return
  }
  $words = @($p.args)
  $line = [AppServiceJob]::Quote($p.exe)
  if ($p.batch) {
    $line += ' /d /v:off /s /c ""' + $p.batch + '" run "' + $p.script + '""'
  } elseif ($p.action -eq 'start') {
    foreach ($word in $words) { $line += ' ' + [AppServiceJob]::Quote($word) }
  }
  if ($p.action -eq 'status') {
    $rows = @(foreach ($key in $p.keys) {
      try { [AppServiceJob]::Query($key) } catch { Failure $_.Exception.GetBaseException() }
    })
    [Console]::WriteLine((ConvertTo-Json -InputObject $rows -Compress))
  } else { [AppServiceJob]::Run($p.action, $p.key, $p.exe, $line, $p.cwd, [string[]]$p.envNames, [string[]]$p.envValues) }
} catch {
  [Console]::WriteLine((Failure $_.Exception.GetBaseException()))
}
`;

async function invoke(request) {
  const shell = path.join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe');
  return new Promise((resolve, reject) => {
    const child = spawn(shell, ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(bridge, 'utf16le').toString('base64')], {
      detached: false, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'],
    });
    let output = '';
    const timer = setTimeout(() => {
      child.kill();
      finish(new Diagnostic(request.action === 'status' ? '等待本机状态查询超时，请稍后重试。' : '等待本机进程管理器超时，请重试 stop 核验该实例。'));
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
}

function diagnostic(result) {
  const code = result.replace(/^error /, '');
  const messages = {
    helper_load: '无法加载或编译 Windows 运行时助手 windows-job.cs。请运行新版初始化器补齐助手，并检查 PowerShell 临时目录权限。',
    legacy: '旧实例缺少可查询的作业存活信息。可继续使用 stop，下次主动停止并重新启动后即可准确查询。',
    busy: '该服务的其他启停操作尚未完成，请稍后重试。',
    ownership: '无法核对实例的会话凭据，请用启动时的 Windows 用户和登录会话重试。',
    win32_5: '当前用户无权查询或操作该受管作业，请核对登录用户及会话。',
    permissions: '本机账号无权访问实例内核对象或 PowerShell 编译临时目录，请核对当前用户会话及 TEMP 写权限。',
    stop_timeout: '未能确认受管进程树退出，请重试 stop。',
  };
  if (/^exit_\d+$/.test(code)) return new Diagnostic('启动进程在观察期内退出，退出码为 ' + code.slice(5) + '。请检查入口、依赖与应用配置。');
  return new Diagnostic(messages[code] ?? ('本机启停失败，请检查 Windows 作业权限、PowerShell 和模块产物（' + code + '）。'));
}

export async function windows(request) {
  const result = await invoke(request);
  if (['started', 'already_running', 'stopped', 'not_running'].includes(result)) return result;
  throw diagnostic(result);
}

export async function windowsStatuses(request) {
  const reply = await invoke(request);
  if (reply.startsWith('error ')) throw diagnostic(reply);
  const rows = JSON.parse(reply);
  if (!Array.isArray(rows) || rows.length !== request.keys.length) throw new Diagnostic('状态回执不完整。');
  return rows.map(value => ['running', 'not_running'].includes(value) ? { status: value } :
    { status: 'unknown', reason: diagnostic(value).message });
}
