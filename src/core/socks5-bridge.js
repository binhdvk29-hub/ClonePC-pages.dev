import net from 'node:net';
import tls from 'node:tls';
import { parseCloudflareTrace, socks5HttpsRequest } from './auto-warp.js';

function isAuthenticatedSocks5Group(group) {
  const rawUrl = String(group?.proxyUrl || '').trim();
  return /^socks5:\/\//i.test(rawUrl) && Boolean(group?.username || group?.password);
}

function buildBridgeSig(group) {
  return `${String(group?.proxyUrl || '').trim()}|${String(group?.username || '')}|${String(group?.password || '')}`;
}

function socks5ReplyLen(buf) {
  if (!buf || buf.length < 4) return -1;
  const atyp = buf[3];
  if (atyp === 0x01) return 10;
  if (atyp === 0x04) return 22;
  if (atyp === 0x03) {
    if (buf.length < 5) return -1;
    return 5 + buf[4] + 2;
  }
  return -2;
}

function createSocksErrorReply(rep = 0x01) {
  return Buffer.from([0x05, rep, 0x00, 0x01, 0, 0, 0, 0, 0, 0]);
}

/**
 * Proxies one local no-auth Chromium SOCKS5 connection through an authenticated upstream SOCKS5 (RFC 1929).
 */
function handleClientSocket(clientSock, { remoteHost, remotePort, username, password, onStats = null }) {
  clientSock.setNoDelay(true);
  let upstreamSock = null;
  let closed = false;
  let upStage = 'greeting';

  const cleanup = () => {
    if (closed) return;
    closed = true;
    try { clientSock.destroy(); } catch {}
    try { upstreamSock?.destroy(); } catch {}
  };

  clientSock.on('error', cleanup);
  clientSock.on('close', cleanup);

  let clientStage = 'greeting';
  let cBuf = Buffer.alloc(0);
  let connectReqBuf = null;

  const startUpstream = () => {
    upstreamSock = net.createConnection({ host: remoteHost, port: remotePort });
    upstreamSock.setNoDelay(true);
    // Keep 15s timeout active across TCP connect, SOCKS5 greeting, RFC1929 auth, and CONNECT reply
    upstreamSock.setTimeout(15000);

    let uBuf = Buffer.alloc(0);

    const failUpstream = (why = 'SOCKS5 upstream handshake failed') => {
      if (typeof onStats === 'function' && upStage !== 'tunnel') {
        try { onStats('error', why); } catch {}
      }
      if (!closed && clientSock.writable) {
        try { clientSock.end(createSocksErrorReply(0x05)); } catch {}
      }
      cleanup();
    };

    upstreamSock.on('error', (err) => failUpstream(err?.message || 'SOCKS5 socket error'));
    upstreamSock.on('timeout', () => failUpstream('SOCKS5 upstream handshake timeout (15s)'));
    upstreamSock.on('close', cleanup);

    upstreamSock.on('connect', () => {
      // Offer NO AUTH (0x00) and USERNAME/PASSWORD (0x02)
      upstreamSock.write(Buffer.from([0x05, 0x02, 0x00, 0x02]));
    });

    upstreamSock.on('data', (chunk) => {
      if (upStage === 'tunnel') return;
      uBuf = Buffer.concat([uBuf, chunk]);

      if (upStage === 'greeting') {
        if (uBuf.length < 2) return;
        const ver = uBuf[0];
        const method = uBuf[1];
        uBuf = uBuf.subarray(2);
        if (ver !== 0x05 || method === 0xff) {
          return failUpstream(`SOCKS5 greeting rejected (ver=${ver}, method=${method})`);
        }
        if (method === 0x02) {
          upStage = 'auth';
          const uBytes = Buffer.from(String(username || ''), 'utf8');
          const pBytes = Buffer.from(String(password || ''), 'utf8');
          if (uBytes.length > 255 || pBytes.length > 255) return failUpstream('SOCKS5 auth credential too long');
          upstreamSock.write(Buffer.concat([
            Buffer.from([0x01, uBytes.length]),
            uBytes,
            Buffer.from([pBytes.length]),
            pBytes
          ]));
        } else if (method === 0x00) {
          upStage = 'connect_reply';
          upstreamSock.write(connectReqBuf);
        } else {
          return failUpstream(`SOCKS5 unsupported auth method (${method})`);
        }
      }

      if (upStage === 'auth') {
        if (uBuf.length < 2) return;
        const status = uBuf[1];
        uBuf = uBuf.subarray(2);
        if (status !== 0x00) return failUpstream(`SOCKS5 auth failed (status=${status})`);
        upStage = 'connect_reply';
        upstreamSock.write(connectReqBuf);
      }

      if (upStage === 'connect_reply') {
        const needLen = socks5ReplyLen(uBuf);
        if (needLen === -2) return failUpstream('SOCKS5 invalid CONNECT reply');
        if (needLen === -1 || uBuf.length < needLen) return;
        const reply = uBuf.subarray(0, needLen);
        const leftover = uBuf.subarray(needLen);
        upStage = 'tunnel';
        upstreamSock.setTimeout(0);
        clientSock.removeListener('data', onClientData);
        clientSock.write(reply);
        if (reply[1] !== 0x00) {
          if (typeof onStats === 'function') {
            try { onStats('error', `SOCKS5 CONNECT rejected (rep=${reply[1]})`); } catch {}
          }
          return cleanup();
        }
        if (typeof onStats === 'function') {
          try { onStats('ok', ''); } catch {}
        }
        if (cBuf.length > 0 && upstreamSock.writable) {
          upstreamSock.write(cBuf);
          cBuf = Buffer.alloc(0);
        }
        if (leftover.length > 0 && clientSock.writable) {
          clientSock.write(leftover);
        }
        clientSock.resume();
        clientSock.pipe(upstreamSock);
        upstreamSock.pipe(clientSock);
      }
    });
  };

  function onClientData(chunk) {
    if (clientStage === 'piped') return;
    cBuf = Buffer.concat([cBuf, chunk]);

    if (clientStage === 'greeting') {
      if (cBuf.length < 2) return;
      if (cBuf[0] !== 0x05) return cleanup();
      const nMethods = cBuf[1];
      if (cBuf.length < 2 + nMethods) return;
      cBuf = cBuf.subarray(2 + nMethods);
      clientStage = 'request';
      clientSock.write(Buffer.from([0x05, 0x00]));
    }

    if (clientStage === 'request') {
      const needLen = socks5ReplyLen(cBuf);
      if (needLen === -2) {
        try { clientSock.end(createSocksErrorReply(0x08)); } catch {}
        return cleanup();
      }
      if (needLen === -1 || cBuf.length < needLen) return;
      if (cBuf[0] !== 0x05 || cBuf[1] !== 0x01) {
        try { clientSock.end(createSocksErrorReply(0x07)); } catch {}
        return cleanup();
      }
      connectReqBuf = cBuf.subarray(0, needLen);
      cBuf = cBuf.subarray(needLen);
      clientStage = 'piped';
      clientSock.pause();
      startUpstream();
    }
  }

  clientSock.on('data', onClientData);
}

