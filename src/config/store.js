import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { MAX_WARP_TUNNELS, parseWireGuardConf } from '../core/auto-warp.js';

export const DEFAULT_GAME_URL = 'https://volamidle.pages.dev';
export const MAX_ACCOUNTS_PER_IP = 8;

export const EVENT_EXCHANGE_ITEMS = [
  { key: 'dhb', label: 'Đại Hồng Bao', desc: 'Mở ra KNB không khóa' },
  { key: 'hb', label: 'Hồng Bao', desc: 'Tiểu Hồng Bao (Bạc / KNB)' },
  { key: 'tt', label: 'Tiên Thảo Lộ', desc: 'x2 kinh nghiệm luyện công' },
  { key: 'ttsp', label: 'Tiên Thảo Lộ Đặc Biệt', desc: 'x2.5 kinh nghiệm cao cấp' },
  { key: 'qht', label: 'Quế Hoa Tửu', desc: 'Tăng may mắn / thuộc tính' }
];

const SECT_ALIAS_LIST = [
  { abbr: 'TL', label: 'Thiếu Lâm', keys: ['thieu lam', 'shaolin', 'sl'] },
  { abbr: 'TV', label: 'Thiên Vương', keys: ['thien vuong', 'tianwang', 'tw'] },
  { abbr: 'ĐM', label: 'Đường Môn', keys: ['duong mon', 'tangmen', 'tm', 'dm'] },
  { abbr: 'NĐ', label: 'Ngũ Độc', keys: ['ngu doc', 'wudu', 'nd'] },
  { abbr: 'NM', label: 'Nga Mi', keys: ['nga mi', 'nga my', 'emei', 'em', 'nm'] },
  { abbr: 'TY', label: 'Thúy Yên', keys: ['thuy yen', 'cuiyan', 'cy', 'ty'] },
  { abbr: 'CB', label: 'Cái Bang', keys: ['cai bang', 'gaibang', 'gb', 'cb'] },
  { abbr: 'TN', label: 'Thiên Nhẫn', keys: ['thien nhan', 'tianren', 'tr', 'tn'] },
  { abbr: 'VĐ', label: 'Võ Đang', keys: ['vo dang', 'wudang', 'wd', 'vd'] },
  { abbr: 'CL', label: 'Côn Lôn', keys: ['con lon', 'con luan', 'kunlun', 'kl', 'cl'] },
  { abbr: 'HS', label: 'Hoa Sơn', keys: ['hoa son', 'huashan', 'hs'] }
];

export function normalizeSectInfo({ sectShort = '', sectName = '', mainSkill = '' } = {}) {
  const fold = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  const cleanShort = String(sectShort || '').trim();
  const cleanSect = String(sectName || '').trim();
  const cleanSkill = String(mainSkill || '').trim();
  let matchedSect = null;
  const fName = fold(cleanSect);
  for (const s of SECT_ALIAS_LIST) {
    if (fName && s.keys.some((k) => fName === k || (k.length >= 4 && fName.includes(k)))) {
      matchedSect = s;
      break;
    }
  }
  const fShortLeft = fold(cleanShort.split('-')[0] || '');
  if (!matchedSect && fShortLeft) {
    for (const s of SECT_ALIAS_LIST) {
      if (s.keys.some((k) => fShortLeft === k)) {
        matchedSect = s;
        break;
      }
    }
  }
  const finalSectName = matchedSect ? matchedSect.label : cleanSect;
  let finalShort = cleanShort;
  if (matchedSect) {
    const parts = cleanShort.split('-');
    const skillPart = parts.length > 1 ? parts.slice(1).join('-').trim() : '';
    finalShort = skillPart ? `${matchedSect.abbr}-${skillPart}` : matchedSect.abbr;
  }
  return { sectShort: finalShort, sectName: finalSectName, mainSkill: cleanSkill };
}

export function normalizeTowerMode(rawMode, fallback = 'AUTO') {
  const m = String(rawMode ?? '').toUpperCase().trim();
  if (m === 'AUTO' || m === 'NORMAL' || m === 'ORBIT' || m === 'CORNER') return m;
  return fallback;
}

export function defaultAutoConfig(role = 'CLONE') {
  const isMain = String(role).toUpperCase() === 'MAIN';
  return {
    on: true,
    theGiaoDich: false,
    theGiaoDichPendingPush: false,
    dt: true,
    ldtMua: true,
    k2k: 0,
    pd: true,
    st: true,
    lbMua: 0,
    knbMua: 0,
    knbGiu: 0,
    qua: true,
    khan: true,
    ttl: true,
    ttlMua: false,
    tt2: true,
    tt2Mua: false,
    pb: true,
    pbMu: false,
    pbMuFloor: 0,
    pbMuClass: '',
    pbMuAutoSell: true,
    pbMuSellTier: 1,
    wb: false,
    afterDailyEnabled: !isMain,
    afterDailyFarm: !isMain,
    farmMap: 'Mạc Bắc Thảo Nguyên',
    thap: false,
    thapAfterMode: 'AUTO',
    thapNeDon: false,
    thapNeDonStyle: 'AUTO',
    thapOrbitSpeed: 'FAST',
    thapMainSkill: '',
    qht: false,
    qhtMua: false,
    tbkTinVat: false,
    bangLbdt: false,
    bangPd: false,
    doiNguyenLieu: [],
    dungDaiHongBao: true,
    tbk: true,
    stUseMax: 0,
    onlyTowerHetAction: 'FARM',
    onlyTowerStMax: 0,
    afterTowerHetAction: 'FARM',
    afterTowerStMax: 0,
    lienDau: false,
    lienDauMua: 0,
    uyThacWhenOut: false,
    treoMayToiManHinh: true,
    autoApplyGamePrefs: true,
    autoSellJunk: true,
    preferredServer: ''
  };
}

export function compactFarmPreset() {
  return {
    on: true,
    dt: true,
    ldtMua: true,
    pb: true,
    pbMu: false,
    pbMuFloor: 0,
    pbMuClass: '',
    pbMuAutoSell: true,
    pbMuSellTier: 1,
    wb: false,
    knbMua: 1000,
    knbGiu: 0,
    k2k: 0,
    qua: true,
    khan: true,
    ttl: true,
    ttlMua: false,
    tt2: true,
    tt2Mua: false,
    doiNguyenLieu: ['Đại Hồng Bao'],
    dungDaiHongBao: true,
    afterDailyEnabled: true,
    afterDailyFarm: true,
    pd: false,
    st: false,
    stUseMax: 0,
    lbMua: 0,
    tbk: false,
    tbkTinVat: false,
    thap: false,
    thapNeDon: false,
    qht: false,
    qhtMua: false,
    bangLbdt: false,
    bangPd: false,
    onlyTowerHetAction: 'FARM',
    afterTowerHetAction: 'FARM',
    lienDau: false,
    lienDauMua: 0,
    uyThacWhenOut: false,
    treoMayToiManHinh: true,
    autoApplyGamePrefs: true,
    autoSellJunk: true,
    preferredServer: ''
  };
}

const LEGACY_DEFAULT_TRANSFER_CATS = new Set(['vlmt', 'ttk', 'rngua', 'hkmp', 'hk', 'bk', 'dophotim']);

export function isLegacyDefaultTransferCategories(list) {
  if (!Array.isArray(list) || list.length !== LEGACY_DEFAULT_TRANSFER_CATS.size) return false;
  const set = new Set(list.map((c) => String(c || '').toLowerCase()));
  if (set.size !== LEGACY_DEFAULT_TRANSFER_CATS.size) return false;
  for (const c of LEGACY_DEFAULT_TRANSFER_CATS) {
    if (!set.has(c)) return false;
  }
  return true;
}

export function defaultTransferConfig() {
  return {
    enabled: true,
    mode: 'MAIL', // 'MAIL' (recommended, zero snipe risk) | 'MARKET'
    targetMainCharName: '',
    keepKnb: 0,
    sendKnbThreshold: 1000,
    categories: ['dophotim'],
    intervalMinutes: 60,
    transferAfterDaily: true
  };
}

export function defaultSettings() {
  return {
    port: 8787,
    gameUrl: DEFAULT_GAME_URL,
    browserPath: '',
    headless: true,
    preferHeadlessShell: true,
    blockHeavyAssets: true,
    disableCanvasRender: true,
    lowRamMode: true,
    v8MaxHeapMb: 128,
    tabHeapLimitMb: 140,
    tabPrivateLimitMb: 350,
    smartScale8to16: false,
    autoScaleTabsWithWg: true,
    deviceIdSeed: '',
    maxConcurrentTabs: 8,
    fpsHeadlessMs: 115,
    staggerLoginMs: 4500,
    softReloadMinutes: 120,
    maxAccountsPerIp: MAX_ACCOUNTS_PER_IP,
    shiftRotationEnabled: true,
    shiftDurationMinutes: 90,
    autoSwitchWhenDailyDone: true,
    schedulerMode: 'DYNAMIC_QUEUE',
    mainYieldSlotWhenDone: true,
    maxMinutesPerAccount: 120,
    bossHkSchedulerEnabled: true,
    bossHkMode: 'AUTO',
    bossHkPrepMinutes: 3,
    bossHkMaxFightMinutes: 0,
    bossHkBurstMaxTabs: 16,
    autoWarpEnabled: false,
    autoWarpOptInMigrated: true,
    autoWarpMaxTunnels: 1,
    githubRepo: 'binhdvk29-hub/ClonePC-pages.dev',
    githubBranch: 'main'
  };
}

