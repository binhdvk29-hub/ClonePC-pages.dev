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
  const cap = Math.max(1, Math.min(globalCap, Number(group.maxOnline) || globalCap, MAX_ACCOUNTS_PER_IP));

  const onlineSameIp = runningAccounts.filter(
    (a) => a.id !== targetAccount.id && (a.proxyGroupId || 'direct') === pid
  );
  if (onlineSameIp.length >= cap) {
    return {
      allowed: false,
      current: onlineSameIp.length,
      cap,
      reason: `Nhóm IP "${group.name || pid}" đã đủ ${onlineSameIp.length}/${cap} acc online (giới hạn game <= 8 acc/IP).`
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

export function evaluateAccountFarmDone({ account, runtime, settings, vnDate, nowMs = Date.now() }) {
  if (account?.dailyProgress?.farmDoneDate && account.dailyProgress.farmDoneDate === vnDate) {
    return { done: true, reason: 'ALREADY_DONE' };
  }
  if (!runtime || runtime.status !== 'RUNNING' || !runtime.autoInstalled) {
    return { done: false, reason: 'NOT_READY' };
  }

  const maxMs = Math.max(15, Number(settings?.maxMinutesPerAccount || 120)) * 60_000;
  if (runtime.startedAt && (nowMs - runtime.startedAt) >= maxMs) {
    return { done: true, reason: 'TIMEOUT' };
  }

  const tel = runtime.telemetry || {};
  if (!runtime.startedAt || (nowMs - runtime.startedAt) < 60_000 || typeof tel.dtDone !== 'boolean') {
    return { done: false, reason: 'SETTLING' };
  }

  const ac = account.autoConfig || {};
  const onlyTower = Boolean(ac.thapNeDon);
  const afterTower = !onlyTower && Boolean(ac.afterDailyEnabled && ac.thap && !ac.afterDailyFarm);
  const needsTower = onlyTower || afterTower;

  const levelVal = typeof tel.level === 'number' && Number.isFinite(tel.level) ? tel.level : 0;
  const lowLevel = levelVal > 0 && levelVal < 20;

  const dtOk = onlyTower || ac.dt === false || lowLevel || tel.dtDone === true || String(tel.daTauQuest || '').includes('(Xong)');
  const pbOk = onlyTower || ac.pb === false || tel.pbDone === true;

  const knbCap = Math.min(1000, Math.max(0, Number(ac.knbMua) || 0));
  const hasAffordableField = typeof tel.knbAffordable === 'number' && Number.isFinite(tel.knbAffordable);
  const settledForAffordable = tel.knbSynced === true || (nowMs - runtime.startedAt) >= 120_000;
  const cantAffordSynced = hasAffordableField
    ? (tel.knbAffordable <= 0 && settledForAffordable)
    : (typeof tel.goldNow === 'number' && tel.goldNow < 10000);
  const knbOk =
    onlyTower ||
    knbCap === 0 ||
    lowLevel ||
    tel.knbFlagDone === true ||
    Number(tel.knbDone || 0) >= knbCap ||
    tel.knbRem === 0 ||
    cantAffordSynced;

  const needsDhb =
    !onlyTower &&
    Array.isArray(ac.doiNguyenLieu) &&
    ac.doiNguyenLieu.some((x) => normNoAccent(x).includes('dai hong bao'));
  const dhbExchangedOk =
    !needsDhb ||
    Number(tel.dhbDone || 0) >= 1 ||
    tel.evAllDone === true ||
    tel.dhbUnavailable === true ||
    String(tel.daiHongBao || '').startsWith('1/');

  const dhbOpenedOk = onlyTower || ac.dungDaiHongBao === false || Number(tel.dhbInBag || 0) === 0;
  const towerOk = !needsTower || tel.towerDone === true;

  const waitingFor = [];
  if (!dtOk) waitingFor.push('DT');
  if (!pbOk) waitingFor.push('PB');
  if (!knbOk) waitingFor.push('KNB');
  if (!dhbExchangedOk) waitingFor.push('ĐHB');
  if (!dhbOpenedOk) waitingFor.push('Mở ĐHB');
  if (!towerOk) waitingFor.push('Leo Tháp');

  if (waitingFor.length === 0) {
    return { done: true, reason: 'COMPLETE', checks: { dtOk, pbOk, knbOk, dhbExchangedOk, dhbOpenedOk, towerOk }, waitingFor };
  }
  return {
    done: false,
    reason: 'IN_PROGRESS',
    checks: { dtOk, pbOk, knbOk, dhbExchangedOk, dhbOpenedOk, towerOk },
    waitingFor
  };
}

export function selectNextAccountsForDynamicQueue({
  accounts = [],
  runningIds = new Set(),
  pausedIds = new Set(),
  proxyGroups = [],
  settings = {},
  vnDate = '',
  pendingMainMailSweep = false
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

  const remainingTodayCount = accounts.filter(
    (a) => a.enabled && a.dailyProgress?.farmDoneDate !== vnDate
  ).length;

  const eligibleIdle = accounts.filter((a) => a.enabled && !activeIds.has(a.id));
  const seenCandidate = new Set();
  const orderedCandidates = [];

  // 1. MAIN accounts missing charName & not done today first
  for (const acc of eligibleIdle) {
    if (acc.role === 'MAIN' && !acc.charName && acc.dailyProgress?.farmDoneDate !== vnDate) {
      seenCandidate.add(acc.id);
      orderedCandidates.push({ account: acc, mailSweepOnly: false });
    }
  }
  // 2. Option 1: Accounts marked keepRunningAfterDaily reopen FIRST (after Boss HK or when slot frees)
  for (const acc of eligibleIdle) {
    if (seenCandidate.has(acc.id)) continue;
    if (acc.keepRunningAfterDaily) {
      seenCandidate.add(acc.id);
      orderedCandidates.push({ account: acc, mailSweepOnly: false });
    }
  }
  // 3. Accounts that still need to complete daily farm today
  for (const acc of eligibleIdle) {
    if (seenCandidate.has(acc.id)) continue;
    if (acc.dailyProgress?.farmDoneDate !== vnDate) {
      seenCandidate.add(acc.id);
      orderedCandidates.push({ account: acc, mailSweepOnly: false });
    }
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

  const toStart = [];
  for (const item of orderedCandidates) {
    if (totalOnline >= globalCap) break;
    const pid = groupsById.has(item.account.proxyGroupId) ? item.account.proxyGroupId : 'direct';
    const group = groupsById.get(pid) || { id: pid, maxOnline: globalMaxPerIp };
    const groupCap = Math.max(1, Math.min(globalMaxPerIp, Number(group.maxOnline) || globalMaxPerIp, MAX_ACCOUNTS_PER_IP));
    const curGroupCount = onlineByGroup.get(pid) || 0;
    if (curGroupCount >= groupCap) continue;

    toStart.push(item);
    totalOnline++;
    onlineByGroup.set(pid, curGroupCount + 1);
  }

  return { toStart, remainingTodayCount };
}

export function selectBossHkWavePlan({
  accounts = [],
  runningAccounts = [],
  pausedIds = new Set(),
  timedOutIds = new Set(),
  proxyGroups = [],
  settings = {},
  bossWindow = { active: false, slotId: '' },
  vnDate = ''
}) {
  const groupsById = new Map(proxyGroups.map((g) => [g.id, g]));
  const enabledAccounts = accounts.filter((a) => a.enabled);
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
  const globalBossCap = effectiveMode === 'ALL_GROUPS_BURST'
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

  // Sort pending idle accounts: non-timed-out first, then fewest kills today, then original order
  const pendingIdle = enabledAccounts
    .map((acc, idx) => ({ acc, idx }))
    .filter(({ acc }) => !activeIds.has(acc.id) && !hasClearedSlot(acc))
    .sort((a, b) => {
      const tDiff = (timedOutIds.has(a.acc.id) ? 1 : 0) - (timedOutIds.has(b.acc.id) ? 1 : 0);
      if (tDiff !== 0) return tDiff;
      const kDiff = killsToday(a.acc) - killsToday(b.acc);
      return kDiff !== 0 ? kDiff : a.idx - b.idx;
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
    toStop,
    toStart
  };
}