function httpConnectHttpsRequest({
  proxyUrl,
  username = '',
  password = '',
  targetHost,
  targetPort = 443,
  method = 'GET',
  path: reqPath = '/',
  timeoutMs = 8000
}) {
  return new Promise((resolve, reject) => {
    const u = new URL(proxyUrl);
    const pHost = u.hostname;
    const pPort = Number(u.port) || 8080;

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
      finish(new Error(`HTTP proxy timeout (${timeoutMs}ms) connecting ${targetHost}`));
    }, timeoutMs);

    tcpSock = net.createConnection({ host: pHost, port: pPort });
    tcpSock.setNoDelay(true);
    tcpSock.on('error', (err) => finish(err));

    const connectLines = [
      `CONNECT ${targetHost}:${targetPort} HTTP/1.1`,
      `Host: ${targetHost}:${targetPort}`,
      'Proxy-Connection: keep-alive'
    ];
    if (username || password) {
      const token = Buffer.from(`${username}:${password}`, 'utf8').toString('base64');
      connectLines.push(`Proxy-Authorization: Basic ${token}`);
    }
    connectLines.push('', '');

    let headBuf = Buffer.alloc(0);
    const onConnectData = (chunk) => {
      headBuf = Buffer.concat([headBuf, chunk]);
      const sep = headBuf.indexOf('\r\n\r\n');
      if (sep === -1) return;
      tcpSock.removeListener('data', onConnectData);
      const statusLine = headBuf.subarray(0, sep).toString('latin1').split('\r\n')[0] || '';
      const m = statusLine.match(/^HTTP\/\d\.\d\s+(\d{3})/);
      const code = m ? Number(m[1]) : 0;
      if (code < 200 || code >= 300) {
        return finish(new Error(`HTTP proxy CONNECT failed (${statusLine || 'unknown'})`));
      }

      const tlsOpts = { socket: tcpSock };
      if (net.isIP(targetHost)) tlsOpts.host = targetHost;
      else tlsOpts.servername = targetHost;
      tlsSock = tls.connect(tlsOpts);
      tlsSock.on('error', (err) => finish(err));
      const rawChunks = [];
      tlsSock.on('secureConnect', () => {
        tlsSock.write([
          `${String(method || 'GET').toUpperCase()} ${reqPath || '/'} HTTP/1.1`,
          `Host: ${targetHost}`,
          'User-Agent: ClonePC-ProxyTest/1.0',
          'Accept: */*',
          'Connection: close',
          '',
          ''
        ].join('\r\n'));
      });
      tlsSock.on('data', (c) => rawChunks.push(c));
      tlsSock.on('end', () => {
        const raw = Buffer.concat(rawChunks);
        const sIdx = raw.indexOf('\r\n\r\n');
        if (sIdx === -1) return finish(new Error(`Invalid HTTPS response from ${targetHost}`));
        const hText = raw.subarray(0, sIdx).toString('latin1');
        const bText = raw.subarray(sIdx + 4).toString('utf8');
        const sLine = hText.split('\r\n')[0] || '';
        const sm = sLine.match(/^HTTP\/\d\.\d\s+(\d{3})/);
        finish(null, { statusCode: sm ? Number(sm[1]) : 0, body: bText });
      });
    };

    tcpSock.on('connect', () => tcpSock.write(connectLines.join('\r\n')));
    tcpSock.on('data', onConnectData);
  });
}