export function defaultDirectProxyGroup() {
  return {
    id: 'direct',
    name: 'IP Gốc (Mạng nhà)',
    proxyUrl: '',
    username: '',
    password: '',
    maxOnline: MAX_ACCOUNTS_PER_IP,
    notes: 'Mạng trực tiếp của máy PC (tối đa 8 acc online cùng lúc / IP).'
  };
}

/**
 * Parses proxy formats:
 * - http://user:pass@ip:port
 * - socks5://user:pass@ip:port
 * - http://ip:port | socks5://ip:port
 * - ip:port
 * - ip:port:user:pass
 */
export function parseProxyInput(raw, defaultScheme = 'http') {
  const s = String(raw || '').trim();
  if (!s) {
    return { proxyUrl: '', username: '', password: '' };
  }
  const cleanDefault = ['http', 'https', 'socks4', 'socks5'].includes(String(defaultScheme || '').toLowerCase())
    ? String(defaultScheme).toLowerCase()
    : 'http';

  // Handle ip:port:user:pass (and passwords containing colons)
  if (!s.includes('://')) {
    const parts = s.split(':');
    if (parts.length >= 4 && /^\d+$/.test(parts[1])) {
      return {
        proxyUrl: `${cleanDefault}://${parts[0].trim()}:${parts[1].trim()}`,
        username: parts[2].trim(),
        password: parts.slice(3).join(':').trim()
      };
    }
    if (parts.length === 2 && /^\d+$/.test(parts[1])) {
      return {
        proxyUrl: `${cleanDefault}://${parts[0].trim()}:${parts[1].trim()}`,
        username: '',
        password: ''
      };
    }
  }

  try {
    const withScheme = s.includes('://') ? s : `${cleanDefault}://${s}`;
    const u = new URL(withScheme);
    const scheme = u.protocol.replace(':', '').toLowerCase();
    if (!['http', 'https', 'socks4', 'socks5'].includes(scheme)) {
      throw new Error(`Unsupported proxy scheme: ${scheme}`);
    }
    if (!u.hostname || !u.port) {
      throw new Error('Proxy must include host and port');
    }
    const username = decodeURIComponent(u.username || '');
    const password = decodeURIComponent(u.password || '');
    return {
      proxyUrl: `${scheme}://${u.hostname}:${u.port}`,
      username,
      password
    };
  } catch (err) {
    throw new Error(`Proxy không hợp lệ "${s}": ${err.message}`);
  }
}

export function normalizeDoiNguyenLieu(list) {
  const rawArr = Array.isArray(list)
    ? list
    : String(list || '').split(/[,;\r\n]+/);
  const normKey = (s) => String(s || '')
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/\s+/g, ' ');

  const seen = new Set();
  const out = [];

  for (const entry of rawArr) {
    const label = String(entry || '').trim();
    if (!label || label === '*' || label === '__ALL_OTHERS__') continue;
    const rawKey = normKey(label);
    const key = rawKey === 'tieu hong bao' ? 'hong bao' : rawKey;
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(rawKey === 'tieu hong bao' ? 'Hồng Bao' : label);
  }
  return out;
}

export function normalizeAccount(raw = {}, existing = null) {
  const role = String(raw.role || existing?.role || 'CLONE').toUpperCase() === 'MAIN' ? 'MAIN' : 'CLONE';
  const baseAuto = existing?.autoConfig || defaultAutoConfig(role);
  const baseTransfer = existing?.transferConfig || defaultTransferConfig();
  const mergedAuto = { ...baseAuto, ...(raw.autoConfig || {}) };
  delete mergedAuto._fromInGameSync;
  delete mergedAuto._forcePushTgd;
  mergedAuto.theGiaoDich = Boolean(mergedAuto.theGiaoDich);
  mergedAuto.theGiaoDichPendingPush = Boolean(mergedAuto.theGiaoDichPendingPush);
  mergedAuto.thapAfterMode = normalizeTowerMode(mergedAuto.thapAfterMode, 'AUTO');
  mergedAuto.doiNguyenLieu = normalizeDoiNguyenLieu(mergedAuto.doiNguyenLieu);
  mergedAuto.lienDau = Boolean(mergedAuto.lienDau);
  mergedAuto.lienDauMua = Math.max(0, Math.min(20, Math.floor(Number(mergedAuto.lienDauMua) || 0)));
  mergedAuto.uyThacWhenOut = Boolean(mergedAuto.uyThacWhenOut);
  mergedAuto.treoMayToiManHinh = mergedAuto.treoMayToiManHinh !== false;
  mergedAuto.autoApplyGamePrefs = mergedAuto.autoApplyGamePrefs !== false;
  mergedAuto.autoSellJunk = mergedAuto.autoSellJunk !== false;
  mergedAuto.pbMu = Boolean(mergedAuto.pbMu);
  mergedAuto.pbMuFloor = Math.max(0, Math.min(7, Math.floor(Number(mergedAuto.pbMuFloor) || 0)));
  {
    const rawMuCls = String(mergedAuto.pbMuClass || '').toUpperCase().trim();
    mergedAuto.pbMuClass = ['DK', 'DW', 'ELF', 'MG', 'DL'].includes(rawMuCls) ? rawMuCls : '';
  }
  mergedAuto.pbMuAutoSell = mergedAuto.pbMuAutoSell !== false;
  mergedAuto.pbMuSellTier = Math.max(1, Math.min(5, Math.floor(Number(mergedAuto.pbMuSellTier) || 1)));
  mergedAuto.preferredServer = String(mergedAuto.preferredServer || '').trim();
  const normSect = normalizeSectInfo({
    sectShort: raw.sectShort ?? existing?.sectShort ?? '',
    sectName: raw.sectName ?? existing?.sectName ?? '',
    mainSkill: raw.mainSkill ?? existing?.mainSkill ?? ''
  });
  return {
    id: String(raw.id || existing?.id || crypto.randomUUID()),
    username: String(raw.username ?? existing?.username ?? '').trim(),
    password: String(raw.password ?? existing?.password ?? ''),
    charName: String(raw.charName ?? existing?.charName ?? '').trim(),
    sectShort: normSect.sectShort,
    sectName: normSect.sectName,
    mainSkill: normSect.mainSkill,
    role,
    mainAccountId: String(raw.mainAccountId ?? existing?.mainAccountId ?? '').trim(),
    proxyGroupId: String(raw.proxyGroupId ?? existing?.proxyGroupId ?? 'direct').trim() || 'direct',
    shiftGroup: Number.isFinite(Number(raw.shiftGroup ?? existing?.shiftGroup))
      ? Math.max(0, Math.floor(Number(raw.shiftGroup ?? existing?.shiftGroup)))
      : 0, // 0 = auto balance <=8 per IP
    keepRunningAfterDaily: raw.keepRunningAfterDaily !== undefined
      ? Boolean(raw.keepRunningAfterDaily)
      : Boolean(existing?.keepRunningAfterDaily || false),
    enabled: raw.enabled !== undefined ? Boolean(raw.enabled) : (existing?.enabled ?? true),
    notes: String(raw.notes ?? existing?.notes ?? '').trim(),
    autoConfig: mergedAuto,
    transferConfig: { ...baseTransfer, ...(raw.transferConfig || {}) },
    stats: {
      totalGoldSent: Number(raw.stats?.totalGoldSent ?? existing?.stats?.totalGoldSent ?? 0),
      totalKnbSent: Number(raw.stats?.totalKnbSent ?? existing?.stats?.totalKnbSent ?? 0),
      totalItemsSent: Number(raw.stats?.totalItemsSent ?? existing?.stats?.totalItemsSent ?? 0),
      totalTransfers: Number(raw.stats?.totalTransfers ?? existing?.stats?.totalTransfers ?? 0),
      lastTransferAt: raw.stats?.lastTransferAt ?? existing?.stats?.lastTransferAt ?? null,
      dailyDate: String(raw.stats?.dailyDate ?? existing?.stats?.dailyDate ?? ''),
      knbSentToday: Math.max(0, Number(raw.stats?.knbSentToday ?? existing?.stats?.knbSentToday ?? 0)),
      itemsSentToday: Math.max(0, Number(raw.stats?.itemsSentToday ?? existing?.stats?.itemsSentToday ?? 0)),
      transfersToday: Math.max(0, Number(raw.stats?.transfersToday ?? existing?.stats?.transfersToday ?? 0)),
      runDate: String(raw.stats?.runDate ?? existing?.stats?.runDate ?? ''),
      runSecondsToday: Math.max(0, Number(raw.stats?.runSecondsToday ?? existing?.stats?.runSecondsToday ?? 0) || 0),
      totalRunSeconds: Math.max(0, Number(raw.stats?.totalRunSeconds ?? existing?.stats?.totalRunSeconds ?? 0) || 0)
    },
    dailyProgress: {
      farmDoneDate: String(raw.dailyProgress?.farmDoneDate ?? existing?.dailyProgress?.farmDoneDate ?? ''),
      towerDoneDate: String(raw.dailyProgress?.towerDoneDate ?? existing?.dailyProgress?.towerDoneDate ?? ''),
      towerSpeedFpm: Math.max(0, Number(raw.dailyProgress?.towerSpeedFpm ?? existing?.dailyProgress?.towerSpeedFpm ?? 0) || 0),
      towerSpeedDate: String(raw.dailyProgress?.towerSpeedDate ?? existing?.dailyProgress?.towerSpeedDate ?? ''),
      towerFirstMeasureAt: Math.max(0, Number(raw.dailyProgress?.towerFirstMeasureAt ?? existing?.dailyProgress?.towerFirstMeasureAt ?? 0) || 0),
      towerSpeedSamples: Math.max(0, Math.floor(Number(raw.dailyProgress?.towerSpeedSamples ?? existing?.dailyProgress?.towerSpeedSamples ?? 0) || 0)),
      towerFloorToday: Math.max(0, Math.min(1000, Math.floor(Number(raw.dailyProgress?.towerFloorToday ?? existing?.dailyProgress?.towerFloorToday ?? 0) || 0))),
      towerAbsFloor: Math.max(0, Math.floor(Number(raw.dailyProgress?.towerAbsFloor ?? existing?.dailyProgress?.towerAbsFloor ?? 0) || 0)),
      lastUyThacAt: Math.max(0, Number(raw.dailyProgress?.lastUyThacAt ?? existing?.dailyProgress?.lastUyThacAt ?? 0) || 0),
      bossAvgSec: Math.max(0, Number(raw.dailyProgress?.bossAvgSec ?? existing?.dailyProgress?.bossAvgSec ?? 0) || 0),
      bossLastSec: Math.max(0, Number(raw.dailyProgress?.bossLastSec ?? existing?.dailyProgress?.bossLastSec ?? 0) || 0),
      bossSamples: Math.max(0, Math.floor(Number(raw.dailyProgress?.bossSamples ?? existing?.dailyProgress?.bossSamples ?? 0) || 0)),
      tgdUntilMs: Math.max(0, Number(raw.dailyProgress?.tgdUntilMs ?? existing?.dailyProgress?.tgdUntilMs ?? 0) || 0),
      tgdSmartState: String(raw.dailyProgress?.tgdSmartState ?? existing?.dailyProgress?.tgdSmartState ?? ''),
      tgdSmartNote: String(raw.dailyProgress?.tgdSmartNote ?? existing?.dailyProgress?.tgdSmartNote ?? ''),
      tgdDeferredUntilMs: Math.max(0, Number(raw.dailyProgress?.tgdDeferredUntilMs ?? existing?.dailyProgress?.tgdDeferredUntilMs ?? 0) || 0),
      bossHkSlotsDone: Array.isArray(raw.dailyProgress?.bossHkSlotsDone)
        ? raw.dailyProgress.bossHkSlotsDone.map(String)
        : (Array.isArray(existing?.dailyProgress?.bossHkSlotsDone) ? [...existing.dailyProgress.bossHkSlotsDone] : []),
      bossHkKillsDate: String(raw.dailyProgress?.bossHkKillsDate ?? existing?.dailyProgress?.bossHkKillsDate ?? ''),
      bossHkKillsToday: Math.max(0, Number(raw.dailyProgress?.bossHkKillsToday ?? existing?.dailyProgress?.bossHkKillsToday ?? 0)),
      lbstBossHkDate: String(raw.dailyProgress?.lbstBossHkDate ?? existing?.dailyProgress?.lbstBossHkDate ?? ''),
      lbstBossHkKillsToday: Math.max(0, Number(raw.dailyProgress?.lbstBossHkKillsToday ?? existing?.dailyProgress?.lbstBossHkKillsToday ?? 0)),
      bossHkMissReasons: (raw.dailyProgress?.bossHkMissReasons && typeof raw.dailyProgress.bossHkMissReasons === 'object' && !Array.isArray(raw.dailyProgress.bossHkMissReasons))
        ? { ...raw.dailyProgress.bossHkMissReasons }
        : ((existing?.dailyProgress?.bossHkMissReasons && typeof existing.dailyProgress.bossHkMissReasons === 'object' && !Array.isArray(existing.dailyProgress.bossHkMissReasons))
          ? { ...existing.dailyProgress.bossHkMissReasons }
          : {})
    }
  };
}

