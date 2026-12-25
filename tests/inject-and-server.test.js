import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ConfigStore, defaultAutoConfig } from '../src/config/store.js';
import { Coordinator } from '../src/core/coordinator.js';
import { createDashboardServer } from '../src/server/dashboard-server.js';
import { compareVersions, createAppUpdater } from '../src/core/updater.js';
import { buildHeadlessLaunchArgs, buildVisibleLaunchArgs, findBrowserExecutable, isHeadlessShellPath } from '../src/cdp/browser-pool.js';
import { getHeadlessShellDir } from '../src/cdp/browser-installer.js';
import { generateAppIcon } from '../build/generate-icon.mjs';
import { buildPreloadScript } from '../src/inject/stealth-loop.js';
import { buildLoginAndProbeScript, buildCleanLogoutScript, buildScanCharNameScript } from '../src/inject/login-step.js';
import {
  buildAutoPilotInjectScript,
  buildPushAutoConfigScript,
  buildResetDayScript,
  SCRIPT_VER
} from '../src/inject/autopilot-core.js';
import {
  matchTransferCategory,
  parseUnboundKnbText,
  buildCloneSendMailScript,
  buildMainClaimMailScript
} from '../src/inject/transfer-mail-market.js';

test('All generated browser injection scripts parse with zero syntax errors and no leftover placeholders', () => {
  const preload = buildPreloadScript({ tabIndex: 2, accountId: 'acc-1', fpsHeadlessMs: 115, disableCanvasRender: true, sessionSnapshot: { k: 'v' } });
  const login = buildLoginAndProbeScript({ username: 'u1', password: 'p1', charName: 'TieuLongNu' });
  const logout = buildCleanLogoutScript({ enableUyThac: true });
  const scanName = buildScanCharNameScript();
  const auto = buildAutoPilotInjectScript({
    tabIndex: 2,
    autoConfig: { ...defaultAutoConfig('CLONE'), doiNguyenLieu: ['Đại Hồng Bao', '__ALL_OTHERS__'], lienDau: true, lienDauMua: 3 },
    touchMs: 0,
    immediate: true
  });
  const push = buildPushAutoConfigScript({ autoConfig: defaultAutoConfig('CLONE'), immediate: true });
  const reset = buildResetDayScript();
  const mailSend = buildCloneSendMailScript({ targetMainCharName: 'DaiCa', keepKnb: 100, sendKnbThreshold: 500 });
  const mailClaim = buildMainClaimMailScript();

  assert.equal(preload.includes('__vlmOrbitSpyActive'), true);
  assert.equal(preload.includes('Math.min(targetInterval, 40)'), true);
  assert.equal(preload.includes('Math.min(Math.max(0, elapsed), 155)'), true);
  assert.equal(login.includes('#utBack'), true);
  assert.equal(logout.includes('uythac.start'), true);
  assert.equal(auto.includes('__TAB__'), false);
  assert.equal(auto.includes('__CFG__'), false);
  assert.equal(auto.includes('__VER__'), false);
  assert.equal(auto.includes(SCRIPT_VER), true);
  assert.equal(auto.includes('thapOrbitSpeed'), true);
  assert.equal(auto.includes('getOrbitPollMs'), true);
  assert.equal(auto.includes('BOSS_HK_SLOTS_MIN[i] + 30'), true);
  assert.equal(auto.includes('__vlmBossHkWatchTimer'), true);
  assert.equal(auto.includes('discoverAllExchangeNames'), true);
  assert.equal(auto.includes('__ALL_OTHERS__'), true);
  assert.equal(auto.includes('suDungDaiHongBao'), true);
  assert.equal(auto.includes('isDhbTuiKey'), true);
  assert.equal(auto.includes('useAll: true, maxUses: 100'), true);
  assert.equal(auto.includes('readExactTowerSnapshot'), true);
  assert.equal(auto.includes('towerServerConfirmed'), true);
  assert.equal(auto.includes("dayClear('thap1000Done')"), true);
  assert.equal(auto.includes('gThapVao'), true);
  assert.equal(auto.includes('[data-qt="thap"]'), true);
  assert.equal(auto.includes('dt.xem'), true);
  assert.equal(auto.includes('dt.mua'), true);
  assert.equal(auto.includes('dt.danh'), true);
  assert.equal(auto.includes('lienDauDone'), true);
  assert.equal(auto.includes('syncGameBlackScreenMode'), true);
  assert.equal(auto.includes('treoMayToiManHinh'), true);
  assert.equal(auto.includes('blackScreenOn'), true);
  assert.equal(auto.includes('towerFloor'), true);
  assert.equal(auto.includes('towerToday'), true);
  assert.equal(auto.includes("kind === 'dhb'"), true);
  assert.equal(mailSend.includes('u20mail'), true);
  assert.equal(mailSend.includes('knbTop'), true);
  assert.equal(mailSend.includes('nmGdOn'), true);
  assert.equal(mailSend.includes('actualSentKnb'), true);
  assert.equal(mailSend.includes('keepGold'), false);
  assert.equal(login.includes('#svChon'), true);
  assert.equal(login.includes('svOk'), true);
  assert.equal(login.includes('h5lost'), true);
  assert.equal(login.includes('h5bt'), true);
  assert.equal(auto.includes("'svChon', 'svOk', 'h5lost', 'h5bt'"), true);

  const uiJs = fs.readFileSync(new URL('../src/ui/app.js', import.meta.url), 'utf8');
  assert.equal(uiJs.includes('aTbkTinVat'), true);
  assert.equal(uiJs.includes('aBangLbdt'), true);
  assert.equal(uiJs.includes('aBangPd'), true);

  for (const [name, src] of [
    ['preload', preload],
    ['login', login],
    ['logout', logout],
    ['scanName', scanName],
    ['autopilot', auto],
    ['push', push],
    ['reset', reset],
    ['mailSend', mailSend],
    ['mailClaim', mailClaim]
  ]) {
    assert.doesNotThrow(() => new vm.Script(src), `Syntax failure in ${name}`);
  }
});

test('matchTransferCategory defaults strictly to Do pho cac loai and honors explicit categories', () => {
  // Default categories: ONLY dophotim (Đồ phổ các loại)
  assert.equal(matchTransferCategory('Đồ Phổ Vũ Khí'), 'dophotim');
  assert.equal(matchTransferCategory('Đồ Phổ Hoàng Kim Môn Phái'), 'dophotim');
  assert.equal(matchTransferCategory('Đồ Phổ Áo Tím'), 'dophotim');
  assert.equal(matchTransferCategory('Võ Lâm Mật Tịch (+1 điểm)'), null);
  assert.equal(matchTransferCategory('Tẩy Tủy Kinh'), null);
  assert.equal(matchTransferCategory('Rương Ngựa Cao Cấp'), null);
  assert.equal(matchTransferCategory('Hắc Bạch Kiếm [Hoàng Kim Môn Phái]'), null);
  assert.equal(matchTransferCategory('Huyền Tinh cấp 5'), null);
  assert.equal(matchTransferCategory('Tinh Hồng Bảo Thạch'), null);
  assert.equal(matchTransferCategory('Kim Sáng Dược (Nhỏ)'), null);

  // Explicit empty list: send KNB only, match zero items
  assert.equal(matchTransferCategory('Đồ Phổ Vũ Khí', '', []), null);

  // Explicit categories: optional items still match when manually selected
  const manual = ['vlmt', 'ttk', 'rngua', 'hkmp', 'htbt'];
  assert.equal(matchTransferCategory('Võ Lâm Mật Tịch (+1 điểm)', '', manual), 'vlmt');
  assert.equal(matchTransferCategory('Tẩy Tủy Kinh', '', manual), 'ttk');
  assert.equal(matchTransferCategory('Rương Ngựa Cao Cấp', '', manual), 'rngua');
  assert.equal(matchTransferCategory('Hắc Bạch Kiếm [Hoàng Kim Môn Phái]', '', manual), 'hkmp');
  assert.equal(matchTransferCategory('Huyền Tinh cấp 5', '', manual), 'htbt');
  assert.equal(matchTransferCategory('Tinh Hồng Bảo Thạch', '', manual), 'htbt');
});

test('ConfigStore.load migrates legacy 7-item transfer default to dophotim while preserving custom choices', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clone-pc-migrate-'));
  const dbPath = path.join(dir, 'db.json');
  fs.writeFileSync(dbPath, JSON.stringify({
    version: 1,
    accounts: [
      { id: 'a1', username: 'legacyAcc', transferConfig: { categories: ['vlmt', 'ttk', 'rngua', 'hkmp', 'hk', 'bk', 'dophotim'] } },
      { id: 'a2', username: 'customAcc', transferConfig: { categories: ['dophotim', 'vlmt'] } },
      { id: 'a3', username: 'knbOnlyAcc', transferConfig: { categories: [] } }
    ]
  }, null, 2));

  const store = new ConfigStore(dir);
  store.load();
  assert.deepEqual(store.getAccount('a1').transferConfig.categories, ['dophotim']);
  assert.deepEqual(store.getAccount('a2').transferConfig.categories, ['dophotim', 'vlmt']);
  assert.deepEqual(store.getAccount('a3').transferConfig.categories, []);

  // Re-reading db.json confirms migration was persisted
  const persisted = JSON.parse(fs.readFileSync(dbPath, 'utf8'));
  assert.deepEqual(persisted.accounts.find((x) => x.id === 'a1').transferConfig.categories, ['dophotim']);
});