/**
 * Maintains zero-auth local loopback SOCKS5 servers so Chromium/Edge can use authenticated SOCKS5 proxies seamlessly.
 */
export class Socks5BridgeManager {
  constructor() {
    this.bridges = new Map();
  }

  async ensureBridge(group) {
    if (!isAuthenticatedSocks5Group(group)) {
      this._closeOne(group?.id);
      return String(group?.proxyUrl || '');
    }
    const sig = buildBridgeSig(group);
    const existing = this.bridges.get(group.id);
    if (existing && existing.sig === sig && existing.server.listening) {
      return `socks5://127.0.0.1:${existing.localPort}`;
    }
    this._closeOne(group.id);

    const u = new URL(group.proxyUrl);
    const remoteHost = u.hostname;
    const remotePort = Number(u.port) || 1080;
    const username = String(group.username || '');
    const password = String(group.password || '');

    const bridgeEntry = {
      server: null,
      localPort: 0,
      sig,
      remoteHost,
      remotePort,
      lastError: '',
      lastErrorAt: 0,
      failCount: 0,
      connectCount: 0
    };
    const server = net.createServer((clientSock) => {
      handleClientSocket(clientSock, {
        remoteHost,
        remotePort,
        username,
        password,
        onStats: (kind, msg) => {
          if (kind === 'ok') {
            bridgeEntry.connectCount++;
            bridgeEntry.lastError = '';
          } else if (kind === 'error') {
            bridgeEntry.failCount++;
            bridgeEntry.lastError = String(msg || 'SOCKS5 lỗi kết nối');
            bridgeEntry.lastErrorAt = Date.now();
          }
        }
      });
    });
    server.unref();
    bridgeEntry.server = server;

    const localPort = await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => {
        server.removeListener('error', reject);
        const addr = server.address();
        resolve(typeof addr === 'object' && addr ? addr.port : 0);
      });
    });
    bridgeEntry.localPort = localPort;

    this.bridges.set(group.id, bridgeEntry);
    return `socks5://127.0.0.1:${localPort}`;
  }

  getEffectiveProxyGroup(group) {
    if (!group || !isAuthenticatedSocks5Group(group)) return group;
    const b = this.bridges.get(group.id);
    if (!b || !b.server?.listening) return group;
    const recentErr = b.lastError && b.lastErrorAt && (Date.now() - b.lastErrorAt) < 120_000
      ? b.lastError
      : '';
    return {
      ...group,
      rawProxyUrl: group.proxyUrl,
      proxyUrl: `socks5://127.0.0.1:${b.localPort}`,
      username: '',
      password: '',
      socksBridged: true,
      lastError: recentErr || group.lastError || ''
    };
  }

  async syncAll(proxyGroups = []) {
    const validIds = new Set();
    for (const g of proxyGroups) {
      if (isAuthenticatedSocks5Group(g)) {
        validIds.add(g.id);
        await this.ensureBridge(g).catch(() => {});
      }
    }
    for (const gid of [...this.bridges.keys()]) {
      if (!validIds.has(gid)) this._closeOne(gid);
    }
  }

  async testProxyGroup(group, { gameUrl = 'https://volamidle.pages.dev', hostDirectIp = '' } = {}) {
    if (!group || !group.proxyUrl) {
      throw new Error('Nhóm này là IP Gốc trực tiếp, không có Proxy.');
    }
    const startAt = Date.now();
    const isSocks = /^socks5:\/\//i.test(group.proxyUrl);
    let traceRes;
    let gameRes;

    if (isSocks) {
      let socksHost = '127.0.0.1';
      let socksPort = 0;
      if (isAuthenticatedSocks5Group(group)) {
        const localUrl = await this.ensureBridge(group);
        socksPort = Number(new URL(localUrl).port);
      } else {
        const u = new URL(group.proxyUrl);
        socksHost = u.hostname;
        socksPort = Number(u.port) || 1080;
      }
      traceRes = await socks5HttpsRequest({
        socksHost,
        socksPort,
        targetHost: 'www.cloudflare.com',
        method: 'GET',
        path: '/cdn-cgi/trace',
        timeoutMs: 8000
      });
      if (traceRes.statusCode !== 200) throw new Error(`Trace HTTP ${traceRes.statusCode}`);
      const gu = new URL(gameUrl || 'https://volamidle.pages.dev');
      gameRes = await socks5HttpsRequest({
        socksHost,
        socksPort,
        targetHost: gu.hostname,
        targetPort: gu.port ? Number(gu.port) : 443,
        method: 'HEAD',
        path: '/',
        timeoutMs: 9000
      });
    } else {
      traceRes = await httpConnectHttpsRequest({
        proxyUrl: group.proxyUrl,
        username: group.username || '',
        password: group.password || '',
        targetHost: 'www.cloudflare.com',
        method: 'GET',
        path: '/cdn-cgi/trace',
        timeoutMs: 8000
      });
      if (traceRes.statusCode !== 200) throw new Error(`Trace HTTP ${traceRes.statusCode}`);
      const gu = new URL(gameUrl || 'https://volamidle.pages.dev');
      gameRes = await httpConnectHttpsRequest({
        proxyUrl: group.proxyUrl,
        username: group.username || '',
        password: group.password || '',
        targetHost: gu.hostname,
        targetPort: gu.port ? Number(gu.port) : 443,
        method: 'HEAD',
        path: '/',
        timeoutMs: 9000
      });
    }

    if (gameRes.statusCode < 200 || gameRes.statusCode >= 400) {
      throw new Error(`Server game trả HTTP ${gameRes.statusCode} qua Proxy`);
    }
    const tr = parseCloudflareTrace(traceRes.body);
    if (!tr.ip) throw new Error('Không lấy được Exit IP từ Proxy');
    return {
      ok: true,
      protocol: isSocks ? 'SOCKS5' : 'HTTP',
      exitIp: tr.ip,
      colo: tr.colo || '',
      hostDirectIp: hostDirectIp || '',
      distinctFromHost: Boolean(tr.ip && (!hostDirectIp || tr.ip !== hostDirectIp)),
      latencyMs: Date.now() - startAt
    };
  }

  _closeOne(groupId) {
    if (!groupId) return;
    const b = this.bridges.get(groupId);
    if (!b) return;
    this.bridges.delete(groupId);
    try { b.server.close(); } catch {}
  }

  async stopAll() {
    for (const gid of [...this.bridges.keys()]) {
      this._closeOne(gid);
    }
  }
}
