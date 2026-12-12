import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import tls from 'node:tls';
import crypto from 'node:crypto';
import { execFile, spawn } from 'node:child_process';

export const WIREPROXY_VERSION = 'v1.1.3';

export const WIREPROXY_TARGETS = {
  'win32-x64': {
    asset: 'wireproxy_windows_amd64.tar.gz',
    sha256: 'bce041ea9fe0f8a3351301dcbe29cdf6a523bb25cf9c62f17ebb5699a8051d0f',
    binInArchive: 'wireproxy.exe',
    targetBinName: 'wireproxy-clonepc.exe'
  },
  'win32-ia32': {
    asset: 'wireproxy_windows_386.tar.gz',
    sha256: '512bd0b724ef50125f00b6d7e978009caa359066ab7f777ae473f734278f326e',
    binInArchive: 'wireproxy.exe',
    targetBinName: 'wireproxy-clonepc.exe'
  },
  'linux-x64': {
    asset: 'wireproxy_linux_amd64.tar.gz',
    sha256: 'e88c1d090740373fc606c1bafd81d9a5eadc642cce5667616e20e9d7a444f51c',
    binInArchive: 'wireproxy',
    targetBinName: 'wireproxy-clonepc'
  },
  'darwin-arm64': {
    asset: 'wireproxy_darwin_arm64.tar.gz',
    sha256: '28d34342c48c309b628d9c06ab4efc05b82fba49821f360605c02139c02547a5',
    binInArchive: 'wireproxy',
    targetBinName: 'wireproxy-clonepc'
  },
  'darwin-x64': {
    asset: 'wireproxy_darwin_amd64.tar.gz',
    sha256: '5d89742a0f381d9508d3ad828a0d300dceee24fa49015427eaff42a23f7a50bd',
    binInArchive: 'wireproxy',
    targetBinName: 'wireproxy-clonepc'
  }
};

const WARP_FALLBACK_PORTS = [2408, 4500, 500];
const MAX_ACCOUNTS_PER_IP_SAFE = 8;

export function getWireproxyTargetSpec(platform = process.platform, arch = process.arch) {
  return WIREPROXY_TARGETS[`${platform}-${arch}`] || null;
}

/**
 * Generates an X25519 WireGuard private/public keypair in base64 (32 bytes each).
 */
export function generateWireGuardKeyPair() {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('x25519');
  const privDer = privateKey.export({ type: 'pkcs8', format: 'der' });
  const pubDer = publicKey.export({ type: 'spki', format: 'der' });
  return {
    privateKey: privDer.subarray(-32).toString('base64'),
    publicKey: pubDer.subarray(-32).toString('base64')
  };
}

/**
 * Parses Cloudflare `/cdn-cgi/trace` plain-text response.
 */
export function parseCloudflareTrace(text = '') {
  const out = { ip: '', warp: '', colo: '', loc: '' };
  const lines = String(text || '').split(/\r?\n/);
  for (const line of lines) {
    const idx = line.indexOf('=');
    if (idx <= 0) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    const val = line.slice(idx + 1).trim();
    if (key in out) out[key] = val;
  }
  return out;
}

/**
 * Builds an IPv4-only wireproxy INI config with local loopback SOCKS5 listener.
 */
export function buildWireproxyConfig({
  privateKey,
  ipv4 = '172.16.0.2',
  peerPublicKey,
  endpointHost = 'engage.cloudflareclient.com',
  endpointPort = 2408,
  socksPort
}) {
  const cleanHost = String(endpointHost || 'engage.cloudflareclient.com').trim().replace(/:\d+$/, '');
  const cleanPort = Number(endpointPort) || 2408;
  const cleanAddr = String(ipv4 || '172.16.0.2').trim().split('/')[0];
  return [
    '[Interface]',
    `PrivateKey = ${String(privateKey || '').trim()}`,
    `Address = ${cleanAddr}/32`,
    'DNS = 1.1.1.1',
    'MTU = 1280',
    '',
    '[Peer]',
    `PublicKey = ${String(peerPublicKey || '').trim()}`,
    `Endpoint = ${cleanHost}:${cleanPort}`,
    'AllowedIPs = 0.0.0.0/0',
    'PersistentKeepalive = 25',
    '',
    '[Resolve]',
    'ResolveStrategy = ipv4',
    '',
    '[Socks5]',
    `BindAddress = 127.0.0.1:${Number(socksPort)}`,
    ''
  ].join('\n');
}

