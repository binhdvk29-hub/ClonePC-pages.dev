import { MAX_ACCOUNTS_PER_IP } from '../config/store.js';

/**
 * Computes IP / Proxy groups, validates <= 8 concurrent accounts per IP,
 * and builds deterministic rotation shifts when a single IP has > 8 accounts.
 */
export function buildShiftPlan(accounts = [], proxyGroups = [], settings = {}) {
  const globalCap = Math.max(1, Math.min(MAX_ACCOUNTS_PER_IP, Number(settings.maxAccountsPerIp) || MAX_ACCOUNTS_PER_IP));
  const rotationEnabled = settings.shiftRotationEnabled !== false;
  const groupsById = new Map(proxyGroups.map((g) => [g.id, g]));

  const byProxy = new Map();
  for (const g of proxyGroups) {
    byProxy.set(g.id, []);
  }
  for (const acc of accounts) {
    if (!acc.enabled) continue;
    const pid = groupsById.has(acc.proxyGroupId) ? acc.proxyGroupId : 'direct';
    if (!byProxy.has(pid)) byProxy.set(pid, []);
    byProxy.get(pid).push(acc);
  }

  const planByGroup = new Map();

  for (const [groupId, list] of byProxy.entries()) {
    const group = groupsById.get(groupId) || { id: groupId, name: groupId, maxOnline: globalCap };
    const cap = Math.max(1, Math.min(globalCap, Number(group.maxOnline) || globalCap, MAX_ACCOUNTS_PER_IP));

    const mains = list.filter((a) => a.role === 'MAIN');
    const clones = list.filter((a) => a.role !== 'MAIN');

    // If total accounts <= cap, everyone stays online together 24/7 (1 permanent shift)
    if (list.length <= cap) {
      planByGroup.set(groupId, {
        groupId,
        groupName: group.name,
        proxyUrl: group.proxyUrl || '',
        cap,
        totalAccounts: list.length,
        needsRotation: false,
        rotationEnabled,
        shifts: list.length > 0 ? [list] : [],
        pinnedMains: mains
      });
      continue;
    }

    // Reserve slots for pinned MAIN accounts + keepRunningAfterDaily clones (at most cap - 1 if rotatable clones exist)
    const keepClones = clones.filter((a) => a.keepRunningAfterDaily);
    const normalClones = clones.filter((a) => !a.keepRunningAfterDaily);
    const pinCandidates = [...mains, ...keepClones];
    const pinnedMains = normalClones.length > 0 ? pinCandidates.slice(0, Math.max(0, cap - 1)) : pinCandidates.slice(0, cap);
    const overflowMains = pinCandidates.slice(pinnedMains.length);
    const rotatable = [...normalClones, ...overflowMains];
    const slotPerShift = Math.max(1, cap - pinnedMains.length);

    if (!rotationEnabled) {
      const singleShift = [...pinnedMains, ...rotatable.slice(0, slotPerShift)];
      planByGroup.set(groupId, {
        groupId,
        groupName: group.name,
        proxyUrl: group.proxyUrl || '',
        cap,
        totalAccounts: list.length,
        needsRotation: true,
        rotationEnabled: false,
        shifts: [singleShift],
        pinnedMains,
        overflowCount: list.length - singleShift.length
      });
      continue;
    }

    // Group manual shift assignments first (> 0), then auto-pack remaining evenly
    const bucketMap = new Map();
    const autoQueue = [];
    for (const acc of rotatable) {
      const sg = Number(acc.shiftGroup) || 0;
      if (sg > 0) {
        if (!bucketMap.has(sg)) bucketMap.set(sg, []);
        const b = bucketMap.get(sg);
        if (b.length < slotPerShift) b.push(acc);
        else autoQueue.push(acc);
      } else {
        autoQueue.push(acc);
      }
    }

    const rawBatches = Array.from(bucketMap.entries())
      .sort((a, b) => a[0] - b[0])
      .map((e) => e[1]);

    // Top up any non-full manual batch? Better keep manual batches distinct if possible,
    // and split autoQueue cleanly into chunks of slotPerShift.
    for (let i = 0; i < autoQueue.length; i += slotPerShift) {
      rawBatches.push(autoQueue.slice(i, i + slotPerShift));
    }

    const shifts = rawBatches.map((batch) => [...pinnedMains, ...batch]);
    planByGroup.set(groupId, {
      groupId,
      groupName: group.name,
      proxyUrl: group.proxyUrl || '',
      cap,
      totalAccounts: list.length,
      needsRotation: true,
      rotationEnabled: true,
      shifts,
      pinnedMains,
      overflowCount: 0
    });
  }

  return planByGroup;
}

/**
 * Checks whether starting `targetAccount` now would violate the <= 8 concurrent accounts / IP limit.
 */
export function canStartAccountOnIp({ targetAccount, runningAccounts, proxyGroups, settings }) {
  const globalCap = Math.max(1, Math.min(MAX_ACCOUNTS_PER_IP, Number(settings?.maxAccountsPerIp) || MAX_ACCOUNTS_PER_IP));
  const pid = targetAccount.proxyGroupId || 'direct';
  const group = proxyGroups.find((g) => g.id === pid) || { id: pid, maxOnline: globalCap };
  const rawMax = Number(group.maxOnline);
  const cap = Number.isFinite(rawMax) ? Math.max(0, Math.min(globalCap, rawMax, MAX_ACCOUNTS_PER_IP)) : globalCap;

  const onlineSameIp = runningAccounts.filter(
    (a) => a.id !== targetAccount.id && (a.proxyGroupId || 'direct') === pid
  );
  if (onlineSameIp.length >= cap) {
    return {
      allowed: false,
      current: onlineSameIp.length,
      cap,
      reason: `Nhóm IP "${group.name || pid}" đã đủ ${onlineSameIp.length}/${cap} acc online (giới hạn hiện tại <= ${cap} acc/IP).`
    };
  }
  return { allowed: true, current: onlineSameIp.length, cap };
}

export const BOSS_HK_SLOTS_MIN = [12 * 60, 15 * 60 + 30, 19 * 60 + 30, 22 * 60];
export const BOSS_HK_DURATION_MIN = 30;