function parseKeepRunningFlag(raw) {
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s) return null;
  if (['1', 'true', 'yes', 'y', 'keep', 'giu', 'on'].includes(s)) return true;
  if (['0', 'false', 'no', 'n', 'off', 'khong'].includes(s)) return false;
  return null;
}

/**
 * Bulk import parser:
 * Supported JSON array/{ accounts } OR delimited lines (separated by | or , or ; or tab):
 *   username|password
 *   username|password|role
 *   username|password|role|proxyGroupId
 *   username|password|role|proxyGroupId|charName
 *   username|password|role|proxyGroupId|charName|keepRunning(1/0)
 */
export function parseBulkAccounts(text, defaults = {}) {
  const rawStr = String(text || '').trim();
  if (!rawStr) return [];
  const out = [];
  if (rawStr.startsWith('[') || rawStr.startsWith('{')) {
    try {
      const parsedJson = JSON.parse(rawStr);
      const arr = Array.isArray(parsedJson)
        ? parsedJson
        : (Array.isArray(parsedJson?.accounts) ? parsedJson.accounts : null);
      if (arr) {
        for (const item of arr) {
          if (!item || typeof item !== 'object') continue;
          const username = String(item.username || '').trim();
          const password = String(item.password || '').trim();
          if (!username || !password) continue;
          const roleRaw = String(item.role || defaults.role || 'CLONE').trim().toUpperCase();
          const role = roleRaw === 'MAIN' ? 'MAIN' : 'CLONE';
          const proxyGroupId = String(item.proxyGroupId || defaults.proxyGroupId || 'direct').trim() || 'direct';
          const charName = String(item.charName || '').trim();
          const hasKeep = item.keepRunningAfterDaily !== undefined || item.keepRunning !== undefined;
          const keepFlag = item.keepRunningAfterDaily !== undefined
            ? Boolean(item.keepRunningAfterDaily)
            : Boolean(item.keepRunning);
          const acc = normalizeAccount({
            username,
            password,
            role,
            proxyGroupId,
            charName,
            keepRunningAfterDaily: keepFlag,
            mainAccountId: item.mainAccountId || defaults.mainAccountId || ''
          });
          Object.defineProperty(acc, '_hasKeepRunningFlag', { value: hasKeep, enumerable: false });
          out.push(acc);
        }
        return out;
      }
    } catch {}
  }

  const lines = rawStr.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith('//')) continue;
    const parts = line.includes('|')
      ? line.split('|')
      : line.includes('\t')
        ? line.split('\t')
        : line.includes(';')
          ? line.split(';')
          : line.includes(',')
            ? line.split(',')
            : line.split(':');
    const username = (parts[0] || '').trim();
    const password = (parts[1] || '').trim();
    if (!username || !password) continue;
    const roleRaw = (parts[2] || defaults.role || 'CLONE').trim().toUpperCase();
    const role = roleRaw === 'MAIN' ? 'MAIN' : 'CLONE';
    const proxyGroupId = (parts[3] || defaults.proxyGroupId || 'direct').trim() || 'direct';
    const charName = (parts[4] || '').trim();
    const keepParsed = parseKeepRunningFlag(parts[5]);
    const hasKeep = keepParsed !== null;
    const acc = normalizeAccount({
      username,
      password,
      role,
      proxyGroupId,
      charName,
      keepRunningAfterDaily: keepParsed === true,
      mainAccountId: defaults.mainAccountId || ''
    });
    Object.defineProperty(acc, '_hasKeepRunningFlag', { value: hasKeep, enumerable: false });
    out.push(acc);
  }
  return out;
}

export class ConfigStore {
  constructor(dataDir) {
    this.dataDir = path.resolve(dataDir);
    this.dbPath = path.join(this.dataDir, 'db.json');
    this.sessionsDir = path.join(this.dataDir, 'sessions');
    this.profilesDir = path.join(this.dataDir, 'profiles');
    this.data = {
      version: 1,
      lastStatsVnDate: this._currentVnDate(),
      settings: defaultSettings(),
      proxyGroups: [defaultDirectProxyGroup()],
      accounts: [],
      rareLootHistory: []
    };
  }

  ensureDirs() {
    fs.mkdirSync(this.dataDir, { recursive: true });
    fs.mkdirSync(this.sessionsDir, { recursive: true });
    fs.mkdirSync(this.profilesDir, { recursive: true });
  }