function decodeChunkedBody(rawBuf) {
  let offset = 0;
  const chunks = [];
  while (offset < rawBuf.length) {
    const crlf = rawBuf.indexOf('\r\n', offset);
    if (crlf === -1) break;
    const sizeHex = rawBuf.subarray(offset, crlf).toString('ascii').split(';')[0].trim();
    const size = Number.parseInt(sizeHex, 16);
    if (!Number.isFinite(size) || size <= 0) break;
    const dataStart = crlf + 2;
    const dataEnd = Math.min(rawBuf.length, dataStart + size);
    chunks.push(rawBuf.subarray(dataStart, dataEnd));
    offset = dataEnd + 2;
  }
  return Buffer.concat(chunks).toString('utf8');
}

/**
 * Sends a single HTTPS request through a local no-auth SOCKS5 proxy using remote domain resolution (ATYP=0x03).
 */
export function socks5HttpsRequest({
  socksHost = '127.0.0.1',
  socksPort,
  targetHost,
  targetPort = 443,
  method = 'GET',
  path: reqPath = '/',
  timeoutMs = 8000
}) {
  return new Promise((resolve, reject) => {
    const hostBuf = Buffer.from(String(targetHost || '').trim(), 'utf8');
    if (hostBuf.length === 0 || hostBuf.length > 255) {
      return reject(new Error('Invalid targetHost'));
    }

    let settled = false;
    let tcpSock = null;
    let tlsSock = null;
    const finish = (err, val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { tlsSock?.destroy(); } catch {}
      try { tcpSock?.destroy(); } catch {}
      if (err) reject(err);
      else resolve(val);
    };

    const timer = setTimeout(() => {
      finish(new Error(`SOCKS5 timeout (${timeoutMs}ms) connecting ${targetHost}`));
    }, timeoutMs);

    tcpSock = net.createConnection({ host: socksHost, port: Number(socksPort) });
    tcpSock.setNoDelay(true);
    tcpSock.on('error', (err) => finish(err));

    let stage = 'greeting';
    let rx = Buffer.alloc(0);

    const startTlsHttp = () => {
      try {
        const cleanTarget = String(targetHost).trim();
        const tlsOpts = { socket: tcpSock };
        if (net.isIP(cleanTarget)) {
          tlsOpts.host = cleanTarget;
        } else {
          tlsOpts.servername = cleanTarget;
        }
        tlsSock = tls.connect(tlsOpts);
      } catch (err) {
        return finish(err);
      }
      tlsSock.on('error', (err) => finish(err));

      const rawChunks = [];
      tlsSock.on('secureConnect', () => {
        const reqText = [
          `${String(method || 'GET').toUpperCase()} ${reqPath || '/'} HTTP/1.1`,
          `Host: ${targetHost}`,
          'User-Agent: ClonePC-AutoWarp/1.0',
          'Accept: */*',
          'Connection: close',
          '',
          ''
        ].join('\r\n');
        tlsSock.write(reqText);
      });
      tlsSock.on('data', (chunk) => rawChunks.push(chunk));
      tlsSock.on('end', () => {
        const raw = Buffer.concat(rawChunks);
        const sepIdx = raw.indexOf('\r\n\r\n');
        if (sepIdx === -1) {
          return finish(new Error(`Invalid HTTPS response from ${targetHost}`));
        }
        const headerText = raw.subarray(0, sepIdx).toString('latin1');
        const bodyBuf = raw.subarray(sepIdx + 4);
        const statusLine = headerText.split('\r\n')[0] || '';
        const m = statusLine.match(/^HTTP\/\d\.\d\s+(\d{3})/);
        const statusCode = m ? Number(m[1]) : 0;
        const isChunked = /\r\ntransfer-encoding:\s*chunked/i.test(headerText);
        const body = isChunked ? decodeChunkedBody(bodyBuf) : bodyBuf.toString('utf8');
        finish(null, { statusCode, headersText: headerText, body });
      });
    };

    tcpSock.on('connect', () => {
      // SOCKS5 greeting: VER=5, NMETHODS=1, METHOD=0 (no auth)
      tcpSock.write(Buffer.from([0x05, 0x01, 0x00]));
    });

    tcpSock.on('data', (chunk) => {
      if (stage === 'tls') return;
      rx = Buffer.concat([rx, chunk]);
      if (stage === 'greeting') {
        if (rx.length < 2) return;
        if (rx[0] !== 0x05 || rx[1] !== 0x00) {
          return finish(new Error(`SOCKS5 auth failed (${rx[0]}, ${rx[1]})`));
        }
        rx = rx.subarray(2);
        stage = 'connect';
        const portBuf = Buffer.alloc(2);
        portBuf.writeUInt16BE(Number(targetPort) || 443, 0);
        const req = Buffer.concat([
          Buffer.from([0x05, 0x01, 0x00, 0x03, hostBuf.length]),
          hostBuf,
          portBuf
        ]);
        tcpSock.write(req);
        if (rx.length === 0) return;
      }

      if (stage === 'connect') {
        if (rx.length < 4) return;
        if (rx[0] !== 0x05 || rx[1] !== 0x00) {
          return finish(new Error(`SOCKS5 CONNECT rejected (REP=${rx[1]})`));
        }
        let replyLen = 4;
        const atyp = rx[3];
        if (atyp === 0x01) replyLen += 4 + 2;
        else if (atyp === 0x04) replyLen += 16 + 2;
        else if (atyp === 0x03) {
          if (rx.length < 5) return;
          replyLen += 1 + rx[4] + 2;
        } else {
          return finish(new Error(`SOCKS5 unknown ATYP=${atyp}`));
        }
        if (rx.length < replyLen) return;
        stage = 'tls';
        tcpSock.removeAllListeners('data');
        startTlsHttp();
      }
    });
  });
}

