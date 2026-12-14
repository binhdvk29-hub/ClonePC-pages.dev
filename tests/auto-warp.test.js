import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import {
  AutoWarpManager,
  MAX_WARP_TUNNELS,
  buildEffectiveTopology,
  buildWireproxyConfig,
  computeEffectiveMaxTabs,
  computeHardwareSpecRecommendation,
  dedupeVerifiedTunnels,
  generateWireGuardKeyPair,
  parseCloudflareTrace,
  parseWireGuardConf
} from '../src/core/auto-warp.js';
import { Socks5BridgeManager } from '../src/core/socks5-bridge.js';
import { ConfigStore, defaultDirectProxyGroup, parseProxyInput } from '../src/config/store.js';
import { buildLoginAndProbeScript } from '../src/inject/login-step.js';
import { canStartAccountOnIp } from '../src/core/shift-scheduler.js';

test('generateWireGuardKeyPair returns valid 32-byte base64 X25519 keys', () => {
  const { privateKey, publicKey } = generateWireGuardKeyPair();
  assert.notEqual(privateKey, publicKey);
  assert.equal(Buffer.from(privateKey, 'base64').length, 32);
  assert.equal(Buffer.from(publicKey, 'base64').length, 32);
});

test('parseCloudflareTrace extracts IP, warp flag, colo, and loc', () => {
  const tr = parseCloudflareTrace('fl=1176f1\nip=104.28.222.5\ncolos=HKG\ncolo=HKG\nloc=HK\nwarp=on\n');
  assert.equal(tr.ip, '104.28.222.5');
  assert.equal(tr.warp, 'on');
  assert.equal(tr.colo, 'HKG');
  assert.equal(tr.loc, 'HK');
});

test('buildWireproxyConfig uses IPv4 ResolveStrategy and local loopback Socks5', () => {
  const ini = buildWireproxyConfig({
    privateKey: 'PRIVKEY==',
    ipv4: '172.16.0.2',
    peerPublicKey: 'PEERKEY==',
    endpointHost: 'engage.cloudflareclient.com:2408',
    endpointPort: 4500,
    socksPort: 40101
  });
  assert.match(ini, /Address = 172\.16\.0\.2\/32/);
  assert.match(ini, /Endpoint = engage\.cloudflareclient\.com:4500/);
  assert.match(ini, /ResolveStrategy = ipv4/);
  assert.match(ini, /BindAddress = 127\.0\.0\.1:40101/);
});

test('dedupeVerifiedTunnels removes host IP match, empty IPs, and duplicate egress IPs', () => {
  const kept = dedupeVerifiedTunnels(
    [
      { groupId: 'auto-warp-1', exitIp: '1.55.95.145' },
      { groupId: 'auto-warp-2', exitIp: '104.28.200.10' },
      { groupId: 'auto-warp-3', exitIp: '104.28.200.10' },
      { groupId: 'auto-warp-4', exitIp: '' },
      { groupId: 'auto-warp-5', exitIp: '104.28.200.22' }
    ],
    '1.55.95.145'
  );
  assert.deepEqual(
    kept.map((t) => t.groupId),
    ['auto-warp-2', 'auto-warp-5']
  );
});

