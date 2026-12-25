import EventEmitter from 'node:events';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { BrowserPoolManager, findBrowserExecutable, isHeadlessShellPath } from '../cdp/browser-pool.js';
import { getHeadlessShellMeta, installChromeHeadlessShell } from '../cdp/browser-installer.js';
import { buildPreloadScript } from '../inject/stealth-loop.js';
import { buildLoginAndProbeScript, buildCleanLogoutScript, buildScanCharNameScript } from '../inject/login-step.js';
import { buildAutoPilotInjectScript, buildPushAutoConfigScript, SCRIPT_VER } from '../inject/autopilot-core.js';
import { buildCloneSendMailScript, buildMainClaimMailScript } from '../inject/transfer-mail-market.js';
import { compactFarmPreset, normalizeSectInfo } from '../config/store.js';
import {
  AutoWarpManager,
  MAX_WARP_TUNNELS,
  buildEffectiveTopology,
  computeEffectiveMaxTabs,
  computeHardwareSpecRecommendation
} from './auto-warp.js';
import { Socks5BridgeManager } from './socks5-bridge.js';
import {
  BOSS_HK_DURATION_MIN,
  BOSS_HK_SLOTS_MIN,
  TOWER_SAMPLE_MS,
  TOWER_SLOW_COOLDOWN_MS,
  accountNeedsPhase1Daily,
  accountWantsTower,
  buildShiftPlan,
  canStartAccountOnIp,
  computeBossSpeedEvaluation,
  computeTowerSpeedEvaluation,
  computeQueueOrderPreview,
  evaluateAccountFarmDone,
  hasIncompleteServerConfirmedDaily,
  getBossHkWindow,
  getVnClock,
  normalizeSlotId,
  selectBossHkWavePlan,
  selectNextAccountsForDynamicQueue,
  selectTowerSpeedSwapPlan
} from './shift-scheduler.js';