/**
 * Filters verified tunnels so every kept tunnel has a unique valid exit IPv4 distinct from hostDirectIp.
 */
export function dedupeVerifiedTunnels(tunnels = [], hostDirectIp = '') {
  const seenIps = new Set();
  const hostIp = String(hostDirectIp || '').trim();
  if (hostIp) seenIps.add(hostIp);
  const kept = [];
  for (const t of tunnels) {
    const ip = String(t?.exitIp || '').trim();
    if (!ip || seenIps.has(ip)) continue;
    seenIps.add(ip);
    kept.push(t);
  }
  return kept;
}

/**
 * Maps overflow `direct` accounts onto active runtime WARP groups without mutating stored accounts/proxyGroups.
 */
export function buildEffectiveTopology({
  accounts = [],
  proxyGroups = [],
  activeWarpGroups = [],
  runningEffectiveGroupById = new Map(),
  settings = {}
}) {
  const capPerIp = Math.max(1, Math.min(MAX_ACCOUNTS_PER_IP_SAFE, Number(settings.maxAccountsPerIp) || MAX_ACCOUNTS_PER_IP_SAFE));
  const persistedById = new Map((proxyGroups || []).map((g) => [g.id, g]));
  const effectiveProxyGroups = [...(proxyGroups || []), ...(activeWarpGroups || [])];
  const effectiveById = new Map(effectiveProxyGroups.map((g) => [g.id, g]));
  const poolIds = ['direct', ...(activeWarpGroups || []).map((g) => g.id)];

  const effectiveGroupByAccountId = new Map();
  const effectiveProxyNameByAccountId = new Map();
  const poolCount = new Map(poolIds.map((id) => [id, 0]));

  // Pass 1: preserve manual proxy assignments and sticky active runtime assignments
  const unassignedDirect = [];
  for (const acc of accounts) {
    const rawPid = String(acc.proxyGroupId || 'direct').trim() || 'direct';
    const isDirectOrMissing = rawPid === 'direct' || !persistedById.has(rawPid);
    if (!isDirectOrMissing) {
      effectiveGroupByAccountId.set(acc.id, rawPid);
      effectiveProxyNameByAccountId.set(acc.id, persistedById.get(rawPid)?.name || rawPid);
      continue;
    }

    const stickyId = runningEffectiveGroupById instanceof Map ? runningEffectiveGroupById.get(acc.id) : '';
    if (stickyId && effectiveById.has(stickyId) && poolCount.has(stickyId)) {
      effectiveGroupByAccountId.set(acc.id, stickyId);
      effectiveProxyNameByAccountId.set(acc.id, effectiveById.get(stickyId)?.name || stickyId);
      if (acc.enabled) poolCount.set(stickyId, (poolCount.get(stickyId) || 0) + 1);
      continue;
    }

    if (!acc.enabled || (activeWarpGroups || []).length === 0) {
      effectiveGroupByAccountId.set(acc.id, 'direct');
      effectiveProxyNameByAccountId.set(acc.id, effectiveById.get('direct')?.name || 'IP Gốc');
      if (acc.enabled) poolCount.set('direct', (poolCount.get('direct') || 0) + 1);
      continue;
    }

    unassignedDirect.push(acc);
  }

  // Pass 2: assign enabled direct accounts across [direct, auto-warp-1, ...], prioritizing MAIN & keepRunning on direct
  if (unassignedDirect.length > 0) {
    const ordered = unassignedDirect
      .map((acc, idx) => ({ acc, idx }))
      .sort((a, b) => {
        const aScore = a.acc.role === 'MAIN' ? 0 : (a.acc.keepRunningAfterDaily ? 1 : 2);
        const bScore = b.acc.role === 'MAIN' ? 0 : (b.acc.keepRunningAfterDaily ? 1 : 2);
        return aScore !== bScore ? aScore - bScore : a.idx - b.idx;
      })
      .map((x) => x.acc);

    for (const acc of ordered) {
      let chosenPool = '';
      for (const pid of poolIds) {
        if ((poolCount.get(pid) || 0) < capPerIp) {
          chosenPool = pid;
          break;
        }
      }
      if (!chosenPool) {
        // Balanced round-robin overflow when total > 8 * pools.length
        chosenPool = poolIds.reduce((best, pid) =>
          (poolCount.get(pid) || 0) < (poolCount.get(best) || 0) ? pid : best
        , poolIds[0]);
      }
      poolCount.set(chosenPool, (poolCount.get(chosenPool) || 0) + 1);
      effectiveGroupByAccountId.set(acc.id, chosenPool);
      effectiveProxyNameByAccountId.set(acc.id, effectiveById.get(chosenPool)?.name || chosenPool);
    }
  }

  const effectiveAccounts = accounts.map((acc) => {
    const effId = effectiveGroupByAccountId.get(acc.id) || 'direct';
    return effId === acc.proxyGroupId ? acc : { ...acc, proxyGroupId: effId };
  });

  return {
    accounts: effectiveAccounts,
    proxyGroups: effectiveProxyGroups,
    effectiveGroupByAccountId,
    effectiveProxyNameByAccountId
  };
}