test('buildEffectiveTopology pins MAIN/direct first, routes 9..16 to auto-warp-1, keeps sticky & manual proxies, without mutating inputs', () => {
  const proxyGroups = [
    defaultDirectProxyGroup(),
    { id: 'px-custom', name: 'Private Proxy', proxyUrl: 'http://10.0.0.1:8080', maxOnline: 8 }
  ];
  const warpGroups = [
    { id: 'auto-warp-1', name: '☁️ Auto-WARP #1 (104.28.1.2)', proxyUrl: 'socks5://127.0.0.1:40101', maxOnline: 8, autoManaged: true }
  ];
  const accounts = [];
  for (let i = 1; i <= 15; i++) {
    accounts.push({ id: `c${i}`, username: `c${i}`, role: 'CLONE', enabled: true, proxyGroupId: 'direct' });
  }
  accounts.push({ id: 'm1', username: 'main1', role: 'MAIN', enabled: true, proxyGroupId: 'direct' });
  accounts.push({ id: 'manual1', username: 'manual1', role: 'CLONE', enabled: true, proxyGroupId: 'px-custom' });
  accounts.push({ id: 'off1', username: 'off1', role: 'CLONE', enabled: false, proxyGroupId: 'direct' });

  const runningEffectiveGroupById = new Map([['c2', 'auto-warp-1']]);
  const res = buildEffectiveTopology({
    accounts,
    proxyGroups,
    activeWarpGroups: warpGroups,
    runningEffectiveGroupById,
    settings: { maxAccountsPerIp: 8 }
  });

  // Never mutate original account records
  assert.equal(accounts.find((a) => a.id === 'c10').proxyGroupId, 'direct');
  assert.equal(proxyGroups.length, 2);

  // Check effective placements
  assert.equal(res.effectiveGroupByAccountId.get('m1'), 'direct');
  assert.equal(res.effectiveGroupByAccountId.get('c2'), 'auto-warp-1'); // sticky preserved
  assert.equal(res.effectiveGroupByAccountId.get('manual1'), 'px-custom');
  assert.equal(res.effectiveGroupByAccountId.get('off1'), 'direct');

  const directEnabledCount = res.accounts.filter((a) => a.enabled && a.proxyGroupId === 'direct').length;
  const warpEnabledCount = res.accounts.filter((a) => a.enabled && a.proxyGroupId === 'auto-warp-1').length;
  assert.equal(directEnabledCount, 8);
  assert.equal(warpEnabledCount, 8);
});

test('computeEffectiveMaxTabs safely expands default 8 on >=12GB hosts and respects custom limits', () => {
  assert.equal(
    computeEffectiveMaxTabs({ settings: { maxConcurrentTabs: 8, autoWarpEnabled: false }, extraSlots: 0, totalRamGb: 16, freeRamGb: 8 }),
    8
  );
  assert.equal(
    computeEffectiveMaxTabs({ settings: { maxConcurrentTabs: 8, autoWarpEnabled: false }, extraSlots: 8, totalRamGb: 16, freeRamGb: 8 }),
    16
  );
  assert.equal(
    computeEffectiveMaxTabs({ settings: { maxConcurrentTabs: 8, autoWarpEnabled: true }, activeWarpCount: 1, totalRamGb: 16, freeRamGb: 8 }),
    16
  );
  assert.equal(
    computeEffectiveMaxTabs({ settings: { maxConcurrentTabs: 8, autoWarpEnabled: true }, activeWarpCount: 1, totalRamGb: 8, freeRamGb: 4 }),
    8
  );
  assert.equal(
    computeEffectiveMaxTabs({ settings: { maxConcurrentTabs: 8, autoWarpEnabled: true }, activeWarpCount: 1, totalRamGb: 16, freeRamGb: 0.8 }),
    8
  );
  assert.equal(
    computeEffectiveMaxTabs({ settings: { maxConcurrentTabs: 6, autoWarpEnabled: true }, activeWarpCount: 1, totalRamGb: 16, freeRamGb: 8 }),
    6
  );
  assert.equal(
    computeEffectiveMaxTabs({ settings: { maxConcurrentTabs: 0, autoWarpEnabled: true }, activeWarpCount: 1, totalRamGb: 16, freeRamGb: 8 }),
    0
  );
});

