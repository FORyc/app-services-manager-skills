import fs from 'node:fs';
import net from 'node:net';
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { Diagnostic, parseJson, requireValue } from './files.mjs';

function groupAlive(pid) {
  try { process.kill(-pid, 0); }
  catch (e) { if (e.code === 'ESRCH') return false; throw e; }
  // 容器的 PID 1 可能不回收僵尸。只要组中还有可运行成员，就不能确认停止。
  const listing = execFileSync('ps', ['-A', '-o', 'pgid=,stat='], { encoding: 'utf8', timeout: 3000 });
  return listing.trim().split('\n').some(line => {
    const [group, state] = line.trim().split(/\s+/);
    return Number(group) === pid && !state.startsWith('Z');
  });
}

function contact(socket, state, action) {
  return new Promise((resolve, reject) => {
    const peer = net.createConnection(socket);
    let greeted = false, buffer = '';
    const finish = (error, value) => {
      peer.destroy();
      if (error) reject(error);
      else resolve(value);
    };
    peer.setTimeout(2000, () => finish(new Diagnostic('本机控制连接超时。')));
    peer.setEncoding('utf8');
    peer.on('error', e => {
      if (e.code === 'ENOENT' || e.code === 'ECONNREFUSED') finish(null, false);
      else finish(e);
    });
    peer.on('end', () => finish(new Diagnostic('实例在确认操作前关闭了连接，请重试。')));
    peer.on('data', chunk => {
      buffer += chunk;
      if (!buffer.includes('\n')) return;
      const line = buffer.trimEnd();
      buffer = '';
      if (!greeted) {
        if (line !== state.token) return finish(new Diagnostic('本机控制端点与实例记录不匹配。'));
        greeted = true;
        peer.write(action + ' ' + state.token + '\n');
      } else if (line === 'ok') finish(null, true);
      else finish(new Diagnostic('实例正在退出，请稍后重试。'));
    });
  });
}

function instancePaths(request, create) {
  const dir = '/tmp/app-services-skills-' + process.getuid();
  if (create) fs.mkdirSync(dir, { mode: 0o700, recursive: true });
  const info = fs.lstatSync(dir, { throwIfNoEntry: false });
  if (!info) return;
  requireValue(info.isDirectory() && info.uid === process.getuid() && (info.mode & 0o077) === 0, '本机控制目录必须由当前用户独占。');
  const base = dir + '/' + request.key.slice(0, 48);
  return { socket: base + '.sock', file: base + '.json', lock: base + '.lock' };
}

export async function posixStatus(request) {
  const paths = instancePaths(request, false);
  if (!paths) return 'not_running';
  const { file, socket, lock } = paths;
  const stat = name => fs.lstatSync(name, { throwIfNoEntry: false });
  requireValue(!stat(lock), '启停操作进行中。');
  const info = stat(file);
  if (!info) {
    requireValue(!stat(socket) && !stat(lock), '受管端点缺少凭据。');
    return 'not_running';
  }
  requireValue(info.isFile(), '实例记录无效。');
  const endpoint = stat(socket);
  requireValue(!endpoint || endpoint.isSocket(), '本机控制路径类型不匹配。');
  const state = parseJson(fs.readFileSync(file, 'utf8'), '本机实例记录');
  requireValue(Number.isSafeInteger(state?.pid) && state.pid > 1 && typeof state.token === 'string' && state.token, '实例记录无效。');
  // 旧组长的 start 消息仅确认已有实例，创建进程由另一条本机入口负责。
  const connected = await contact(socket, state, 'start');
  requireValue(!stat(lock) && JSON.parse(fs.readFileSync(file, 'utf8')).token === state.token, '实例发生变化。');
  if (connected) return 'running';
  requireValue(!groupAlive(state.pid), '无法验证原进程组归属。');
  return 'not_running';
}

export async function posixControl(request, startWorker) {
  requireValue(['start', 'stop'].includes(request.action), '未知的启停操作。');
  const { socket, file, lock } = instancePaths(request, true);
  for (let i = 0; ; i++) {
    try { fs.mkdirSync(lock, { mode: 0o700 }); break; } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      requireValue(i < 100, '启停操作仍有锁，请确认调用进程已退出后再移除遗留锁：' + lock);
      await sleep(100);
    }
  }
  try {
    if (fs.existsSync(file)) {
      const state = JSON.parse(fs.readFileSync(file, 'utf8'));
      requireValue(Number.isSafeInteger(state.pid) && state.pid > 1 && typeof state.token === 'string', '实例记录无效，请核查本机状态。');
      const connected = await contact(socket, state, request.action);
      if (connected && request.action === 'start') return 'already_running';
      if (connected) {
        for (let i = 0; i < 100 && groupAlive(state.pid); i++) await sleep(80);
      }
      requireValue(!groupAlive(state.pid), '原进程组仍存在，无法确认其已退出。请核查原实例后重试。');
      if (fs.existsSync(socket)) {
        requireValue(fs.lstatSync(socket).isSocket(), '本机控制路径已被占用。');
        fs.unlinkSync(socket);
      }
      fs.unlinkSync(file);
      if (request.action === 'stop') return connected ? 'stopped' : 'not_running';
    }
    requireValue(!fs.existsSync(socket), '存在缺少实例凭据的控制端点，请先核查本机状态。');
    if (request.action === 'stop') return 'not_running';
    return await startWorker({ ...request, file, socket, token: randomUUID() });
  } finally { fs.rmdirSync(lock); }
}

export async function servePosix(p, report) {
  // 此进程由 detached fork 创建，是私有会话及进程组组长。只向自己的组发信号。
  let ending = false;
  function terminate() {
    if (ending) return;
    ending = true;
    process.kill(-process.pid, 'SIGTERM');
    setTimeout(() => process.kill(-process.pid, 'SIGKILL'), 2500);
  }
  process.on('SIGTERM', terminate);
  process.on('SIGINT', terminate);
  const server = net.createServer(peer => {
    peer.on('error', () => {});
    peer.setTimeout(2000, () => peer.destroy());
    peer.write(p.token + '\n');
    let message = '';
    peer.setEncoding('utf8').on('data', chunk => {
      message += chunk;
      if (!message.includes('\n')) return;
      const cmd = message.trimEnd();
      if (cmd === 'stop ' + p.token) peer.end('ok\n', terminate);
      else if (cmd === 'start ' + p.token && !ending) peer.end('ok\n');
      else peer.end('busy\n');
    });
  });
  await new Promise((resolve, reject) => server.once('error', reject).listen(p.socket, resolve));
  try {
    fs.writeFileSync(p.file, JSON.stringify({ pid: process.pid, token: p.token }), { mode: 0o600, flag: 'wx' });
    const env = { ...process.env };
    p.envNames.forEach((key, i) => { env[key] = p.envValues[i]; });
    const child = spawn(p.exe, p.args, { cwd: p.cwd, env, stdio: 'ignore' });
    let started = false;
    const timer = setTimeout(() => { started = true; report({ status: 'started' }); }, 1500);
    child.once('error', () => {
      clearTimeout(timer);
      report({ error: '无法启动项目工具，请检查文件权限及依赖。' });
      terminate();
    });
    child.once('exit', (code, signal) => {
      clearTimeout(timer);
      if (!started) report({ error: '启动进程在观察期内退出：' + (code ?? signal) });
      terminate();
    });
  } catch (error) {
    server.close();
    throw error;
  }
}