/**
 * Expands the legacy default 8-tab cap safely when Auto-WARP adds verified independent IPs on >=12GB RAM hosts.
 */
export function computeEffectiveMaxTabs({
  settings = {},
  activeWarpCount = 0,
  totalRamGb = os.totalmem() / 1073741824,
  freeRamGb = os.freemem() / 1073741824
}) {
  const configured = Number(settings.maxConcurrentTabs ?? MAX_ACCOUNTS_PER_IP_SAFE);
  if (!Number.isFinite(configured) || configured <= 0) return 0;
  if (activeWarpCount <= 0 || settings.autoWarpEnabled === false) return configured;
  if (configured !== MAX_ACCOUNTS_PER_IP_SAFE) return configured;
  if (totalRamGb < 12 || freeRamGb < 1.2) return configured;
  const target = MAX_ACCOUNTS_PER_IP_SAFE * (1 + activeWarpCount);
  const ramSafeCap = Math.max(MAX_ACCOUNTS_PER_IP_SAFE, Math.floor((totalRamGb - 4) / 0.5));
  return Math.max(configured, Math.min(target, ramSafeCap));
}

function getFreeLoopbackPort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

function findFileRecursive(dir, fileName) {
  if (!fs.existsSync(dir)) return '';
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const nested = findFileRecursive(full, fileName);
      if (nested) return nested;
    } else if (entry.name.toLowerCase() === fileName.toLowerCase()) {
      return full;
    }
  }
  return '';
}

