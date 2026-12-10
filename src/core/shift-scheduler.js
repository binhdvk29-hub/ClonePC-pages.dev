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

    // Reserve slots for pinned MAIN accounts on this same IP (at most cap - 1 if clones exist)
    const pinnedMains = clones.length > 0 ? mains.slice(0, Math.max(0, cap - 1)) : mains.slice(0, cap);
    const overflowMains = mains.slice(pinnedMains.length);
    const rotatable = [...clones, ...overflowMains];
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
