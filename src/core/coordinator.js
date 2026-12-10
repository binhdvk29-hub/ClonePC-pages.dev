import EventEmitter from 'node:events';
import { BrowserPoolManager } from '../cdp/browser-pool.js';
import { buildPreloadScript } from '../inject/stealth-loop.js';
import { buildLoginAndProbeScript, buildCleanLogoutScript } from '../inject/login-step.js';
import { buildAutoPilotInjectScript, buildPushAutoConfigScript, SCRIPT_VER } from '../inject/autopilot-core.js';
import { buildCloneSendMailScript, buildMainClaimMailScript } from '../inject/transfer-mail-market.js';
import { buildShiftPlan, canStartAccountOnIp } from './shift-scheduler.js';

export class Coordinator extends EventEmitter {
  constructor(store) {
    super();
    this.store = store;
    this.pool = new BrowserPoolManager({
      profilesDir: store.profilesDir,
      settingsGetter: () => store.getSettings(),
      maxTabsPerBrowser: 8
    });

    // Runtime state per accountId
    this.workers = new Map();
    // Active shift index & metadata per proxyGroupId
    this.shiftState = new Map();
    this.logs = [];
    this.schedulerRunning = false;
    this._tickTimer = null;
    this._snapshotTimer = null;
    this._loginQueue = Promise.resolve();
    this._tabCounter = 0;
  }

