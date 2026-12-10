import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  ConfigStore,
  parseProxyInput,
  parseBulkAccounts,
  MAX_ACCOUNTS_PER_IP
} from '../src/config/store.js';
import { buildShiftPlan, canStartAccountOnIp } from '../src/core/shift-scheduler.js';

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'clone-pc-test-'));
}

test('parseProxyInput parses standard and ip:port:user:pass formats', () => {
  assert.deepEqual(parseProxyInput('http://u1:p1@103.1.2.3:8080'), {
    proxyUrl: 'http://103.1.2.3:8080',
    username: 'u1',
    password: 'p1'
  });
  assert.deepEqual(parseProxyInput('socks5://10.0.0.2:1080'), {
    proxyUrl: 'socks5://10.0.0.2:1080',
    username: '',
    password: ''
  });
  assert.deepEqual(parseProxyInput('45.12.13.14:3128:myuser:my:pass'), {
    proxyUrl: 'http://45.12.13.14:3128',
    username: 'myuser',
    password: 'my:pass'
  });
  assert.throws(() => parseProxyInput('ftp://bad:21'));
});

test('ConfigStore persists accounts, bulk import, presets, and transfer stats', () => {
  const dir = makeTempDir();
  try {
    const store = new ConfigStore(dir);
    store.load();

    store.upsertProxyGroup({ id: 'px1', name: 'Proxy 1', rawProxy: '10.1.1.1:8080:u:p' });
    const bulk = store.bulkImportAccounts(
      '# comment line\nmain01|passM|MAIN|direct|DaiCa\nclone01|pass1\nclone02|pass2|CLONE|px1\nclone01|dup',
      { role: 'CLONE', proxyGroupId: 'direct' }
    );
    assert.equal(bulk.added.length, 3);
    assert.deepEqual(bulk.skipped, ['clone01']);

    const updated = store.applyPresetToClones({
      autoConfig: { onlyTowerHetAction: 'SAT_THU', stUseMax: 25 },
      transferConfig: { keepGold: 250000 }
    });
    assert.equal(updated, 2);

    const store2 = new ConfigStore(dir);
    store2.load();
    const cl1 = store2.listAccounts().find((a) => a.username === 'clone01');
    assert.equal(cl1.autoConfig.onlyTowerHetAction, 'SAT_THU');
    assert.equal(cl1.autoConfig.stUseMax, 25);
    assert.equal(cl1.transferConfig.keepGold, 250000);

    store2.recordTransferStats(cl1.id, { gold: 1500000, items: 4 });
    assert.equal(store2.getAccount(cl1.id).stats.totalGoldSent, 1500000);
    assert.equal(store2.getAccount(cl1.id).stats.totalItemsSent, 4);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('ShiftScheduler enforces <= 8 acc/IP and rotates 1 Main + 15 Clones into balanced shifts', () => {
  const accounts = [
    { id: 'main', username: 'main', role: 'MAIN', proxyGroupId: 'direct', enabled: true, shiftGroup: 0 }
  ];
  for (let i = 1; i <= 15; i++) {
    accounts.push({
      id: `c${i}`,
      username: `c${i}`,
      role: 'CLONE',
      proxyGroupId: 'direct',
      enabled: true,
      shiftGroup: 0
    });
  }
  const proxyGroups = [{ id: 'direct', name: 'IP Gốc', proxyUrl: '', maxOnline: 8 }];
  const plan = buildShiftPlan(accounts, proxyGroups, { maxAccountsPerIp: 8, shiftRotationEnabled: true });
  const direct = plan.get('direct');

  assert.equal(direct.needsRotation, true);
  // 1 pinned main + max 7 clones per shift => 15 clones = 3 shifts (7 + 7 + 1 clones)
  assert.equal(direct.shifts.length, 3);
  for (const sh of direct.shifts) {
    assert.ok(sh.length <= MAX_ACCOUNTS_PER_IP);
    assert.ok(sh.some((a) => a.id === 'main'));
  }

  // Guard check: 8 running on direct blocks the 9th
  const running8 = accounts.slice(0, 8);
  const blockRes = canStartAccountOnIp({
    targetAccount: accounts[8],
    runningAccounts: running8,
    proxyGroups,
    settings: { maxAccountsPerIp: 8 }
  });
  assert.equal(blockRes.allowed, false);

  // Account on another proxy is allowed simultaneously
  const otherProxyAcc = { id: 'px', username: 'px', role: 'CLONE', proxyGroupId: 'proxy2', enabled: true };
  const allowRes = canStartAccountOnIp({
    targetAccount: otherProxyAcc,
    runningAccounts: running8,
    proxyGroups: [...proxyGroups, { id: 'proxy2', name: 'Proxy 2', maxOnline: 8 }],
    settings: { maxAccountsPerIp: 8 }
  });
  assert.equal(allowRes.allowed, true);
});
