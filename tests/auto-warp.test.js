import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  buildEffectiveTopology,
  buildWireproxyConfig,
  computeEffectiveMaxTabs,
  dedupeVerifiedTunnels,
  generateWireGuardKeyPair,
  parseCloudflareTrace
} from '../src/core/auto-warp.js';
import { ConfigStore, defaultDirectProxyGroup } from '../src/config/store.js';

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

test('ConfigStore defaults and validates autoWarpEnabled & autoWarpMaxTunnels', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clonepc-warp-store-'));
  try {
    const store = new ConfigStore(dir);
    store.load();
    assert.equal(store.getSettings().autoWarpEnabled, true);
    assert.equal(store.getSettings().autoWarpMaxTunnels, 1);
    const updated = store.updateSettings({ autoWarpEnabled: false, autoWarpMaxTunnels: 99 });
    assert.equal(updated.autoWarpEnabled, false);
    assert.equal(updated.autoWarpMaxTunnels, 3);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
