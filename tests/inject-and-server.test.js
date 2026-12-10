import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ConfigStore, defaultAutoConfig } from '../src/config/store.js';
import { Coordinator } from '../src/core/coordinator.js';
import { createDashboardServer } from '../src/server/dashboard-server.js';
import { buildPreloadScript } from '../src/inject/stealth-loop.js';
import { buildLoginAndProbeScript, buildCleanLogoutScript } from '../src/inject/login-step.js';
import {
  buildAutoPilotInjectScript,
  buildPushAutoConfigScript,
  buildResetDayScript,
  SCRIPT_VER
} from '../src/inject/autopilot-core.js';
import {
  matchTransferCategory,
  buildCloneSendMailScript,
  buildMainClaimMailScript
} from '../src/inject/transfer-mail-market.js';

test('All generated browser injection scripts parse with zero syntax errors and no leftover placeholders', () => {
  const preload = buildPreloadScript({ tabIndex: 2, accountId: 'acc-1', fpsHeadlessMs: 115, sessionSnapshot: { k: 'v' } });
  const login = buildLoginAndProbeScript({ username: 'u1', password: 'p1', charName: 'TieuLongNu' });
  const logout = buildCleanLogoutScript();
  const auto = buildAutoPilotInjectScript({ tabIndex: 2, autoConfig: defaultAutoConfig('CLONE'), touchMs: 0, immediate: true });
  const push = buildPushAutoConfigScript({ autoConfig: defaultAutoConfig('CLONE'), immediate: true });
  const reset = buildResetDayScript();
  const mailSend = buildCloneSendMailScript({ targetMainCharName: 'DaiCa', keepGold: 500000, sendGoldThreshold: 1000000 });
  const mailClaim = buildMainClaimMailScript();

  assert.equal(auto.includes('__TAB__'), false);
  assert.equal(auto.includes('__CFG__'), false);
  assert.equal(auto.includes('__VER__'), false);
  assert.equal(auto.includes(SCRIPT_VER), true);

  for (const [name, src] of [
    ['preload', preload],
    ['login', login],
    ['logout', logout],
    ['autopilot', auto],
    ['push', push],
    ['reset', reset],
    ['mailSend', mailSend],
    ['mailClaim', mailClaim]
  ]) {
    assert.doesNotThrow(() => new vm.Script(src), `Syntax failure in ${name}`);
  }
});

test('matchTransferCategory accurately filters target rare items', () => {
  assert.equal(matchTransferCategory('Võ Lâm Mật Tịch (+1 điểm)'), 'vlmt');
  assert.equal(matchTransferCategory('Tẩy Tủy Kinh'), 'ttk');
  assert.equal(matchTransferCategory('Rương Ngựa Cao Cấp'), 'rngua');
  assert.equal(matchTransferCategory('Hắc Bạch Kiếm [Hoàng Kim Môn Phái]'), 'hkmp');
  assert.equal(matchTransferCategory('Đồ Phổ Vũ Khí'), 'dophotim');
  assert.equal(matchTransferCategory('Kim Sáng Dược (Nhỏ)'), null);
});

test('Dashboard HTTP server serves UI, state API, proxy CRUD, account CRUD, and preserves masked passwords', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clone-pc-srv-'));
  const store = new ConfigStore(dir);
  store.load();
  const coordinator = new Coordinator(store);
  const server = createDashboardServer({ store, coordinator });

  try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    const base = `http://127.0.0.1:${port}`;

    // Static assets
    const htmlRes = await fetch(`${base}/`);
    assert.equal(htmlRes.status, 200);
    assert.match(await htmlRes.text(), /Clone PC pages\.dev/);

    const jsRes = await fetch(`${base}/app.js`);
    assert.equal(jsRes.status, 200);

    // Add proxy
    const pxRes = await fetch(`${base}/api/proxies`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'px1', name: 'VN Proxy 1', rawProxy: '10.2.3.4:8080:u:p', maxOnline: 8 })
    });
    assert.equal(pxRes.status, 200);

    // Bulk import accounts
    const bulkRes = await fetch(`${base}/api/accounts/bulk`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'main1|secretMain|MAIN|direct|Boss\nclone1|secret1|CLONE|px1' })
    });
    assert.equal(bulkRes.status, 200);
    const bulkJson = await bulkRes.json();
    assert.equal(bulkJson.addedCount, 2);

    // Check masked password in /api/state and password preservation on edit
    const stRes = await fetch(`${base}/api/state`);
    const stJson = await stRes.json();
    assert.equal(stJson.accounts.length, 2);
    const cloneDto = stJson.accounts.find((a) => a.username === 'clone1');
    assert.equal(cloneDto.password, '••••••');

    const editRes = await fetch(`${base}/api/accounts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...cloneDto, charName: 'CloneFarm01', password: '••••••' })
    });
    assert.equal(editRes.status, 200);
    assert.equal(store.getAccount(cloneDto.id).password, 'secret1');
    assert.equal(store.getAccount(cloneDto.id).charName, 'CloneFarm01');
  } finally {
    server.cleanup();
    server.close();
    await coordinator.shutdown();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