export class Coordinator extends EventEmitter {
  constructor(store) {
    super();
    this.store = store;
    this.pool = new BrowserPoolManager({
      profilesDir: store.profilesDir,
      dataDir: store.dataDir,
      settingsGetter: () => store.getSettings(),
      maxTabsPerBrowser: 8
    });
    this.autoWarp = new AutoWarpManager({
      dataDir: store.dataDir,
      gameUrl: store.getSettings().gameUrl,
      onLog: (msg, level) => this._log(null, msg, level),
      onChange: () => this._emitState()
    });
    this.autoWarp.cleanupOrphanProcesses();
    this.socksBridge = new Socks5BridgeManager();

    this._cachedPoolMem = { totalPrivateMb: 0, totalWorkingSetMb: 0, processCount: 0 };
    this._installingShell = false;
    this._lastWarpHealthCheckAt = 0;

    // Runtime state per accountId
    this.workers = new Map();
    // Accounts manually stopped by user (won't auto-relogin until user clicks Chạy or Chạy tất cả)
    this.manualPausedIds = new Set();
    // Active shift index & metadata per proxyGroupId
    this.shiftState = new Map();
    this.logs = [];
    this.schedulerRunning = false;
    this.pendingMainMailSweep = false;
    this._lastBossSlotId = '';
    this._lastBossMode = '';
    this._completedBossSlotId = '';
    this._bossTimedOutSlotId = '';
    this._bossTimedOutIds = new Set();
    this._recordedMissSlotIds = new Set();
    this._bossKillStats = { date: '', slotId: '', slotDurationsSec: [], todayDurationsSec: [] };
    this._bossStepDebounceTimer = null;
    this._towerSlowCooldownUntil = new Map();
    this._lastPhaseBanner = '';
    this._tickTimer = null;
    this._snapshotTimer = null;
    this._memTimer = null;
    this._loginQueuesByGroup = new Map();
    this._ipCooldownUntil = new Map();
    this._sharedDirectCapHint = null;
    this._lastKickAlertAt = new Map();
    this._launchGen = 0;
    this._visibleProcs = new Set();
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
        lastTelemetryAt: 0,
        lastTransferAt: null,
        lastAutoPushAt: 0,
        lastReloadAt: null,
        retryingSince: null,
        evalFailStreak: 0,
        cdpRecovering: false,
        lastCdpRecoverAt: 0,
        manualPaused: false,
        lastGcAt: Date.now(),
        loadingSince: null,
        lastStuckReloadAt: 0,
        overHeapStrikes: 0,
        autoInstalled: false,
        launchGen: 0,
        mailSweepOnly: false,
        finishingOut: false,
        bossSlotStartedAt: 0,
        bossSlotTrackedId: '',
        bossSlotTimedId: '',
        dhbDoneSeenAt: 0,
        towerMeasureStartAt: 0,
        towerMeasureStartFloor: -1,
        towerLatestFloor: -1,
        towerAbsFloor: 0,
        towerTrackDate: '',
        towerLiveFpm: -1,
        towerSampleReady: false,
        lastTowerMetricPersistAt: 0,
        lastMoiId: 0,
        multiSessionAlertedAt: 0,
        effectiveProxyGroupId: '',
        page: null,
        closePage: null,
        tabIndex: 0
      });
    }
    return this.workers.get(accountId);
  }

  _getMergedPersistedProxyGroups() {
    return this.store.listProxyGroups().map((g) => {
      if (g.id === 'direct') {
        if (this._sharedDirectCapHint && Date.now() < this._sharedDirectCapHint.expiresAt) {
          const hintCap = Math.max(1, Math.min(g.maxOnline || 8, this._sharedDirectCapHint.cap));
          if (hintCap < (g.maxOnline || 8)) {
            return {
              ...g,
              maxOnline: hintCap,
              ipLimited: true,
              lastError: `IP dùng chung thiết bị khác (tạm chia sẻ ${hintCap}/8)`
            };
          }
        }
        return g;
      }
      if (g.type === 'proxy') return this.socksBridge.getEffectiveProxyGroup(g);
      if (g.type !== 'wireguard') return g;
      const info = this.autoWarp.getCustomTunnelInfo(g.id);
      if (!info || !info.alive) {
        return {
          ...g,
          proxyUrl: '',
          maxOnline: 0,
          baseMaxOnline: g.maxOnline || 8,
          ipLimited: false,
          lastError: info?.lastError || ''
        };
      }
      const baseMax = Math.min(g.maxOnline || 8, info.baseMaxOnline || 8);
      const dynCap = Math.min(baseMax, Number.isFinite(Number(info.maxOnline)) ? Number(info.maxOnline) : baseMax);
      return {
        ...g,
        proxyUrl: info.proxyUrl,
        exitIp: info.exitIp,
        colo: info.colo,
        name: `${g.name} (${info.exitIp})${dynCap < baseMax ? ` [IP chia sẻ: ${dynCap}/${baseMax}]` : ''}`,
        maxOnline: dynCap,
        baseMaxOnline: baseMax,
        ipLimited: dynCap < baseMax,
        lastError: ''
      };
    });
  }

  _getEffectiveTopology() {
    const accounts = this.store.listAccounts();
    const proxyGroups = this._getMergedPersistedProxyGroups();
    const activeWarpGroups = this.autoWarp.getActiveProxyGroups();
    const settings = this.store.getSettings();
    const runningEffectiveGroupById = new Map();
    for (const [id, rt] of this.workers.entries()) {
      if (rt && rt.effectiveProxyGroupId && ['STARTING', 'LOGGING_IN', 'RUNNING', 'TRANSFERRING', 'PAUSED_VISIBLE'].includes(rt.status)) {
        runningEffectiveGroupById.set(id, rt.effectiveProxyGroupId);
      }
    }
    return buildEffectiveTopology({
      accounts,
      proxyGroups,
      activeWarpGroups,
      runningEffectiveGroupById,
      settings
    });
  }

  _getEffectiveSettings(settings = this.store.getSettings()) {
    const mergedPersisted = this._getMergedPersistedProxyGroups();
    const accounts = this.store.listAccounts();
    const assignedCountByGroup = new Map();
    for (const a of accounts) {
      if (!a.enabled) continue;
      const pid = String(a.proxyGroupId || 'direct').trim() || 'direct';
      assignedCountByGroup.set(pid, (assignedCountByGroup.get(pid) || 0) + 1);
    }

    const maxPerIp = Math.max(1, Math.min(8, Number(settings.maxAccountsPerIp) || 8));
    const persistedExtraSlots = mergedPersisted
      .filter((g) => g.id !== 'direct' && Boolean(g.proxyUrl))
      .reduce((sum, g) => {
        const cap = Math.min(maxPerIp, Math.max(0, Number(g.maxOnline) || 0));
        if (cap <= 0) return sum;
        const assigned = assignedCountByGroup.get(g.id) || 0;
        const usesAutoPool = (g.type === 'wireguard' && g.autoPool !== false) || g.autoPool === true;
        if (usesAutoPool) return sum + cap;
        return assigned > 0 ? sum + Math.min(cap, assigned) : sum;
      }, 0);

    const warpExtraSlots = settings.autoWarpEnabled === true
      ? this.autoWarp.getActiveProxyGroups().reduce((sum, g) => sum + Math.min(maxPerIp, Math.max(0, Number(g.maxOnline) || 0)), 0)
      : 0;

    const extraSlots = persistedExtraSlots + warpExtraSlots;
    const cpuThreads = os.cpus()?.length || 4;
    const effectiveMaxTabs = computeEffectiveMaxTabs({
      settings,
      activeWarpCount: this.autoWarp.getActiveProxyGroups().length,
      extraSlots,
      cpuThreads
    });
    if (effectiveMaxTabs === settings.maxConcurrentTabs) return settings;
    return { ...settings, maxConcurrentTabs: effectiveMaxTabs };
  }

  _ensureAutoWarpAsync() {
    if (this._autoWarpSyncInFlight) return;
    const settings = this.store.getSettings();
    const accounts = this.store.listAccounts();
    const rawProxyGroups = this.store.listProxyGroups();
    const persistedIds = new Set(rawProxyGroups.map((g) => g.id));
    const maxPerIp = Math.max(1, Math.min(8, Number(settings.maxAccountsPerIp) || 8));
    const wgGroups = this.schedulerRunning
      ? rawProxyGroups.filter((g) => g.type === 'wireguard' && g.wgConfig)
      : [];

    const directEnabledCount = accounts.filter((a) => {
      if (!a.enabled) return false;
      const pid = String(a.proxyGroupId || 'direct').trim() || 'direct';
      return pid === 'direct' || !persistedIds.has(pid);
    }).length;

    const customActiveCount = this.autoWarp.customTunnels.size;
    const customChanged = wgGroups.length !== customActiveCount || wgGroups.some((g) => {
      const cur = this.autoWarp.customTunnels.get(g.id);
      return !cur || cur.configSig !== JSON.stringify(g.wgConfig);
    });

    const wgAutoSlots = wgGroups
      .filter((g) => g.autoPool !== false)
      .reduce((sum, g) => {
        const info = this.autoWarp.getCustomTunnelInfo(g.id);
        const cap = info?.alive ? Number(info.maxOnline) : (this.autoWarp.customErrors.has(g.id) ? 0 : Math.min(maxPerIp, Number(g.maxOnline) || maxPerIp));
        return sum + Math.max(0, Number.isFinite(cap) ? cap : 0);
      }, 0);

    let neededCount = 0;
    const uncoveredDirect = Math.max(0, directEnabledCount - maxPerIp - wgAutoSlots);
    if (this.schedulerRunning && settings.autoWarpEnabled === true && uncoveredDirect > 0) {
      const capTunnels = Math.max(1, Math.min(MAX_WARP_TUNNELS, Number(settings.autoWarpMaxTunnels) || 1));
      neededCount = Math.min(capTunnels, Math.ceil(uncoveredDirect / maxPerIp));
    }

    const activeCount = this.autoWarp.getActiveProxyGroups().length;
    const skipWarp = neededCount > 0 && this.autoWarp.state === 'FALLBACK' && this.autoWarp.lastError;
    const warpChanged = !skipWarp && neededCount !== activeCount;
    if (!customChanged && !warpChanged) return;

    this._autoWarpSyncInFlight = true;
    Promise.resolve()
      .then(async () => {
        await this.socksBridge.syncAll(rawProxyGroups);
        if (customChanged) {
          await this.autoWarp.ensureCustomWireGuardTunnels(wgGroups, { gameUrl: settings.gameUrl });
        }
        let nextWarpGroups = this.autoWarp.getActiveProxyGroups();
        if (warpChanged) {
          nextWarpGroups = await this.autoWarp.ensureTunnels({ neededCount, gameUrl: settings.gameUrl });
        }
        if (this.schedulerRunning && (nextWarpGroups.length > activeCount || this.autoWarp.customTunnels.size > customActiveCount)) {
          this._runSchedulerStep().catch(() => {});
        }
      })
      .catch(() => {})
      .finally(() => {
        this._autoWarpSyncInFlight = false;
      });
  }

  getRunningAccountsList() {
    const out = [];
    const { accounts } = this._getEffectiveTopology();
    for (const acc of accounts) {
      const rt = this.workers.get(acc.id);
      if (rt && ['STARTING', 'LOGGING_IN', 'RUNNING', 'TRANSFERRING', 'PAUSED_VISIBLE'].includes(rt.status)) {
        out.push(rt.effectiveProxyGroupId ? { ...acc, proxyGroupId: rt.effectiveProxyGroupId } : acc);
      }
    }
    return out;
  }

  _enqueueStaggered(fn, groupKey = 'direct') {
    const key = String(groupKey || 'direct');
    const delayMs = this.store.getSettings().staggerLoginMs || 4500;
    const prev = this._loginQueuesByGroup.get(key) || Promise.resolve();
    const next = prev.then(async () => {
      try {
        return await fn();
      } finally {
        await new Promise((r) => setTimeout(r, delayMs));
      }
    });
    const tail = next.catch(() => {});
    this._loginQueuesByGroup.set(key, tail);
    tail.then(() => {
      if (this._loginQueuesByGroup.get(key) === tail) {
        this._loginQueuesByGroup.delete(key);
      }
    });
    return next;
  }

  _normCharName(s) {
    return String(s || '')
      .trim()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[đĐ]/g, 'd')
      .toLowerCase()
      .replace(/\s+/g, ' ');
  }

  _resolveTargetMainCharName(acc) {
    if (!acc) return '';
    if (acc.role === 'MAIN') {
      const target = String(acc.transferConfig?.targetMainCharName || '').trim();
      if (!target) return '';
      const selfName = acc.charName || this.workers.get(acc.id)?.charName || '';
      if (selfName && this._normCharName(target) === this._normCharName(selfName)) {
        return '';
      }
      return target;
    }
    if (acc.transferConfig?.targetMainCharName) {
      return acc.transferConfig.targetMainCharName;
    }
    const accounts = this.store.listAccounts();
    if (acc.mainAccountId) {
      const m = accounts.find((a) => a.id === acc.mainAccountId);
      if (m) return m.charName || this.workers.get(m.id)?.charName || '';
    }
    const firstMain = accounts.find((a) => a.role === 'MAIN');
    if (firstMain) return firstMain.charName || this.workers.get(firstMain.id)?.charName || '';
    return '';
  }

  async startAccount(accountId, { bypassStagger = false, maxTabsOverride = null, mailSweepOnly = false } = {}) {
    const topoInit = this._getEffectiveTopology();
    const acc = topoInit.accounts.find((a) => a.id === accountId);
    if (!acc) throw new Error('Không tìm thấy tài khoản');

    const rt = this._getRuntime(accountId);
    rt.manualPaused = false;
    this.manualPausedIds.delete(accountId);
    this._ipCooldownUntil.delete(accountId);
    rt.evalFailStreak = 0;
    rt.ipFullStreak = 0;
    rt.kickRecoverStreak = 0;
    rt._polling = false;
    rt.retryingSince = null;
    rt.lastTelemetryAt = 0;
    if (['STARTING', 'LOGGING_IN', 'RUNNING', 'TRANSFERRING'].includes(rt.status)) {
      return rt;
    }

    const baseSettings = this.store.getSettings();
    const effSettingsInit = this._getEffectiveSettings(baseSettings);
    const guard = canStartAccountOnIp({
      targetAccount: acc,
      runningAccounts: this.getRunningAccountsList(),
      proxyGroups: topoInit.proxyGroups,
      settings: effSettingsInit
    });
    if (!guard.allowed) {
      rt.status = 'ERROR';
      rt.error = guard.reason;
      this._log(accountId, guard.reason, 'warn');
      this._emitState();
      throw new Error(guard.reason);
    }

    const maxTabs = maxTabsOverride !== null
      ? Number(maxTabsOverride)
      : Number(effSettingsInit.maxConcurrentTabs || 0);
    if (maxTabs > 0) {
      const activeOthers = this.getRunningAccountsList().filter((a) => a.id !== accountId);
      if (activeOthers.length >= maxTabs) {
        const msg = `Đã đạt giới hạn tiết kiệm RAM (${maxTabs} tab đồng thời). Tăng trong Cài Đặt PC nếu muốn.`;
        rt.status = 'ERROR';
        rt.error = msg;
        this._log(accountId, msg, 'warn');
        this._emitState();
        throw new Error(msg);
      }
    }

    this._ensureLoops();

    const globalGen = this._launchGen;
    const accGen = (rt.launchGen || 0) + 1;
    rt.launchGen = accGen;
    rt.status = 'STARTING';
    rt.phase = 'QUEUED';
    rt.error = '';
    rt.effectiveProxyGroupId = acc.proxyGroupId || 'direct';
    rt.finishingOut = false;
    rt.mailSweepOnly = Boolean(mailSweepOnly);
    rt.dhbDoneSeenAt = 0;
    rt.bossSlotStartedAt = 0;
    rt.bossSlotTrackedId = '';
    rt.towerMeasureStartAt = 0;
    rt.towerMeasureStartFloor = -1;
    rt.towerLatestFloor = -1;
    rt.towerAbsFloor = 0;
    rt.towerTrackDate = '';
    rt.towerLiveFpm = -1;
    rt.towerSampleReady = false;
    rt.lastTowerMetricPersistAt = 0;
    this._emitState();

    const launchFn = async () => {
      const topoNow = this._getEffectiveTopology();
      const freshAcc = topoNow.accounts.find((a) => a.id === accountId);
      if (!freshAcc) return;
      const runtime = this._getRuntime(accountId);
      if (this._launchGen !== globalGen || runtime.launchGen !== accGen || runtime.status !== 'STARTING') {
        return;
      }

      const rawSettingsNow = this.store.getSettings();
      const effSettingsNow = this._getEffectiveSettings(rawSettingsNow);
      const maxTabsNow = maxTabsOverride !== null
        ? Number(maxTabsOverride)
        : Number(effSettingsNow.maxConcurrentTabs || 0);

      const reGuard = canStartAccountOnIp({
        targetAccount: freshAcc,
        runningAccounts: this.getRunningAccountsList().filter((a) => a.id !== accountId),
        proxyGroups: topoNow.proxyGroups,
        settings: effSettingsNow
      });
      if (!reGuard.allowed) {
        runtime.status = 'STOPPED';
        runtime.phase = 'OFFLINE';
        runtime.effectiveProxyGroupId = '';
        this._emitState();
        return;
      }
      if (maxTabsNow > 0) {
        const activeOthersNow = this.getRunningAccountsList().filter((a) => a.id !== accountId);
        if (activeOthersNow.length >= maxTabsNow) {
          runtime.status = 'STOPPED';
          runtime.phase = 'OFFLINE';
          runtime.effectiveProxyGroupId = '';
          this._emitState();
          return;
        }
      }

      runtime.effectiveProxyGroupId = freshAcc.proxyGroupId || 'direct';

      if (runtime.closePage) {
        try { await runtime.closePage(); } catch {}
        runtime.page = null;
        runtime.closePage = null;
      }

      runtime.phase = 'LAUNCHING_TAB';
      runtime.error = '';
      runtime.startedAt = Date.now();
      runtime.lastReloadAt = Date.now();
      runtime.loadingSince = Date.now();
      runtime.lastStuckReloadAt = 0;
      runtime.autoInstalled = false;
      runtime.tabIndex = this._tabCounter++;
      this._emitState();

      try {
        const settings = rawSettingsNow;
        const rawPersistedGroup = this.store.listProxyGroups().find((g) => g.id === freshAcc.proxyGroupId);
        if (rawPersistedGroup?.type === 'proxy') {
          await this.socksBridge.ensureBridge(rawPersistedGroup);
        }
        const proxyGroup = (rawPersistedGroup?.type === 'proxy'
          ? this.socksBridge.getEffectiveProxyGroup(rawPersistedGroup)
          : topoNow.proxyGroups.find((g) => g.id === freshAcc.proxyGroupId)) || null;
        const snapshot = this.store.loadSessionSnapshot(accountId);

        const preload = buildPreloadScript({
          tabIndex: runtime.tabIndex,
          accountId,
          fpsHeadlessMs: settings.fpsHeadlessMs,
          disableCanvasRender: settings.disableCanvasRender,
          deviceIdSeed: settings.deviceIdSeed,
          sessionSnapshot: snapshot
        });

        const { page, closePage } = await this.pool.createIsolatedPage({
          accountId,
          proxyGroup,
          preloadScript: preload,
          blockHeavyAssets: settings.blockHeavyAssets !== false,
          onBridgeMessage: (raw) => this._handlePageBridge(accountId, raw)
        });

        if (this._launchGen !== globalGen || runtime.launchGen !== accGen || runtime.status !== 'STARTING') {
          await closePage().catch(() => {});
          return;
        }

        runtime.page = page;
        runtime.closePage = closePage;
        runtime.browserPid = page.browserPid || 0;
        runtime.status = 'LOGGING_IN';
        runtime.phase = 'NAVIGATING';

        page.onCdp('Inspector.detached', () => {
          if (runtime.status !== 'STOPPED' && runtime.status !== 'PAUSED_VISIBLE') {
            const wasActiveRun = ['LOGGING_IN', 'RUNNING', 'STARTING'].includes(runtime.status);
            runtime.status = 'ERROR';
            runtime.error = 'Tab bị đóng đột ngột';
            runtime.page = null;
            runtime.closePage = null;
            this._emitState();
            if (wasActiveRun && !runtime.manualPaused && !runtime.finishingOut && !runtime.cdpRecovering) {
              runtime.cdpRecovering = true;
              this._log(accountId, `⚠️ [${freshAcc.username}] Cửa sổ tab bị đóng/treo đột ngột -> tự mở lại sau 1.5s`, 'warn');
              setTimeout(() => {
                runtime.cdpRecovering = false;
                if (!this.manualPausedIds.has(accountId) && runtime.status !== 'PAUSED_VISIBLE' && runtime.status !== 'STOPPED') {
                  this.startAccount(accountId, { bypassStagger: true }).catch(() => {});
                }
              }, 1500);
            }
          }
        });

        await page.send('Page.navigate', { url: settings.gameUrl || 'https://volamidle.pages.dev' });
        this._log(accountId, `Đã mở tab siêu nhẹ (${proxyGroup?.name || 'direct'})`);
        this._emitState();
      } catch (err) {
        runtime.status = 'ERROR';
        runtime.error = err.message;
        runtime.effectiveProxyGroupId = '';
        this._log(accountId, `Lỗi khởi chạy: ${err.message}`, 'error');
        this._emitState();
      }
    };

    if (bypassStagger) return launchFn();
    return this._enqueueStaggered(launchFn, acc.proxyGroupId || 'direct');
  }

  async stopAccount(accountId, { gracefulLogout = false, allowUyThac = true, manualPause = false, preserveVisiblePaused = false } = {}) {
    const rt = this._getRuntime(accountId);
    const acc = this.store.getAccount(accountId);
    if (manualPause) {
      rt.manualPaused = true;
      this.manualPausedIds.add(accountId);
    }
    this._flushRunMeter(accountId, rt, getVnClock().vnDate, true);
    rt.launchGen = (rt.launchGen || 0) + 1;
    let uyThacStarted = false;
    if (rt.page) {
      try {
        await rt.page.evaluate("window.__pcQueryGame ? window.__pcQueryGame('luu', null, 3500) : null", true, 8000).catch(() => null);
        const snap = await rt.page.evaluate('window.__pcSnapshotStorage ? window.__pcSnapshotStorage() : null', true, 8000);
        if (snap) this.store.saveSessionSnapshot(accountId, snap);
      } catch {}

      if (gracefulLogout) {
        try {
          const enableUyThac = Boolean(allowUyThac && acc?.autoConfig?.uyThacWhenOut === true);
          const outRes = await rt.page.evaluate(buildCleanLogoutScript({ enableUyThac }), true, 25000);
          if (outRes?.uyThac) {
            uyThacStarted = true;
            this.store.markAccountUyThac(accountId, Date.now());
          }
        } catch {}
      }
    }

    if (rt.closePage) {
      try { await rt.closePage(); } catch {}
    }
    if (rt.visibleHandle && !preserveVisiblePaused) {
      try { rt.visibleHandle.close(); } catch {}
      rt.visibleHandle = null;
    }

    rt.page = null;
    rt.closePage = null;
    rt.status = preserveVisiblePaused ? 'PAUSED_VISIBLE' : 'STOPPED';
    rt.phase = preserveVisiblePaused ? 'VISIBLE_INSPECT' : 'OFFLINE';
    if (!preserveVisiblePaused) rt.effectiveProxyGroupId = '';
    rt.autoInstalled = false;
    rt.heapMb = 0;
    rt.retryingSince = null;
    rt.loadingSince = null;
    rt.evalFailStreak = 0;
    rt.ipFullStreak = 0;
    rt.kickRecoverStreak = 0;
    rt._polling = false;
    if (!preserveVisiblePaused) {
      this._log(
        accountId,
        manualPause
          ? `⏸ [${acc?.username || accountId}] Đã dừng thủ công → giữ ngoại tuyến, không tự đăng nhập lại cho tới khi bấm Chạy / Chạy tất cả`
          : gracefulLogout
            ? (uyThacStarted ? '🌙 Đã bật Ủy Thác (Treo máy offline) & tắt tab nhường slot' : 'Đã đăng xuất sạch & tắt tab (đổi ca)')
            : 'Đã dừng tài khoản'
      );
    }
    this._emitState();
  }

  async openVisibleInspector(accountId) {
    const acc = this.store.getAccount(accountId);
    if (!acc) throw new Error('Không tìm thấy tài khoản');
    const rt = this._getRuntime(accountId);

    const wasRunning = Boolean(rt.page && ['LOGGING_IN', 'RUNNING', 'TRANSFERRING'].includes(rt.status));
    const prevEffectiveGroupId = rt.effectiveProxyGroupId || '';
    let cookies = [];
    let sessionStorageSnapshot = null;

    // Bump launchGen & immediately pause polling/watchdog before tearing down headless CDP page
    rt.launchGen = (rt.launchGen || 0) + 1;
    rt.status = 'PAUSED_VISIBLE';
    rt.phase = 'VISIBLE_INSPECT';
    rt.error = '';

    // Capture live cookies & sessionStorage before pausing headless so visible window enters straight into game!
    if (rt.page) {
      try {
        const cRes = await rt.page.send('Network.getAllCookies').catch(() => null);
        if (Array.isArray(cRes?.cookies)) cookies = cRes.cookies;
      } catch {}
      try {
        sessionStorageSnapshot = await rt.page.evaluate(
          '(function(){var o={};try{for(var i=0;i<sessionStorage.length;i++){var k=sessionStorage.key(i);if(k)o[k]=sessionStorage.getItem(k);}}catch(e){}return o;})()',
          true,
          8000
        ).catch(() => null);
      } catch {}
      await this.stopAccount(accountId, { gracefulLogout: false, preserveVisiblePaused: true });
    }
    rt.status = 'PAUSED_VISIBLE';
    rt.phase = 'VISIBLE_INSPECT';
    rt.error = '';

    const settings = this.store.getSettings();
    const topo = this._getEffectiveTopology();
    const effAcc = topo.accounts.find((a) => a.id === accountId) || acc;
    const chosenGroupId = (prevEffectiveGroupId && topo.proxyGroups.some((g) => g.id === prevEffectiveGroupId))
      ? prevEffectiveGroupId
      : effAcc.proxyGroupId;
    const rawPersistedVisible = this.store.listProxyGroups().find((g) => g.id === chosenGroupId);
    if (rawPersistedVisible?.type === 'proxy') {
      await this.socksBridge.ensureBridge(rawPersistedVisible).catch(() => {});
    }
    const proxyGroup = (rawPersistedVisible?.type === 'proxy'
      ? this.socksBridge.getEffectiveProxyGroup(rawPersistedVisible)
      : topo.proxyGroups.find((g) => g.id === chosenGroupId)) || null;
    rt.effectiveProxyGroupId = proxyGroup?.id || 'direct';
    this._emitState();
    const rawSnap = this.store.loadSessionSnapshot(accountId);
    let snap = rawSnap;
    if (rawSnap && rawSnap.localStorage && typeof rawSnap.localStorage.jxidle_ui === 'string') {
      try {
        const clonedSnap = JSON.parse(JSON.stringify(rawSnap));
        const uiObj = JSON.parse(clonedSnap.localStorage.jxidle_ui);
        if (uiObj && typeof uiObj === 'object') {
          uiObj.black = false;
          clonedSnap.localStorage.jxidle_ui = JSON.stringify(uiObj);
          snap = clonedSnap;
        }
      } catch {}
    }

    const visibleAutoConfig = { ...(acc.autoConfig || {}), treoMayToiManHinh: false };
    const autoInjectScript = buildAutoPilotInjectScript({
      tabIndex: 0,
      autoConfig: visibleAutoConfig,
      immediate: true
    });

    const proc = await this.pool.launchVisibleWindow({
      accountId,
      tabIndex: 0,
      gameUrl: settings.gameUrl,
      proxyGroup,
      sessionSnapshot: snap,
      sessionStorageSnapshot,
      cookies,
      credentials: {
        username: acc.username,
        password: acc.password,
        charName: acc.charName,
        preferredServer: acc.autoConfig?.preferredServer || ''
      },
      autoInjectScript,
      onBridgePayload: (payload) => this._handlePageBridge(accountId, payload),
      onAutoInstalled: () => {
        rt.autoInstalled = true;
        this._log(accountId, '🤖 AutoPilot đang trực tiếp điều khiển trong cửa sổ Xem (bạn chạm chuột/phím sẽ tự nhường tay)');
        this._emitState();
      },
      onStorageSnapshot: (latestSnap) => {
        if (latestSnap && Object.keys(latestSnap).length > 0) {
          this.store.saveSessionSnapshot(accountId, latestSnap);
        }
      },
      onLog: (msg, level) => this._log(accountId, msg, level)
    });
    rt.visibleHandle = proc._visibleHandle || null;
    this._visibleProcs.add(proc);
    this._log(accountId, 'Đã mở cửa sổ Xem trực tiếp — AutoPilot vẫn đang điều khiển & đồng bộ trạng thái realtime');

    proc.once('exit', () => {
      this._visibleProcs.delete(proc);
      if (rt.visibleHandle === proc._visibleHandle) rt.visibleHandle = null;
      if (rt.status === 'PAUSED_VISIBLE') {
        rt.status = 'STOPPED';
        rt.phase = 'OFFLINE';
        if (wasRunning) {
          this._log(accountId, 'Cửa sổ hiển thị đã đóng -> tự động chạy lại chế độ ẩn (Headless)');
          this._emitState();
          setTimeout(() => {
            this.startAccount(accountId, { bypassStagger: true }).catch(() => {});
          }, 1000);
        } else {
          rt.effectiveProxyGroupId = '';
          this._log(accountId, 'Cửa sổ hiển thị đã đóng');
          this._emitState();
        }
      }
    });
  }

  _onCharNameDetected(accountId, rawName) {
    const name = String(rawName || '').trim();
    if (!name || name.toLowerCase() === 'võ lâm idle') return false;
    const acc = this.store.getAccount(accountId);
    if (!acc) return false;
    const rt = this._getRuntime(accountId);
    const isNew = acc.charName !== name;
    rt.charName = name;
    if (isNew) {
      acc.charName = name;
      this.store.upsertAccount(acc);
    }
    if (acc.role === 'MAIN') {
      this.syncMainCharNameToClones(acc.id, name, isNew);
    }
    this._emitState();
    return true;
  }

  syncMainCharNameToClones(mainAccId, charName, forceLog = false) {
    const name = String(charName || '').trim();
    if (!name || name.toLowerCase() === 'võ lâm idle') return 0;
    const accounts = this.store.listAccounts();
    const firstMain = accounts.find((a) => a.role === 'MAIN');
    const isPrimaryMain = firstMain?.id === mainAccId;
    let syncedCount = 0;
    for (const acc of accounts) {
      if (acc.role !== 'CLONE') continue;
      const linked = acc.mainAccountId === mainAccId || (isPrimaryMain && !acc.mainAccountId);
      if (!linked) continue;
      if (acc.transferConfig?.targetMainCharName !== name) {
        this.store.upsertAccount({
          id: acc.id,
          transferConfig: { ...acc.transferConfig, targetMainCharName: name }
        });
        syncedCount++;
      }
    }
    if (forceLog || syncedCount > 0) {
      this._log(
        mainAccId,
        `👑 Đã xác định tên Nick Chính (Main): [${name}]${syncedCount > 0 ? ` — tự đồng bộ dồn Thư cho ${syncedCount} Clone` : ''}`,
        'success'
      );
      this._emitState();
    }
    return syncedCount;
  }

  async scanMainCharName(accountId) {
    const acc = this.store.getAccount(accountId);
    if (!acc) throw new Error('Không tìm thấy tài khoản');
    const rt = this._getRuntime(accountId);

    if (rt.page && rt.status === 'RUNNING') {
      const res = await rt.page.evaluate(buildScanCharNameScript()).catch(() => null);
      if (res?.charName) {
        this._onCharNameDetected(accountId, res.charName);
        return { charName: res.charName, source: res.source };
      }
      return { charName: acc.charName || rt.charName || '', pending: false };
    }

    if (rt.status === 'STOPPED' || rt.status === 'ERROR') {
      const topoScan = this._getEffectiveTopology();
      const effScanAcc = topoScan.accounts.find((a) => a.id === accountId) || acc;
      const guard = canStartAccountOnIp({
        targetAccount: effScanAcc,
        runningAccounts: this.getRunningAccountsList(),
        proxyGroups: topoScan.proxyGroups,
        settings: this._getEffectiveSettings(this.store.getSettings())
      });
      if (!guard.allowed) {
        const msg = `IP đang đầy (${guard.reason}) — hãy dừng 1 Clone hoặc Đổi Ca để Nick Chính đăng nhập & tự quét tên nhân vật.`;
        this._log(accountId, msg, 'warn');
        return { charName: acc.charName || '', blocked: true, reason: guard.reason };
      }

      this._log(accountId, '🔍 Bắt đầu đăng nhập nhanh Nick Chính để quét tên nhân vật...');
      await this.startAccount(accountId, { bypassStagger: true });

      (async () => {
        for (let i = 0; i < 14; i++) {
          await new Promise((r) => setTimeout(r, 2000));
          const curAcc = this.store.getAccount(accountId);
          const curRt = this.workers.get(accountId);
          if (!curAcc || !curRt || curRt.status === 'STOPPED' || curRt.status === 'ERROR') break;
          if (curRt.charName && curAcc.charName) {
            if (curAcc.role === 'MAIN') this.syncMainCharNameToClones(accountId, curAcc.charName);
            break;
          }
          if (curRt.page && curRt.status === 'RUNNING') {
            const scanRes = await curRt.page.evaluate(buildScanCharNameScript()).catch(() => null);
            if (scanRes?.charName) {
              this._onCharNameDetected(accountId, scanRes.charName);
              break;
            }
          }
        }
      })().catch(() => {});

      return { started: true, charName: acc.charName || '' };
    }

    return { pending: true, charName: acc.charName || rt.charName || '' };
  }

  _handlePageBridge(accountId, rawPayload) {
    let msg;
    try { msg = JSON.parse(rawPayload); } catch { return; }
    const rt = this._getRuntime(accountId);
    rt.lastSeenAt = Date.now();
    if (msg.type === 'gameLog') {
      rt.lastTelemetryAt = Date.now();
      rt.evalFailStreak = 0;
      if (/CDP|timeout/i.test(String(rt.error || ''))) rt.error = '';
      this._log(accountId, msg.data);
    } else if (msg.type === 'charName') {
      this._onCharNameDetected(accountId, msg.data);
    } else if (msg.type === 'multiSession') {
      rt.multiSessionAlertedAt = Date.now();
      this._log(accountId, '⚠️ Tài khoản đang được mở ở thiết bị/cửa sổ khác (phien=da) — tạm giữ, không tải lại tranh phiên!', 'warn');
    } else if (msg.type === 'rareDrop' && msg.data && typeof msg.data === 'object') {
      const dropId = Number(msg.data.id || 0);
      if (dropId > (rt.lastMoiId || 0)) {
        const firstSeen = !rt.lastMoiId;
        rt.lastMoiId = dropId;
        // Chỉ ghi Đồ Phổ từ d.st.moi (bỏ qua Trang Bị Hoàng Kim bộ chung; HKMP & Nhẫn +KN lấy chuẩn từ newRareLoots)
        if (!firstSeen && msg.data.n && msg.data.k === 'dp') {
          const accRare = this.store.getAccount(accountId);
          const vnNow = getVnClock();
          const bossWinNow = getBossHkWindow(Date.now(), { prepMinutes: 3, durationMinutes: BOSS_HK_DURATION_MIN });
          const curAct = String(rt.telemetry?.actionStatus || rt.telemetry?.actualMode || '').toLowerCase();
          let dpSource = 'Nhặt được';
          if (curAct.includes('lbst') || curAct.includes('sát thủ')) dpSource = 'Boss HK (LBST)';
          else if (bossWinNow.active) dpSource = 'Boss HK (giờ)';
          else if (curAct.includes('dã tẩu') || curAct.includes('quest') || curAct.includes('dt')) dpSource = 'Dã Tẩu';
          const added = this.store.addRareLootEntry({
            accountId,
            username: accRare?.username || '',
            charName: rt.charName || accRare?.charName || '',
            kind: 'Đồ Phổ',
            itemName: String(msg.data.n || ''),
            source: dpSource,
            vnDate: vnNow.vnDate
          });
          if (added) {
            this._log(accountId, `🎁 [${dpSource}] Đồ Phổ: ${msg.data.n}!`, 'success');
          }
        }
      }
    } else if (msg.type === 'inGameAutoTgd' && msg.data && typeof msg.data === 'object') {
      if (typeof msg.data.autoTgd === 'boolean') {
        this.store.syncInGameAutoTgd(accountId, msg.data.autoTgd, {
          clearPendingPush: Boolean(msg.data.clearPendingPush)
        });
      }
    } else if (msg.type === 'gameState' && msg.data && typeof msg.data === 'object') {
      if (typeof msg.data.luong === 'number' && msg.data.luong > 0) rt.gold = Math.round(msg.data.luong);
      if (typeof msg.data.knb === 'number' && msg.data.knb >= 0) rt.knb = Math.round(msg.data.knb);
      if (msg.data.ten) this._onCharNameDetected(accountId, msg.data.ten);
    } else if (msg.type === 'telemetry' && msg.data && typeof msg.data === 'object') {
      rt.lastTelemetryAt = Date.now();
      rt.evalFailStreak = 0;
      if (/CDP|timeout/i.test(String(rt.error || ''))) rt.error = '';
      rt.telemetry = msg.data;
      if (msg.data.actionStatus) rt.actionStatus = msg.data.actionStatus;
      if (typeof msg.data.goldNow === 'number' && Number.isFinite(msg.data.goldNow) && msg.data.goldNow >= 0) {
        rt.gold = Math.round(msg.data.goldNow / 10000);
      }
      if (Number(msg.data.dhbDone || 0) >= 1 && !rt.dhbDoneSeenAt) {
        rt.dhbDoneSeenAt = Date.now();
      }
      if (msg.data.bossHkClearedSlot) {
        const { vnDate } = getVnClock();
        this.store.markAccountBossSlotDone(accountId, msg.data.bossHkClearedSlot, vnDate);
        this._recordBossKillDuration(accountId, msg.data.bossHkClearedSlot, rt, vnDate);
        this._triggerImmediateSchedulerStep();
      }
      if (typeof msg.data.lbstBossHkKills === 'number' && msg.data.lbstBossHkKills > 0) {
        const { vnDate } = getVnClock();
        this.store.recordAccountLbstBossKill(accountId, vnDate, msg.data.lbstBossHkKills);
      }
      if (Array.isArray(msg.data.newRareLoots) && msg.data.newRareLoots.length > 0) {
        const { vnDate } = getVnClock();
        const accRare = this.store.getAccount(accountId);
        for (const rl of msg.data.newRareLoots) {
          if (!rl || !rl.itemName || !rl.kind) continue;
          const added = this.store.addRareLootEntry({
            accountId,
            username: accRare?.username || '',
            charName: rt.charName || accRare?.charName || '',
            kind: String(rl.kind),
            itemName: String(rl.itemName),
            source: String(rl.source || ''),
            vnDate
          });
          if (added) {
            const srcTxt = rl.source ? ` [${rl.source}]` : '';
            this._log(accountId, `🎁${srcTxt} ${rl.kind}: ${rl.itemName}!`, 'success');
          }
        }
      }
      const accTel = this.store.getAccount(accountId);
      const { vnDate: vnDateTel } = getVnClock();
      if (accTel && accTel.dailyProgress?.farmDoneDate === vnDateTel && !accTel.autoConfig?.thapNeDon) {
        const inc = hasIncompleteServerConfirmedDaily(accTel, msg.data);
        if (inc.incomplete) {
          this.store.clearAccountFarmDone(accountId);
          this._log(accountId, `🔧 [${accTel.username}] Đồng bộ lại HĐ ngày từ server: còn [${inc.reasons.join(', ')}] (gỡ Xong ngày ảo)!`, 'warn');
        }
      }
      if (msg.data.sectShort || msg.data.sectName || msg.data.mainSkill) {
        const normSect = normalizeSectInfo({
          sectShort: msg.data.sectShort || '',
          sectName: msg.data.sectName || '',
          mainSkill: msg.data.mainSkill || ''
        });
        if (normSect.sectShort) rt.sectShort = normSect.sectShort;
        if (normSect.sectName) rt.sectName = normSect.sectName;
        if (normSect.mainSkill) rt.mainSkill = normSect.mainSkill;
        this.store.updateAccountSect(accountId, normSect);
      }
      if (typeof msg.data.smartTgdState === 'string' && msg.data.smartTgdState) {
        const stTgd = String(msg.data.smartTgdState);
        this.store.updateAccountSmartTgd(accountId, {
          tgdUntilMs: typeof msg.data.tgdUntilMs === 'number' ? msg.data.tgdUntilMs : null,
          smartTgdState: stTgd,
          smartTgdNote: String(msg.data.smartTgdNote || ''),
          deferredUntilMs: (stTgd === 'ACTIVE' || stTgd === 'BUY_NOW') ? 0 : null
        });
      }
      this._flushRunMeter(accountId, rt, vnDateTel, false);
      if (accTel && typeof msg.data.inGameAutoTgd === 'boolean' && !accTel.autoConfig?.theGiaoDichPendingPush) {
        this.store.syncInGameAutoTgd(accountId, msg.data.inGameAutoTgd);
      }
      this._updateTowerSpeedTracker(accountId, rt, msg.data);
    }
    this._emitState();
  }

  _updateTowerSpeedTracker(accountId, rt, tel) {
    if (!rt || !tel || typeof tel !== 'object') return;
    const { vnDate } = getVnClock();
    const now = Date.now();
    if (rt.towerTrackDate && rt.towerTrackDate !== vnDate) {
      rt.towerLatestFloor = -1;
      rt.towerMeasureStartAt = 0;
      rt.towerMeasureStartFloor = -1;
      rt.towerLiveFpm = -1;
      rt.towerSampleReady = false;
      rt.lastTowerMetricPersistAt = 0;
    }
    rt.towerTrackDate = vnDate;

    const serverConfirmed = tel.towerServerConfirmed === true;
    const towerMax = (typeof tel.towerMax === 'number' && Number.isFinite(tel.towerMax) && tel.towerMax > 0)
      ? Math.floor(tel.towerMax)
      : 1000;
    const rawToday = (typeof tel.towerToday === 'number' && Number.isFinite(tel.towerToday) && tel.towerToday >= 0)
      ? Math.min(towerMax, Math.floor(tel.towerToday))
      : -1;
    const rawAbs = (typeof tel.towerFloor === 'number' && Number.isFinite(tel.towerFloor) && tel.towerFloor > 0)
      ? Math.floor(tel.towerFloor)
      : -1;
    if (rawAbs > 0) {
      rt.towerAbsFloor = rawAbs;
    }

    const acc = this.store.getAccount(accountId);
    // Tự chữa cờ sai đã lưu trước đó nếu server xác nhận hôm nay chưa đủ tầng
    if (serverConfirmed && rawToday >= 0 && rawToday < towerMax) {
      if (acc?.dailyProgress?.towerDoneDate === vnDate || (acc?.dailyProgress?.towerFloorToday || 0) >= towerMax) {
        this.store.clearAccountTowerDone(accountId, { floorToday: rawToday, absFloor: rawAbs > 0 ? rawAbs : null });
        this._log(accountId, `🔧 [${acc.username}] Đồng bộ lại bộ đếm Tháp từ server: ${rawToday}/${towerMax} tầng (gỡ trạng thái xong ảo)!`, 'warn');
      }
    }

    const isTrulyDone = serverConfirmed
      ? (rawToday >= towerMax)
      : (tel.towerDone === true || (rawToday >= 0 && rawToday >= towerMax));

    if (isTrulyDone) {
      rt.towerLatestFloor = towerMax;
      this.store.updateAccountTowerMetrics(accountId, {
        floorToday: towerMax,
        absFloor: rawAbs > 0 ? rawAbs : null,
        nowMs: now
      });
      this.store.markAccountTowerDone(accountId, vnDate);
      return;
    }

    if (rawToday >= 0) {
      rt.towerLatestFloor = rawToday;
      if (!tel.inTower && acc && acc.dailyProgress?.towerFloorToday !== rawToday &&
          (!rt.lastTowerMetricPersistAt || (now - rt.lastTowerMetricPersistAt) >= 30_000)) {
        rt.lastTowerMetricPersistAt = now;
        this.store.updateAccountTowerMetrics(accountId, {
          floorToday: rawToday,
          absFloor: rawAbs > 0 ? rawAbs : null,
          nowMs: now
        });
      }
    }

    if (!tel.inTower || rawToday < 0) return;

    if (!rt.towerMeasureStartAt || rawToday < rt.towerMeasureStartFloor) {
      rt.towerMeasureStartAt = now;
      rt.towerMeasureStartFloor = rawToday;
      rt.towerLiveFpm = -1;
      rt.towerSampleReady = false;
      this.store.updateAccountTowerMetrics(accountId, {
        floorToday: rawToday,
        absFloor: rawAbs > 0 ? rawAbs : null,
        nowMs: now
      });
      return;
    }

    const elapsedMs = now - rt.towerMeasureStartAt;
    if (elapsedMs >= TOWER_SAMPLE_MS) {
      const gained = Math.max(0, rawToday - Math.max(0, rt.towerMeasureStartFloor));
      const fpm = Math.min(120, Math.round((gained / (elapsedMs / 60_000)) * 100) / 100);
      rt.towerLiveFpm = fpm;
      rt.towerSampleReady = true;
      if (!rt.lastTowerMetricPersistAt || (now - rt.lastTowerMetricPersistAt) >= 60_000) {
        rt.lastTowerMetricPersistAt = now;
        this.store.updateAccountTowerMetrics(accountId, {
          speedFpm: fpm,
          speedDate: vnDate,
          floorToday: rawToday,
          absFloor: rawAbs > 0 ? rawAbs : null,
          nowMs: now
        });
      }
    } else if (!rt.lastTowerMetricPersistAt || (now - rt.lastTowerMetricPersistAt) >= 60_000) {
      rt.lastTowerMetricPersistAt = now;
      this.store.updateAccountTowerMetrics(accountId, {
        floorToday: rawToday,
        absFloor: rawAbs > 0 ? rawAbs : null,
        nowMs: now
      });
    }
  }

  _recordBossKillDuration(accountId, slotId, rt, vnDate) {
    const normSlot = normalizeSlotId(slotId || '');
    if (!normSlot) return;
    if (this._bossKillStats.date !== vnDate) {
      this._bossKillStats.date = vnDate;
      this._bossKillStats.todayDurationsSec = [];
      this._bossKillStats.slotId = '';
      this._bossKillStats.slotDurationsSec = [];
    }
    if (this._bossKillStats.slotId !== normSlot) {
      this._bossKillStats.slotId = normSlot;
      this._bossKillStats.slotDurationsSec = [];
    }
    if (rt && rt.bossSlotTimedId === normSlot) return;
    if (rt) rt.bossSlotTimedId = normSlot;
    const baseAt = (rt && rt.bossSlotStartedAt > 0) ? rt.bossSlotStartedAt : ((rt && rt.startedAt > 0) ? rt.startedAt : 0);
    if (!baseAt) return;
    const durSec = Math.max(1, Math.min(1800, Math.round((Date.now() - baseAt) / 1000)));
    this.store.recordAccountBossDuration(accountId, durSec);
    this._bossKillStats.slotDurationsSec.push(durSec);
    if (this._bossKillStats.slotDurationsSec.length > 500) this._bossKillStats.slotDurationsSec.shift();
    this._bossKillStats.todayDurationsSec.push(durSec);
    if (this._bossKillStats.todayDurationsSec.length > 500) this._bossKillStats.todayDurationsSec.shift();
  }

  _flushRunMeter(accountId, rt, vnDate, forcePersist = false) {
    if (!rt) return;
    const now = Date.now();
    if (!['RUNNING', 'TRANSFERRING'].includes(rt.status)) {
      rt.lastRunMeterAt = 0;
      return;
    }
    if (!rt.lastRunMeterAt) {
      rt.lastRunMeterAt = rt.startedAt > 0 ? Math.max(rt.startedAt, now - 60_000) : now;
      return;
    }
    const elapsedSec = Math.floor((now - rt.lastRunMeterAt) / 1000);
    if (elapsedSec <= 0) return;
    if (!forcePersist && elapsedSec < 60) return;
    rt.lastRunMeterAt = now;
    this.store.addAccountRunSeconds(accountId, Math.min(3600, elapsedSec), vnDate, { persist: forcePersist || elapsedSec >= 120 });
  }

  _nextNoonVnMs(nowMs = Date.now()) {
    const v = new Date(nowMs + 7 * 3600_000);
    // 12:00 GMT+7 == 05:00 UTC of that VN calendar date
    let noonUtc = Date.UTC(v.getUTCFullYear(), v.getUTCMonth(), v.getUTCDate(), 5, 0, 0, 0);
    if (nowMs >= noonUtc) noonUtc += 86_400_000;
    return noonUtc;
  }

  _triggerImmediateSchedulerStep() {
    if (!this.schedulerRunning || this._bossStepDebounceTimer) return;
    this._bossStepDebounceTimer = setTimeout(() => {
      this._bossStepDebounceTimer = null;
      if (this.schedulerRunning && !this._watchdogBusy) {
        this._runSchedulerStep().catch(() => {});
      }
    }, 300);
  }

  async _pollWorker(accountId) {
    const acc = this.store.getAccount(accountId);
    const rt = this._getRuntime(accountId);
    if (!acc || !rt.page || !['LOGGING_IN', 'RUNNING'].includes(rt.status)) return;
    if (rt._polling) return;
    rt._polling = true;

    try {
      const probe = await rt.page.evaluate(buildLoginAndProbeScript({
        username: acc.username,
        password: acc.password,
        charName: acc.charName,
        preferredServer: acc.autoConfig?.preferredServer || ''
      }), true, 10000);
      if (!probe || typeof probe !== 'object') return;
      if (rt.status === 'PAUSED_VISIBLE' || rt.status === 'STOPPED') return;

      rt.lastSeenAt = Date.now();
      rt.evalFailStreak = 0;
      rt.phase = probe.phase || rt.phase;
      if (probe.phase !== 'IN_GAME' && probe.action) {
        rt.actionStatus = probe.action;
      }
      if (probe.phase !== 'IP_FULL') {
        rt.ipFullStreak = 0;
      }
      if (probe.phase === 'KICK_RECOVERING') {
        rt.kickRecoverStreak = (rt.kickRecoverStreak || 0) + 1;
        if (rt.kickRecoverStreak >= 6) {
          rt.actionStatus = 'Tranh phiên (#ssHere · thiết bị/cửa sổ khác đang mở acc này)';
          const lastKa = this._lastKickAlertAt.get(accountId) || 0;
          if (Date.now() - lastKa >= 60_000) {
            this._lastKickAlertAt.set(accountId, Date.now());
            this._log(accountId, `⚠️ [${acc.username}] Liên tục bị tranh phiên (#ssHere > 15s) — kiểm tra app điện thoại hoặc tab khác đang đăng nhập acc này!`, 'warn');
          }
        }
      } else {
        rt.kickRecoverStreak = 0;
      }
      if (probe.loginError) {
        rt.error = probe.loginError;
      } else if (probe.phase !== 'IP_FULL' && rt.error) {
        rt.error = '';
      }
      if (probe.charName) {
        this._onCharNameDetected(accountId, probe.charName);
      }
      if (typeof probe.gold === 'number' && probe.gold > 0) rt.gold = probe.gold;
      if (typeof probe.knb === 'number' && probe.knb >= 0) rt.knb = probe.knb;
      if (probe.mapName) rt.mapName = probe.mapName;

      if (probe.phase === 'IN_GAME') {
        rt.status = 'RUNNING';
        rt.loadingSince = null;
        rt.retryingSince = null;
        rt.evalFailStreak = 0;
        if (!rt.lastTelemetryAt) rt.lastTelemetryAt = Date.now();
        if (!probe.loginError) rt.error = '';

        if (acc.role === 'MAIN' && !acc.charName && !rt.charName) {
          const scanRes = await rt.page.evaluate(buildScanCharNameScript(), true, 12000).catch(() => null);
          if (scanRes?.charName) {
            this._onCharNameDetected(accountId, scanRes.charName);
          }
        }

        // Inject or push AutoPilot core
        const verOk = probe.autoState !== null && probe.autoState !== undefined;
        if (!rt.autoInstalled || !verOk) {
          const autoScript = buildAutoPilotInjectScript({
            tabIndex: rt.tabIndex,
            autoConfig: acc.autoConfig,
            touchMs: 0,
            immediate: true
          });
          await rt.page.evaluate(autoScript, false, 15000);
          rt.autoInstalled = true;
          rt.lastAutoPushAt = Date.now();
          this._log(accountId, `Đã nạp lõi AutoPilot (${SCRIPT_VER})`);
        } else if (Date.now() - rt.lastAutoPushAt > 45000) {
          await rt.page.evaluate(buildPushAutoConfigScript({ autoConfig: acc.autoConfig, immediate: false }), false, 10000).catch(() => {});
          rt.lastAutoPushAt = Date.now();
        }

        // Non-blocking Clone -> Main mail transfer so one long mail scan never stalls watchdog polling for all other tabs
        const canSendPeriodic = acc.role === 'CLONE' || (acc.role === 'MAIN' && Boolean(this._resolveTargetMainCharName(acc)));
        if (
          canSendPeriodic &&
          acc.transferConfig?.enabled &&
          !rt.transferInProgress &&
          rt.startedAt &&
          Date.now() - rt.startedAt >= 30_000
        ) {
          const intervalMs = Math.max(10, Number(acc.transferConfig.intervalMinutes) || 60) * 60_000;
          const due = !rt.lastTransferAt || (Date.now() - rt.lastTransferAt >= intervalMs);
          if (due) {
            this.runTransferForAccount(accountId).catch(() => {});
          }
        }
      } else {
        if (rt.status === 'RUNNING') {
          rt.status = 'LOGGING_IN';
          rt.autoInstalled = false;
        }
        if (probe.phase === 'IP_FULL') {
          const curGroupId = rt.effectiveProxyGroupId || acc.proxyGroupId || 'direct';
          const isManagedTunnel = curGroupId.startsWith('auto-warp-') || Boolean(this.autoWarp.getCustomTunnelInfo(curGroupId));
          const confirmedInGameCount = this.getRunningAccountsList().filter((a) => {
            if (a.id === accountId) return false;
            const oRt = this.workers.get(a.id);
            const oGroup = oRt?.effectiveProxyGroupId || a.proxyGroupId || 'direct';
            return oGroup === curGroupId && oRt && ['RUNNING', 'TRANSFERRING'].includes(oRt.status);
          }).length;
          if (isManagedTunnel) {
            this.autoWarp.reportIpFull(curGroupId, confirmedInGameCount);
            await this.stopAccount(accountId, { gracefulLogout: false }).catch(() => {});
            this._log(accountId, `🔄 [${acc.username}] Thoát khỏi ${curGroupId} bị đầy IP (ip_du) → chuyển sang IP Gốc / luân phiên an toàn`, 'warn');
            if (this.schedulerRunning) {
              this._runSchedulerStep().catch(() => {});
            }
            return;
          }
          rt.ipFullStreak = (rt.ipFullStreak || 0) + 1;
          rt.error = probe.loginError || `IP đã đủ 8 tài khoản đang chơi (ip_du · PC đang ${confirmedInGameCount})`;
          if (rt.ipFullStreak >= 2 && this.schedulerRunning && !rt.finishingOut) {
            const topoIp = this._getEffectiveTopology();
            const curGroupObj = topoIp.proxyGroups.find((g) => g.id === curGroupId);
            const maxCap = Math.max(1, Math.min(8, Number(curGroupObj?.maxOnline) || 8));
            const sharedMsg = confirmedInGameCount < maxCap
              ? `⚠️ [${acc.username}] Nhóm "${curGroupObj?.name || curGroupId}" mới có ${confirmedInGameCount}/${maxCap} acc trên PC nhưng server báo IP đủ 8 (ip_du) — có thiết bị/app khác dùng chung IP hoặc phiên cũ chưa thoát. Tạm nghỉ 90s giải phóng RAM!`
              : `⚠️ [${acc.username}] Nhóm "${curGroupObj?.name || curGroupId}" đã đủ ${confirmedInGameCount}/${maxCap} acc online (ip_du) → tạm chờ 90s!`;
            if (curGroupId === 'direct' && confirmedInGameCount > 0 && confirmedInGameCount < maxCap) {
              this._sharedDirectCapHint = {
                cap: Math.max(1, confirmedInGameCount),
                expiresAt: Date.now() + 10 * 60_000
              };
            }
            this._ipCooldownUntil.set(accountId, Date.now() + 90_000);
            const waitErr = `Tạm chờ 90s do IP đủ 8 phiên (PC: ${confirmedInGameCount}/${maxCap})`;
            this._log(accountId, sharedMsg, 'warn');
            await this.stopAccount(accountId, { gracefulLogout: false }).catch(() => {});
            rt.status = 'ERROR';
            rt.error = waitErr;
            this._emitState();
            this._runSchedulerStep().catch(() => {});
            return;
          }
        } else if (probe.phase === 'LOADING') {
          rt.retryingSince = null;
          if (!rt.loadingSince) rt.loadingSince = Date.now();
          if (
            Date.now() - rt.loadingSince >= 30_000 &&
            Date.now() - (rt.lastStuckReloadAt || 0) >= 30_000
          ) {
            rt.lastStuckReloadAt = Date.now();
            rt.loadingSince = Date.now();
            rt.autoInstalled = false;
            await rt.page.send('Page.reload', { ignoreCache: false }).catch(() => {});
            this._log(accountId, `🔄 [${acc.username}] Tab kẹt màn hình LOADING > 30s -> tự tải lại để khôi phục`, 'warn');
          }
        } else if (probe.phase === 'RETRYING') {
          rt.loadingSince = null;
          if (!rt.retryingSince) rt.retryingSince = Date.now();
          if (
            Date.now() - rt.retryingSince >= 20_000 &&
            Date.now() - (rt.lastStuckReloadAt || 0) >= 30_000
          ) {
            rt.lastStuckReloadAt = Date.now();
            rt.retryingSince = Date.now();
            rt.autoInstalled = false;
            await rt.page.send('Page.reload', { ignoreCache: false }).catch(() => {});
            this._log(accountId, `🔌 [${acc.username}] Mất kết nối máy chủ (#h5lost / #sfRe > 20s) -> tự tải lại cửa sổ acc`, 'warn');
          }
        } else {
          rt.loadingSince = null;
          rt.retryingSince = null;
        }
      }

      // Periodic memory metrics, GC & per-tab RAM guard (staggered per tab to avoid simultaneous GC freeze)
      const metrics = await rt.page.send('Performance.getMetrics', {}, 8000).catch(() => null);
      if (metrics?.metrics) {
        const heap = metrics.metrics.find((m) => m.name === 'JSHeapUsedSize');
        if (heap) rt.heapMb = Math.round((heap.value / (1024 * 1024)) * 10) / 10;
      }

      const settings = this.store.getSettings();
      const gcIntervalMs = 300_000 + ((Number(rt.tabIndex) || 0) % 8) * 15_000;
      if (Date.now() - (rt.lastGcAt || 0) >= gcIntervalMs) {
        await this.reclaimTabMemory(accountId, { level: 'moderate' }).catch(() => {});
      }

      const multiSessLocked = Boolean(
        rt.multiSessionAlertedAt && (Date.now() - rt.multiSessionAlertedAt) < 10 * 60_000
      );
      const heapLimit = Number(settings.tabHeapLimitMb || 140);
      const privLimit = Number(settings.tabPrivateLimitMb || 350);
      const instMem = (rt.browserPid && this._cachedPoolMem?.byRootPid)
        ? this._cachedPoolMem.byRootPid[String(rt.browserPid)]
        : null;
      const instMaxRendMb = Number(instMem?.maxRendMb || 0);
      if (instMaxRendMb > 0) rt.rendererPrivMb = instMaxRendMb;
      const activeBossWin = settings.bossHkSchedulerEnabled !== false &&
        getBossHkWindow(Date.now(), { prepMinutes: settings.bossHkPrepMinutes || 3, durationMinutes: BOSS_HK_DURATION_MIN }).active;
      const privExceeded = !activeBossWin && privLimit > 0 && instMaxRendMb > privLimit;
      let didReload = false;
      if (!multiSessLocked && ((heapLimit > 0 && rt.heapMb > heapLimit) || privExceeded)) {
        rt.overHeapStrikes = (rt.overHeapStrikes || 0) + 1;
        await this.reclaimTabMemory(accountId, { level: 'critical' });
        if (rt.overHeapStrikes >= 2 && ((heapLimit > 0 && rt.heapMb > heapLimit) || privExceeded)) {
          rt.lastReloadAt = Date.now();
          rt.overHeapStrikes = 0;
          await rt.page.evaluate("window.__pcQueryGame ? window.__pcQueryGame('luu', null, 3500) : null").catch(() => null);
          const snap = await rt.page.evaluate('window.__pcSnapshotStorage ? window.__pcSnapshotStorage() : null').catch(() => null);
          if (snap) this.store.saveSessionSnapshot(accountId, snap);
          rt.autoInstalled = false;
          await rt.page.send('Page.reload', { ignoreCache: false }).catch(() => {});
          didReload = true;
          const overWhy = privExceeded
            ? `Private RAM ${Math.round(instMaxRendMb)}MB > ${privLimit}MB`
            : `Heap ${rt.heapMb}MB > ${heapLimit}MB`;
          this._log(accountId, `⚠️ Tab vượt ngưỡng ${overWhy} -> đã lưu server & làm mới giải phóng RAM`, 'warn');
        }
      } else {
        rt.overHeapStrikes = 0;
      }

      const reloadIntervalMs = (settings.softReloadMinutes || 120) * 60_000;
      const wantsTower = accountWantsTower(acc);
      if (
        !didReload &&
        !multiSessLocked &&
        wantsTower &&
        probe.phase === 'IN_GAME' &&
        rt.startedAt &&
        Date.now() - rt.startedAt >= 30_000 &&
        rt.lastTelemetryAt > 0 &&
        Date.now() - rt.lastTelemetryAt >= 40_000 &&
        Date.now() - (rt.lastStuckReloadAt || 0) >= 40_000
      ) {
        rt.lastStuckReloadAt = Date.now();
        rt.lastTelemetryAt = Date.now();
        rt.lastReloadAt = Date.now();
        await rt.page.evaluate("window.__pcQueryGame ? window.__pcQueryGame('luu', null, 3000) : null").catch(() => null);
        const snapLag = await rt.page.evaluate('window.__pcSnapshotStorage ? window.__pcSnapshotStorage() : null').catch(() => null);
        if (snapLag) this.store.saveSessionSnapshot(accountId, snapLag);
        rt.autoInstalled = false;
        await rt.page.send('Page.reload', { ignoreCache: false }).catch(() => {});
        didReload = true;
        this._log(accountId, `🔄 [${acc.username}] Phát hiện lag/treo khi Leo Tháp (>40s không phản hồi) -> tự tải lại cửa sổ acc để vào lại Tháp!`, 'warn');
      }
      if (!didReload && !multiSessLocked && rt.lastReloadAt && Date.now() - rt.lastReloadAt >= reloadIntervalMs) {
        const f5Check = await rt.page.evaluate("window.__pcQueryGame ? window.__pcQueryGame('f5', null, 3500) : null").catch(() => null);
        if (f5Check && f5Check.ok === false) {
          this._log(accountId, `⏳ Hoãn làm mới RAM (${f5Check.why || 'đang bận'})`);
          rt.lastReloadAt = Date.now() - Math.max(0, reloadIntervalMs - 5 * 60_000);
        } else {
          rt.lastReloadAt = Date.now();
          rt.overHeapStrikes = 0;
          await rt.page.evaluate("window.__pcQueryGame ? window.__pcQueryGame('luu', null, 3500) : null").catch(() => null);
          const snap = await rt.page.evaluate('window.__pcSnapshotStorage ? window.__pcSnapshotStorage() : null').catch(() => null);
          if (snap) this.store.saveSessionSnapshot(accountId, snap);
          rt.autoInstalled = false;
          await rt.page.send('HeapProfiler.collectGarbage').catch(() => {});
          await rt.page.send('Page.reload', { ignoreCache: false }).catch(() => {});
          this._log(accountId, 'Soft-reload an toàn (đã lưu server) để giải phóng RAM');
        }
      }
    } catch (err) {
      if (rt.status !== 'PAUSED_VISIBLE' && rt.status !== 'STOPPED') {
        rt.evalFailStreak = (rt.evalFailStreak || 0) + 1;
        const msgStr = String(err.message || '');
        const isCdpBroken = /CDP not connected|Target closed|Session closed|WebSocket|connection closed/i.test(msgStr);
        // Only surface CDP timeout to UI after 2 consecutive strikes so single-tick GC jitter doesn't paint RUNNING tabs red
        if (isCdpBroken || rt.evalFailStreak >= 2) {
          rt.error = msgStr;
        }
        if ((isCdpBroken || rt.evalFailStreak >= 3) && !rt.cdpRecovering && !rt.manualPaused &&
            Date.now() - (rt.lastCdpRecoverAt || 0) >= 20_000) {
          rt.cdpRecovering = true;
          rt.lastCdpRecoverAt = Date.now();
          this._log(accountId, `⚠️ [${acc?.username || accountId}] Lỗi kết nối/treo tab (${msgStr}) -> tự khởi động lại cửa sổ acc để vào lại game!`, 'warn');
          setTimeout(async () => {
            try {
              if (rt.status !== 'PAUSED_VISIBLE' && !rt.manualPaused && !this.manualPausedIds.has(accountId)) {
                await this.stopAccount(accountId, { gracefulLogout: false }).catch(() => {});
                await new Promise((r) => setTimeout(r, 900));
                if (!rt.manualPaused && !this.manualPausedIds.has(accountId)) {
                  await this.startAccount(accountId, { bypassStagger: true }).catch(() => {});
                }
              }
            } finally {
              rt.cdpRecovering = false;
            }
          }, 250);
        } else if (rt.evalFailStreak === 2 && rt.page && Date.now() - (rt.lastStuckReloadAt || 0) >= 25_000) {
          rt.lastStuckReloadAt = Date.now();
          rt.autoInstalled = false;
          await rt.page.send('Page.reload', { ignoreCache: false }).catch(() => {});
          this._log(accountId, `🔄 [${acc?.username || accountId}] Tab lag phản hồi chậm (2 nhịp) -> tự tải lại cửa sổ acc`, 'warn');
        }
      }
    } finally {
      rt._polling = false;
    }
  }

  async runTransferForClone(cloneId) {
    return this.runTransferForAccount(cloneId);
  }

  async runTransferForAccount(accountId, options = {}) {
    const acc = this.store.getAccount(accountId);
    const rt = this._getRuntime(accountId);
    if (!acc || !rt.page || rt.status !== 'RUNNING') {
      return { ok: false, error: 'Tài khoản chưa sẵn sàng trong game' };
    }

    const smartTgdState = String(rt.telemetry?.smartTgdState || '');
    if (!options?.manual && acc.role !== 'MAIN' && acc.autoConfig?.theGiaoDich &&
        ['WAIT_NOON', 'HOLD_NEXT_CYCLE'].includes(smartTgdState)) {
      const skipMsg = rt.telemetry?.smartTgdNote || 'Thẻ GD thông minh đang giữ KNB sang lượt mới';
      this._log(accountId, `🛡️ [${acc.username}] ${skipMsg} — giữ KNB trên acc, chưa gửi Thư.`, 'info');
      rt.lastTransferAt = Date.now();
      return { ok: true, skipped: true, reason: skipMsg, sentKnb: 0, sentItems: 0 };
    }

    if (rt.transferInProgress) {
      return { ok: false, error: 'Đang thực hiện dồn thư trên tab này...' };
    }

    const isMain = acc.role === 'MAIN';
    const targetChar = this._resolveTargetMainCharName(acc);
    if (!isMain && !targetChar) {
      return { ok: false, error: 'Chưa xác định được tên nhân vật Chính (Main) nhận Thư' };
    }

    rt.transferInProgress = true;
    rt.status = 'TRANSFERRING';
    this._emitState();
    try {
      let claimed = 0;
      if (isMain) {
        try {
          const claimRes = await rt.page.evaluate(buildMainClaimMailScript(), true, 35000);
          claimed = Number(claimRes?.claimed || 0);
          if (claimed > 0) {
            this._log(accountId, `📬 Nick Chính đã nhận ${claimed} thư tài nguyên từ Clone!`, 'success');
          }
        } catch {}
        await new Promise((r) => setTimeout(r, 800));
        if (!targetChar) {
          rt.lastTransferAt = Date.now();
          return {
            ok: true,
            claimed,
            sentKnb: 0,
            sentItems: 0,
            note: 'Main chỉ nhận thư (chưa điền tên nhân vật gửi đi)'
          };
        }
      }

      let totalKnb = 0;
      let totalItems = 0;
      let batches = 0;
      let lastRes = null;
      const intervalMs = Math.max(10, Number(acc.transferConfig?.intervalMinutes) || 60) * 60_000;
      // Up to 5 batches per cycle (50 items max/cycle so tab isn't stuck long)
      while (batches < 5) {
        const res = await rt.page.evaluate(buildCloneSendMailScript({
          targetMainCharName: targetChar,
          keepKnb: acc.transferConfig?.keepKnb ?? 0,
          sendKnbThreshold: acc.transferConfig?.sendKnbThreshold ?? 1000,
          categories: acc.transferConfig?.categories,
          note: `PC Funnel - ${acc.username}`
        }), true, 45000);
        lastRes = res;
        if (!res || !res.ok || res.skipped) break;
        if (typeof res.knbAfter === 'number' && res.knbAfter >= 0) {
          rt.knb = res.knbAfter;
        }
        totalKnb += Number(res.sentKnb || 0);
        totalItems += Number(res.sentItems || 0);
        batches++;
        if (res.sentItems < 10) break;
        await new Promise((r) => setTimeout(r, 800));
      }

      if (lastRes && !lastRes.ok && totalKnb === 0 && totalItems === 0) {
        // Back off 5 minutes on real send failure instead of spamming or recording phantom stats
        rt.lastTransferAt = Date.now() - Math.max(0, intervalMs - 300_000);
        this._log(accountId, `⚠️ Dồn Thư thất bại: ${lastRes.error || 'không rõ nguyên nhân'}`, 'warn');
        return { ok: false, error: lastRes.error || 'Gửi thư thất bại' };
      }

      rt.lastTransferAt = Date.now();
      if (totalKnb > 0 || totalItems > 0) {
        this.store.recordTransferStats(accountId, { knb: totalKnb, items: totalItems });
        if (isMain) {
          this._log(accountId, `📦 Nick Chính đã dồn Thư đi [${targetChar}]: ${totalKnb.toLocaleString('vi-VN')} KNB không khóa + ${totalItems} vật phẩm`, 'success');
        } else {
          this._log(accountId, `📦 Đã gửi Thư về [${targetChar}]: ${totalKnb.toLocaleString('vi-VN')} KNB không khóa + ${totalItems} vật phẩm`, 'success');
          const hasRunningMain = this.store.listAccounts().some((a) => {
            if (a.role !== 'MAIN') return false;
            const mRt = this.workers.get(a.id);
            return Boolean(mRt && mRt.page && mRt.status === 'RUNNING');
          });
          if (hasRunningMain) {
            await this.claimAllOnMains();
          } else {
            this.pendingMainMailSweep = true;
          }
        }
      } else {
        this._log(accountId, 'Kiểm tra dồn tài nguyên: chưa đủ ngưỡng KNB không khóa / không có đồ cần gửi');
      }
      return { ok: true, claimed, sentKnb: totalKnb, sentItems: totalItems };
    } finally {
      rt.transferInProgress = false;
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
        const res = await rt.page.evaluate(buildMainClaimMailScript(), true, 35000);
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
    if (!acc || !rt) return;
    if (rt.status === 'PAUSED_VISIBLE' && rt.visibleHandle) {
      await rt.visibleHandle.evaluate(
        buildPushAutoConfigScript({
          autoConfig: { ...(acc.autoConfig || {}), treoMayToiManHinh: false },
          immediate: true
        })
      );
      this._log(accountId, 'Đã cập nhật cấu hình Auto tức thì vào cửa sổ Xem');
      return;
    }
    if (!rt.page || rt.status !== 'RUNNING') return;
    await rt.page.evaluate(buildPushAutoConfigScript({ autoConfig: acc.autoConfig, immediate: true }), false);
    this._log(accountId, 'Đã cập nhật cấu hình Auto tức thì');
  }

  /**
   * Starts Shift Scheduler across all Proxy Groups (enforcing <= 8 acc/IP automatically).
   */
  async startAllWithShiftPlan() {
    this.manualPausedIds.clear();
    for (const rt of this.workers.values()) {
      rt.manualPaused = false;
    }
    this.schedulerRunning = true;
    await this.socksBridge.syncAll(this.store.listProxyGroups()).catch(() => {});
    this._ensureLoops();
    this._ensureAutoWarpAsync();
    const settings = this.store.getSettings();
    if (settings.schedulerMode === 'FIXED_SHIFT') {
      const topo = this._getEffectiveTopology();
      const plan = buildShiftPlan(
        topo.accounts,
        topo.proxyGroups,
        this._getEffectiveSettings(settings)
      );

      for (const [groupId, gp] of plan.entries()) {
        if (gp.shifts.length === 0) continue;
        if (!this.shiftState.has(groupId)) {
          this.shiftState.set(groupId, { currentShiftIdx: 0, startedAt: Date.now() });
        }
        const st = this.shiftState.get(groupId);
        const activeShift = gp.shifts[st.currentShiftIdx % gp.shifts.length] || [];
        const mainsFirst = activeShift.filter((a) => a.role === 'MAIN');
        const clonesAfter = activeShift.filter((a) => a.role !== 'MAIN');
        for (const acc of mainsFirst) {
          this.startAccount(acc.id, { bypassStagger: true }).catch(() => {});
        }
        for (const acc of clonesAfter) {
          this.startAccount(acc.id).catch(() => {});
        }
      }
      this._log(null, 'Đã khởi động điều phối Xoay Ca cố định (giới hạn an toàn <= 8 acc/IP)');
      this._emitState();
      return;
    }

    await this._runSchedulerStep().catch(() => {});
    const modeLabel = settings.schedulerMode === 'KEEP_ALL_RUNNING'
      ? 'Đã khởi động điều phối Duy trì chạy tất cả các acc (tôn trọng <= X acc/IP & ngưỡng máy)'
      : 'Đã khởi động điều phối Cuốn Chiếu + Boss HK (giới hạn an toàn <= 8 acc/IP)';
    this._log(null, modeLabel);
    this._emitState();
  }

  async rotateProxyGroupShift(groupId) {
    const topo = this._getEffectiveTopology();
    const plan = buildShiftPlan(
      topo.accounts,
      topo.proxyGroups,
      this._getEffectiveSettings(this.store.getSettings())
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
      if (this.manualPausedIds.has(acc.id)) continue;
      const rt = this.workers.get(acc.id);
      if (!rt || rt.status === 'STOPPED' || rt.status === 'ERROR') {
        this.startAccount(acc.id).catch(() => {});
      }
    }
    this._emitState();
  }

  async stopAll() {
    this.schedulerRunning = false;
    this._launchGen++;
    this._loginQueuesByGroup.clear();
    this._ipCooldownUntil.clear();
    this._sharedDirectCapHint = null;
    const running = [...this.workers.keys()];
    await Promise.all(running.map((id) => this.stopAccount(id, { gracefulLogout: false })));
    for (const proc of [...this._visibleProcs]) {
      try {
        if (proc && proc.exitCode === null && proc.pid) {
          if (process.platform === 'win32') {
            await new Promise((r) => execFile('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { windowsHide: true }, () => r()));
          } else {
            try { proc.kill('SIGKILL'); } catch {}
          }
        }
      } catch {}
    }
    this._visibleProcs.clear();
    await this.pool.shutdownAll();
    await this.autoWarp.stopAll().catch(() => {});
    await this.socksBridge.stopAll().catch(() => {});
    this._emitState();
  }

  _ensureLoops() {
    if (!this._tickTimer) {
      this._tickTimer = setInterval(() => {
        this._runWatchdogCycle().catch(() => {});
      }, 2500);
    }
    if (!this._snapshotTimer) {
      this._snapshotTimer = setInterval(() => {
        this._saveAllSnapshots().catch(() => {});
      }, 60_000);
    }
    if (!this._memTimer) {
      this._memTimer = setInterval(() => {
        this.pool.getPoolMemoryStats(false).then((m) => {
          this._cachedPoolMem = m;
          this._emitState();
        }).catch(() => {});
      }, 12_000);
    }
  }

  async _runWatchdogCycle() {
    if (this._watchdogBusy) return;
    this._watchdogBusy = true;
    try {
      const runningIds = [];
      for (const [id, rt] of this.workers.entries()) {
        if (['LOGGING_IN', 'RUNNING'].includes(rt.status)) runningIds.push(id);
      }
      // Race poll batch against a 3.5s soft cap; slow tabs stay protected by per-worker rt._polling lock without stalling logins/scheduler
      await Promise.race([
        Promise.allSettled(runningIds.map((id) => this._pollWorker(id))),
        new Promise((r) => setTimeout(r, 3500))
      ]);

      if (this.schedulerRunning) {
        const hasManaged = this.autoWarp.getActiveProxyGroups().length > 0 || this.autoWarp.customTunnels.size > 0;
        if (hasManaged && Date.now() - this._lastWarpHealthCheckAt >= 60_000) {
          this._lastWarpHealthCheckAt = Date.now();
          this.autoWarp.checkHealthAndRecover().catch(() => {});
          if (this.autoWarp.maybeProbeExpandCaps()) {
            this._runSchedulerStep().catch(() => {});
          }
        }
        await this._runSchedulerStep().catch(() => {});
      }

      if (runningIds.length > 0) {
        this._emitState();
      }
    } finally {
      this._watchdogBusy = false;
    }
  }

  _getPausedIdsSet() {
    const paused = new Set();
    for (const [id, rt] of this.workers.entries()) {
      if (rt?.status === 'PAUSED_VISIBLE') paused.add(id);
    }
    return paused;
  }

  _getManualPausedIdsSet() {
    const res = new Set(this.manualPausedIds);
    for (const [id, rt] of this.workers.entries()) {
      if (rt?.manualPaused) res.add(id);
    }
    return res;
  }

  _hasClearedBossSlot(acc, rt, bossWin, vnDate) {
    const targetSlotId = normalizeSlotId(bossWin?.slotId || '');
    if (!targetSlotId) return false;
    const persistedMatch =
      acc.dailyProgress?.bossHkKillsDate === vnDate &&
      (acc.dailyProgress.bossHkSlotsDone || []).some((s) => normalizeSlotId(s) === targetSlotId);
    const liveMatch = normalizeSlotId(rt?.telemetry?.bossHkClearedSlot || '') === targetSlotId;
    return persistedMatch || liveMatch;
  }

  _checkVnMidnightRollover(vnDate = '') {
    const d = String(vnDate || getVnClock().vnDate);
    if (!this.store.rolloverDailyStatsIfNeeded(d)) return false;
    this._recordedMissSlotIds.clear();
    this._bossTimedOutIds.clear();
    this._bossTimedOutSlotId = '';
    this._completedBossSlotId = '';
    this._bossKillStats = { date: d, todayDurationsSec: [] };
    this._towerSlowCooldownUntil.clear();
    for (const rt of this.workers.values()) {
      if (rt) {
        rt.towerTrackDate = d;
        rt.towerLatestFloor = -1;
        rt.towerBaseFloor = -1;
      }
    }
    this._log(null, `🌅 Sang ngày mới (${d} · 00:00 VN) — Đã tự động reset toàn bộ thống kê ngày, KNB dồn ngày & Boss HK!`, 'success');
    this._emitState();
    return true;
  }

  async _runSchedulerStep() {
    const vnClock = getVnClock();
    this._checkVnMidnightRollover(vnClock.vnDate);
    const rawSettings = this.store.getSettings();
    this._ensureAutoWarpAsync();
    const topo = this._getEffectiveTopology();
    const accounts = topo.accounts;
    const proxyGroups = topo.proxyGroups;
    const settings = this._getEffectiveSettings(rawSettings);
    const bossWin = settings.bossHkSchedulerEnabled !== false
      ? getBossHkWindow(Date.now(), { prepMinutes: settings.bossHkPrepMinutes || 3, durationMinutes: BOSS_HK_DURATION_MIN })
      : { active: false, phase: 'IDLE', slotId: '' };

    if (!bossWin.active && this._completedBossSlotId) {
      this._completedBossSlotId = '';
    }

    const useBossWindow = bossWin.active && this._completedBossSlotId !== bossWin.slotId;

    // Branch 1: Boss Hoàng Kim Preemption (30m relay, Auto Party Farm, Methods A & B)
    if (useBossWindow) {
      if (this._bossTimedOutSlotId !== bossWin.slotId) {
        this._bossTimedOutSlotId = bossWin.slotId;
        this._bossTimedOutIds.clear();
      }
      let pausedIds = this._getPausedIdsSet();
      const manualPausedIds = this._getManualPausedIdsSet();
      let activeNonPaused = this.getRunningAccountsList().filter((a) => !pausedIds.has(a.id));
      let wavePlan = selectBossHkWavePlan({
        accounts,
        runningAccounts: activeNonPaused,
        pausedIds,
        manualPausedIds,
        timedOutIds: this._bossTimedOutIds,
        proxyGroups,
        settings,
        bossWindow: bossWin,
        vnDate: vnClock.vnDate
      });

      if (wavePlan.totalEnabled > 0 && wavePlan.pendingCount === 0) {
        this._completedBossSlotId = bossWin.slotId;
        this._log(
          null,
          `🏆 Hoàn thành Boss HK ${bossWin.label} cho 100% tài khoản (${wavePlan.doneCount}/${wavePlan.totalEnabled}) sớm → chuyển ngay sang quét nhật ký & chạy lại!`
        );
      } else {
        if (this._lastBossSlotId !== bossWin.slotId || this._lastBossMode !== wavePlan.effectiveMode) {
          this._lastBossSlotId = bossWin.slotId;
          this._lastBossMode = wavePlan.effectiveMode;
          const modeDesc = wavePlan.effectiveMode === 'ALL_GROUPS_BURST'
            ? 'Phương án B: Bung đa Proxy'
            : 'Phương án A: Tiếp sức từng đợt 1 IP';
          this._log(
            null,
            `👹 Khung giờ Boss Hoàng Kim ${bossWin.label} (30p · Luyện công tổ đội · ${modeDesc}) — ${wavePlan.doneCount}/${wavePlan.totalEnabled} acc đã xong`
          );
        }

        const maxFightMin = Math.max(0, Number(settings.bossHkMaxFightMinutes ?? 0));
        const maxFightMs = maxFightMin * 60_000;
        const stopTargetIds = new Set(wavePlan.toStop.map((a) => a.id));
        const hasOfflineWaiting = (wavePlan.pendingQueueIds?.length || 0) > 0;

        for (const acc of activeNonPaused) {
          const rt = this._getRuntime(acc.id);
          if (rt.bossSlotTrackedId !== bossWin.slotId) {
            rt.bossSlotTrackedId = bossWin.slotId;
            rt.bossSlotStartedAt = 0;
          }
          if (bossWin.phase === 'FIGHT' && rt.status === 'RUNNING' && !rt.bossSlotStartedAt) {
            rt.bossSlotStartedAt = Date.now();
          }
          if (rt.finishingOut || rt.status !== 'RUNNING') continue;

          const clearedByTelemetryOrDb = this._hasClearedBossSlot(acc, rt, bossWin, vnClock.vnDate);
          if (clearedByTelemetryOrDb) {
            this.store.markAccountBossSlotDone(acc.id, bossWin.slotId, vnClock.vnDate);
            this._recordBossKillDuration(acc.id, bossWin.slotId, rt, vnClock.vnDate);
          }
          const timedOutFight =
            maxFightMin > 0 &&
            hasOfflineWaiting &&
            bossWin.phase === 'FIGHT' &&
            wavePlan.pendingCount > 0 &&
            rt.bossSlotStartedAt > 0 &&
            (Date.now() - rt.bossSlotStartedAt) >= maxFightMs;
          if (timedOutFight) {
            this._bossTimedOutIds.add(acc.id);
          }
          const clearedNow = clearedByTelemetryOrDb || timedOutFight || stopTargetIds.has(acc.id);

          // Trong 30p Boss HK: chỉ out nhường slot khi thực sự còn acc đợi ngoài hàng chờ (pendingQueueIds > 0)
          if (clearedNow && hasOfflineWaiting) {
            rt.finishingOut = true;
            await this.stopAccount(acc.id, { gracefulLogout: true, allowUyThac: false }).catch(() => {});
            this._log(
              acc.id,
              timedOutFight && !clearedByTelemetryOrDb
                ? `⏱ [${acc.username}] Đánh Boss HK ${bossWin.label} quá ${maxFightMin}p → tạm đẩy cuối hàng chờ nhường slot!`
                : `👹 [${acc.username}] Đã hạ Boss HK ${bossWin.label} → out ngay nhường slot (${wavePlan.doneCount}/${wavePlan.totalEnabled})!`
            );
          }
        }

        // Recompute plan after stops so freed slots are immediately filled
        const topoAfterStop = this._getEffectiveTopology();
        pausedIds = this._getPausedIdsSet();
        activeNonPaused = this.getRunningAccountsList().filter((a) => !pausedIds.has(a.id));
        wavePlan = selectBossHkWavePlan({
          accounts: topoAfterStop.accounts,
          runningAccounts: activeNonPaused,
          pausedIds,
          manualPausedIds: this._getManualPausedIdsSet(),
          timedOutIds: this._bossTimedOutIds,
          proxyGroups: topoAfterStop.proxyGroups,
          settings: this._getEffectiveSettings(rawSettings),
          bossWindow: bossWin,
          vnDate: vnClock.vnDate
        });

        for (const acc of wavePlan.toStart) {
          this.startAccount(acc.id, { maxTabsOverride: wavePlan.globalBossCap }).catch(() => {});
        }
        return;
      }
    }

    // Branch 2: Normal Hours (outside Boss HK window or finished 100% early)
    for (const slotMin of BOSS_HK_SLOTS_MIN) {
      if (vnClock.curMin >= slotMin + BOSS_HK_DURATION_MIN) {
        const pastSlotId = `${vnClock.vnDate}_${slotMin}`;
        if (!this._recordedMissSlotIds.has(pastSlotId)) {
          this._recordedMissSlotIds.add(pastSlotId);
          this._recordMissedBossSlots(pastSlotId, vnClock, accounts, effProxyGroups, settings);
        }
      }
    }

    const justExitedBoss = Boolean(this._lastBossSlotId);
    if (justExitedBoss) {
      this._lastBossSlotId = '';
      this._lastBossMode = '';
      this._bossTimedOutIds.clear();
      this._bossTimedOutSlotId = '';
      this._log(null, '✅ Kết thúc khung giờ Boss HK → quét lại nhật ký ngày, mở lại acc Giữ chạy & các acc chưa xong việc ngày');
      if (settings.schedulerMode === 'DYNAMIC_QUEUE' || (settings.schedulerMode === 'FIXED_SHIFT' && settings.smartScale8to16)) {
        const pausedNow = this._getPausedIdsSet();
        const latestNow = this.store.listAccounts();
        for (const acc of latestNow) {
          if (pausedNow.has(acc.id)) continue;
          const rt = this.workers.get(acc.id);
          if (!rt || !['STARTING', 'LOGGING_IN', 'RUNNING'].includes(rt.status) || rt.finishingOut) continue;
          const isDoneToday = acc.dailyProgress?.farmDoneDate === vnClock.vnDate && (!accountWantsTower(acc) || acc.dailyProgress?.towerDoneDate === vnClock.vnDate);
          const keepPinned = Boolean(acc.keepRunningAfterDaily) || (acc.role === 'MAIN' && settings.mainYieldSlotWhenDone === false);
          if (isDoneToday && !keepPinned) {
            rt.finishingOut = true;
            if (rt.status === 'RUNNING' && acc.transferConfig?.enabled && Date.now() - (rt.startedAt || 0) >= 30_000) {
              await this.runTransferForAccount(acc.id).catch(() => {});
            }
            await this.stopAccount(acc.id, { gracefulLogout: true }).catch(() => {});
            this._log(acc.id, `🔄 [Hậu Boss] [${acc.username}] Đã xong HĐ ngày (không Giữ chạy) → nhường slot / co tab tiết kiệm RAM`);
          }
        }
      }
    }

    if (settings.schedulerMode === 'FIXED_SHIFT') {
      if (settings.smartScale8to16) {
        const pausedScale = this._getPausedIdsSet();
        for (const acc of accounts) {
          if (pausedScale.has(acc.id)) continue;
          const rt = this.workers.get(acc.id);
          if (!rt || rt.status !== 'RUNNING' || rt.finishingOut) continue;
          if (acc.keepRunningAfterDaily || (acc.role === 'MAIN' && settings.mainYieldSlotWhenDone === false)) continue;
          const fullDoneToday = acc.dailyProgress?.farmDoneDate === vnClock.vnDate && (!accountWantsTower(acc) || acc.dailyProgress?.towerDoneDate === vnClock.vnDate);
          if (fullDoneToday) {
            rt.finishingOut = true;
            if (acc.transferConfig?.enabled && rt.startedAt && Date.now() - rt.startedAt >= 30_000) {
              await this.runTransferForAccount(acc.id).catch(() => {});
            }
            await this.stopAccount(acc.id, { gracefulLogout: true }).catch(() => {});
            this._log(acc.id, `📉 [8 <-> 16] [${acc.username}] Đã xong việc ngày → tự thoát giảm RAM/CPU`);
          }
        }
      }
      if (settings.shiftRotationEnabled) {
        const shiftMs = (settings.shiftDurationMinutes || 90) * 60_000;
        const plan = buildShiftPlan(accounts, proxyGroups, settings);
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
      return;
    }

    // DYNAMIC_QUEUE & KEEP_ALL_RUNNING modes
    const isKeepAllMode = settings.schedulerMode === 'KEEP_ALL_RUNNING';
    // Step 2a: Trim excess tabs if e.g. Boss HK Burst just finished
    const maxTabs = Number(settings.maxConcurrentTabs || 0);
    if (maxTabs > 0) {
      const currentRunningAll = this.getRunningAccountsList();
      if (currentRunningAll.length > maxTabs) {
        let excess = currentRunningAll.length - maxTabs;
        const candidatesToTrim = [...currentRunningAll].sort((a, b) => {
          const keepDiff = (a.keepRunningAfterDaily ? 1 : 0) - (b.keepRunningAfterDaily ? 1 : 0);
          if (keepDiff !== 0) return keepDiff;
          const aDone = a.dailyProgress?.farmDoneDate === vnClock.vnDate ? 0 : 1;
          const bDone = b.dailyProgress?.farmDoneDate === vnClock.vnDate ? 0 : 1;
          return aDone - bDone;
        });
        for (const acc of candidatesToTrim) {
          if (excess <= 0) break;
          const rt = this._getRuntime(acc.id);
          if (rt.status === 'PAUSED_VISIBLE' || rt.finishingOut) continue;
          if (rt.status === 'RUNNING' && acc.transferConfig?.enabled && Date.now() - (rt.startedAt || 0) >= 30_000) {
            rt.finishingOut = true;
            await this.runTransferForAccount(acc.id).catch(() => {});
          }
          await this.stopAccount(acc.id, { gracefulLogout: true }).catch(() => {});
          excess--;
        }
      }
    }

    // Step 2b: Chế độ Cuốn Chiếu — xong Pha 1 tự dồn Thư & chạy thẳng Pha 2 Leo Tháp không chờ acc khác
    const latestTopo = this._getEffectiveTopology();
    const latestAccounts = latestTopo.accounts;
    const pendingDailyCount = latestAccounts.filter((a) => accountNeedsPhase1Daily(a, vnClock.vnDate)).length;
    const deferTower = false;
    const nextPhaseTag = pendingDailyCount > 0 ? 'DAILY' : 'TOWER';
    if (this._lastPhaseBanner && this._lastPhaseBanner !== nextPhaseTag) {
      this._log(
        null,
        nextPhaseTag === 'TOWER'
          ? '🗼 Pha 1 (HĐ ngày) đã xong 100% → chạy cuốn chiếu & đánh giá tốc độ Leo Tháp!'
          : `📋 Pha 1: Đang chạy ${pendingDailyCount} tài khoản HĐ ngày (xong acc nào vào tiếp Pha 2 cuốn chiếu ngay)`,
        'success'
      );
    }
    this._lastPhaseBanner = nextPhaseTag;

    for (const acc of latestAccounts) {
      const rt = this.workers.get(acc.id);
      if (!rt || rt.status !== 'RUNNING' || rt.finishingOut) continue;

      if (rt.mailSweepOnly) {
        if (rt.startedAt && (Date.now() - rt.startedAt) >= 20_000) {
          rt.finishingOut = true;
          await this.runTransferForAccount(acc.id).catch(() => {});
          this.pendingMainMailSweep = false;
          this._log(acc.id, '📬 Nick Chính đã thu & chuyển xong Thư → tự đăng xuất nhường slot', 'success');
          await this.stopAccount(acc.id, { gracefulLogout: true }).catch(() => {});
        }
        continue;
      }

      if (acc.role === 'MAIN' && (isKeepAllMode || settings.mainYieldSlotWhenDone === false)) {
        continue;
      }

      if ((isKeepAllMode || acc.keepRunningAfterDaily) && acc.dailyProgress?.farmDoneDate === vnClock.vnDate && (!accountWantsTower(acc) || acc.dailyProgress?.towerDoneDate === vnClock.vnDate)) {
        continue;
      }

      const evalRes = evaluateAccountFarmDone({
        account: acc,
        runtime: rt,
        settings,
        vnDate: vnClock.vnDate,
        deferTower
      });
      const dhbSettled = !rt.dhbDoneSeenAt || (Date.now() - rt.dhbDoneSeenAt) >= 15_000;
      if (!evalRes.done && evalRes.phase1Done && acc.dailyProgress?.farmDoneDate !== vnClock.vnDate && dhbSettled) {
        rt.finishingOut = true;
        try {
          if (acc.transferConfig?.enabled !== false) {
            await this.runTransferForAccount(acc.id).catch(() => {});
          }
          this.store.markAccountFarmDone(acc.id, vnClock.vnDate);
          this._log(acc.id, `✅ [${acc.username}] Xong Pha 1 & đã dồn Thư → chạy tiếp luôn Pha 2 Leo Tháp (cuốn chiếu)!`, 'success');
        } finally {
          rt.finishingOut = false;
        }
        continue;
      }
      if (evalRes.done && dhbSettled) {
        if (evalRes.reason === 'DAILY_COMPLETE_DEFER_TOWER') {
          rt.finishingOut = true;
          if (acc.transferConfig?.enabled !== false) {
            await this.runTransferForAccount(acc.id).catch(() => {});
          }
          this.store.markAccountFarmDone(acc.id, vnClock.vnDate);
          if (isKeepAllMode || acc.keepRunningAfterDaily) {
            rt.finishingOut = false;
            this._log(acc.id, `📌 [${acc.username}] Đã xong HĐ ngày & dồn Thư → ${isKeepAllMode ? 'DUY TRÌ CHẠY tất cả!' : 'GIỮ CHẠY tiếp!'}`, 'success');
            continue;
          }
          this._log(acc.id, `✅ [${acc.username}] Xong HĐ ngày → nhường slot cho ${pendingDailyCount} acc còn HĐ ngày (sẽ Leo Tháp ở Pha 2)!`, 'success');
          await this.stopAccount(acc.id, { gracefulLogout: true }).catch(() => {});
          continue;
        }
        if (evalRes.reason === 'DEFER_TGD_12H') {
          if (isKeepAllMode || acc.keepRunningAfterDaily) continue;
          rt.finishingOut = true;
          const nextNoon = this._nextNoonVnMs(Date.now());
          this.store.updateAccountSmartTgd(acc.id, {
            deferredUntilMs: nextNoon,
            smartTgdState: 'WAIT_NOON',
            smartTgdNote: String(rt.telemetry?.smartTgdNote || 'Chờ mốc 12:00 mua Thẻ GD & đổi KNB')
          });
          this._log(acc.id, `⏳ [${acc.username}] Đã xong việc buổi sáng → tạm nhường slot chờ mốc 12:00 mua Thẻ GD & đổi KNB!`);
          await this.stopAccount(acc.id, { gracefulLogout: true }).catch(() => {});
          continue;
        }
        if (evalRes.reason === 'DEFER_ONLY_TOWER') {
          if (isKeepAllMode || acc.keepRunningAfterDaily) continue;
          rt.finishingOut = true;
          this._log(acc.id, `⏸ [${acc.username}] Chỉ Leo Tháp → tạm nhường slot cho Pha 1 (HĐ ngày)!`);
          await this.stopAccount(acc.id, { gracefulLogout: true }).catch(() => {});
          continue;
        }
        if (evalRes.reason === 'TOWER_COMPLETE') {
          this.store.markAccountTowerDone(acc.id, vnClock.vnDate);
          if (isKeepAllMode || acc.keepRunningAfterDaily) {
            rt.finishingOut = true;
            try {
              if (acc.transferConfig?.enabled !== false) await this.runTransferForAccount(acc.id).catch(() => {});
              this.store.markAccountFarmDone(acc.id, vnClock.vnDate);
              this._log(acc.id, `🏆 [${acc.username}] Hoàn thành 1000 tầng Tháp → ${isKeepAllMode ? 'DUY TRÌ CHẠY tất cả!' : 'GIỮ CHẠY tiếp!'}`, 'success');
            } finally {
              rt.finishingOut = false;
            }
            continue;
          }
          rt.finishingOut = true;
          if (acc.transferConfig?.enabled !== false) await this.runTransferForAccount(acc.id).catch(() => {});
          this.store.markAccountFarmDone(acc.id, vnClock.vnDate);
          const fpmTxt = rt.towerLiveFpm >= 0 ? ` (${rt.towerLiveFpm} tầng/p)` : '';
          this._log(acc.id, `🏆 [${acc.username}] Đạt 1000 tầng Tháp${fpmTxt} → tự đăng xuất nhường slot!`, 'success');
          await this.stopAccount(acc.id, { gracefulLogout: true }).catch(() => {});
          continue;
        }

        if (isKeepAllMode || acc.keepRunningAfterDaily) {
          rt.finishingOut = true;
          try {
            if (acc.transferConfig?.enabled !== false) {
              await this.runTransferForAccount(acc.id).catch(() => {});
            }
            this.store.markAccountFarmDone(acc.id, vnClock.vnDate);
            this._log(
              acc.id,
              `📌 [${acc.username}] Hoàn tất tất cả hoạt động ngày (${evalRes.reason}) & đã dồn Thư → ${isKeepAllMode ? 'DUY TRÌ CHẠY tất cả (không out)!' : 'GIỮ CHẠY tiếp (không out)!'}`,
              'success'
            );
          } finally {
            rt.finishingOut = false;
          }
          continue;
        }
        rt.finishingOut = true;
        if (acc.transferConfig?.enabled !== false) {
          await this.runTransferForAccount(acc.id).catch(() => {});
        }
        this.store.markAccountFarmDone(acc.id, vnClock.vnDate);
        this._log(
          acc.id,
          `✅ [${acc.username}] Hoàn tất Farm Gọn (${evalRes.reason}) & đã dồn Thư → tự đăng xuất nhường slot!`,
          'success'
        );
        await this.stopAccount(acc.id, { gracefulLogout: true }).catch(() => {});
      }
    }

    // Step 2b-2: Phase 2 Tower Speed Swap — evict slowest climbers (<900f, non-keepRunning) for faster ones
    if (!deferTower && !isKeepAllMode) {
      const topoSwap = this._getEffectiveTopology();
      const pausedSwap = this._getPausedIdsSet();
      const runningSwap = this.getRunningAccountsList().filter((a) => !pausedSwap.has(a.id));
      const swapPlan = selectTowerSpeedSwapPlan({
        accounts: topoSwap.accounts,
        runningAccounts: runningSwap,
        runtimesById: this.workers,
        pausedIds: pausedSwap,
        proxyGroups: topoSwap.proxyGroups,
        settings: this._getEffectiveSettings(rawSettings),
        vnDate: vnClock.vnDate,
        towerSlowCooldownUntil: this._towerSlowCooldownUntil
      });
      for (const sw of swapPlan.swaps) {
        const rtSlow = this.workers.get(sw.stopAccount.id);
        if (!rtSlow || rtSlow.finishingOut) continue;
        rtSlow.finishingOut = true;
        this._towerSlowCooldownUntil.set(sw.stopAccount.id, Date.now() + TOWER_SLOW_COOLDOWN_MS);
        this.store.updateAccountTowerMetrics(sw.stopAccount.id, {
          speedFpm: sw.stopFpm,
          speedDate: vnClock.vnDate,
          floorToday: rtSlow.towerLatestFloor >= 0 ? rtSlow.towerLatestFloor : null
        });
        if (sw.stopAccount.transferConfig?.enabled && rtSlow.startedAt && (Date.now() - rtSlow.startedAt) >= 30_000) {
          await this.runTransferForAccount(sw.stopAccount.id).catch(() => {});
        }
        await this.stopAccount(sw.stopAccount.id, { gracefulLogout: true }).catch(() => {});
        this._log(
          sw.stopAccount.id,
          `🐢 [${sw.stopAccount.username}] Leo Tháp chậm (${sw.stopFpm} tầng/p) → nhường slot cho [${sw.startAccount.username}] (${sw.isProbe ? 'đo tốc độ mới' : `${sw.startFpm} tầng/p`})!`
        );
      }
    }

    // Step 2c: Fill free slots with next queued accounts
    const topoNext = this._getEffectiveTopology();
    const pausedIdsNow = this._getPausedIdsSet();
    const runningIdsNow = new Set(
      this.getRunningAccountsList()
        .filter((a) => !pausedIdsNow.has(a.id))
        .map((a) => a.id)
    );
    const nextPlan = selectNextAccountsForDynamicQueue({
      accounts: topoNext.accounts,
      runningIds: runningIdsNow,
      pausedIds: pausedIdsNow,
      manualPausedIds: this._getManualPausedIdsSet(),
      proxyGroups: topoNext.proxyGroups,
      settings: this._getEffectiveSettings(rawSettings),
      vnDate: vnClock.vnDate,
      pendingMainMailSweep: this.pendingMainMailSweep,
      towerSlowCooldownUntil: this._towerSlowCooldownUntil,
      ipCooldownUntil: this._ipCooldownUntil
    });

    for (const item of nextPlan.toStart) {
      if (item.mailSweepOnly) {
        this.pendingMainMailSweep = false;
      }
      this.startAccount(item.account.id, { mailSweepOnly: item.mailSweepOnly }).catch(() => {});
    }
  }

  async applyCompactFarmPresetAll() {
    const updatedCount = this.store.applyAutoToAllAccounts(compactFarmPreset());
    this.store.applyTransferCategoriesToAll(['dophotim']);
    this.store.updateSettings({
      schedulerMode: 'DYNAMIC_QUEUE',
      mainYieldSlotWhenDone: true,
      bossHkSchedulerEnabled: true
    });
    let pushedRunningCount = 0;
    for (const acc of this.store.listAccounts()) {
      const rt = this.workers.get(acc.id);
      if (rt && rt.page && rt.status === 'RUNNING') {
        await this.pushAutoConfigToRunning(acc.id).then(() => {
          pushedRunningCount++;
        }).catch(() => {});
      }
    }
    this._log(
      null,
      `⚡ Đã áp dụng Preset Farm Gọn KNB cho ${updatedCount} tài khoản (${pushedRunningCount} tab đang chạy) & bật Cuốn Chiếu + Boss HK`,
      'success'
    );
    this._emitState();
    return { updatedCount, pushedRunningCount };
  }

  resetDailyQueue(accountId = null) {
    const resetCount = this.store.resetDailyProgress(accountId);
    if (accountId) this._towerSlowCooldownUntil.delete(accountId);
    else this._towerSlowCooldownUntil.clear();
    this.pendingMainMailSweep = false;
    this._log(null, `🔄 Đã đặt lại hàng chờ ngày hôm nay cho ${resetCount} tài khoản`);
    this._emitState();
    return resetCount;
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

  getSystemMetrics() {
    const totalBytes = os.totalmem();
    const freeBytes = os.freemem();
    const usedBytes = Math.max(0, totalBytes - freeBytes);
    const settings = this.store.getSettings();
    const exe = findBrowserExecutable(settings.browserPath, {
      dataDir: this.store.dataDir,
      preferHeadlessShell: settings.preferHeadlessShell !== false,
      requireVisibleGui: false
    });
    const activeEngine = !exe
      ? 'none'
      : (isHeadlessShellPath(exe)
        ? 'chrome-headless-shell'
        : (/msedge/i.test(exe) ? 'msedge' : (/chrome/i.test(exe) ? 'chrome' : 'browser')));
    const activeTabCount = this.getRunningAccountsList()
      .filter((a) => ['LOGGING_IN', 'RUNNING', 'TRANSFERRING'].includes(this.workers.get(a.id)?.status))
      .length;
    const browserPrivateMb = Number(this._cachedPoolMem?.totalPrivateMb || 0);
    const perTabRealMb = activeTabCount > 0 && browserPrivateMb > 0
      ? Math.round((browserPrivateMb / activeTabCount) * 10) / 10
      : 0;

    return {
      totalRamGb: Math.round((totalBytes / (1024 ** 3)) * 10) / 10,
      usedRamGb: Math.round((usedBytes / (1024 ** 3)) * 10) / 10,
      freeRamGb: Math.round((freeBytes / (1024 ** 3)) * 10) / 10,
      ramPercent: totalBytes > 0 ? Math.round((usedBytes / totalBytes) * 100) : 0,
      nodeRssMb: Math.round((process.memoryUsage().rss / (1024 * 1024)) * 10) / 10,
      browserInstances: this.pool.instances.filter((b) => b.isAlive()).length,
      browserPrivateMb,
      browserWorkingSetMb: Number(this._cachedPoolMem?.totalWorkingSetMb || 0),
      browserProcessCount: Number(this._cachedPoolMem?.processCount || 0),
      maxRendererPrivMb: Number(this._cachedPoolMem?.maxRendererPrivMb || 0),
      perTabRealMb,
      activeEngine,
      headlessShell: getHeadlessShellMeta(this.store.dataDir),
      hardwareRec: computeHardwareSpecRecommendation({
        totalRamGb: totalBytes / (1024 ** 3),
        freeRamGb: freeBytes / (1024 ** 3),
        cpuThreads: os.cpus()?.length || 4,
        preferHeadlessShell: settings.preferHeadlessShell !== false,
        lowRamMode: settings.lowRamMode !== false,
        disableCanvasRender: settings.disableCanvasRender !== false
      })
    };
  }

  async installHeadlessShellEngine() {
    if (this._installingShell) {
      throw new Error('Đang tải và cài đặt chrome-headless-shell, vui lòng chờ...');
    }
    this._installingShell = true;
    try {
      const res = await installChromeHeadlessShell(this.store.dataDir, (msg) => {
        this._log(null, msg);
      });
      this.store.updateSettings({ preferHeadlessShell: true });
      this._log(
        null,
        `⚡ Đã cài xong lõi siêu nhẹ chrome-headless-shell v${res.version}! Hãy Dừng Tất Cả rồi Chạy lại để các tab chuyển sang lõi mới.`,
        'success'
      );
      this._emitState();
      return res;
    } finally {
      this._installingShell = false;
    }
  }

  async reclaimTabMemory(accountId, { level = 'moderate' } = {}) {
    const rt = this.workers.get(accountId);
    if (!rt || !rt.page) return false;
    await rt.page.send('Memory.simulatePressureNotification', { level }, 8000).catch(() => {});
    const heapLimit = Number(this.store.getSettings().tabHeapLimitMb || 140);
    // Avoid freezing V8 on healthy low-heap tabs with synchronous full GC unless critical or near heap limit
    if (level === 'critical' || (rt.heapMb || 0) >= Math.max(85, heapLimit * 0.7)) {
      await rt.page.send('HeapProfiler.collectGarbage', {}, 8000).catch(() => {});
    }
    rt.lastGcAt = Date.now();
    const metrics = await rt.page.send('Performance.getMetrics', {}, 8000).catch(() => null);
    if (metrics?.metrics) {
      const heap = metrics.metrics.find((m) => m.name === 'JSHeapUsedSize');
      if (heap) rt.heapMb = Math.round((heap.value / (1024 * 1024)) * 10) / 10;
    }
    return true;
  }

  async freeRamAll() {
    const orphanRes = this.pool.cleanupOrphanBrowsers();
    this.pool.cleanupStaleProfiles();

    const targets = [];
    for (const [id, rt] of this.workers.entries()) {
      if (rt.page && ['LOGGING_IN', 'RUNNING', 'TRANSFERRING'].includes(rt.status)) {
        targets.push(id);
      }
    }
    let cleaned = 0;
    for (const id of targets) {
      const ok = await this.reclaimTabMemory(id, { level: 'critical' }).catch(() => false);
      if (ok) cleaned++;
    }
    this._cachedPoolMem = await this.pool.getPoolMemoryStats(true);
    const system = this.getSystemMetrics();
    const orphanMsg = orphanRes.killedCount > 0 ? ` + diệt ${orphanRes.killedCount} tiến trình trình duyệt mồ côi` : '';
    this._log(
      null,
      `🧹 Đã dọn RAM trên ${cleaned} tab${orphanMsg} — Trình duyệt thật: ${system.browserPrivateMb} MB | RAM máy: ${system.usedRamGb}/${system.totalRamGb} GB (${system.ramPercent}%)`,
      'success'
    );
    this._emitState();
    return { ok: true, tabsCleaned: cleaned, orphansKilled: orphanRes.killedCount, system };
  }

  sanitizeProxyGroupForUi(g) {
    if (!g) return g;
    if (g.type !== 'wireguard') {
      const bridged = this.socksBridge.getEffectiveProxyGroup(g);
      return {
        ...g,
        socksBridged: Boolean(bridged?.socksBridged),
        lastError: bridged?.lastError || g.lastError || ''
      };
    }
    const { wgConfig, ...rest } = g;
    return {
      ...rest,
      hasWgConfig: Boolean(wgConfig),
      wgEndpoint: wgConfig ? `${wgConfig.endpointHost}:${wgConfig.endpointPort}` : '',
      liveTunnel: this.autoWarp.getCustomTunnelInfo(g.id)
    };
  }

  async testStandardProxy(groupId) {
    const g = this.store.listProxyGroups().find((x) => x.id === groupId);
    if (!g || g.type !== 'proxy' || !g.proxyUrl) {
      throw new Error('Không tìm thấy cấu hình Proxy cho nhóm này.');
    }
    const hostIp = await this.autoWarp.fetchHostDirectIp().catch(() => '');
    const res = await this.socksBridge.testProxyGroup(g, {
      gameUrl: this.store.getSettings().gameUrl,
      hostDirectIp: hostIp
    });
    this._log(
      null,
      `🧪 Kiểm tra ${res.protocol} [${g.name}]: Exit IP ${res.exitIp}${res.colo ? ` (${res.colo})` : ''} (${res.latencyMs}ms) ${res.distinctFromHost ? '(khác IP Gốc ✅)' : '(TRÙNG IP Gốc ⚠️)'}`,
      res.distinctFromHost ? 'success' : 'warn'
    );
    return res;
  }

  async testWireGuardProxy(groupId) {
    const g = this.store.listProxyGroups().find((x) => x.id === groupId);
    if (!g || g.type !== 'wireguard' || !g.wgConfig) {
      throw new Error('Không tìm thấy cấu hình WireGuard cho nhóm này.');
    }
    const res = await this.autoWarp.testWireGuardConfig(g.wgConfig, {
      gameUrl: this.store.getSettings().gameUrl
    });
    this._log(
      null,
      `🧪 Kiểm tra WireGuard [${g.name}]: Exit IP ${res.exitIp}${res.colo ? ` (${res.colo})` : ''} ${res.distinctFromHost ? '(khác IP Gốc ✅)' : '(TRÙNG IP Gốc ⚠️)'}`,
      res.distinctFromHost ? 'success' : 'warn'
    );
    return res;
  }

  getDashboardSnapshot() {
    const rawAccounts = this.store.listAccounts();
    const proxyGroups = this.store.listProxyGroups().map((g) => this.sanitizeProxyGroupForUi(g));
    const rawSettings = this.store.getSettings();
    const topo = this._getEffectiveTopology();
    const accounts = topo.accounts;
    const effProxyGroups = topo.proxyGroups;
    const settings = this._getEffectiveSettings(rawSettings);
    const plan = buildShiftPlan(accounts, effProxyGroups, settings);
    const { vnDate } = getVnClock();
    const pendingDailySnapCount = accounts.filter((a) => accountNeedsPhase1Daily(a, vnDate)).length;
    const deferTowerSnap = false;
    const towerEval = computeTowerSpeedEvaluation(accounts, vnDate, Date.now());
    const bossEval = computeBossSpeedEvaluation(accounts);
    const nowSnapMs = Date.now();

    const enrichedAccounts = rawAccounts.map((acc) => {
      const rt = this._getRuntime(acc.id);
      const effAcc = accounts.find((x) => x.id === acc.id) || acc;
      const effGroupId = rt.effectiveProxyGroupId || effAcc.proxyGroupId || acc.proxyGroupId || 'direct';
      const effGroupObj = effProxyGroups.find((g) => g.id === effGroupId);
      const effProxyName = effGroupObj?.name || topo.effectiveProxyNameByAccountId.get(acc.id) || '';
      let waitingFor = [];
      if (rt.status === 'RUNNING') {
        const evalRes = evaluateAccountFarmDone({ account: acc, runtime: rt, settings, vnDate, deferTower: deferTowerSnap });
        if (Array.isArray(evalRes.waitingFor)) waitingFor = evalRes.waitingFor;
      }
      const knbSentTodayAcc = acc.stats?.dailyDate === vnDate ? (Number(acc.stats?.knbSentToday) || 0) : 0;
      const liveDeltaSec = (['RUNNING', 'TRANSFERRING'].includes(rt.status) && rt.lastRunMeterAt > 0)
        ? Math.max(0, Math.floor((nowSnapMs - rt.lastRunMeterAt) / 1000))
        : 0;
      const runSecToday = (acc.stats?.runDate === vnDate ? (Number(acc.stats?.runSecondsToday) || 0) : 0) + liveDeltaSec;
      const knbPerHour = runSecToday >= 60 ? Math.round((knbSentTodayAcc * 3600 / runSecToday) * 10) / 10 : (knbSentTodayAcc > 0 ? knbSentTodayAcc : 0);
      const tel = rt.telemetry || {};
      const tgdState = String(tel.smartTgdState || acc.dailyProgress?.tgdSmartState || '');
      let bottleneck = '';
      if (acc.keepRunningAfterDaily) bottleneck = '📌 Ghim giữ chạy (không phân tốp)';
      else if (rt.manualPaused && rt.status === 'STOPPED') bottleneck = '⏸ Đã dừng thủ công (chờ Chạy tất cả)';
      else if (tgdState === 'WAIT_NOON') bottleneck = '⏳ Chờ mốc 12:00 mua Thẻ GD';
      else if (tgdState === 'HOLD_NEXT_CYCLE') bottleneck = '🛡️ Giữ KNB sau 12h sang lượt mới';
      else if (tgdState === 'WAIT_KNBK') bottleneck = '⚠️ Thiếu 200 KNB khóa mua Thẻ GD';
      else if (typeof tel.knbAffordable === 'number' && tel.knbAffordable <= 0 && Number(tel.knbRem || 0) > 0) {
        bottleneck = `⚠️ Hết Bạc (còn ${tel.knbRem} KNB ngày)`;
      } else if (rt.error) bottleneck = `❌ ${rt.error}`;
      return {
        ...acc,
        effectiveProxyGroupId: effGroupId,
        effectiveProxyName: effProxyName,
        password: acc.password ? '••••••' : '',
        hasPassword: Boolean(acc.password),
        towerSpeedEval: towerEval.byAccountId.get(acc.id) || null,
        bossSpeedEval: bossEval.byAccountId.get(acc.id) || null,
        auditMetrics: {
          knbSentToday: knbSentTodayAcc,
          runMinutesToday: Math.round(runSecToday / 60),
          knbPerHour,
          bottleneck
        },
        runtime: {
          status: rt.status,
          phase: rt.phase,
          error: rt.error,
          manualPaused: Boolean(rt.manualPaused),
          charName: rt.charName || acc.charName,
          sectShort: rt.sectShort || acc.sectShort || '',
          sectName: rt.sectName || acc.sectName || '',
          mainSkill: rt.mainSkill || acc.mainSkill || '',
          gold: rt.gold,
          knb: rt.knb,
          mapName: rt.mapName,
          actionStatus: rt.actionStatus,
          telemetry: rt.telemetry,
          waitingFor,
          towerLiveFpm: rt.towerLiveFpm,
          towerLatestFloor: rt.towerLatestFloor,
          towerAbsFloor: rt.towerAbsFloor || 0,
          towerSampleReady: Boolean(rt.towerSampleReady),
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
        const curPid = rt?.effectiveProxyGroupId || a.proxyGroupId || 'direct';
        return curPid === groupId && rt && ['STARTING', 'LOGGING_IN', 'RUNNING', 'TRANSFERRING', 'PAUSED_VISIBLE'].includes(rt.status);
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

    const enabledAccounts = accounts.filter((a) => a.enabled);
    const farmDoneCount = enabledAccounts.filter((a) => a.dailyProgress?.farmDoneDate === vnDate).length;
    const dailyEligibleAccounts = enabledAccounts.filter((a) => !a.autoConfig?.thapNeDon);
    const dailyDoneCount = dailyEligibleAccounts.filter((a) => a.dailyProgress?.farmDoneDate === vnDate).length;
    const towerAccounts = enabledAccounts.filter((a) => accountWantsTower(a));
    const towerDoneCount = towerAccounts.filter((a) => a.dailyProgress?.towerDoneDate === vnDate).length;
    const topTowerFpm = towerAccounts.reduce((mx, a) => {
      const rt = this.workers.get(a.id);
      const v = Math.max(Number(a.dailyProgress?.towerSpeedFpm || 0), rt && rt.towerLiveFpm >= 0 ? rt.towerLiveFpm : 0);
      return v > mx ? v : mx;
    }, 0);
    const queuePhase = pendingDailySnapCount > 0
      ? 'DAILY'
      : (towerAccounts.length > 0 && towerDoneCount < towerAccounts.length ? 'TOWER' : 'IDLE');
    const bossWin = getBossHkWindow(Date.now(), {
      prepMinutes: settings.bossHkPrepMinutes || 3,
      durationMinutes: BOSS_HK_DURATION_MIN
    });
    const bossPlan = selectBossHkWavePlan({
      accounts,
      runningAccounts: this.getRunningAccountsList().filter((a) => this.workers.get(a.id)?.status !== 'PAUSED_VISIBLE'),
      pausedIds: this._getPausedIdsSet(),
      timedOutIds: this._bossTimedOutIds,
      proxyGroups: effProxyGroups,
      settings,
      bossWindow: bossWin,
      vnDate
    });
    const totalKillsToday = enabledAccounts.reduce(
      (sum, a) => sum + (a.dailyProgress?.bossHkKillsDate === vnDate ? (Number(a.dailyProgress?.bossHkKillsToday) || 0) : 0),
      0
    );
    const lbstKillsToday = enabledAccounts.reduce(
      (sum, a) => sum + (a.dailyProgress?.lbstBossHkDate === vnDate ? (Number(a.dailyProgress?.lbstBossHkKillsToday) || 0) : 0),
      0
    );
    const bossHkTotalKillsToday = totalKillsToday + lbstKillsToday;
    const onlinePlayingCount = rawAccounts.filter((a) => {
      const rt = this.workers.get(a.id);
      return rt && ['RUNNING', 'TRANSFERRING'].includes(rt.status);
    }).length;
    const loggingInCount = rawAccounts.filter((a) => {
      const rt = this.workers.get(a.id);
      return rt && ['STARTING', 'LOGGING_IN'].includes(rt.status);
    }).length;
    const pausedVisibleCount = rawAccounts.filter((a) => this.workers.get(a.id)?.status === 'PAUSED_VISIBLE').length;
    const cloneAccountsForFunnel = rawAccounts.filter((a) => a.role !== 'MAIN');
    const funnelPool = cloneAccountsForFunnel.length > 0 ? cloneAccountsForFunnel : rawAccounts;
    const knbSentToday = funnelPool.reduce(
      (sum, a) => sum + (a.stats?.dailyDate === vnDate ? (Number(a.stats?.knbSentToday) || 0) : 0),
      0
    );
    const itemsSentToday = funnelPool.reduce(
      (sum, a) => sum + (a.stats?.dailyDate === vnDate ? (Number(a.stats?.itemsSentToday) || 0) : 0),
      0
    );
    const bossHkMissesToday = [];
    for (const a of enabledAccounts) {
      const reasonsMap = a.dailyProgress?.bossHkMissReasons;
      if (!reasonsMap || typeof reasonsMap !== 'object') continue;
      for (const [slotId, reason] of Object.entries(reasonsMap)) {
        if (!String(slotId).startsWith(`${vnDate}_`)) continue;
        const mMin = Number(String(slotId).split('_')[1] || 0);
        const hh = String(Math.floor(mMin / 60)).padStart(2, '0');
        const mm = String(mMin % 60).padStart(2, '0');
        bossHkMissesToday.push({
          accountId: a.id,
          username: a.username,
          charName: a.charName || '',
          slotId,
          slotLabel: `${hh}:${mm}`,
          reason: String(reason || '')
        });
      }
    }
    const statSamples = bossWin.active && this._bossKillStats.slotId === bossWin.slotId && this._bossKillStats.slotDurationsSec.length > 0
      ? this._bossKillStats.slotDurationsSec
      : (this._bossKillStats.date === vnDate ? this._bossKillStats.todayDurationsSec : []);
    const avgKillSec = statSamples.length > 0
      ? Math.round(statSamples.reduce((a, b) => a + b, 0) / statSamples.length)
      : 0;

    const activeRunIds = new Set(this.getRunningAccountsList().filter((a) => this.workers.get(a.id)?.status !== 'PAUSED_VISIBLE').map((a) => a.id));
    const queuePreview = computeQueueOrderPreview({
      accounts,
      runningIds: activeRunIds,
      pausedIds: this._getPausedIdsSet(),
      manualPausedIds: this._getManualPausedIdsSet(),
      timedOutIds: this._bossTimedOutIds,
      proxyGroups: effProxyGroups,
      settings,
      bossWindow: bossWin,
      vnDate,
      pendingMainMailSweep: this.pendingMainMailSweep,
      towerSlowCooldownUntil: this._towerSlowCooldownUntil,
      nowMs: nowSnapMs
    });

    return {
      schedulerRunning: this.schedulerRunning,
      system: this.getSystemMetrics(),
      settings: rawSettings,
      effectiveMaxConcurrentTabs: settings.maxConcurrentTabs,
      smartScaleActive: Boolean(rawSettings.smartScale8to16),
      autoWarp: this.autoWarp.getStatus(),
      proxyGroups,
      accounts: enrichedAccounts,
      shifts: shiftSummary,
      queuePreview: {
        dailyQueue: queuePreview.dailyQueue,
        bossQueue: queuePreview.bossQueue
      },
      rareLootHistory: this.store.listRareLootHistory(),
      queueSummary: {
        vnDate,
        schedulerMode: settings.schedulerMode || 'DYNAMIC_QUEUE',
        phase: queuePhase,
        smartScaleActive: Boolean(rawSettings.smartScale8to16),
        onlinePlayingCount,
        loggingInCount,
        pausedVisibleCount,
        knbSentToday,
        itemsSentToday,
        farmDoneCount,
        totalEnabled: enabledAccounts.length,
        dailyDoneCount,
        dailyTotalCount: dailyEligibleAccounts.length,
        towerDoneCount,
        towerTotalCount: towerAccounts.length,
        topTowerFpm: Math.round(topTowerFpm * 100) / 100,
        towerEvalReady: towerEval.evalReady,
        towerEvalHoursLeft: towerEval.hoursUntilReady,
        towerMeasuredCount: towerEval.measuredCount,
        pendingMainMailSweep: this.pendingMainMailSweep,
        bossHk: {
          ...bossWin,
          enabled: settings.bossHkSchedulerEnabled !== false,
          effectiveMode: bossPlan.effectiveMode,
          doneCount: bossPlan.doneCount,
          pendingCount: bossPlan.pendingCount,
          totalEnabled: bossPlan.totalEnabled,
          totalKillsToday,
          lbstKillsToday,
          bossHkTotalKillsToday,
          missesToday: bossHkMissesToday,
          avgKillSec,
          completedEarly: Boolean(bossWin.active && this._completedBossSlotId === bossWin.slotId),
          maxFightMinutes: Number(settings.bossHkMaxFightMinutes ?? 0)
        }
      },
      logs: this.logs.slice(-100)
    };
  }

  _recordMissedBossSlots(slotId, vnClock, accounts = [], proxyGroups = [], settings = {}) {
    const targetNorm = normalizeSlotId(slotId);
    if (!targetNorm) return;
    const rawMap = new Map(proxyGroups.map((g) => [g.id, g]));
    for (const acc of accounts) {
      if (!acc.enabled) continue;
      const doneAlready = acc.dailyProgress?.bossHkKillsDate === vnClock.vnDate &&
        (acc.dailyProgress?.bossHkSlotsDone || []).some((s) => normalizeSlotId(s) === targetNorm);
      if (doneAlready) continue;
      const existingMiss = acc.dailyProgress?.bossHkMissReasons?.[targetNorm];
      if (existingMiss) continue;

      const rt = this.workers.get(acc.id);
      let reason = 'Chưa kịp đến lượt xoay ca 30p Boss HK (giới hạn 8 acc/IP)';
      if (!this.schedulerRunning) {
        reason = 'Chưa bật chạy hệ thống (Scheduler dừng)';
      } else if (rt && rt.status === 'ERROR') {
        reason = `Lỗi tab/mạng (${rt.error || 'mất kết nối'})`;
      } else if (rt && ['STARTING', 'LOGGING_IN'].includes(rt.status)) {
        reason = `Kẹt ở bước đăng nhập (${rt.phase || rt.status})`;
      } else if ((rt && rt.bossSlotTrackedId === targetNorm && rt.bossSlotStartedAt > 0) || this._bossTimedOutIds.has(acc.id)) {
        reason = 'Vào đánh nhưng chưa hạ kịp trong 30p (hết giờ Boss)';
      } else if (rawMap.get(acc.proxyGroupId || 'direct')?.maxOnline === 0) {
        reason = 'Nhóm Proxy đang ngoại tuyến / chưa kết nối';
      }
      this.store.markAccountBossSlotMissed(acc.id, targetNorm, vnClock.vnDate, reason);
    }
  }

  resetTransferStats() {
    const resetCount = this.store.resetAllTransferStats();
    this._log(null, `🗑 Đã đặt lại số liệu thống kê dồn Thư về 0 (${resetCount} tài khoản)`);
    this._emitState();
    return resetCount;
  }

  async shutdown() {
    if (this._tickTimer) clearInterval(this._tickTimer);
    if (this._snapshotTimer) clearInterval(this._snapshotTimer);
    if (this._memTimer) clearInterval(this._memTimer);
    if (this._bossStepDebounceTimer) clearTimeout(this._bossStepDebounceTimer);
    this._tickTimer = null;
    this._snapshotTimer = null;
    this._memTimer = null;
    this._bossStepDebounceTimer = null;
    await this.stopAll();
  }
}