function normNoAccent(s) {
  return String(s || '')
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function formatHHMM(totalMin) {
  const m = ((Number(totalMin) || 0) % (24 * 60) + 24 * 60) % (24 * 60);
  const hh = String(Math.floor(m / 60)).padStart(2, '0');
  const mm = String(m % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function getVnClock(nowMs = Date.now()) {
  const v = new Date(Number(nowMs) + 7 * 3600_000);
  const year = v.getUTCFullYear();
  const month = v.getUTCMonth() + 1;
  const day = v.getUTCDate();
  const hour = v.getUTCHours();
  const minute = v.getUTCMinutes();
  return {
    vnDate: `${year}-${month}-${day}`,
    curMin: hour * 60 + minute,
    hour,
    minute
  };
}

export function normalizeSlotId(slotId) {
  const raw = String(slotId || '').trim();
  if (!raw) return '';
  const parts = raw.split('_');
  if (parts.length !== 2) return raw;
  const dateSegs = parts[0].split('-').map((n) => String(Number(n)));
  const minVal = Number(parts[1]);
  if (dateSegs.length === 3 && dateSegs.every((x) => x !== 'NaN') && Number.isFinite(minVal)) {
    return `${dateSegs.join('-')}_${minVal}`;
  }
  return raw;
}

export function getBossHkWindow(nowMs = Date.now(), { prepMinutes = 3, durationMinutes = BOSS_HK_DURATION_MIN } = {}) {
  const prep = Math.max(0, Number(prepMinutes) || 0);
  const dur = Math.max(1, Number(durationMinutes) || BOSS_HK_DURATION_MIN);
  const { vnDate, curMin } = getVnClock(nowMs);

  for (const slotMin of BOSS_HK_SLOTS_MIN) {
    const prepStart = slotMin - prep;
    const end = slotMin + dur;
    if (curMin >= prepStart && curMin < end) {
      return {
        active: true,
        phase: curMin < slotMin ? 'PREP' : 'FIGHT',
        slotMin,
        slotId: `${vnDate}_${slotMin}`,
        label: formatHHMM(slotMin),
        minutesRemaining: end - curMin
      };
    }
  }

  let nextSlotMin = BOSS_HK_SLOTS_MIN.find((s) => s > curMin);
  let minutesUntilNext = 0;
  if (nextSlotMin !== undefined) {
    minutesUntilNext = nextSlotMin - curMin;
  } else {
    nextSlotMin = BOSS_HK_SLOTS_MIN[0];
    minutesUntilNext = (24 * 60 - curMin) + nextSlotMin;
  }

  return {
    active: false,
    phase: 'IDLE',
    slotId: '',
    nextSlotMin,
    nextLabel: formatHHMM(nextSlotMin),
    minutesUntilNext
  };
}

export function accountWantsTower(account) {
  const ac = account?.autoConfig || {};
  return Boolean(ac.thapNeDon || (ac.afterDailyEnabled && ac.thap && !ac.afterDailyFarm));
}

export function accountNeedsPhase1Daily(account, vnDate) {
  if (!account || !account.enabled) return false;
  if (account.autoConfig?.thapNeDon) return false;
  return account.dailyProgress?.farmDoneDate !== vnDate;
}

export const TOWER_SAMPLE_MS = 3 * 60_000;
export const TOWER_EVAL_MIN_AGE_MS = 24 * 60 * 60 * 1000;
export const TOWER_MIN_SPEED_GAIN_RATIO = 1.15;
export const TOWER_MIN_SPEED_GAIN_ABS = 0.5;
export const TOWER_PROTECT_FLOOR = 900;
export const TOWER_SLOW_COOLDOWN_MS = 10 * 60_000;

function assignPinnedAndThreeTiers(accounts, rankedEntries, formatMetric) {
  const totalRanked = rankedEntries.length;
  const byAccountId = new Map();
  const fastCut = totalRanked <= 2 ? 1 : Math.max(1, Math.round(totalRanked / 3));
  const slowCut = totalRanked <= 1 ? 0 : (totalRanked === 2 ? 1 : Math.max(1, Math.round(totalRanked / 3)));

  for (const acc of accounts) {
    if (acc && acc.enabled && acc.keepRunningAfterDaily) {
      byAccountId.set(acc.id, {
        rank: 0,
        totalRanked,
        tier: 'PINNED',
        label: '📌 Ghim (Không phân tốp)'
      });
    }
  }

  for (let i = 0; i < totalRanked; i++) {
    const { acc, value } = rankedEntries[i];
    const rank = i + 1;
    let tier = 'MEDIUM';
    let prefix = '⚡ TB';
    if (rank <= fastCut) {
      tier = 'FAST';
      prefix = '🚀 Nhanh';
    } else if (slowCut > 0 && rank > totalRanked - slowCut) {
      tier = 'SLOW';
      prefix = '🐢 Chậm';
    }
    byAccountId.set(acc.id, {
      rank,
      totalRanked,
      tier,
      value,
      label: `${prefix} #${rank} (${formatMetric(value)})`
    });
  }
  return byAccountId;
}

export function computeBossSpeedEvaluation(accounts = []) {
  const enabledAccounts = (accounts || []).filter((a) => a && a.enabled);
  const rankedList = [];
  for (const acc of enabledAccounts) {
    if (acc.keepRunningAfterDaily) continue;
    const avgSec = Math.max(0, Number(acc.dailyProgress?.bossAvgSec || 0) || 0);
    if (avgSec > 0) rankedList.push({ acc, value: avgSec });
  }
  // Shortest kill time = fastest = #1
  rankedList.sort((a, b) => a.value - b.value);
  const byAccountId = assignPinnedAndThreeTiers(enabledAccounts, rankedList, (v) => `~${Math.round(v)}s`);
  for (const [id, entry] of byAccountId.entries()) {
    entry.avgSec = entry.tier === 'PINNED'
      ? Math.max(0, Number((enabledAccounts.find((a) => a.id === id)?.dailyProgress?.bossAvgSec) || 0) || 0)
      : entry.value;
  }
  return { evalReady: rankedList.length > 0, measuredCount: rankedList.length, byAccountId };
}

export function computeTowerSpeedEvaluation(accounts = [], vnDate = '', nowMs = Date.now()) {
  const towerAccounts = (accounts || []).filter((a) => a && a.enabled && accountWantsTower(a));
  let earliestMeasureAt = 0;
  const rankedList = [];

  for (const acc of towerAccounts) {
    const dp = acc.dailyProgress || {};
    const fpm = Math.max(0, Number(dp.towerSpeedFpm || 0) || 0);
    const firstAt = Math.max(0, Number(dp.towerFirstMeasureAt || 0) || 0);
    if (firstAt > 0 && (!earliestMeasureAt || firstAt < earliestMeasureAt)) {
      earliestMeasureAt = firstAt;
    }
    if (acc.keepRunningAfterDaily) continue;
    if (fpm > 0) {
      rankedList.push({ acc, value: fpm });
    }
  }

  // Tính toán & phân tốp ngay lập tức khi có dữ liệu (không chờ 24h)
  const evalReady = rankedList.length > 0;
  rankedList.sort((a, b) => b.value - a.value);
  const byAccountId = assignPinnedAndThreeTiers(towerAccounts, rankedList, (v) => `${v}t/p`);
  for (const [id, entry] of byAccountId.entries()) {
    entry.fpm = entry.tier === 'PINNED'
      ? Math.max(0, Number((towerAccounts.find((a) => a.id === id)?.dailyProgress?.towerSpeedFpm) || 0) || 0)
      : entry.value;
  }

  return {
    evalReady,
    earliestMeasureAt,
    hoursUntilReady: 0,
    measuredCount: rankedList.length,
    byAccountId
  };
}

export function evaluateAccountFarmDone({ account, runtime, settings, vnDate, nowMs = Date.now(), deferTower = false }) {
  const wantsTower = accountWantsTower(account);
  const onlyTower = Boolean(account?.autoConfig?.thapNeDon);
  const afterTower = !onlyTower && Boolean(account?.autoConfig?.afterDailyEnabled && account?.autoConfig?.thap && !account?.autoConfig?.afterDailyFarm);
  const towerDonePersisted = account?.dailyProgress?.towerDoneDate === vnDate;

  if (account?.dailyProgress?.farmDoneDate && account.dailyProgress.farmDoneDate === vnDate) {
    if (!wantsTower || towerDonePersisted || deferTower) {
      return { done: true, phase1Done: true, reason: 'ALREADY_DONE', waitingFor: [] };
    }
    if (!runtime || runtime.status !== 'RUNNING' || !runtime.autoInstalled) {
      return { done: false, phase1Done: true, reason: 'NOT_READY' };
    }
    const maxMsTower = Math.max(15, Number(settings?.maxMinutesPerAccount || 120)) * 60_000;
    if (runtime.startedAt && (nowMs - runtime.startedAt) >= maxMsTower) {
      return { done: true, phase1Done: true, reason: 'TIMEOUT', waitingFor: [] };
    }
    const telTower = runtime.telemetry || {};
    if (!runtime.startedAt || (nowMs - runtime.startedAt) < 60_000 || typeof telTower.dtDone !== 'boolean') {
      return { done: false, phase1Done: true, reason: 'SETTLING' };
    }
    if (telTower.towerDone === true) {
      return { done: true, phase1Done: true, reason: 'TOWER_COMPLETE', waitingFor: [] };
    }
    return { done: false, phase1Done: true, reason: 'TOWER_CLIMBING', waitingFor: ['Leo Tháp'] };
  }

  if (!runtime || runtime.status !== 'RUNNING' || !runtime.autoInstalled) {
    return { done: false, phase1Done: false, reason: 'NOT_READY' };
  }

  const maxMs = Math.max(15, Number(settings?.maxMinutesPerAccount || 120)) * 60_000;
  if (runtime.startedAt && (nowMs - runtime.startedAt) >= maxMs) {
    return { done: true, phase1Done: false, reason: 'TIMEOUT' };
  }

  const tel = runtime.telemetry || {};
  if (!runtime.startedAt || (nowMs - runtime.startedAt) < 60_000 || typeof tel.dtDone !== 'boolean') {
    return { done: false, phase1Done: false, reason: 'SETTLING' };
  }

  if (deferTower && onlyTower) {
    return { done: true, phase1Done: true, reason: 'DEFER_ONLY_TOWER', waitingFor: [] };
  }

  const ac = account.autoConfig || {};
  const needsTower = onlyTower || afterTower;

  const levelVal = typeof tel.level === 'number' && Number.isFinite(tel.level) ? tel.level : 0;
  const lowLevel = levelVal > 0 && levelVal < 20;

  const dtOk = onlyTower || ac.dt === false || lowLevel || tel.dtDone === true || String(tel.daTauQuest || '').includes('(Xong)');
  const pbOk = onlyTower || ac.pb === false || lowLevel || (
    tel.pbServerConfirmed === true
      ? (tel.pbDone === true && Number(tel.pbRem || 0) <= 0)
      : (tel.pbDone === true)
  );
  const pbMuOk = onlyTower || !ac.pbMu || lowLevel || tel.pbMuNotOpen === true || (
    tel.pbMuServerConfirmed === true
      ? (tel.pbMuDone === true && Number(tel.pbMuRem || 0) <= 0)
      : (tel.pbMuDone === true)
  );

  const knbCap = Math.min(1000, Math.max(0, Number(ac.knbMua) || 0));
  const hasAffordableField = typeof tel.knbAffordable === 'number' && Number.isFinite(tel.knbAffordable);
  const settledForAffordable = tel.knbServerConfirmed === true || tel.knbSynced === true || (nowMs - runtime.startedAt) >= 120_000;
  const cantAffordSynced = hasAffordableField
    ? (tel.knbAffordable <= 0 && settledForAffordable)
    : (typeof tel.goldNow === 'number' && tel.goldNow < 10000 && settledForAffordable);
  const tgdHeldNextCycle = Boolean(ac.theGiaoDich && tel.smartTgdState === 'HOLD_NEXT_CYCLE');
  const tgdWaitNoon = Boolean(ac.theGiaoDich && tel.smartTgdState === 'WAIT_NOON');
  const knbOk = tel.knbServerConfirmed === true
    ? (
      onlyTower ||
      knbCap === 0 ||
      lowLevel ||
      tgdHeldNextCycle ||
      Number(tel.knbDone || 0) >= Math.min(knbCap, 1000) ||
      tel.knbRem === 0 ||
      (hasAffordableField && tel.knbAffordable <= 0)
    )
    : (
      onlyTower ||
      knbCap === 0 ||
      lowLevel ||
      tgdHeldNextCycle ||
      tel.knbFlagDone === true ||
      Number(tel.knbDone || 0) >= knbCap ||
      tel.knbRem === 0 ||
      cantAffordSynced
    );

  const needsDhb =
    !onlyTower &&
    Array.isArray(ac.doiNguyenLieu) &&
    ac.doiNguyenLieu.some((x) => normNoAccent(x).includes('dai hong bao'));
  const dhbExchangedOk = tel.evServerConfirmed === true
    ? (
      !needsDhb ||
      tel.evActive === false ||
      Number(tel.dhbDone || 0) >= 1 ||
      tel.evAllDone === true ||
      String(tel.daiHongBao || '').startsWith('1/')
    )
    : (
      !needsDhb ||
      Number(tel.dhbDone || 0) >= 1 ||
      tel.evAllDone === true ||
      tel.dhbUnavailable === true ||
      String(tel.daiHongBao || '').startsWith('1/')
    );

  const dhbOpenedOk = onlyTower || ac.dungDaiHongBao === false || Number(tel.dhbInBag || 0) === 0;
  const ldOk = onlyTower || !ac.lienDau || lowLevel || tel.lienDauDone === true;
  const tbkOk = onlyTower || !ac.tbk || lowLevel || tel.tbkDone === true;
  const stOk = onlyTower || !ac.st || lowLevel || tel.stDone === true;
  const quaOk = onlyTower || !ac.qua || tel.quaDone !== false;
  const khanOk = onlyTower || !ac.khan || lowLevel || tel.khanDone !== false;

  const phase1Done = dtOk && pbOk && pbMuOk && knbOk && dhbExchangedOk && dhbOpenedOk && ldOk && tbkOk && stOk && quaOk && khanOk;
  const effectiveNeedTower = needsTower && !deferTower;
  const towerOk = !effectiveNeedTower || towerDonePersisted || tel.towerDone === true;

  if (tgdWaitNoon && dtOk && pbOk && pbMuOk && dhbExchangedOk && ldOk && tbkOk && stOk && quaOk && khanOk) {
    return {
      done: true,
      phase1Done: false,
      reason: 'DEFER_TGD_12H',
      checks: { dtOk, pbOk, pbMuOk, knbOk, dhbExchangedOk, dhbOpenedOk, ldOk, tbkOk, stOk, quaOk, khanOk, towerOk },
      waitingFor: ['Chờ TGD 12:00']
    };
  }

  const waitingFor = [];
  if (!dtOk) waitingFor.push('DT');
  if (!pbOk) waitingFor.push(Number(tel.pbRem || 0) > 0 ? `PB (còn ${tel.pbRem})` : 'PB');
  if (!pbMuOk) waitingFor.push(Number(tel.pbMuRem || 0) > 0 ? `PB MU (còn ${tel.pbMuRem})` : 'PB MU');
  if (!knbOk) waitingFor.push('KNB');
  if (!dhbExchangedOk) waitingFor.push('ĐHB');
  if (!dhbOpenedOk) waitingFor.push(Number(tel.dhbInBag || 0) > 0 ? `Mở ĐHB (${tel.dhbInBag})` : 'Mở ĐHB');
  if (!ldOk) waitingFor.push('Liên Đấu');
  if (!tbkOk) waitingFor.push(Number(tel.tbkRemMin || 0) > 0 ? `TBK (${tel.tbkRemMin}p)` : 'TBK');
  if (!stOk) waitingFor.push(Number(tel.stLb || 0) > 0 ? `Sát Thủ (${tel.stLb} LB)` : 'Sát Thủ');
  if (!quaOk) waitingFor.push('Quà');
  if (!khanOk) waitingFor.push('Khấn');
  if (!towerOk) waitingFor.push('Leo Tháp');

  if (waitingFor.length === 0) {
    const completeReason = (deferTower && afterTower)
      ? 'DAILY_COMPLETE_DEFER_TOWER'
      : (needsTower ? 'TOWER_COMPLETE' : 'COMPLETE');
    return {
      done: true,
      phase1Done,
      reason: completeReason,
      checks: { dtOk, pbOk, pbMuOk, knbOk, dhbExchangedOk, dhbOpenedOk, ldOk, tbkOk, stOk, quaOk, khanOk, towerOk },
      waitingFor
    };
  }
  return {
    done: false,
    phase1Done,
    reason: (phase1Done && afterTower && !towerOk && !deferTower) ? 'TOWER_CLIMBING' : 'IN_PROGRESS',
    checks: { dtOk, pbOk, pbMuOk, knbOk, dhbExchangedOk, dhbOpenedOk, ldOk, tbkOk, stOk, quaOk, khanOk, towerOk },
    waitingFor
  };
}

export function hasIncompleteServerConfirmedDaily(account, tel = {}) {
  if (!account || !tel || typeof tel !== 'object' || typeof tel.dtDone !== 'boolean') {
    return { incomplete: false, reasons: [] };
  }
  const ac = account.autoConfig || {};
  if (ac.thapNeDon) return { incomplete: false, reasons: [] };
  const levelVal = typeof tel.level === 'number' && Number.isFinite(tel.level) ? tel.level : 0;
  const lowLevel = levelVal > 0 && levelVal < 20;
  const reasons = [];

  if (ac.dt !== false && !lowLevel && tel.dtDone === false && typeof tel.daTauQuest === 'string' && !tel.daTauQuest.includes('(Xong)')) {
    reasons.push(`DT (${tel.daTauQuest})`);
  }
  if (ac.pb !== false && !lowLevel && tel.pbServerConfirmed === true && (tel.pbDone === false || Number(tel.pbRem || 0) > 0)) {
    reasons.push(Number(tel.pbRem || 0) > 0 ? `PB (còn ${tel.pbRem})` : 'PB');
  }
  if (ac.pbMu && !lowLevel && tel.pbMuNotOpen !== true && tel.pbMuServerConfirmed === true && (tel.pbMuDone === false || Number(tel.pbMuRem || 0) > 0)) {
    reasons.push(Number(tel.pbMuRem || 0) > 0 ? `PB MU (còn ${tel.pbMuRem})` : 'PB MU');
  }
  const knbCap = Math.min(1000, Math.max(0, Number(ac.knbMua) || 0));
  if (knbCap > 0 && !lowLevel && tel.knbServerConfirmed === true && Number(tel.knbDone || 0) < knbCap &&
      (tel.knbRem === null || tel.knbRem === undefined || Number(tel.knbRem) > 0) &&
      (typeof tel.knbAffordable !== 'number' || tel.knbAffordable > 0)) {
    reasons.push(`KNB (${tel.knbDone || 0}/${knbCap})`);
  }
  const needsDhb = Array.isArray(ac.doiNguyenLieu) && ac.doiNguyenLieu.some((x) => normNoAccent(x).includes('dai hong bao'));
  if (needsDhb && tel.evServerConfirmed === true && tel.evActive === true && Number(tel.dhbDone || 0) < 1 && tel.evAllDone !== true) {
    reasons.push('ĐHB (0/1)');
  }
  if (ac.dungDaiHongBao !== false && tel.dhbBagServerConfirmed === true && Number(tel.dhbInBag || 0) > 0) {
    reasons.push(`Mở ĐHB (${tel.dhbInBag})`);
  }
  if (ac.tbk && !lowLevel && tel.tbkServerConfirmed === true && tel.tbkDone === false) {
    reasons.push(Number(tel.tbkRemMin || 0) > 0 ? `TBK (${tel.tbkRemMin}p)` : 'TBK');
  }
  if (ac.st && !lowLevel && tel.stDone === false && Number(tel.stLb || 0) > 0) {
    reasons.push(`Sát Thủ (${tel.stLb} LB)`);
  }
  if (ac.lienDau && !lowLevel && tel.lienDauDone === false && Number(tel.lienDauRem || 0) > 0) {
    reasons.push(`Liên Đấu (${tel.lienDauRem})`);
  }
  return { incomplete: reasons.length > 0, reasons };
}

export function selectNextAccountsForDynamicQueue({
  accounts = [],
  runningIds = new Set(),
  pausedIds = new Set(),
  manualPausedIds = new Set(),
  proxyGroups = [],
  settings = {},
  vnDate = '',
  pendingMainMailSweep = false,
  towerSlowCooldownUntil = new Map(),
  ipCooldownUntil = new Map(),
  ignoreGroupCap = false,
  nowMs = Date.now()
}) {
  const globalMaxPerIp = Math.max(1, Math.min(MAX_ACCOUNTS_PER_IP, Number(settings.maxAccountsPerIp) || MAX_ACCOUNTS_PER_IP));
  const globalCap = Number(settings.maxConcurrentTabs) > 0 ? Number(settings.maxConcurrentTabs) : Infinity;
  const groupsById = new Map(proxyGroups.map((g) => [g.id, g]));

  const activeIds = new Set([...runningIds, ...pausedIds]);
  const onlineByGroup = new Map();
  let totalOnline = 0;

  for (const acc of accounts) {
    if (!activeIds.has(acc.id)) continue;
    totalOnline++;
    const pid = groupsById.has(acc.proxyGroupId) ? acc.proxyGroupId : 'direct';
    onlineByGroup.set(pid, (onlineByGroup.get(pid) || 0) + 1);
  }

  const remainingTodayCount = accounts.filter((a) => !manualPausedIds.has(a.id) && accountNeedsPhase1Daily(a, vnDate)).length;
  const evalInfo = computeTowerSpeedEvaluation(accounts, vnDate, nowMs);
  const inTowerPhase = remainingTodayCount === 0;

  const isKeepAll = settings?.schedulerMode === 'KEEP_ALL_RUNNING';
  const vnClock = getVnClock(nowMs);
  const eligibleIdle = accounts.filter((a) => {
    if (!a.enabled || activeIds.has(a.id) || manualPausedIds.has(a.id)) return false;
    if ((ipCooldownUntil.get(a.id) || 0) > nowMs) return false;
    const defUntil = Number(a.dailyProgress?.tgdDeferredUntilMs || 0);
    if (!isKeepAll && !a.keepRunningAfterDaily && defUntil > nowMs) return false;
    return true;
  });
  const seenCandidate = new Set();
  const orderedCandidates = [];

  // 1. MAIN accounts missing charName & not done today first
  for (const acc of eligibleIdle) {
    if (acc.role === 'MAIN' && !acc.charName && acc.dailyProgress?.farmDoneDate !== vnDate) {
      seenCandidate.add(acc.id);
      orderedCandidates.push({ account: acc, mailSweepOnly: false });
    }
  }
  // 2. Option 1: Accounts marked keepRunningAfterDaily reopen FIRST
  for (const acc of eligibleIdle) {
    if (seenCandidate.has(acc.id)) continue;
    if (acc.keepRunningAfterDaily) {
      seenCandidate.add(acc.id);
      orderedCandidates.push({ account: acc, mailSweepOnly: false });
    }
  }
  // 3. Phase 1: Accounts that still need to complete daily farm today (priority before Tower!)
  // Trước 12:00 trưa: ưu tiên acc đang giữ Thẻ GD còn hạn của hôm trước chạy sớm để kịp dùng miễn phí trước khi hết hạn lúc 12h
  const phase1Pool = eligibleIdle
    .map((acc, idx) => ({ acc, idx }))
    .filter(({ acc }) => !seenCandidate.has(acc.id) && accountNeedsPhase1Daily(acc, vnDate));
  if (vnClock.curMin < 720) {
    phase1Pool.sort((a, b) => {
      const aHasTgd = (Number(a.acc.dailyProgress?.tgdUntilMs || 0) > nowMs + 120_000) ? 0 : 1;
      const bHasTgd = (Number(b.acc.dailyProgress?.tgdUntilMs || 0) > nowMs + 120_000) ? 0 : 1;
      if (aHasTgd !== bHasTgd) return aHasTgd - bHasTgd;
      return a.idx - b.idx;
    });
  }
  for (const { acc } of phase1Pool) {
    seenCandidate.add(acc.id);
    orderedCandidates.push({ account: acc, mailSweepOnly: false });
  }
  // 4. Pending MAIN mail sweep if requested (after Clones finish & send mail)
  if (pendingMainMailSweep) {
    for (const acc of eligibleIdle) {
      if (seenCandidate.has(acc.id)) continue;
      if (acc.role === 'MAIN') {
        seenCandidate.add(acc.id);
        orderedCandidates.push({ account: acc, mailSweepOnly: true });
      }
    }
  }
  // 5. Phase 2 (Cuốn chiếu liên tục): fill remaining free slots with Tower climbers immediately without waiting for all Phase 1 accounts
  const towerRankScore = (acc) => {
    const fpm = Number(acc.dailyProgress?.towerSpeedFpm || 0);
    const measuredDate = String(acc.dailyProgress?.towerSpeedDate || '');
    if (fpm > 0) return fpm;
    return measuredDate ? 0 : Number.POSITIVE_INFINITY;
  };
  const towerCandidates = eligibleIdle
    .map((acc, idx) => ({ acc, idx }))
    .filter(({ acc }) => !seenCandidate.has(acc.id) && accountWantsTower(acc) && acc.dailyProgress?.towerDoneDate !== vnDate)
    .sort((a, b) => {
      const coolA = (towerSlowCooldownUntil.get(a.acc.id) || 0) > nowMs ? 1 : 0;
      const coolB = (towerSlowCooldownUntil.get(b.acc.id) || 0) > nowMs ? 1 : 0;
      if (coolA !== coolB) return coolA - coolB;
      if (evalInfo.evalReady) {
        const sA = towerRankScore(a.acc);
        const sB = towerRankScore(b.acc);
        if (sA !== sB) return sB - sA;
      }
      return a.idx - b.idx;
    });
  for (const { acc } of towerCandidates) {
    seenCandidate.add(acc.id);
    orderedCandidates.push({ account: acc, mailSweepOnly: false });
  }
  // 6. KEEP_ALL_RUNNING: fill remaining slots with all remaining enabled non-paused accounts
  if (isKeepAll) {
    for (const acc of eligibleIdle) {
      if (seenCandidate.has(acc.id)) continue;
      seenCandidate.add(acc.id);
      orderedCandidates.push({ account: acc, mailSweepOnly: false });
    }
  }

  const toStart = [];
  for (const item of orderedCandidates) {
    if (totalOnline >= globalCap) break;
    const pid = groupsById.has(item.account.proxyGroupId) ? item.account.proxyGroupId : 'direct';
    const group = groupsById.get(pid) || { id: pid, maxOnline: globalMaxPerIp };
    const groupCap = Math.max(1, Math.min(globalMaxPerIp, Number(group.maxOnline) || globalMaxPerIp, MAX_ACCOUNTS_PER_IP));
    const curGroupCount = onlineByGroup.get(pid) || 0;
    if (!ignoreGroupCap && curGroupCount >= groupCap) continue;

    toStart.push(item);
    totalOnline++;
    onlineByGroup.set(pid, curGroupCount + 1);
  }

  return { toStart, remainingTodayCount, inTowerPhase };
}

export function selectTowerSpeedSwapPlan({
  accounts = [],
  runningAccounts = [],
  runtimesById = new Map(),
  pausedIds = new Set(),
  proxyGroups = [],
  settings = {},
  vnDate = '',
  towerSlowCooldownUntil = new Map(),
  nowMs = Date.now()
}) {
  if (settings?.schedulerMode === 'KEEP_ALL_RUNNING') {
    return { swaps: [] };
  }
  // Sau 1 ngày đánh giá tốc độ mới bắt đầu hoán đổi ưu tiên acc nhanh nhường slot acc chậm
  const evalInfo = computeTowerSpeedEvaluation(accounts, vnDate, nowMs);
  if (!evalInfo.evalReady) {
    return { swaps: [] };
  }

  const globalMaxPerIp = Math.max(1, Math.min(MAX_ACCOUNTS_PER_IP, Number(settings.maxAccountsPerIp) || MAX_ACCOUNTS_PER_IP));
  const groupsById = new Map(proxyGroups.map((g) => [g.id, g]));
  const runningIds = new Set(runningAccounts.map((a) => a.id));
  const activeIds = new Set([...runningIds, ...pausedIds]);

  const onlineByGroup = new Map();
  for (const acc of accounts) {
    if (!activeIds.has(acc.id)) continue;
    const pid = groupsById.has(acc.proxyGroupId) ? acc.proxyGroupId : 'direct';
    onlineByGroup.set(pid, (onlineByGroup.get(pid) || 0) + 1);
  }

  const waitingChallengers = accounts
    .map((acc, idx) => ({ acc, idx }))
    .filter(({ acc }) =>
      acc.enabled &&
      !activeIds.has(acc.id) &&
      accountWantsTower(acc) &&
      acc.dailyProgress?.towerDoneDate !== vnDate &&
      (towerSlowCooldownUntil.get(acc.id) || 0) <= nowMs
    )
    .map(({ acc, idx }) => {
      const fpm = Number(acc.dailyProgress?.towerSpeedFpm || 0);
      const isUnmeasured = fpm <= 0 && !String(acc.dailyProgress?.towerSpeedDate || '');
      return { acc, idx, fpm, isUnmeasured };
    })
    .filter((c) => c.fpm > 0 || c.isUnmeasured)
    .sort((a, b) => {
      if (a.isUnmeasured !== b.isUnmeasured) return a.isUnmeasured ? -1 : 1;
      if (a.fpm !== b.fpm) return b.fpm - a.fpm;
      return a.idx - b.idx;
    });

  if (waitingChallengers.length === 0) return { swaps: [] };

  const getRt = (id) => (runtimesById instanceof Map ? runtimesById.get(id) : runtimesById[id]);
  const slowRunning = [];
  for (const acc of runningAccounts) {
    if (pausedIds.has(acc.id) || acc.keepRunningAfterDaily) continue;
    if (!accountWantsTower(acc) || acc.dailyProgress?.towerDoneDate === vnDate) continue;
    const rt = getRt(acc.id);
    if (!rt || rt.status !== 'RUNNING' || rt.finishingOut) continue;
    if (!rt.towerSampleReady || typeof rt.towerLiveFpm !== 'number' || rt.towerLiveFpm < 0) continue;
    const curFloor = Number(rt.towerLatestFloor ?? -1);
    if (curFloor >= TOWER_PROTECT_FLOOR) continue;
    slowRunning.push({
      acc,
      rt,
      fpm: rt.towerLiveFpm,
      pid: groupsById.has(acc.proxyGroupId) ? acc.proxyGroupId : 'direct'
    });
  }

  if (slowRunning.length === 0) return { swaps: [] };
  slowRunning.sort((a, b) => a.fpm - b.fpm);

  const swaps = [];
  const usedSlowIds = new Set();
  let probeUsed = false;

  for (const chal of waitingChallengers) {
    const chalPid = groupsById.has(chal.acc.proxyGroupId) ? chal.acc.proxyGroupId : 'direct';
    const chalGroup = groupsById.get(chalPid) || { id: chalPid, maxOnline: globalMaxPerIp };
    const chalCap = Math.max(1, Math.min(globalMaxPerIp, Number(chalGroup.maxOnline) || globalMaxPerIp, MAX_ACCOUNTS_PER_IP));
    const chalGroupHasSpace = (onlineByGroup.get(chalPid) || 0) < chalCap;

    const matchSlow = slowRunning.find((s) => {
      if (usedSlowIds.has(s.acc.id)) return false;
      if (s.pid !== chalPid && !chalGroupHasSpace) return false;
      if (chal.isUnmeasured) {
        if (probeUsed) return false;
        const elapsedMs = s.rt.towerMeasureStartAt > 0 ? (nowMs - s.rt.towerMeasureStartAt) : 0;
        return elapsedMs >= 5 * 60_000 || s.fpm < 2.0;
      }
      return chal.fpm >= s.fpm * TOWER_MIN_SPEED_GAIN_RATIO && (chal.fpm - s.fpm) >= TOWER_MIN_SPEED_GAIN_ABS;
    });

    if (!matchSlow) continue;
    usedSlowIds.add(matchSlow.acc.id);
    if (chal.isUnmeasured) probeUsed = true;
    onlineByGroup.set(matchSlow.pid, Math.max(0, (onlineByGroup.get(matchSlow.pid) || 1) - 1));
    onlineByGroup.set(chalPid, (onlineByGroup.get(chalPid) || 0) + 1);
    swaps.push({
      stopAccount: matchSlow.acc,
      startAccount: chal.acc,
      stopFpm: matchSlow.fpm,
      startFpm: chal.fpm,
      isProbe: chal.isUnmeasured
    });
  }

  return { swaps };
}

export function selectBossHkWavePlan({
  accounts = [],
  runningAccounts = [],
  pausedIds = new Set(),
  manualPausedIds = new Set(),
  timedOutIds = new Set(),
  proxyGroups = [],
  settings = {},
  bossWindow = { active: false, slotId: '' },
  vnDate = ''
}) {
  const groupsById = new Map(proxyGroups.map((g) => [g.id, g]));
  const enabledAccounts = accounts.filter((a) => a.enabled && !manualPausedIds.has(a.id));
  const activeGroupIds = new Set(
    enabledAccounts.map((a) => (groupsById.has(a.proxyGroupId) ? a.proxyGroupId : 'direct'))
  );
  const activeGroupCount = activeGroupIds.size;

  const modeSetting = settings?.bossHkMode || 'AUTO';
  const effectiveMode = modeSetting === 'AUTO'
    ? (activeGroupCount > 1 ? 'ALL_GROUPS_BURST' : 'RELAY_WAVE')
    : (['RELAY_WAVE', 'ALL_GROUPS_BURST'].includes(modeSetting) ? modeSetting : 'RELAY_WAVE');

  const baseMaxTabs = Number(settings?.maxConcurrentTabs || 0);
  const burstMaxTabs = Math.max(8, Number(settings?.bossHkBurstMaxTabs || 16));
  const smartScale = Boolean(settings?.smartScale8to16);
  const globalBossCap = (effectiveMode === 'ALL_GROUPS_BURST' || smartScale)
    ? Math.max(baseMaxTabs || MAX_ACCOUNTS_PER_IP, burstMaxTabs)
    : (baseMaxTabs > 0 ? baseMaxTabs : MAX_ACCOUNTS_PER_IP);

  const targetSlotId = normalizeSlotId(bossWindow?.slotId || '');
  const hasClearedSlot = (acc) => {
    if (!targetSlotId) return false;
    if (acc.dailyProgress?.bossHkKillsDate !== vnDate) return false;
    const list = acc.dailyProgress?.bossHkSlotsDone || [];
    return list.some((s) => normalizeSlotId(s) === targetSlotId);
  };
  const killsToday = (acc) => (
    acc.dailyProgress?.bossHkKillsDate === vnDate
      ? (Number(acc.dailyProgress?.bossHkKillsToday) || 0)
      : 0
  );

  let doneCount = 0;
  let pendingCount = 0;
  for (const acc of enabledAccounts) {
    if (hasClearedSlot(acc)) doneCount++;
    else pendingCount++;
  }

  const runningIds = new Set(runningAccounts.map((a) => a.id));
  const activeIds = new Set([...runningIds, ...pausedIds]);

  // Sort pending idle accounts: non-timed-out first, then fewest kills today,
  // pinned keepRunningAfterDaily neutral/priority, and unpinned fastest Boss killers first -> slowest last
  const bossSpeedScore = (acc) => {
    const avg = Number(acc.dailyProgress?.bossAvgSec || 0);
    return avg > 0 ? avg : 0; // unmeasured (0) logs early to capture speed, then fastest -> slowest
  };
  const pendingIdle = enabledAccounts
    .map((acc, idx) => ({ acc, idx }))
    .filter(({ acc }) => !activeIds.has(acc.id) && !hasClearedSlot(acc))
    .sort((a, b) => {
      const tDiff = (timedOutIds.has(a.acc.id) ? 1 : 0) - (timedOutIds.has(b.acc.id) ? 1 : 0);
      if (tDiff !== 0) return tDiff;
      const kDiff = killsToday(a.acc) - killsToday(b.acc);
      if (kDiff !== 0) return kDiff;
      const pinA = a.acc.keepRunningAfterDaily ? 0 : 1;
      const pinB = b.acc.keepRunningAfterDaily ? 0 : 1;
      if (pinA !== pinB) return pinA - pinB;
      if (!a.acc.keepRunningAfterDaily && !b.acc.keepRunningAfterDaily) {
        const sA = bossSpeedScore(a.acc);
        const sB = bossSpeedScore(b.acc);
        if (sA !== sB) return sA - sB;
      }
      return a.idx - b.idx;
    })
    .map((x) => x.acc);

  const pendingGroupsNeedSlot = new Set(
    pendingIdle.map((a) => (groupsById.has(a.proxyGroupId) ? a.proxyGroupId : 'direct'))
  );

  const totalCurrentOnline = runningAccounts.length + accounts.filter((a) => !runningIds.has(a.id) && pausedIds.has(a.id)).length;
  const globalNeedSlots = pendingIdle.length > 0 && totalCurrentOnline >= globalBossCap;

  const toStop = [];
  if (pendingIdle.length > 0) {
    const doneRunning = runningAccounts
      .filter((rAcc) => !pausedIds.has(rAcc.id) && hasClearedSlot(rAcc))
      .sort((a, b) => (a.keepRunningAfterDaily ? 1 : 0) - (b.keepRunningAfterDaily ? 1 : 0));
    for (const rAcc of doneRunning) {
      const pid = groupsById.has(rAcc.proxyGroupId) ? rAcc.proxyGroupId : 'direct';
      if (pendingGroupsNeedSlot.has(pid) || globalNeedSlots) {
        toStop.push(rAcc);
      }
    }
  }

  const stopIds = new Set(toStop.map((a) => a.id));
  const simulatedOnline = [];
  for (const acc of accounts) {
    if (stopIds.has(acc.id)) continue;
    if (runningIds.has(acc.id) || pausedIds.has(acc.id)) {
      simulatedOnline.push(acc);
    }
  }

  const toStart = [];
  for (const acc of pendingIdle) {
    if (simulatedOnline.length >= globalBossCap) break;
    const guard = canStartAccountOnIp({
      targetAccount: acc,
      runningAccounts: simulatedOnline,
      proxyGroups,
      settings
    });
    if (!guard.allowed) continue;
    toStart.push(acc);
    simulatedOnline.push(acc);
  }

  return {
    effectiveMode,
    globalBossCap,
    doneCount,
    pendingCount,
    totalEnabled: enabledAccounts.length,
    pendingQueueIds: pendingIdle.map((a) => a.id),
    toStop,
    toStart
  };
}

export function computeQueueOrderPreview({
  accounts = [],
  runningIds = new Set(),
  pausedIds = new Set(),
  manualPausedIds = new Set(),
  timedOutIds = new Set(),
  proxyGroups = [],
  settings = {},
  bossWindow = { active: false, slotId: '' },
  vnDate = '',
  pendingMainMailSweep = false,
  towerSlowCooldownUntil = new Map(),
  ignoreGroupCap = false,
  nowMs = Date.now()
}) {
  const towerEval = computeTowerSpeedEvaluation(accounts, vnDate, nowMs);
  const bossEval = computeBossSpeedEvaluation(accounts);
  const dynSettings = { ...settings, maxConcurrentTabs: 0 };
  const dynFull = selectNextAccountsForDynamicQueue({
    accounts,
    runningIds,
    pausedIds,
    manualPausedIds,
    proxyGroups,
    settings: dynSettings,
    vnDate,
    pendingMainMailSweep,
    towerSlowCooldownUntil,
    ignoreGroupCap: true,
    nowMs
  });

  const dailyQueue = [];
  for (const item of dynFull.toStart) {
    const a = item.account;
    const isPhase2Tower = !a.keepRunningAfterDaily && !accountNeedsPhase1Daily(a, vnDate) && accountWantsTower(a);
    let groupTag = 'DAILY';
    if (a.role === 'MAIN' && item.mailSweepOnly) groupTag = 'MAIN_MAIL';
    else if (a.keepRunningAfterDaily) groupTag = 'PINNED';
    else if (isPhase2Tower) groupTag = 'TOWER';
    else if (settings?.schedulerMode === 'KEEP_ALL_RUNNING' && !accountNeedsPhase1Daily(a, vnDate)) groupTag = 'KEEP_ALL';
    dailyQueue.push({
      id: a.id,
      username: a.username,
      charName: a.charName || '',
      sectShort: a.sectShort || '',
      role: a.role,
      keepRunning: Boolean(a.keepRunningAfterDaily),
      groupTag,
      towerTier: towerEval.byAccountId.get(a.id) || null
    });
  }

  const runningAccounts = accounts.filter((a) => runningIds.has(a.id) && !pausedIds.has(a.id));
  const bossPlan = selectBossHkWavePlan({
    accounts,
    runningAccounts,
    pausedIds,
    manualPausedIds,
    timedOutIds,
    proxyGroups,
    settings,
    bossWindow,
    vnDate
  });
  const accMap = new Map(accounts.map((a) => [a.id, a]));
  const bossQueue = (bossPlan.pendingQueueIds || []).map((id) => {
    const a = accMap.get(id);
    if (!a) return null;
    return {
      id: a.id,
      username: a.username,
      charName: a.charName || '',
      sectShort: a.sectShort || '',
      role: a.role,
      keepRunning: Boolean(a.keepRunningAfterDaily),
      bossTier: bossEval.byAccountId.get(a.id) || null
    };
  }).filter(Boolean);

  return { dailyQueue, bossQueue, towerEval, bossEval };
}