test('parseUnboundKnbText extracts ONLY unbound KNB before lock icon', () => {
  assert.equal(parseUnboundKnbText('222k 🔒1700'), 222000);
  assert.equal(parseUnboundKnbText('1.5M 🔒500'), 1500000);
  assert.equal(parseUnboundKnbText('0 🔒1698'), 0);
  assert.equal(parseUnboundKnbText('3500'), 3500);
  assert.equal(parseUnboundKnbText('12.5 vạn 🔒99'), 125000);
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

    // Partial toggle of keepRunningAfterDaily preserves username/password/charName/configs
    const keepRes = await fetch(`${base}/api/accounts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: cloneDto.id, keepRunningAfterDaily: true })
    });
    assert.equal(keepRes.status, 200);
    assert.equal(store.getAccount(cloneDto.id).keepRunningAfterDaily, true);
    assert.equal(store.getAccount(cloneDto.id).username, 'clone1');
    assert.equal(store.getAccount(cloneDto.id).password, 'secret1');
    assert.equal(store.getAccount(cloneDto.id).charName, 'CloneFarm01');

    // Cross-platform Export & Bulk Update endpoints
    const expRes = await fetch(`${base}/api/accounts/export`);
    assert.equal(expRes.status, 200);
    const expJson = await expRes.json();
    assert.equal(expJson.ok, true);
    assert.match(expJson.text, /clone1\|secret1\|CLONE\|px1\|CloneFarm01\|1/);

    const bulkUpdRes = await fetch(`${base}/api/accounts/bulk`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: 'clone1|secretUpdated|CLONE|px1|CloneFarm02|0',
        updateExisting: true
      })
    });
    assert.equal(bulkUpdRes.status, 200);
    const bulkUpdJson = await bulkUpdRes.json();
    assert.equal(bulkUpdJson.updatedCount, 1);
    assert.equal(store.getAccount(cloneDto.id).password, 'secretUpdated');
    assert.equal(store.getAccount(cloneDto.id).keepRunningAfterDaily, false);

    // Account reorder endpoint
    const reorderRes = await fetch(`${base}/api/accounts/reorder`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accountId: cloneDto.id, direction: 'up' })
    });
    assert.equal(reorderRes.status, 200);
    assert.equal(store.listAccounts()[0].id, cloneDto.id);

    // Health endpoint
    const healthRes = await fetch(`${base}/api/health`);
    assert.equal(healthRes.status, 200);
    const healthJson = await healthRes.json();
    assert.equal(healthJson.ok, true);
    assert.equal(healthJson.accounts, 2);

    // Favicon endpoint (200 if generated, 204 if absent)
    const favRes = await fetch(`${base}/favicon.ico`);
    assert.ok(favRes.status === 200 || favRes.status === 204);

    // Apply auto to ALL accounts (MAIN + CLONE) with checked event exchange list
    const allAutoRes = await fetch(`${base}/api/accounts/apply-auto-all`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        autoConfig: {
          farmMap: 'Vi sơn đảo',
          stUseMax: 15,
          doiNguyenLieu: ['Tiểu Hồng Bao', 'Đại Hồng Bao', '__ALL_OTHERS__']
        }
      })
    });
    assert.equal(allAutoRes.status, 200);
    const allAutoJson = await allAutoRes.json();
    assert.equal(allAutoJson.updatedCount, 2);
    assert.equal(allAutoJson.pushedRunningCount, 0);
    for (const acc of store.listAccounts()) {
      assert.equal(acc.autoConfig.farmMap, 'Vi sơn đảo');
      assert.equal(acc.autoConfig.stUseMax, 15);
      assert.deepEqual(acc.autoConfig.doiNguyenLieu, ['Hồng Bao', 'Đại Hồng Bao']);
    }

    // Free RAM endpoint
    const ramRes = await fetch(`${base}/api/system/free-ram`, { method: 'POST' });
    assert.equal(ramRes.status, 200);
    const ramJson = await ramRes.json();
    assert.equal(ramJson.ok, true);
    assert.equal(ramJson.tabsCleaned, 0);
    assert.ok(ramJson.system.totalRamGb > 0);
    assert.ok(ramJson.system.nodeRssMb > 0);

    // Reset transfer stats endpoint
    const clAcc = store.listAccounts().find((a) => a.role === 'CLONE');
    store.recordTransferStats(clAcc.id, { knb: 5000, items: 3 });
    assert.equal(store.getAccount(clAcc.id).stats.totalKnbSent, 5000);
    const resetRes = await fetch(`${base}/api/system/reset-transfer-stats`, { method: 'POST' });
    assert.equal(resetRes.status, 200);
    const resetJson = await resetRes.json();
    assert.equal(resetJson.ok, true);
    assert.equal(store.getAccount(clAcc.id).stats.totalKnbSent, 0);
    assert.equal(store.getAccount(clAcc.id).stats.totalItemsSent, 0);

    // Updating MAIN charName automatically syncs targetMainCharName to unlinked CLONEs
    const mainAcc = store.listAccounts().find((a) => a.role === 'MAIN');
    const upMainRes = await fetch(`${base}/api/accounts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...mainAcc, password: '••••••', charName: 'DaiCa99' })
    });
    assert.equal(upMainRes.status, 200);
    const updatedClone = store.listAccounts().find((a) => a.role === 'CLONE');
    assert.equal(updatedClone.transferConfig.targetMainCharName, 'DaiCa99');
  } finally {
    server.cleanup();
    server.close();
    await coordinator.shutdown();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Shutdown endpoint requires matching X-Shutdown-Token and triggers callback', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clone-pc-shut-'));
  const store = new ConfigStore(dir);
  store.load();
  const coordinator = new Coordinator(store);
  let shutdownCalled = false;
  const server = createDashboardServer({
    store,
    coordinator,
    shutdownToken: 'tok-secret-123',
    onShutdown: () => {
      shutdownCalled = true;
    }
  });

  try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    const base = `http://127.0.0.1:${port}`;

    const badRes = await fetch(`${base}/api/system/shutdown`, {
      method: 'POST',
      headers: { 'X-Shutdown-Token': 'wrong-token' }
    });
    assert.equal(badRes.status, 403);
    assert.equal(shutdownCalled, false);

    const okRes = await fetch(`${base}/api/system/shutdown`, {
      method: 'POST',
      headers: { 'X-Shutdown-Token': 'tok-secret-123' }
    });
    assert.equal(okRes.status, 200);
    await new Promise((r) => setTimeout(r, 120));
    assert.equal(shutdownCalled, true);
  } finally {
    server.cleanup();
    server.close();
    await coordinator.shutdown();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('generateAppIcon creates valid multi-resolution ICO with 5 images', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clone-pc-ico-'));
  const icoPath = path.join(dir, 'test.ico');
  try {
    generateAppIcon(icoPath);
    const buf = fs.readFileSync(icoPath);
    assert.equal(buf.readUInt16LE(0), 0); // reserved
    assert.equal(buf.readUInt16LE(2), 1); // type = 1 (ICO)
    assert.equal(buf.readUInt16LE(4), 5); // 16, 32, 48, 64, 256
    assert.equal(buf[6], 16);
    assert.equal(buf[6 + 16], 32);
    assert.equal(buf[6 + 32], 48);
    assert.equal(buf[6 + 48], 64);
    assert.equal(buf[6 + 64], 0); // 256 encoded as 0
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('buildHeadlessLaunchArgs includes strict low-RAM V8 and Chromium flags', () => {
  const args = buildHeadlessLaunchArgs({
    port: 9222,
    userDataDir: 'C:\\tmp\\pool-1',
    headless: true,
    lowRamMode: true,
    v8MaxHeapMb: 128
  });
  assert.ok(args.includes('--window-size=360,640'));
  assert.ok(args.includes('--headless=new'));
  assert.ok(args.includes('--js-flags=--max-old-space-size=128 --max-semi-space-size=2 --optimize-for-size'));
  assert.ok(args.includes('--aggressive-cache-discard'));
  assert.ok(args.includes('--disable-webgl'));

  const shellArgs = buildHeadlessLaunchArgs({
    port: 9223,
    userDataDir: 'C:\\tmp\\pool-2',
    headless: true,
    lowRamMode: true,
    v8MaxHeapMb: 128,
    isHeadlessShell: true
  });
  assert.equal(shellArgs.includes('--headless=new'), false);
  assert.ok(shellArgs.includes('--js-flags=--max-old-space-size=128 --max-semi-space-size=2 --optimize-for-size'));
});

test('findBrowserExecutable selects chrome-headless-shell for headless and skips it for visible GUI', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clone-pc-shell-'));
  try {
    const shellDir = getHeadlessShellDir(dir);
    fs.mkdirSync(shellDir, { recursive: true });
    const fakeShell = path.join(shellDir, 'chrome-headless-shell.exe');
    fs.writeFileSync(fakeShell, 'stub');

    assert.equal(isHeadlessShellPath(fakeShell), true);
    const pickedHeadless = findBrowserExecutable('', { dataDir: dir, preferHeadlessShell: true, requireVisibleGui: false });
    assert.equal(pickedHeadless, fakeShell);

    const pickedGui = findBrowserExecutable(fakeShell, { dataDir: dir, preferHeadlessShell: true, requireVisibleGui: true });
    assert.notEqual(pickedGui, fakeShell);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('createAppUpdater detects staged update in portable .update folder', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clone-pc-upd-'));
  try {
    const portableRoot = path.join(dir, 'ClonePC');
    const appDir = path.join(portableRoot, 'app');
    const updAppDir = path.join(portableRoot, '.update', 'app', 'src');
    fs.mkdirSync(appDir, { recursive: true });
    fs.mkdirSync(updAppDir, { recursive: true });
    fs.writeFileSync(path.join(portableRoot, 'ClonePC.exe'), 'old');
    fs.writeFileSync(path.join(appDir, 'build-meta.json'), JSON.stringify({
      version: '1.0.0',
      buildId: '20261210-100000',
      builtAt: '2026-12-10T10:00:00.000Z'
    }));
    fs.writeFileSync(path.join(portableRoot, '.update', 'ClonePC.exe'), 'new');
    fs.writeFileSync(path.join(updAppDir, 'main.js'), '// main');
    fs.writeFileSync(path.join(portableRoot, '.update', 'build-meta.json'), JSON.stringify({
      version: '1.0.0',
      buildId: '20261210-112000',
      builtAt: '2026-12-10T11:20:00.000Z'
    }));

    const updater = createAppUpdater({ projectRoot: appDir, onShutdown: () => {} });
    const st = updater.getStatus();
    assert.equal(st.isPortable, true);
    assert.equal(st.currentBuildId, '20261210-100000');
    assert.equal(st.hasStagedUpdate, true);
    assert.equal(st.stagedBuildId, '20261210-112000');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('buildLoginAndProbeScript prioritizes visible NetGate/CharSelect/Retry over hidden #naU and background #tabs', async () => {
  function makeMockEnv(elements, extraDoc = {}) {
    const byId = new Map(elements.map((e) => [e.id, e]));
    function matchesSel(el, sel) {
      return sel.split(',').some((part) => {
        const s = part.trim().split(/\s+/).pop();
        if (s.startsWith('#')) return el.id === s.slice(1);
        if (s.startsWith('.')) return (el.classList?.items || []).includes(s.slice(1));
        if (s === 'button') return el.tagName === 'BUTTON';
        if (s === '[data-slot]') return el.hasSlot === true;
        return false;
      });
    }
    let document;
    function queryAll(sel) {
      return elements.filter((e) => matchesSel(e, sel));
    }
    document = {
      readyState: extraDoc.readyState || 'complete',
      title: 'Võ Lâm Idle',
      body: { innerText: 'Bạc: 1.5M KNB: 20' },
      documentElement: {},
      getElementById: (id) => byId.get(id) || null,
      querySelector: (sel) => elements.find((e) => matchesSel(e, sel)) || null,
      querySelectorAll: queryAll
    };
    for (const el of elements) {
      el.querySelectorAll = queryAll;
      el.querySelector = (sel) => elements.find((e) => matchesSel(e, sel)) || null;
    }
    const ctx = {
      window: null,
      document,
      Event: class { constructor(t) { this.type = t; } },
      HTMLInputElement: { prototype: {} },
      getComputedStyle: (el) => el.style || { display: 'block', visibility: 'visible', opacity: '1' },
      setTimeout,
      Date
    };
    ctx.window = ctx;
    return ctx;
  }

  function makeEl(id, { visible = true, disabled = false, tagName = 'DIV', text = '', classes = [], parent = null, onClick = null, hasSlot = false } = {}) {
    const el = {
      id,
      tagName,
      value: '',
      disabled,
      hidden: false,
      offsetWidth: visible ? 100 : 0,
      offsetHeight: visible ? 30 : 0,
      textContent: text,
      innerText: text,
      hasSlot,
      parentElement: parent,
      style: visible ? { display: 'block', visibility: 'visible', opacity: '1' } : { display: 'none', visibility: 'hidden', opacity: '1' },
      classList: { items: classes, contains: (c) => classes.includes(c) },
      getClientRects: () => (visible ? [1] : []),
      getAttribute: () => null,
      dispatchEvent: () => {},
      click() {
        el.clicked = (el.clicked || 0) + 1;
        if (onClick) onClick(el);
      }
    };
    return el;
  }

  const script = buildLoginAndProbeScript({ username: 'cloneUser', password: 'pw1', charName: '' });

  // Case 1: Hidden #naU/#naP/#naIn + visible #ngU/#ngP/#ngIn + visible #tabs behind overlay
  const hiddenModal = makeEl('accModal', { visible: false, classes: ['hidden'] });
  const naU = makeEl('naU', { visible: false, parent: hiddenModal });
  const naP = makeEl('naP', { visible: false, parent: hiddenModal });
  const naIn = makeEl('naIn', { visible: false, tagName: 'BUTTON', text: 'Đăng nhập', parent: hiddenModal });
  const ngU = makeEl('ngU', { visible: true });
  const ngP = makeEl('ngP', { visible: true });
  const ngIn = makeEl('ngIn', { visible: true, tagName: 'BUTTON', text: 'Đăng nhập' });
  const tabs = makeEl('tabs', { visible: true });

  const ctx1 = makeMockEnv([hiddenModal, naU, naP, naIn, ngU, ngP, ngIn, tabs]);
  const res1 = await vm.runInNewContext(script, ctx1);
  assert.equal(res1.phase, 'LOGGING_IN');
  assert.equal(ngU.value, 'cloneUser');
  assert.equal(ngP.value, 'pw1');
  assert.equal(ngIn.clicked, 1);
  assert.equal(naU.value, '');

  // Case 2: #csel + #csGo disabled until first .cs-slot is clicked
  const csGo = makeEl('csGo', { visible: true, disabled: true, tagName: 'BUTTON', text: 'Vào Game' });
  const slot1 = makeEl('slot1', {
    visible: true,
    classes: ['cs-slot'],
    text: 'ThieuLam01 Lv.90',
    hasSlot: true,
    onClick: () => { csGo.disabled = false; }
  });
  const csel = makeEl('csel', { visible: true });
  const ctx2 = makeMockEnv([csel, slot1, csGo, tabs]);
  const res2 = await vm.runInNewContext(script, ctx2);
  assert.equal(res2.phase, 'CHAR_SELECT');
  assert.equal(slot1.clicked, 1);
  assert.equal(csGo.clicked, 1);

  // Case 3: #ngRetry visible
  const ngRetry = makeEl('ngRetry', { visible: true, tagName: 'BUTTON', text: 'Thử lại' });
  const ctx3 = makeMockEnv([ngRetry, tabs]);
  const res3 = await vm.runInNewContext(script, ctx3);
  assert.equal(res3.phase, 'RETRYING');
  assert.equal(ngRetry.clicked, 1);

  // Case 4: No auth overlays visible, #tabs visible -> IN_GAME
  const hud = makeEl('hud', { visible: true, text: 'Bạc: 1.5M KNB: 20' });
  const hName = makeEl('hName', { visible: true, text: 'TieuLongNu' });
  const ctx4 = makeMockEnv([tabs, hud, hName]);
  const res4 = await vm.runInNewContext(script, ctx4);
  assert.equal(res4.phase, 'IN_GAME');
  assert.equal(res4.charName, 'TieuLongNu');

  // Case 5: v1041 compact/mobile HUD (#tabs has 0x0 size, #netBtn absent, #modal hidden, #hud + #ktcBtn visible) -> IN_GAME
  const hiddenTabs = makeEl('tabs', { visible: false });
  const hiddenModal2 = makeEl('modal', { visible: false, classes: ['dn20m', 'hidden'] });
  const ktcBtn = makeEl('ktcBtn', { visible: true, tagName: 'BUTTON', text: 'Kỳ Trân Các' });
  const ctx5 = makeMockEnv([hiddenTabs, hiddenModal2, hud, ktcBtn, hName]);
  const res5 = await vm.runInNewContext(script, ctx5);
  assert.equal(res5.phase, 'IN_GAME');
});

test('buildScanCharNameScript extracts charName from __pcCharName bridge and syncMainCharNameToClones updates Clones', async () => {
  const ctx = {
    window: null,
    document: { getElementById: () => null, querySelector: () => null },
    __pcCharName: 'ẢoẢnhPhiHồ',
    setTimeout
  };
  ctx.window = ctx;
  const scanRes = await vm.runInNewContext(buildScanCharNameScript(), ctx);
  assert.equal(scanRes.ok, true);
  assert.equal(scanRes.charName, 'ẢoẢnhPhiHồ');
  assert.equal(scanRes.source, 'bridge');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clone-pc-sync-'));
  try {
    const store = new ConfigStore(dir);
    store.load();
    const m = store.upsertAccount({ username: 'm1', password: 'p', role: 'MAIN' });
    const c1 = store.upsertAccount({ username: 'c1', password: 'p', role: 'CLONE' });
    const c2 = store.upsertAccount({ username: 'c2', password: 'p', role: 'CLONE', mainAccountId: m.id });
    const coordinator = new Coordinator(store);
    const synced = coordinator.syncMainCharNameToClones(m.id, 'ẢoẢnhPhiHồ');
    assert.equal(synced, 2);
    assert.equal(store.getAccount(c1.id).transferConfig.targetMainCharName, 'ẢoẢnhPhiHồ');
    assert.equal(store.getAccount(c2.id).transferConfig.targetMainCharName, 'ẢoẢnhPhiHồ');
    await coordinator.shutdown();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Coordinator.startAccount deduplicates concurrent staggered starts and stopAll aborts queued launches', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clone-pc-dedup-'));
  try {
    const store = new ConfigStore(dir);
    store.load();
    store.updateSettings({ staggerLoginMs: 80 });
    const c1 = store.upsertAccount({ username: 'c1', password: 'p', role: 'CLONE' });
    const c2 = store.upsertAccount({ username: 'c2', password: 'p', role: 'CLONE' });

    const coordinator = new Coordinator(store);
    let createCalls = 0;
    let shutdownCalls = 0;
    const closedTargets = [];

    coordinator.pool.createIsolatedPage = async ({ accountId }) => {
      createCalls++;
      return {
        page: {
          onCdp: () => {},
          send: async () => ({})
        },
        closePage: async () => {
          closedTargets.push(accountId);
        }
      };
    };
    coordinator.pool.shutdownAll = async () => {
      shutdownCalls++;
    };

    // Call startAccount 5 times concurrently on the same account -> synchronously STARTING on call #1
    const p1 = coordinator.startAccount(c1.id);
    assert.equal(coordinator._getRuntime(c1.id).status, 'STARTING');
    await Promise.all([
      p1,
      coordinator.startAccount(c1.id),
      coordinator.startAccount(c1.id),
      coordinator.startAccount(c1.id),
      coordinator.startAccount(c1.id)
    ]);
    assert.equal(createCalls, 1);

    // Queue c2 (staggered), then call stopAll() immediately before stagger finishes -> c2 must NOT open a tab!
    const beforeCalls = createCalls;
    const p2 = coordinator.startAccount(c2.id);
    await coordinator.stopAll();
    await p2.catch(() => {});
    assert.equal(createCalls, beforeCalls);
    assert.ok(shutdownCalls >= 1);
    assert.ok(closedTargets.includes(c1.id));

    await coordinator.shutdown();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('buildLoginAndProbeScript clicks visible "Bắt đầu trò chơi" button inside #modal instead of hanging', async () => {
  let clickedStart = false;
  const startBtn = {
    disabled: false,
    offsetWidth: 180,
    offsetHeight: 42,
    innerText: 'Bắt đầu trò chơi',
    textContent: 'Bắt đầu trò chơi',
    parentElement: null,
    classList: { contains: () => false },
    getClientRects: () => [{ width: 180, height: 42 }],
    click() { clickedStart = true; }
  };
  const modalEl = {
    id: 'modal',
    offsetWidth: 320,
    offsetHeight: 200,
    innerText: 'Bắt đầu trò chơi',
    textContent: 'Bắt đầu trò chơi',
    classList: { contains: () => false },
    parentElement: null,
    querySelectorAll: () => [startBtn]
  };
  startBtn.parentElement = modalEl;

  const doc = {
    readyState: 'complete',
    body: { classList: { contains: () => false } },
    documentElement: {},
    getElementById(id) { return id === 'modal' ? modalEl : null; },
    querySelector() { return null; },
    querySelectorAll(sel) {
      if (String(sel).includes('button')) return [startBtn];
      return [];
    }
  };
  const ctx = {
    window: null,
    document: doc,
    getComputedStyle: () => ({ display: 'block', visibility: 'visible', opacity: '1' }),
    setTimeout
  };
  ctx.window = ctx;

  const res = await vm.runInNewContext(buildLoginAndProbeScript({ username: 'u1', password: 'p1' }), ctx);
  assert.equal(clickedStart, true);
  assert.equal(res.phase, 'SPLASH');
});

test('createAppUpdater detects newer GitHub Release and ignores identical releaseTag', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clone-pc-gh-rel-'));
  try {
    const portableRoot = path.join(dir, 'ClonePC');
    const appDir = path.join(portableRoot, 'app');
    fs.mkdirSync(appDir, { recursive: true });
    fs.writeFileSync(path.join(portableRoot, 'ClonePC.exe'), 'exe');
    fs.writeFileSync(path.join(appDir, 'build-meta.json'), JSON.stringify({
      version: '1.0.0',
      buildId: '20261210-100000',
      builtAt: '2026-12-10T10:00:00.000Z',
      releaseTag: 'v1.0.0',
      commitSha: 'aaaa1111',
      githubRepo: 'owner/repo',
      githubBranch: 'main'
    }));

    const mockFetchNewer = async (url) => {
      if (url.includes('/releases/latest')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            tag_name: 'v1.1.0',
            name: 'Clone PC v1.1.0',
            published_at: '2026-12-10T12:00:00.000Z',
            assets: [
              { name: 'ClonePC-Update.zip', browser_download_url: 'https://example.test/ClonePC-Update.zip' }
            ]
          })
        };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    };

    const updater = createAppUpdater({ projectRoot: appDir, onShutdown: () => {}, fetchImpl: mockFetchNewer });
    const st = await updater.getStatusAsync({ forceRemote: true });
    assert.equal(st.hasGithubUpdate, true);
    assert.equal(st.githubSource, 'release');
    assert.equal(st.githubTargetId, 'v1.1.0');

    // Identical releaseTag + matching commitSha -> no update
    const mockFetchSame = async (url) => {
      if (url.includes('/releases/latest')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            tag_name: 'v1.0.0',
            published_at: '2026-12-10T10:00:00.000Z',
            assets: [
              { name: 'ClonePC-Update.zip', browser_download_url: 'https://example.test/ClonePC-Update.zip' }
            ]
          })
        };
      }
      if (url.includes('/commits/main')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            sha: 'aaaa1111',
            commit: { message: 'initial', committer: { date: '2026-12-10T10:00:00.000Z' } }
          })
        };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    };
    const updaterSame = createAppUpdater({ projectRoot: appDir, onShutdown: () => {}, fetchImpl: mockFetchSame });
    const stSame = await updaterSame.getStatusAsync({ forceRemote: true });
    assert.equal(stSame.hasGithubUpdate, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('createAppUpdater falls back to GitHub branch commit zipball when no release exists', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clone-pc-gh-br-'));
  try {
    const portableRoot = path.join(dir, 'ClonePC');
    const appDir = path.join(portableRoot, 'app');
    fs.mkdirSync(appDir, { recursive: true });
    fs.writeFileSync(path.join(portableRoot, 'ClonePC.exe'), 'exe');
    fs.writeFileSync(path.join(appDir, 'build-meta.json'), JSON.stringify({
      version: '1.0.0',
      buildId: '20261210-100000',
      builtAt: '2026-12-10T10:00:00.000Z',
      commitSha: 'oldsha000',
      githubRepo: 'owner/repo',
      githubBranch: 'main'
    }));

    const mockFetchBranch = async (url) => {
      if (url.includes('/releases/latest')) {
        return { ok: false, status: 404, json: async () => ({}) };
      }
      if (url.includes('/commits/main')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            sha: 'abcdef1234567890',
            commit: { message: 'fix: update autopilot', committer: { date: '2026-12-10T10:05:00.000Z' } }
          })
        };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    };

    const updater = createAppUpdater({ projectRoot: appDir, onShutdown: () => {}, fetchImpl: mockFetchBranch });
    const st = await updater.getStatusAsync({ forceRemote: true });
    assert.equal(st.hasGithubUpdate, true);
    assert.equal(st.githubSource, 'branch');
    assert.equal(st.githubTargetId, 'gh-abcdef1');
    assert.equal(st.githubNotes, 'fix: update autopilot');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Tower 1000 detection ignores static UI description and self-heals false towerDoneDate from server', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clone-pc-tw-heal-'));
  try {
    const autoSrc = buildAutoPilotInjectScript({ tabIndex: 0, autoConfig: defaultAutoConfig('MAIN'), immediate: true });
    const noAccStart = autoSrc.indexOf('var norm = function');
    const noAccEnd = autoSrc.indexOf('\n  var DEF =', noAccStart);
    const limStart = autoSrc.indexOf('function isTower1000LimitText(');
    const limEnd = autoSrc.indexOf('\n  function detectTower1000InLiveUi(', limStart);
    assert.equal(noAccStart > 0 && noAccEnd > noAccStart && limStart > 0 && limEnd > limStart, true);

    const checkFn = vm.runInNewContext(
      `${autoSrc.slice(noAccStart, noAccEnd)}\n${autoSrc.slice(limStart, limEnd)}\nisTower1000LimitText;`
    );
    const staticZeroUi = 'Vào Thông Thiên Tháp leo tiếp đúng tầng đang dừng. Mỗi ngày leo tối đa 1000 tầng. Kỷ lục: tầng 31002 Hôm nay: 0 / 1000 tầng · còn 1000 tầng Vào tháp (tầng 31003)';
    assert.equal(checkFn(staticZeroUi), false);
    assert.equal(checkFn('Hôm nay: 250 / 1000 tầng · còn 750 tầng'), false);
    assert.equal(checkFn('Hôm nay: 1000 / 1000 tầng · đã đủ, 0 giờ leo tiếp'), true);
    assert.equal(checkFn('Thông báo: Đã đạt giới hạn 1000 tầng hôm nay'), true);

    const store = new ConfigStore(dir);
    store.load();
    const acc = store.upsertAccount({
      username: 'Lolololo',
      password: '123',
      role: 'MAIN',
      autoConfig: { ...defaultAutoConfig('MAIN'), afterDailyEnabled: true, afterDailyFarm: false, thap: true }
    });
    const vnDate = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
    store.updateAccountTowerMetrics(acc.id, { floorToday: 1000 });
    store.markAccountTowerDone(acc.id, vnDate);
    assert.equal(store.getAccount(acc.id).dailyProgress.towerDoneDate, vnDate);

    const coord = new Coordinator(store);
    const rt = coord._getRuntime(acc.id);
    // Spurious non-server soft_limit telemetry must not overwrite once server confirms 0/1000
    coord._updateTowerSpeedTracker(acc.id, rt, {
      towerServerConfirmed: true,
      towerToday: 0,
      towerMax: 1000,
      towerFloor: 31003,
      towerDone: false,
      inTower: false
    });

    const healed = store.getAccount(acc.id);
    assert.equal(healed.dailyProgress.towerDoneDate, '');
    assert.equal(healed.dailyProgress.towerFloorToday, 0);
    assert.equal(healed.dailyProgress.towerAbsFloor, 31003);
    assert.equal(rt.towerLatestFloor, 0);
    assert.equal(rt.towerAbsFloor, 31003);
    await coord.stopAll();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('autopilot-template Server-Truth extracts live H5.st / tbkSt / dt and ignores pb_soft_skip & dt.con=0', () => {
  const autoSrc = buildAutoPilotInjectScript({ tabIndex: 0, autoConfig: defaultAutoConfig('CLONE'), immediate: true });
  const normStart = autoSrc.indexOf('var norm = function');
  const normEnd = autoSrc.indexOf('\n  var DEF =', normStart);
  const stStart = autoSrc.indexOf('  var STATIC_DUNGEONS =');
  const stEnd = autoSrc.indexOf('\n  function note(', stStart);
  assert.ok(normStart > 0 && normEnd > normStart && stStart > 0 && stEnd > stStart);

  const memLs = new Map();
  let lastTelemetry = null;
  const A = {
    cfg: { on: true, dt: true, pb: true, tbk: true, st: true, qua: true, khan: true, knbMua: 1000, knbGiu: 0, doiNguyenLieu: ['Đại Hồng Bao'], dungDaiHongBao: true, lienDau: false },
    cool: { pb_soft_skip: Date.now() + 300_000 },
    info: {
      ok: true,
      lvl: 90,
      cs: 0,
      knb: 200,
      knbk: 50,
      lb: 4,
      ldt: 0,
      ldtMua: 0,
      ldtMax: 100,
      dt: { today: 100, max: 200, con: 0, du: false },
      qua: { login: 0, lvms: 0 },
      khan: true,
      dg: false,
      sat: false,
      tower: false
    }
  };
  const h5Sym = {
    DG_RUNS: 2,
    DUNGEONS: [{ id: 'dvc', lv: 20 }, { id: 'tbk', lv: 50 }, { id: 'lal', lv: 80 }, { id: 'pdq', lv: 110 }],
    GS: { bat: true, t: Date.now(), hbd: { dhb: 0, hb: 1 } },
    gsOn: () => true,
    gsSt: () => ({ q: { giay: 100, but: 100, muc: 100, hoa: 100 }, doi: {} }),
    GS_DOI: [['dhb', 100, { dhb: 1 }, 1, 1]],
    GS_Q: [['giay'], ['but'], ['muc'], ['hoa']],
    NG: { bat: false, t: 0 },
    ngOn: () => false
  };
  const win = {
    H5: {
      st: {
        char: { lvl: 90, reborn: 0, gold: 2_500_000 },
        used: { dg: { dvc: 2, tbk: 1, lal: 0 } },
        knbDay: { used: 350, max: 1000 },
        knbMua: { con: 650 },
        amat: { dhb: 3, hb: 1 },
        gb: { key: 'slot1', ok: true, killed: true }
      },
      tbkSt: { bat: true, dang: false, con: 25 * 60_000, dung: 35 * 60_000, phut: 60, cua: 2, cua1: 1 },
      G: (k) => h5Sym[k]
    },
    AndroidBridge: {
      onLiveTelemetry: (_tab, json) => { lastTelemetry = JSON.parse(json); }
    }
  };
  const dayData = { pbx: 1, knbDone: 1, tbkx2: 1 };
  const sandbox = {
    window: win,
    localStorage: {
      getItem: (k) => memLs.get(k) || null,
      setItem: (k, v) => memLs.set(k, String(v)),
      removeItem: (k) => memLs.delete(k)
    },
    A,
    TAB: 0,
    KNB_NGAY: 1000,
    vnDay: () => '2026-12-11',
    dayKey: (k) => 'vlm_auto_' + k,
    dayGet: (k) => dayData[k] || 0,
    daySet: (k, v) => { dayData[k] = v; },
    demKnb: () => 0,
    sanKnb: () => 0,
    pbXong: () => dayData.pbx > 0,
    tbkXong: () => dayData.tbkx2 > 0,
    getActiveBossHkSlot: () => '2026-12-11_720',
    bossHkClearedSet: () => {},
    readExactTowerSnapshot: () => ({ fromServer: true, today: 120, max: 1000, absFloor: 1120, du: false }),
    isTowerDailyDoneNow: () => false,
    isInTowerNow: () => false,
    readCurrentTowerFloor: () => 1120
  };
  vm.runInNewContext(
    `${autoSrc.slice(normStart, normEnd)}\n${autoSrc.slice(stStart, stEnd)}\npublishLiveTelemetry('test');`,
    sandbox
  );

  assert.ok(lastTelemetry);
  assert.equal(lastTelemetry.dtDone, false, 'dt.today=100 < dt.max=200 must stay NOT done even when dt.con=0');
  assert.equal(lastTelemetry.pbServerConfirmed, true);
  assert.equal(lastTelemetry.pbDone, false, 'pb_soft_skip must NOT falsely mark pbDone=true when 3/6 remain');
  assert.equal(lastTelemetry.pbRem, 3);
  assert.equal(lastTelemetry.pbSummary, '3/6');
  assert.equal(lastTelemetry.knbServerConfirmed, true);
  assert.equal(lastTelemetry.knbDone, 350);
  assert.equal(lastTelemetry.knbRem, 650);
  assert.equal(lastTelemetry.knbAffordable, 250);
  assert.equal(lastTelemetry.dhbBagServerConfirmed, true);
  assert.equal(lastTelemetry.dhbInBag, 3);
  assert.equal(lastTelemetry.evServerConfirmed, true);
  assert.equal(lastTelemetry.evActive, true);
  assert.equal(lastTelemetry.dhbDone, 0);
  assert.equal(lastTelemetry.tbkServerConfirmed, true);
  assert.equal(lastTelemetry.tbkDone, false);
  assert.equal(lastTelemetry.tbkUsedMin, 35);
  assert.equal(lastTelemetry.tbkRemMin, 25);
  assert.equal(lastTelemetry.stDone, false);
  assert.equal(lastTelemetry.stLb, 4);
  assert.equal(lastTelemetry.bossHkServerKilled, true);
  assert.equal(lastTelemetry.bossHkKills, 1);
});

test('KNB khoa priority: buys full Lien Dau turns before allowing daTau LBDT purchases', async () => {
  const autoSrc = buildAutoPilotInjectScript({ tabIndex: 0, autoConfig: defaultAutoConfig('CLONE'), immediate: true });
  // Verify apiTasks executes lienDau before daTau
  const ldIdx = autoSrc.indexOf("[lienDau, 'lienDau']");
  const dtIdx = autoSrc.indexOf("[daTau, 'daTau']");
  assert.ok(ldIdx > 0 && dtIdx > 0 && ldIdx < dtIdx, 'lienDau must run BEFORE daTau in apiTasks');

  const normStart = autoSrc.indexOf('var norm = function');
  const normEnd = autoSrc.indexOf('\n  var DEF =', normStart);
  const ldStart = autoSrc.indexOf('  function getLienDauKnbkReserve(');
  const dtEnd = autoSrc.indexOf('\n  async function muaLb(', ldStart);
  assert.ok(ldStart > 0 && dtEnd > ldStart);

  const rpcs = [];
  const apis = [];
  let serverMe = { con: 2, mua: 0, muaMax: 5, muaGia: 20, xu: 100, pts: 1000, hang: 1 };
  const A = {
    cfg: { on: true, dt: true, ldtMua: true, pd: false, lienDau: true, lienDauMua: 5, thapNeDon: false, k2k: 0 },
    cool: {},
    ldState: null
  };
  const infoObj = {
    ok: true,
    lvl: 100,
    knb: 0,
    knbk: 120,
    ldt: 0,
    ldtMua: 0,
    ldtMax: 10,
    dt: { today: 100, max: 120, con: 80, du: false },
    gia: { ldt: 20 }
  };
  const dayData = {};
  const sandbox = {
    window: {
      H5: { inGame: true },
      AndroidBridge: { onLiveTelemetry: () => {} }
    },
    A,
    sleep: async () => {},
    vnDay: () => '2026-12-11',
    dayGet: (k) => dayData[k] || 0,
    dayAdd: (k, n) => { dayData[k] = (dayData[k] || 0) + n; return true; },
    dayClear: (k) => { delete dayData[k]; },
    ready: () => true,
    note: () => {},
    info: async () => infoObj,
    need: () => 5,
    readKnbkNow: (I) => I.knbk,
    publishLiveTelemetry: () => {},
    getCloudSafeDomTiming: () => ({ apiActionMs: 5000 }),
    buyLdtFromHiddenKtcDom: async () => 0,
    k2k: async () => 0,
    h5Rpc: async (cmd) => {
      rpcs.push(cmd);
      if (cmd === 'dt.xem') return { mo: true, me: { ...serverMe } };
      if (cmd === 'dt.mua') {
        serverMe.mua++;
        serverMe.con++;
        return { con: serverMe.con, mua: serverMe.mua };
      }
      if (cmd === 'dt.danh') {
        serverMe.con = Math.max(0, serverMe.con - 1);
        return { thang: 0, da: 10, xu: 5, me: { ...serverMe }, tran: { ten: ['Me', 'Opp'] } };
      }
      return {};
    },
    api: async (act, arg) => {
      apis.push({ act, arg });
      if (act === 'muaKtc' && arg.k === 'ldt') {
        const bought = arg.n | 0;
        infoObj.ldtMua += bought;
        infoObj.knbk -= bought * 20;
        return { ok: true, n: bought };
      }
      return { ok: false };
    }
  };
  vm.runInNewContext(
    `${autoSrc.slice(normStart, normEnd)}\n${autoSrc.slice(ldStart, dtEnd)}\nglobalThis.__exp = { getLienDauKnbkReserve, lienDau, daTau };`,
    sandbox
  );

  // 1. Before lienDau fetches dt.xem -> holdAll=true, daTau MUST NOT buy LBDT
  const resvBefore = sandbox.__exp.getLienDauKnbkReserve(infoObj);
  assert.equal(resvBefore.holdAll, true);
  await sandbox.__exp.daTau(infoObj);
  assert.equal(apis.filter((x) => x.act === 'muaKtc').length, 0, 'daTau must hold LBDT before lienDau checks dt.xem');

  // 2. Run lienDau() even with con=2 -> buys ALL 5 turns upfront (100 KNB khoa) FIRST!
  await sandbox.__exp.lienDau(infoObj);
  const muaCalls = rpcs.filter((c) => c === 'dt.mua').length;
  assert.equal(muaCalls, 5, 'lienDau must buy full 5 turns upfront even when free turns con > 0');
  assert.equal(infoObj.knbk, 20, '120 - 5*20 = 20 KNB khoa remaining for LBDT');

  // 3. Now reserve drops to 0 and daTau buys ONLY 1 LBDT with remaining 20 KNB khoa
  const resvAfter = sandbox.__exp.getLienDauKnbkReserve(infoObj);
  assert.equal(resvAfter.holdAll, false);
  assert.equal(resvAfter.reserveKnbk, 0);
  await sandbox.__exp.daTau(infoObj);
  const ldtBuys = apis.filter((x) => x.act === 'muaKtc' && x.arg.k === 'ldt');
  assert.equal(ldtBuys.length, 1);
  assert.equal(ldtBuys[0].arg.n, 1, 'daTau buys LBDT strictly from leftover KNB khoa');
  assert.equal(infoObj.knbk, 0);
});

test('PC openVisibleInspector keeps AutoPilot running in visible window and forwards live bridge & config updates', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clone-pc-vis-'));
  try {
    const store = new ConfigStore(dir);
    store.load();
    const acc = store.upsertAccount({
      username: 'vis_user',
      password: 'secret',
      role: 'CLONE',
      autoConfig: { ...defaultAutoConfig('CLONE'), treoMayToiManHinh: true, lienDau: true, lienDauMua: 6 }
    });
    const coord = new Coordinator(store);

    let capturedOpts = null;
    const pushedExprs = [];
    const fakeProc = {
      pid: 99999,
      exitCode: null,
      _handlers: {},
      once(ev, cb) { this._handlers[ev] = cb; },
      _visibleHandle: {
        evaluate: async (expr) => { pushedExprs.push(expr); return 'pushed'; },
        close: () => {}
      }
    };
    coord.pool.launchVisibleWindow = async (opts) => {
      capturedOpts = opts;
      return fakeProc;
    };

    await coord.openVisibleInspector(acc.id);
    assert.ok(capturedOpts);
    assert.ok(capturedOpts.autoInjectScript.length > 1000, 'autoInjectScript must be passed into visible window');
    assert.ok(capturedOpts.autoInjectScript.includes('"treoMayToiManHinh":false'), 'visible window must keep screen bright');

    capturedOpts.onAutoInstalled();
    assert.equal(coord._getRuntime(acc.id).autoInstalled, true);

    capturedOpts.onBridgePayload(JSON.stringify({
      type: 'telemetry',
      data: { dtDone: false, daTauQuest: '45/200', pbDone: false, knbSummary: '0/0', daiHongBao: '0/1', bossHoangKim: '0/4 lượt' }
    }));
    assert.equal(coord._getRuntime(acc.id).telemetry.daTauQuest, '45/200');

    // Live autoConfig edit while visible window is open pushes directly into visible window
    store.upsertAccount({ id: acc.id, username: acc.username, autoConfig: { lienDauMua: 10, treoMayToiManHinh: true } });
    await coord.pushAutoConfigToRunning(acc.id);
    assert.equal(pushedExprs.length, 1);
    assert.ok(pushedExprs[0].includes('"lienDauMua":10'));
    assert.ok(pushedExprs[0].includes('"treoMayToiManHinh":false'));

    await coord.stopAll();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('compareVersions and createAppUpdater prevent false alerts and downgrades when release exists', async () => {
  assert.equal(compareVersions('v1.2.2', '1.2.2'), 0);
  assert.equal(compareVersions('v1.2.1', '1.2.2'), -1);
  assert.equal(compareVersions('v1.2.3', '1.2.2'), 1);
  assert.equal(compareVersions('v1.10.0', '1.2.2'), 1);
  assert.equal(compareVersions('v20261211-234944', '1.2.2'), null);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clone-pc-semver-upd-'));
  try {
    const portableRoot = path.join(dir, 'ClonePC');
    const appDir = path.join(portableRoot, 'app');
    fs.mkdirSync(appDir, { recursive: true });
    fs.writeFileSync(path.join(portableRoot, 'ClonePC.exe'), 'exe');
    fs.writeFileSync(path.join(appDir, 'build-meta.json'), JSON.stringify({
      version: '1.2.2',
      buildId: '20261212-135000',
      builtAt: '2026-12-12T06:50:00.000Z',
      releaseTag: 'v1.2.2',
      commitSha: 'localsha1',
      githubRepo: 'owner/repo',
      githubBranch: 'main'
    }));

    // 1. Same releaseTag v1.2.2 must NOT fall through to /commits/main even if commitSha differs!
    let hitCommits = false;
    const mockSameRelease = async (url) => {
      if (url.includes('/releases/latest')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            tag_name: 'v1.2.2',
            published_at: '2026-12-12T07:05:00.000Z',
            assets: [{ name: 'ClonePC-Update.zip', browser_download_url: 'https://example.test/u.zip' }]
          })
        };
      }
      if (url.includes('/commits/')) {
        hitCommits = true;
        return { ok: true, status: 200, json: async () => ({ sha: 'othersha9', commit: { message: 'later commit' } }) };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    };
    const u1 = createAppUpdater({ projectRoot: appDir, onShutdown: () => {}, fetchImpl: mockSameRelease });
    const st1 = await u1.getStatusAsync({ forceRemote: true });
    assert.equal(st1.hasGithubUpdate, false);
    assert.equal(hitCommits, false, 'updater must NOT fall through to branch commits when valid release exists');

    // 2. Older remote release (v1.2.1 < v1.2.2) must NOT trigger downgrade alert
    const mockOlderRelease = async (url) => {
      if (url.includes('/releases/latest')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            tag_name: 'v1.2.1',
            published_at: '2026-12-12T07:10:00.000Z',
            assets: [{ name: 'ClonePC-Update.zip', browser_download_url: 'https://example.test/u.zip' }]
          })
        };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    };
    const u2 = createAppUpdater({ projectRoot: appDir, onShutdown: () => {}, fetchImpl: mockOlderRelease });
    const st2 = await u2.getStatusAsync({ forceRemote: true });
    assert.equal(st2.hasGithubUpdate, false);

    // 3. Legacy timestamp tag on local (e.g. v20261211-234944) vs SemVer v1.2.2 -> if publishedAt is only 35s after builtAt, ignore false alert; if publishedAt is newer by >2m, allow upgrading to v1.2.2!
    const updDir = path.join(portableRoot, '.update');
    fs.mkdirSync(path.join(updDir, 'app', 'src'), { recursive: true });
    fs.writeFileSync(path.join(updDir, 'ClonePC.exe'), 'exe');
    fs.writeFileSync(path.join(updDir, 'app', 'src', 'main.js'), '// stub');
    fs.writeFileSync(path.join(updDir, 'build-meta.json'), JSON.stringify({
      version: '1.2.2',
      buildId: '20261212-135000',
      releaseTag: 'v1.2.2',
      commitSha: 'localsha1'
    }));
    // Staged update with identical releaseTag/buildId must NOT set hasStagedUpdate=true
    assert.equal(u1.getStatus().hasStagedUpdate, false);

    // 4. Newer remote release (v1.2.3 > v1.2.2) MUST detect update
    const mockNewer = async (url) => {
      if (url.includes('/releases/latest')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            tag_name: 'v1.2.3',
            published_at: '2026-12-12T07:15:00.000Z',
            assets: [{ name: 'ClonePC-Update.zip', browser_download_url: 'https://example.test/u123.zip' }]
          })
        };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    };
    const u3 = createAppUpdater({ projectRoot: appDir, onShutdown: () => {}, fetchImpl: mockNewer });
    const st3 = await u3.getStatusAsync({ forceRemote: true });
    assert.equal(st3.hasGithubUpdate, true);
    assert.equal(st3.githubTargetId, 'v1.2.3');

    // 5. HTTP 403 rate-limit on api.github.com must fall back to github.com web redirect + expanded_assets
    const mockRateLimited403 = async (url) => {
      if (url.startsWith('https://api.github.com/')) {
        return { ok: false, status: 403, json: async () => ({ message: 'API rate limit exceeded' }) };
      }
      if (url === 'https://github.com/owner/repo/releases/latest') {
        return {
          ok: false,
          status: 302,
          headers: new Map([['location', 'https://github.com/owner/repo/releases/tag/v1.2.19']])
        };
      }
      if (url.includes('/releases/expanded_assets/v1.2.19')) {
        return {
          ok: true,
          status: 200,
          text: async () => '<a href="/owner/repo/releases/download/v1.2.19/ClonePC-Update.zip">ClonePC-Update.zip</a>'
        };
      }
      return { ok: false, status: 404, text: async () => '' };
    };
    const u403 = createAppUpdater({ projectRoot: appDir, onShutdown: () => {}, fetchImpl: mockRateLimited403 });
    const gh403 = await u403.checkGithubUpdate({ force: true });
    assert.equal(gh403.hasGithubUpdate, true);
    assert.equal(gh403.githubSource, 'release');
    assert.equal(gh403.githubTargetId, 'v1.2.19');
    assert.equal(gh403.githubAssetName, 'ClonePC-Update.zip');
    assert.equal(
      gh403.githubDownloadUrl,
      'https://github.com/owner/repo/releases/download/v1.2.19/ClonePC-Update.zip'
    );
    assert.equal(gh403.githubError, '');
    const st403 = await u403.getStatusAsync({ forceRemote: false });
    assert.equal(st403.hasGithubUpdate, true);
    assert.equal(st403.githubTargetId, 'v1.2.19');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('buildPreloadScript restores sessionStorage auth tokens, kills CSS animations, and implements vlm:hoi/multiSession/rareDrop', async () => {
  const { buildPreloadScript } = await import('../src/inject/stealth-loop.js');
  const script = buildPreloadScript({
    tabIndex: 0,
    accountId: 'acc-preload',
    disableCanvasRender: true,
    sessionSnapshot: {
      jxidle_slot: '2',
      __sessionStorage: { h5auth_jxidle_auth: 'tok-xyz-123' }
    }
  });

  const lsMap = new Map();
  const ssMap = new Map();
  const makeStorage = (m) => ({
    get length() { return m.size; },
    key: (i) => Array.from(m.keys())[i] ?? null,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(String(k), String(v)); }
  });

  const emitted = [];
  const winListeners = new Map();
  const appendedStyles = [];
  const loc = { origin: 'https://volamidle.pages.dev' };
  const doc = {
    hidden: false,
    webkitHidden: false,
    visibilityState: 'visible',
    head: { appendChild: (el) => { appendedStyles.push(el); } },
    documentElement: { appendChild: (el) => { appendedStyles.push(el); } },
    getElementById: (id) => (appendedStyles.find((s) => s.id === id) || null),
    createElement: (tag) => ({ tagName: tag, id: '', textContent: '' }),
    addEventListener: () => {}
  };
  const win = {
    location: loc,
    __pcBridgeEmit: (payload) => emitted.push(JSON.parse(payload)),
    postMessage: (data) => {
      if (data && data.vlm === 'hoi' && data.k === 'luu') {
        const list = winListeners.get('message') || [];
        for (const fn of list) {
          fn({ source: win, data: { vlm: 'tra', id: data.id, r: { ok: true } } });
        }
      }
    },
    addEventListener: (t, fn) => {
      if (!winListeners.has(t)) winListeners.set(t, []);
      winListeners.get(t).push(fn);
    },
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {}
  };
  const FakeCanvas = { prototype: { getContext: () => ({}) } };
  const fn = new Function(
    'window', 'document', 'localStorage', 'sessionStorage', 'performance', 'HTMLCanvasElement', 'location',
    script
  );
  fn(win, doc, makeStorage(lsMap), makeStorage(ssMap), { now: () => Date.now() }, FakeCanvas, loc);

  assert.equal(lsMap.get('jxidle_slot'), '2');
  assert.equal(ssMap.get('h5auth_jxidle_auth'), 'tok-xyz-123');
  assert.equal(ssMap.get('jxidle_in'), '2');
  assert.ok(appendedStyles.some((s) => s.id === '__pcNoCssFx' && /animation:none!important/.test(s.textContent)));

  const exported = win.__pcSnapshotStorage();
  assert.equal(exported.jxidle_slot, '2');
  assert.equal(exported.__sessionStorage?.h5auth_jxidle_auth, 'tok-xyz-123');

  const luuRes = await win.__pcQueryGame('luu', null, 1500);
  assert.deepEqual(luuRes, { ok: true });

  for (const listener of winListeners.get('message') || []) {
    listener({
      source: win,
      data: {
        vlm: 'st',
        st: { ten: 'Hero', knb: 100, luong: 50, phien: 'da', moi: [{ id: 12, k: 'dp', n: 'Đồ Phổ VLMT' }] }
      }
    });
  }
  assert.ok(emitted.some((m) => m.type === 'multiSession' && m.data?.phien === 'da'));
  assert.ok(emitted.some((m) => m.type === 'rareDrop' && m.data?.n === 'Đồ Phổ VLMT'));
});

test('autopilot-core syncGameBlackScreenMode activates S.lowFx and official vlm:hoi den protocol', () => {
  const js = buildAutoPilotInjectScript({ tabIndex: 0, autoConfig: { treoMayToiManHinh: true } });
  assert.match(js, /window\.S\.lowFx\s*=\s*true/);
  assert.match(js, /cLowFx/);
  assert.match(js, /vlm:\s*'hoi'[^}]*k:\s*'den'/);
});

test('buildVisibleLaunchArgs launches standalone app window directly at gameUrl and disables browser CPU bloat', () => {
  const directArgs = buildVisibleLaunchArgs({
    port: 9333,
    userDataDir: 'C:\\tmp\\inspect-1',
    gameUrl: 'https://volamidle.pages.dev',
    proxyGroup: { proxyUrl: 'socks5://127.0.0.1:41000' },
    needsAuth: false
  });
  assert.ok(directArgs.includes('--app=https://volamidle.pages.dev'));
  assert.equal(directArgs.includes('--app=about:blank'), false);
  assert.ok(directArgs.includes('--disable-background-networking'));
  assert.ok(directArgs.includes('--renderer-process-limit=1'));

  const authArgs = buildVisibleLaunchArgs({
    port: 9334,
    userDataDir: 'C:\\tmp\\inspect-2',
    gameUrl: 'https://volamidle.pages.dev',
    proxyGroup: { proxyUrl: 'http://1.2.3.4:8080', username: 'u', password: 'p' },
    needsAuth: true
  });
  assert.ok(authArgs.includes('--app=about:blank'));
});

test('Two-way sync of theGiaoDich between ConfigStore, Coordinator bridge, and autopilot-template', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clone-pc-tgd-'));
  try {
    const store = new ConfigStore(dir);
    store.load();
    const acc = store.upsertAccount({ username: 'tgd_user', password: 'p', role: 'CLONE' });
    assert.equal(acc.autoConfig.theGiaoDich, false);
    assert.equal(acc.autoConfig.theGiaoDichPendingPush, false);

    // PC UI enables theGiaoDich -> marks pending push to sync into game S.autoTgd
    const updated = store.upsertAccount({
      id: acc.id,
      autoConfig: { ...acc.autoConfig, theGiaoDich: true }
    });
    assert.equal(updated.autoConfig.theGiaoDich, true);
    assert.equal(updated.autoConfig.theGiaoDichPendingPush, true);

    // Coordinator receives confirmation/toggle from in-game #tTgd -> updates store & clears pending push
    const coord = new Coordinator(store);
    coord._handlePageBridge(acc.id, JSON.stringify({
      type: 'inGameAutoTgd',
      data: { autoTgd: false, clearPendingPush: true }
    }));
    assert.equal(store.getAccount(acc.id).autoConfig.theGiaoDich, false);
    assert.equal(store.getAccount(acc.id).autoConfig.theGiaoDichPendingPush, false);

    // Telemetry fallback also updates store when no pending push
    coord._handlePageBridge(acc.id, JSON.stringify({
      type: 'telemetry',
      data: { inGameAutoTgd: true, serverTruthReady: true }
    }));
    assert.equal(store.getAccount(acc.id).autoConfig.theGiaoDich, true);

    const js = buildAutoPilotInjectScript({ tabIndex: 0, autoConfig: store.getAccount(acc.id).autoConfig });
    assert.ok(js.includes('readInGameAutoTgd'));
    assert.ok(js.includes('writeInGameAutoTgd'));
    assert.ok(js.includes("'tTgd'"));
    assert.ok(js.includes('inGameAutoTgd'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Classic Desktop UI uses dblclick without standalone Xem button and exposes synced #aGd + 8 tabs', () => {
  const html = fs.readFileSync(new URL('../src/ui/index.html', import.meta.url), 'utf8');
  const uiJs = fs.readFileSync(new URL('../src/ui/app.js', import.meta.url), 'utf8');
  assert.equal(html.includes('👁 Xem'), false);
  assert.ok(uiJs.includes("addEventListener('dblclick'"));
  assert.ok(uiJs.includes('/visible'));
  assert.ok(uiJs.includes('id="aGd"'));
  assert.ok(uiJs.includes("['basic', 'Cơ bản']"));
  assert.ok(uiJs.includes("['pc', 'Cài đặt PC']"));
  assert.ok(uiJs.includes('id="setSmartScale8to16"'));
  assert.ok(uiJs.includes('id="setTabPrivLimit"'));
  assert.ok(uiJs.includes('id="aAutoGamePrefs"'));
  assert.ok(uiJs.includes('id="aSellJunk"'));
  assert.ok(uiJs.includes('id="fServer"'));
  assert.ok(uiJs.includes('KNB dồn 1 ngày'));
  assert.ok(uiJs.includes('Đang cày'));
});

test('PC optimizations: smartScale8to16, daily stats, LBST Boss HK, miss reasons, H5.G orbit, and Skia/prefs', async () => {
  const { getVnClock, selectBossHkWavePlan } = await import('../src/core/shift-scheduler.js');
  const { buildPreloadScript } = await import('../src/inject/stealth-loop.js');
  const { buildLoginAndProbeScript } = await import('../src/inject/login-step.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clone-pc-opt-'));
  try {
    const store = new ConfigStore(dir);
    store.load();
    assert.equal(store.getSettings().smartScale8to16, false);
    assert.equal(store.getSettings().tabPrivateLimitMb, 350);

    const updatedSettings = store.updateSettings({ smartScale8to16: true, tabPrivateLimitMb: 320 });
    assert.equal(updatedSettings.smartScale8to16, true);
    assert.equal(updatedSettings.tabPrivateLimitMb, 320);

    const a1 = store.upsertAccount({ username: 'c1', password: 'p1', role: 'CLONE' });
    const a2 = store.upsertAccount({ username: 'c2', password: 'p2', role: 'CLONE', autoConfig: { preferredServer: 'Bạch Kim' } });
    assert.equal(a2.autoConfig.autoApplyGamePrefs, true);
    assert.equal(a2.autoConfig.autoSellJunk, true);
    assert.equal(a2.autoConfig.preferredServer, 'Bạch Kim');

    const { vnDate } = getVnClock();
    store.recordTransferStats(a1.id, { knb: 500, items: 3, vnDate });
    const coord = new Coordinator(store);
    try {
      coord.workers.set(a1.id, { accountId: a1.id, status: 'RUNNING', phase: 'IN_GAME', telemetry: {} });
      coord.workers.set(a2.id, { accountId: a2.id, status: 'LOGGING_IN', phase: 'LOGIN_SCREEN', telemetry: {} });

      coord._handlePageBridge(a1.id, JSON.stringify({
        type: 'telemetry',
        data: { lbstBossHkKills: 2, dtDone: false }
      }));
      coord._recordMissedBossSlots(`${vnDate}_720`, { vnDate, curMin: 755 }, store.listAccounts(), store.listProxyGroups(), updatedSettings);

      const snap = coord.getDashboardSnapshot();
      assert.equal(snap.queueSummary.onlinePlayingCount, 1);
      assert.equal(snap.queueSummary.loggingInCount, 1);
      assert.equal(snap.queueSummary.knbSentToday, 500);
      assert.equal(snap.queueSummary.itemsSentToday, 3);
      assert.equal(snap.queueSummary.bossHk.lbstKillsToday, 2);
      assert.equal(snap.queueSummary.bossHk.bossHkTotalKillsToday, 2);
      assert.equal(snap.queueSummary.bossHk.missesToday.length, 2);
      assert.equal(snap.queueSummary.smartScaleActive, true);
    } finally {
      await coord.shutdown();
    }

    const waveSmart = selectBossHkWavePlan({
      accounts: store.listAccounts(),
      runningAccounts: [],
      proxyGroups: store.listProxyGroups(),
      settings: { maxConcurrentTabs: 8, smartScale8to16: true, bossHkMode: 'RELAY_WAVE', bossHkBurstMaxTabs: 16 },
      bossWindow: { active: true, slotId: `${vnDate}_720` },
      vnDate
    });
    assert.equal(waveSmart.globalBossCap, 16);

    const preloadJs = buildPreloadScript({ tabIndex: 0, accountId: 'acc-skia', disableCanvasRender: true, deviceIdSeed: 'seed-abc' });
    assert.ok(preloadJs.includes('seed-abc'));
    assert.ok(preloadJs.includes('__vlmOrbitSpyActive'));
    assert.ok(preloadJs.includes('strokeRect'));

    const loginJs = buildLoginAndProbeScript({ username: 'u', password: 'p', preferredServer: 'Bạch Kim' });
    assert.ok(loginJs.includes('Bạch Kim'));
    assert.ok(loginJs.includes('SERVER_LOCKED'));

    const autoJs = buildAutoPilotInjectScript({ tabIndex: 0, autoConfig: a2.autoConfig });
    assert.ok(autoJs.includes('h5g_direct'));
    assert.ok(autoJs.includes('applyStandardGamePrefsOnce'));
    assert.ok(autoJs.includes('runAutoSellJunkIfDue'));
    assert.ok(autoJs.includes('checkLbstRandomBossKill'));
    assert.ok(autoJs.includes('dtCancel'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Sect-skill abbreviation (TN-VLK), Coordinator persistence, and resizable UI hooks', () => {
  const autoJs = buildAutoPilotInjectScript({ tabIndex: 0, autoConfig: defaultAutoConfig('CLONE') });
  assert.ok(autoJs.includes('formatSectSkillAbbr'));
  assert.ok(autoJs.includes('detectSectAndMainSkill'));

  const evalSandbox = {
    window: { H5: { st: { char: { phai: 'Thiên Nhẫn', mainSkill: 'Vân Long Kích' } } }, addEventListener() {}, removeEventListener() {}, document: null },
    document: { getElementById: () => null, querySelectorAll: () => [], addEventListener() {}, removeEventListener() {}, documentElement: null, head: null, body: null },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {}, key: () => null, length: 0 },
    Date,
    Math,
    JSON,
    console,
    setTimeout: () => 0,
    clearTimeout() {},
    setInterval: () => 0,
    clearInterval() {}
  };
  evalSandbox.window.document = evalSandbox.document;
  evalSandbox.window.window = evalSandbox.window;
  const ctx = vm.createContext(evalSandbox);
  vm.runInContext(autoJs, ctx);
  const res1 = vm.runInContext("window.__vlmAuto.detectSectMeta({})", ctx);
  assert.equal(res1.short, 'TN-VLK');

  const res2 = vm.runInContext(
    "window.H5.st.char = { phai: 'Đường Môn', activeSkill: 'Bạo Vũ Lê Hoa' }; window.__vlmAuto.detectSectMeta({})",
    ctx
  );
  assert.equal(res2.short, 'ĐM-BVLH');

  const res3 = vm.runInContext(
    "window.H5.st.char = { skill: 'Phi Long Tại Thiên' }; window.__vlmAuto.detectSectMeta({})",
    ctx
  );
  assert.equal(res3.short, 'CB-PLTT');

  const resPinyin = vm.runInContext(
    "window.H5.st.char = { phai: 'tianren', mainSkill: 'van_long_kich' }; window.__vlmAuto.detectSectMeta({})",
    ctx
  );
  assert.equal(resPinyin.sect, 'Thiên Nhẫn');
  assert.equal(resPinyin.short, 'TN-VLK');

  const resShaolin = vm.runInContext(
    "window.H5.st.char = { phai: 'shaolin', mainSkill: 'Đạt Ma Độ Giang' }; window.__vlmAuto.detectSectMeta({})",
    ctx
  );
  assert.equal(resShaolin.sect, 'Thiếu Lâm');
  assert.equal(resShaolin.short, 'TL-ĐMĐG');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vlm-sect-test-'));
  try {
    const store = new ConfigStore(tmpDir);
    store.load();
    const acc = store.upsertAccount({ username: 'tn_acc', password: '123', role: 'CLONE' });
    const coord = new Coordinator(store);
    coord._handlePageBridge(acc.id, JSON.stringify({
      type: 'telemetry',
      data: { sectShort: 'TN-VLK', sectName: 'Thiên Nhẫn', mainSkill: 'Vân Long Kích' }
    }));
    assert.equal(store.getAccount(acc.id).sectShort, 'TN-VLK');
    const snap = coord.getDashboardSnapshot();
    const snapAcc = snap.accounts.find((x) => x.id === acc.id);
    assert.equal(snapAcc.sectShort, 'TN-VLK');
    assert.equal(snapAcc.runtime.sectShort, 'TN-VLK');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  const html = fs.readFileSync(new URL('../src/ui/index.html', import.meta.url), 'utf8');
  const appJs = fs.readFileSync(new URL('../src/ui/app.js', import.meta.url), 'utf8');
  assert.ok(html.includes('class="col-resizer"'));
  assert.ok(html.includes('id="splitBar"'));
  assert.ok(html.includes('.tag-sect'));
  assert.ok(appJs.includes('vlm_col_widths_v1'));
  assert.ok(appJs.includes('vlm_split_top_ratio_v1'));
  assert.ok(appJs.includes('initRowPointerReorder'));
  assert.doesNotThrow(() => new vm.Script(appJs), 'src/ui/app.js should parse cleanly');
});

test('Smart TGD 12h->12h cycle, Basic tab alert, Peasant Audit & Rare Loot History', () => {
  const autoJs = buildAutoPilotInjectScript({
    tabIndex: 0,
    autoConfig: { ...defaultAutoConfig('CLONE'), theGiaoDich: true, knbMua: 1000 }
  });
  const fakeStorage = new Map();
  const morningUtc = Date.UTC(2026, 11, 14, 2, 0, 0); // 09:00 GMT+7
  const afternoonUtc = Date.UTC(2026, 11, 14, 6, 0, 0); // 13:00 GMT+7
  let fakeNow = morningUtc;

  const FakeDate = class extends Date {
    constructor(...args) {
      if (args.length === 0) super(fakeNow);
      else super(...args);
    }
    static now() { return fakeNow; }
  };

  const sandbox = {
    window: {
      H5: { st: { char: { id: 1, name: 'TestSmart', knbk: 500, buf: {} }, knbDay: { used: 0, max: 1000 } } },
      addEventListener() {},
      removeEventListener() {},
      document: null
    },
    document: { getElementById: () => null, querySelectorAll: () => [], addEventListener() {}, removeEventListener() {}, documentElement: null, head: null, body: null },
    localStorage: {
      getItem: (k) => (fakeStorage.has(k) ? fakeStorage.get(k) : null),
      setItem: (k, v) => { fakeStorage.set(k, String(v)); },
      removeItem: (k) => { fakeStorage.delete(k); },
      key: (i) => Array.from(fakeStorage.keys())[i] || null,
      get length() { return fakeStorage.size; }
    },
    Date: FakeDate,
    Math,
    JSON,
    console,
    setTimeout: () => 0,
    clearTimeout() {},
    setInterval: () => 0,
    clearInterval() {}
  };
  sandbox.window.document = sandbox.document;
  sandbox.window.window = sandbox.window;
  const ctx = vm.createContext(sandbox);
  vm.runInContext(autoJs, ctx);

  // 1) Before 12:00 without active TGD -> WAIT_NOON (no buy TGD, no knb.doi)
  const waitNoon = vm.runInContext("window.__vlmAuto.evaluateSmartTgdPolicy({ knbk: 500 })", ctx);
  assert.equal(waitNoon.state, 'WAIT_NOON');
  assert.equal(waitNoon.allowBuyTgd, false);
  assert.equal(waitNoon.allowKnbExchange, false);

  // 2) Active TGD from yesterday 12:00 -> reused for free before 12:00 today!
  sandbox.window.H5.st.char.buf.tgd = { until: morningUtc + 3 * 3600_000 };
  const activeRes = vm.runInContext("window.__vlmAuto.evaluateSmartTgdPolicy({ knbk: 500 })", ctx);
  assert.equal(activeRes.state, 'ACTIVE');
  assert.equal(activeRes.allowBuyTgd, false);
  assert.equal(activeRes.allowKnbExchange, true);

  // 3) After 12:00: TGD expired after having already exchanged KNB today -> HOLD_NEXT_CYCLE!
  fakeNow = afternoonUtc;
  sandbox.window.H5.st.char.buf.tgd = { until: morningUtc + 3 * 3600_000 }; // expired at 12:00
  sandbox.window.H5.st.knbDay = { used: 1000, max: 1000 };
  const holdRes = vm.runInContext("window.__vlmAuto.evaluateSmartTgdPolicy({ knbk: 500 })", ctx);
  assert.equal(holdRes.state, 'HOLD_NEXT_CYCLE');
  assert.equal(holdRes.allowBuyTgd, false);
  assert.equal(holdRes.allowKnbExchange, false);

  // 4) Next day >= 12:00 with fresh daily KNB 0/1000 and 500 KNB khóa -> BUY_NOW; with <200 KNB khóa -> WAIT_KNBK
  fakeNow = afternoonUtc + 86_400_000;
  sandbox.window.H5.st.knbDay = { used: 0, max: 1000 };
  const buyNowRes = vm.runInContext("window.__vlmAuto.evaluateSmartTgdPolicy({ knbk: 500 })", ctx);
  assert.equal(buyNowRes.state, 'BUY_NOW');
  assert.equal(buyNowRes.allowBuyTgd, true);
  sandbox.window.H5.st.char.knbk = 100;
  const waitKnbkRes = vm.runInContext("window.__vlmAuto.evaluateSmartTgdPolicy({ knbk: 100 })", ctx);
  assert.equal(waitKnbkRes.state, 'WAIT_KNBK');
  assert.equal(waitKnbkRes.allowKnbExchange, false);

  // 5) Store & Coordinator persistence for rareLootHistory, bossAvgSec, runSecondsToday, smartTgd & queuePreview
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vlm-audit-test-'));
  try {
    const store = new ConfigStore(dir);
    store.load();
    const acc = store.upsertAccount({
      username: 'aud1',
      password: '123',
      role: 'CLONE',
      autoConfig: { theGiaoDich: true, dt: true, pb: true, thap: true, afterDailyEnabled: true, afterDailyFarm: false }
    });
    const coord = new Coordinator(store);
    const vnDate = store._currentVnDate();
    store.recordTransferStats(acc.id, { knb: 1000, items: 2, vnDate });
    store.addAccountRunSeconds(acc.id, 1800, vnDate);
    store.recordAccountBossDuration(acc.id, 55);
    coord._handlePageBridge(acc.id, JSON.stringify({ type: 'rareDrop', data: { id: 1, k: 'dp', n: 'Bỏ qua' } }));
    coord._handlePageBridge(acc.id, JSON.stringify({ type: 'rareDrop', data: { id: 2, k: 'dp', n: 'Đồ Phổ Vũ Khí Hoàng Kim' } }));
    coord._handlePageBridge(acc.id, JSON.stringify({
      type: 'telemetry',
      data: { smartTgdState: 'HOLD_NEXT_CYCLE', smartTgdNote: 'Giữ KNB sau 12h', knbAffordable: 0, knbRem: 200 }
    }));

    const snap = coord.getDashboardSnapshot();
    const snapAcc = snap.accounts.find((x) => x.id === acc.id);
    assert.equal(snap.rareLootHistory.length, 1);
    assert.equal(snap.rareLootHistory[0].itemName, 'Đồ Phổ Vũ Khí Hoàng Kim');
    assert.equal(snapAcc.auditMetrics.knbPerHour, 2000);
    assert.equal(snapAcc.bossSpeedEval.avgSec, 55);
    assert.ok(snapAcc.auditMetrics.bottleneck.includes('12h'));
    assert.ok(Array.isArray(snap.queuePreview.dailyQueue));
    assert.ok(Array.isArray(snap.queuePreview.bossQueue));

    const cleared = store.clearRareLootHistory();
    assert.equal(cleared, 1);
    assert.equal(store.listRareLootHistory().length, 0);

    const appJs = fs.readFileSync(new URL('../src/ui/app.js', import.meta.url), 'utf8');
    assert.ok(appJs.includes('buildSmartTgdAlertHtml'));
    assert.ok(appJs.includes('Sổ Kiểm Toán Nông Dân'));
    assert.ok(appJs.includes('auditTableWrap'));
    assert.ok(appJs.includes('auditResizer'));
    assert.ok(appJs.includes('vlm_audit_box_h_v1'));
    assert.ok(appJs.includes('toggle-audit-expand'));
    assert.ok(appJs.includes('Dự kiến thứ tự Log Ngày'));
    assert.ok(appJs.includes('aWb'));
    assert.doesNotThrow(() => new vm.Script(appJs), 'src/ui/app.js should parse cleanly');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Boss Tuần (wb): config default/merge, UI toggle, and S-rank / 3-try claim logic in autopilot', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clone-pc-wb-'));
  try {
    const store = new ConfigStore(dir);
    store.load();
    const a1 = store.upsertAccount({ username: 'wb1', password: '123', role: 'CLONE' });
    assert.equal(a1.autoConfig.wb, false);
    const a2 = store.upsertAccount({ id: a1.id, autoConfig: { wb: true } });
    assert.equal(a2.autoConfig.wb, true);

    const js = buildAutoPilotInjectScript({ tabIndex: 0, autoConfig: a2.autoConfig, immediate: true });
    assert.ok(js.includes('bossTuanAction'));
    assert.ok(js.includes('wb.claim'));
    assert.ok(js.includes("wbRank === 'S'"));
    assert.ok(js.includes('wbSummary'));
    assert.doesNotThrow(() => new vm.Script(js), 'autopilot with wb should parse cleanly');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Tower fast recovery, lag reload, Tower logs & Coordinator manualPause isolation', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clone-pc-twrecov-'));
  try {
    const store = new ConfigStore(dir);
    store.load();
    const acc = store.upsertAccount({ username: 'tw1', password: '123', role: 'CLONE', autoConfig: { thapNeDon: true } });

    const js = buildAutoPilotInjectScript({ tabIndex: 0, autoConfig: acc.autoConfig, immediate: true });
    assert.ok(js.includes('ratios.hp >= 0.35 && ratios.mp >= 0.25'), 'fast KO recovery threshold');
    assert.ok(js.includes('probeTowerInQuestTab(true)'), 'direct #gThapVao fallback');
    assert.ok(js.includes('A.cool.tower_soft_limit = now + 20000'), 'no 10-minute tower lock');
    assert.ok(js.includes('towerH5LagFreeze'), 'H5 freeze detection & reload');
    assert.ok(js.includes('Vào Leo Tháp'), 'Tower entry log');
    assert.doesNotThrow(() => new vm.Script(js), 'autopilot with tower fast recovery should parse cleanly');

    const coord = new Coordinator(store);
    await coord.stopAccount(acc.id, { manualPause: false });
    assert.equal(coord._getManualPausedIdsSet().has(acc.id), false, 'non-manual stop (e.g. openVisibleInspector) must NOT set manualPause');

    await coord.stopAccount(acc.id, { manualPause: true });
    assert.equal(coord._getManualPausedIdsSet().has(acc.id), true, 'manual stop MUST persist manualPaused');

    coord.manualPausedIds.delete(acc.id);
    const rt = coord._getRuntime(acc.id);
    rt.manualPaused = true;
    assert.equal(coord._getManualPausedIdsSet().has(acc.id), true);

    await coord.stopAccount(acc.id, { manualPause: true });
    coord.manualPausedIds.clear();
    for (const w of coord.workers.values()) w.manualPaused = false;
    assert.equal(coord._getManualPausedIdsSet().size, 0, 'startAll equivalent clears all manualPaused');
    await coord.stopAll();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Tower AUTO mode (melee->NORMAL, ranged->ORBIT), CORNER (Om goc), hidden dead-stuck reload & event checklist', () => {
  const autoJs = buildAutoPilotInjectScript({ tabIndex: 0, autoConfig: { thapAfterMode: 'CORNER', thapNeDon: true }, immediate: true });
  assert.ok(autoJs.includes('resolveTowerCombatMode'));
  assert.ok(autoJs.includes("effTowerMode === 'CORNER'"));
  assert.ok(autoJs.includes('Ôm góc an toàn'));
  assert.ok(autoJs.includes('koDeadElapsed >= 6000') && autoJs.includes('koDeadElapsed >= 75000'));
  assert.ok(autoJs.includes('wantSaver'));
  assert.ok(!autoJs.includes('rpcBlockedByDhb'));
  assert.doesNotThrow(() => new vm.Script(autoJs));

  const meleeJs = buildAutoPilotInjectScript({ tabIndex: 0, autoConfig: { thapAfterMode: 'AUTO', thapNeDon: true }, immediate: true });
  const sbMelee = {
    window: { H5: { st: { char: { phai: 'tianren', mainSkill: 'Vân Long Kích' } } }, addEventListener() {}, removeEventListener() {}, document: null },
    document: { getElementById: () => null, querySelectorAll: () => [], addEventListener() {}, removeEventListener() {}, documentElement: null, head: null, body: null },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {}, key: () => null, length: 0 },
    Date, Math, JSON, console,
    setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {}
  };
  sbMelee.window.document = sbMelee.document;
  sbMelee.window.window = sbMelee.window;
  const ctxMelee = vm.createContext(sbMelee);
  vm.runInContext(meleeJs, ctxMelee);
  assert.equal(vm.runInContext("window.__vlmAuto.detectSectMeta({}).short", ctxMelee), 'TN-VLK');
});

test('UI statusMeta assigns distinct colors for RUNNING, TRANSFERRING, PAUSED_VISIBLE, manualPaused, LOGGING_IN and ERROR', () => {
  const html = fs.readFileSync(path.join(process.cwd(), 'src/ui/index.html'), 'utf8');
  const appJs = fs.readFileSync(path.join(process.cwd(), 'src/ui/app.js'), 'utf8');
  assert.ok(html.includes('.st-b') && html.includes('.dot.b'));
  assert.ok(html.includes('.st-p') && html.includes('.dot.p'));
  const match = appJs.match(/function statusMeta\(st,\s*rt\s*=\s*null\)\s*\{[\s\S]*?\n\}/);
  assert.ok(match, 'statusMeta function must exist');
  const statusMeta = new Function(`${match[0]}; return statusMeta;`)();
  assert.equal(statusMeta('RUNNING').cls, 'st-g');
  assert.equal(statusMeta('TRANSFERRING').cls, 'st-b');
  assert.equal(statusMeta('PAUSED_VISIBLE').cls, 'st-p');
  assert.equal(statusMeta('LOGGING_IN').cls, 'st-r');
  assert.equal(statusMeta('STARTING').cls, 'st-r');
  assert.equal(statusMeta('ERROR').cls, 'st-r');
  assert.equal(statusMeta('STOPPED', { error: 'login fail' }).cls, 'st-r');
  assert.equal(statusMeta('STOPPED', { manualPaused: true }).cls, 'st-y');
  assert.equal(statusMeta('STOPPED', {}).cls, '');
});

test('TBK guild gating: no guild clamps TBK to 60m & blocks guild shop, in guild unlocks 120m expansion & shop', () => {
  const autoJs = buildAutoPilotInjectScript({
    tabIndex: 0,
    autoConfig: { tbk: true, tbkTinVat: true, bangLbdt: true, bangPd: true },
    immediate: false
  });
  assert.doesNotThrow(() => new vm.Script(autoJs));

  const sbNoGuild = {
    window: {
      H5: {
        st: { char: { id: 1, lvl: 100, reborn: 0 } },
        tbkSt: { bat: true, cua: 2, cua1: true, phut: 60, dung: 60 * 60000, con: 0, dang: false, gbVao: false },
        bangSt: { checked: true, inGuild: false, bangName: '', checkedAt: Date.now(), source: 'bh_get' }
      },
      addEventListener() {},
      removeEventListener() {},
      document: null
    },
    document: { getElementById: () => null, querySelectorAll: () => [], addEventListener() {}, removeEventListener() {}, documentElement: null, head: null, body: null },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {}, key: () => null, length: 0 },
    Date, Math, JSON, console,
    setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {}
  };
  sbNoGuild.window.document = sbNoGuild.document;
  sbNoGuild.window.window = sbNoGuild.window;
  const ctxNo = vm.createContext(sbNoGuild);
  vm.runInContext(autoJs, ctxNo);
  const tNo = vm.runInContext('window.__vlmAuto.readServerTruth({ lvl: 100, ok: true, dt: { today: 200, max: 200, du: true } })', ctxNo);
  assert.equal(tNo.guild.checked, true);
  assert.equal(tNo.guild.inGuild, false);
  assert.equal(tNo.tbk.maxMin, 60);
  assert.equal(tNo.tbk.done, true, 'char without guild finishing 60/60p MUST mark TBK done even when tbkTinVat=true');

  sbNoGuild.window.H5.bangSt = { checked: true, inGuild: true, bangName: 'ThienDia', checkedAt: Date.now(), source: 'bh_get' };
  const tYes = vm.runInContext('window.__vlmAuto.readServerTruth({ lvl: 100, ok: true, dt: { today: 200, max: 200, du: true } })', ctxNo);
  assert.equal(tYes.guild.inGuild, true);
  assert.equal(tYes.guild.bangName, 'ThienDia');
  assert.equal(tYes.tbk.done, false, 'char in guild at 60/60p with tbkTinVat=true stays pending to buy/use Tin Vat for 120p');
});

test('UI has #setMaxPerIp, removes #btnApply while keeping #btnApplyAll with auto-save, and highlights char name link on hover/dblclick', () => {
  const html = fs.readFileSync(path.join(process.cwd(), 'src/ui/index.html'), 'utf8');
  const appJs = fs.readFileSync(path.join(process.cwd(), 'src/ui/app.js'), 'utf8');
  assert.ok(!html.includes('id="btnApply"'), 'standalone Apply button must be removed');
  assert.ok(html.includes('id="btnApplyAll"'), 'Apply All button must be kept');
  assert.ok(html.includes('.acc-char-link:hover') && html.includes('text-decoration: underline'), 'char name link hover style');
  assert.ok(appJs.includes('id="setMaxPerIp"'), 'custom acc/IP control exists in PC settings');
  assert.ok(appJs.includes('persistCurrentDraftNow') && appJs.includes('scheduleAutoSave'), 'auto-save handlers exist');
  assert.ok(appJs.includes('class="acc-char-link"') && appJs.includes("ev.target.closest('.acc-char-link')"), 'dblclick triggers only on char name link');
});

test('Coordinator runs per-IP login queues in parallel, skips click-probe on titled non-matching mail items, and exposes Socks5Bridge handshake safety', async () => {
  const { Coordinator } = await import('../src/core/coordinator.js');
  const { buildCloneSendMailScript } = await import('../src/inject/transfer-mail-market.js');

  const mailJs = buildCloneSendMailScript({ targetMainCharName: 'MainHero', categories: ['dophotim'] });
  assert.ok(mailJs.includes('preMatched'), 'mail script must pre-check DOM attributes before clicking');
  assert.ok(mailJs.includes('titleTxt.trim().length >= 6'), 'mail script skips unnecessary click-probe on known non-matching titled items');
  assert.ok(mailJs.includes('Date.now() - scanStartAt > 14000'), 'mail script enforces scan budget');
  assert.doesNotThrow(() => new vm.Script(mailJs));

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clone-pc-ipq-'));
  const store = new ConfigStore(dir);
  store.load();
  store.updateSettings({ staggerLoginMs: 80 });
  const coordinator = new Coordinator(store);
  try {
    const startOffsets = [];
    const t0 = Date.now();
    await Promise.all([
      coordinator._enqueueStaggered(async () => { startOffsets.push(Date.now() - t0); }, 'direct'),
      coordinator._enqueueStaggered(async () => { startOffsets.push(Date.now() - t0); }, 'px-1'),
      coordinator._enqueueStaggered(async () => { startOffsets.push(Date.now() - t0); }, 'px-2')
    ]);
    const elapsed = Date.now() - t0;
    assert.equal(startOffsets.length, 3);
    assert.ok(Math.max(...startOffsets) < 200, `different IP groups should invoke immediately in parallel (offsets=${startOffsets.join(',')})`);
    assert.ok(elapsed < 1800, `3 parallel IP groups complete in 1 stagger cycle (~1000ms), not 3000ms (elapsed=${elapsed}ms)`);
  } finally {
    await coordinator.shutdown();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('UI renderTableAndSummary and renderSummaryTab render accounts without ReferenceError', () => {
  const appJs = fs.readFileSync(path.join(process.cwd(), 'src/ui/app.js'), 'utf8');
  const mkEl = () => ({
    innerHTML: '',
    textContent: '',
    value: '',
    checked: false,
    disabled: false,
    style: {},
    dataset: {},
    children: [],
    classList: { toggle() {}, add() {}, remove() {}, contains() { return false; } },
    addEventListener() {},
    getBoundingClientRect: () => ({ height: 800, width: 1200, top: 0, left: 0 }),
    querySelectorAll() { return []; },
    querySelector() { return null; },
    closest() { return null; },
    contains() { return false; }
  });
  const els = new Map();
  const getEl = (id) => {
    if (!els.has(id)) els.set(id, mkEl());
    return els.get(id);
  };
  const sandbox = {
    console,
    Date,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Map,
    Set,
    JSON,
    Promise,
    setTimeout: () => 0,
    clearTimeout: () => {},
    localStorage: { getItem: () => null, setItem() {} },
    fetch: () => new Promise(() => {}),
    EventSource: function EventSource() { this.addEventListener = () => {}; },
    document: {
      documentElement: { style: { setProperty() {} } },
      body: mkEl(),
      activeElement: null,
      getElementById: getEl,
      querySelectorAll: () => [],
      querySelector: () => null,
      addEventListener() {}
    },
    window: { addEventListener() {}, innerHeight: 800, innerWidth: 1200 }
  };
  const ctx = vm.createContext(sandbox);
  vm.runInContext(appJs, ctx);
  vm.runInContext(`
    state = {
      accounts: [{
        id: 'a1',
        username: 'clone01',
        charName: 'TieuLongNu',
        role: 'CLONE',
        enabled: true,
        proxyGroupId: 'direct',
        autoConfig: {},
        transferConfig: { targetMainCharName: 'Main01' },
        stats: { dailyDate: '2026-12-16', knbSentToday: 500, itemsSentToday: 2, totalKnbSent: 1500, totalItemsSent: 5, totalTransfers: 2 },
        dailyProgress: { farmDoneDate: '2026-12-16', towerFloorToday: 120 },
        runtime: { status: 'RUNNING', knb: 100, gold: 50, heapMb: 80, telemetry: {} }
      }],
      proxyGroups: [{ id: 'direct', name: 'IP Goc', maxOnline: 8 }],
      settings: { maxPerIp: 8 },
      queueSummary: { vnDate: '2026-12-16', runningCount: 1, waitingCount: 0, doneTodayCount: 1, bossMissed: [] },
      rareLootHistory: [{ at: Date.now(), charName: 'TieuLongNu', kind: 'Đồ Phổ', itemName: 'Đồ Phổ Cấp 1', source: 'Boss HK giờ' }]
    };
    renderTableAndSummary();
    renderSummaryTab(document.getElementById('tabBody'));
  `, ctx);
  const tbodyHtml = els.get('accountsTbody').innerHTML;
  assert.ok(tbodyHtml.includes('TieuLongNu'), 'rendered row should include character name');
  assert.ok(tbodyHtml.includes('500'), 'rendered row should include knbSentToday');

  const html = fs.readFileSync(path.join(process.cwd(), 'src/ui/index.html'), 'utf8');
  assert.ok(html.includes('window.__vlmUiReady') && html.includes('vlm_boot_reload_cnt') && html.includes('location.reload()'), 'index.html boot watchdog must auto-reload');
  assert.ok(appJs.includes('bootInitialState') && appJs.includes('window.__vlmUiReady = true') && appJs.includes('sseDisconnectedSince'), 'app.js must retry boot and auto-reload on prolonged SSE disconnect');
});

test('Tower stability: getLiveCombatBlocker and isInTowerNow block switching or orbit clicks while fighting Boss ST or active run', () => {
  const autoSrc = buildAutoPilotInjectScript({ tabIndex: 0, autoConfig: { ...defaultAutoConfig('CLONE'), thapNeDon: true }, immediate: true });
  const blkStart = autoSrc.indexOf('  function getLiveCombatBlocker(I) {');
  const blkEnd = autoSrc.indexOf('\n  async function cheDo(I) {', blkStart);
  const twStart = autoSrc.indexOf('  function isInTowerNow() {');
  const twEnd = autoSrc.indexOf('\n  function isTowerOrbitEnabled() {', twStart);
  assert.ok(blkStart > 0 && blkEnd > blkStart && twStart > 0 && twEnd > twStart);

  const mswBtn = { textContent: 'Chế độ: Leo Tháp' };
  const stageLbl = { textContent: 'Luyện Công' };
  const A = { cfg: { on: true, thapNeDon: true }, st: { o: 'game', noi: '' }, stT: Date.now(), info: { ok: true, tower: false, sat: false, dg: false } };
  const win = { H5: { busy: { run: 0 }, st: { run: null, ve: null }, tbkSt: null } };
  const ctx = vm.createContext({
    Date,
    Math,
    String,
    window: win,
    document: { getElementById: (id) => (id === 'mswBtn' ? mswBtn : (id === 'stageLbl' ? stageLbl : null)) },
    A,
    noAccent: (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').trim(),
    readDomModeFallback: () => 'tower',
    isInTbkNow: () => false,
    isInWbNow: () => !!(win.H5.st.run && win.H5.st.run.mode === 'wb')
  });
  vm.runInContext(autoSrc.slice(blkStart, blkEnd) + '\n' + autoSrc.slice(twStart, twEnd), ctx);

  // Even when #mswBtn says "Leo Thap", active Boss ST run/ve or busy.run must block tower entry and return false from isInTowerNow()
  win.H5.st.run = { mode: 'st' };
  assert.equal(ctx.getLiveCombatBlocker({ sat: false, dg: false }), 'run_st');
  assert.equal(ctx.isInTowerNow(), false, 'must NOT treat Boss ST run as inside tower');

  win.H5.st.run = null;
  win.H5.st.ve = { kind: 'st', exp: Date.now() + 60_000 };
  assert.equal(ctx.getLiveCombatBlocker({ sat: false, dg: false }), 'sat_ve');
  assert.equal(ctx.isInTowerNow(), false, 'stale mswBtn=tower alone without server/stageLbl must NOT trigger orbit');

  win.H5.st.ve = null;
  win.H5.busy.run = 1;
  assert.equal(ctx.getLiveCombatBlocker({ sat: false, dg: false }), 'busy_run');

  win.H5.busy.run = 0;
  win.H5.st.run = { mode: 'tw' };
  assert.equal(ctx.getLiveCombatBlocker({ sat: false, dg: false }), '');
  assert.equal(ctx.isInTowerNow(), true, 'real H5.st.run.mode=tw must be detected inside tower');
  assert.ok(autoSrc.includes('satInProgressNow') && autoSrc.includes('blockerSettling'));
});

test('runAutoSellJunkIfDue calls sellUnmatched + save + refresh every 10m and falls back to sellByFilter / #tSellNo', () => {
  const autoSrc = buildAutoPilotInjectScript({ tabIndex: 0, autoConfig: { ...defaultAutoConfig('CLONE'), autoSellJunk: true }, immediate: true });
  const fnStart = autoSrc.indexOf('  function runAutoSellJunkIfDue() {');
  const fnEnd = autoSrc.indexOf('\n  function publishLiveTelemetry(', fnStart);
  assert.ok(fnStart > 0 && fnEnd > fnStart);

  let saved = 0;
  let refreshed = 0;
  const notes = [];
  const A = { cfg: { autoSellJunk: true }, lastSellJunkAt: 0 };
  const ctx = vm.createContext({
    Date,
    A,
    isModalLocked: () => false,
    isAuthOrProtectedModalOpen: () => false,
    sellUnmatched: () => ({ n: 4, gold: 1200, kept: 1 }),
    save: () => { saved += 1; },
    refresh: () => { refreshed += 1; },
    note: (m) => { notes.push(m); },
    document: { getElementById: () => null }
  });
  vm.runInContext(autoSrc.slice(fnStart, fnEnd), ctx);

  assert.equal(ctx.runAutoSellJunkIfDue(), true);
  assert.equal(saved, 1);
  assert.equal(refreshed, 1);
  assert.ok(notes[0].includes('4 món đồ thừa'));
  assert.equal(ctx.runAutoSellJunkIfDue(), false, 'must enforce 10m cooldown');

  A.cfg.autoSellJunk = false;
  A.lastSellJunkAt = 0;
  assert.equal(ctx.runAutoSellJunkIfDue(), false, 'must respect autoSellJunk=false');

  let clicked = 0;
  const ctxFb = vm.createContext({
    Date,
    A: { cfg: { autoSellJunk: true }, lastSellJunkAt: 0 },
    isModalLocked: () => false,
    isAuthOrProtectedModalOpen: () => false,
    document: { getElementById: (id) => (id === 'tSellNo' ? { disabled: false, click: () => { clicked += 1; } } : null) }
  });
  vm.runInContext(autoSrc.slice(fnStart, fnEnd), ctxFb);
  assert.equal(ctxFb.runAutoSellJunkIfDue(), true, 'fallback to #tSellNo when sellUnmatched/sellByFilter absent');
  assert.equal(clicked, 1);

  // Real-game IIFE scenario: window.sellUnmatched is undefined, only H5.G("sellUnmatched") exists!
  let iifeSold = 0;
  const h5Win = { H5: { inGame: false, G: (k) => (k === 'sellUnmatched' ? () => ({ n: 9, gold: 5000 }) : (k === 'save' || k === 'refresh' ? () => { iifeSold += 10; } : undefined)) } };
  const A_iife = { cfg: { autoSellJunk: true }, lastSellJunkAt: 0 };
  const ctxIife = vm.createContext({
    Date,
    A: A_iife,
    window: h5Win,
    h5Get: (k) => h5Win.H5.G(k),
    isModalLocked: () => false,
    isAuthOrProtectedModalOpen: () => false,
    note: (m) => { if (String(m).includes('9 món đồ thừa')) iifeSold += 1; },
    document: { getElementById: () => null }
  });
  vm.runInContext(autoSrc.slice(fnStart, fnEnd), ctxIife);
  assert.equal(ctxIife.runAutoSellJunkIfDue(), false, 'must wait for H5.inGame=true without burning 10m timer');
  assert.equal(A_iife.lastSellJunkAt, 0);
  h5Win.H5.inGame = true;
  assert.equal(ctxIife.runAutoSellJunkIfDue(), true, 'must invoke H5.G("sellUnmatched") when IIFE hides window globals');
  assert.equal(iifeSold, 21);
});

test('Pho Ban MU runs separately from normal PB, enforces class/hien/floor, and safely auto-sells MU gear', async () => {
  const autoSrc = buildAutoPilotInjectScript({
    tabIndex: 0,
    autoConfig: { ...defaultAutoConfig('CLONE'), pb: false, pbMu: true, pbMuFloor: 5, pbMuClass: 'DW', pbMuAutoSell: true, pbMuSellTier: 2 },
    immediate: true
  });
  const muStart = autoSrc.indexOf('  var MU_FLOOR_LV = ');
  const muEnd = autoSrc.indexOf('\n  function recordBossHkSlotDone(', muStart);
  const truthStart = autoSrc.indexOf('  function readServerTruth(I) {');
  const truthEnd = autoSrc.indexOf('\n  function checkLbstRandomBossKill(', truthStart);
  assert.ok(muStart > 0 && muEnd > muStart && truthStart > 0 && truthEnd > truthStart);

  const calls = [];
  const started = [];
  const notes = [];
  let naps = 0;
  const lsMap = new Map();
  const gameR = { dg: null, dgSkip: {} };
  const gameDG = { runs: { dvc: 0, tbk: 0, lal: 0, pdq: 0, kct: 0, mcb: 0, hsl: 0, mu_qq: 1, mu_hl: 0 } };
  let serverDs = [
    { id: 101, ma: 'mu_0_0', lv: 0, o: null },         // Tier 1, +0, unworn -> SELL
    { id: 102, ma: 'mu_0_11', lv: 0, o: null },        // Tier 2, +0, unworn -> SELL
    { id: 103, ma: 'mu_0_1', lv: 3, o: null },         // +3 upgraded -> KEEP
    { id: 104, ma: 'mu_0_2', lv: 0, o: null, k: 1 },   // locked -> KEEP
    { id: 105, ma: 'mu_0_3', lv: 0, o: null, m: { ELF: 1 } }, // preset worn -> KEEP
    { id: 106, ma: 'mu_12_0', lv: 0, o: null },        // Wings -> KEEP
    { id: 107, ma: 'mu_8_29', lv: 0, o: null }         // Tier 5 (> sellTier 2) -> KEEP
  ];
  let curLop = null;
  let curHien = false;
  const win = {
    H5: {
      inGame: true,
      st: {
        char: { lvl: 195, reborn: 1, gold: 500000 },
        used: { dg: { dvc: 0, tbk: 0, lal: 0, pdq: 0, kct: 0, mcb: 0, hsl: 0, mu_qq: 1, mu_hl: 0 } }
      },
      G: (k) => {
        if (k === 'R') return gameR;
        if (k === 'DG') return () => gameDG;
        if (k === 'DUNGEONS') return [{ id: 'dvc', lv: 20 }, { id: 'tbk', lv: 50 }];
        if (k === 'DG_RUNS') return 2;
        if (k === 'dgBusy') return () => !!gameR.dg;
        if (k === 'dgStart') return (id) => { started.push(id); gameR.dg = { kind: 'dg', id }; };
        return undefined;
      },
      call: async (cmd, arg) => {
        calls.push([cmd, arg]);
        if (cmd === 'ngt.xem') return { mo: 1, lop: curLop, hien: curHien, ds: serverDs };
        if (cmd === 'ngt.lop') { curLop = arg.lop; return { mo: 1, lop: curLop, hien: curHien, ds: serverDs }; }
        if (cmd === 'ngt.hien') { curHien = !!arg.on; return { mo: 1, lop: curLop, hien: curHien, ds: serverDs }; }
        if (cmd === 'ngt.ban') {
          const idSet = new Set(arg.ids || []);
          serverDs = serverDs.filter((x) => !idSet.has(x.id));
          return { mo: 1, lop: curLop, hien: curHien, ds: serverDs };
        }
        return {};
      }
    },
    MUNT: { co: true, nap: async () => { naps += 1; } }
  };
  const A = {
    cfg: { pb: false, pbMu: true, pbMuFloor: 5, pbMuClass: 'DW', pbMuAutoSell: true, pbMuSellTier: 2, doiNguyenLieu: [], k2k: 0, knbMua: 0, lbMua: 0 },
    cool: {},
    info: { lvl: 195, cs: 1, dg: false },
    muLastState: null
  };
  const ctx = vm.createContext({
    Date,
    A,
    window: win,
    STATIC_DUNGEONS: [{ id: 'dvc', lv: 20 }, { id: 'tbk', lv: 50 }],
    KNB_NGAY: 1000,
    noAccent: (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').trim(),
    localStorage: {
      getItem: (k) => (lsMap.has(k) ? lsMap.get(k) : null),
      setItem: (k, v) => lsMap.set(k, String(v))
    },
    ready: (k, ms) => { if ((A.cool[k] || 0) > Date.now()) return false; A.cool[k] = Date.now() + ms; return true; },
    note: (m) => notes.push(m),
    dayAdd: () => true,
    dayGet: () => 0,
    demKnb: () => 0,
    sanKnb: () => 0,
    countDhbInBagLegacy: () => 0,
    readGuildMembershipStatus: () => ({ checked: false, inGuild: null, bangName: '' }),
    getLienDauKnbkReserve: () => ({ holdAll: false, reserveKnbk: 0 }),
    pbXong: () => false,
    pbMuXong: () => false,
    evaluateSmartTgdPolicy: () => ({ state: 'DISABLED' })
  });
  vm.runInContext(autoSrc.slice(muStart, muEnd) + '\n' + autoSrc.slice(truthStart, truthEnd), ctx);

  // 1. Run MU dungeon when only pbMu=true
  const truth1 = ctx.readServerTruth({ lvl: 195, cs: 1, dg: false });
  assert.equal(truth1.pbMu.used, 1);
  assert.equal(truth1.pbMu.rem, 5);
  assert.equal(truth1.pbMu.done, false);

  const okEnter1 = await ctx.runNextMuDungeonNow({ lvl: 195, cs: 1, dg: false }, truth1);
  assert.equal(okEnter1, true);
  assert.equal(started[0], 'mu_qq_5', 'must honor configured floor 5');
  assert.equal(curLop, 'DW', 'must set configured MU class DW');
  assert.equal(curHien, true, 'must enable hien');
  assert.equal(naps, 1, 'must call MUNT.nap() after MU updates');
  assert.deepEqual(serverDs.map((x) => x.id), [103, 104, 105, 106, 107], 'must auto-sell ONLY unlocked +0 <= tier2, keeping +3, locked, preset, wings, and tier5');

  // Verify normal dungeons skipped while inside MU & readServerTruth separates normal vs MU
  assert.equal(gameR.dgSkip.dvc, 1);
  assert.equal(gameR.dgSkip.tbk, 1);
  const truthInsideMu = ctx.readServerTruth({ lvl: 195, cs: 1, dg: true });
  assert.equal(truthInsideMu.pb.done, false, 'normal PB has 4 remaining because dvc=0,tbk=0');
  win.H5.st.used.dg.dvc = 2;
  win.H5.st.used.dg.tbk = 2;
  const truthNormDoneInsideMu = ctx.readServerTruth({ lvl: 195, cs: 1, dg: true });
  assert.equal(truthNormDoneInsideMu.pb.done, true, 'normal PB must report done while running MU dungeon');
  assert.equal(truthNormDoneInsideMu.pbMu.done, false, 'MU PB must remain in-progress while mu_qq=1');

  // 2. Finish qq -> enters hl floor 5
  gameR.dg = null;
  win.H5.st.used.dg.mu_qq = 3;
  delete A.cool.mu_enter_try;
  const truth2 = ctx.readServerTruth({ lvl: 195, cs: 1, dg: false });
  const okEnter2 = await ctx.runNextMuDungeonNow({ lvl: 195, cs: 1, dg: false }, truth2);
  assert.equal(okEnter2, true);
  assert.equal(started[1], 'mu_hl_5', 'must advance to Huyet Lau floor 5 after qq hits 3/3');

  // 3. Turn pbMu OFF -> blocks all mu_qq_1..7 / mu_hl_1..7 in dgSkip and restores pb
  A.cfg.pb = true;
  A.cfg.pbMu = false;
  ctx.syncMuDungeonSkipAndStorage(A.cfg, 7);
  assert.equal(gameR.dgSkip.mu_qq_7, 1);
  assert.equal(gameR.dgSkip.mu_hl_5, 1);
  assert.equal(gameR.dgSkip.dvc, undefined);
  assert.equal(JSON.parse(lsMap.get('mnt.giu')).pbA, 0);
});

test('parseUnboundKnbText does not treat "KNB" as k=1000 and scanNewRareLootItems distinguishes Đồ Phổ HKMP without bag init spam', async () => {
  const { parseUnboundKnbText } = await import('../src/inject/transfer-mail-market.js');
  assert.equal(parseUnboundKnbText('Có: 300 KNB 🔒500'), 300);
  assert.equal(parseUnboundKnbText('222k 🔒100'), 222000);
  assert.equal(parseUnboundKnbText('1.5M 🔒500'), 1500000);
  assert.equal(parseUnboundKnbText('2 vạn'), 20000);

  const autoSrc = buildAutoPilotInjectScript({ tabIndex: 0, autoConfig: defaultAutoConfig('CLONE'), immediate: true });
  const clsStart = autoSrc.indexOf('  function classifyRareLootItem(item) {');
  const clsEnd = autoSrc.indexOf('\n  function applyStandardGamePrefsOnce(', clsStart);
  assert.ok(clsStart > 0 && clsEnd > clsStart);

  const invArr = [];
  const win = { H5: { S: { inv: invArr, box: [] }, h: {} } };
  const A = {};
  const ctx = vm.createContext({
    Date,
    A,
    window: win,
    h5Get: (k) => win.H5[k],
    noAccent: (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').trim()
  });
  vm.runInContext(autoSrc.slice(clsStart, clsEnd), ctx);

  // Equipped/bag Đồ HKMP gear must be ignored; Đồ Phổ HKMP vs Đồ Phổ must be separated
  assert.equal(ctx.classifyRareLootItem({ n: 'Cập Phong Bội', set: { kind: 'gold' }, req: [[39, 8]] }), null);
  assert.equal(ctx.classifyRareLootItem({ n: 'Đồ Phổ Định Quốc', dp: 1, set: { kind: 'gold' }, req: [[39, 1]] }).kind, 'Đồ Phổ HKMP');
  assert.equal(ctx.classifyRareLootItem({ n: 'Đồ Phổ Vũ Khí', dp: 1 }).kind, 'Đồ Phổ');

  // Empty bag during boot (< 15s) must NOT arm baseline, so first server populate does NOT spam existing gear
  assert.equal(ctx.scanNewRareLootItems('', null).length, 0);
  assert.equal(Boolean(A._rareInvInit), false);
  invArr.push({ uid: 'u1', n: 'Định Quốc Kiếm', set: { kind: 'gold' }, req: [[39, 1]] });
  invArr.push({ uid: 'u2', n: 'Đồ Phổ Cũ', dp: 1 });
  assert.equal(ctx.scanNewRareLootItems('', null).length, 0, 'initial populate sets baseline silently');
  assert.equal(Boolean(A._rareInvInit), true);

  // Truly new Đồ Phổ HKMP drop after baseline IS reported once
  invArr.push({ uid: 'u3', n: 'Đồ Phổ HKMP Thiên Vương', dp: 1, req: [[39, 1]] });
  const drops = ctx.scanNewRareLootItems('2026-12-16_1170', { gb: { killed: true } });
  assert.equal(drops.length, 1);
  assert.equal(drops[0].kind, 'Đồ Phổ HKMP');
  assert.equal(ctx.scanNewRareLootItems('2026-12-16_1170', null).length, 0, 'must not repeat');
});

test('Smart World-Space Tower Kite (ĐSTK) works headless without canvas, obeys Hit&Run, CORNER, and yields to user', () => {
  const autoSrc = buildAutoPilotInjectScript({ tabIndex: 0, autoConfig: { ...defaultAutoConfig('CLONE'), thapNeDon: true }, immediate: true });
  const start = autoSrc.indexOf('  // === Smart World-Space Tower Kite');
  const end = autoSrc.indexOf('\n  function orbitTick() {', start);
  assert.ok(start > 0 && end > start, 'Smart Tower Kite block must exist before orbitTick');

  // Build a diamond walkable OBS grid (32x32 cells, 64px each -> 2048x2048 world)
  const gw = 32;
  const gh = 32;
  const cw = 64;
  const ch = 64;
  const ok = new Uint8Array(gw * gh);
  for (let r = 0; r < gh; r++) {
    for (let c = 0; c < gw; c++) {
      const dist = Math.abs(c - 15.5) + Math.abs(r - 15.5);
      if (dist <= 13) ok[r * gw + c] = 1;
    }
  }
  const obsWalk = (x, y) => {
    const c = Math.floor(x / cw);
    const r = Math.floor(y / ch);
    if (c < 0 || r < 0 || c >= gw || r >= gh) return false;
    return ok[r * gw + c] === 1;
  };
  const gameH = { x: 1024, y: 1024 };
  const gameR = {
    tower: true,
    town: false,
    dg: false,
    deadT: 0,
    stunT: 0,
    clock: 10,
    atkT: 0,
    tgtHitT: 9.5,
    P: { main: { melee: false, rad: 280 } },
    enemies: [{ x: 1060, y: 1024, hp: 100, dead: false, r: 17, reach: 45 }]
  };
  const gameOBS = { key: 'tower_test', g: { gw, gh, cw, ch, ok } };
  const gameINPUT = { active: false, moved: false, keys: {}, target: null, tmp: false };
  const win = { H5: { R: gameR, H: gameH, OBS: gameOBS, INPUT: gameINPUT, obsWalk, JX_K: 1 }, __vlmOrbitTowerActive: false };
  const ctx = vm.createContext({
    Date,
    Math,
    Number,
    String,
    Array,
    Infinity,
    isFinite,
    window: win,
    O: { lastNoteAt: 0 },
    h5Get: (k) => win.H5[k],
    ensureGameAutoOn: () => {},
    note: () => {},
    document: { querySelectorAll: () => [] } // Zero visible canvases (hidden/black-screen)
  });
  vm.runInContext(autoSrc.slice(start, end), ctx);

  // 1. Ranged danger kite picks a safe world target away from close enemy without any canvas
  assert.equal(ctx.runSmartTowerKiteStep('ORBIT', 'ranged', 10000), true);
  assert.ok(gameINPUT.__vlmAutoTarget && gameINPUT.target && gameINPUT.tmp === true, 'must set INPUT.target for ranged danger');
  assert.ok(Math.hypot(gameINPUT.target.x - gameH.x, gameINPUT.target.y - gameH.y) > 80, 'target must be a meaningful kite stride');
  assert.equal(obsWalk(gameINPUT.target.x, gameINPUT.target.y), true, 'target must be walkable on OBS grid');

  // 2. Arriving at target sets Hit & Run gate -> won't immediately re-kite until tgtHitT advances (unless point-blank)
  gameH.x = gameINPUT.target.x;
  gameH.y = gameINPUT.target.y;
  gameR.enemies[0].x = gameH.x + 120;
  gameR.enemies[0].y = gameH.y;
  gameR.clock = 10.5;
  assert.equal(ctx.runSmartTowerKiteStep('ORBIT', 'ranged', 10500), true);
  assert.equal(gameINPUT.target, null, 'arrived -> clears target');
  gameR.clock = 10.8;
  assert.equal(ctx.runSmartTowerKiteStep('ORBIT', 'ranged', 10800), true);
  assert.equal(gameINPUT.target, null, 'waits for tgtHitT before next stride');
  // Point-blank overrides Hit & Run wait immediately
  gameR.enemies[0].x = gameH.x + 20;
  gameR.clock = 11.0;
  assert.equal(ctx.runSmartTowerKiteStep('ORBIT', 'ranged', 11000), true);
  assert.ok(gameINPUT.target !== null, 'point-blank danger breaks Hit & Run wait immediately');

  // 3. Melee Hit & Run clears target when atkT <= 0.08 so character strikes
  gameR.P.main = { melee: true, rad: 95 };
  gameR.atkT = 0.02;
  assert.equal(ctx.runSmartTowerKiteStep('ORBIT', 'melee', 11200), true);
  assert.equal(gameINPUT.target, null, 'melee clears target when ready to strike');

  // 4. CORNER mode picks safest corner from OBS.g and releases when stray enemy is out of range > 4.5s
  gameR.atkT = 0.5;
  gameR.enemies[0].x = gameH.x + 90;
  assert.equal(ctx.runSmartTowerKiteStep('CORNER', 'ranged', 11400), true);
  assert.ok(gameINPUT.target !== null, 'CORNER moves to safe corner');
  gameR.enemies[0].x = gameH.x + 800;
  gameR.tgtHitT = 5.0;
  assert.equal(ctx.runSmartTowerKiteStep('CORNER', 'ranged', 11600), true);
  assert.equal(gameINPUT.target, null, 'CORNER releases corner when stray enemy out of range > 4.5s');

  // 5. Yields immediately when user manually moves
  gameINPUT.active = true;
  gameINPUT.moved = true;
  gameINPUT.target = { x: 1200, y: 1200 };
  gameINPUT.__vlmAutoTarget = false;
  assert.equal(ctx.runSmartTowerKiteStep('ORBIT', 'ranged', 11800), true);
  assert.equal(gameINPUT.target.x, 1200, 'must preserve user manual target');
  assert.equal(win.__vlmOrbitTowerActive, false);
});