  _log(accountId, message, level = 'info') {
    const acc = accountId ? this.store.getAccount(accountId) : null;
    const tag = acc ? (acc.charName || acc.username) : 'HỆ THỐNG';
    const entry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      at: new Date().toISOString(),
      accountId: accountId || null,
      tag,
      level,
      message: String(message || '')
    };
    this.logs.push(entry);
    if (this.logs.length > 300) this.logs.shift();
    this.emit('log', entry);
  }

  _emitState() {
    this.emit('state', this.getDashboardSnapshot());
  }

  _getRuntime(accountId) {
    if (!this.workers.has(accountId)) {
      this.workers.set(accountId, {
        accountId,
        status: 'STOPPED', // STOPPED | STARTING | LOGGING_IN | RUNNING | PAUSED_VISIBLE | TRANSFERRING | ERROR
        phase: 'OFFLINE',
        error: '',
        charName: '',
        gold: 0,
        knb: 0,
        mapName: '',
        actionStatus: '',
        telemetry: {},
        heapMb: 0,
        startedAt: null,
        lastSeenAt: null,
        lastTransferAt: null,
        lastAutoPushAt: 0,
        lastReloadAt: null,
        autoInstalled: false,
        page: null,
        closePage: null,
        tabIndex: 0
      });
    }
    return this.workers.get(accountId);
  }

  getRunningAccountsList() {
    const out = [];
    for (const acc of this.store.listAccounts()) {
      const rt = this.workers.get(acc.id);
      if (rt && ['STARTING', 'LOGGING_IN', 'RUNNING', 'TRANSFERRING', 'PAUSED_VISIBLE'].includes(rt.status)) {
        out.push(acc);
      }
    }
    return out;
  }

  _enqueueStaggered(fn) {
    const delayMs = this.store.getSettings().staggerLoginMs || 4500;
    const next = this._loginQueue.then(async () => {
      try {
        return await fn();
      } finally {
        await new Promise((r) => setTimeout(r, delayMs));
      }
    });
    this._loginQueue = next.catch(() => {});
    return next;
  }

  _resolveTargetMainCharName(cloneAcc) {
    if (cloneAcc.transferConfig?.targetMainCharName) {
      return cloneAcc.transferConfig.targetMainCharName;
    }
    const accounts = this.store.listAccounts();
    if (cloneAcc.mainAccountId) {
      const m = accounts.find((a) => a.id === cloneAcc.mainAccountId);
      if (m) return m.charName || this.workers.get(m.id)?.charName || '';
    }
    const firstMain = accounts.find((a) => a.role === 'MAIN');
    if (firstMain) return firstMain.charName || this.workers.get(firstMain.id)?.charName || '';
    return '';
  }

  async startAccount(accountId, { bypassStagger = false } = {}) {
    const acc = this.store.getAccount(accountId);
    if (!acc) throw new Error('Không tìm thấy tài khoản');

    const rt = this._getRuntime(accountId);
    if (['STARTING', 'LOGGING_IN', 'RUNNING', 'TRANSFERRING'].includes(rt.status)) {
      return rt;
    }

    const guard = canStartAccountOnIp({
      targetAccount: acc,
      runningAccounts: this.getRunningAccountsList(),
      proxyGroups: this.store.listProxyGroups(),
      settings: this.store.getSettings()
    });
    if (!guard.allowed) {
      rt.status = 'ERROR';
      rt.error = guard.reason;
      this._log(accountId, guard.reason, 'warn');
      this._emitState();
      throw new Error(guard.reason);
    }

    const launchFn = async () => {
      const freshAcc = this.store.getAccount(accountId);
      if (!freshAcc) return;
      const runtime = this._getRuntime(accountId);
      runtime.status = 'STARTING';
      runtime.phase = 'LAUNCHING_TAB';
      runtime.error = '';
      runtime.startedAt = Date.now();
      runtime.lastReloadAt = Date.now();
      runtime.autoInstalled = false;
      runtime.tabIndex = this._tabCounter++;
      this._emitState();

      try {
        const settings = this.store.getSettings();
        const proxyGroup = this.store.listProxyGroups().find((g) => g.id === freshAcc.proxyGroupId) || null;
        const snapshot = this.store.loadSessionSnapshot(accountId);

        const preload = buildPreloadScript({
          tabIndex: runtime.tabIndex,
          accountId,
          fpsHeadlessMs: settings.fpsHeadlessMs,
          disableCanvasRender: settings.disableCanvasRender,
          sessionSnapshot: snapshot
        });

        const { page, closePage } = await this.pool.createIsolatedPage({
          accountId,
          proxyGroup,
          preloadScript: preload,
          blockHeavyAssets: settings.blockHeavyAssets !== false,
          onBridgeMessage: (raw) => this._handlePageBridge(accountId, raw)
        });

        runtime.page = page;
        runtime.closePage = closePage;
        runtime.status = 'LOGGING_IN';
        runtime.phase = 'NAVIGATING';

        page.onCdp('Inspector.detached', () => {
          if (runtime.status !== 'STOPPED' && runtime.status !== 'PAUSED_VISIBLE') {
            runtime.status = 'ERROR';
            runtime.error = 'Tab bị đóng đột ngột';
            runtime.page = null;
            runtime.closePage = null;
            this._emitState();
          }
        });

        await page.send('Page.navigate', { url: settings.gameUrl || 'https://volamidle.pages.dev' });
        this._log(accountId, `Đã mở tab siêu nhẹ (${proxyGroup?.name || 'direct'})`);
        this._emitState();
      } catch (err) {
        runtime.status = 'ERROR';
        runtime.error = err.message;
        this._log(accountId, `Lỗi khởi chạy: ${err.message}`, 'error');
        this._emitState();
      }
    };

    if (bypassStagger) return launchFn();
    return this._enqueueStaggered(launchFn);
  }

  async stopAccount(accountId, { gracefulLogout = false } = {}) {
    const rt = this._getRuntime(accountId);
    if (rt.page) {
      try {
        const snap = await rt.page.evaluate('window.__pcSnapshotStorage ? window.__pcSnapshotStorage() : null');
        if (snap) this.store.saveSessionSnapshot(accountId, snap);
      } catch {}

      if (gracefulLogout) {
        try {
          await rt.page.evaluate(buildCleanLogoutScript());
        } catch {}
      }
    }

    if (rt.closePage) {
      try { await rt.closePage(); } catch {}
    }

    rt.page = null;
    rt.closePage = null;
    rt.status = 'STOPPED';
    rt.phase = 'OFFLINE';
    rt.autoInstalled = false;
    rt.heapMb = 0;
    this._log(accountId, gracefulLogout ? 'Đã đăng xuất sạch & tắt tab (đổi ca)' : 'Đã dừng tài khoản');
    this._emitState();
  }

  async openVisibleInspector(accountId) {
    const acc = this.store.getAccount(accountId);
    if (!acc) throw new Error('Không tìm thấy tài khoản');
    const rt = this._getRuntime(accountId);

    // Save snapshot & pause headless session first so server does not kick for dual-session!
    if (rt.page) {
      await this.stopAccount(accountId, { gracefulLogout: false });
    }
    rt.status = 'PAUSED_VISIBLE';
    rt.phase = 'VISIBLE_INSPECT';
    this._emitState();

    const settings = this.store.getSettings();
    const proxyGroup = this.store.listProxyGroups().find((g) => g.id === acc.proxyGroupId) || null;
    const snap = this.store.loadSessionSnapshot(accountId);

    const proc = await this.pool.launchVisibleWindow({
      accountId,
      gameUrl: settings.gameUrl,
      proxyGroup,
      sessionSnapshot: snap
    });
    this._log(accountId, 'Đã mở cửa sổ hiển thị (đã tạm dừng headless tránh đá sess_ok)');

    proc.once('exit', () => {
      if (rt.status === 'PAUSED_VISIBLE') {
        rt.status = 'STOPPED';
        rt.phase = 'OFFLINE';
        this._log(accountId, 'Cửa sổ hiển thị đã đóng');
        this._emitState();
      }
    });
  }

  _handlePageBridge(accountId, rawPayload) {
    let msg;
    try { msg = JSON.parse(rawPayload); } catch { return; }
    const rt = this._getRuntime(accountId);
    rt.lastSeenAt = Date.now();
    if (msg.type === 'gameLog') {
      this._log(accountId, msg.data);
    } else if (msg.type === 'telemetry' && msg.data && typeof msg.data === 'object') {
      rt.telemetry = msg.data;
      if (msg.data.actionStatus) rt.actionStatus = msg.data.actionStatus;
    }
    this._emitState();
  }

  async _pollWorker(accountId) {
    const acc = this.store.getAccount(accountId);
    const rt = this._getRuntime(accountId);
    if (!acc || !rt.page || !['LOGGING_IN', 'RUNNING'].includes(rt.status)) return;

    try {
      const probe = await rt.page.evaluate(buildLoginAndProbeScript({
        username: acc.username,
        password: acc.password,
        charName: acc.charName
      }));
      if (!probe || typeof probe !== 'object') return;

      rt.lastSeenAt = Date.now();
      rt.phase = probe.phase || rt.phase;
      if (probe.charName && probe.charName !== acc.charName) {
        acc.charName = probe.charName;
        this.store.upsertAccount(acc);
      }
      if (probe.charName) rt.charName = probe.charName;
      if (typeof probe.gold === 'number' && probe.gold > 0) rt.gold = probe.gold;
      if (typeof probe.knb === 'number' && probe.knb >= 0) rt.knb = probe.knb;
      if (probe.mapName) rt.mapName = probe.mapName;

      if (probe.phase === 'IN_GAME') {
        rt.status = 'RUNNING';

        // Inject or push AutoPilot core
        const verOk = probe.autoState !== null && probe.autoState !== undefined;
        if (!rt.autoInstalled || !verOk) {
          const autoScript = buildAutoPilotInjectScript({
            tabIndex: rt.tabIndex,
            autoConfig: acc.autoConfig,
            touchMs: 0,
            immediate: true
          });
          await rt.page.evaluate(autoScript, false);
          rt.autoInstalled = true;
          rt.lastAutoPushAt = Date.now();
          this._log(accountId, `Đã nạp lõi AutoPilot (${SCRIPT_VER})`);
        } else if (Date.now() - rt.lastAutoPushAt > 45000) {
          await rt.page.evaluate(buildPushAutoConfigScript({ autoConfig: acc.autoConfig, immediate: false }), false);
          rt.lastAutoPushAt = Date.now();
        }

        // Check periodic Clone -> Main resource funnel
        if (acc.role === 'CLONE' && acc.transferConfig?.enabled) {
          const intervalMs = Math.max(10, Number(acc.transferConfig.intervalMinutes) || 60) * 60_000;
          const due = !rt.lastTransferAt || (Date.now() - rt.lastTransferAt >= intervalMs);
          if (due) {
            await this.runTransferForClone(accountId);
          }
        }
      }

      // Periodic memory metrics & soft reload (chống tràn RAM khi treo nhiều ngày)
      const metrics = await rt.page.send('Performance.getMetrics').catch(() => null);
      if (metrics?.metrics) {
        const heap = metrics.metrics.find((m) => m.name === 'JSHeapUsedSize');
        if (heap) rt.heapMb = Math.round((heap.value / (1024 * 1024)) * 10) / 10;
      }

      const reloadIntervalMs = (this.store.getSettings().softReloadMinutes || 240) * 60_000;
      if (rt.lastReloadAt && Date.now() - rt.lastReloadAt >= reloadIntervalMs) {
        rt.lastReloadAt = Date.now();
        const snap = await rt.page.evaluate('window.__pcSnapshotStorage ? window.__pcSnapshotStorage() : null').catch(() => null);
        if (snap) this.store.saveSessionSnapshot(accountId, snap);
        rt.autoInstalled = false;
        await rt.page.send('HeapProfiler.collectGarbage').catch(() => {});
        await rt.page.send('Page.reload', { ignoreCache: false }).catch(() => {});
        this._log(accountId, 'Soft-reload định kỳ để giải phóng RAM');
      }
    } catch (err) {
      rt.error = err.message;
    }
  }

  async runTransferForClone(cloneId) {
    const clone = this.store.getAccount(cloneId);
    const rt = this._getRuntime(cloneId);
    if (!clone || clone.role !== 'CLONE' || !rt.page || rt.status !== 'RUNNING') {
      return { ok: false, error: 'Clone chưa sẵn sàng trong game' };
    }

    const targetChar = this._resolveTargetMainCharName(clone);
    if (!targetChar) {
      return { ok: false, error: 'Chưa xác định được tên nhân vật Chính (Main) nhận Thư' };
    }

    rt.status = 'TRANSFERRING';
    this._emitState();
    try {
      let totalGold = 0;
      let totalItems = 0;
      let batches = 0;
      // Up to 5 batches per cycle (50 items max/cycle so tab isn't stuck long)
      while (batches < 5) {
        const res = await rt.page.evaluate(buildCloneSendMailScript({
          targetMainCharName: targetChar,
          keepGold: clone.transferConfig?.keepGold ?? 500000,
          sendGoldThreshold: clone.transferConfig?.sendGoldThreshold ?? 1000000,
          categories: clone.transferConfig?.categories,
          note: `PC Funnel - ${clone.username}`
        }));
        if (!res || !res.ok || res.skipped) break;
        totalGold += Number(res.sentGold || 0);
        totalItems += Number(res.sentItems || 0);
        batches++;
        if (res.sentItems < 10) break;
        await new Promise((r) => setTimeout(r, 800));
      }

      rt.lastTransferAt = Date.now();
      if (totalGold > 0 || totalItems > 0) {
        this.store.recordTransferStats(cloneId, { gold: totalGold, items: totalItems });
        this._log(cloneId, `📦 Đã gửi Thư về [${targetChar}]: ${totalGold.toLocaleString('vi-VN')} Bạc + ${totalItems} vật phẩm`, 'success');
        await this.claimAllOnMains();
      } else {
        this._log(cloneId, 'Kiểm tra dồn tài nguyên: chưa đủ ngưỡng Bạc / không có đồ cần gửi');
      }
      return { ok: true, sentGold: totalGold, sentItems: totalItems };
    } finally {
      if (rt.status === 'TRANSFERRING') rt.status = 'RUNNING';
      this._emitState();
    }
  }

  async claimAllOnMains() {
    const mains = this.store.listAccounts().filter((a) => a.role === 'MAIN');
    const results = [];
    for (const main of mains) {
      const rt = this.workers.get(main.id);
      if (!rt || !rt.page || rt.status !== 'RUNNING') continue;
      try {
        const res = await rt.page.evaluate(buildMainClaimMailScript());
        if (res?.claimed > 0) {
          this._log(main.id, `📬 Nick Chính đã nhận ${res.claimed} thư tài nguyên từ Clone!`, 'success');
        }
        results.push({ accountId: main.id, ...res });
      } catch (err) {
        results.push({ accountId: main.id, ok: false, error: err.message });
      }
    }
    return results;
  }

  async pushAutoConfigToRunning(accountId) {
    const acc = this.store.getAccount(accountId);
    const rt = this.workers.get(accountId);
    if (!acc || !rt || !rt.page || rt.status !== 'RUNNING') return;
    await rt.page.evaluate(buildPushAutoConfigScript({ autoConfig: acc.autoConfig, immediate: true }), false);
    this._log(accountId, 'Đã cập nhật cấu hình Auto tức thì');
  }

  /**
   * Starts Shift Scheduler across all Proxy Groups (enforcing <= 8 acc/IP automatically).
   */
  async startAllWithShiftPlan() {
    this.schedulerRunning = true;
    const plan = buildShiftPlan(
      this.store.listAccounts(),
      this.store.listProxyGroups(),
      this.store.getSettings()
    );

    for (const [groupId, gp] of plan.entries()) {
      if (gp.shifts.length === 0) continue;
      if (!this.shiftState.has(groupId)) {
        this.shiftState.set(groupId, { currentShiftIdx: 0, startedAt: Date.now() });
      }
      const st = this.shiftState.get(groupId);
      const activeShift = gp.shifts[st.currentShiftIdx % gp.shifts.length] || [];
      for (const acc of activeShift) {
        this.startAccount(acc.id).catch(() => {});
      }
    }
    this._ensureLoops();
    this._log(null, 'Đã khởi động điều phối toàn hệ thống (giới hạn an toàn <= 8 acc/IP)');
    this._emitState();
  }

  async rotateProxyGroupShift(groupId) {
    const plan = buildShiftPlan(
      this.store.listAccounts(),
      this.store.listProxyGroups(),
      this.store.getSettings()
    );
    const gp = plan.get(groupId);
    if (!gp || gp.shifts.length <= 1) {
      throw new Error('Nhóm IP này chỉ có 1 ca (<= 8 acc), không cần xoay ca.');
    }

    const cur = this.shiftState.get(groupId) || { currentShiftIdx: 0, startedAt: Date.now() };
    const prevShift = gp.shifts[cur.currentShiftIdx % gp.shifts.length] || [];
    const nextIdx = (cur.currentShiftIdx + 1) % gp.shifts.length;
    const nextShift = gp.shifts[nextIdx] || [];
    const nextIds = new Set(nextShift.map((a) => a.id));

    // Funnel & gracefully log out clones leaving rotation (keep pinned MAIN online!)
    for (const acc of prevShift) {
      if (nextIds.has(acc.id)) continue;
      const rt = this.workers.get(acc.id);
      if (rt && rt.page && rt.status === 'RUNNING') {
        if (acc.role === 'CLONE' && acc.transferConfig?.transferAfterDaily !== false) {
          await this.runTransferForClone(acc.id).catch(() => {});
        }
        await this.stopAccount(acc.id, { gracefulLogout: true });
      }
    }

    this.shiftState.set(groupId, { currentShiftIdx: nextIdx, startedAt: Date.now() });
    this._log(null, `🔄 Nhóm "${gp.groupName}" chuyển sang Ca ${nextIdx + 1}/${gp.shifts.length}`);

    for (const acc of nextShift) {
      const rt = this.workers.get(acc.id);
      if (!rt || rt.status === 'STOPPED' || rt.status === 'ERROR') {
        this.startAccount(acc.id).catch(() => {});
      }
    }
    this._emitState();
  }

  async stopAll() {
    this.schedulerRunning = false;
    const running = [...this.workers.keys()];
    await Promise.all(running.map((id) => this.stopAccount(id, { gracefulLogout: false })));
    this._emitState();
  }

  _ensureLoops() {
    if (!this._tickTimer) {
      this._tickTimer = setInterval(() => {
        this._runWatchdogCycle().catch(() => {});
      }, 6000);
    }
    if (!this._snapshotTimer) {
      this._snapshotTimer = setInterval(() => {
        this._saveAllSnapshots().catch(() => {});
      }, 60_000);
    }
  }

  async _runWatchdogCycle() {
    const runningIds = [];
    for (const [id, rt] of this.workers.entries()) {
      if (['LOGGING_IN', 'RUNNING'].includes(rt.status)) runningIds.push(id);
    }
    for (const id of runningIds) {
      await this._pollWorker(id);
    }

    // Check timed shift rotation when schedulerRunning is active
    const settings = this.store.getSettings();
    if (this.schedulerRunning && settings.shiftRotationEnabled) {
      const shiftMs = (settings.shiftDurationMinutes || 90) * 60_000;
      const plan = buildShiftPlan(this.store.listAccounts(), this.store.listProxyGroups(), settings);
      for (const [groupId, gp] of plan.entries()) {
        if (!gp.needsRotation || gp.shifts.length <= 1) continue;
        const st = this.shiftState.get(groupId);
        if (!st) continue;

        const timeUp = Date.now() - st.startedAt >= shiftMs;
        let allDailyDone = false;
        if (settings.autoSwitchWhenDailyDone) {
          const curBatch = gp.shifts[st.currentShiftIdx % gp.shifts.length] || [];
          const clonesInBatch = curBatch.filter((a) => a.role === 'CLONE');
          allDailyDone = clonesInBatch.length > 0 && clonesInBatch.every((c) => {
            const rt = this.workers.get(c.id);
            const dt = String(rt?.telemetry?.daTauQuest || '');
            return rt?.status === 'RUNNING' && dt.includes('(Xong)');
          });
        }
        if (timeUp || allDailyDone) {
          await this.rotateProxyGroupShift(groupId).catch(() => {});
        }
      }
    }

    if (runningIds.length > 0) this._emitState();
  }

  async _saveAllSnapshots() {
    for (const [id, rt] of this.workers.entries()) {
      if (!rt.page || rt.status !== 'RUNNING') continue;
      try {
        const snap = await rt.page.evaluate('window.__pcSnapshotStorage ? window.__pcSnapshotStorage() : null');
        if (snap) this.store.saveSessionSnapshot(id, snap);
      } catch {}
    }
  }

  getDashboardSnapshot() {
    const accounts = this.store.listAccounts();
    const proxyGroups = this.store.listProxyGroups();
    const settings = this.store.getSettings();
    const plan = buildShiftPlan(accounts, proxyGroups, settings);

    const enrichedAccounts = accounts.map((acc) => {
      const rt = this._getRuntime(acc.id);
      return {
        ...acc,
        password: acc.password ? '••••••' : '',
        hasPassword: Boolean(acc.password),
        runtime: {
          status: rt.status,
          phase: rt.phase,
          error: rt.error,
          charName: rt.charName || acc.charName,
          gold: rt.gold,
          knb: rt.knb,
          mapName: rt.mapName,
          actionStatus: rt.actionStatus,
          telemetry: rt.telemetry,
          heapMb: rt.heapMb,
          startedAt: rt.startedAt,
          lastSeenAt: rt.lastSeenAt,
          lastTransferAt: rt.lastTransferAt
        }
      };
    });

    const shiftSummary = [];
    for (const [groupId, gp] of plan.entries()) {
      const st = this.shiftState.get(groupId) || { currentShiftIdx: 0, startedAt: null };
      const onlineCount = accounts.filter((a) => {
        const rt = this.workers.get(a.id);
        return (a.proxyGroupId || 'direct') === groupId && rt && ['STARTING', 'LOGGING_IN', 'RUNNING', 'TRANSFERRING'].includes(rt.status);
      }).length;
      shiftSummary.push({
        groupId,
        groupName: gp.groupName,
        proxyUrl: gp.proxyUrl,
        cap: gp.cap,
        onlineCount,
        totalAccounts: gp.totalAccounts,
        needsRotation: gp.needsRotation,
        totalShifts: gp.shifts.length,
        currentShiftIdx: st.currentShiftIdx % Math.max(1, gp.shifts.length),
        shiftStartedAt: st.startedAt
      });
    }

    return {
      schedulerRunning: this.schedulerRunning,
      settings,
      proxyGroups,
      accounts: enrichedAccounts,
      shifts: shiftSummary,
      logs: this.logs.slice(-100)
    };
  }

  async shutdown() {
    if (this._tickTimer) clearInterval(this._tickTimer);
    if (this._snapshotTimer) clearInterval(this._snapshotTimer);
    this._tickTimer = null;
    this._snapshotTimer = null;
    await this.stopAll();
    await this.pool.shutdownAll();
  }
}