  load() {
    this.ensureDirs();
    if (!fs.existsSync(this.dbPath)) {
      this.save();
      return this.data;
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(this.dbPath, 'utf8'));
      const settings = { ...defaultSettings(), ...(parsed.settings || {}) };
      const groups = Array.isArray(parsed.proxyGroups) ? parsed.proxyGroups : [];
      const hasDirect = groups.some((g) => g.id === 'direct');
      const proxyGroups = hasDirect ? groups : [defaultDirectProxyGroup(), ...groups];
      let migrated = false;
      if (!parsed.settings || !parsed.settings.autoWarpOptInMigrated) {
        settings.autoWarpEnabled = false;
        settings.autoWarpOptInMigrated = true;
        migrated = true;
      }
      const accounts = Array.isArray(parsed.accounts)
        ? parsed.accounts.map((a) => {
          const norm = normalizeAccount(a);
          if (isLegacyDefaultTransferCategories(norm.transferConfig?.categories)) {
            norm.transferConfig.categories = ['dophotim'];
            migrated = true;
          }
          return norm;
        })
        : [];
      if (!settings.deviceIdSeed || !/^[a-zA-Z0-9-]{8,64}$/.test(settings.deviceIdSeed)) {
        settings.deviceIdSeed = 'pc-' + crypto.randomBytes(12).toString('hex');
        migrated = true;
      }
      this.data = {
        version: 1,
        lastStatsVnDate: String(parsed.lastStatsVnDate || this._currentVnDate()),
        settings,
        proxyGroups: proxyGroups.map((g) => ({
          ...defaultDirectProxyGroup(),
          ...g,
          type: g.type || (g.id === 'direct' ? 'direct' : 'proxy'),
          autoPool: g.type === 'wireguard' ? (g.autoPool !== false) : Boolean(g.autoPool),
          wgConfig: g.wgConfig || null,
          maxOnline: Math.max(1, Math.min(MAX_ACCOUNTS_PER_IP, Number(g.maxOnline || MAX_ACCOUNTS_PER_IP)))
        })),
        accounts,
        rareLootHistory: Array.isArray(parsed.rareLootHistory) ? parsed.rareLootHistory.slice(0, 120) : []
      };
      if (migrated) this.save();
    } catch {
      this.save();
    }
    return this.data;
  }

  save() {
    this.ensureDirs();
    const tmp = `${this.dbPath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf8');
    fs.renameSync(tmp, this.dbPath);
  }

  getSettings() {
    return this.data.settings;
  }

  updateSettings(patch = {}) {
    const cur = this.data.settings;
    const next = { ...cur, ...patch };
    next.port = Math.max(1024, Math.min(65535, Number(next.port) || 8787));
    next.maxAccountsPerIp = Math.max(1, Math.min(MAX_ACCOUNTS_PER_IP, Number(next.maxAccountsPerIp) || MAX_ACCOUNTS_PER_IP));
    next.fpsHeadlessMs = Math.max(50, Math.min(500, Number(next.fpsHeadlessMs) || 115));
    next.staggerLoginMs = Math.max(1000, Math.min(30000, Number(next.staggerLoginMs) || 4500));
    next.softReloadMinutes = Math.max(30, Math.min(1440, Number(next.softReloadMinutes) || 120));
    next.shiftDurationMinutes = Math.max(10, Math.min(720, Number(next.shiftDurationMinutes) || 90));
    next.lowRamMode = next.lowRamMode !== false;
    next.preferHeadlessShell = next.preferHeadlessShell !== false;
    next.v8MaxHeapMb = Math.max(64, Math.min(512, Number(next.v8MaxHeapMb) || 128));
    next.tabHeapLimitMb = Math.max(80, Math.min(1024, Number(next.tabHeapLimitMb) || 140));
    next.tabPrivateLimitMb = Math.max(180, Math.min(2048, Number(next.tabPrivateLimitMb) || 350));
    next.smartScale8to16 = Boolean(next.smartScale8to16);
    next.autoScaleTabsWithWg = next.autoScaleTabsWithWg !== false;
    if (!next.deviceIdSeed || !/^[a-zA-Z0-9-]{8,64}$/.test(next.deviceIdSeed)) {
      next.deviceIdSeed = 'pc-' + crypto.randomBytes(12).toString('hex');
    }
    const maxTabsParsed = Number(next.maxConcurrentTabs);
    next.maxConcurrentTabs = Number.isFinite(maxTabsParsed)
      ? Math.max(0, Math.min(128, Math.floor(maxTabsParsed)))
      : 8;
    const rawMode = String(next.schedulerMode || '').trim();
    next.schedulerMode = ['FIXED_SHIFT', 'KEEP_ALL_RUNNING'].includes(rawMode)
      ? rawMode
      : 'DYNAMIC_QUEUE';
    next.mainYieldSlotWhenDone = next.mainYieldSlotWhenDone !== false;
    next.maxMinutesPerAccount = Math.max(15, Math.min(720, Number(next.maxMinutesPerAccount) || 120));
    next.bossHkSchedulerEnabled = next.bossHkSchedulerEnabled !== false;
    next.bossHkMode = ['AUTO', 'RELAY_WAVE', 'ALL_GROUPS_BURST'].includes(next.bossHkMode)
      ? next.bossHkMode
      : 'AUTO';
    next.bossHkPrepMinutes = Math.max(1, Math.min(10, Number(next.bossHkPrepMinutes) || 3));
    const maxFightParsed = Number(patch.bossHkMaxFightMinutes !== undefined ? patch.bossHkMaxFightMinutes : next.bossHkMaxFightMinutes);
    next.bossHkMaxFightMinutes = Number.isFinite(maxFightParsed) ? Math.max(0, Math.min(30, Math.floor(maxFightParsed))) : 0;
    next.bossHkBurstMaxTabs = Math.max(8, Math.min(128, Number(next.bossHkBurstMaxTabs) || 16));
    next.autoWarpEnabled = Boolean(next.autoWarpEnabled);
    next.autoWarpOptInMigrated = true;
    next.autoWarpMaxTunnels = Math.max(1, Math.min(MAX_WARP_TUNNELS, Math.floor(Number(next.autoWarpMaxTunnels) || 1)));
    next.githubRepo = String(next.githubRepo || 'binhdvk29-hub/ClonePC-pages.dev').trim() || 'binhdvk29-hub/ClonePC-pages.dev';
    next.githubBranch = String(next.githubBranch || 'main').trim() || 'main';
    this.data.settings = next;
    this.save();
    return next;
  }

  listProxyGroups() {
    return this.data.proxyGroups;
  }

  upsertProxyGroup(input) {
    const id = String(input.id || crypto.randomUUID()).trim();
    const isDirect = id === 'direct';
    const existing = this.data.proxyGroups.find((g) => g.id === id) || null;
    const maxOnline = Math.max(1, Math.min(MAX_ACCOUNTS_PER_IP, Number(input.maxOnline || existing?.maxOnline || MAX_ACCOUNTS_PER_IP)));
    const isWireGuard = !isDirect && (
      input.type === 'wireguard' ||
      Boolean(input.wgConfText && String(input.wgConfText).trim()) ||
      Boolean(input.wgConfig) ||
      (existing?.type === 'wireguard' && !input.rawProxy && !input.proxyUrl)
    );

    let record;
    if (isWireGuard) {
      let wgConfig = input.wgConfig || null;
      if (!wgConfig && input.wgConfText) {
        wgConfig = parseWireGuardConf(input.wgConfText);
      }
      if (!wgConfig && existing?.wgConfig) {
        wgConfig = existing.wgConfig;
      }
      if (!wgConfig) {
        throw new Error('Thiếu nội dung cấu hình WireGuard (.conf).');
      }
      const dupWg = this.data.proxyGroups.find((g) => (
        g.id !== id &&
        g.type === 'wireguard' &&
        g.wgConfig &&
        g.wgConfig.privateKey === wgConfig.privateKey &&
        g.wgConfig.endpointHost === wgConfig.endpointHost &&
        Number(g.wgConfig.endpointPort || 51820) === Number(wgConfig.endpointPort || 51820)
      ));
      if (dupWg) {
        throw new Error(`File WireGuard này đã được nạp trong nhóm "${dupWg.name}". Hãy dùng file .conf của tài khoản/server VPN khác.`);
      }
      const baseDefaultName = `WireGuard (${wgConfig.endpointHost})`;
      let resolvedName = String(input.name || existing?.name || '').trim();
      if (!resolvedName) {
        const wgSameHostCount = this.data.proxyGroups.filter((g) => g.type === 'wireguard' && g.id !== id).length;
        resolvedName = wgSameHostCount > 0 ? `${baseDefaultName} #${wgSameHostCount + 1}` : baseDefaultName;
      }
      record = {
        id,
        type: 'wireguard',
        name: resolvedName,
        proxyUrl: '',
        username: '',
        password: '',
        wgConfig,
        autoPool: input.autoPool !== undefined ? Boolean(input.autoPool) : (existing ? existing.autoPool !== false : true),
        maxOnline,
        notes: String(input.notes ?? existing?.notes ?? '').trim()
      };
    } else {
      const requestedScheme = String(input.scheme || input.protocol || '').toLowerCase().trim();
      const rawUrlInput = input.proxyUrl !== undefined ? input.proxyUrl : input.rawProxy;
      let parsed;
      if (isDirect) {
        parsed = { proxyUrl: '', username: '', password: '' };
      } else if (rawUrlInput === undefined && existing?.proxyUrl) {
        let nextUrl = existing.proxyUrl;
        if (['http', 'https', 'socks4', 'socks5'].includes(requestedScheme)) {
          nextUrl = nextUrl.replace(/^[a-z0-9]+:\/\//i, `${requestedScheme}://`);
        }
        parsed = {
          proxyUrl: nextUrl,
          username: existing.username || '',
          password: existing.password || ''
        };
      } else {
        parsed = parseProxyInput(rawUrlInput || '', requestedScheme || 'http');
        if (['http', 'https', 'socks4', 'socks5'].includes(requestedScheme) && !String(rawUrlInput || '').includes('://')) {
          parsed.proxyUrl = parsed.proxyUrl.replace(/^[a-z0-9]+:\/\//i, `${requestedScheme}://`);
        }
      }
      record = {
        id,
        type: isDirect ? 'direct' : 'proxy',
        name: String(input.name || existing?.name || (isDirect ? 'IP Gốc (Mạng nhà)' : parsed.proxyUrl || id)).trim(),
        proxyUrl: parsed.proxyUrl,
        username: input.username !== undefined ? String(input.username).trim() : parsed.username,
        password: input.password !== undefined ? String(input.password) : parsed.password,
        autoPool: isDirect ? false : (input.autoPool !== undefined ? Boolean(input.autoPool) : (existing ? Boolean(existing.autoPool) : true)),
        maxOnline,
        notes: String(input.notes ?? existing?.notes ?? '').trim()
      };
    }
    const idx = this.data.proxyGroups.findIndex((g) => g.id === id);
    if (idx >= 0) this.data.proxyGroups[idx] = record;
    else this.data.proxyGroups.push(record);
    this.save();
    return record;
  }

  deleteProxyGroup(id) {
    if (id === 'direct') throw new Error('Không thể xóa nhóm IP Gốc (direct)');
    this.data.proxyGroups = this.data.proxyGroups.filter((g) => g.id !== id);
    for (const acc of this.data.accounts) {
      if (acc.proxyGroupId === id) acc.proxyGroupId = 'direct';
    }
    this.save();
  }

  listAccounts() {
    return this.data.accounts;
  }

  getAccount(id) {
    return this.data.accounts.find((a) => a.id === id) || null;
  }

  _didEnableNewDailyActivity(prevAc = {}, nextAc = {}) {
    const fold = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase();
    for (const key of ['dt', 'pb', 'pbMu', 'tbk', 'st', 'lienDau', 'wb']) {
      if (!prevAc[key] && Boolean(nextAc[key])) return true;
    }
    if ((Number(nextAc.knbMua) || 0) > (Number(prevAc.knbMua) || 0)) return true;
    const prevEv = new Set(Array.isArray(prevAc.doiNguyenLieu) ? prevAc.doiNguyenLieu.map((x) => fold(x)) : []);
    const nextEv = Array.isArray(nextAc.doiNguyenLieu) ? nextAc.doiNguyenLieu.map((x) => fold(x)) : [];
    if (nextEv.some((k) => k && !prevEv.has(k))) return true;
    return false;
  }

  upsertAccount(input) {
    const existing = input.id ? this.getAccount(input.id) : null;
    const acc = normalizeAccount(input, existing);
    if (!acc.username) throw new Error('Thiếu tên đăng nhập');
    if (input.autoConfig && Object.prototype.hasOwnProperty.call(input.autoConfig, 'theGiaoDich')) {
      if (input.autoConfig._fromInGameSync) {
        acc.autoConfig.theGiaoDichPendingPush = false;
      } else if (existing) {
        if (Boolean(existing.autoConfig?.theGiaoDich) !== Boolean(acc.autoConfig.theGiaoDich)) {
          acc.autoConfig.theGiaoDichPendingPush = true;
        }
      } else if (acc.autoConfig.theGiaoDich) {
        acc.autoConfig.theGiaoDichPendingPush = true;
      }
    }
    if (existing) {
      if (existing.dailyProgress?.farmDoneDate && this._didEnableNewDailyActivity(existing.autoConfig, acc.autoConfig)) {
        acc.dailyProgress = { ...acc.dailyProgress, farmDoneDate: '' };
      }
      const idx = this.data.accounts.findIndex((a) => a.id === acc.id);
      this.data.accounts[idx] = acc;
    } else {
      const dup = this.data.accounts.find((a) => a.username.toLowerCase() === acc.username.toLowerCase());
      if (dup) throw new Error(`Tài khoản "${acc.username}" đã tồn tại`);
      this.data.accounts.push(acc);
    }
    this.save();
    return acc;
  }

  updateAccountSect(accountId, { sectShort = '', sectName = '', mainSkill = '' } = {}) {
    const acc = this.getAccount(accountId);
    if (!acc) return false;
    const norm = normalizeSectInfo({ sectShort, sectName, mainSkill });
    if (!norm.sectShort && !norm.sectName && !norm.mainSkill) return false;
    let changed = false;
    if (norm.sectShort && acc.sectShort !== norm.sectShort) { acc.sectShort = norm.sectShort; changed = true; }
    if (norm.sectName && acc.sectName !== norm.sectName) { acc.sectName = norm.sectName; changed = true; }
    if (norm.mainSkill && acc.mainSkill !== norm.mainSkill) { acc.mainSkill = norm.mainSkill; changed = true; }
    if (changed) this.save();
    return changed;
  }

  exportAccountsText() {
    const header = [
      '# Clone PC / Android pages.dev - File luu danh sach tai khoan',
      '# Dinh dang: username|password|role(MAIN/CLONE)|proxyGroupId|charName|keepRunning(1/0)'
    ];
    const lines = this.data.accounts.map((acc) => [
      acc.username || '',
      acc.password || '',
      acc.role || 'CLONE',
      acc.proxyGroupId || 'direct',
      acc.charName || '',
      acc.keepRunningAfterDaily ? '1' : '0'
    ].join('|'));
    return header.concat(lines).join('\n') + '\n';
  }

  bulkImportAccounts(text, defaults = {}, options = {}) {
    const parsed = parseBulkAccounts(text, defaults);
    const updateExisting = Boolean(options?.updateExisting ?? defaults?.updateExisting);
    const added = [];
    const updated = [];
    const skipped = [];
    for (const acc of parsed) {
      const validProxyId = this.data.proxyGroups.some((g) => g.id === acc.proxyGroupId)
        ? acc.proxyGroupId
        : 'direct';
      acc.proxyGroupId = validProxyId;
      const idx = this.data.accounts.findIndex(
        (a) => a.username.toLowerCase() === acc.username.toLowerCase()
      );
      if (idx >= 0) {
        if (!updateExisting) {
          skipped.push(acc.username);
          continue;
        }
        const existing = this.data.accounts[idx];
        const nextAcc = {
          ...existing,
          password: (acc.password && acc.password !== '••••••') ? acc.password : existing.password,
          role: acc.role,
          proxyGroupId: validProxyId,
          charName: acc.charName || existing.charName || '',
          keepRunningAfterDaily: acc._hasKeepRunningFlag ? acc.keepRunningAfterDaily : Boolean(existing.keepRunningAfterDaily)
        };
        this.data.accounts[idx] = nextAcc;
        updated.push(nextAcc);
        continue;
      }
      this.data.accounts.push(acc);
      added.push(acc);
    }
    if (added.length > 0 || updated.length > 0) this.save();
    return { added, updated, skipped };
  }

  deleteAccount(id) {
    this.data.accounts = this.data.accounts.filter((a) => a.id !== id);
    const snap = this.sessionFilePath(id);
    if (fs.existsSync(snap)) {
      try { fs.unlinkSync(snap); } catch {}
    }
    this.save();
  }

  reorderAccounts({ orderedIds = null, accountId = '', direction = '', targetIndex = null, sortBy = '' } = {}) {
    const list = this.data.accounts;
    if (list.length <= 1) return list;
    let next = list;

    if (Array.isArray(orderedIds) && orderedIds.length > 0) {
      const byId = new Map(list.map((a) => [a.id, a]));
      const seen = new Set();
      const reordered = [];
      for (const id of orderedIds) {
        const key = String(id || '').trim();
        if (!key || seen.has(key) || !byId.has(key)) continue;
        seen.add(key);
        reordered.push(byId.get(key));
      }
      for (const acc of list) {
        if (!seen.has(acc.id)) reordered.push(acc);
      }
      next = reordered;
    } else if (sortBy) {
      const key = String(sortBy).trim().toLowerCase();
      next = list.map((acc, idx) => ({ acc, idx })).sort((a, b) => {
        if (key === 'role_keep') {
          const rank = (x) => (x.role === 'MAIN' ? 0 : (x.keepRunningAfterDaily ? 1 : 2));
          const rDiff = rank(a.acc) - rank(b.acc);
          return rDiff !== 0 ? rDiff : a.idx - b.idx;
        }
        if (key === 'username') {
          const uDiff = String(a.acc.username || '').localeCompare(String(b.acc.username || ''), 'en', { sensitivity: 'base' });
          return uDiff !== 0 ? uDiff : a.idx - b.idx;
        }
        if (key === 'proxy') {
          const pa = String(a.acc.proxyGroupId || 'direct');
          const pb = String(b.acc.proxyGroupId || 'direct');
          const pRankA = pa === 'direct' ? 0 : 1;
          const pRankB = pb === 'direct' ? 0 : 1;
          if (pRankA !== pRankB) return pRankA - pRankB;
          const pDiff = pa.localeCompare(pb);
          return pDiff !== 0 ? pDiff : a.idx - b.idx;
        }
        return a.idx - b.idx;
      }).map((x) => x.acc);
    } else if (accountId) {
      const idx = list.findIndex((a) => a.id === accountId);
      if (idx >= 0) {
        let toIdx = idx;
        if (targetIndex !== null && targetIndex !== undefined && Number.isFinite(Number(targetIndex))) {
          toIdx = Math.max(0, Math.min(list.length - 1, Math.floor(Number(targetIndex))));
        } else {
          const dir = String(direction || '').trim().toLowerCase();
          if (dir === 'up') toIdx = Math.max(0, idx - 1);
          else if (dir === 'down') toIdx = Math.min(list.length - 1, idx + 1);
          else if (dir === 'top') toIdx = 0;
          else if (dir === 'bottom') toIdx = list.length - 1;
        }
        if (toIdx !== idx) {
          next = [...list];
          const [item] = next.splice(idx, 1);
          next.splice(toIdx, 0, item);
        }
      }
    }

    const changed = next.length === list.length && next.some((a, i) => a.id !== list[i].id);
    if (changed) {
      this.data.accounts = next;
      this.save();
    }
    return this.data.accounts;
  }

  applyPresetToClones({ autoConfig, transferConfig, accountIds = null, scope = 'CLONE' }) {
    const applyAll = String(scope || 'CLONE').toUpperCase() === 'ALL';
    let count = 0;
    for (const acc of this.data.accounts) {
      const match = applyAll
        ? true
        : (Array.isArray(accountIds) && accountIds.length > 0
          ? accountIds.includes(acc.id)
          : acc.role === 'CLONE');
      if (!match) continue;
      if (autoConfig && typeof autoConfig === 'object') {
        const prevAc = acc.autoConfig || {};
        const merged = { ...prevAc, ...autoConfig };
        const hasTgd = Object.prototype.hasOwnProperty.call(autoConfig, 'theGiaoDich');
        const forcePushTgd = Boolean(autoConfig._forcePushTgd);
        delete merged._fromInGameSync;
        delete merged._forcePushTgd;
        merged.theGiaoDich = Boolean(merged.theGiaoDich);
        if (hasTgd && !autoConfig._fromInGameSync && (Boolean(prevAc.theGiaoDich) !== merged.theGiaoDich || forcePushTgd)) {
          merged.theGiaoDichPendingPush = true;
        } else {
          merged.theGiaoDichPendingPush = Boolean(merged.theGiaoDichPendingPush);
        }
        if (autoConfig.doiNguyenLieu !== undefined) {
          merged.doiNguyenLieu = normalizeDoiNguyenLieu(merged.doiNguyenLieu);
        }
        merged.lienDau = Boolean(merged.lienDau);
        merged.lienDauMua = Math.max(0, Math.min(20, Math.floor(Number(merged.lienDauMua) || 0)));
        merged.uyThacWhenOut = Boolean(merged.uyThacWhenOut);
        merged.treoMayToiManHinh = merged.treoMayToiManHinh !== false;
        merged.autoApplyGamePrefs = merged.autoApplyGamePrefs !== false;
        merged.autoSellJunk = merged.autoSellJunk !== false;
        merged.pbMu = Boolean(merged.pbMu);
        merged.pbMuFloor = Math.max(0, Math.min(7, Math.floor(Number(merged.pbMuFloor) || 0)));
        {
          const rawMuCls = String(merged.pbMuClass || '').toUpperCase().trim();
          merged.pbMuClass = ['DK', 'DW', 'ELF', 'MG', 'DL'].includes(rawMuCls) ? rawMuCls : '';
        }
        merged.pbMuAutoSell = merged.pbMuAutoSell !== false;
        merged.pbMuSellTier = Math.max(1, Math.min(5, Math.floor(Number(merged.pbMuSellTier) || 1)));
        merged.preferredServer = String(merged.preferredServer || '').trim();
        acc.autoConfig = merged;
        if (acc.dailyProgress?.farmDoneDate && this._didEnableNewDailyActivity(prevAc, merged)) {
          acc.dailyProgress.farmDoneDate = '';
        }
      }
      if (transferConfig && typeof transferConfig === 'object' && (!applyAll || acc.role === 'CLONE')) {
        acc.transferConfig = { ...acc.transferConfig, ...transferConfig };
      }
      count++;
    }
    if (count > 0) this.save();
    return count;
  }

  applyAutoToAllAccounts(autoConfig) {
    return this.applyPresetToClones({ autoConfig, scope: 'ALL' });
  }

  syncInGameAutoTgd(accId, enabled, { clearPendingPush = false } = {}) {
    const acc = this.getAccount(accId);
    if (!acc) return false;
    if (!acc.autoConfig || typeof acc.autoConfig !== 'object') {
      acc.autoConfig = defaultAutoConfig(acc.role);
    }
    const nextVal = Boolean(enabled);
    const changed = Boolean(acc.autoConfig.theGiaoDich) !== nextVal ||
      (clearPendingPush && Boolean(acc.autoConfig.theGiaoDichPendingPush));
    acc.autoConfig.theGiaoDich = nextVal;
    if (clearPendingPush) acc.autoConfig.theGiaoDichPendingPush = false;
    if (changed) this.save();
    return changed;
  }

  applyTransferCategoriesToAll(categories = ['dophotim']) {
    const nextCats = Array.isArray(categories)
      ? categories.map((c) => String(c || '').trim()).filter(Boolean)
      : ['dophotim'];
    let count = 0;
    for (const acc of this.data.accounts) {
      if (!acc.transferConfig || typeof acc.transferConfig !== 'object') {
        acc.transferConfig = defaultTransferConfig();
      }
      acc.transferConfig = { ...acc.transferConfig, categories: [...nextCats] };
      count++;
    }
    if (count > 0) this.save();
    return count;
  }

  _currentVnDate() {
    const v = new Date(Date.now() + 7 * 3600_000);
    return `${v.getUTCFullYear()}-${v.getUTCMonth() + 1}-${v.getUTCDate()}`;
  }

  _normalizeBossSlotId(slotId) {
    const raw = String(slotId || '').trim();
    const parts = raw.split('_');
    if (parts.length === 2) {
      const dateSegs = parts[0].split('-').map((n) => String(Number(n)));
      if (dateSegs.length === 3 && dateSegs.every((x) => x !== 'NaN')) {
        return `${dateSegs.join('-')}_${Number(parts[1])}`;
      }
    }
    return raw;
  }

  recordTransferStats(accId, { gold = 0, knb = 0, items = 0, vnDate = '' }) {
    const acc = this.getAccount(accId);
    if (!acc) return;
    const d = String(vnDate || this._currentVnDate());
    const knbAdd = Math.max(0, Number(knb) || 0);
    const itemsAdd = Math.max(0, Number(items) || 0);
    acc.stats.totalGoldSent += Math.max(0, Number(gold) || 0);
    acc.stats.totalKnbSent += knbAdd;
    acc.stats.totalItemsSent += itemsAdd;
    acc.stats.totalTransfers += 1;
    acc.stats.lastTransferAt = new Date().toISOString();
    if (acc.stats.dailyDate !== d) {
      acc.stats.dailyDate = d;
      acc.stats.knbSentToday = 0;
      acc.stats.itemsSentToday = 0;
      acc.stats.transfersToday = 0;
    }
    acc.stats.knbSentToday = (Number(acc.stats.knbSentToday) || 0) + knbAdd;
    acc.stats.itemsSentToday = (Number(acc.stats.itemsSentToday) || 0) + itemsAdd;
    acc.stats.transfersToday = (Number(acc.stats.transfersToday) || 0) + 1;
    this.save();
  }

  resetAllTransferStats() {
    let count = 0;
    for (const acc of this.data.accounts) {
      acc.stats = {
        totalGoldSent: 0,
        totalKnbSent: 0,
        totalItemsSent: 0,
        totalTransfers: 0,
        lastTransferAt: null,
        dailyDate: '',
        knbSentToday: 0,
        itemsSentToday: 0,
        transfersToday: 0,
        runDate: '',
        runSecondsToday: 0,
        totalRunSeconds: 0
      };
      count++;
    }
    this.save();
    return count;
  }

  _ensureDailyProgress(acc) {
    if (!acc.dailyProgress || typeof acc.dailyProgress !== 'object') {
      acc.dailyProgress = {
        farmDoneDate: '',
        towerDoneDate: '',
        towerSpeedFpm: 0,
        towerSpeedDate: '',
        towerFirstMeasureAt: 0,
        towerSpeedSamples: 0,
        towerFloorToday: 0,
        towerAbsFloor: 0,
        lastUyThacAt: 0,
        bossHkSlotsDone: [],
        bossHkKillsDate: '',
        bossHkKillsToday: 0,
        lbstBossHkDate: '',
        lbstBossHkKillsToday: 0,
        bossHkMissReasons: {}
      };
    }
    if (!acc.dailyProgress.bossHkMissReasons || typeof acc.dailyProgress.bossHkMissReasons !== 'object') {
      acc.dailyProgress.bossHkMissReasons = {};
    }
    return acc.dailyProgress;
  }

  markAccountFarmDone(accId, vnDate) {
    const acc = this.getAccount(accId);
    if (!acc) return false;
    const dp = this._ensureDailyProgress(acc);
    const d = String(vnDate || '');
    if (dp.farmDoneDate === d) return true;
    dp.farmDoneDate = d;
    this.save();
    return true;
  }

  clearAccountFarmDone(accId) {
    const acc = this.getAccount(accId);
    if (!acc) return false;
    const dp = this._ensureDailyProgress(acc);
    if (!dp.farmDoneDate) return false;
    dp.farmDoneDate = '';
    this.save();
    return true;
  }

  markAccountTowerDone(accId, vnDate) {
    const acc = this.getAccount(accId);
    if (!acc) return false;
    const dp = this._ensureDailyProgress(acc);
    const d = String(vnDate || '');
    let changed = false;
    if (dp.towerDoneDate !== d) {
      dp.towerDoneDate = d;
      changed = true;
    }
    if (acc.autoConfig?.thapNeDon && dp.farmDoneDate !== d) {
      dp.farmDoneDate = d;
      changed = true;
    }
    if (changed) this.save();
    return true;
  }

  clearAccountTowerDone(accId, { floorToday = null, absFloor = null } = {}) {
    const acc = this.getAccount(accId);
    if (!acc) return false;
    const dp = this._ensureDailyProgress(acc);
    let changed = false;
    if (dp.towerDoneDate) {
      dp.towerDoneDate = '';
      changed = true;
    }
    if (acc.autoConfig?.thapNeDon && dp.farmDoneDate) {
      dp.farmDoneDate = '';
      changed = true;
    }
    if (typeof floorToday === 'number' && Number.isFinite(floorToday) && floorToday >= 0) {
      const nextFloor = Math.min(1000, Math.floor(floorToday));
      if (dp.towerFloorToday !== nextFloor) {
        dp.towerFloorToday = nextFloor;
        changed = true;
      }
    }
    if (typeof absFloor === 'number' && Number.isFinite(absFloor) && absFloor > 0) {
      const nextAbs = Math.floor(absFloor);
      if (dp.towerAbsFloor !== nextAbs) {
        dp.towerAbsFloor = nextAbs;
        changed = true;
      }
    }
    if (changed) this.save();
    return changed;
  }

  markAccountUyThac(accId, ts = Date.now()) {
    const acc = this.getAccount(accId);
    if (!acc) return false;
    const dp = this._ensureDailyProgress(acc);
    dp.lastUyThacAt = Math.max(0, Math.floor(Number(ts) || Date.now()));
    this.save();
    return true;
  }

  updateAccountTowerMetrics(accId, { speedFpm = null, speedDate = '', floorToday = null, absFloor = null, nowMs = Date.now() } = {}) {
    const acc = this.getAccount(accId);
    if (!acc) return false;
    const dp = this._ensureDailyProgress(acc);
    let changed = false;
    if (typeof speedFpm === 'number' && Number.isFinite(speedFpm) && speedFpm >= 0) {
      const clean = Math.min(120, Math.round(speedFpm * 100) / 100);
      const prev = Number(dp.towerSpeedFpm || 0);
      if (clean > 0) {
        if (!dp.towerFirstMeasureAt) {
          dp.towerFirstMeasureAt = nowMs;
          changed = true;
        }
        dp.towerSpeedSamples = (Number(dp.towerSpeedSamples) || 0) + 1;
        changed = true;
        const smoothed = prev > 0
          ? Math.round((0.65 * prev + 0.35 * clean) * 100) / 100
          : clean;
        if (dp.towerSpeedFpm !== smoothed) {
          dp.towerSpeedFpm = smoothed;
          changed = true;
        }
      }
      if (speedDate && dp.towerSpeedDate !== String(speedDate)) {
        dp.towerSpeedDate = String(speedDate);
        changed = true;
      }
    }
    if (typeof floorToday === 'number' && Number.isFinite(floorToday) && floorToday >= 0) {
      const nextFloor = Math.min(1000, Math.floor(floorToday));
      if (nextFloor !== dp.towerFloorToday) {
        dp.towerFloorToday = nextFloor;
        changed = true;
      }
    }
    if (typeof absFloor === 'number' && Number.isFinite(absFloor) && absFloor > 0) {
      const nextAbs = Math.floor(absFloor);
      if (nextAbs !== dp.towerAbsFloor) {
        dp.towerAbsFloor = nextAbs;
        changed = true;
      }
    }
    if (changed) this.save();
    return changed;
  }

  markAccountBossSlotDone(accId, slotId, vnDate) {
    const acc = this.getAccount(accId);
    if (!acc || !slotId) return false;
    const dp = this._ensureDailyProgress(acc);
    const normSlotId = this._normalizeBossSlotId(slotId);
    const d = String(vnDate || '');
    if (dp.bossHkKillsDate !== d) {
      dp.bossHkSlotsDone = [];
      dp.bossHkKillsToday = 0;
      dp.bossHkKillsDate = d;
      dp.bossHkMissReasons = {};
    }
    let changed = false;
    if (dp.bossHkMissReasons && dp.bossHkMissReasons[normSlotId]) {
      delete dp.bossHkMissReasons[normSlotId];
      changed = true;
    }
    if (!dp.bossHkSlotsDone.includes(normSlotId)) {
      dp.bossHkSlotsDone.push(normSlotId);
      dp.bossHkKillsToday = dp.bossHkSlotsDone.length;
      changed = true;
    }
    if (changed) this.save();
    return true;
  }

  markAccountBossSlotMissed(accId, slotId, code, reason, vnDate) {
    const acc = this.getAccount(accId);
    if (!acc || !slotId) return false;
    const dp = this._ensureDailyProgress(acc);
    const normSlotId = this._normalizeBossSlotId(slotId);
    const d = String(vnDate || '');
    if (dp.bossHkKillsDate !== d) {
      dp.bossHkSlotsDone = [];
      dp.bossHkKillsToday = 0;
      dp.bossHkKillsDate = d;
      dp.bossHkMissReasons = {};
    }
    if (dp.bossHkSlotsDone.includes(normSlotId)) return false;
    const prev = dp.bossHkMissReasons[normSlotId];
    if (prev && prev.code === code && prev.reason === reason) return false;
    dp.bossHkMissReasons[normSlotId] = { code: String(code || 'MISSED'), reason: String(reason || ''), at: Date.now() };
    this.save();
    return true;
  }

  recordAccountLbstBossKill(accId, vnDate, totalToday) {
    const acc = this.getAccount(accId);
    if (!acc) return false;
    const dp = this._ensureDailyProgress(acc);
    const d = String(vnDate || this._currentVnDate());
    const n = Math.max(0, Math.floor(Number(totalToday) || 0));
    if (dp.lbstBossHkDate !== d) {
      dp.lbstBossHkDate = d;
      dp.lbstBossHkKillsToday = n;
      this.save();
      return true;
    }
    if (n > (Number(dp.lbstBossHkKillsToday) || 0)) {
      dp.lbstBossHkKillsToday = n;
      this.save();
      return true;
    }
    return false;
  }

  recordAccountBossDuration(accId, durSec) {
    const acc = this.getAccount(accId);
    if (!acc || !(Number(durSec) > 0)) return false;
    const dp = this._ensureDailyProgress(acc);
    const clean = Math.max(1, Math.min(1800, Math.round(Number(durSec))));
    const prev = Number(dp.bossAvgSec || 0);
    dp.bossLastSec = clean;
    dp.bossSamples = (Number(dp.bossSamples) || 0) + 1;
    dp.bossAvgSec = prev > 0 ? Math.round(0.6 * prev + 0.4 * clean) : clean;
    this.save();
    return true;
  }

  addAccountRunSeconds(accId, deltaSec, vnDate = '', { persist = true } = {}) {
    const acc = this.getAccount(accId);
    const add = Math.max(0, Math.floor(Number(deltaSec) || 0));
    if (!acc || add <= 0) return false;
    const d = String(vnDate || this._currentVnDate());
    if (!acc.stats || typeof acc.stats !== 'object') {
      acc.stats = { totalGoldSent: 0, totalKnbSent: 0, totalItemsSent: 0, totalTransfers: 0, lastTransferAt: null, dailyDate: '', knbSentToday: 0, itemsSentToday: 0, transfersToday: 0, runDate: d, runSecondsToday: 0, totalRunSeconds: 0 };
    }
    if (acc.stats.runDate !== d) {
      acc.stats.runDate = d;
      acc.stats.runSecondsToday = 0;
    }
    acc.stats.runSecondsToday = (Number(acc.stats.runSecondsToday) || 0) + add;
    acc.stats.totalRunSeconds = (Number(acc.stats.totalRunSeconds) || 0) + add;
    if (persist) this.save();
    return true;
  }

  updateAccountSmartTgd(accId, { tgdUntilMs = null, smartTgdState = null, smartTgdNote = null, deferredUntilMs = null } = {}) {
    const acc = this.getAccount(accId);
    if (!acc) return false;
    const dp = this._ensureDailyProgress(acc);
    let changed = false;
    if (typeof tgdUntilMs === 'number' && Number.isFinite(tgdUntilMs) && tgdUntilMs >= 0 && dp.tgdUntilMs !== tgdUntilMs) {
      dp.tgdUntilMs = tgdUntilMs;
      changed = true;
    }
    if (typeof smartTgdState === 'string') {
      const nextState = smartTgdState.trim();
      if (dp.tgdSmartState !== nextState) {
        dp.tgdSmartState = nextState;
        changed = true;
      }
    }
    if (typeof smartTgdNote === 'string') {
      const nextNote = smartTgdNote.trim();
      if (dp.tgdSmartNote !== nextNote) {
        dp.tgdSmartNote = nextNote;
        changed = true;
      }
    }
    if (typeof deferredUntilMs === 'number' && Number.isFinite(deferredUntilMs) && deferredUntilMs >= 0 && dp.tgdDeferredUntilMs !== deferredUntilMs) {
      dp.tgdDeferredUntilMs = deferredUntilMs;
      changed = true;
    }
    if (changed) this.save();
    return changed;
  }

  addRareLootEntry({ accountId = '', username = '', charName = '', kind = '', itemName = '', source = '', vnDate = '', at = Date.now() } = {}) {
    const cleanName = String(itemName || '').trim();
    const cleanKind = String(kind || '').trim();
    if (!cleanName) return false;
    // Bỏ qua đồ Hoàng Kim bộ chung và trang bị Đồ HKMP đang có sẵn; chỉ giữ Đồ Phổ HKMP, Đồ Phổ và Nhẫn +Kỹ năng
    if (cleanKind === 'Trang Bị Hoàng Kim' || cleanKind === 'Đồ HKMP') return false;
    if (!Array.isArray(this.data.rareLootHistory)) this.data.rareLootHistory = [];
    const nowTs = Number(at) || Date.now();
    const accKey = String(accountId || '');
    const dupIdx = this.data.rareLootHistory.findIndex((it) =>
      it &&
      it.accountId === accKey &&
      String(it.itemName || '').toLowerCase() === cleanName.toLowerCase() &&
      Math.abs(nowTs - (Number(it.at) || 0)) <= 15_000
    );
    if (dupIdx >= 0) {
      if (source && !this.data.rareLootHistory[dupIdx].source) {
        this.data.rareLootHistory[dupIdx].source = String(source).trim();
        this.save();
      }
      return false;
    }
    this.data.rareLootHistory.unshift({
      at: nowTs,
      vnDate: String(vnDate || this._currentVnDate()),
      accountId: accKey,
      username: String(username || ''),
      charName: String(charName || ''),
      kind: cleanKind,
      itemName: cleanName,
      source: String(source || '').trim()
    });
    if (this.data.rareLootHistory.length > 120) {
      this.data.rareLootHistory.length = 120;
    }
    this.save();
    return true;
  }

  listRareLootHistory() {
    if (!Array.isArray(this.data.rareLootHistory)) return [];
    return this.data.rareLootHistory.filter((it) => it && it.kind !== 'Trang Bị Hoàng Kim' && it.kind !== 'Đồ HKMP');
  }

  rolloverDailyStatsIfNeeded(vnDate = '') {
    const d = String(vnDate || this._currentVnDate()).trim();
    if (!d) return false;
    if (this.data.lastStatsVnDate === d) return false;
    this.data.lastStatsVnDate = d;
    for (const acc of this.data.accounts) {
      if (!acc.stats) {
        acc.stats = {
          totalGoldSent: 0, totalKnbSent: 0, totalItemsSent: 0, totalTransfers: 0,
          lastTransferAt: null, dailyDate: d, knbSentToday: 0, itemsSentToday: 0,
          transfersToday: 0, runDate: d, runSecondsToday: 0, totalRunSeconds: 0
        };
      } else {
        acc.stats.dailyDate = d;
        acc.stats.knbSentToday = 0;
        acc.stats.itemsSentToday = 0;
        acc.stats.transfersToday = 0;
        acc.stats.runDate = d;
        acc.stats.runSecondsToday = 0;
      }
      const dp = acc.dailyProgress || {};
      acc.dailyProgress = {
        ...dp,
        farmDoneDate: '',
        towerDoneDate: '',
        towerFloorToday: 0,
        bossHkSlotsDone: [],
        bossHkKillsDate: d,
        bossHkKillsToday: 0,
        lbstBossHkDate: d,
        lbstBossHkKillsToday: 0,
        bossHkMissReasons: {}
      };
    }
    this.save();
    return true;
  }

  clearRareLootHistory() {
    const n = Array.isArray(this.data.rareLootHistory) ? this.data.rareLootHistory.length : 0;
    this.data.rareLootHistory = [];
    if (n > 0) this.save();
    return n;
  }

  resetDailyProgress(accId = null) {
    let count = 0;
    for (const acc of this.data.accounts) {
      if (accId && acc.id !== accId) continue;
      const keepSpeedFpm = Math.max(0, Number(acc.dailyProgress?.towerSpeedFpm || 0) || 0);
      const keepSpeedDate = String(acc.dailyProgress?.towerSpeedDate || '');
      const keepFirstMeasureAt = Math.max(0, Number(acc.dailyProgress?.towerFirstMeasureAt || 0) || 0);
      const keepSamples = Math.max(0, Math.floor(Number(acc.dailyProgress?.towerSpeedSamples || 0) || 0));
      const keepAbsFloor = Math.max(0, Math.floor(Number(acc.dailyProgress?.towerAbsFloor || 0) || 0));
      const keepUyThacAt = Math.max(0, Number(acc.dailyProgress?.lastUyThacAt || 0) || 0);
      const keepBossAvg = Math.max(0, Number(acc.dailyProgress?.bossAvgSec || 0) || 0);
      const keepBossLast = Math.max(0, Number(acc.dailyProgress?.bossLastSec || 0) || 0);
      const keepBossSamples = Math.max(0, Math.floor(Number(acc.dailyProgress?.bossSamples || 0) || 0));
      const keepTgdUntil = Math.max(0, Number(acc.dailyProgress?.tgdUntilMs || 0) || 0);
      acc.dailyProgress = {
        farmDoneDate: '',
        towerDoneDate: '',
        towerSpeedFpm: keepSpeedFpm,
        towerSpeedDate: keepSpeedDate,
        towerFirstMeasureAt: keepFirstMeasureAt,
        towerSpeedSamples: keepSamples,
        towerFloorToday: 0,
        towerAbsFloor: keepAbsFloor,
        lastUyThacAt: keepUyThacAt,
        bossAvgSec: keepBossAvg,
        bossLastSec: keepBossLast,
        bossSamples: keepBossSamples,
        tgdUntilMs: keepTgdUntil,
        tgdSmartState: '',
        tgdSmartNote: '',
        tgdDeferredUntilMs: 0,
        bossHkSlotsDone: [],
        bossHkKillsDate: '',
        bossHkKillsToday: 0,
        lbstBossHkDate: '',
        lbstBossHkKillsToday: 0,
        bossHkMissReasons: {}
      };
      count++;
    }
    if (count > 0) this.save();
    return count;
  }

  sessionFilePath(accId) {
    const safe = String(accId || '').replace(/[^a-zA-Z0-9_-]/g, '_');
    return path.join(this.sessionsDir, `${safe}.json`);
  }

  loadSessionSnapshot(accId) {
    const p = this.sessionFilePath(accId);
    if (!fs.existsSync(p)) return null;
    try {
      return JSON.parse(fs.readFileSync(p, 'utf8'));
    } catch {
      return null;
    }
  }

  saveSessionSnapshot(accId, snapshot) {
    if (!snapshot || typeof snapshot !== 'object') return;
    this.ensureDirs();
    const clean = { ...snapshot };
    delete clean.h5_ipdu;
    const p = this.sessionFilePath(accId);
    fs.writeFileSync(p, JSON.stringify(clean), 'utf8');
  }
}
