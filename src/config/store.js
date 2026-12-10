import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const DEFAULT_GAME_URL = 'https://volamidle.pages.dev';
export const MAX_ACCOUNTS_PER_IP = 8;

export function defaultAutoConfig(role = 'CLONE') {
  const isMain = String(role).toUpperCase() === 'MAIN';
  return {
    on: true,
    theGiaoDich: false,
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
    afterDailyEnabled: !isMain,
    afterDailyFarm: !isMain,
    farmMap: 'Mạc Bắc Thảo Nguyên',
    thap: false,
    thapAfterMode: 'NORMAL',
    thapNeDon: false,
    thapNeDonStyle: 'AUTO',
    thapMainSkill: '',
    qht: false,
    qhtMua: false,
    tbkTinVat: false,
    bangLbdt: false,
    bangPd: false,
    doiNguyenLieu: [],
    tbk: true,
    stUseMax: 0,
    onlyTowerHetAction: 'FARM',
    onlyTowerStMax: 0,
    afterTowerHetAction: 'FARM',
    afterTowerStMax: 0
  };
}

export function defaultTransferConfig() {
  return {
    enabled: true,
    mode: 'MAIL', // 'MAIL' (recommended, zero snipe risk) | 'MARKET'
    targetMainCharName: '',
    keepGold: 500000,
    sendGoldThreshold: 1000000,
    keepKnb: 0,
    sendKnbThreshold: 0,
    categories: ['vlmt', 'ttk', 'rngua', 'hkmp', 'hk', 'bk', 'dophotim'],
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
    blockHeavyAssets: true,
    disableCanvasRender: false,
    fpsHeadlessMs: 115,
    staggerLoginMs: 4500,
    softReloadMinutes: 240,
    maxAccountsPerIp: MAX_ACCOUNTS_PER_IP,
    shiftRotationEnabled: true,
    shiftDurationMinutes: 90,
    autoSwitchWhenDailyDone: true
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
export function parseProxyInput(raw) {
  const s = String(raw || '').trim();
  if (!s) {
    return { proxyUrl: '', username: '', password: '' };
  }

  // Handle ip:port:user:pass (and passwords containing colons)
  if (!s.includes('://')) {
    const parts = s.split(':');
    if (parts.length >= 4 && /^\d+$/.test(parts[1])) {
      return {
        proxyUrl: `http://${parts[0].trim()}:${parts[1].trim()}`,
        username: parts[2].trim(),
        password: parts.slice(3).join(':').trim()
      };
    }
    if (parts.length === 2 && /^\d+$/.test(parts[1])) {
      return {
        proxyUrl: `http://${parts[0].trim()}:${parts[1].trim()}`,
        username: '',
        password: ''
      };
    }
  }

  try {
    const withScheme = s.includes('://') ? s : `http://${s}`;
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

export function normalizeAccount(raw = {}, existing = null) {
  const role = String(raw.role || existing?.role || 'CLONE').toUpperCase() === 'MAIN' ? 'MAIN' : 'CLONE';
  const baseAuto = existing?.autoConfig || defaultAutoConfig(role);
  const baseTransfer = existing?.transferConfig || defaultTransferConfig();
  return {
    id: String(raw.id || existing?.id || crypto.randomUUID()),
    username: String(raw.username ?? existing?.username ?? '').trim(),
    password: String(raw.password ?? existing?.password ?? ''),
    charName: String(raw.charName ?? existing?.charName ?? '').trim(),
    role,
    mainAccountId: String(raw.mainAccountId ?? existing?.mainAccountId ?? '').trim(),
    proxyGroupId: String(raw.proxyGroupId ?? existing?.proxyGroupId ?? 'direct').trim() || 'direct',
    shiftGroup: Number.isFinite(Number(raw.shiftGroup ?? existing?.shiftGroup))
      ? Math.max(0, Math.floor(Number(raw.shiftGroup ?? existing?.shiftGroup)))
      : 0, // 0 = auto balance <=8 per IP
    enabled: raw.enabled !== undefined ? Boolean(raw.enabled) : (existing?.enabled ?? true),
    notes: String(raw.notes ?? existing?.notes ?? '').trim(),
    autoConfig: { ...baseAuto, ...(raw.autoConfig || {}) },
    transferConfig: { ...baseTransfer, ...(raw.transferConfig || {}) },
    stats: {
      totalGoldSent: Number(raw.stats?.totalGoldSent ?? existing?.stats?.totalGoldSent ?? 0),
      totalKnbSent: Number(raw.stats?.totalKnbSent ?? existing?.stats?.totalKnbSent ?? 0),
      totalItemsSent: Number(raw.stats?.totalItemsSent ?? existing?.stats?.totalItemsSent ?? 0),
      totalTransfers: Number(raw.stats?.totalTransfers ?? existing?.stats?.totalTransfers ?? 0),
      lastTransferAt: raw.stats?.lastTransferAt ?? existing?.stats?.lastTransferAt ?? null
    }
  };
}

/**
 * Bulk import parser:
 * Supported per line (separated by | or , or ; or tab):
 *   username|password
 *   username|password|role
 *   username|password|role|proxyGroupId
 *   username|password|role|proxyGroupId|charName
 */
export function parseBulkAccounts(text, defaults = {}) {
  const lines = String(text || '').split(/\r?\n/);
  const out = [];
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
    out.push(normalizeAccount({
      username,
      password,
      role,
      proxyGroupId,
      charName,
      mainAccountId: defaults.mainAccountId || ''
    }));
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
      settings: defaultSettings(),
      proxyGroups: [defaultDirectProxyGroup()],
      accounts: []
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
      const accounts = Array.isArray(parsed.accounts)
        ? parsed.accounts.map((a) => normalizeAccount(a))
        : [];
      this.data = {
        version: 1,
        settings,
        proxyGroups: proxyGroups.map((g) => ({
          ...defaultDirectProxyGroup(),
          ...g,
          maxOnline: Math.max(1, Math.min(MAX_ACCOUNTS_PER_IP, Number(g.maxOnline || MAX_ACCOUNTS_PER_IP)))
        })),
        accounts
      };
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
    next.softReloadMinutes = Math.max(30, Math.min(1440, Number(next.softReloadMinutes) || 240));
    next.shiftDurationMinutes = Math.max(10, Math.min(720, Number(next.shiftDurationMinutes) || 90));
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
    const parsed = isDirect
      ? { proxyUrl: '', username: '', password: '' }
      : parseProxyInput(input.proxyUrl || input.rawProxy || '');
    const maxOnline = Math.max(1, Math.min(MAX_ACCOUNTS_PER_IP, Number(input.maxOnline || MAX_ACCOUNTS_PER_IP)));
    const record = {
      id,
      name: String(input.name || (isDirect ? 'IP Gốc (Mạng nhà)' : parsed.proxyUrl || id)).trim(),
      proxyUrl: parsed.proxyUrl,
      username: input.username !== undefined ? String(input.username).trim() : parsed.username,
      password: input.password !== undefined ? String(input.password) : parsed.password,
      maxOnline,
      notes: String(input.notes || '').trim()
    };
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

  upsertAccount(input) {
    const existing = input.id ? this.getAccount(input.id) : null;
    const acc = normalizeAccount(input, existing);
    if (!acc.username) throw new Error('Thiếu tên đăng nhập');
    if (existing) {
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

  bulkImportAccounts(text, defaults = {}) {
    const parsed = parseBulkAccounts(text, defaults);
    const added = [];
    const skipped = [];
    for (const acc of parsed) {
      const exists = this.data.accounts.some(
        (a) => a.username.toLowerCase() === acc.username.toLowerCase()
      );
      if (exists) {
        skipped.push(acc.username);
        continue;
      }
      if (!this.data.proxyGroups.some((g) => g.id === acc.proxyGroupId)) {
        acc.proxyGroupId = 'direct';
      }
      this.data.accounts.push(acc);
      added.push(acc);
    }
    if (added.length > 0) this.save();
    return { added, skipped };
  }

  deleteAccount(id) {
    this.data.accounts = this.data.accounts.filter((a) => a.id !== id);
    const snap = this.sessionFilePath(id);
    if (fs.existsSync(snap)) {
      try { fs.unlinkSync(snap); } catch {}
    }
    this.save();
  }

  applyPresetToClones({ autoConfig, transferConfig, accountIds = null }) {
    let count = 0;
    for (const acc of this.data.accounts) {
      const match = Array.isArray(accountIds) && accountIds.length > 0
        ? accountIds.includes(acc.id)
        : acc.role === 'CLONE';
      if (!match) continue;
      if (autoConfig) acc.autoConfig = { ...acc.autoConfig, ...autoConfig };
      if (transferConfig) acc.transferConfig = { ...acc.transferConfig, ...transferConfig };
      count++;
    }
    if (count > 0) this.save();
    return count;
  }

  recordTransferStats(accId, { gold = 0, knb = 0, items = 0 }) {
    const acc = this.getAccount(accId);
    if (!acc) return;
    acc.stats.totalGoldSent += Math.max(0, Number(gold) || 0);
    acc.stats.totalKnbSent += Math.max(0, Number(knb) || 0);
    acc.stats.totalItemsSent += Math.max(0, Number(items) || 0);
    acc.stats.totalTransfers += 1;
    acc.stats.lastTransferAt = new Date().toISOString();
    this.save();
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
    const p = this.sessionFilePath(accId);
    fs.writeFileSync(p, JSON.stringify(snapshot), 'utf8');
  }
}