function execFileAsync(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { windowsHide: true, ...opts }, (err, stdout, stderr) => {
      if (err) {
        const msg = String(stderr || stdout || err.message || '').trim();
        return reject(new Error(msg || err.message));
      }
      resolve({ stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}

export class AutoWarpManager {
  constructor({ dataDir, gameUrl = 'https://volamidle.pages.dev', onLog = null, onChange = null } = {}) {
    this.dataDir = dataDir;
    this.gameUrl = gameUrl;
    this.onLog = typeof onLog === 'function' ? onLog : null;
    this.onChange = typeof onChange === 'function' ? onChange : null;

    this.binDir = path.join(dataDir, 'bin');
    this.warpDir = path.join(dataDir, 'warp');
    this.profilesPath = path.join(this.warpDir, 'profiles.json');
    this.pidsPath = path.join(this.warpDir, 'pids.json');

    this.state = 'IDLE'; // IDLE | PREPARING | READY | FALLBACK
    this.lastError = '';
    this.hostDirectIp = '';
    this.hostIpCheckedAt = 0;
    this.tunnels = []; // { index, groupId, socksPort, exitIp, colo, portUsed, profileIndex, confPath, proc, stderrTail }
    this._mutex = Promise.resolve();
    this._stopping = false;
  }

  _log(msg, level = 'info') {
    if (this.onLog) this.onLog(msg, level);
  }

  _emit() {
    if (this.onChange) this.onChange(this.getStatus());
  }

  _ensureDirs() {
    fs.mkdirSync(this.binDir, { recursive: true });
    fs.mkdirSync(this.warpDir, { recursive: true });
  }

  getBinaryPath() {
    const spec = getWireproxyTargetSpec();
    return spec ? path.join(this.binDir, spec.targetBinName) : '';
  }

  _loadProfiles() {
    try {
      if (!fs.existsSync(this.profilesPath)) return [];
      const parsed = JSON.parse(fs.readFileSync(this.profilesPath, 'utf8'));
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  _saveProfiles(list) {
    this._ensureDirs();
    const tmp = `${this.profilesPath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(list, null, 2), 'utf8');
    fs.renameSync(tmp, this.profilesPath);
  }

  _savePids() {
    try {
      this._ensureDirs();
      const pids = this.tunnels
        .map((t) => t.proc?.pid)
        .filter((pid) => Number.isInteger(pid) && pid > 0);
      fs.writeFileSync(this.pidsPath, JSON.stringify({ pids, updatedAt: Date.now() }), 'utf8');
    } catch {}
  }

  /**
   * Synchronous/best-effort orphan cleanup using saved PID lockfile and verified executable name.
   */
  cleanupOrphanProcesses() {
    let savedPids = [];
    try {
      if (fs.existsSync(this.pidsPath)) {
        const parsed = JSON.parse(fs.readFileSync(this.pidsPath, 'utf8'));
        if (Array.isArray(parsed?.pids)) savedPids = parsed.pids;
      }
    } catch {}

    const binName = path.basename(this.getBinaryPath() || 'wireproxy-clonepc.exe').toLowerCase();
    for (const pid of savedPids) {
      if (!Number.isInteger(pid) || pid <= 0) continue;
      try {
        if (process.platform === 'win32') {
          execFile('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], { windowsHide: true }, (err, stdout) => {
            if (err || !stdout) return;
            if (stdout.toLowerCase().includes(binName)) {
              execFile('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, () => {});
            }
          });
        } else {
          process.kill(pid, 'SIGKILL');
        }
      } catch {}
    }
    try {
      if (fs.existsSync(this.pidsPath)) {
        fs.writeFileSync(this.pidsPath, JSON.stringify({ pids: [], updatedAt: Date.now() }), 'utf8');
      }
    } catch {}
  }

  async ensureBinary() {
    const spec = getWireproxyTargetSpec();
    if (!spec) {
      throw new Error(`Không hỗ trợ Auto-WARP trên nền tảng ${process.platform}-${process.arch}`);
    }
    const binPath = path.join(this.binDir, spec.targetBinName);
    if (fs.existsSync(binPath)) return binPath;

    this._ensureDirs();
    const url = `https://github.com/pufferffish/wireproxy/releases/download/${WIREPROXY_VERSION}/${spec.asset}`;
    this._log(`☁️ Đang tải Auto-WARP engine (wireproxy ${WIREPROXY_VERSION}, ~4.2MB)...`);
    const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(60_000) });
    if (!res.ok) {
      throw new Error(`Tải wireproxy thất bại (HTTP ${res.status})`);
    }
    const arrBuf = await res.arrayBuffer();
    const fileBuf = Buffer.from(arrBuf);
    const actualSha = crypto.createHash('sha256').update(fileBuf).digest('hex').toLowerCase();
    if (actualSha !== spec.sha256.toLowerCase()) {
      throw new Error(`Lỗi kiểm tra toàn vẹn SHA-256 cho ${spec.asset}`);
    }

    const tmpDir = path.join(this.warpDir, `_extract_${Date.now()}`);
    const archivePath = path.join(tmpDir, spec.asset);
    fs.mkdirSync(tmpDir, { recursive: true });
    try {
      fs.writeFileSync(archivePath, fileBuf);
      await execFileAsync('tar', ['-xzf', archivePath, '-C', tmpDir], { timeout: 30_000 });
      const extractedBin = findFileRecursive(tmpDir, spec.binInArchive);
      if (!extractedBin) {
        throw new Error(`Không tìm thấy ${spec.binInArchive} sau khi giải nén`);
      }
      fs.copyFileSync(extractedBin, binPath);
      if (process.platform !== 'win32') {
        fs.chmodSync(binPath, 0o755);
      }
      this._log('✅ Đã cài & xác minh SHA-256 Auto-WARP engine thành công!', 'success');
      return binPath;
    } finally {
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
    }
  }

  async registerWarpProfile() {
    const { privateKey, publicKey } = generateWireGuardKeyPair();
    const res = await fetch('https://api.cloudflareclient.com/v0a2158/reg', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'User-Agent': 'okhttp/3.12.1'
      },
      body: JSON.stringify({
        key: publicKey,
        install_id: '',
        fcm_token: '',
        tos: new Date().toISOString(),
        type: 'Android',
        locale: 'en_US'
      }),
      signal: AbortSignal.timeout(15_000)
    });
    if (!res.ok) {
      throw new Error(`Đăng ký Cloudflare WARP miễn phí lỗi HTTP ${res.status}`);
    }
    const data = await res.json();
    const peer = Array.isArray(data?.config?.peers) ? data.config.peers[0] : null;
    const ipv4 = String(data?.config?.interface?.addresses?.v4 || '172.16.0.2').trim();
    const peerPublicKey = String(peer?.public_key || '').trim();
    const rawHost = String(peer?.endpoint?.host || peer?.endpoint?.v4 || 'engage.cloudflareclient.com').trim();
    const endpointHost = rawHost.replace(/:\d+$/, '') || 'engage.cloudflareclient.com';
    if (!peerPublicKey) {
      throw new Error('Phản hồi Cloudflare WARP thiếu peer public_key');
    }
    return {
      id: String(data?.id || ''),
      privateKey,
      publicKey,
      ipv4,
      peerPublicKey,
      endpointHost,
      createdAt: new Date().toISOString()
    };
  }

  async fetchHostDirectIp(force = false) {
    if (!force && this.hostDirectIp && (Date.now() - this.hostIpCheckedAt) < 10 * 60_000) {
      return this.hostDirectIp;
    }
    try {
      const r = await fetch('https://1.1.1.1/cdn-cgi/trace', { signal: AbortSignal.timeout(6000) });
      if (r.ok) {
        const tr = parseCloudflareTrace(await r.text());
        if (tr.ip) {
          this.hostDirectIp = tr.ip;
          this.hostIpCheckedAt = Date.now();
          return tr.ip;
        }
      }
    } catch {}
    try {
      const r2 = await fetch('https://api.ipify.org', { signal: AbortSignal.timeout(6000) });
      if (r2.ok) {
        const ip = (await r2.text()).trim();
        if (ip) {
          this.hostDirectIp = ip;
          this.hostIpCheckedAt = Date.now();
          return ip;
        }
      }
    } catch {}
    return this.hostDirectIp;
  }

  async _killTunnelProc(tunnel) {
    const proc = tunnel?.proc;
    if (!proc) return;
    if (proc.exitCode !== null) return;
    if (process.platform === 'win32' && proc.pid) {
      await new Promise((resolve) => {
        execFile('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { windowsHide: true }, () => resolve());
      });
    } else {
      try { proc.kill('SIGKILL'); } catch {}
    }
  }

  async _verifyTunnel(socksPort, gameUrl) {
    const traceRes = await socks5HttpsRequest({
      socksPort,
      targetHost: 'www.cloudflare.com',
      method: 'GET',
      path: '/cdn-cgi/trace',
      timeoutMs: 7000
    });
    if (traceRes.statusCode !== 200) {
      throw new Error(`Trace HTTP ${traceRes.statusCode}`);
    }
    const tr = parseCloudflareTrace(traceRes.body);
    if (!tr.ip || (tr.warp !== 'on' && tr.warp !== 'plus')) {
      throw new Error(`WARP chưa kích hoạt (warp=${tr.warp || '?'})`);
    }
    const u = new URL(gameUrl || this.gameUrl || 'https://volamidle.pages.dev');
    const gameRes = await socks5HttpsRequest({
      socksPort,
      targetHost: u.hostname,
      targetPort: u.port ? Number(u.port) : 443,
      method: 'HEAD',
      path: '/',
      timeoutMs: 8000
    });
    if (gameRes.statusCode < 200 || gameRes.statusCode >= 400) {
      throw new Error(`Server game trả HTTP ${gameRes.statusCode} qua WARP`);
    }
    return { exitIp: tr.ip, colo: tr.colo || '', warp: tr.warp };
  }

  async _spawnAndVerifyProfile({ binPath, profile, tunnelIndex, socksPortOverride = 0, gameUrl }) {
    const portsToTry = WARP_FALLBACK_PORTS;
    let lastErr = null;
    for (const endpointPort of portsToTry) {
      const socksPort = socksPortOverride || await getFreeLoopbackPort();
      const confPath = path.join(this.warpDir, `warp-${tunnelIndex}.conf`);
      const confText = buildWireproxyConfig({
        privateKey: profile.privateKey,
        ipv4: profile.ipv4,
        peerPublicKey: profile.peerPublicKey,
        endpointHost: profile.endpointHost,
        endpointPort,
        socksPort
      });
      fs.writeFileSync(confPath, confText, 'utf8');

      const stderrTail = [];
      const proc = spawn(binPath, ['-c', confPath, '-s'], {
        stdio: ['ignore', 'ignore', 'pipe'],
        windowsHide: true
      });
      proc.stderr?.on('data', (d) => {
        const s = String(d || '').trim();
        if (s) {
          stderrTail.push(s.slice(0, 180));
          if (stderrTail.length > 5) stderrTail.shift();
        }
      });

      const tunnel = {
        index: tunnelIndex,
        groupId: `auto-warp-${tunnelIndex}`,
        socksPort,
        exitIp: '',
        colo: '',
        portUsed: endpointPort,
        profile,
        confPath,
        proc,
        stderrTail
      };

      // Small warmup then verify SOCKS5 + trace + game reachability
      try {
        await new Promise((r) => setTimeout(r, 900));
        if (proc.exitCode !== null) {
          throw new Error(stderrTail.join(' | ') || `wireproxy thoát (code ${proc.exitCode})`);
        }
        const verified = await this._verifyTunnel(socksPort, gameUrl);
        tunnel.exitIp = verified.exitIp;
        tunnel.colo = verified.colo;
        return tunnel;
      } catch (err) {
        lastErr = err;
        await this._killTunnelProc(tunnel);
      }
    }
    throw lastErr || new Error('Không thể kết nối Cloudflare WARP trên mọi cổng');
  }

  async ensureTunnels({ neededCount = 0, gameUrl = this.gameUrl } = {}) {
    const run = async () => {
      if (this._stopping) return this.getActiveProxyGroups();
      this.gameUrl = gameUrl || this.gameUrl;
      const target = Math.max(0, Math.min(3, Number(neededCount) || 0));

      if (target === 0) {
        if (this.tunnels.length > 0) {
          await this._stopAllInternal();
        }
        this.state = 'IDLE';
        this.lastError = '';
        this._emit();
        return [];
      }

      // Trim excess tunnels if neededCount shrunk
      if (this.tunnels.length > target) {
        const toDrop = this.tunnels.splice(target);
        await Promise.all(toDrop.map((t) => this._killTunnelProc(t)));
        this._savePids();
      }

      if (this.tunnels.length === target) {
        this.state = 'READY';
        return this.getActiveProxyGroups();
      }

      this.state = 'PREPARING';
      this.lastError = '';
      this._emit();

      try {
        const binPath = await this.ensureBinary();
        const hostIp = await this.fetchHostDirectIp();
        const profiles = this._loadProfiles();

        while (this.tunnels.length < target && !this._stopping) {
          const nextIdx = this.tunnels.length + 1;
          let prof = profiles[nextIdx - 1];
          if (!prof) {
            prof = await this.registerWarpProfile();
            profiles.push(prof);
            this._saveProfiles(profiles);
          }

          let tunnel;
          try {
            tunnel = await this._spawnAndVerifyProfile({ binPath, profile: prof, tunnelIndex: nextIdx, gameUrl: this.gameUrl });
          } catch (err) {
            // Re-register once in case saved profile key expired or endpoint rotated
            const freshProf = await this.registerWarpProfile();
            profiles[nextIdx - 1] = freshProf;
            this._saveProfiles(profiles);
            tunnel = await this._spawnAndVerifyProfile({ binPath, profile: freshProf, tunnelIndex: nextIdx, gameUrl: this.gameUrl });
          }

          const candidateList = [...this.tunnels, tunnel];
          const deduped = dedupeVerifiedTunnels(candidateList, hostIp);
          if (deduped.length < candidateList.length) {
            await this._killTunnelProc(tunnel);
            this._log(
              `⚠️ Auto-WARP #${nextIdx} ra trùng IP (${tunnel.exitIp}) → tự hủy để đảm bảo ≤ 8 acc/IP thật!`,
              'warn'
            );
            break;
          }

          this.tunnels.push(tunnel);
          this._savePids();
          this._log(
            `☁️ Auto-WARP #${tunnel.index} sẵn sàng: ${tunnel.exitIp}${tunnel.colo ? ` (${tunnel.colo})` : ''} → mở thêm +8 slot (${8 * (1 + this.tunnels.length)} acc song song)`,
            'success'
          );
        }

        this.state = this.tunnels.length > 0 ? 'READY' : 'FALLBACK';
        if (this.tunnels.length === 0 && !this.lastError) {
          this.lastError = 'Không mở được tunnel WARP khác IP gốc';
        }
        this._emit();
        return this.getActiveProxyGroups();
      } catch (err) {
        this.lastError = err.message;
        this.state = this.tunnels.length > 0 ? 'READY' : 'FALLBACK';
        this._log(`⚠️ Auto-WARP tạm lùi về Xoay ca IP Gốc: ${err.message}`, 'warn');
        this._emit();
        return this.getActiveProxyGroups();
      }
    };

    const next = this._mutex.then(run, run);
    this._mutex = next.catch(() => {});
    return next;
  }

  /**
   * Restarts any crashed wireproxy tunnel on the exact same loopback port so existing BrowserContexts recover.
   */
  async checkHealthAndRecover() {
    if (this._stopping || this.tunnels.length === 0) return;
    const binPath = this.getBinaryPath();
    if (!binPath || !fs.existsSync(binPath)) return;

    for (let i = 0; i < this.tunnels.length; i++) {
      const t = this.tunnels[i];
      if (!t.proc || t.proc.exitCode === null) continue;
      this._log(`🔄 Auto-WARP #${t.index} bị ngắt, đang tự khởi động lại trên cổng ${t.socksPort}...`, 'warn');
      try {
        const restarted = await this._spawnAndVerifyProfile({
          binPath,
          profile: t.profile,
          tunnelIndex: t.index,
          socksPortOverride: t.socksPort,
          gameUrl: this.gameUrl
        });
        this.tunnels[i] = restarted;
        this._savePids();
      } catch (err) {
        this._log(`⚠️ Không khôi phục được Auto-WARP #${t.index}: ${err.message}`, 'warn');
      }
    }
  }

  getActiveProxyGroups() {
    return this.tunnels.map((t) => ({
      id: t.groupId,
      name: `☁️ Auto-WARP #${t.index} (${t.exitIp})`,
      proxyUrl: `socks5://127.0.0.1:${t.socksPort}`,
      username: '',
      password: '',
      maxOnline: MAX_ACCOUNTS_PER_IP_SAFE,
      autoManaged: true,
      exitIp: t.exitIp,
      colo: t.colo
    }));
  }

  getStatus() {
    return {
      state: this.state,
      activeCount: this.tunnels.length,
      hostDirectIp: this.hostDirectIp,
      lastError: this.lastError,
      tunnels: this.tunnels.map((t) => ({
        index: t.index,
        groupId: t.groupId,
        socksPort: t.socksPort,
        exitIp: t.exitIp,
        colo: t.colo,
        portUsed: t.portUsed,
        alive: Boolean(t.proc && t.proc.exitCode === null)
      }))
    };
  }

  async _stopAllInternal() {
    const list = [...this.tunnels];
    this.tunnels = [];
    await Promise.all(list.map((t) => this._killTunnelProc(t)));
    this._savePids();
  }

  async stopAll() {
    this._stopping = true;
    const op = this._mutex.then(async () => {
      await this._stopAllInternal();
      this.state = 'IDLE';
      this.lastError = '';
      this._emit();
    });
    this._mutex = op.catch(() => {});
    try {
      await op;
    } finally {
      this._stopping = false;
    }
  }
}