test('ConfigStore defaults autoWarpEnabled=false, migrates legacy v1.2.3 opt-out db once, and validates explicit opt-in', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clonepc-warp-store-'));
  try {
    const store = new ConfigStore(dir);
    store.load();
    assert.equal(store.getSettings().autoWarpEnabled, false);
    assert.equal(store.getSettings().autoWarpOptInMigrated, true);
    assert.equal(store.getSettings().autoWarpMaxTunnels, 1);

    // Simulate legacy v1.2.3 db without autoWarpOptInMigrated
    const legacyDb = JSON.parse(fs.readFileSync(store.dbPath, 'utf8'));
    legacyDb.settings.autoWarpEnabled = true;
    delete legacyDb.settings.autoWarpOptInMigrated;
    fs.writeFileSync(store.dbPath, JSON.stringify(legacyDb, null, 2), 'utf8');

    const migratedStore = new ConfigStore(dir);
    migratedStore.load();
    assert.equal(migratedStore.getSettings().autoWarpEnabled, false);
    assert.equal(migratedStore.getSettings().autoWarpOptInMigrated, true);

    // Explicit opt-in persists across reloads and honors expanded MAX_WARP_TUNNELS
    const updated = migratedStore.updateSettings({ autoWarpEnabled: true, autoWarpMaxTunnels: 99, maxConcurrentTabs: 120 });
    assert.equal(updated.autoWarpEnabled, true);
    assert.equal(updated.autoWarpMaxTunnels, MAX_WARP_TUNNELS);
    assert.equal(updated.maxConcurrentTabs, 120);

    const store3 = new ConfigStore(dir);
    store3.load();
    assert.equal(store3.getSettings().autoWarpEnabled, true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('parseWireGuardConf parses ProtonVPN-style .conf with comments and rejects invalid keys', () => {
  const { privateKey, publicKey } = generateWireGuardKeyPair();
  const { publicKey: peerPub } = generateWireGuardKeyPair();
  const { privateKey: psk } = generateWireGuardKeyPair();
  const raw = [
    '[Interface]',
    '# Key for ProtonVPN Free',
    `PrivateKey = ${privateKey}`,
    'Address = 10.2.0.2/32, fd00::2/128',
    'DNS = 10.2.0.1, 1.1.1.1',
    'MTU = 1420',
    '',
    '[Peer]',
    `PublicKey = ${peerPub}`,
    `PresharedKey = ${psk}`,
    'AllowedIPs = 0.0.0.0/0, ::/0',
    'Endpoint = 185.159.157.5:51820'
  ].join('\n');

  const parsed = parseWireGuardConf(raw);
  assert.equal(parsed.privateKey, privateKey);
  assert.equal(parsed.ipv4, '10.2.0.2');
  assert.equal(parsed.dns, '10.2.0.1');
  assert.equal(parsed.mtu, 1420);
  assert.equal(parsed.peerPublicKey, peerPub);
  assert.equal(parsed.presharedKey, psk);
  assert.equal(parsed.endpointHost, '185.159.157.5');
  assert.equal(parsed.endpointPort, 51820);

  const ini = buildWireproxyConfig({ ...parsed, socksPort: 41000 });
  assert.match(ini, new RegExp(`DNS = 10\\.2\\.0\\.1`));
  assert.match(ini, new RegExp(`MTU = 1420`));
  assert.match(ini, new RegExp(`PresharedKey = ${psk.replace(/[+/=]/g, '\\$&')}`));

  assert.throws(() => parseWireGuardConf('[Interface]\nPrivateKey = bad\n'), /PrivateKey/);
});

test('AutoWarpManager reportIpFull shrinks dynamicCap and maybeProbeExpandCaps recovers +1 after 10m', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clonepc-ipdu-'));
  try {
    const mgr = new AutoWarpManager({ dataDir: dir });
    const fakeProc = { exitCode: null, pid: 999999 };
    mgr.tunnels.push({
      index: 1,
      groupId: 'auto-warp-1',
      socksPort: 40101,
      exitIp: '104.28.222.73',
      colo: 'HKG',
      portUsed: 2408,
      baseMaxOnline: 8,
      dynamicCap: 8,
      lastIpFullAt: 0,
      nextExpandProbeAt: 0,
      proc: fakeProc
    });

    const rep = mgr.reportIpFull('auto-warp-1', 1);
    assert.equal(rep.found, true);
    assert.equal(rep.dynamicCap, 1);
    assert.equal(mgr.getActiveProxyGroups()[0].maxOnline, 1);
    assert.equal(mgr.getActiveProxyGroups()[0].ipLimited, true);

    // Before 10m -> no change
    const beforeMs = mgr.tunnels[0].nextExpandProbeAt - 1000;
    assert.equal(mgr.maybeProbeExpandCaps(beforeMs), false);
    assert.equal(mgr.tunnels[0].dynamicCap, 1);

    // After 10m -> increments by +1
    const afterMs = mgr.tunnels[0].nextExpandProbeAt + 1000;
    assert.equal(mgr.maybeProbeExpandCaps(afterMs), true);
    assert.equal(mgr.tunnels[0].dynamicCap, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('buildEffectiveTopology respects maxOnline=1, maxOnline=0, and prioritizes custom WireGuard autoPool before Auto-WARP', () => {
  const baseAccounts = Array.from({ length: 16 }, (_, i) => ({
    id: `a${i + 1}`,
    username: `u${i + 1}`,
    role: i === 0 ? 'MAIN' : 'CLONE',
    enabled: true,
    proxyGroupId: 'direct'
  }));

  // Case 1: auto-warp-1 dropped to 0 slots -> everyone returns to direct!
  const resZero = buildEffectiveTopology({
    accounts: baseAccounts,
    proxyGroups: [defaultDirectProxyGroup()],
    activeWarpGroups: [{ id: 'auto-warp-1', name: 'WARP', proxyUrl: 'socks5://127.0.0.1:40101', maxOnline: 0, autoManaged: true }]
  });
  assert.equal(resZero.accounts.every((a) => a.proxyGroupId === 'direct'), true);
  assert.equal(canStartAccountOnIp({
    targetAccount: { id: 'x1', proxyGroupId: 'auto-warp-1' },
    runningAccounts: [],
    proxyGroups: resZero.proxyGroups,
    settings: { maxAccountsPerIp: 8 }
  }).allowed, false);

  // Case 2: custom WireGuard autoPool takes accounts 9..16 before Auto-WARP
  const wgGroup = {
    id: 'wg-proton-1',
    type: 'wireguard',
    name: 'Proton JP',
    proxyUrl: 'socks5://127.0.0.1:40200',
    autoPool: true,
    maxOnline: 8
  };
  const warpGroup = {
    id: 'auto-warp-1',
    name: 'WARP',
    proxyUrl: 'socks5://127.0.0.1:40101',
    maxOnline: 1,
    autoManaged: true
  };
  const resPriority = buildEffectiveTopology({
    accounts: baseAccounts,
    proxyGroups: [defaultDirectProxyGroup(), wgGroup],
    activeWarpGroups: [warpGroup]
  });
  const counts = { direct: 0, 'wg-proton-1': 0, 'auto-warp-1': 0 };
  for (const a of resPriority.accounts) counts[a.proxyGroupId] = (counts[a.proxyGroupId] || 0) + 1;
  assert.deepEqual(counts, { direct: 8, 'wg-proton-1': 8, 'auto-warp-1': 0 });

  assert.equal(
    computeEffectiveMaxTabs({ settings: { maxConcurrentTabs: 8, autoWarpEnabled: true }, extraSlots: 1, totalRamGb: 16, freeRamGb: 8 }),
    9
  );
});

test('ConfigStore persists WireGuard group and strips h5_ipdu from session snapshots', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clonepc-wg-store-'));
  try {
    const store = new ConfigStore(dir);
    store.load();
    const { privateKey } = generateWireGuardKeyPair();
    const { publicKey: peerPub } = generateWireGuardKeyPair();
    const conf = `[Interface]\nPrivateKey = ${privateKey}\nAddress = 10.2.0.2/32\n[Peer]\nPublicKey = ${peerPub}\nEndpoint = 185.159.157.5:51820\n`;
    const rec = store.upsertProxyGroup({ type: 'wireguard', name: 'Proton Free', wgConfText: conf, autoPool: true, maxOnline: 8 });
    assert.equal(rec.type, 'wireguard');
    assert.equal(rec.wgConfig.endpointHost, '185.159.157.5');

    const store2 = new ConfigStore(dir);
    store2.load();
    const reloaded = store2.listProxyGroups().find((g) => g.id === rec.id);
    assert.equal(reloaded?.type, 'wireguard');
    assert.equal(reloaded?.wgConfig?.ipv4, '10.2.0.2');

    store2.saveSessionSnapshot('acc-1', { jxidle_slot: '0', h5_ipdu: String(Date.now() + 180000) });
    const snap = store2.loadSessionSnapshot('acc-1');
    assert.equal(snap.jxidle_slot, '0');
    assert.equal(snap.h5_ipdu, undefined);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('buildLoginAndProbeScript detects active h5_ipdu and returns IP_FULL without clicking #csGo', async () => {
  const src = buildLoginAndProbeScript({ username: 'u1', password: 'p1', charName: 'Hero' });
  let csGoClicked = false;
  const csGoEl = { id: 'csGo', disabled: false, offsetWidth: 100, offsetHeight: 40, click: () => { csGoClicked = true; } };
  const cselEl = { id: 'csel', offsetWidth: 400, offsetHeight: 600, querySelectorAll: () => [] };
  const elements = { csGo: csGoEl, csel: cselEl };
  const storage = new Map([['h5_ipdu', String(Date.now() + 120_000)]]);
  const doc = {
    body: {},
    documentElement: {},
    readyState: 'complete',
    getElementById: (id) => elements[id] || null,
    querySelector: () => null,
    querySelectorAll: () => []
  };
  const win = {
    document: doc,
    localStorage: { getItem: (k) => storage.get(k) ?? null },
    getComputedStyle: () => ({ display: 'block', visibility: 'visible', opacity: '1' }),
    Event: class { constructor(t) { this.type = t; } }
  };
  const fn = new Function('window', 'document', 'localStorage', 'navigator', 'getComputedStyle', 'Event', `return (${src.replace(/;\s*$/, '')});`);
  const probe = await fn(win, doc, win.localStorage, {}, win.getComputedStyle, win.Event);
  assert.equal(probe.phase, 'IP_FULL');
  assert.equal(csGoClicked, false);
});

test('Multi-WG support: allows N distinct WireGuard configs, rejects duplicate config/ExitIP, and scales tabs by hardware', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clonepc-multiwg-'));
  try {
    const store = new ConfigStore(dir);
    store.load();
    const { publicKey: peerPub } = generateWireGuardKeyPair();
    const addedIds = [];
    let firstConf = '';
    for (let i = 1; i <= 4; i++) {
      const { privateKey } = generateWireGuardKeyPair();
      const conf = `[Interface]\nPrivateKey = ${privateKey}\nAddress = 10.2.0.${i + 1}/32\n[Peer]\nPublicKey = ${peerPub}\nEndpoint = 185.159.157.${10 + i}:51820\n`;
      if (i === 1) firstConf = conf;
      const rec = store.upsertProxyGroup({ type: 'wireguard', wgConfText: conf, autoPool: true, maxOnline: 8 });
      addedIds.push(rec.id);
    }
    assert.equal(addedIds.length, 4);
    assert.equal(store.listProxyGroups().filter((g) => g.type === 'wireguard').length, 4);
    assert.throws(() => store.upsertProxyGroup({ type: 'wireguard', wgConfText: firstConf }), /đã được nạp/);

    const deduped = dedupeVerifiedTunnels(
      [
        { groupId: 'wg-2', exitIp: '149.1.1.2' },
        { groupId: 'wg-3', exitIp: '149.1.1.1' },
        { groupId: 'wg-4', exitIp: '149.1.1.4' }
      ],
      '1.2.3.4',
      ['149.1.1.1']
    );
    assert.deepEqual(deduped.map((t) => t.groupId), ['wg-2', 'wg-4']);

    const hw16 = computeHardwareSpecRecommendation({
      totalRamGb: 16,
      freeRamGb: 10,
      cpuThreads: 12,
      preferHeadlessShell: true,
      lowRamMode: true,
      disableCanvasRender: true
    });
    assert.ok(hw16.recommendedMaxTabs >= 32);
    assert.ok(hw16.recommendedMaxWg >= 3);

    const effTabs32 = computeEffectiveMaxTabs({
      settings: { maxConcurrentTabs: 16, autoScaleTabsWithWg: true, preferHeadlessShell: true, lowRamMode: true, disableCanvasRender: true },
      extraSlots: 24,
      totalRamGb: 16,
      freeRamGb: 10,
      cpuThreads: 12
    });
    assert.equal(effTabs32, 32);
    assert.equal(
      computeEffectiveMaxTabs({
        settings: { maxConcurrentTabs: 4, autoScaleTabsWithWg: true, preferHeadlessShell: true },
        extraSlots: 24,
        totalRamGb: 16,
        freeRamGb: 10,
        cpuThreads: 12
      }),
      4
    );

    const accs = Array.from({ length: 32 }, (_, i) => ({ id: `a${i + 1}`, username: `u${i + 1}`, enabled: true, proxyGroupId: 'direct' }));
    const topo = buildEffectiveTopology({
      accounts: accs,
      proxyGroups: [
        defaultDirectProxyGroup(),
        { id: 'wg-1', type: 'wireguard', autoPool: true, proxyUrl: 'socks5://127.0.0.1:41001', maxOnline: 8 },
        { id: 'wg-2', type: 'wireguard', autoPool: true, proxyUrl: 'socks5://127.0.0.1:41002', maxOnline: 8 },
        { id: 'wg-3', type: 'wireguard', autoPool: true, proxyUrl: 'socks5://127.0.0.1:41003', maxOnline: 8 }
      ]
    });
    const counts = {};
    for (const a of topo.accounts) counts[a.proxyGroupId] = (counts[a.proxyGroupId] || 0) + 1;
    assert.deepEqual(counts, { direct: 8, 'wg-1': 8, 'wg-2': 8, 'wg-3': 8 });

    assert.equal(
      computeEffectiveMaxTabs({
        settings: { maxAccountsPerIp: 5, maxConcurrentTabs: 8, autoScaleTabsWithWg: true, autoWarpEnabled: true, preferHeadlessShell: true },
        activeWarpCount: 1,
        totalRamGb: 16,
        freeRamGb: 10,
        cpuThreads: 12
      }),
      10
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Socks5BridgeManager bridges authenticated SOCKS5 to no-auth loopback and splits 24 accounts via Auto-Pool', async () => {
  const parsedSocks = parseProxyInput('103.82.24.174:21610:mh18:pass:123', 'socks5');
  assert.deepEqual(parsedSocks, {
    proxyUrl: 'socks5://103.82.24.174:21610',
    username: 'mh18',
    password: 'pass:123'
  });

  // Mock target echo TCP server
  const echoSrv = net.createServer((s) => s.on('data', (d) => s.write(Buffer.from('ECHO:' + d.toString()))));
  await new Promise((r) => echoSrv.listen(0, '127.0.0.1', r));
  const echoPort = echoSrv.address().port;

  // Mock upstream SOCKS5 server requiring RFC1929 user=mh18 pass=okpass
  let authVerified = false;
  const upstreamSocks = net.createServer((sock) => {
    let stage = 'greeting';
    let buf = Buffer.alloc(0);
    let targetSock = null;
    sock.on('data', (chunk) => {
      if (stage === 'tunnel') return;
      buf = Buffer.concat([buf, chunk]);
      if (stage === 'greeting') {
        if (buf.length < 2) return;
        const n = buf[1];
        if (buf.length < 2 + n) return;
        buf = buf.subarray(2 + n);
        stage = 'auth';
        sock.write(Buffer.from([0x05, 0x02]));
      }
      if (stage === 'auth') {
        if (buf.length < 2) return;
        const uLen = buf[1];
        if (buf.length < 2 + uLen + 1) return;
        const pLen = buf[2 + uLen];
        if (buf.length < 3 + uLen + pLen) return;
        const u = buf.subarray(2, 2 + uLen).toString('utf8');
        const p = buf.subarray(3 + uLen, 3 + uLen + pLen).toString('utf8');
        buf = buf.subarray(3 + uLen + pLen);
        authVerified = (u === 'mh18' && p === 'okpass');
        sock.write(Buffer.from([0x01, authVerified ? 0x00 : 0x01]));
        if (!authVerified) return sock.destroy();
        stage = 'req';
      }
      if (stage === 'req') {
        if (buf.length < 10) return;
        const port = buf.readUInt16BE(8);
        stage = 'tunnel';
        targetSock = net.connect({ host: '127.0.0.1', port }, () => {
          sock.write(Buffer.from([0x05, 0x00, 0x00, 0x01, 127, 0, 0, 1, 0, 0]));
          sock.pipe(targetSock);
          targetSock.pipe(sock);
        });
      }
    });
    sock.on('close', () => targetSock?.destroy());
  });
  await new Promise((r) => upstreamSocks.listen(0, '127.0.0.1', r));
  const upPort = upstreamSocks.address().port;

  const bridge = new Socks5BridgeManager();
  try {
    const pxGroup = {
      id: 'px-socks-1',
      type: 'proxy',
      proxyUrl: `socks5://127.0.0.1:${upPort}`,
      username: 'mh18',
      password: 'okpass',
      autoPool: true,
      maxOnline: 8
    };
    const localUrl = await bridge.ensureBridge(pxGroup);
    assert.ok(localUrl.startsWith('socks5://127.0.0.1:'));
    const effGroup = bridge.getEffectiveProxyGroup(pxGroup);
    assert.equal(effGroup.proxyUrl, localUrl);
    assert.equal(effGroup.username, '');
    assert.equal(effGroup.socksBridged, true);

    // Connect as Chromium (no-auth SOCKS5) to local bridge -> target echo server
    const localPort = Number(new URL(localUrl).port);
    const echoed = await new Promise((resolve, reject) => {
      const c = net.connect({ host: '127.0.0.1', port: localPort }, () => {
        c.write(Buffer.from([0x05, 0x01, 0x00]));
      });
      let step = 0;
      c.on('data', (d) => {
        if (step === 0) {
          step = 1;
          const pBuf = Buffer.alloc(2);
          pBuf.writeUInt16BE(echoPort, 0);
          c.write(Buffer.concat([Buffer.from([0x05, 0x01, 0x00, 0x01, 127, 0, 0, 1]), pBuf]));
        } else if (step === 1) {
          step = 2;
          assert.equal(d[1], 0x00);
          c.write(Buffer.from('PING'));
        } else {
          c.destroy();
          resolve(d.toString());
        }
      });
      c.on('error', reject);
    });
    assert.equal(authVerified, true);
    assert.equal(echoed, 'ECHO:PING');

    // Verify 24 accounts auto-split 8 + 8 + 8 across direct + 2 SOCKS5 autoPool proxies
    const accs24 = Array.from({ length: 24 }, (_, i) => ({ id: `a${i + 1}`, username: `u${i + 1}`, enabled: true, proxyGroupId: 'direct' }));
    const topo = buildEffectiveTopology({
      accounts: accs24,
      proxyGroups: [
        defaultDirectProxyGroup(),
        effGroup,
        { id: 'px-socks-2', type: 'proxy', proxyUrl: 'socks5://127.0.0.1:41099', autoPool: true, maxOnline: 8 }
      ]
    });
    const counts = {};
    for (const a of topo.accounts) counts[a.proxyGroupId] = (counts[a.proxyGroupId] || 0) + 1;
    assert.deepEqual(counts, { direct: 8, 'px-socks-1': 8, 'px-socks-2': 8 });
  } finally {
    await bridge.stopAll();
    upstreamSocks.close();
    echoSrv.close();
  }
});
