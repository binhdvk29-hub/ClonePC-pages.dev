(function () {
  'use strict';
  var VER = '__VER__';
  var TAB = __TAB__;
  var CFG0 = __CFG__;
  var TOUCH0 = __TOUCH__;
  var IMM0 = __IMMEDIATE__;

  try {
    if (!window.__deviceOptProfile) window.__deviceOptProfile = '__DEVICE_OPT__';
    if (window.__vlmAuto && window.__vlmAuto.ver === VER) {
      window.__vlmAuto.setCfg(CFG0, TOUCH0, IMM0);
      if (IMM0 && window.__vlmAuto.tick) window.__vlmAuto.tick();
      return 'ok';
    }
    if (window.__vlmTickTimer) { clearInterval(window.__vlmTickTimer); window.__vlmTickTimer = 0; }
    if (window.__vlmTickDelayTimer) { clearTimeout(window.__vlmTickDelayTimer); window.__vlmTickDelayTimer = 0; }
    if (window.__vlmOrbitTimer) { clearTimeout(window.__vlmOrbitTimer); clearInterval(window.__vlmOrbitTimer); window.__vlmOrbitTimer = 0; }
    if (window.__vlmAutoBtnTimer) { clearInterval(window.__vlmAutoBtnTimer); window.__vlmAutoBtnTimer = 0; }
    if (window.__vlmIdleUiTimer) { clearInterval(window.__vlmIdleUiTimer); window.__vlmIdleUiTimer = 0; }
    if (window.__vlmBossHkWatchTimer) { clearInterval(window.__vlmBossHkWatchTimer); window.__vlmBossHkWatchTimer = 0; }
    if (window.__vlmOrbitRelease) window.__vlmOrbitRelease();
  } catch (e0) {}

  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };

  // Giờ Việt Nam GMT+7: làm mới hoạt động lúc 00:00:01; Thẻ Giao Dịch dùng mốc 00:00:00.
  var vnDay = function () {
    var v = new Date(Date.now() + 7 * 3600e3 - 1000);
    return v.getUTCFullYear() + '-' + (v.getUTCMonth() + 1) + '-' + v.getUTCDate();
  };
  var vnTradeDay = function () {
    var v = new Date(Date.now() + 7 * 3600e3);
    return v.getUTCFullYear() + '-' + (v.getUTCMonth() + 1) + '-' + v.getUTCDate();
  };
  var dayIdForKey = function (k) {
    return k === 'theGd' ? vnTradeDay() : vnDay();
  };

  var norm = function (s) {
    return String(s || '').toLowerCase().normalize('NFC').replace(/\s+/g, ' ').trim();
  };
  var noAccent = function (s) {
    return norm(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
  };

  var DEF = { on: false, theGiaoDich: false, dt: true, ldtMua: true, k2k: 0, pd: true, st: true, stUseMax: 0, lbMua: 0,
    knbMua: 0, knbGiu: 0, qua: true, evHb: false, evDhb: false, khan: true, ttl: true,
    ttlMua: false, tt2: true, tt2Mua: false, pb: true, pbMu: false, pbMuFloor: 0, pbMuClass: '', pbMuAutoSell: true, pbMuSellTier: 1, wb: false, afterDailyEnabled: false, afterDailyFarm: false, farmMap: '', tbk: false, thap: false, thapAfterMode: 'AUTO', thapNeDon: false, thapNeDonStyle: 'AUTO', thapOrbitSpeed: 'FAST', thapMainSkill: '', qht: false, qhtMua: false,
    onlyTowerHetAction: 'FARM', onlyTowerStMax: 0, afterTowerHetAction: 'FARM', afterTowerStMax: 0,
    lienDau: false, lienDauMua: 0, uyThacWhenOut: false, treoMayToiManHinh: true,
    autoApplyGamePrefs: true, autoSellJunk: true };

  var A = {
    cfg: Object.assign({}, DEF, CFG0 || {}),
    busy: false,
    userAt: 0,
    touchK: (typeof TOUCH0 === 'number' ? TOUCH0 : 0),
    cool: {},
    st: null,
    stT: 0,
    started: 0,
    immediate: !!IMM0,
    immUntil: IMM0 ? (Date.now() + 120000) : 0,
    lastDay: vnDay(),
    lastTradeDay: vnTradeDay(),
    last: '',
    lastAt: 0,
    pbOut: 0,
    pbSeen: 0,
    pbStartedAt: 0,
    pbSig: '',
    pbSigAt: 0,
    pbMuOut: 0,
    pbMuSeen: 0,
    pbMuStartedAt: 0,
    pbMuSig: '',
    pbMuSigAt: 0,
    muLastState: null,
    muLastAt: 0,
    dtLastProgressAt: 0,
    dtLastToday: -1,
    dtUnreach: false,
    lastSweep10mAt: 0,
    knb0005Day: '',
    knbSyncUntil: 0,
    lastMapSelected: '',
    checkedQueue: [],
    koWaitingRecovery: false,
    koDetectedAt: 0,
    lastDeadRecovAt: 0,
    towerOutsideFailStreak: 0,
    lastSellJunkAt: 0,
    gamePrefsAppliedSession: false,
    activeLbstBossKey: '',
    activeLbstBossAt: 0,
    lbstBossCountedKey: '',
    modeMismatchHits: 0,
    _expectedMode: '',
    _actualMode: '',
    towerMetric: {
      floor: 0,
      secPerFloor: 0,
      floorsPer30m: 0,
      prevFloor: 0,
      prevSecPerFloor: 0,
      leftTowerAt: 0,
      floorEnteredAt: 0,
      wasInTower: false
    },
    info: null,
    gate: 0
  };

  var LOG_STATE = {
    lastRaw: '',
    lastNormKey: '',
    lastSentAt: 0,
    dupCount: 0,
    lastFlushTimer: 0
  };

  function isRareItemOrMilestone(txt) {
    var s = String(txt || '');
    var na = noAccent(s);
    if (na.indexOf('do pho') >= 0) return true;
    if (na.indexOf('hoang kim mon phai') >= 0 || /\bhkmp\b/.test(na)) return true;
    if (na.indexOf('can khon') >= 0 || na.indexOf('vo danh') >= 0 || na.indexOf('than ma') >= 0) return true;
    return false;
  }

  function buildCoalescedLogText(rawText, dupCount) {
    var clean = String(rawText || '').replace(/\s+/g, ' ').trim();
    if (!clean) return '';
    var prefix = isRareItemOrMilestone(clean) ? '🌟 [QUÝ] ' : '🤖 ';
    var suffix = dupCount > 1 ? (' (x' + dupCount + ')') : '';
    return prefix + clean + suffix;
  }

  function pushBridgeLog(formatted) {
    if (!formatted) return;
    A.last = formatted;
    A.lastAt = Date.now();
    try {
      if (window.AndroidBridge && window.AndroidBridge.onGameLog) {
        window.AndroidBridge.onGameLog(TAB, formatted);
      }
    } catch (e) {}
  }

  function normalizeLogGroupKey(txt) {
    return noAccent(txt || '')
      .replace(/\d+(?:[.,]\d+)?/g, '#')
      .replace(/\s+/g, ' ')
      .trim();
  }

  var STATIC_DUNGEONS = [
    { id: 'dvc', lv: 20 },
    { id: 'tbk', lv: 50 },
    { id: 'lal', lv: 80 },
    { id: 'pdq', lv: 110 },
    { id: 'kct', lv: 140 },
    { id: 'mcb', lv: 170 },
    { id: 'hsl', lv: 190 }
  ];

  var MU_FLOOR_LV = [20, 50, 80, 110, 140, 170, 190];
  var MU_CLASSES = ['DK', 'DW', 'ELF', 'MG', 'DL'];
  var MU_TIER_RAW = ['0_0,0_1,0_2,0_3,0_4,0_5,0_6,0_7,0_8,0_9,0_10,1_0,1_1,1_2,1_3,1_4,1_5,1_6,2_0,2_1,2_2,2_3,3_1,3_2,3_3,3_5,3_6,3_7,4_0,4_1,4_2,4_3,4_4,4_8,4_9,4_10,4_11,5_0,5_1,5_2,6_0,6_1,6_2,6_3,6_4,6_5,6_6,6_7,6_8,6_9,6_10,7_0,7_2,7_4,7_5,7_6,7_7,7_8,7_10,7_11,7_12,7_13,7_62,7_63,7_64,8_0,8_2,8_4,8_5,8_6,8_7,8_8,8_10,8_11,8_12,8_62,8_63,8_64,9_0,9_2,9_4,9_5,9_6,9_7,9_8,9_10,9_11,9_12,9_62,9_63,9_64,10_0,10_2,10_4,10_5,10_6,10_7,10_8,10_10,10_11,10_12,10_13,10_62,10_63,10_64,11_0,11_2,11_4,11_5,11_6,11_7,11_8,11_10,11_11,11_12,11_13,11_62,11_63,11_64',
    '0_11,0_12,0_13,0_14,0_15,1_7,1_8,2_4,2_5,2_6,2_8,2_9,3_0,3_4,3_8,3_9,4_5,4_6,4_12,4_13,4_14,5_3,5_4,5_5,5_6,5_7,6_11,6_12,6_13,6_14,6_15,6_16,6_21,7_1,7_3,7_9,7_14,7_25,7_26,7_34,7_35,7_36,7_66,7_67,7_68,7_69,8_1,8_3,8_9,8_13,8_14,8_15,8_25,8_26,8_34,8_35,8_36,8_66,8_67,8_68,8_69,8_71,9_1,9_3,9_9,9_13,9_14,9_15,9_25,9_26,9_34,9_35,9_36,9_66,9_67,9_68,9_69,9_71,10_1,10_3,10_9,10_14,10_15,10_16,10_18,10_19,10_25,10_26,10_27,10_34,10_35,10_36,10_66,10_67,10_68,10_69,10_71,11_1,11_3,11_9,11_14,11_15,11_16,11_18,11_25,11_26,11_34,11_35,11_36,11_66,11_67,11_68,11_69,11_71',
    '0_16,0_17,0_18,0_19,0_24,0_25,0_31,2_7,2_10,2_11,2_15,3_10,4_16,4_17,4_18,4_19,4_22,5_8,5_9,5_10,5_13,6_17,6_18,6_19,6_20,7_16,7_17,7_18,7_19,7_21,7_22,7_24,7_27,7_28,7_38,7_45,7_46,7_49,7_50,7_51,7_52,8_16,8_17,8_18,8_19,8_20,8_24,8_27,8_28,8_37,8_38,9_16,9_17,9_18,9_19,9_20,9_21,9_22,9_24,9_27,9_28,9_37,9_38,9_45,9_46,9_47,9_48,9_49,9_50,9_51,9_52,10_17,10_20,10_21,10_22,10_23,10_24,10_28,10_29,10_30,10_31,10_33,10_37,10_38,10_45,10_46,10_47,10_48,10_49,10_50,10_51,10_52,11_17,11_19,11_20,11_21,11_22,11_23,11_24,11_27,11_28,11_37,11_38,11_45,11_46,11_47,11_48,11_49,11_50,11_51,11_52',
    '2_16,7_29,7_30,7_31,7_33,8_21,8_22,8_23,8_45,8_46,8_47,8_48,8_49,8_50,8_51,8_52,9_23,10_32,11_29,11_30,11_31,11_32,11_33',
    '0_20,0_21,0_22,0_23,0_26,0_27,0_28,2_12,2_13,2_14,2_17,2_18,3_11,4_20,4_21,4_23,4_24,5_11,5_12,5_30,5_31,5_33,8_29,8_30,8_31,8_32,8_33,9_29,9_30,9_31,9_32,9_33'];
  var MU_TIER_MAP = (function () {
    var m = {};
    for (var ti = 0; ti < MU_TIER_RAW.length; ti++) {
      var ps = MU_TIER_RAW[ti].split(',');
      for (var pi = 0; pi < ps.length; pi++) {
        if (ps[pi]) m['mu_' + ps[pi]] = ti + 1;
      }
    }
    return m;
  })();

  function isMuDgId(id) {
    return /^mu_(qq|hl)_/.test(String(id || ''));
  }

  function getMuMaxUnlockedTier(lvl, reborn) {
    if ((reborn | 0) > 0) return 7;
    var best = 0;
    for (var i = 0; i < MU_FLOOR_LV.length; i++) {
      if ((lvl | 0) >= MU_FLOOR_LV[i]) best = i + 1;
    }
    return best;
  }

  function getCurDungeonState() {
    var gameR = h5Get('R');
    var h5st = (typeof window !== 'undefined' && window.H5 && window.H5.st) ? window.H5.st : null;
    var dgId = (gameR && gameR.dg && gameR.dg.id) ? String(gameR.dg.id) : ((h5st && h5st.run && h5st.run.mode === 'dg' && (h5st.run.key || h5st.run.d)) ? String(h5st.run.key || h5st.run.d) : '');
    var inMu = isMuDgId(dgId);
    var inDg = !!((gameR && gameR.dg) || (h5st && h5st.run && h5st.run.mode === 'dg') || (A.info && A.info.dg));
    return { id: dgId, inDg: inDg, inMuDg: inMu, inNormalDg: inDg && !inMu };
  }

  function getMuItemTier(ma) {
    return MU_TIER_MAP[String(ma || '')] || 0;
  }

  function countMuBagUnworn(ds) {
    if (!Array.isArray(ds)) return 0;
    var cnt = 0;
    for (var i = 0; i < ds.length; i++) {
      var m = ds[i];
      if (!m || m.o) continue;
      if (m.m && (typeof m.m !== 'object' || Object.keys(m.m).length > 0)) continue;
      cnt++;
    }
    return cnt;
  }

  function getMuSellableIds(ds, maxTier) {
    var out = [];
    if (!Array.isArray(ds)) return out;
    var capTier = Math.max(1, Math.min(5, (maxTier | 0) || 1));
    for (var i = 0; i < ds.length; i++) {
      var m = ds[i];
      if (!m || m.id == null || m.o || m.k || (m.lv | 0) > 0) continue;
      if (m.m && (typeof m.m !== 'object' || Object.keys(m.m).length > 0)) continue;
      var t = getMuItemTier(m.ma);
      if (t >= 1 && t <= capTier) out.push(m.id);
    }
    return out;
  }

  function syncMuDungeonSkipAndStorage(cfg, maxTier) {
    try {
      var floorChoice = (cfg && (cfg.pbMuFloor | 0) > 0) ? Math.min(Math.max(1, maxTier || 1), cfg.pbMuFloor | 0) : Math.max(1, maxTier || 1);
      var h = {};
      try { Object.assign(h, JSON.parse(localStorage.getItem('mnt.giu') || '{}')); } catch (eLsR) {}
      h.pbA = (cfg && cfg.pbMu) ? 1 : 0;
      h.pbqq = floorChoice;
      h.pbhl = floorChoice;
      if (cfg && cfg.pbMuAutoSell !== false) h.bn = Math.max(1, Math.min(5, (cfg.pbMuSellTier | 0) || 1));
      try { localStorage.setItem('mnt.giu', JSON.stringify(h)); } catch (eLsW) {}

      var gameR = h5Get('R');
      if (gameR && typeof gameR === 'object') {
        if (!gameR.dgSkip || typeof gameR.dgSkip !== 'object') gameR.dgSkip = {};
        if (!cfg || !cfg.pbMu) {
          for (var ti = 1; ti <= 7; ti++) {
            gameR.dgSkip['mu_qq_' + ti] = 1;
            gameR.dgSkip['mu_hl_' + ti] = 1;
          }
          A._muSkipApplied = true;
        } else if (A._muSkipApplied) {
          for (var ti2 = 1; ti2 <= 7; ti2++) {
            delete gameR.dgSkip['mu_qq_' + ti2];
            delete gameR.dgSkip['mu_hl_' + ti2];
          }
          A._muSkipApplied = false;
        }
        var dList = h5Get('DUNGEONS') || STATIC_DUNGEONS;
        if (cfg && cfg.pbMu && !cfg.pb && Array.isArray(dList)) {
          for (var ni = 0; ni < dList.length; ni++) {
            if (dList[ni] && dList[ni].id) gameR.dgSkip[dList[ni].id] = 1;
          }
          A._normSkipForMu = true;
        } else if (A._normSkipForMu && Array.isArray(dList)) {
          for (var ni2 = 0; ni2 < dList.length; ni2++) {
            if (dList[ni2] && dList[ni2].id) delete gameR.dgSkip[dList[ni2].id];
          }
          A._normSkipForMu = false;
        }
      }
    } catch (eMuSync) {}
  }

  async function syncMuStateAndAutoSell(I, forceSync, forceSell) {
    try {
      var h5 = (typeof window !== 'undefined' && window.H5) ? window.H5 : null;
      if (!h5 || h5.inGame === false || typeof h5.call !== 'function') return null;
      var truthLvl = (I && (I.lvl | 0) > 0) ? (I.lvl | 0) : ((h5.st && h5.st.char && (h5.st.char.lvl | 0) > 0) ? (h5.st.char.lvl | 0) : 0);
      var truthReb = (I && (I.cs | 0) > 0) ? (I.cs | 0) : ((h5.st && h5.st.char && (h5.st.char.reborn | 0) > 0) ? (h5.st.char.reborn | 0) : 0);
      var maxTier = getMuMaxUnlockedTier(truthLvl, truthReb);
      syncMuDungeonSkipAndStorage(A.cfg, maxTier);
      if (!A.cfg.pbMu) return { ok: false, disabled: true };
      if (maxTier <= 0 && truthLvl > 0) return { ok: false, mo: false };
      if (!forceSync && !forceSell && A.muLastState && !ready('mu_sync', 25000)) {
        var cachedBag = countMuBagUnworn(A.muLastState.ds);
        return {
          ok: true,
          mo: !!A.muLastState.mo,
          lop: A.muLastState.lop || null,
          hien: !!A.muLastState.hien,
          bagCount: cachedBag,
          bagFull: cachedBag > 57
        };
      }
      var d = await h5.call('ngt.xem', {});
      A.muLastState = d || null;
      A.muLastAt = Date.now();
      if (!d || !d.mo) return { ok: false, mo: false };

      var muChanged = false;
      var wantLop = A.cfg.pbMuClass || d.lop || 'DK';
      if (wantLop && MU_CLASSES.indexOf(wantLop) >= 0 && (!d.lop || (A.cfg.pbMuClass && d.lop !== A.cfg.pbMuClass))) {
        var lopRes = await h5.call('ngt.lop', { lop: wantLop });
        if (lopRes) {
          d = lopRes;
          A.muLastState = d;
          muChanged = true;
          note('🛡️ Phó Bản MU: chọn class ' + wantLop);
        }
      }
      if (!d.hien) {
        var hienRes = await h5.call('ngt.hien', { on: true });
        if (hienRes) {
          d = hienRes;
          A.muLastState = d;
          muChanged = true;
          note('🛡️ Phó Bản MU: tự bật Hiện hình Ngoại trang');
        }
      }
      var unwornBefore = countMuBagUnworn(d.ds);
      if (A.cfg.pbMuAutoSell !== false && Array.isArray(d.ds)) {
        var sellIds = getMuSellableIds(d.ds, A.cfg.pbMuSellTier || 1);
        if (sellIds.length > 0 && (forceSell || unwornBefore >= 35 || ready('mu_autosell', 90000))) {
          var batchIds = sellIds.slice(0, 100);
          var banRes = await h5.call('ngt.ban', { ids: batchIds });
          if (banRes) {
            d = banRes;
            A.muLastState = d;
            muChanged = true;
          }
          note('🧹 Phó Bản MU: Auto bán ' + batchIds.length + ' trang bị (bậc ≤ ' + (A.cfg.pbMuSellTier || 1) + ')');
        }
      }
      if (muChanged && typeof window !== 'undefined' && window.MUNT && typeof window.MUNT.nap === 'function') {
        try { await window.MUNT.nap(); } catch (eNap) {}
      }
      var unwornAfter = countMuBagUnworn(d.ds);
      return {
        ok: true,
        mo: !!d.mo,
        lop: d.lop || wantLop,
        hien: !!d.hien,
        bagCount: unwornAfter,
        bagFull: unwornAfter > 57
      };
    } catch (eMu) {
      return null;
    }
  }

  async function runNextMuDungeonNow(I, truth) {
    try {
      var dgBusyFn = h5Get('dgBusy');
      var curDg = getCurDungeonState();
      if (curDg.inDg || (typeof dgBusyFn === 'function' && dgBusyFn())) return false;
      var gameR = h5Get('R');
      if (gameR && (gameR.deadT > 0 || gameR.sat || gameR.tower)) return false;
      if (!ready('mu_enter_try', 3000)) return false;

      var muSync = await syncMuStateAndAutoSell(I, true, false);
      if (!muSync || !muSync.mo) {
        if (A.muLastState && !A.muLastState.mo) {
          dayAdd('pbmux', 1);
          note('🛡️ Phó Bản MU chưa mở trên nhân vật này -> bỏ qua');
        }
        return false;
      }
      if (muSync.bagFull) {
        var muRetry = await syncMuStateAndAutoSell(I, true, true);
        if (muRetry && muRetry.bagFull) {
          A.cool.pbmu_soft_skip = Date.now() + 15 * 60000;
          note('⚠️ Túi MU đầy (' + muRetry.bagCount + '/60) dù đã Auto bán -> tạm bỏ qua PB MU 15p');
          return false;
        }
      }

      var lv = (truth && truth.lvl > 0) ? truth.lvl : ((I && (I.lvl | 0) > 0) ? (I.lvl | 0) : 0);
      var reb = (truth && (truth.reborn | 0) > 0) ? (truth.reborn | 0) : ((I && (I.cs | 0) > 0) ? (I.cs | 0) : 0);
      var maxTier = getMuMaxUnlockedTier(lv, reb);
      if (maxTier <= 0) return false;
      var tier = (A.cfg.pbMuFloor > 0) ? Math.min(maxTier, A.cfg.pbMuFloor | 0) : maxTier;

      var muTruth = (truth && truth.pbMu) ? truth.pbMu : readServerTruth(I).pbMu;
      var nextKind = (muTruth.qqUsed < 3) ? 'qq' : ((muTruth.hlUsed < 3) ? 'hl' : '');
      if (!nextKind) return false;
      var nextId = 'mu_' + nextKind + '_' + tier;
      var dgStartFn = h5Get('dgStart');
      if (typeof dgStartFn === 'function') {
        dgStartFn(nextId, true);
        note('🛡️ Vào Phó Bản MU: ' + (nextKind === 'qq' ? 'Quảng Trường Quỷ' : 'Huyết Lâu') + ' tầng ' + tier + ' (' + (muSync.lop || 'DK') + ')');
        return true;
      }
    } catch (eMuRun) {}
    return false;
  }

  function h5Get(sym) {
    try {
      if (window.H5 && typeof window.H5.G === 'function') return window.H5.G(sym);
    } catch (eG) {}
    return undefined;
  }

  function recordBossHkSlotDone(slotId) {
    var clean = String(slotId || '').trim();
    if (!clean) return getBossHkKillCountToday();
    try {
      var curDay = vnDay();
      var k = dayKey('bossHkSlots');
      var o = JSON.parse(localStorage.getItem(k) || 'null');
      var list = (o && o.d === curDay && Array.isArray(o.slots)) ? o.slots.slice() : [];
      if (list.indexOf(clean) < 0) list.push(clean);
      localStorage.setItem(k, JSON.stringify({ d: curDay, slots: list }));
      localStorage.setItem(dayKey('bossHkKills'), JSON.stringify({ d: curDay, n: Math.min(4, list.length) }));
      return Math.min(4, list.length);
    } catch (eB1) { return getBossHkKillCountToday(); }
  }

  function getBossHkKillCountToday() {
    try {
      var curDay = vnDay();
      var sObj = JSON.parse(localStorage.getItem(dayKey('bossHkSlots')) || 'null');
      if (sObj && sObj.d === curDay && Array.isArray(sObj.slots) && sObj.slots.length > 0) {
        return Math.min(4, sObj.slots.length);
      }
      var o = JSON.parse(localStorage.getItem(dayKey('bossHkKills')) || 'null');
      if (o && o.d === curDay && isFinite(o.n)) return Math.max(0, Math.min(4, Math.floor(o.n)));
    } catch (eB) {}
    return 0;
  }

  function addBossHkKillCountToday(slotId) {
    if (slotId) return recordBossHkSlotDone(slotId);
    try {
      var cur = getBossHkKillCountToday();
      if (cur >= 4) return cur;
      var next = cur + 1;
      localStorage.setItem(dayKey('bossHkKills'), JSON.stringify({ d: vnDay(), n: next }));
      return next;
    } catch (eB2) { return 0; }
  }

  function isDhbTuiKey(k) {
    var kLow = noAccent(k).toLowerCase();
    return kLow === 'dhb' || kLow.indexOf('daihongbao') >= 0 || kLow.indexOf('dai_hong_bao') >= 0 ||
      kLow.indexOf('evdhb') >= 0 || kLow.indexOf('hbdai') >= 0 || kLow.indexOf('hb_dai') >= 0 ||
      kLow.indexOf('hongbaodai') >= 0;
  }

  function countDhbInBagLegacy(I) {
    var total = 0;
    try {
      var tui = (I && I.tui && typeof I.tui === 'object') ? I.tui
        : ((A.st && A.st.tui && typeof A.st.tui === 'object') ? A.st.tui
          : ((A.info && A.info.tui && typeof A.info.tui === 'object') ? A.info.tui : null));
      if (tui) {
        var keys = Object.keys(tui);
        for (var i = 0; i < keys.length; i++) {
          var k = keys[i];
          var qty = tui[k] | 0;
          if (qty <= 0) continue;
          if (isDhbTuiKey(k)) total += qty;
        }
      }
    } catch (eBag) {}
    return total;
  }

  function countDhbInBag(I) {
    try {
      var amat = window.H5 && window.H5.st && window.H5.st.amat;
      if (amat && typeof amat === 'object') {
        return Math.max(0, amat.dhb | 0);
      }
    } catch (eAmat) {}
    return countDhbInBagLegacy(I);
  }

  async function syncServerTruthAux(I) {
    try {
      if (!window.H5 || typeof window.H5.call !== 'function' || !window.H5.st) return;
      if (A.cfg.tbk && !A.cfg.thapNeDon && (!window.H5.tbkSt || ready('sync_tbk_xem', 30000))) {
        try {
          var tbkRes = await window.H5.call('tbk.xem', {});
          if (tbkRes && tbkRes.st && typeof tbkRes.st === 'object') {
            window.H5.tbkSt = tbkRes.st;
            window.H5.tbkAt = Date.now();
          }
        } catch (eTbkSync) {}
      }
      var needGuildCheck = !!(A.cfg.tbk || A.cfg.tbkTinVat || A.cfg.bangLbdt || A.cfg.bangPd);
      if (needGuildCheck && (!window.H5.bangSt || !window.H5.bangSt.checked || ready('sync_guild_bh', 300000))) {
        try {
          var xhRpcFn = h5Get('xhRpc');
          if (typeof xhRpcFn === 'function') {
            var bhRes = await xhRpcFn('bh_get', {});
            if (bhRes && typeof bhRes === 'object') {
              var hasBang = !!(bhRes.co && bhRes.bang && String(bhRes.bang.ten || '').trim());
              var bName = hasBang ? String(bhRes.bang.ten).trim() : '';
              window.H5.bangSt = { checked: true, inGuild: hasBang, bangName: bName, checkedAt: Date.now(), source: 'bh_get' };
              A.guildStatus = window.H5.bangSt;
              if (!hasBang && !A._loggedNoGuildNote) {
                A._loggedNoGuildNote = true;
                note('[Bang] Nhân vật chưa vào Bang -> khóa mua Shop Bang, giới hạn TBK 60p/ngày');
              } else if (hasBang) {
                A._loggedNoGuildNote = false;
              }
            }
          }
        } catch (eBhSync) {}
      }
      var hasEvCfg = !!(A.cfg.doiNguyenLieu && A.cfg.doiNguyenLieu.length > 0);
      if (hasEvCfg && ready('sync_ev_info', 60000)) {
        var gsObj = h5Get('GS');
        var ngObj = h5Get('NG');
        if (gsObj && (gsObj.bat || !gsObj.t)) {
          try {
            var gsRes = await window.H5.call('gs.info', {});
            var gsApplyFn = h5Get('gsApply');
            if (typeof gsApplyFn === 'function' && gsRes) {
              gsApplyFn(gsRes, h5Get('SLOT'));
            }
          } catch (eGsSync) {}
        }
        if (ngObj && (ngObj.bat || !ngObj.t)) {
          try {
            var ngRes = await window.H5.call('ng.info', {});
            var ngApplyFn = h5Get('ngApply');
            if (typeof ngApplyFn === 'function' && ngRes) {
              ngApplyFn(ngRes, h5Get('SLOT'));
            }
          } catch (eNgSync) {}
        }
      }
    } catch (eAux) {}
  }

  function readGuildMembershipStatus() {
    try {
      var h5 = (typeof window !== 'undefined' && window.H5) ? window.H5 : null;
      var bst = (h5 && h5.bangSt && typeof h5.bangSt === 'object' && h5.bangSt.checked) ? h5.bangSt : null;
      if (bst) {
        return {
          checked: true,
          inGuild: !!bst.inGuild,
          bangName: String(bst.bangName || '').trim(),
          source: String(bst.source || 'bh_get')
        };
      }
      if (A.guildStatus && A.guildStatus.checked && (Date.now() - (A.guildStatus.checkedAt || 0)) < 360000) {
        return {
          checked: true,
          inGuild: !!A.guildStatus.inGuild,
          bangName: String(A.guildStatus.bangName || '').trim(),
          source: String(A.guildStatus.source || 'dom')
        };
      }
      var h5st = (h5 && h5.st && typeof h5.st === 'object') ? h5.st : null;
      var ch = (h5st && h5st.char && typeof h5st.char === 'object') ? h5st.char : null;
      var rawGuild = (h5st && h5st.bang && typeof h5st.bang === 'object') ? h5st.bang : (ch && ch.bang && typeof ch.bang === 'object' ? ch.bang : null);
      var rawName = String((rawGuild && (rawGuild.ten || rawGuild.name)) || (ch && (ch.bangTen || ch.tenBang || ch.guildName)) || '').trim();
      var rawId = (ch && (ch.bangId || ch.guildId)) | 0;
      if (rawName || rawId > 0) {
        return { checked: true, inGuild: true, bangName: rawName, source: 'char' };
      }
    } catch (eGuild) {}
    return { checked: false, inGuild: null, bangName: '', source: '' };
  }

  function readServerTruth(I) {
    var inf = I || A.info || {};
    var h5 = (typeof window !== 'undefined' && window.H5) ? window.H5 : null;
    var h5st = (h5 && h5.st && typeof h5.st === 'object') ? h5.st : null;
    var charObj = (h5st && h5st.char && typeof h5st.char === 'object') ? h5st.char : null;
    var lvl = (inf && (inf.lvl | 0) > 0) ? (inf.lvl | 0) : ((charObj && (charObj.lvl | 0) > 0) ? (charObj.lvl | 0) : 0);
    var reborn = (inf && (inf.cs | 0) > 0) ? (inf.cs | 0) : ((charObj && (charObj.reborn | 0) > 0) ? (charObj.reborn | 0) : 0);

    // 1. Gold (exact luong on H5.st.char.gold / S.gold)
    var goldNow = null;
    var goldServerConfirmed = false;
    if (charObj && typeof charObj.gold === 'number' && isFinite(charObj.gold)) {
      goldNow = Math.max(0, Math.floor(charObj.gold));
      goldServerConfirmed = true;
    } else {
      var gameS = h5Get('S');
      if (gameS && typeof gameS.gold === 'number' && isFinite(gameS.gold)) {
        goldNow = Math.max(0, Math.floor(gameS.gold));
        goldServerConfirmed = true;
      } else if (A.st && typeof A.st.luong === 'number' && isFinite(A.st.luong)) {
        goldNow = Math.max(0, Math.floor(A.st.luong) * 10000);
      } else if (inf && typeof inf.luong === 'number' && isFinite(inf.luong)) {
        goldNow = Math.max(0, Math.floor(inf.luong) * 10000);
      }
    }

    // 2. Da Tau
    var dt = (inf && inf.dt && typeof inf.dt === 'object') ? inf.dt : {};
    var hasDtApi = !!(inf && inf.ok && !inf._fallback && inf.dt);
    var dtToday = (dt.today !== undefined) ? (dt.today | 0) : 0;
    var dtMax = (dt.max !== undefined && (dt.max | 0) > 0) ? (dt.max | 0) : 200;
    var dtExtraRem = (typeof dt.con === 'number') ? (dt.con | 0) : 0;
    var ldtHave = inf.ldt | 0;
    var ldtMua = inf.ldtMua | 0;
    var ldtMax = inf.ldtMax | 0;
    var ldtGia = (inf.gia && (inf.gia.ldt | 0) > 0) ? (inf.gia.ldt | 0) : 20;
    var ldResvInf = (typeof getLienDauKnbkReserve === 'function') ? getLienDauKnbkReserve(inf) : { holdAll: false, reserveKnbk: 0 };
    var usableKnbkInf = Math.max(0, (inf.knbk | 0) - (ldResvInf.reserveKnbk | 0));
    var usableK2kInf = (ldResvInf.holdAll || ldResvInf.reserveKnbk > 0) ? 0 : Math.min(Math.max(0, (A.cfg.k2k | 0) - dayGet('k2k')), Math.max(0, inf.knb | 0));
    var canBuyMoreLdt = !!(A.cfg.ldtMua && !dt.du && dtExtraRem > 0 && (ldtMax <= 0 || ldtMua < ldtMax) && !ldResvInf.holdAll && (usableKnbkInf + usableK2kInf) >= ldtGia);
    var dtConNow = hasDtApi && !dt.du && ((dtToday < dtMax) || ((dtExtraRem > 0) && (ldtHave > 0 || canBuyMoreLdt)));
    var dtDone = hasDtApi && !dtConNow;

    // 3. Pho Ban (H5.st.used.dg) - tach rieng Pho Ban thuong & Pho Ban MU
    var usedDg = (h5st && h5st.used && typeof h5st.used.dg === 'object' && h5st.used.dg) ? h5st.used.dg : null;
    var rawDgRuns = Number(h5Get('DG_RUNS'));
    var dgRuns = (isFinite(rawDgRuns) && rawDgRuns > 0) ? Math.floor(rawDgRuns) : 2;
    var rawDungeons = h5Get('DUNGEONS');
    var dungeonList = (Array.isArray(rawDungeons) && rawDungeons.length > 0) ? rawDungeons : STATIC_DUNGEONS;
    var dgStateNow = getCurDungeonState();
    var pbServerConfirmed = !!(usedDg && (lvl > 0 || reborn > 0));
    var pbUsed = 0, pbTotal = 0, pbRem = 0, pbDone = false;
    if (pbServerConfirmed) {
      for (var di = 0; di < dungeonList.length; di++) {
        var dItem = dungeonList[di];
        if (!dItem || !dItem.id) continue;
        if (lvl >= (dItem.lv | 0) || reborn > 0) {
          pbTotal += dgRuns;
          pbUsed += Math.min(dgRuns, Math.max(0, usedDg[dItem.id] | 0));
        }
      }
      pbRem = Math.max(0, pbTotal - pbUsed);
      pbDone = (pbTotal === 0) || (pbRem <= 0 && !dgStateNow.inNormalDg);
    } else {
      pbDone = !dgStateNow.inNormalDg && !!pbXong();
    }

    var dgGameObjForMu = (typeof h5Get('DG') === 'function') ? h5Get('DG')() : h5Get('DG');
    var dgRunsMu = (usedDg) ? usedDg : ((dgGameObjForMu && dgGameObjForMu.runs && typeof dgGameObjForMu.runs === 'object') ? dgGameObjForMu.runs : null);
    var muMaxTier = getMuMaxUnlockedTier(lvl, reborn);
    var muQqUsed = dgRunsMu ? Math.min(3, Math.max(0, dgRunsMu.mu_qq | 0)) : 0;
    var muHlUsed = dgRunsMu ? Math.min(3, Math.max(0, dgRunsMu.mu_hl | 0)) : 0;
    var muUsed = muQqUsed + muHlUsed;
    var muTotal = (muMaxTier > 0) ? 6 : 0;
    var muRem = Math.max(0, muTotal - muUsed);
    var muCoFlag = !!(A.muLastState ? A.muLastState.mo : (typeof window !== 'undefined' && window.MUNT && window.MUNT.co));
    var muNotOpen = !!(A.muLastState && !A.muLastState.mo);
    var muServerConfirmed = !!(dgRunsMu && (lvl > 0 || reborn > 0));
    var muBagCount = (A.muLastState && Array.isArray(A.muLastState.ds)) ? countMuBagUnworn(A.muLastState.ds) : 0;
    var pbMuDone = !A.cfg.pbMu || (lvl > 0 && lvl < 20 && reborn === 0) || muNotOpen ||
      (muServerConfirmed ? ((muTotal === 0) || (muRem <= 0 && !dgStateNow.inMuDg)) : (!dgStateNow.inMuDg && pbMuXong()));

    // 4. KNB ngay (H5.st.knbDay + H5.st.knbMua + goldNow)
    var knbCap = Math.min(KNB_NGAY, Math.max(0, A.cfg.knbMua | 0));
    var knbDayObj = (h5st && h5st.knbDay && typeof h5st.knbDay.used === 'number') ? h5st.knbDay : null;
    var knbMuaObj = (h5st && h5st.knbMua && typeof h5st.knbMua === 'object') ? h5st.knbMua : null;
    var knbServerConfirmed = !!knbDayObj;
    var knbDayMax = (knbDayObj && (knbDayObj.max | 0) > 0) ? (knbDayObj.max | 0) : KNB_NGAY;
    var knbUsed = knbServerConfirmed ? Math.max(0, knbDayObj.used | 0) : demKnb();
    var knbTarget = Math.min(knbCap, knbDayMax);
    var knbSrvRem = knbServerConfirmed
      ? ((knbMuaObj && typeof knbMuaObj.con === 'number')
        ? Math.max(0, Math.min(knbDayMax - knbUsed, knbMuaObj.con | 0))
        : Math.max(0, knbDayMax - knbUsed))
      : null;
    var knbRem = knbServerConfirmed
      ? (knbCap > 0 ? Math.min(Math.max(0, knbTarget - knbUsed), knbSrvRem) : knbSrvRem)
      : ((inf && typeof inf.knbCon === 'number') ? Math.max(0, inf.knbCon | 0) : null);
    var knbAffordable = (goldNow !== null) ? Math.max(0, Math.floor((goldNow - sanKnb()) / 10000)) : null;
    var knbDone = (knbCap <= 0) || (lvl > 0 && lvl < 20 && reborn === 0) ||
      (knbServerConfirmed ? (knbUsed >= knbTarget || knbSrvRem <= 0) : (dayGet('knbDone') > 0 || knbUsed >= knbCap));

    // 5. Dai Hong Bao trong tui (H5.st.amat.dhb)
    var amatObj = (h5st && h5st.amat && typeof h5st.amat === 'object') ? h5st.amat : null;
    var dhbBagServerConfirmed = !!amatObj;
    var dhbInBag = dhbBagServerConfirmed ? Math.max(0, amatObj.dhb | 0) : countDhbInBagLegacy(inf);

    // 6. Su kien doi nguyen lieu (GS / NG)
    var gsObj = h5Get('GS');
    var ngObj = h5Get('NG');
    var gsOnFn = h5Get('gsOn');
    var ngOnFn = h5Get('ngOn');
    var gsActive = !!(typeof gsOnFn === 'function' && gsOnFn());
    var ngActive = !!(typeof ngOnFn === 'function' && ngOnFn());
    var evKey = gsActive ? 'gs' : (ngActive ? 'ng' : '');
    var evObj = gsActive ? gsObj : (ngActive ? ngObj : null);
    var evStFn = gsActive ? h5Get('gsSt') : (ngActive ? h5Get('ngSt') : null);
    var evSt = (typeof evStFn === 'function') ? evStFn() : null;
    var evDoiArr = gsActive ? h5Get('GS_DOI') : (ngActive ? h5Get('NG_DOI') : null);
    var evQArr = gsActive ? h5Get('GS_Q') : (ngActive ? h5Get('NG_Q') : null);
    var hasEvSynced = !!(gsActive || ngActive || (gsObj && (gsObj.t | 0) > 0) || (ngObj && (ngObj.t | 0) > 0));
    var evServerConfirmed = hasEvSynced;
    var evActive = !!(gsActive || ngActive);
    var dhbDone = evActive ? Math.max(0, (evObj && evObj.hbd && evObj.hbd.dhb) | 0) : dayGet('evDhb');
    var hbDone = evActive ? Math.max(0, (evObj && evObj.hbd && evObj.hbd.hb) | 0) : dayGet('evHb');

    // 7. Thien Bao Kho (H5.tbkSt) + Trang thai Bang hoi (chua vao Bang -> toi da 60p, khong dung Tin vat 120p)
    var guildInfo = readGuildMembershipStatus();
    var tbkObj = (h5 && h5.tbkSt && typeof h5.tbkSt === 'object') ? h5.tbkSt : null;
    var tbkServerConfirmed = !!(tbkObj && typeof tbkObj.con === 'number');
    var rawTbkMaxMin = (tbkObj && (tbkObj.phut | 0) > 0) ? (tbkObj.phut | 0) : 60;
    var notInGuild = (guildInfo.checked && guildInfo.inGuild === false && rawTbkMaxMin < 120);
    var tbkMaxMin = notInGuild ? Math.min(60, rawTbkMaxMin) : rawTbkMaxMin;
    var tbkUsedMin = (tbkObj && typeof tbkObj.dung === 'number') ? Math.min(tbkMaxMin, Math.max(0, Math.round(tbkObj.dung / 60000))) : 0;
    var effectiveTbkConMs = notInGuild
      ? Math.max(0, Math.min(Number(tbkObj.con) || 0, Math.max(0, 60 * 60000 - (Number(tbkObj.dung) || 0))))
      : (Number(tbkObj && tbkObj.con) || 0);
    var tbkRemMin = tbkServerConfirmed ? Math.max(0, Math.ceil(effectiveTbkConMs / 60000)) : -1;
    var tbkIn = !!(tbkObj && tbkObj.dang);
    var tbkHasBoss = !!(tbkObj && tbkObj.gbVao);
    var tbkIneligible = !!(tbkObj && (!tbkObj.bat || (tbkObj.cua | 0) < 1 || ((tbkObj.cua | 0) === 1 && !tbkObj.cua1)));
    var tbkCanExpandTv = !!(!notInGuild && A.cfg.tbkTinVat && tbkServerConfirmed && tbkMaxMin <= 60 && dayGet('tbkTvUse') < 1 && dayGet('tbkTv2') < 1 && !tbkIneligible);
    var tbkDone = !A.cfg.tbk || (lvl > 0 && lvl < 20 && reborn === 0) || (tbkServerConfirmed
      ? (tbkIneligible || (!tbkIn && effectiveTbkConMs <= 0 && !tbkHasBoss && !tbkCanExpandTv))
      : !!tbkXong());

    // 8. Boss Sat Thu
    var stCap = A.cfg.stUseMax | 0;
    var stUsed = dayGet('stDailyUsed');
    var lbHave = inf.lb | 0;
    var lbMua = inf.lbMua | 0;
    var lbMax = inf.lbMax | 0;
    var lbCfgCap = A.cfg.lbMua | 0;
    var lbGia = (inf.gia && (inf.gia.lb | 0) > 0) ? (inf.gia.lb | 0) : 100;
    var stQuotaHit = (stCap > 0 && stUsed >= stCap);
    var canBuyMoreLb = !!(A.cfg.st && lbCfgCap > 0 && dayGet('lb') < lbCfgCap && (lbMax <= 0 || lbMua < lbMax) && ((inf.knb | 0) + (inf.knbk | 0)) >= lbGia && !stQuotaHit);
    var stDone = !A.cfg.st || (lvl > 0 && lvl < 20 && reborn === 0) || (!inf.sat && (stQuotaHit || (lbHave <= 0 && !canBuyMoreLb)));

    // 9. Qua & Khan
    var quaObj = (inf && inf.qua && typeof inf.qua === 'object') ? inf.qua : {};
    var quaPending = ((quaObj.login | 0) > 0) || ((quaObj.lvms | 0) > 0);
    var quaDone = !A.cfg.qua || (hasDtApi && !quaPending);
    var khanDone = !A.cfg.khan || (lvl > 0 && lvl < 20 && reborn === 0) || !!(inf && inf.khan === true) || dayGet('khanDone') > 0;

    // 10. Boss Hoang Kim (H5.st.gb)
    var gbObj = (h5st && ('gb' in h5st)) ? h5st.gb : undefined;
    var gbServerConfirmed = !!(h5st && ('gb' in h5st));
    var gbKilled = !!(gbObj && gbObj.key && gbObj.killed === true);

    // 11. Boss Tuan (H5.st.wb / DG().wbTries, wbRank, wbClaimed)
    var wbObj = (h5st && h5st.wb && typeof h5st.wb === 'object') ? h5st.wb : null;
    var dgGetter = h5Get('DG');
    var dgGameObj = (typeof dgGetter === 'function') ? dgGetter() : dgGetter;
    var wbServerConfirmed = !!(wbObj || (h5st && ('wb' in h5st)) || (dgGameObj && typeof dgGameObj.wbTries === 'number'));
    var wbTries = wbObj ? Math.max(0, wbObj.tries | 0) : ((dgGameObj && typeof dgGameObj.wbTries === 'number') ? Math.max(0, dgGameObj.wbTries | 0) : 0);
    var wbMaxTries = 3;
    var wbRank = String((wbObj ? wbObj.rank : (dgGameObj ? dgGameObj.wbRank : '')) || '').trim().toUpperCase();
    var wbClaimed = !!(wbObj ? wbObj.claimed : (dgGameObj && dgGameObj.wbClaimed));
    var wbInFight = !!(h5st && h5st.run && h5st.run.mode === 'wb') || !!(inf && inf.wb === true);
    var wbReachedS = (wbRank === 'S');
    var wbCanClaim = !!(A.cfg.wb && wbRank && !wbClaimed && (wbReachedS || wbTries >= wbMaxTries));
    var wbCanFight = !!(A.cfg.wb && (lvl >= 20 || reborn > 0) && !wbClaimed && !wbReachedS && wbTries < wbMaxTries);
    var wbDone = !A.cfg.wb || (lvl > 0 && lvl < 20 && reborn === 0) || wbClaimed || (wbTries >= wbMaxTries && !wbRank);

    return {
      lvl: lvl,
      reborn: reborn,
      goldNow: goldNow,
      goldServerConfirmed: goldServerConfirmed,
      dt: { done: dtDone, conNow: dtConNow, today: dtToday, max: dtMax, extraRem: dtExtraRem },
      pb: { serverConfirmed: pbServerConfirmed, used: pbUsed, total: pbTotal, rem: pbRem, done: pbDone },
      pbMu: {
        serverConfirmed: muServerConfirmed,
        mo: muCoFlag,
        notOpen: muNotOpen,
        qqUsed: muQqUsed,
        hlUsed: muHlUsed,
        used: muUsed,
        total: muTotal,
        rem: muRem,
        maxTier: muMaxTier,
        lop: (A.muLastState && A.muLastState.lop) ? String(A.muLastState.lop) : (A.cfg.pbMuClass || ''),
        hien: !!(A.muLastState && A.muLastState.hien),
        bagCount: muBagCount,
        inMuDg: dgStateNow.inMuDg,
        done: pbMuDone
      },
      knb: { serverConfirmed: knbServerConfirmed, cap: knbCap, used: knbUsed, dayMax: knbDayMax, rem: knbRem, srvRem: knbSrvRem, affordable: knbAffordable, done: knbDone },
      dhbBag: { serverConfirmed: dhbBagServerConfirmed, count: dhbInBag },
      event: { serverConfirmed: evServerConfirmed, active: evActive, key: evKey, evObj: evObj, evSt: evSt, doiArr: evDoiArr, qArr: evQArr, dhbDone: dhbDone, dhbMax: 1, hbDone: hbDone, hbMax: 3 },
      tbk: { serverConfirmed: tbkServerConfirmed, usedMin: tbkUsedMin, maxMin: tbkMaxMin, remMin: tbkRemMin, inTbk: tbkIn, hasBoss: tbkHasBoss, ineligible: tbkIneligible, raw: tbkObj, done: tbkDone },
      guild: guildInfo,
      st: { done: stDone, lb: lbHave, quotaHit: stQuotaHit, canBuyMoreLb: canBuyMoreLb, inSat: !!inf.sat },
      quaDone: quaDone,
      khanDone: khanDone,
      gb: { serverConfirmed: gbServerConfirmed, raw: gbObj, killed: gbKilled },
      wb: { serverConfirmed: wbServerConfirmed, tries: wbTries, maxTries: wbMaxTries, rank: wbRank, claimed: wbClaimed, reachedS: wbReachedS, inFight: wbInFight, canClaim: wbCanClaim, canFight: wbCanFight, done: wbDone }
    };
  }

  function checkLbstRandomBossKill() {
    try {
      var h5 = (typeof window !== 'undefined' && window.H5) ? window.H5 : null;
      var h5st = (h5 && h5.st && typeof h5.st === 'object') ? h5.st : null;
      var ve = (h5st && h5st.ve && typeof h5st.ve === 'object') ? h5st.ve : null;
      var now = Date.now();
      var activeSlot = (typeof getActiveBossHkSlot === 'function') ? (getActiveBossHkSlot() || '') : '';
      var isLbstGb = !!(ve && ve.kind === 'gb' && (!activeSlot || ve.lbst || ve.fromLbst || !ve.slot));
      if (isLbstGb) {
        var veKey = String(ve.key || ve.id || ve.ten || 'gb') + '_' + (ve.ts || ve.at || '');
        if (A.activeLbstBossKey !== veKey) {
          A.activeLbstBossKey = veKey;
          A.activeLbstBossAt = now;
        }
      } else if (A.activeLbstBossKey) {
        var elapsed = now - (A.activeLbstBossAt || 0);
        if (elapsed > 15 * 60000) {
          A.activeLbstBossKey = '';
          A.activeLbstBossAt = 0;
        } else {
          var runLast = (h5st && h5st.runLast && typeof h5st.runLast === 'object') ? h5st.runLast : null;
          var runLastTs = Number(runLast && (runLast.ts || runLast.at || runLast.endAt) || 0);
          var wonByRunLast = !!(
            runLast &&
            runLast.end === 'won' &&
            (!runLast.kind || runLast.kind === 'gb') &&
            (!runLastTs || runLastTs >= (A.activeLbstBossAt - 5000))
          );
          if (wonByRunLast) {
            var uniqueKill = A.activeLbstBossKey + '_' + A.activeLbstBossAt;
            if (A.lbstBossCountedKey !== uniqueKill) {
              A.lbstBossCountedKey = uniqueKill;
              A.lastLbstBossKillAt = now;
              dayAdd('lbstBossHk', 1);
              note('🎲 Hạ Boss Hoàng Kim ngẫu nhiên từ LBST (+1 tổng Boss HK ngày)');
            }
            A.activeLbstBossKey = '';
            A.activeLbstBossAt = 0;
          }
        }
      }
    } catch (eLbst) {}
    return dayGet('lbstBossHk');
  }

  function classifyRareLootItem(item) {
    if (!item || typeof item !== 'object') return null;
    var nm = String(item.n || item.name || '').trim();
    if (!nm) return null;
    var na = noAccent(nm);
    var reqs = Array.isArray(item.req) ? item.req : [];
    var facReq = -1;
    for (var ri = 0; ri < reqs.length; ri++) {
      if (Array.isArray(reqs[ri]) && reqs[ri][0] === 39) {
        facReq = Number(reqs[ri][1]);
        break;
      }
    }
    var isGoldSet = !!(item.set && item.set.kind === 'gold');
    // Chỉ ghi nhận Đồ Phổ (phân biệt rõ Đồ Phổ HKMP vs Đồ Phổ thường) và Nhẫn +Kỹ năng; bỏ qua trang bị Đồ HKMP có sẵn/đang mặc
    if (item.dp || na.indexOf('do pho') >= 0) {
      var isHkmpDp = !!(na.indexOf('hkmp') >= 0 || na.indexOf('hoang kim mon phai') >= 0 || isGoldSet || facReq >= 0);
      return { kind: isHkmpDp ? 'Đồ Phổ HKMP' : 'Đồ Phổ', itemName: nm };
    }
    if (isGoldSet) {
      return null;
    }
    if (item.d === 3) {
      var attrs = [].concat(
        Array.isArray(item.mag) ? item.mag : [],
        Array.isArray(item.ext) ? item.ext : [],
        Array.isArray(item.a) ? item.a : []
      );
      var skillNotes = [];
      for (var ai = 0; ai < attrs.length; ai++) {
        var at = attrs[ai];
        if (!at || typeof at !== 'object') continue;
        var aKey = String(at.a || '');
        var p0 = Array.isArray(at.p) ? Number(at.p[0] || 0) : 0;
        if (aKey === 'allskill_v' && p0 > 0) {
          var skId = Array.isArray(at.p) ? Number(at.p[2] || 0) : 0;
          skillNotes.push(skId > 0 ? ('+' + Math.round(p0) + ' KN #' + skId) : ('+' + Math.round(p0) + ' Tất cả KN'));
        }
      }
      if (skillNotes.length > 0) {
        return { kind: 'Nhẫn +Kỹ năng', itemName: nm + ' (' + skillNotes.join(', ') + ')' };
      }
    }
    return null;
  }

  function inferRareLootSource(activeBossSlot, truth) {
    var now = Date.now();
    var hObj = h5Get('h');
    if ((A.activeLbstBossAt && (now - A.activeLbstBossAt) <= 90000) || (A.lastLbstBossKillAt && (now - A.lastLbstBossKillAt) <= 90000) || (hObj && hObj.sat)) {
      return 'Boss HK (LBST)';
    }
    if (activeBossSlot && (A.bossHkClearedSlot === activeBossSlot || (truth && truth.gb && truth.gb.killed) || (hObj && hObj.enemies && hObj.enemies.some && hObj.enemies.some(function (e) { return e && e.goldBoss; })))) {
      return 'Boss HK (giờ)';
    }
    var curMode = String((hObj && hObj.mode) || A._actualMode || A.lastMode || '').toLowerCase();
    if (curMode === 'quest' || curMode === 'dt' || (A.dtLastDoneAt && (now - A.dtLastDoneAt) <= 20000)) {
      return 'Dã Tẩu';
    }
    if (hObj && hObj.dg) {
      return hObj.dg.kind === 'wb' ? 'Boss Tuần' : 'Phó Bản';
    }
    if (activeBossSlot) return 'Boss HK (giờ)';
    return 'Nhặt được';
  }

  function scanNewRareLootItems(activeBossSlot, truth) {
    var out = [];
    try {
      var S = h5Get('S');
      if (!S || typeof S !== 'object') return out;
      var pools = [];
      if (Array.isArray(S.inv)) pools.push(S.inv);
      if (Array.isArray(S.box)) pools.push(S.box);
      if (!pools.length) return out;
      if (!A._rareBootAt) A._rareBootAt = Date.now();
      var totalItems = 0;
      for (var tc = 0; tc < pools.length; tc++) totalItems += pools[tc].length;
      // Không khởi tạo baseline khi túi còn rỗng trong 15s đầu load game để tránh báo nhầm đồ cũ vừa đồng bộ từ server
      if (!A._rareInvInit && totalItems === 0 && (Date.now() - A._rareBootAt) < 15000) {
        return out;
      }
      if (!A._rareSeenIds) A._rareSeenIds = {};
      if (!A._rareSeenCounts) A._rareSeenCounts = {};
      var isInit = !!A._rareInvInit;
      var src = isInit ? inferRareLootSource(activeBossSlot, truth) : '';
      var curCounts = {};
      var noIdQueue = [];
      for (var pi = 0; pi < pools.length; pi++) {
        var list = pools[pi];
        for (var ii = 0; ii < list.length; ii++) {
          var it = list[ii];
          if (!it || typeof it !== 'object') continue;
          var rawId = it.uid || it.id;
          if (rawId !== undefined && rawId !== null && String(rawId) !== '') {
            var uidKey = String(rawId);
            if (A._rareSeenIds[uidKey]) continue;
            A._rareSeenIds[uidKey] = 1;
            if (!isInit) continue;
            var clsId = classifyRareLootItem(it);
            if (clsId) {
              out.push({ kind: clsId.kind, itemName: clsId.itemName, source: src });
            }
          } else {
            var cntKey = String(it.n || it.name || '') + '_' + (it.d || 0) + '_' + (it.dp ? 1 : 0);
            curCounts[cntKey] = (curCounts[cntKey] || 0) + 1;
            if (isInit && curCounts[cntKey] > (A._rareSeenCounts[cntKey] || 0)) {
              noIdQueue.push(it);
            }
          }
        }
      }
      if (isInit) {
        for (var qi = 0; qi < noIdQueue.length; qi++) {
          var clsNoId = classifyRareLootItem(noIdQueue[qi]);
          if (clsNoId) {
            out.push({ kind: clsNoId.kind, itemName: clsNoId.itemName, source: src });
          }
        }
      }
      A._rareSeenCounts = curCounts;
      A._rareInvInit = true;
    } catch (eScan) {}
    return out;
  }

  function applyStandardGamePrefsOnce(I) {
    try {
      if (A.gamePrefsAppliedSession || A.cfg.autoApplyGamePrefs === false) return false;
      var h5 = (typeof window !== 'undefined' && window.H5) ? window.H5 : null;
      var setUiPrefFn = (h5 && typeof h5.G === 'function') ? h5.G('setUiPref') : null;
      if (typeof setUiPrefFn === 'function') {
        setUiPrefFn({ noSk: true, noAlly: true, lowFx: true });
      }
      var cLow = document.getElementById('cLowFx');
      if (cLow && !cLow.checked) {
        cLow.checked = true;
        cLow.dispatchEvent(new Event('change', { bubbles: true }));
      }
      var cNoSk = document.getElementById('uNoSk');
      if (cNoSk && !cNoSk.checked) {
        cNoSk.checked = true;
        cNoSk.dispatchEvent(new Event('change', { bubbles: true }));
      }
      var cNoAlly = document.getElementById('uNoAlly');
      if (cNoAlly && !cNoAlly.checked) {
        cNoAlly.checked = true;
        cNoAlly.dispatchEvent(new Event('change', { bubbles: true }));
      }
      A.gamePrefsAppliedSession = true;
      return true;
    } catch (ePref) { return false; }
  }

  function runAutoSellJunkIfDue() {
    try {
      if (A.cfg.autoSellJunk === false) return false;
      if (typeof window !== 'undefined' && window && window.H5 && window.H5.inGame === false) return false;
      var now = Date.now();
      if (now - (A.lastSellJunkAt || 0) < 10 * 60000) return false;
      if (isModalLocked() || isAuthOrProtectedModalOpen()) return false;
      var fnUnmatched = (typeof h5Get === 'function') ? h5Get('sellUnmatched') : undefined;
      if (typeof fnUnmatched !== 'function' && typeof sellUnmatched === 'function') fnUnmatched = sellUnmatched;
      if (typeof fnUnmatched === 'function') {
        A.lastSellJunkAt = now;
        var res = fnUnmatched();
        if (res && res.n > 0) {
          try { var fnSave = (typeof h5Get === 'function' ? h5Get('save') : undefined) || (typeof save === 'function' ? save : null); if (typeof fnSave === 'function') fnSave(); } catch (eSv) {}
          try { var fnRef = (typeof h5Get === 'function' ? h5Get('refresh') : undefined) || (typeof refresh === 'function' ? refresh : null); if (typeof fnRef === 'function') fnRef(); } catch (eRf) {}
          try { note('🗑️ Tự bán ' + res.n + ' món đồ thừa' + (res.gold ? (' (+' + res.gold + ' lượng)') : '')); } catch (eNt) {}
          return true;
        }
        return false;
      }
      var fnByFilter = (typeof h5Get === 'function') ? h5Get('sellByFilter') : undefined;
      if (typeof fnByFilter !== 'function' && typeof sellByFilter === 'function') fnByFilter = sellByFilter;
      if (typeof fnByFilter === 'function') {
        A.lastSellJunkAt = now;
        var nSold = fnByFilter(true);
        if (nSold > 0) {
          try { var fnSave2 = (typeof h5Get === 'function' ? h5Get('save') : undefined) || (typeof save === 'function' ? save : null); if (typeof fnSave2 === 'function') fnSave2(); } catch (eSv2) {}
          try { var fnRef2 = (typeof h5Get === 'function' ? h5Get('refresh') : undefined) || (typeof refresh === 'function' ? refresh : null); if (typeof fnRef2 === 'function') fnRef2(); } catch (eRf2) {}
          try { note('🗑️ Tự bán ' + nSold + ' món đồ thừa'); } catch (eNt2) {}
          return true;
        }
        return false;
      }
      var sellBtn = document.getElementById('tSellNo');
      if (sellBtn && !sellBtn.disabled) {
        A.lastSellJunkAt = now;
        try { sellBtn.click(); } catch (eClkSell) {}
        return true;
      }
    } catch (eSell) {}
    return false;
  }

  function publishLiveTelemetry(extraStatus) {
    try {
      if (!window.AndroidBridge || !window.AndroidBridge.onLiveTelemetry) return;
      var I = A.info || {};
      var truth = readServerTruth(I);
      var dtStr = truth.dt.done ? (truth.dt.today + '/' + truth.dt.max + ' (Xong)') : (truth.dt.today + '/' + truth.dt.max);

      var pbDoneNow = truth.pb.done;
      var pbSummary = truth.pb.serverConfirmed
        ? (truth.pb.done ? (truth.pb.used + '/' + truth.pb.total + ' (Xong)') : (truth.pb.used + '/' + truth.pb.total))
        : (pbDoneNow ? 'Xong' : 'Chưa');
      var pbMuSummary = !A.cfg.pbMu ? '' : (truth.pbMu.notOpen
        ? 'Chưa mở'
        : (truth.pbMu.serverConfirmed
          ? (truth.pbMu.done ? (truth.pbMu.used + '/' + truth.pbMu.total + ' (Xong)') : (truth.pbMu.used + '/' + truth.pbMu.total))
          : (truth.pbMu.done ? 'Xong' : 'Chờ')));

      var knbStr = truth.knb.cap > 0 ? (truth.knb.used + '/' + truth.knb.cap) : (truth.knb.used + '/0');
      var knbSyncedNow = truth.knb.serverConfirmed || (A.knbDomSyncedDay === vnDay()) ||
        !!(I && typeof I.knbCon === 'number' && isFinite(I.knbCon));

      var evUnavailable = truth.event.serverConfirmed ? !truth.event.active : (A.dhbMissingDay === vnDay());
      var dhbStr = (truth.event.serverConfirmed && !truth.event.active) ? 'Không SK' : (truth.event.dhbDone + '/1');

      var activeBossSlot = (typeof getActiveBossHkSlot === 'function') ? (getActiveBossHkSlot() || '') : '';
      if (truth.gb.killed && activeBossSlot && A.bossHkClearedSlot !== activeBossSlot) {
        A.bossHkClearedSlot = activeBossSlot;
        if (typeof bossHkClearedSet === 'function') bossHkClearedSet(activeBossSlot);
        recordBossHkSlotDone(activeBossSlot);
      }
      var bossHkDone = getBossHkKillCountToday();
      var lbstBossDone = checkLbstRandomBossKill();
      var clearedBossSlot = A.bossHkClearedSlot || ((typeof bossHkClearedGet === 'function') ? bossHkClearedGet() : '') || '';
      var newRareLoots = scanNewRareLootItems(activeBossSlot, truth);

      var twSnap = (typeof readExactTowerSnapshot === 'function') ? readExactTowerSnapshot() : null;
      var twTodayVal = (twSnap && twSnap.today >= 0)
        ? twSnap.today
        : ((I && typeof I.towerToday === 'number') ? (I.towerToday | 0) : ((I && typeof I.towerCon === 'number') ? Math.max(0, 1000 - (I.towerCon | 0)) : -1));
      var twMaxVal = (twSnap && twSnap.max > 0)
        ? twSnap.max
        : ((I && typeof I.towerMax === 'number' && I.towerMax > 0) ? (I.towerMax | 0) : 1000);
      var twDoneVal = (typeof isTowerDailyDoneNow === 'function') ? !!isTowerDailyDoneNow(I) : !!(twSnap && twSnap.du);
      var ldEnabled = !!A.cfg.lienDau && !A.cfg.thapNeDon;
      var ldBuyTarget = Math.max(0, A.cfg.lienDauMua | 0);
      var ldDoneVal = !ldEnabled || !!(A.ldState && A.ldState.done) || (dayGet('ldDone') > 0 && A.ldLastTarget === ldBuyTarget);

      var tbkSummary = !A.cfg.tbk ? '' : (truth.tbk.serverConfirmed
        ? (truth.tbk.done ? (truth.tbk.usedMin + '/' + truth.tbk.maxMin + 'p (Xong)') : (truth.tbk.usedMin + '/' + truth.tbk.maxMin + 'p'))
        : (truth.tbk.done ? 'Xong' : (A.tbkStatus && A.tbkStatus.maxMin > 0 ? (A.tbkStatus.usedMin + '/' + A.tbkStatus.maxMin + 'p') : 'Chờ')));
      var stSummary = !A.cfg.st ? '' : (truth.st.done ? 'Xong' : (truth.st.lb + ' LB'));

      var sectMeta = (typeof detectSectAndMainSkill === 'function') ? detectSectAndMainSkill(I) : { sect: '', skill: '', short: '' };
      var smartTgd = (typeof evaluateSmartTgdPolicy === 'function') ? evaluateSmartTgdPolicy(I) : { state: 'DISABLED', tgdUntilMs: 0, note: '' };
      var evRecipesOut = [];
      try {
        if (truth.event && Array.isArray(truth.event.doiArr)) {
          var evLblMap = { dhb: 'Đại Hồng Bao', hb: 'Hồng Bao', ttsp: 'Tiên Thảo Lộ Đặc Biệt', tt: 'Tiên Thảo Lộ', qht: 'Quế Hoa Tửu' };
          for (var eri = 0; eri < truth.event.doiArr.length; eri++) {
            var er = truth.event.doiArr[eri];
            if (!er || !er[0]) continue;
            var ek = String(er[0]);
            var eLbl = evLblMap[ek] || ek;
            var eCur = er[4] ? ((truth.event.evObj && truth.event.evObj.hbd && truth.event.evObj.hbd[ek]) | 0) : ((truth.event.evSt && truth.event.evSt.doi && truth.event.evSt.doi[ek]) | 0);
            evRecipesOut.push({ key: ek, label: eLbl, cur: eCur, max: er[3] | 0 });
          }
        }
      } catch (eEvRec) {}
      var towerEffModeNow = (typeof resolveTowerCombatMode === 'function') ? resolveTowerCombatMode(I) : String(A.cfg.thapAfterMode || 'NORMAL');
      var towerStyleNow = (typeof resolveOrbitStyle === 'function') ? (resolveOrbitStyle().style || '') : '';

      var wbSummary = !A.cfg.wb ? '' : (truth.wb.done
        ? ('Xong' + (truth.wb.rank ? (' (' + truth.wb.rank + ')') : ''))
        : (truth.wb.tries + '/' + truth.wb.maxTries + (truth.wb.rank ? (' · ' + truth.wb.rank) : '')));
      var payload = {
        serverTruthReady: !!(window.H5 && window.H5.st),
        sectName: sectMeta.sect || '',
        mainSkill: sectMeta.skill || '',
        sectShort: sectMeta.short || '',
        tgdUntilMs: smartTgd.tgdUntilMs || 0,
        smartTgdState: smartTgd.state || 'DISABLED',
        smartTgdNote: smartTgd.note || '',
        daiHongBao: dhbStr,
        hongBao: truth.event.hbDone + '/3',
        bossHoangKim: bossHkDone + '/4 lượt',
        wbSummary: wbSummary,
        wbDone: truth.wb.done,
        wbTries: truth.wb.tries,
        wbRank: truth.wb.rank,
        wbClaimed: truth.wb.claimed,
        daTauQuest: dtStr,
        knbSummary: knbStr,
        actionStatus: extraStatus ? String(extraStatus) : '',
        dtDone: truth.dt.done,
        pbDone: pbDoneNow,
        pbUsed: truth.pb.used,
        pbTotal: truth.pb.total,
        pbRem: truth.pb.rem,
        pbServerConfirmed: truth.pb.serverConfirmed,
        pbSummary: pbSummary,
        pbMuDone: truth.pbMu.done,
        pbMuUsed: truth.pbMu.used,
        pbMuTotal: truth.pbMu.total,
        pbMuRem: truth.pbMu.rem,
        pbMuServerConfirmed: truth.pbMu.serverConfirmed,
        pbMuNotOpen: truth.pbMu.notOpen,
        pbMuClass: truth.pbMu.lop || '',
        pbMuBag: truth.pbMu.bagCount,
        pbMuSummary: pbMuSummary,
        towerDone: twDoneVal,
        towerServerConfirmed: !!(twSnap && twSnap.fromServer),
        inTower: (typeof isInTowerNow === 'function') ? !!isInTowerNow() : !!(I && I.tower),
        towerFloor: (twSnap && twSnap.absFloor > 0) ? twSnap.absFloor : ((typeof readCurrentTowerFloor === 'function') ? (readCurrentTowerFloor() | 0) : -1),
        towerToday: twTodayVal,
        towerMax: twMaxVal,
        lienDauDone: ldDoneVal,
        lienDauRem: A.ldState ? (A.ldState.con | 0) : -1,
        lienDauBought: A.ldState ? (A.ldState.mua | 0) : 0,
        lienDauBuyTarget: ldBuyTarget,
        lienDauXu: A.ldState ? (A.ldState.xu | 0) : 0,
        lienDauSummary: (ldEnabled && A.ldState && A.ldState.summary) ? A.ldState.summary : '',
        blackScreenOn: !!A._lastBlackWant,
        knbDone: truth.knb.used,
        knbCap: truth.knb.cap,
        knbRem: truth.knb.rem,
        knbSynced: knbSyncedNow,
        knbServerConfirmed: truth.knb.serverConfirmed,
        knbFlagDone: truth.knb.done,
        knbAffordable: truth.knb.affordable,
        goldNow: truth.goldNow,
        dhbDone: truth.event.dhbDone,
        dhbInBag: truth.dhbBag.count,
        dhbBagServerConfirmed: truth.dhbBag.serverConfirmed,
        evAllDone: dayGet('evAllDone') > 0,
        evActive: truth.event.active,
        evServerConfirmed: truth.event.serverConfirmed,
        dhbSynced: truth.event.serverConfirmed || A.evDomSyncedDay === vnDay(),
        dhbUnavailable: evUnavailable,
        tbkDone: truth.tbk.done,
        tbkUsedMin: truth.tbk.usedMin,
        tbkMaxMin: truth.tbk.maxMin,
        tbkRemMin: truth.tbk.remMin,
        tbkServerConfirmed: truth.tbk.serverConfirmed,
        tbkSummary: tbkSummary,
        inGuild: truth.guild && truth.guild.checked ? truth.guild.inGuild : null,
        guildName: (truth.guild && truth.guild.bangName) || '',
        stDone: truth.st.done,
        stLb: truth.st.lb,
        stSummary: stSummary,
        quaDone: truth.quaDone,
        khanDone: truth.khanDone,
        level: truth.lvl > 0 ? truth.lvl : ((I && typeof I.lvl === 'number') ? (I.lvl | 0) : null),
        bossHkSlot: activeBossSlot,
        bossHkClearedSlot: clearedBossSlot,
        bossHkKills: bossHkDone,
        lbstBossHkKills: lbstBossDone,
        bossHkServerKilled: truth.gb.killed,
        dtUnreach: !!A.dtUnreach,
        expectedMode: String(A._expectedMode || ''),
        actualMode: String(A._actualMode || ''),
        towerEffectiveMode: towerEffModeNow,
        towerCombatStyle: towerStyleNow,
        eventRecipes: evRecipesOut,
        newRareLoots: newRareLoots,
        inGameAutoTgd: (typeof readInGameAutoTgd === 'function') ? readInGameAutoTgd() : null
      };
      window.AndroidBridge.onLiveTelemetry(TAB, JSON.stringify(payload));
    } catch (eTel) {}
  }

  function note(m) {
    var raw = String(m || '').replace(/\s+/g, ' ').trim();
    if (!raw) return;
    var na = noAccent(raw);
    // Đếm Boss Hoàng Kim đã hạ (tối đa 4 lượt/ngày); KHÔNG tính Boss Sát Thủ
    var isSatThuEvent = (na.indexOf('sat thu') >= 0 || (A.st && A.st.noi === 'satthu') || (A.info && A.info.sat));
    if (!isSatThuEvent && !(window.H5 && window.H5.st && ('gb' in window.H5.st)) &&
        (na.indexOf('ha boss hoang kim') >= 0 || na.indexOf('boss hoang kim') >= 0) &&
        (na.indexOf('ha ') >= 0 || na.indexOf('xong') >= 0 || na.indexOf('tieu diet') >= 0 || na.indexOf('da ha') >= 0)) {
      addBossHkKillCountToday(getActiveBossHkSlot());
    }

    var now = Date.now();
    var gKey = normalizeLogGroupKey(raw);
    var isRare = isRareItemOrMilestone(raw);
    var windowMs = isRare ? 3500 : 6500;

    if (LOG_STATE.lastFlushTimer) {
      clearTimeout(LOG_STATE.lastFlushTimer);
      LOG_STATE.lastFlushTimer = 0;
    }

    if (gKey && gKey === LOG_STATE.lastNormKey && (now - LOG_STATE.lastSentAt) < windowMs) {
      LOG_STATE.dupCount = (LOG_STATE.dupCount || 1) + 1;
      var mergedNow = buildCoalescedLogText(raw, LOG_STATE.dupCount);
      if ((now - LOG_STATE.lastSentAt) >= 1200) {
        LOG_STATE.lastSentAt = now;
        LOG_STATE.lastRaw = raw;
        pushBridgeLog(mergedNow);
        publishLiveTelemetry('🤖 ' + raw + ' (x' + LOG_STATE.dupCount + ')');
      } else {
        LOG_STATE.lastRaw = raw;
        LOG_STATE.lastFlushTimer = setTimeout(function () {
          LOG_STATE.lastFlushTimer = 0;
          LOG_STATE.lastSentAt = Date.now();
          pushBridgeLog(buildCoalescedLogText(LOG_STATE.lastRaw, LOG_STATE.dupCount));
          publishLiveTelemetry('🤖 ' + LOG_STATE.lastRaw + ' (x' + LOG_STATE.dupCount + ')');
        }, 1250);
      }
      return;
    }

    LOG_STATE.lastRaw = raw;
    LOG_STATE.lastNormKey = gKey;
    LOG_STATE.lastSentAt = now;
    LOG_STATE.dupCount = 1;
    var singleText = buildCoalescedLogText(raw, 1);
    pushBridgeLog(singleText);
    publishLiveTelemetry(singleText);
  }

  var evList = ['mousedown', 'keydown', 'wheel', 'touchstart', 'pointerdown'];
  for (var ei = 0; ei < evList.length; ei++) {
    (function (ev) {
      document.addEventListener(ev, function (e) {
        if (e && e.isTrusted) {
          A.userAt = Date.now();
          if (ev === 'touchstart' || ev === 'pointerdown' || ev === 'mousedown') {
            A._jsPointerActive = true;
          }
          try { if (typeof pauseOrbitMovement === 'function') pauseOrbitMovement(); } catch (eP) {}
        }
      }, true);
    })(evList[ei]);
  }
  var evMoveList = ['pointermove', 'touchmove', 'scroll', 'input', 'change'];
  for (var emi = 0; emi < evMoveList.length; emi++) {
    (function (ev) {
      document.addEventListener(ev, function (e) {
        if (!e || !e.isTrusted) return;
        if (ev === 'pointermove' && e.pointerType === 'mouse' && !(e.buttons & 7)) return;
        A.userAt = Date.now();
      }, { capture: true, passive: true });
    })(evMoveList[emi]);
  }
  var evEndList = ['pointerup', 'pointercancel', 'touchend', 'touchcancel', 'mouseup'];
  for (var eei = 0; eei < evEndList.length; eei++) {
    (function (ev) {
      document.addEventListener(ev, function (e) {
        if (e && e.isTrusted) {
          A.userAt = Date.now();
          if (ev === 'touchend' || ev === 'touchcancel') {
            if (!e.touches || e.touches.length === 0) A._jsPointerActive = false;
          } else {
            A._jsPointerActive = false;
          }
        }
      }, { capture: true, passive: true });
    })(evEndList[eei]);
  }
  window.__vlmTouchStamp = function (touching) {
    var nowT = Date.now();
    A.touchK = nowT;
    A.userAt = nowT;
    A._jsPointerActive = !!touching;
  };

  window.addEventListener('message', function (e) {
    try {
      var d = e.data;
      if (!d || typeof d !== 'object' || e.source !== window) return;
      if (d.vlm === 'st' && d.st && typeof d.st === 'object') {
        try { if (JSON.stringify(d.st).length > 64 * 1024) return; } catch (e2) { return; }
        A.st = d.st;
        A.stT = Date.now();
      }
    } catch (e3) {}
  });

  var dayWho = function () {
    try {
      if (A.st && A.st.ten) {
        A._lastCharWho = String(A.st.ten);
        return A._lastCharWho;
      }
      if (A.info && (A.info.ten || A.info.name)) {
        A._lastCharWho = String(A.info.ten || A.info.name);
        return A._lastCharWho;
      }
      if (A._lastCharWho) return A._lastCharWho;
    } catch (e) {}
    return '';
  };

  var dayKey = function (k) {
    var who = dayWho();
    return 'vlm_auto_' + (who ? who + '_' : '') + k;
  };

  var dayGet = function (k) {
    try {
      var o = JSON.parse(localStorage.getItem(dayKey(k)) || 'null');
      return o && o.d === dayIdForKey(k) && isFinite(o.n) && o.n >= 0 && o.n < 1e12 ? Math.floor(o.n) : 0;
    } catch (e) { return 0; }
  };

  var daySet = function (k, val) {
    try {
      if (!isFinite(val) || val < 0) return false;
      var max = k === 'knb' ? 1000 : k === 'evDhb' ? 1 : k === 'evHb' ? 3 : k === 'theGd' ? 1 : 9999999999;
      localStorage.setItem(dayKey(k),
        JSON.stringify({ d: dayIdForKey(k), n: Math.min(max, Math.floor(Math.max(0, val))) }));
      return true;
    } catch (e) { return false; }
  };

  var dayClear = function (k) {
    try {
      localStorage.removeItem(dayKey(k));
      localStorage.removeItem('vlm_auto_' + k);
    } catch (e) {}
  };

  var dayAdd = function (k, n) {
    try {
      if (!isFinite(n) || n < 0) return false;
      var max = k === 'knb' ? 1000 : k === 'evDhb' ? 1 : k === 'evHb' ? 3 : k === 'theGd' ? 1 : 9999999999;
      localStorage.setItem(dayKey(k),
        JSON.stringify({ d: dayIdForKey(k), n: Math.min(max, dayGet(k) + Math.floor(Math.min(n, max))) }));
      return true;
    } catch (e) { return false; }
  };

  function normalizeOrbitStyleJs(raw) {
    var s = String(raw || '').toUpperCase().trim();
    if (s === 'MELEE' || s === 'RANGED') return s;
    return 'AUTO';
  }

  function normalizeOrbitSpeedJs(raw) {
    var s = String(raw || '').toUpperCase().trim();
    if (s === 'NORMAL' || s === 'FAST' || s === 'TURBO') return s;
    return 'FAST';
  }

  function getOrbitSpeedKey() {
    return normalizeOrbitSpeedJs(A.cfg && A.cfg.thapOrbitSpeed);
  }

  function getOrbitPollMs() {
    var spd = getOrbitSpeedKey();
    if (spd === 'TURBO') return 50;
    if (spd === 'FAST') return 60;
    return 90;
  }

  function getOrbitAutoPauseMs() {
    return getOrbitSpeedKey() === 'NORMAL' ? 80 : 0;
  }

  function readInGameAutoTgd() {
    try {
      if (typeof window.S === 'object' && window.S && typeof window.S.autoTgd === 'boolean') {
        return window.S.autoTgd;
      }
      if (window.H5 && window.H5.st && window.H5.st.char && typeof window.H5.st.char.autoTgd === 'boolean') {
        return window.H5.st.char.autoTgd;
      }
    } catch (e) {}
    return null;
  }

  function writeInGameAutoTgd(want, saveGame) {
    var nextVal = !!want;
    var applied = false;
    try {
      if (typeof window.S === 'object' && window.S) {
        window.S.autoTgd = nextVal;
        applied = true;
      }
      if (window.H5 && window.H5.st && window.H5.st.char) {
        window.H5.st.char.autoTgd = nextVal;
        applied = true;
      }
      var chk = document.getElementById('tTgd');
      if (chk && typeof chk.checked === 'boolean' && chk.checked !== nextVal) {
        chk.checked = nextVal;
      }
      if (applied) {
        A._lastObservedGameTgd = nextVal;
        A._tgdInitSynced = true;
        if (saveGame && typeof window.save === 'function') {
          try { window.save(); } catch (eSv) {}
        }
      }
    } catch (eWr) {}
    return applied;
  }

  function emitInGameTgdToHost(val, clearPendingPush) {
    try {
      if (typeof window.__pcEmitHost === 'function') {
        window.__pcEmitHost('inGameAutoTgd', { autoTgd: !!val, clearPendingPush: !!clearPendingPush });
      }
    } catch (eEm) {}
  }

  function installInGameTgdHook() {
    if (window.__vlmTgdChangeHook) return;
    window.__vlmTgdChangeHook = true;
    try {
      document.addEventListener('change', function (e) {
        try {
          var t = e && e.target;
          if (!t || t.id !== 'tTgd') return;
          var val = !!t.checked;
          A._lastObservedGameTgd = val;
          A._tgdInitSynced = true;
          A.cfg.theGiaoDich = val;
          A.cfg.theGiaoDichPendingPush = false;
          emitInGameTgdToHost(val, true);
          if (val) delete A.cool.theGd;
        } catch (eCh) {}
      }, true);
    } catch (eHook) {}
  }

  function isGameAutoHydratedForTgd() {
    try {
      if (!window.H5 || !window.H5.inGame || !window.H5.st || !window.H5.st.char) return false;
      if (typeof window.S !== 'object' || !window.S) return false;
      var cid = window.H5.st.char.id;
      if (cid && localStorage.getItem('h5tt_' + cid)) return true;
      return !!(A.started > 0 && (Date.now() - A.started >= 2500));
    } catch (e) {
      return false;
    }
  }

  function syncTheGiaoDichWithGame() {
    installInGameTgdHook();
    if (!isGameAutoHydratedForTgd()) return;
    if (A.cfg.theGiaoDichPendingPush) {
      if (writeInGameAutoTgd(A.cfg.theGiaoDich, true)) {
        A.cfg.theGiaoDichPendingPush = false;
        emitInGameTgdToHost(!!A.cfg.theGiaoDich, true);
      }
      return;
    }
    var cur = readInGameAutoTgd();
    if (typeof cur === 'boolean' && (!A._tgdInitSynced || cur !== A._lastObservedGameTgd)) {
      A._tgdInitSynced = true;
      A._lastObservedGameTgd = cur;
      A.cfg.theGiaoDich = cur;
      if (cur) delete A.cool.theGd;
      emitInGameTgdToHost(cur, false);
    }
  }

  function setCfg(j, t, imm) {
    var prevOn = !!A.cfg.on;
    var prevSt = !!A.cfg.st;
    var prevDt = !!A.cfg.dt;
    var prevTtl = !!A.cfg.ttl;
    var prevTt2 = !!A.cfg.tt2;
    var prevQht = !!A.cfg.qht;
    var prevTtlMua = !!A.cfg.ttlMua;
    var prevTt2Mua = !!A.cfg.tt2Mua;
    var prevQhtMua = !!A.cfg.qhtMua;
    var prevTgd = !!A.cfg.theGiaoDich;
    try {
      var c = (typeof j === 'string') ? JSON.parse(j) : (j || {});
      var __prevFarmKey = (A.cfg && A.cfg.farmMap) ? normalizeMapCompareKey(A.cfg.farmMap) : '';
      var __prevEvJson = JSON.stringify((A.cfg && A.cfg.doiNguyenLieu) || []);
      var __prevTowerCfgSig = String((A.cfg && A.cfg.thapMainSkill) || '') + '|' + String((A.cfg && A.cfg.thapNeDonStyle) || '') + '|' + String((A.cfg && A.cfg.thapAfterMode) || '') + '|' + normalizeOrbitSpeedJs(A.cfg && A.cfg.thapOrbitSpeed);
      var prevPbMu = !!A.cfg.pbMu;
      A.cfg = Object.assign({}, DEF, c || {});
      A.cfg.pbMu = !!A.cfg.pbMu;
      A.cfg.pbMuFloor = Math.max(0, Math.min(7, A.cfg.pbMuFloor | 0));
      A.cfg.pbMuClass = (function (cls) {
        var u = String(cls || '').toUpperCase().trim();
        return MU_CLASSES.indexOf(u) >= 0 ? u : '';
      })(A.cfg.pbMuClass);
      A.cfg.pbMuAutoSell = A.cfg.pbMuAutoSell !== false;
      A.cfg.pbMuSellTier = Math.max(1, Math.min(5, (A.cfg.pbMuSellTier | 0) || 1));
      A.cfg.autoSellJunk = A.cfg.autoSellJunk !== false;
      A.cfg.afterDailyEnabled = !!A.cfg.afterDailyEnabled;
      A.cfg.afterDailyFarm = !!A.cfg.afterDailyFarm;
      var __hasTbkKey = !!(c && Object.prototype.hasOwnProperty.call(c, 'tbk'));
      if (__hasTbkKey) {
        A.cfg.tbk = !!c.tbk;
        A.cfg.thap = !!(A.cfg.thap && !A.cfg.afterDailyFarm);
        A.cfg.thapNeDon = !!A.cfg.thapNeDon;
      } else {
        A.cfg.tbk = !!(A.cfg.thap || A.cfg.thapNeDon);
        A.cfg.thap = false;
        A.cfg.thapNeDon = false;
      }
      var __newTowerCfgSig = String(A.cfg.thapMainSkill || '') + '|' + String(A.cfg.thapNeDonStyle || '') + '|' + String(A.cfg.thapAfterMode || '') + '|' + normalizeOrbitSpeedJs(A.cfg.thapOrbitSpeed);
      if (__newTowerCfgSig !== __prevTowerCfgSig) {
        A._autoTowerProfile = null;
        A._lastOrbitStyleLogSig = '';
      }
      var __rawFarmNA = noAccent(A.cfg.farmMap || '').replace(/\s+/g, ' ').trim();
      if (__rawFarmNA.indexOf('vi son') >= 0 || __rawFarmNA.indexOf('son dao') >= 0) A.cfg.farmMap = 'Vi sơn đảo';
      else if (__rawFarmNA.indexOf('mac bac') >= 0 || __rawFarmNA.indexOf('thao nguyen') >= 0) A.cfg.farmMap = 'Mạc Bắc Thảo Nguyên';
      else A.cfg.farmMap = String(A.cfg.farmMap || '').trim();
      if (normalizeMapCompareKey(A.cfg.farmMap) !== __prevFarmKey) {
        A.lastMapSelected = '';
        delete A.cool.select_map;
        delete A.cool.select_map_force;
        A.forceMapSwitchUntil = Date.now() + 25000;
        A.immediate = true;
      }
      A.cfg.tbkTinVat = !!A.cfg.tbkTinVat;
      A.cfg.bangLbdt = !!A.cfg.bangLbdt;
      A.cfg.bangPd = !!A.cfg.bangPd;
      if (JSON.stringify(A.cfg.doiNguyenLieu || []) !== __prevEvJson) dayClear('evAllDone');
      if ((A.cfg.knbMua | 0) > demKnb()) dayClear('knbDone');
      if ((A.cfg.lbMua | 0) > dayGet('lb')) dayClear('lbDone');
      delete A.cool.khan;
      delete A.cool.qua;
      delete A.cool.ldt;
      delete A.cool.pd_open;
      delete A.cool.lb;
      delete A.cool.tt;
      delete A.cool.knb;
      delete A.cool.theGd;
      delete A.cool.evHongBao;
      delete A.cool.tbk_tinvat;
      delete A.cool.tbk_use_tinvat;
      delete A.cool.tbk_enter;
      A._lastDailyScanSig = '';
      A.tbkStatus = null;
      A.tbkProbedAt = 0;
      delete A.cool.tbk_probe;
      delete A.cool.pb_probe;
      delete A.cool.mu_sync;
      delete A.cool.mu_enter_try;
      if (A.cfg.pbMu && !prevPbMu) dayClear('pbmux');
      try {
        var muTruthCfg = (A.info || {});
        var muLvCfg = (muTruthCfg.lvl | 0) > 0 ? (muTruthCfg.lvl | 0) : 0;
        var muRebCfg = (muTruthCfg.cs | 0) > 0 ? (muTruthCfg.cs | 0) : 0;
        syncMuDungeonSkipAndStorage(A.cfg, getMuMaxUnlockedTier(muLvCfg, muRebCfg));
      } catch (eMuCfg) {}
      if (A.cfg.st && !prevSt) dayClear('stx');
      if (A.cfg.dt && !prevDt) delete A.cool.dt_stall_skip;
      A.cfg.thapAfterMode = (function (m) {
        var up = String(m || '').toUpperCase().trim();
        return (up === 'AUTO' || up === 'NORMAL' || up === 'ORBIT' || up === 'CORNER') ? up : 'AUTO';
      })(A.cfg.thapAfterMode);
      A.cfg.thapNeDon = !!A.cfg.thapNeDon;
      A.cfg.thapNeDonStyle = normalizeOrbitStyleJs(A.cfg.thapNeDonStyle);
      A.cfg.thapOrbitSpeed = normalizeOrbitSpeedJs(A.cfg.thapOrbitSpeed);
      A.cfg.thapMainSkill = String(A.cfg.thapMainSkill || '').trim();
      A.cfg.stUseMax = Math.max(0, A.cfg.stUseMax | 0);
      A.cfg.onlyTowerHetAction = (String(A.cfg.onlyTowerHetAction || '').toUpperCase().trim() === 'SAT_THU') ? 'SAT_THU' : 'FARM';
      A.cfg.onlyTowerStMax = Math.max(0, A.cfg.onlyTowerStMax | 0);
      A.cfg.afterTowerHetAction = (String(A.cfg.afterTowerHetAction || '').toUpperCase().trim() === 'SAT_THU') ? 'SAT_THU' : 'FARM';
      A.cfg.afterTowerStMax = Math.max(0, A.cfg.afterTowerStMax | 0);
      A.towerRejectCount = 0;
      A.towerTryAt = 0;
      A._postTowerStEntered = false;
      delete A.cool.tower_soft_limit;
      delete A.cool.tower_probe;
    } catch (e) {}
    if (!imm && typeof t === 'number' && t > A.touchK) A.touchK = t;
    if (!A.cfg.on || !isTowerOrbitEnabled() || isTowerDailyDoneForRun(A.info) || (!A.cfg.thapNeDon && !(A.cfg.afterDailyEnabled && A.cfg.thap && !A.cfg.afterDailyFarm))) {
      try { if (typeof releaseOrbitKeys === 'function') releaseOrbitKeys(); } catch (eRel) {}
      try { if (typeof towerLockSet === 'function') towerLockSet(false); } catch (eTl) {}
    }
    if (!A.cfg.on) {
      A.started = 0;
      A.immediate = false;
      A.immUntil = 0;
      A.saveGraceUntil = 0;
      A.pendingTick = false;
    } else if (imm || !prevOn) {
      var nowCfg = Date.now();
      A.immediate = true;
      A.immUntil = nowCfg + 120000;
      A.started = nowCfg - 60000;
      A.saveTriggeredAt = nowCfg;
      A.saveGraceUntil = nowCfg + 18000;
      A.cfgSeq = (A.cfgSeq | 0) + 1;
      note('[Auto ' + VER + '] Luu & quet ngay (ChiLT=' + (A.cfg.thapNeDon ? A.cfg.thapAfterMode : 'Tat') + ', TBK=' + (A.cfg.tbk ? 'Bat' : 'Tat') + ', bangTV=' + (A.cfg.tbkTinVat ? 1 : 0) + ', LB=' + (A.cfg.bangLbdt ? 1 : 0) + ', PD=' + (A.cfg.bangPd ? 1 : 0) + ', SauHD=' + (!A.cfg.afterDailyEnabled ? 'Tat' : ((A.cfg.thap && !A.cfg.afterDailyFarm) ? ('LT:' + A.cfg.thapAfterMode) : ('LC:' + (A.cfg.farmMap || '1')))) + ', QHT=' + (A.cfg.qht ? 1 : 0) + ')');
      A.cool = {};
      A.lastMapSelected = '';
      A.pbOut = 0;
      A.pbLiveHetHits = 0;
      A.pbLiveHetFirstAt = 0;
      A.pbBaseLogSet = null;
      A.pbSoftSkipCount = 0;
      A.pbMuOut = 0;
      A.pbMuSeen = 0;
      A.pbMuStartedAt = 0;
      A.pbMuSig = '';
      A.pbMuSigAt = 0;
      A.muLastState = null;
      A.muLastAt = 0;
      A.stSoftSkipCount = 0;
      A.stNoHelperSince = 0;
      A.towerStuckDomSince = 0;
      A._lastAfterDailyLogSig = '';
      A.tbkFailCount = 0;
      A.towerRejectCount = 0;
      A.towerTryAt = 0;
      A._postTowerStEntered = false;
      A._stLastSpentAt = 0;
      delete A.cool.tbk_tinvat;
      delete A.cool.tbk_use_tinvat;
      delete A.cool.evHongBao;
      delete A.cool.tbk_enter;
      A.koWaitingRecovery = false;
      if (A.cfg.afterDailyFarm || (A.cfg.afterDailyEnabled && !A.cfg.thap)) {
        A.forceMapSwitchUntil = nowCfg + 25000;
      }
      if (A.busy) A.pendingTick = true;
      publishLiveTelemetry('Ap dung cau hinh moi - dang quet & thuc thi ngay...');
    } else {
      if ((!prevTtl && A.cfg.ttl) || (!prevTt2 && A.cfg.tt2) || (!prevQht && A.cfg.qht) || (!prevTtlMua && A.cfg.ttlMua) || (!prevTt2Mua && A.cfg.tt2Mua) || (!prevQhtMua && A.cfg.qhtMua)) {
        delete A.cool.buff_scan_15m;
      }
      if (!prevTgd && A.cfg.theGiaoDich) {
        delete A.cool.theGd;
      }
      if (A._bootFirstCfgDone && (A.cfg.theGiaoDichPendingPush || prevTgd !== !!A.cfg.theGiaoDich)) {
        if (isGameAutoHydratedForTgd() && writeInGameAutoTgd(A.cfg.theGiaoDich, true)) {
          A.cfg.theGiaoDichPendingPush = false;
          emitInGameTgdToHost(!!A.cfg.theGiaoDich, true);
        } else {
          A.cfg.theGiaoDichPendingPush = true;
        }
      }
      var checkKeys = ['dt', 'ldtMua', 'pd', 'st', 'pb', 'tbk', 'afterDailyEnabled', 'afterDailyFarm', 'thap', 'thapNeDon', 'qua', 'khan', 'ttl', 'tt2', 'qht', 'theGiaoDich'];
      for (var ck = 0; ck < checkKeys.length; ck++) {
        var kName = checkKeys[ck];
        if (A.cfg[kName] && A.checkedQueue.indexOf(kName) < 0) {
          A.checkedQueue.push(kName);
        }
      }
      A.immediate = true;
      A.immUntil = Math.max(A.immUntil || 0, Date.now() + 90000);
      publishLiveTelemetry('Quet tuan tu (' + A.checkedQueue.length + ' muc da tich)...');
    }
  }

  function resetDay(silent) {
    try {
      var td = vnTradeDay();
      var ks = [];
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && k.indexOf('vlm_auto_') === 0 && k.indexOf('vlm_auto_prev') !== 0) ks.push(k);
      }
      for (var j = 0; j < ks.length; j++) {
        var keyName = ks[j];
        if (silent && /_theGd$/.test(keyName)) {
          try {
            var cur = JSON.parse(localStorage.getItem(keyName) || 'null');
            if (cur && cur.d === td) continue;
          } catch (eCur) {}
        }
        localStorage.removeItem(keyName);
      }
      A.pbOut = 0;
      A.pbLiveHetHits = 0;
      A.pbLiveHetFirstAt = 0;
      A.pbBaseLogSet = null;
      A.pbSoftSkipCount = 0;
      A.pbMuOut = 0;
      A.pbMuSeen = 0;
      A.pbMuStartedAt = 0;
      A.pbMuSig = '';
      A.pbMuSigAt = 0;
      A.muLastState = null;
      A.muLastAt = 0;
      A.stSoftSkipCount = 0;
      A.stNoHelperSince = 0;
      A.towerStuckDomSince = 0;
      A.pbxDomVerifiedToday = '';
      A.pbxApiBaseline = 0;
      A._lastAfterDailyLogSig = '';
      A.tbkFailCount = 0;
      A.towerRejectCount = 0;
      A.towerTryAt = 0;
      A._postTowerStEntered = false;
      A._stLastSpentAt = 0;
      delete A.cool.tbk_tinvat;
      delete A.cool.tbk_use_tinvat;
      delete A.cool.evHongBao;
      delete A.cool.tbk_enter; A.pbSeen = 0; A.gate = 0; A.cool = {};
      try { if (typeof towerLockSet === 'function') towerLockSet(false); } catch (eTl0) {}
      try { if (typeof bossHkPrevSet === 'function') bossHkPrevSet(null); } catch (eBh0) {}
      try { if (typeof bossHkClearedSet === 'function') bossHkClearedSet(null); } catch (eBh1) {}
      A.bossHkClearedSlot = '';
      A.bossHkUserBypassSlot = '';
      A.bossHkSwitchedSlot = '';
      A.bossHkSwitchedAt = 0;
      A.bossHkCountedSlot = '';
      A.ldState = null;
      A.ldLastTarget = -1;
      A.ldBuyStopDay = '';
      try { if (typeof prevSet === 'function') prevSet(null); } catch (ePr0) {}
      if (!silent) note('đã đặt lại bộ đếm ngày');
    } catch (e) {}
  }

  function onMidnight000000(c) {
    if (c) setCfg(c, A.touchK, true);
    A.lastTradeDay = vnTradeDay();
    delete A.cool.theGd;
    A.immediate = true;
    A.immUntil = Date.now() + 120000;
    A.started = Date.now() - 60000;
    note('00:00:00 (GMT+7): ưu tiên mua ẩn Thẻ Giao Dịch');
    setTimeout(function () { tick().catch(function () {}); }, 80);
  }

  function onEnteredGame() {
    if (!A.cfg.on) return;
    A.immediate = true;
    A.immUntil = Math.max(A.immUntil || 0, Date.now() + 180000);
    A.started = Date.now() - 60000;
    delete A.cool.mode_quest;
    delete A.cool.mode_dg;
    delete A.cool.mode_farm;
    delete A.cool.mode_tower;
    publishLiveTelemetry('🟢 Vào game: đang quét chế độ & hoạt động...');
    setTimeout(function () { tick().catch(function () {}); }, 600);
  }

  function onNewVnDay(c) {
    if (c) setCfg(c, A.touchK, true);
    A.lastDay = vnDay();
    resetDay(true);
    A.immediate = true;
    A.immUntil = Date.now() + 180000;
    A.started = Date.now() - 60000;
    note('00:00:01 (GMT+7): làm mới ngày mới → quét Dã Tẩu, Phó Bản & hoạt động');
    publishLiveTelemetry('🌅 Ngày mới: đang quét lại Dã Tẩu, Phó Bản & hoạt động...');
    setTimeout(function () { tick().catch(function () {}); }, 1500);
    setTimeout(function () { tick().catch(function () {}); }, 5000);
  }

  function onSweep7Min(c) {
    if (!A.cfg.on) return;
    if (c) setCfg(c, A.touchK, true);
    A.lastSweep7mAt = Date.now();
    A.immediate = true;
    A.immUntil = Math.max(A.immUntil || 0, Date.now() + 120000);
    // Xóa các cooldown kiểm tra chế độ / map / lượt hoạt động để đối chiếu lại tình trạng thực tế
    var nowSweep7 = Date.now();
    delete A.cool.mode_quest;
    delete A.cool.mode_dg;
    delete A.cool.mode_farm;
    delete A.cool.mode_tower;
    if (A.cool.st_soft_skip && nowSweep7 >= A.cool.st_soft_skip) delete A.cool.st_soft_skip;
    if (A.cool.pb_soft_skip && nowSweep7 >= A.cool.pb_soft_skip) delete A.cool.pb_soft_skip;
    if (A.cool.pbmu_soft_skip && nowSweep7 >= A.cool.pbmu_soft_skip) delete A.cool.pbmu_soft_skip;
    delete A.cool.mu_sync;
    if (A.cool.pld_skip && nowSweep7 >= A.cool.pld_skip) delete A.cool.pld_skip;
    delete A.cool.select_map;
    delete A.cool.ldt;
    delete A.cool.lb;
    delete A.cool.qua;
    publishLiveTelemetry('⏱️ Quét định kỳ 7p: đối chiếu nhân vật, lượt & chế độ...');
    setTimeout(function () { tick().catch(function () {}); }, 120);
  }

  var ready = function (k, ms) {
    if (A.cool[k] > Date.now()) return false;
    A.cool[k] = Date.now() + ms;
    return true;
  };

  var isUserControlling = function (graceMs) {
    var g = graceMs || 3500;
    if (window.__isUserTouching || A._jsPointerActive) return true;
    var now = Date.now();
    if (A.saveGraceUntil && now < A.saveGraceUntil) {
      var svAt = A.saveTriggeredAt || 0;
      if ((A.userAt || 0) <= svAt && (A.touchK || 0) <= svAt) return false;
    }
    if (now - A.userAt <= g) return true;
    if (now - (A.touchK || 0) <= g) return true;
    return false;
  };

  var ranh = function () {
    var now = Date.now();
    if (A.saveGraceUntil && now < A.saveGraceUntil) {
      return !isUserControlling(1500);
    }
    if (A.knbSyncUntil > now) {
      return !isUserControlling(2500);
    }
    if (A.immediate || A.immUntil > now) {
      return !isUserControlling(3500);
    }
    if (isUserControlling(4000)) return false;
    if (now - A.userAt <= 8000) return false;
    return now - (A.touchK || 0) > 6000;
  };

  // 4 mốc Boss Hoàng Kim theo giờ Việt Nam (GMT+7): 12:00, 15:30, 19:30, 22:00
  // Cửa sổ ưu tiên: trước 1 phút đến sau 30 phút (ví dụ 11:59 -> 12:30, boss tồn tại 30 phút/acc)
  var BOSS_HK_SLOTS_MIN = [12 * 60, 15 * 60 + 30, 19 * 60 + 30, 22 * 60];
  function getActiveBossHkSlot() {
    var v = new Date(Date.now() + 7 * 3600e3);
    var curMin = v.getUTCHours() * 60 + v.getUTCMinutes();
    for (var i = 0; i < BOSS_HK_SLOTS_MIN.length; i++) {
      var start = BOSS_HK_SLOTS_MIN[i] - 1;
      var end = BOSS_HK_SLOTS_MIN[i] + 30;
      if (curMin >= start && curMin < end) {
        return vnTradeDay() + '_' + BOSS_HK_SLOTS_MIN[i];
      }
    }
    return null;
  }

  var bossHkPrevKey = function () {
    var who = dayWho();
    return 'vlm_auto_bosshk_prev' + (who ? '_' + who : '');
  };
  var bossHkPrevGet = function () {
    try { return localStorage.getItem(bossHkPrevKey()); } catch (e) { return null; }
  };
  var bossHkPrevSet = function (m) {
    try {
      var k = bossHkPrevKey();
      if (m) localStorage.setItem(k, m);
      else localStorage.removeItem(k);
    } catch (e) {}
  };
  var bossHkClearedKey = function () {
    var who = dayWho();
    return 'vlm_auto_bosshk_cleared' + (who ? '_' + who : '');
  };
  var bossHkClearedGet = function () {
    try { return localStorage.getItem(bossHkClearedKey()) || ''; } catch (e) { return ''; }
  };
  var bossHkClearedSet = function (slotId) {
    try {
      var k = bossHkClearedKey();
      if (slotId) localStorage.setItem(k, String(slotId));
      else localStorage.removeItem(k);
    } catch (e) {}
  };
  function collectBossHkChatLines() {
    var out = [];
    try {
      var sels = ['#u20lines > div', '#chatLines > .cl', '#logBox > div'];
      for (var si = 0; si < sels.length; si++) {
        var nodes = document.querySelectorAll(sels[si]);
        var start = Math.max(0, nodes.length - 20);
        for (var ni = start; ni < nodes.length; ni++) {
          var txt = noAccent(nodes[ni].textContent || '').replace(/\s+/g, ' ').trim();
          if (txt) out.push(txt);
        }
      }
      var tst = document.getElementById('toast');
      if (tst && isVis(tst)) {
        var tTxt = noAccent(tst.textContent || '').replace(/\s+/g, ' ').trim();
        if (tTxt) out.push('__toast__:' + tTxt);
      }
    } catch (eCl) {}
    return out;
  }
  function snapshotBossHkChatSet() {
    var set = {};
    var lines = collectBossHkChatLines();
    for (var i = 0; i < lines.length; i++) set[lines[i]] = true;
    return set;
  }
  function detectBossHkState(slotId, I, mode) {
    if (!slotId) return 'none';
    if (A.bossHkClearedSlot === slotId || bossHkClearedGet() === slotId) {
      A.bossHkClearedSlot = slotId;
      return 'dead';
    }
    var now = Date.now();
    if (A.bossHkSlotInitId !== slotId) {
      A.bossHkSlotInitId = slotId;
      A.bossHkInitAt = now;
      A.bossHkBaseKills = getBossHkKillCountToday();
      A.bossHkSeenAliveSlot = '';
      A.bossHkLostAt = 0;
      A.bossHkBaseLogSet = snapshotBossHkChatSet();
    }
    var h5Gb = (window.H5 && window.H5.st && ('gb' in window.H5.st)) ? window.H5.st.gb : undefined;
    if (h5Gb && h5Gb.key) {
      if (h5Gb.killed === true) {
        A.bossHkClearedSlot = slotId;
        bossHkClearedSet(slotId);
        recordBossHkSlotDone(slotId);
        publishLiveTelemetry();
        return 'dead';
      }
      if (h5Gb.ok) {
        A.bossHkSeenAliveSlot = slotId;
        A.bossHkSeenAliveAt = now;
        A.bossHkLostAt = 0;
        return 'alive';
      }
    }
    var bossAliveNow = !!(I && I.bossHkAlive === true);
    try {
      var uBoss = document.getElementById('u20boss');
      if (uBoss && uBoss.style.display !== 'none' && isVis(uBoss)) {
        var bTitleEl = uBoss.querySelector('.t');
        var bTitleNA = noAccent(bTitleEl ? bTitleEl.textContent : (uBoss.textContent || ''));
        if (bTitleNA.indexOf('hoang kim') >= 0 || bTitleNA.indexOf('trum hk') >= 0 || bTitleNA.indexOf('boss hk') >= 0) {
          var bPctEl = uBoss.querySelector('span');
          var bPct = bPctEl ? parseFloat(String(bPctEl.textContent || '').replace('%', '')) : 100;
          if (!isFinite(bPct) || bPct > 0) bossAliveNow = true;
        }
      }
    } catch (eUb) {}
    if (bossAliveNow) {
      A.bossHkSeenAliveSlot = slotId;
      A.bossHkSeenAliveAt = now;
      A.bossHkLostAt = 0;
      return 'alive';
    }
    var parts = String(slotId).split('_');
    var spawnMin = parseInt(parts[1], 10);
    var vNow = new Date(now + 7 * 3600e3);
    var curMin = vNow.getUTCHours() * 60 + vNow.getUTCMinutes();
    if (isFinite(spawnMin) && curMin < spawnMin) {
      return 'prep';
    }
    var bossDead = false;
    if (getBossHkKillCountToday() > (A.bossHkBaseKills | 0)) {
      bossDead = true;
    }
    if (!bossDead) {
      var lines = collectBossHkChatLines();
      var base = A.bossHkBaseLogSet || {};
      for (var li = 0; li < lines.length; li++) {
        var ln = lines[li];
        if (base[ln] && ln.indexOf('__toast__:') !== 0) continue;
        var na = ln.indexOf('__toast__:') === 0 ? ln.slice(10) : ln;
        if (na.indexOf('sat thu') >= 0) continue;
        if (na.indexOf('hoang kim') < 0 && na.indexOf('trum hk') < 0 && na.indexOf('boss hk') < 0) continue;
        if (na.indexOf('sap xuat hien') >= 0 || na.indexOf('xuat hien!') >= 0 || na.indexOf('chuan bi') >= 0) continue;
        if (na.indexOf('da bi ha') >= 0 || na.indexOf('da ha') >= 0 ||
            na.indexOf('ha trum hoang kim') >= 0 || na.indexOf('ha boss hoang kim') >= 0 ||
            na.indexOf('tieu diet') >= 0 || na.indexOf('ket lieu') >= 0 ||
            na.indexOf('da chet') >= 0 || na.indexOf('bien mat') >= 0 ||
            na.indexOf('ket thuc') >= 0 || na.indexOf('roi ra') >= 0) {
          bossDead = true;
          break;
        }
      }
    }
    if (!bossDead && A.bossHkSeenAliveSlot === slotId) {
      if (I && !I.dead && !I.dg && !I.sat && !I.tower && mode === 'farm' && (now - (A.koDetectedAt || 0) > 15000)) {
        if (!A.bossHkLostAt) A.bossHkLostAt = now;
        var lostGraceMs = (I.bossHkAlive === false) ? 2000 : 10000;
        if (now - A.bossHkLostAt >= lostGraceMs) bossDead = true;
      } else {
        A.bossHkLostAt = 0;
      }
    }
    if (bossDead) {
      A.bossHkClearedSlot = slotId;
      bossHkClearedSet(slotId);
      if (A.bossHkCountedSlot !== slotId) {
        A.bossHkCountedSlot = slotId;
        recordBossHkSlotDone(slotId);
      }
      publishLiveTelemetry();
      return 'dead';
    }
    return 'active';
  }

  var isAuthOrProtectedModalOpen = function () {
    try {
      var authIds = ['ngU', 'ngP', 'ngStart', 'ngIn', 'svChon', 'svOk', 'h5lost', 'h5bt', 'csel', 'csGo', 'sfRe', 'ngRetry'];
      for (var ai = 0; ai < authIds.length; ai++) {
        var aEl = document.getElementById(authIds[ai]);
        if (aEl && isVis(aEl)) return true;
      }
      var md = document.getElementById('modal');
      if (md && !md.classList.contains('hidden')) {
        var mt = noAccent(md.textContent || '');
        if (mt.indexOf('choi o day') >= 0 || mt.indexOf('choi o tab nay') >= 0 ||
            mt.indexOf('dang ky tai khoan') >= 0 || mt.indexOf('chon nhan vat') >= 0) {
          return true;
        }
      }
    } catch (e) {}
    return false;
  };

  function isDomUsable(el) {
    if (!el || !el.isConnected) return false;
    try {
      var inSt = !!(document.documentElement && document.documentElement.classList.contains('__vlm-stealth'));
      var cur = el;
      while (cur && cur !== document.body && cur !== document.documentElement) {
        if (cur.hidden) return false;
        if (cur.classList && cur.classList.contains('hidden')) return false;
        if (cur.getAttribute && cur.getAttribute('aria-hidden') === 'true') return false;
        var cs = window.getComputedStyle ? window.getComputedStyle(cur) : null;
        if (cs) {
          if (cs.display === 'none') return false;
          if (!inSt) {
            if (cs.visibility === 'hidden') return false;
            if (cs.opacity === '0') return false;
          }
        }
        cur = cur.parentElement;
      }
    } catch (eU) {}
    return true;
  }

  function findGameNavButton(kind) {
    var cfgMap = {
      quest: {
        ids: ['questBtn', 'nvBtn', 'btnQuest', 'btnNv', 'u20quest', 'u20nv', 'tabQuest', 'tabNv', 'actBtn'],
        attrSel: '[data-u="quest"], [data-t="quest"], [data-tab*="quest" i], [data-tab*="nv" i], [data-open*="quest" i], [title*="Chỉ nam nhiệm vụ" i], [title*="Nhiệm vụ" i], [aria-label*="Nhiệm vụ" i]',
        exact: ['nhiem vu', 'nv', 'nhiem vu · pho ban'],
        starts: ['nhiem vu']
      },
      guild: {
        ids: ['guildBtn', 'bangBtn', 'btnBang', 'u20guild', 'u20bang', 'tabGuild', 'tabBang'],
        attrSel: '[data-u="guild"], [data-t="guild"], [data-tab*="guild" i], [data-tab*="bang" i], [data-open*="guild" i], [data-open*="bang" i], [title*="Bang hội" i], [aria-label*="Bang hội" i]',
        exact: ['bang hoi', 'bang'],
        starts: ['bang hoi']
      },
      bag: {
        ids: ['invBtn', 'bagBtn', 'btnInv', 'btnBag', 'u20inv', 'u20bag', 'tabInv', 'tabBag'],
        attrSel: '[data-u="inv"], [data-t="inv"], [data-tab*="inv" i], [data-tab*="bag" i], [data-open*="inv" i], [title*="Hành trang" i], [aria-label*="Hành trang" i]',
        exact: ['hanh trang', 'tui do', 'tui'],
        starts: ['hanh trang', 'tui do']
      }
    };
    var spec = cfgMap[kind];
    if (!spec) return null;
    for (var ii = 0; ii < spec.ids.length; ii++) {
      var q = document.getElementById(spec.ids[ii]);
      if (q && isDomUsable(q) && !q.disabled) return q;
    }
    try {
      var attr = document.querySelectorAll(spec.attrSel);
      for (var ai = 0; ai < attr.length; ai++) {
        if (isDomUsable(attr[ai]) && !attr[ai].disabled) return attr[ai];
      }
    } catch (eAt) {}

    var all = document.querySelectorAll('#u20menu button, #u20bar > *, #u20bar button, #tabs > *, #tabs button, #u20pop button, .u20-pop button, .more-menu button, [data-more-pop] button, button, [role="button"], [role="tab"], a');
    var cap = Math.min(all.length, 380);
    var fallback = null;
    for (var i = 0; i < cap; i++) {
      var el = all[i];
      if (!el || !isDomUsable(el) || el.disabled || el.id === 'vlmAuto' || el.id === 'mswBtn') continue;
      if (el.closest && el.closest('#modeSw, #mswMenu, #chatLines, #u20lines, #logBox, #u20log')) continue;
      var inNavBar = !!(el.closest && el.closest('#u20bar, #tabs, #u20pop, .u20-pop, .more-menu, [data-more-pop]'));
      var t = cleanUiLabel((el.textContent || '') + ' ' + (el.getAttribute('title') || '') + ' ' + (el.getAttribute('aria-label') || ''));
      if (!t || t.length > 36) continue;
      for (var ei = 0; ei < spec.exact.length; ei++) {
        if (t === spec.exact[ei]) {
          if (inNavBar || spec.exact[ei].length >= 4) return el;
          if (!fallback) fallback = el;
        }
      }
      if (!fallback) {
        for (var si = 0; si < spec.starts.length; si++) {
          if (t.indexOf(spec.starts[si]) === 0) { fallback = el; break; }
        }
      }
    }
    return fallback;
  }

  function findMoreNavButton() {
    var ids = ['u20more', 'moreBtn', 'btnMore', 'tabMore'];
    for (var i = 0; i < ids.length; i++) {
      var b = document.getElementById(ids[i]);
      if (b && isDomUsable(b) && !b.disabled) return b;
    }
    var navs = document.querySelectorAll('#u20bar button, #tabs button, #u20bar > *, #tabs > *');
    for (var j = 0; j < navs.length; j++) {
      var el = navs[j];
      if (!el || !isDomUsable(el) || el.disabled) continue;
      var raw = String(el.textContent || '').trim();
      var t = cleanUiLabel(raw);
      if (t === 'them' || t === 'khac' || raw === '...' || raw === '⋯' || raw === '•••') return el;
    }
    return null;
  }

  async function closeStaleModalIfNeeded() {
    try {
      var md = document.getElementById('modal');
      if (!md || md.classList.contains('hidden')) {
        A.staleModalSince = 0;
        return false;
      }
      if (isModalLocked() || isAuthOrProtectedModalOpen()) {
        A.staleModalSince = 0;
        return false;
      }
      if (window.__vlmStealth && (window.__vlmStealth.count | 0) > 0) {
        A.staleModalSince = 0;
        return false;
      }
      if (isUserControlling(10000)) {
        A.staleModalSince = 0;
        return false;
      }
      var now = Date.now();
      if (!A.staleModalSince) {
        A.staleModalSince = now;
        return false;
      }
      if (now - A.staleModalSince >= 12000) {
        A.staleModalSince = 0;
        await closeModalCleanly(md);
        if (ready('stale_modal_note', 60000)) {
          note('[Auto] Tu dong hop thoai ton dong tren tab de tiep tuc quet');
        }
        return true;
      }
    } catch (eSm) {}
    return false;
  }

  var IDLE_COLLAPSE_MS = 45000;

  async function autoCollapseUiIfIdle() {
    try {
      if (!A.cfg.on) return false;
      var nowCol = Date.now();
      if (window.__isUserTouching || A._jsPointerActive ||
          (nowCol - (A.userAt || 0)) < IDLE_COLLAPSE_MS ||
          (nowCol - (A.touchK || 0)) < IDLE_COLLAPSE_MS) return false;
      var actEl = document.activeElement;
      if (actEl && (actEl.tagName === 'INPUT' || actEl.tagName === 'TEXTAREA' || actEl.isContentEditable)) return false;
      if (isModalLocked()) return false;
      if (isAuthOrProtectedModalOpen()) return false;
      if (window.__vlmStealth && (window.__vlmStealth.count | 0) > 0) return false;

      var didAny = false;
      var md = document.getElementById('modal');
      var pwdEl = document.querySelector('input[type=password]');
      if (pwdEl && isDomUsable(pwdEl)) return false;
      if (md && !md.classList.contains('hidden')) {
        var mdNa = noAccent(md.textContent || '').replace(/\s+/g, ' ').trim();
        if (mdNa.indexOf('dang nhap') >= 0 || mdNa.indexOf('mat khau') >= 0 || mdNa.indexOf('dang ky') >= 0 || mdNa.indexOf('chon nhan vat') >= 0 || mdNa.indexOf('otp') >= 0 || mdNa.indexOf('ma bao ve') >= 0) return false;
        await closeModalCleanly(md);
        didAny = true;
      }

      var dropIds = ['mswMenu', 'u20pop', 'u20zl'];
      for (var di = 0; di < dropIds.length; di++) {
        var de = document.getElementById(dropIds[di]);
        if (de && !de.classList.contains('hidden')) {
          try { de.classList.add('hidden'); } catch (eD) {}
          didAny = true;
        }
      }

      var isU20 = !!(document.body && document.body.classList.contains('u20'));
      if (isU20) {
        if (document.body.classList.contains('u20win')) {
          var wx = document.getElementById('u20wx');
          if (wx) { try { wx.click(); didAny = true; } catch (eWx) {} }
        }
        if (document.body.classList.contains('u2bagon')) {
          var bwx = document.getElementById('u2bwx');
          if (bwx) { try { bwx.click(); didAny = true; } catch (eBwx) {} }
        }
        if (document.body.classList.contains('u2rxw')) {
          var rwx = document.getElementById('u2rwx');
          if (rwx) { try { rwx.click(); didAny = true; } catch (eRwx) {} }
        }
      } else {
        var hasCompact = !!(document.body && document.body.classList.contains('compact'));
        if (!hasCompact) {
          var cBtn = document.getElementById('compactBtn');
          if (cBtn && !cBtn.disabled) {
            try { cBtn.click(); didAny = true; } catch (eCb) {}
          }
        }
      }
      return didAny;
    } catch (eCol) {}
    return false;
  }
  var canRunHiddenConsumable = function () {
    if (!A.cfg.on) return false;
    if (Date.now() - A.userAt <= 2500) return false;
    if (isModalLocked()) return false;
    if (isAuthOrProtectedModalOpen()) return false;
    var md = document.getElementById('modal');
    if (md && !md.classList.contains('hidden')) return false;
    return true;
  };

  function getCloudSafeDomTiming() {
    var base = getDeviceProfileTiming();
    if (base.mode === 'cloud_phone') {
      return Object.assign({}, base, {
        apiActionMs: 6000,
        modalOpenWaitMs: 3800,
        modalLockWaitMs: 6500,
        subTabWaitMs: 2600,
        postBuyWaitMs: 6500,
        popupWaitMs: 1100,
        bagReadyWaitMs: 2600,
        domClickStepMs: 260
      });
    }
    if (base.mode === 'emulator') {
      return Object.assign({}, base, {
        apiActionMs: 5200,
        modalOpenWaitMs: 3200,
        modalLockWaitMs: 5500,
        subTabWaitMs: 2200,
        postBuyWaitMs: 5500,
        popupWaitMs: 900,
        bagReadyWaitMs: 2200,
        domClickStepMs: 220
      });
    }
    return Object.assign({}, base, {
      apiActionMs: 3500,
      modalOpenWaitMs: 2200,
      modalLockWaitMs: 4000,
      subTabWaitMs: 1600,
      postBuyWaitMs: 4800,
      popupWaitMs: 520,
      bagReadyWaitMs: 1600,
      domClickStepMs: 140
    });
  }

  async function ensureHiddenModalReady(maxWaitMs) {
    if (!A.cfg.on) return false;
    if (Date.now() - A.userAt <= 2500) return false;
    if (isAuthOrProtectedModalOpen()) return false;
    if (isModalLocked()) {
      await waitModalLockFree(maxWaitMs || getCloudSafeDomTiming().modalLockWaitMs);
    }
    return canRunHiddenConsumable();
  }

  function getUiScaleMetrics() {
    var vw = window.innerWidth || (document.documentElement && document.documentElement.clientWidth) || 360;
    var vh = window.innerHeight || (document.documentElement && document.documentElement.clientHeight) || 640;
    var compact = (vw <= 350 || vh <= 370);
    var ultraCompact = (vw <= 235 || vh <= 290);
    return {
      vw: vw,
      vh: vh,
      compact: compact,
      ultraCompact: ultraCompact,
      minBtnW: 1,
      minBtnH: 1,
      minSlot: 4,
      maxSlot: 180,
      minBagW: 16,
      minBagH: 16,
      minBarW: 6
    };
  }

  function getDeviceProfileTiming() {
    var mode = 'mobile_tablet';
    try {
      var raw = String(window.__deviceOptProfile || '').toLowerCase().trim();
      if (raw === 'cloud_phone' || raw === 'emulator' || raw === 'mobile_tablet') {
        mode = raw;
      } else if (window.__isEmulatorEnv) {
        mode = 'emulator';
      }
    } catch (eDev) {}
    if (mode === 'cloud_phone') {
      return { mode: 'cloud_phone', pbFirstProbeMs: 15000, pbSecondProbeMs: 34000, pbSoftSkipMaxMs: 50000, pbModalPollMs: 2800, pbProbeCoolMs: 18000, stIdleMs: 75000, pldIdleMs: 18000, tickGapMs: 5500 };
    }
    if (mode === 'emulator') {
      return { mode: 'emulator', pbFirstProbeMs: 14000, pbSecondProbeMs: 32000, pbSoftSkipMaxMs: 48000, pbModalPollMs: 2200, pbProbeCoolMs: 18000, stIdleMs: 70000, pldIdleMs: 18000, tickGapMs: 5500 };
    }
    return { mode: 'mobile_tablet', pbFirstProbeMs: 12000, pbSecondProbeMs: 28000, pbSoftSkipMaxMs: 42000, pbModalPollMs: 1600, pbProbeCoolMs: 16000, stIdleMs: 60000, pldIdleMs: 15000, tickGapMs: 4500 };
  }

  function ensureStealthCss() {
    try {
      var id = '__vlm_stealth_css';
      var st = document.getElementById(id);
      if (st && st.dataset && st.dataset.ver === '5') return;
      if (!st) {
        st = document.createElement('style');
        st.id = id;
        (document.head || document.documentElement).appendChild(st);
      }
      if (st.dataset) st.dataset.ver = '5';
      var sel = [
        '#modal', '#cModal', '#cfModal', '#confirmModal', '#itemModal', '#detailModal',
        '#popup', '.popup', '.modal', '[role="dialog"]', '[aria-modal="true"]',
        '.confirm', '[data-confirm]', '.modal-backdrop', '.modal-overlay', '.backdrop', '.overlay',
        '.swal2-container', '.sheet', '.drawer',
        '#mswMenu', '#u20zl', '#u20pop', '.u20-pop', '.u20-more', '.more-menu', '[data-more-pop]',
        '#panel', '#u2bagw', '#u2rxw', '#u20wh', '#u2bwh', '#u2rwh',
        'body.__vlm-was-compact #tabs',
        '#t-log', '#t-char', '#t-skill', '#t-forge', '#t-more',
        '#t-inv', '#t-bag', '#t-tui', '#p-inv', '#p-bag', '#p-tui',
        '#tab-inv', '#tab-bag', '#tab-tui', '#invTab', '#bagTab', '#tuiTab',
        '#invPane', '#bagPane', '#tuiPane', '#invPanel', '#bagPanel',
        '#u20inv', '#u20bagPane', '#u20tui', '#u20sheet', '#u20drawer', '#u20panel',
        '#t-quest', '#p-quest', '#questPane', '#questTab', '#nvPane',
        '#t-guild', '#t-bang', '#p-guild', '#p-bang', '#guildPane', '#bangPane', '#u20guildPane',
        '[data-vlm-stealth-hide="1"]'
      ];
      var p1 = [], p2 = [];
      for (var i = 0; i < sel.length; i++) {
        p1.push('html.__vlm-stealth ' + sel[i]);
        p1.push('html.__vlm-stealth ' + sel[i] + ' *');
        p2.push('html.__vlm-stealth ' + sel[i]);
      }
      st.textContent =
        p1.join(', ') + ' { ' +
        '  pointer-events: none !important; ' +
        '  transition: none !important; ' +
        '  animation: none !important; ' +
        '} ' +
        p2.join(', ') + ' { ' +
        '  opacity: 0.001 !important; ' +
        '  z-index: -9999 !important; ' +
        '  position: fixed !important; ' +
        '  left: -99999px !important; ' +
        '  top: -99999px !important; ' +
        '}';
    } catch (e) {}
  }

  function stealthObj() {
    if (!window.__vlmStealth || !window.__vlmStealth.hideNode) {
      var prevCount = (window.__vlmStealth && window.__vlmStealth.count) ? (window.__vlmStealth.count | 0) : 0;
      var isStealthCandidatePanel = function (el) {
        if (!el || el.nodeType !== 1 || el === document.body || el === document.documentElement) return false;
        if (el.id === 'vlmAuto' || el.id === 'mswBtn' || el.id === 'modeSw' || el.id === 'tabs' || el.id === 'u20bar') return false;
        if (el.closest && el.closest('#tabs, #u20bar, #modeSw, #chatLines, #u20lines, #logBox, #u20log')) return false;
        if (el.querySelector && el.querySelector('canvas, #tabs, #u20bar')) return false;
        var cls = String(el.className || '').toLowerCase();
        var eid = String(el.id || '').toLowerCase();
        if (cls.indexOf('modal') >= 0 || cls.indexOf('popup') >= 0 || cls.indexOf('dialog') >= 0 ||
            cls.indexOf('drawer') >= 0 || cls.indexOf('sheet') >= 0 || cls.indexOf('confirm') >= 0 ||
            cls.indexOf('overlay') >= 0 || cls.indexOf('backdrop') >= 0 ||
            eid.indexOf('modal') >= 0 || eid.indexOf('inv') >= 0 || eid.indexOf('bag') >= 0 ||
            eid.indexOf('quest') >= 0 || eid.indexOf('guild') >= 0 || eid.indexOf('bang') >= 0) {
          return true;
        }
        var tx = '';
        try { tx = noAccent(el.textContent || ''); } catch (eTx) {}
        if (tx.length >= 10 && tx.length <= 2600) {
          if (tx.indexOf('dung 1') >= 0 || tx.indexOf('dung het') >= 0 || tx.indexOf('mo rong') >= 0 ||
              tx.indexOf('ng.luong') >= 0 || tx.indexOf('knb khoa') >= 0 || tx.indexOf('tin vat thien bao kho') >= 0 ||
              tx.indexOf('cua hang') >= 0 || tx.indexOf('huy theo doi') >= 0 || tx.indexOf('que hoa tuu') >= 0) {
            return true;
          }
        }
        try {
          var cs = window.getComputedStyle ? window.getComputedStyle(el) : null;
          if (cs && (cs.position === 'fixed' || cs.position === 'absolute') && (Number(cs.zIndex) || 0) >= 20) {
            var r = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
            if (r && r.width >= 90 && r.height >= 60) return true;
          }
        } catch (eCs) {}
        return false;
      };

      var obj = {
        count: prevCount,
        tagged: [],
        obs: null,
        hideNode: function (el) {
          if (!el || el.nodeType !== 1 || el === document.body || el === document.documentElement) return;
          if (el.querySelector && el.querySelector('canvas, #tabs, #u20bar')) return;
          try {
            if (el.getAttribute('data-vlm-stealth-hide') !== '1') {
              el.setAttribute('data-vlm-stealth-hide', '1');
              this.tagged.push(el);
            }
          } catch (eHn) {}
        },
        startObserver: function () {
          if (this.obs || !window.MutationObserver || !document.body) return;
          var self = this;
          try {
            this.obs = new MutationObserver(function (muts) {
              if (!self.count) return;
              for (var i = 0; i < muts.length; i++) {
                var m = muts[i];
                if (m.type === 'childList' && m.addedNodes) {
                  for (var j = 0; j < m.addedNodes.length; j++) {
                    var nd = m.addedNodes[j];
                    if (isStealthCandidatePanel(nd)) self.hideNode(nd);
                  }
                } else if (m.type === 'attributes' && m.target) {
                  if (isStealthCandidatePanel(m.target)) self.hideNode(m.target);
                }
              }
            });
            this.obs.observe(document.body, {
              childList: true,
              subtree: true,
              attributes: true,
              attributeFilter: ['class', 'style', 'hidden']
            });
          } catch (eObs) {}
        },
        stopObserver: function () {
          if (this.obs) {
            try { this.obs.disconnect(); } catch (eDis) {}
            this.obs = null;
          }
        },
        clearTagged: function () {
          var arr = this.tagged || [];
          this.tagged = [];
          for (var i = 0; i < arr.length; i++) {
            try { if (arr[i]) arr[i].removeAttribute('data-vlm-stealth-hide'); } catch (eRm) {}
          }
          try {
            var leftover = document.querySelectorAll('[data-vlm-stealth-hide="1"]');
            for (var k = 0; k < leftover.length; k++) leftover[k].removeAttribute('data-vlm-stealth-hide');
          } catch (eRm2) {}
        },
        enter: function () {
          ensureStealthCss();
          var wasZero = ((this.count | 0) === 0);
          this.count = (this.count | 0) + 1;
          try { document.documentElement.classList.add('__vlm-stealth'); } catch (e) {}
          if (wasZero) {
            try {
              if (document.body && document.body.classList.contains('compact')) {
                this.restoreCompact = true;
                document.body.classList.add('__vlm-was-compact');
                document.body.classList.remove('compact');
              } else {
                this.restoreCompact = false;
              }
            } catch (eCp0) {}
          }
          this.startObserver();
        },
        leave: function () {
          this.count = Math.max(0, (this.count | 0) - 1);
          if (this.count === 0) {
            var self = this;
            self.stopObserver();
            setTimeout(function () {
              if (window.__vlmStealth && window.__vlmStealth.count === 0) {
                try {
                  if (self.restoreCompact && document.body) {
                    document.body.classList.add('compact');
                    document.body.classList.remove('__vlm-was-compact');
                    self.restoreCompact = false;
                  }
                } catch (eCp1) {}
                self.clearTagged();
                try { document.documentElement.classList.remove('__vlm-stealth'); } catch (e) {}
              }
            }, 150);
          }
        }
      };
      window.__vlmStealth = obj;
    }
    return window.__vlmStealth;
  }

  function isModalLocked() {
    return (window.__vlmModalLockUntil || 0) > Date.now();
  }

  async function waitModalLockFree(maxWaitMs) {
    var deadline = Date.now() + (maxWaitMs || 8000);
    while (isModalLocked() && Date.now() < deadline) {
      await sleep(140);
    }
    return !isModalLocked();
  }

  function lockModal(ms) {
    window.__vlmModalLockUntil = Date.now() + (ms || 15000);
  }

  function unlockModal() {
    window.__vlmModalLockUntil = 0;
  }

  async function closeModalCleanly(md) {
    try {
      if (md && !md.classList.contains('hidden')) {
        var x = document.getElementById('mClose');
        if (x) { try { x.click(); } catch (e) {} }
        var end1 = Date.now() + 350;
        while (!md.classList.contains('hidden') && Date.now() < end1) await sleep(60);
      }
      if (md && !md.classList.contains('hidden')) {
        var mBtns = md.querySelectorAll('.close, [data-close], button, [role="button"]');
        for (var mb = 0; mb < Math.min(mBtns.length, 40); mb++) {
          var cb = mBtns[mb];
          if (!cb || cb.disabled) continue;
          var ct0 = noAccent(cb.textContent || '').replace(/\s+/g, ' ').trim();
          if (ct0 === 'x' || ct0 === '×' || ct0 === 'dong' || ct0 === 'dong lai' || (cb.classList && cb.classList.contains('close'))) {
            try { cb.click(); } catch (eCb) {}
            break;
          }
        }
        var end1b = Date.now() + 250;
        while (!md.classList.contains('hidden') && Date.now() < end1b) await sleep(60);
      }
      if (md && !md.classList.contains('hidden')) {
        try { md.click(); } catch (e) {}
        try { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, which: 27, bubbles: true })); } catch (eEsc) {}
        var end2 = Date.now() + 250;
        while (!md.classList.contains('hidden') && Date.now() < end2) await sleep(60);
      }
      var extras = document.querySelectorAll('#cModal, #cfModal, #confirmModal, #itemModal, #detailModal, .confirm, [data-confirm]');
      for (var ei = 0; ei < extras.length; ei++) {
        var ov = extras[ei];
        if (!ov || (ov.classList && ov.classList.contains('hidden'))) continue;
        var closeBtn = ov.querySelector('#mClose, .close, [data-close], button, [role="button"]');
        if (closeBtn && isVis(closeBtn)) {
          var ct = noAccent(closeBtn.textContent || '');
          if (ct === 'x' || ct === 'dong' || ct === 'dong lai' || ct === 'huy' || ct === 'khong' || (closeBtn.classList && closeBtn.classList.contains('close'))) {
            try { closeBtn.click(); } catch (e2) {}
          }
        }
        try { ov.classList.add('hidden'); } catch (e3) {}
      }
      var strayPops = document.querySelectorAll('#mswMenu, #u20pop, .u20-pop, .u20-more, .more-menu, [data-more-pop]');
      for (var sp = 0; sp < strayPops.length; sp++) {
        try { strayPops[sp].classList.add('hidden'); } catch (e4) {}
      }
    } catch (e) {}
  }

  var modalCuaTa = function (md, moAt, dungBang) {
    return !!md && (A.userAt === moAt || document.documentElement.classList.contains('__vlm-stealth')) &&
      !md.classList.contains('hidden') && dungBang();
  };

  var isVis = function (el) {
    return isDomUsable(el);
  };

  var fillInp = function (inp, valStr) {
    if (!inp) return;
    try { inp.focus(); } catch (e) {}
    try {
      if (inp._valueTracker && typeof inp._valueTracker.setValue === 'function') {
        inp._valueTracker.setValue('');
      }
    } catch (e) {}
    try {
      var desc = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value');
      if (desc && desc.set) desc.set.call(inp, valStr);
      else inp.value = valStr;
    } catch (e) {
      inp.value = valStr;
    }
    try { inp.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) {}
    try { inp.dispatchEvent(new Event('change', { bubbles: true })); } catch (e) {}
    try { inp.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: '0' })); } catch (e) {}
  };

  var prevKey = function () {
    var who = dayWho();
    return 'vlm_auto_prev' + (who ? '_' + who : '');
  };
  var prevGet = function () {
    try { return localStorage.getItem(prevKey()) || localStorage.getItem('vlm_auto_prev'); } catch (e) { return null; }
  };
  var prevSet = function (m) {
    try {
      var k = prevKey();
      if (m) localStorage.setItem(k, m);
      else { localStorage.removeItem(k); localStorage.removeItem('vlm_auto_prev'); }
    } catch (e) {}
  };

  var towerLockKey = function () {
    var who = dayWho();
    return 'vlm_auto_tower_lock' + (who ? '_' + who : '');
  };
  var towerLockGet = function () {
    try {
      return localStorage.getItem(towerLockKey()) === '1' || localStorage.getItem('vlm_auto_tower_lock') === '1';
    } catch (e) { return false; }
  };
  var towerLockSet = function (on) {
    try {
      var k = towerLockKey();
      if (on) {
        localStorage.setItem(k, '1');
        localStorage.setItem('vlm_auto_tower_lock', '1');
      } else {
        localStorage.removeItem(k);
        localStorage.removeItem('vlm_auto_tower_lock');
      }
    } catch (e) {}
  };

  var MODE_VI = { farm: 'Luyện Công', dg: 'Phó Bản', tower: 'Leo Tháp', quest: 'Nhiệm Vụ' };
  var pbXong = function () { return dayGet('pbx') > 0; };
  var pbMuXong = function () { return dayGet('pbmux') > 0; };
  var getPbApiRem = function (I) {
    var out = { hasPos: false, hasZero: false, maxPos: 0, serverConfirmed: false };
    try {
      var truthPb = readServerTruth(I || A.info).pb;
      if (truthPb && truthPb.serverConfirmed) {
        out.serverConfirmed = true;
        if (truthPb.rem > 0) {
          out.hasPos = true;
          out.maxPos = truthPb.rem;
        } else {
          out.hasZero = true;
        }
        return out;
      }
    } catch (ePbT) {}
    if (!I) return out;
    var vals = [I.pbCon, I.dgCon, I.dgLeft, (I.pb ? I.pb.con : null)];
    for (var vi = 0; vi < vals.length; vi++) {
      var v = vals[vi];
      if (typeof v === 'number' && isFinite(v)) {
        if (v > 0) {
          out.hasPos = true;
          if (v > out.maxPos) out.maxPos = v;
        } else {
          out.hasZero = true;
        }
      }
    }
    return out;
  };
  var stXong = function () { return dayGet('stx') > 0; };
  var tbkXong = function () { return dayGet('tbkx2') > 0; };
  var tbkClearXong = function () {
    try {
      var who = dayWho();
      localStorage.removeItem('vlm_auto_' + (who ? who + '_' : '') + 'tbkx');
      localStorage.removeItem('vlm_auto_tbkx');
      localStorage.removeItem('vlm_auto_' + (who ? who + '_' : '') + 'tbkx2');
      localStorage.removeItem('vlm_auto_tbkx2');
    } catch (e) {}
  };

  async function api(act, arg, ms) {
    var runOne = async function () {
      arg = arg || {};
      ms = ms || 45000;
      var waitOldEnd = Date.now() + 5000;
      while (document.getElementById('vlmAuto') && Date.now() < waitOldEnd) {
        await sleep(90);
      }
      var md = document.getElementById('modal');
      var guardStealth = (act !== 'info' && act !== 'cheDo' && !isModalLocked() && (!md || md.classList.contains('hidden')));
      if (guardStealth) stealthObj().enter();
      var b = document.createElement('button');
      b.id = 'vlmAuto';
      b.type = 'button';
      b.style.display = 'none';
      b.dataset.act = act;
      b.dataset.arg = JSON.stringify(arg);
      (document.body || document.documentElement).appendChild(b);
      try {
        b.click();
        var end = Date.now() + ms;
        while (!b.dataset.xong && Date.now() < end) await sleep(120);
        if (!b.dataset.xong) return { ok: false, why: 'hết giờ' };
        if (act !== 'info') A.infoFetchedAt = 0;
        try { return JSON.parse(b.dataset.kq || '{}'); } catch (e) { return { ok: false, why: 'kết quả lạ' }; }
      } finally {
        try { b.remove(); } catch (e) {}
        if (guardStealth) {
          await closeModalCleanly(md);
          stealthObj().leave();
        }
      }
    };
    var prev = window.__vlmApiQueue || Promise.resolve();
    var next = prev.then(runOne, runOne);
    window.__vlmApiQueue = next.then(function () {}, function () {});
    return next;
  }

  function readDomModeFallback() {
    try {
      var mBtn = document.getElementById('mswBtn');
      var txt = mBtn ? noAccent(mBtn.textContent || '') : '';
      if (!txt) {
        var btns = document.querySelectorAll('button, [role="button"], .btn');
        var cap = Math.min(btns.length, 160);
        for (var i = 0; i < cap; i++) {
          var bt = noAccent(btns[i].textContent || '');
          if (bt.indexOf('che do:') === 0 || bt.indexOf('che do ') === 0) { txt = bt; break; }
        }
      }
      if (txt.indexOf('nhiem vu') >= 0 || txt.indexOf('da tau') >= 0) return 'quest';
      if (txt.indexOf('pho ban') >= 0) return 'dg';
      if (txt.indexOf('thien bao kho') >= 0 || txt.indexOf('bao kho') >= 0) return 'tbk';
      if (txt.indexOf('leo thap') >= 0) return 'tower';
      if (txt.indexOf('luyen cong') >= 0) return 'farm';
    } catch (eM) {}
    return '';
  }

  function isInWbNow() {
    try {
      var h5 = window.H5;
      if (h5 && h5.st && h5.st.run && h5.st.run.mode === 'wb') return true;
      var gR = h5Get('R');
      if (gR && gR.dg && gR.dg.kind === 'wb') return true;
      if (A.st && (A.st.noi === 'bosstuan' || A.st.lt === 'bosstuan')) return true;
      var stg = document.getElementById('stageLbl');
      if (stg && noAccent(stg.textContent || '').indexOf('boss tuan') >= 0) return true;
    } catch (eWbNow) {}
    return false;
  }

  async function bossTuanAction(I) {
    if (!A.cfg.wb) return;
    if (A.cfg.thapNeDon && !isTowerDailyDoneForRun(I)) return;
    var truth = readServerTruth(I);
    if (truth.lvl > 0 && truth.lvl < 20 && truth.reborn === 0) return;
    if (truth.wb.done) {
      A.wbFailCount = 0;
      return;
    }
    if (isInWbNow() || I.dg || I.tower || I.sat || I.dead || isInTowerNow() || isInTbkNow()) return;

    var openWbTabInDom = async function () {
      var md = document.getElementById('modal');
      var actBtn = document.getElementById('actBtn');
      if (!md || !md.classList.contains('hidden') || !actBtn || actBtn.disabled) return null;
      if (isModalLocked()) return null;
      lockModal(15000);
      stealthObj().enter();
      try {
        actBtn.click();
        var t0 = Date.now();
        while (md.classList.contains('hidden') && Date.now() - t0 < 2400) await sleep(80);
        if (md.classList.contains('hidden')) return null;
        var wbTab = md.querySelector('#actTabs [data-a="wb"]') || document.querySelector('#actTabs [data-a="wb"]');
        if (wbTab && !wbTab.classList.contains('on')) {
          wbTab.click();
          await sleep(220);
        }
        return {
          md: md,
          go: document.getElementById('wbGo'),
          claim: document.getElementById('wbClaim'),
          close: async function () {
            await closeModalCleanly(md);
            stealthObj().leave();
            unlockModal();
          }
        };
      } catch (eDomWb) {
        try { await closeModalCleanly(md); } catch (eClWb) {}
        stealthObj().leave();
        unlockModal();
        return null;
      }
    };

    // 1. Uu tien nhan ruong ngay neu da dat hang S hoac da danh het 3/3 luot
    if (truth.wb.canClaim) {
      if (!ready('wb_claim', 12000)) return;
      var claimedOk = false;
      var claimVia = '';
      if (window.H5 && typeof window.H5.cmd === 'function') {
        try {
          await window.H5.cmd('wb.claim');
          claimedOk = true;
          claimVia = 'H5';
        } catch (eWbCl) {}
      }
      if (!claimedOk) {
        var uiCl = await openWbTabInDom();
        if (uiCl) {
          try {
            if (uiCl.claim && !uiCl.claim.disabled) {
              uiCl.claim.click();
              await sleep(600);
              claimedOk = true;
              claimVia = 'DOM';
            }
          } finally {
            await uiCl.close();
          }
        }
      }
      if (claimedOk) {
        A.wbFailCount = 0;
        A.pendingTick = true;
        note('[BossTuan] Da nhan Ruong Boss Tuan hang ' + (truth.wb.rank || '?') + (truth.wb.reachedS ? ' (dat hang S -> dung danh them)' : ' (het 3/3 luot)') + ' [' + claimVia + ']');
      }
      return;
    }

    // 2. Chua dat hang S va con luot -> Vao khieu chien Boss Tuan (75 giay/luot)
    if (truth.wb.canFight) {
      if (!ready('wb_enter', 20000)) return;
      var entered = false;
      if (window.H5 && typeof window.H5.cmd === 'function') {
        try {
          await window.H5.cmd('mode.start', { m: 'wb' });
          var wEnd = Date.now() + 2600;
          while (Date.now() < wEnd) {
            if (isInWbNow()) { entered = true; break; }
            await sleep(120);
          }
        } catch (eWbStart) {}
      }
      if (!entered && !isInWbNow()) {
        var uiGo = await openWbTabInDom();
        if (uiGo) {
          try {
            if (uiGo.go && !uiGo.go.disabled) {
              uiGo.go.click();
              var wEnd2 = Date.now() + 2400;
              while (Date.now() < wEnd2) {
                if (isInWbNow()) { entered = true; break; }
                await sleep(120);
              }
            }
          } finally {
            await uiGo.close();
          }
        }
      }
      if (entered || isInWbNow()) {
        A.wbFailCount = 0;
        ensureGameAutoOn(false);
        note('[BossTuan] Khiêu chiến lượt ' + (truth.wb.tries + 1) + '/' + truth.wb.maxTries + (truth.wb.rank ? (' (hiện hạng ' + truth.wb.rank + ', mục tiêu hạng S)') : ' (mục tiêu hạng S)'));
      } else {
        A.wbFailCount = (A.wbFailCount | 0) + 1;
        if (A.wbFailCount >= 3) {
          A.wbFailCount = 0;
          A.cool.wb_skip = Date.now() + 5 * 60000;
          note('[BossTuan] Tam hoan 5p do chua vao duoc Boss Tuan sau 3 lan thu');
        }
      }
    }
  }

  function buildFallbackInfoFromState() {
    var domMode = readDomModeFallback();
    var st = (A.st && Date.now() - A.stT < 30000) ? A.st : {};
    var curMode = st.mode || domMode || (A.info && A.info.mode) || 'farm';
    var lvl = (typeof st.lvl === 'number' && st.lvl > 0) ? st.lvl : ((A.info && A.info.lvl) || 100);
    var dtObj = (st.dt && typeof st.dt === 'object') ? st.dt : ((A.info && A.info.dt) || { today: 0, max: 200, con: 200, du: false });
    var inWb = isInWbNow();
    return {
      ok: true,
      _fallback: true,
      lvl: lvl,
      mode: curMode,
      dt: dtObj,
      ldt: (typeof st.ldt === 'number') ? st.ldt : ((A.info && A.info.ldt) || 0),
      lb: (typeof st.lb === 'number') ? st.lb : ((A.info && A.info.lb) || 0),
      wb: inWb,
      dg: !!(st.dg || st.noi === 'phoban' || st.noi === 'bosstuan' || inWb),
      tower: !!(st.tower || st.noi === 'thap' || isInTowerNow()),
      sat: !!(st.sat || st.noi === 'satthu'),
      dead: !!(st.dead || st.trongThuong)
    };
  }

  async function info() {
    var i = await api('info', {}, 6500);
    if (i && i.ok) {
      A.infoFailStreak = 0;
      if (!i.mode) {
        var dm = readDomModeFallback();
        if (dm) i.mode = dm;
      }
      A.info = i;
      A.infoFetchedAt = Date.now();
      return i;
    }
    A.infoFailStreak = (A.infoFailStreak | 0) + 1;
    var fb = buildFallbackInfoFromState();
    A.info = fb;
    A.infoFetchedAt = 0;
    return fb;
  }

  async function getCachedInfo(maxAgeMs) {
    if (A.info && !A.info._fallback && (Date.now() - (A.infoFetchedAt || 0)) <= (maxAgeMs || 1800)) {
      return A.info;
    }
    return await info();
  }

  async function troThu(I) {
    if (!I || I._fallback) return;
    var postTowerWanted = isPostTowerStActiveNow(I);
    if (A.cfg.thapNeDon && !isTowerDailyDoneForRun(I)) return;
    var dt = I.dt || {};
    var dtMax = (dt.max | 0) > 0 ? (dt.max | 0) : 200;
    var dtDoneNow = !!(readServerTruth(I).dt.done);
    var dtStallNow = !!((A.dtLastProgressAt > 0 && (Date.now() - A.dtLastProgressAt > 30 * 60000)) || (A.cool.dt_stall_skip && Date.now() < A.cool.dt_stall_skip));
    var dtPendingNow = !!(!A.cfg.thapNeDon && A.cfg.dt && (I.lvl | 0) >= 20 && !dtDoneNow && !dtStallNow);
    var stDailyCap = (A.cfg.stUseMax | 0);
    var stDailyQuotaHit = (stDailyCap > 0 && dayGet('stDailyUsed') >= stDailyCap);
    var wantDt = (!A.cfg.thapNeDon && !!A.cfg.dt);
    var wantSt = !!((!A.cfg.thapNeDon && A.cfg.st && !stDailyQuotaHit && !dtPendingNow) || postTowerWanted);
    var needTurnOn = (wantDt && (!dt.auto || !I.autoLdt)) || (wantSt && !I.autoSt);
    var needTurnOff = (!wantDt && !!dt.auto) || (!wantSt && !!I.autoSt);
    var stFlipped = (typeof A.ttLastStState === 'boolean' && A.ttLastStState !== wantSt);
    var ttCoolMs = (needTurnOff || stFlipped) ? 3000 : (needTurnOn ? 12000 : 60000);
    if ((!needTurnOn && !needTurnOff) || !ready('tt', ttCoolMs)) return;
    var r = await api('troThu', { dt: wantDt, ldt: wantDt, st: wantSt });
    if (r && r.ok) {
      A.ttLastStState = wantSt;
      if (r.bat && r.bat.length) {
        var ten = { dt: 'Dã Tẩu tự trả / nhận', ldt: 'tự dùng Lệnh Bài Dã Tẩu', st: 'tự gọi Sát Thủ' };
        var ds = [];
        for (var i = 0; i < r.bat.length; i++) if (ten[r.bat[i]]) ds.push(ten[r.bat[i]]);
        if (ds.length) note('bật Trợ thủ: ' + ds.join(', '));
      } else if (needTurnOff) {
        var tat = [];
        if (!wantDt && dt.auto) tat.push('Dã Tẩu');
        if (!wantSt && I.autoSt) tat.push('Sát Thủ');
        if (tat.length) note('tắt Trợ thủ: ' + tat.join(', '));
      }
    }
  }

  async function khan(I) {
    if (!A.cfg.khan || !I || I._fallback) return;
    if (I.khan) { dayAdd('khanDone', 1); return; }
    if (dayGet('khanDone') > 0) return;
    if (I.dg || I.tower || I.sat || I.dead || !ranh() || !ready('khan', 90000)) return;
    var r = await api('khan', {}, 60000);
    if (r && r.ok && r.xong) {
      var I2 = await info();
      if (I2 && I2.khan) {
        dayAdd('khanDone', 1);
        note('khấn tượng: +20% kinh nghiệm 8 giờ (xong hôm nay)');
      }
    }
  }

  var BUFF_SCAN_MAX_MS = 15 * 60000;
  var BUFF_RENEW_LEAD_MS = 15000; // Căn trước 15 giây khi vật phẩm tiêu hao sắp hết

  function classifyBuffKind(rawMeta, allowShortApiTokens) {
    var n = noAccent(rawMeta || '');
    if (!n) return null;
    if (n.indexOf('tien thao lo dac biet') >= 0 ||
        n.indexOf('tien_thao_lo_dac_biet') >= 0 ||
        (n.indexOf('tien thao') >= 0 && n.indexOf('dac biet') >= 0) ||
        /(?:^|[^a-z0-9])(ttsp|tt2|ttdb|tt_db)(?:$|[^a-z0-9])/.test(n)) {
      return 'tt2';
    }
    if (n.indexOf('tien thao lo') >= 0 ||
        n.indexOf('tien_thao') >= 0 ||
        /(?:^|[^a-z0-9])ttl(?:$|[^a-z0-9])/.test(n) ||
        (allowShortApiTokens && /(?:^|[^a-z0-9])tt(?:$|[^a-z0-9])/.test(n))) {
      return 'ttl';
    }
    if (n.indexOf('que hoa tuu') >= 0 ||
        n.indexOf('que hoa') >= 0 ||
        n.indexOf('quehoa') >= 0 ||
        n.indexOf('que_hoa') >= 0 ||
        /(?:^|[^a-z0-9])(qht|qhtuu)(?:$|[^a-z0-9])/.test(n) ||
        (allowShortApiTokens && /(?:^|[^a-z0-9])tuu(?:$|[^a-z0-9])/.test(n))) {
      return 'qht';
    }
    return null;
  }

  function isBuffTimerExpired(txt) {
    var t = noAccent(txt || '');
    if (!t) return false;
    return /^(0+(:0+)+|0+\s*[smhdpg]|het|expired|n\/a)$/.test(t);
  }

  // Phân tích thời gian còn lại của buff trên HUD (hỗ trợ cả màn hình ngang/dọc: 4m, 7h, 18h, 1h30m, 04:32, 45s, 12p, 1g20p)
  function parseBuffDurationMs(txt) {
    var t = noAccent(txt || '');
    if (!t || isBuffTimerExpired(t)) return 0;

    // Dạng HH:MM:SS hoặc MM:SS
    var col = /(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(t);
    if (col) {
      if (col[3] !== undefined) {
        return ((Number(col[1]) * 3600) + (Number(col[2]) * 60) + Number(col[3])) * 1000;
      }
      return ((Number(col[1]) * 60) + Number(col[2])) * 1000;
    }

    // Dạng đơn vị: d/ngay, h/g/gio, m/p/phut, s/giay (ví dụ: 4m, 7h, 18h, 1h30m, 45s)
    var totalMs = 0;
    var matched = false;
    var re = /(\d+)\s*(ngay|d|gio|h|g|phut|m|p|giay|s)(?![a-z])/g;
    var m;
    while ((m = re.exec(t)) !== null) {
      var val = Number(m[1]);
      var unit = m[2];
      if (!isFinite(val)) continue;
      matched = true;
      if (unit === 'd' || unit === 'ngay') totalMs += val * 86400000;
      else if (unit === 'h' || unit === 'g' || unit === 'gio') totalMs += val * 3600000;
      else if (unit === 'm' || unit === 'p' || unit === 'phut') totalMs += val * 60000;
      else if (unit === 's' || unit === 'giay') totalMs += val * 1000;
    }
    if (matched) return totalMs;
    return -1; // Đang bật nhưng không ghi rõ thời gian
  }

  function apiValToMs(v, isMsField) {
    var n = Number(v);
    if (!isFinite(n) || n <= 0) return 0;
    if (isMsField) return n;
    // Nếu lớn hơn 7 ngày tính theo giây (> 604800) thì coi là milliseconds
    return n > 604800 ? n : (n * 1000);
  }

  function extractNodeMeta(el) {
    if (!el) return '';
    var parts = [];
    var pushSafe = function (val) {
      if (!val) return;
      var s = String(val).trim();
      if (!s || s.indexOf('data:') === 0 || s.length > 180) return;
      parts.push(s);
    };
    try {
      pushSafe(el.id);
      if (typeof el.className === 'string') pushSafe(el.className);
      var attrs = [
        'title', 'aria-label', 'alt', 'src', 'data-k', 'data-key', 'data-id',
        'data-buff', 'data-effect', 'data-name', 'data-type', 'data-item',
        'data-tip', 'data-tooltip', 'data-title', 'data-label', 'data-desc'
      ];
      for (var i = 0; i < attrs.length; i++) {
        var v = el.getAttribute ? el.getAttribute(attrs[i]) : null;
        if (v) pushSafe(v);
      }
      var imgs = el.querySelectorAll ? el.querySelectorAll('img') : [];
      var imgCap = Math.min(imgs.length, 4);
      for (var j = 0; j < imgCap; j++) {
        var img = imgs[j];
        pushSafe(img.getAttribute('src'));
        pushSafe(img.getAttribute('alt'));
        pushSafe(img.getAttribute('title'));
        pushSafe(img.getAttribute('data-k'));
        pushSafe(img.getAttribute('data-name'));
        pushSafe(img.getAttribute('data-tip'));
        pushSafe(img.getAttribute('data-tooltip'));
      }
      var rawTxt = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (rawTxt) parts.push(rawTxt.length > 260 ? rawTxt.slice(0, 260) : rawTxt);
    } catch (e) {}
    return parts.join(' ');
  }

  // Tra ve ca trang thai bat/tat lan thoi gian con lai (ms) cua tung vat pham tieu hao
  function scanHudBuffs(I) {
    var found = { ttl: false, tt2: false, qht: false, rem: { ttl: 0, tt2: 0, qht: 0 } };
    var recordBuff = function (kind, ms) {
      if (!kind) return;
      if (ms > 0) {
        found[kind] = true;
        if (ms > found.rem[kind]) found.rem[kind] = ms;
      } else if (ms < 0) {
        found[kind] = true;
        if (found.rem[kind] === 0) found.rem[kind] = 5 * 60000;
      }
    };

    try {
      var checkApiBuffSource = function (src) {
        if (!src || typeof src !== 'object') return;
        if (src.tt > 0) recordBuff('ttl', apiValToMs(src.tt, false));
        if (src.ttl > 0) recordBuff('ttl', apiValToMs(src.ttl, false));
        if (src.tt2 > 0) recordBuff('tt2', apiValToMs(src.tt2, false));
        if (src.ttsp > 0) recordBuff('tt2', apiValToMs(src.ttsp, false));
        if (src.qhtMs > 0) recordBuff('qht', apiValToMs(src.qhtMs, true));
        if (src.qht > 0) recordBuff('qht', apiValToMs(src.qht, false));
        if (src.queHoaTuu > 0) recordBuff('qht', apiValToMs(src.queHoaTuu, false));
        if (src.tuu > 0) recordBuff('qht', apiValToMs(src.tuu, false));
        if (src.buffs && typeof src.buffs === 'object') {
          var entries = Array.isArray(src.buffs) ? src.buffs : Object.keys(src.buffs);
          for (var ei = 0; ei < entries.length; ei++) {
            var entry = Array.isArray(src.buffs) ? entries[ei] : { k: entries[ei], v: src.buffs[entries[ei]] };
            var label = typeof entry === 'string'
              ? entry
              : ((entry && (entry.name || entry.ten || entry.k || entry.key || entry.id || entry.type)) || '');
            var isMs = !!(entry && typeof entry === 'object' && entry.ms !== undefined);
            var rem = (entry && typeof entry === 'object')
              ? (entry.ms !== undefined ? entry.ms : (entry.v !== undefined ? entry.v : (entry.rem !== undefined ? entry.rem : (entry.left !== undefined ? entry.left : (entry.sec !== undefined ? entry.sec : 1)))))
              : 1;
            var ek = classifyBuffKind(label, true);
            if (ek && Number(rem) > 0) recordBuff(ek, apiValToMs(rem, isMs));
          }
        }
      };

      checkApiBuffSource(I);
      if (A.st && Date.now() - A.stT < 90000) checkApiBuffSource(A.st);

      // Quét vùng hiển thị buff phía trên bên trái màn hình (tối ưu cho cả màn hình ngang & dọc, ngay trên Tổ đội)
      var anchorBottom = Math.max(190, Math.min(340, Math.floor((window.innerHeight || 600) * 0.52)));
      var anchorRight = Math.max(260, Math.floor((window.innerWidth || 800) * 0.85));
      try {
        var anchorCands = [document.getElementById('mswBtn'), document.getElementById('modeSw')];
        var smallBtns = document.querySelectorAll('button, div, span, a');
        for (var ai = 0; ai < smallBtns.length; ai++) {
          var ancEl = smallBtns[ai];
          if (!isVis(ancEl)) continue;
          var ancTxt = noAccent(ancEl.textContent || '');
          if (ancTxt.indexOf('che do') === 0 || ancTxt.indexOf('to doi') >= 0) {
            if (ancTxt.length <= 40) anchorCands.push(ancEl);
          }
        }
        for (var ac = 0; ac < anchorCands.length; ac++) {
          var aEl = anchorCands[ac];
          if (!aEl || !isVis(aEl) || !aEl.getBoundingClientRect) continue;
          var ar = aEl.getBoundingClientRect();
          if (ar && ar.top > 0 && ar.top < window.innerHeight * 0.6 && ar.left < anchorRight) {
            anchorBottom = Math.max(anchorBottom, Math.ceil(ar.top) + 40);
          }
        }
      } catch (eAnc) {}

      var seen = [];
      var pushCand = function (el) {
        if (!el || seen.indexOf(el) >= 0) return;
        if (el.closest && el.closest('#modal, #chatLines, #u20lines, #logBox, #u20log, #u20bar')) return;
        if (el.id === 'buffs' || el.id === 'buffBar' || el.id === 'topBuffs') return;
        if (!isVis(el)) return;
        var childImgs = el.querySelectorAll ? el.querySelectorAll('img').length : 0;
        if (childImgs > 1) return;
        var nestedSlots = el.querySelectorAll ? el.querySelectorAll('.buff, .buff-item, .buff-slot, [data-buff], [data-effect]').length : 0;
        if (nestedSlots > 0) return;
        seen.push(el);
      };

      var buffDom = document.querySelectorAll(
        '#buffs > *, #buffBar > *, #topBuffs > *, ' +
        '.buff, .buff-item, .buff-slot, [data-buff], [data-effect]'
      );
      for (var bi = 0; bi < buffDom.length; bi++) pushCand(buffDom[bi]);

      if (seen.length === 0) {
        var topNodes = document.querySelectorAll('div, span, a, img');
        var scanCap = Math.min(topNodes.length, 480);
        for (var ti = 0; ti < scanCap; ti++) {
          var tn = topNodes[ti];
          if (seen.indexOf(tn) >= 0) continue;
          if (!isVis(tn) || !tn.getBoundingClientRect) continue;
          if (tn.closest && tn.closest('#modal, #chatLines, #u20lines, #logBox, #u20log, #u20bar')) continue;
          var rect = tn.getBoundingClientRect();
          if (!rect || rect.bottom <= 0 || rect.top > anchorBottom || rect.left > anchorRight) continue;
          if (rect.width > 160 || rect.height > 160) continue;
          var hasImgOrTitle = !!(tn.tagName === 'IMG' || tn.getAttribute('title') || tn.getAttribute('aria-label') ||
            tn.getAttribute('data-buff') || tn.getAttribute('data-tip') || tn.getAttribute('data-tooltip') ||
            (tn.querySelector && tn.querySelector('img')));
          if (hasImgOrTitle) pushCand(tn);
        }
      }

      for (var si = 0; si < seen.length; si++) {
        var bEl = seen[si];
        var bTxt = (bEl.textContent || '').trim();
        if (isBuffTimerExpired(bTxt)) continue;
        var allowShort = !!(bEl.getAttribute && (bEl.getAttribute('data-buff') || bEl.getAttribute('data-k') || bEl.getAttribute('data-key'))) || !!(bEl.closest && bEl.closest('#buffs, #buffBar, #topBuffs, .buff, .buff-item, .buff-slot'));
        var kind = classifyBuffKind(extractNodeMeta(bEl), allowShort);
        if (kind) {
          var parsedMs = parseBuffDurationMs(bTxt);
          if (parsedMs === 0) continue;
          recordBuff(kind, parsedMs);
        }
      }
    } catch (eScan) {}
    return found;
  }

  function matchConsumableRowText(rtNA, kind) {
    if (!rtNA || rtNA.length > 520) return false;
    if (kind === 'ttl') return rtNA.indexOf('tien thao lo') >= 0 && rtNA.indexOf('dac biet') < 0;
    if (kind === 'tt2') return rtNA.indexOf('tien thao lo dac biet') >= 0 || (rtNA.indexOf('tien thao') >= 0 && rtNA.indexOf('dac biet') >= 0);
    if (kind === 'qht') return rtNA.indexOf('que hoa tuu') >= 0 || rtNA.indexOf('que hoa') >= 0 || rtNA.indexOf('quehoa') >= 0;
    if (kind === 'tbktv') return rtNA.indexOf('tin vat thien bao kho') >= 0 || (rtNA.indexOf('tin vat') >= 0 && rtNA.indexOf('bao kho') >= 0);
    if (kind === 'dhb') return rtNA.indexOf('dai hong bao') >= 0;
    return false;
  }

  function stripCountText(raw) {
    return noAccent(raw || '')
      .replace(/\(\s*\d+\s*(?:\/\s*\d+)?\s*\)/g, ' ')
      .replace(/\[\s*\d+\s*\]/g, ' ')
      .replace(/^[^a-z0-9]+/i, '')
      .replace(/[^a-z0-9]+$/i, '')
      .replace(/\s+\d+(?:\/\d+)?$/, '')
      .replace(/\s+/g, ' ')
      .trim();
  }
  function matchConsumableTabBtn(root, subTabNames) {
    if (!root) return null;
    var tabs = root.querySelectorAll('#invTabs button, #bagTabs button, .bag-tabs button, .subtabs button, [role="tab"], button, a');
    for (var i = 0; i < tabs.length; i++) {
      if (!isVis(tabs[i]) || tabs[i].disabled) continue;
      var t = stripCountText(tabs[i].textContent || '');
      if (subTabNames.indexOf(t) >= 0) return tabs[i];
    }
    return null;
  }

  function cleanUiLabel(raw) {
    return noAccent(String(raw || ''))
      .replace(/\(\s*\d+(?:\s*\/\s*\d+)?\s*\)/g, ' ')
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function isBagPanelText(rawTxt) {
    var raw = String(rawTxt || '');
    var t = cleanUiLabel(raw);
    if (!t) return false;
    var hasMoRong = t.indexOf('mo rong') >= 0;
    var hasSort = t.indexOf('moi nhat') >= 0 || t.indexOf('sap xep') >= 0 || t.indexOf('pham chat') >= 0;
    var hasCur = (t.indexOf('ng luong') >= 0 || t.indexOf('ngan luong') >= 0) &&
                 (t.indexOf('kim ng bao') >= 0 || t.indexOf('knb khoa') >= 0);
    var hasCap = /\b\d{1,3}\s*\/\s*\d{2,3}\b/.test(raw);
    if (hasMoRong && (hasCur || hasCap || hasSort)) return true;
    if (hasCap && hasCur) return true;
    return false;
  }

  function findInlineBagByMoRong() {
    try {
      var btns = document.querySelectorAll('button, [role="button"], a, span, div');
      var cap = Math.min(btns.length, 420);
      var moRongEl = null;
      for (var i = 0; i < cap; i++) {
        var el = btns[i];
        if (!el || !isVis(el) || el.id === 'vlmAuto' || el.id === 'mswBtn') continue;
        if ((el.tagName === 'DIV' || el.tagName === 'SPAN') && el.children && el.children.length > 2) continue;
        if (el.closest && el.closest('#modal, #tabs, #u20bar, #chatLines, #u20lines, #logBox, #u20log')) continue;
        if (cleanUiLabel(el.textContent || '') === 'mo rong') {
          moRongEl = el;
          break;
        }
      }
      if (!moRongEl) return null;
      var cur = moRongEl.parentElement;
      var best = null;
      for (var d = 0; d < 7 && cur && cur !== document.body && cur !== document.documentElement; d++) {
        if (cur.querySelector && cur.querySelector('canvas')) break;
        if (cur.id === 'app' || cur.id === 'root' || cur.id === 'game') break;
        var tx = cur.textContent || '';
        if (isBagPanelText(tx)) {
          best = cur;
        }
        cur = cur.parentElement;
      }
      return best;
    } catch (eMr) {}
    return null;
  }

  function findVisibleBagRootNow() {
    var md = document.getElementById('modal');
    var inlineBag = findInlineBagByMoRong();
    if (inlineBag && isVis(inlineBag)) {
      return { root: inlineBag, md: md, mode: 'tab' };
    }
    if (md && !md.classList.contains('hidden')) {
      var mb = document.getElementById('mBody') || md;
      var rawMb = mb.textContent || '';
      var mt = cleanUiLabel(rawMb);
      if (isBagPanelText(rawMb) || mt.indexOf('hanh trang') >= 0 || mt.indexOf('tui do') >= 0 ||
          (mt.indexOf('vat pham') >= 0 && (mt.indexOf('trang bi') >= 0 || mt.indexOf('que hoa') >= 0 || mt.indexOf('tien thao') >= 0))) {
        return { root: mb, md: md, mode: 'modal' };
      }
    }
    var paneIds = [
      't-inv', 't-bag', 't-tui', 'p-inv', 'p-bag', 'p-tui',
      'tab-inv', 'tab-bag', 'tab-tui', 'invTab', 'bagTab', 'tuiTab',
      'invPane', 'bagPane', 'tuiPane', 'invPanel', 'bagPanel',
      'u20inv', 'u20bagPane', 'u20tui', 'u20sheet', 'u20drawer', 'u20panel', 'inv', 'bag', 'tui'
    ];
    for (var pi = 0; pi < paneIds.length; pi++) {
      var pe = document.getElementById(paneIds[pi]);
      if (pe && isVis(pe)) {
        return { root: pe, md: md, mode: 'tab' };
      }
    }
    var activePanes = document.querySelectorAll(
      '[data-pane="inv"], [data-pane="bag"], [data-pane="tui"], ' +
      '.tab-pane.active, .pane.on, .tab-content > .active, .sheet.open, .drawer.open'
    );
    for (var ai = 0; ai < activePanes.length; ai++) {
      var ap = activePanes[ai];
      if (!ap || !isVis(ap)) continue;
      if (ap.querySelector && ap.querySelector('canvas, #tabs, #u20bar')) continue;
      var rawAp = ap.textContent || '';
      var at = cleanUiLabel(rawAp);
      if (isBagPanelText(rawAp) || at.indexOf('hanh trang') >= 0 || at.indexOf('tui do') >= 0 ||
          at.indexOf('que hoa') >= 0 || at.indexOf('tien thao') >= 0 ||
          (at.indexOf('vat pham') >= 0 && at.indexOf('trang bi') >= 0)) {
        return { root: ap, md: md, mode: 'tab' };
      }
    }
    return null;
  }
  function collectHiddenBagTriggers() {
    var md = document.getElementById('modal');
    var out = [];
    var push = function (el) {
      if (!el) return;
      var target = el;
      if (target.tagName && (target.tagName === 'SPAN' || target.tagName === 'DIV' || target.tagName === 'I' || target.tagName === 'SVG')) {
        var parentBtn = target.closest ? target.closest('button, [role="button"], [role="tab"], a, .btn, #u20bar > *, #tabs > *') : null;
        if (parentBtn) target = parentBtn;
      }
      if (!target || out.indexOf(target) >= 0) return;
      if (md && !md.classList.contains('hidden') && md.contains(target)) return;
      if (target.id === 'vlmAuto' || target.id === 'mswBtn') return;
      if (target.closest && target.closest('#mswMenu, #chatLines, #u20lines, #logBox, #u20log, #chatBox')) return;
      if (!isVis(target) || target.disabled) return;
      out.push(target);
    };

    var isBagLabel = function (lbl) {
      if (!lbl || lbl.length > 26) return false;
      return lbl === 'hanh trang' || lbl === 'hanh tran' || lbl.indexOf('hanh tran') >= 0 || lbl.indexOf('hanh tr') === 0 ||
        lbl === 'tui do' || lbl === 'tui' || lbl === 'hanh ly' || lbl === 'kho do';
    };

    // 1. Uu tien ID chuan
    var bagIds = ['u20bag', 'bagBtn', 'tuiBtn', 'invBtn', 'bBag', 'btnBag', 'tabInv', 'tabBag', 'navBag', 'navInv'];
    for (var i = 0; i < bagIds.length; i++) push(document.getElementById(bagIds[i]));

    // 2. Uu tien nut trong thanh dieu huong (#u20bar, #tabs, nav)
    var navEls = document.querySelectorAll('#u20bar > *, #u20bar button, #u20bar a, #tabs > *, #tabs button, #tabs a, nav button, .nav button, .tabbar button, #u20pop button, .u20-pop button, .more-menu button');
    for (var ni = 0; ni < navEls.length; ni++) {
      var ne = navEls[ni];
      var nt = cleanUiLabel((ne.textContent || '') + ' ' + (ne.getAttribute('title') || '') + ' ' + (ne.getAttribute('aria-label') || ''));
      var dt = String(ne.getAttribute('data-tab') || ne.getAttribute('data-open') || ne.getAttribute('data-t') || ne.getAttribute('data-nav') || '').toLowerCase();
      if (isBagLabel(nt) || dt === 'bag' || dt === 'inv' || dt === 'tui' || dt === 't-inv' || dt === 't-bag') {
        push(ne);
      }
    }

    // 3. Cac nut / the co chu Hanh Trang / Hanh Tran / Tui Do
    var allBtns = document.querySelectorAll('button, [role="button"], [role="tab"], a, .btn, [onclick]');
    for (var ai = 0; ai < allBtns.length; ai++) {
      var bt = cleanUiLabel((allBtns[ai].textContent || '') + ' ' + (allBtns[ai].getAttribute('title') || '') + ' ' + (allBtns[ai].getAttribute('aria-label') || ''));
      if (isBagLabel(bt)) push(allBtns[ai]);
    }

    // 4. Data attribute ro rang (tranh [onclick*="inv"] bat nham invite)
    var attrEls = document.querySelectorAll(
      '[data-open="bag"], [data-open="inv"], [data-open="tui"], ' +
      '[data-tab="bag"], [data-tab="inv"], [data-tab="tui"], [data-tab="t-inv"], [data-tab="t-bag"], ' +
      '[data-t="inv"], [data-t="bag"], [data-t="tui"], [data-nav="bag"], [data-act="bag"], ' +
      '[title*="Hành trang" i], [aria-label*="Hành trang" i]'
    );
    for (var a = 0; a < attrEls.length; a++) push(attrEls[a]);

    // 5. Fallback div/span la
    var leafEls = document.querySelectorAll('div, span');
    var capLeaf = Math.min(leafEls.length, 420);
    for (var li = 0; li < capLeaf; li++) {
      if (leafEls[li].children && leafEls[li].children.length > 3) continue;
      var lt = cleanUiLabel(leafEls[li].textContent || '');
      if (isBagLabel(lt)) push(leafEls[li]);
    }
    return out;
  }

  async function openHiddenBagModal() {
    A._bagDiag = '';
    var already = findVisibleBagRootNow();
    if (already && already.root) {
      return { root: already.root, md: already.md, mode: 'already_open', prevTabBtn: null, moreBtn: null, bagBtn: null, hiddenInline: null };
    }

    var md = document.getElementById('modal');
    var bagCands = collectHiddenBagTriggers();
    var openedMoreBtn = null;
    if (bagCands.length === 0) {
      var moreBtn = document.getElementById('u20more') || document.getElementById('moreBtn') || document.getElementById('btnMore');
      if (!moreBtn) {
        var mEls = document.querySelectorAll('#u20bar button, #tabs button, button, [role="button"]');
        for (var mi = 0; mi < mEls.length; mi++) {
          var mt = cleanUiLabel(mEls[mi].textContent || '');
          if ((mt === 'them' || mt === 'menu' || mt === 'khac') && isVis(mEls[mi]) && !mEls[mi].disabled) {
            moreBtn = mEls[mi];
            break;
          }
        }
      }
      if (moreBtn && isVis(moreBtn) && !moreBtn.disabled) {
        openedMoreBtn = moreBtn;
        try { dispatchRealUiClick(moreBtn); } catch (eM) { try { moreBtn.click(); } catch (eM2) {} }
        await sleep(240);
        bagCands = collectHiddenBagTriggers();
      }
    }

    if (bagCands.length === 0) {
      try {
        var navSample = [];
        var nList = document.querySelectorAll('#u20bar > *, #tabs > *, button');
        for (var ns = 0; ns < Math.min(nList.length, 16); ns++) {
          if (!isVis(nList[ns])) continue;
          var lb = cleanUiLabel(nList[ns].textContent || nList[ns].id || '');
          if (lb && lb.length <= 18) navSample.push(lb);
        }
        A._bagDiag = 'no_btn[' + navSample.slice(0, 8).join('|') + ']';
      } catch (eDiag0) {}
      return null;
    }

    var prevTabBtn = document.querySelector('#tabs .on, #tabs .active, #tabs [aria-selected="true"], #u20bar .on, #u20bar .active');

    var findFallbackBagRoot = function () {
      var cands = document.querySelectorAll('.modal, .popup, .drawer, .sheet, .panel, [role="dialog"], [aria-modal="true"], div, section');
      var best = null;
      var bestArea = 999999999;
      var cap = Math.min(cands.length, 520);
      for (var ci = 0; ci < cap; ci++) {
        var el = cands[ci];
        if (!el || !isVis(el) || el === document.body || el === document.documentElement) continue;
        if (el.id === 'vlmAuto' || el.id === 'app' || el.id === 'root' || el.id === 'game' || el.id === 'wrap') continue;
        if (el.closest && el.closest('#tabs, #u20bar, #chatLines, #u20lines, #logBox, #u20log')) continue;
        if (el.querySelector && el.querySelector('canvas, #tabs, #u20bar')) continue;
        var rect = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
        if (rect && rect.width > 0 && rect.height > 0 && (rect.width < 16 || rect.height < 16)) continue;
        var tx = cleanUiLabel(el.textContent || '');
        if (!tx || tx.length < 14) continue;
        var score = 0;
        if (tx.indexOf('hanh trang') >= 0 || tx.indexOf('tui do') >= 0) score += 2;
        if (tx.indexOf('vat pham') >= 0 || tx.indexOf('tieu hao') >= 0 || tx.indexOf('trang bi') >= 0) score += 1;
        if (tx.indexOf('que hoa') >= 0 || tx.indexOf('tien thao') >= 0 || tx.indexOf('su dung') >= 0 || tx.indexOf('dung') >= 0 || tx.indexOf('hanh trang trong') >= 0) score += 2;
        if (score >= 2) {
          var area = (rect && rect.width > 0 && rect.height > 0) ? (rect.width * rect.height) : (tx.length * 10);
          if (area < bestArea) { bestArea = area; best = el; }
        }
      }
      return best;
    };

    var maxTry = Math.min(bagCands.length, 3);
    for (var ti = 0; ti < maxTry; ti++) {
      var bagBtn = bagCands[ti];
      try { bagBtn.click(); } catch (eClick) {
        try { dispatchRealUiClick(bagBtn); } catch (eClick2) { continue; }
      }

      var retriedRealClick = false;
      var bagWaitMs = getCloudSafeDomTiming().modalOpenWaitMs;
      var waitEnd = Date.now() + bagWaitMs;
      while (Date.now() < waitEnd) {
        if (md && !md.classList.contains('hidden')) {
          await sleep(150);
          return { root: document.getElementById('mBody') || md, md: md, mode: 'modal', prevTabBtn: null, moreBtn: openedMoreBtn, bagBtn: bagBtn, hiddenInline: null };
        }
        var foundVis = findVisibleBagRootNow();
        if (foundVis && foundVis.root) {
          await sleep(150);
          try { stealthObj().hideNode(foundVis.root); } catch (eShV) {}
          return { root: foundVis.root, md: md, mode: foundVis.mode, prevTabBtn: prevTabBtn, moreBtn: openedMoreBtn, bagBtn: bagBtn, hiddenInline: null };
        }
        if (!retriedRealClick && Date.now() > waitEnd - Math.round(bagWaitMs * 0.65)) {
          retriedRealClick = true;
          try { dispatchRealUiClick(bagBtn); } catch (eClick3) {}
        }
        if (Date.now() > waitEnd - Math.round(bagWaitMs * 0.45)) {
          var fbRoot = findFallbackBagRoot();
          if (fbRoot) {
            var savedStyle = { opacity: fbRoot.style.opacity, pointerEvents: fbRoot.style.pointerEvents };
            try { stealthObj().hideNode(fbRoot); fbRoot.style.opacity = '0.001'; fbRoot.style.pointerEvents = 'none'; } catch (eH) {}
            await sleep(130);
            return { root: fbRoot, md: md, mode: 'fallback', prevTabBtn: prevTabBtn, moreBtn: openedMoreBtn, bagBtn: bagBtn, hiddenInline: savedStyle };
          }
        }
        await sleep(80);
      }
    }

    try {
      var firstLbl = cleanUiLabel(bagCands[0].textContent || bagCands[0].id || '');
      A._bagDiag = 'clicked=' + firstLbl + ',cands=' + bagCands.length;
    } catch (eDiag1) {}
    return null;
  }
  async function closeHiddenBagModal(ctx) {
    if (ctx && ctx.mode === 'already_open') return;
    if (ctx && ctx.mode === 'fallback' && ctx.root) {
      try {
        var clBtn = ctx.root.querySelector('#mClose, .close, [data-close], button[aria-label*="Close" i]');
        if (clBtn && isVis(clBtn)) clBtn.click();
        else if (ctx.bagBtn && ctx.bagBtn.isConnected && isVis(ctx.bagBtn)) ctx.bagBtn.click();
      } catch (eFbCl) {}
      try {
        if (ctx.hiddenInline) {
          ctx.root.style.opacity = ctx.hiddenInline.opacity || '';
          ctx.root.style.pointerEvents = ctx.hiddenInline.pointerEvents || '';
        }
      } catch (eFbRest) {}
    }
    await closeModalCleanly(ctx && ctx.md ? ctx.md : document.getElementById('modal'));
    if (ctx && ctx.mode === 'tab') {
      if (ctx.prevTabBtn && ctx.prevTabBtn.isConnected && isVis(ctx.prevTabBtn)) {
        try { ctx.prevTabBtn.click(); } catch (e) {}
        await sleep(90);
      }
      if (ctx.bagBtn && ctx.bagBtn.isConnected && findVisibleBagRootNow()) {
        try { ctx.bagBtn.click(); } catch (eBgCl) {}
        await sleep(90);
      }
    }
    if (ctx && ctx.moreBtn && ctx.moreBtn.isConnected) {
      try {
        var pop = document.querySelector('#u20pop, .u20-pop, .u20-more, .more-menu, [data-more-pop]');
        if (pop && isVis(pop)) ctx.moreBtn.click();
      } catch (e) {}
    }
  }
  function isBagSlotOrContentRendered(root) {
    if (!root) return false;
    if (isBagPanelText(root.textContent || '')) return true;
    var hasItemNodes = !!root.querySelector(
      '.qrow, .item, .bag-item, .inv-item, .item-slot, .eq-item, ' +
      '[data-bag], [data-inv], [data-iid], [data-slot], [data-item], #invTabs, #bagTabs, .bag-tabs'
    );
    if (hasItemNodes) return true;
    var t = noAccent(root.textContent || '');
    return t.indexOf('hanh trang trong') >= 0 ||
      t.indexOf('tui trong') >= 0 ||
      t.indexOf('khong co vat pham') >= 0 ||
      /hanh trang\s*\(\s*0\s*\//.test(t);
  }

  function isPlainStackCount(raw) {
    var s = String(raw || '').trim().replace(/^[x×]\s*/i, '');
    if (!s || s.length > 5) return false;
    for (var k = 0; k < s.length; k++) {
      var c = s.charCodeAt(k);
      if (c < 48 || c > 57) return false;
    }
    return Number(s) > 0;
  }

  function getSlotVisualSig(slotEl) {
    if (!slotEl) return '';
    try {
      var img = slotEl.tagName === 'IMG' ? slotEl : (slotEl.querySelector ? slotEl.querySelector('img') : null);
      if (img) {
        var src = String(img.getAttribute('src') || img.src || '');
        if (src) return 'img:' + src.slice(-96);
      }
      var bg = (slotEl.style && slotEl.style.backgroundImage) ? String(slotEl.style.backgroundImage) : '';
      if (!bg && window.getComputedStyle) {
        bg = String(window.getComputedStyle(slotEl).backgroundImage || '');
      }
      if (bg && bg !== 'none') return 'bg:' + bg.slice(-96);
      var did = slotEl.getAttribute('data-id') || slotEl.getAttribute('data-iid') || slotEl.getAttribute('data-item') || '';
      if (did) return 'id:' + did;
    } catch (eSig) {}
    return '';
  }

  function findOpenItemDetailPopup(bagRoot) {
    var scopes = [
      document.getElementById('itemModal'),
      document.getElementById('detailModal'),
      document.getElementById('modal'),
      document.getElementById('cfModal'),
      document.getElementById('confirmModal'),
      document.getElementById('cModal'),
      document.querySelector('[role="dialog"]'),
      document.querySelector('[aria-modal="true"]'),
      document.querySelector('.item-detail'),
      document.querySelector('.popup')
    ];
    for (var i = 0; i < scopes.length; i++) {
      var sc = scopes[i];
      if (!sc || !isVis(sc) || sc === bagRoot) continue;
      if (sc.classList && sc.classList.contains('hidden')) continue;
      var txt = cleanUiLabel(sc.textContent || '');
      if (!txt || txt.length < 6) continue;
      if (txt.indexOf('dung 1') >= 0 || txt.indexOf('dung het') >= 0 || txt.indexOf('tach ra') >= 0 ||
          txt.indexOf('que hoa') >= 0 || txt.indexOf('tien thao') >= 0 || txt.indexOf('tin vat') >= 0 ||
          txt.indexOf('dai hong bao') >= 0 || txt.indexOf('mo het') >= 0 ||
          txt.indexOf('su dung') >= 0 || txt.indexOf('gia ky tran cac') >= 0) {
        return sc;
      }
    }
    return null;
  }

  async function closeItemDetailPopupOnly(popupEl) {
    if (!popupEl || !isVis(popupEl)) return;
    try {
      var closeBtn = popupEl.querySelector('#mClose, .close, [data-close], button[aria-label*="Close" i]');
      if (!closeBtn) {
        var btns = popupEl.querySelectorAll('button, [role="button"], span, div');
        for (var i = 0; i < btns.length; i++) {
          var b = btns[i];
          if (!isVis(b) || (b.children && b.children.length > 1)) continue;
          var rt = String(b.textContent || '').trim();
          var ct = cleanUiLabel(rt);
          if (rt === '\u00d7' || rt === '\u2715' || rt === '\u2716' || ct === 'x' || ct === 'dong' || ct === 'huy') {
            closeBtn = b;
            break;
          }
        }
      }
      if (closeBtn && isVis(closeBtn)) {
        try { closeBtn.click(); } catch (eC0) {}
      } else {
        await closeModalCleanly(document.getElementById('modal'));
      }
    } catch (eCl) {}
    var wEnd = Date.now() + getCloudSafeDomTiming().popupWaitMs;
    while (Date.now() < wEnd) {
      if (!popupEl.isConnected || !isVis(popupEl) || (popupEl.classList && popupEl.classList.contains('hidden'))) break;
      await sleep(45);
    }
  }

  function recordConsumableLocalTimer(kind) {
    try {
      if (kind !== 'qht') return;
      var until = Date.now() + 59 * 60 * 1000;
      A.qhtUsedUntil = until;
      var who = dayWho();
      localStorage.setItem('vlm_auto_' + (who ? who + '_' : '') + 'qhtUntil', String(until));
    } catch (eTm) {}
  }

  function isQhtLocalTimerActive() {
    try {
      var now = Date.now();
      if (A.qhtUsedUntil && now < A.qhtUsedUntil) return true;
      var who = dayWho();
      var saved = Number(localStorage.getItem('vlm_auto_' + (who ? who + '_' : '') + 'qhtUntil') || '0');
      if (saved && now < saved) {
        A.qhtUsedUntil = saved;
        return true;
      }
    } catch (eTm2) {}
    return false;
  }

  async function scanAndUseOneFromHiddenBagDom(kind, opts) {
    if (!await ensureHiddenModalReady()) return { scanned: false, used: false, usedCount: 0, reason: 'busy_or_modal' };
    var useAllMode = !!(opts && opts.useAll && kind === 'dhb');
    var maxTotalUses = Math.max(1, (opts && opts.maxUses) ? (opts.maxUses | 0) : (useAllMode ? 100 : 1));
    var totalUsedAll = 0;
    var lastReason = 'not_found';

    lockModal(useAllMode ? 35000 : 22000);
    stealthObj().enter();
    var ctx = null;
    try {
      ctx = await openHiddenBagModal();
      if (!ctx || !ctx.root) return { scanned: false, used: false, usedCount: 0, reason: 'cannot_open_bag' + (A._bagDiag ? ':' + A._bagDiag : '') };

      var readyEnd = Date.now() + getCloudSafeDomTiming().bagReadyWaitMs;
      var bagRendered = false;
      while (Date.now() < readyEnd) {
        if (isBagSlotOrContentRendered(ctx.root)) {
          bagRendered = true;
          break;
        }
        await sleep(80);
      }
      if (!bagRendered) {
        var txtLen = (ctx.root.textContent || '').trim().length;
        if (txtLen > 12 && (ctx.root.querySelectorAll('button, tr, li, div, img').length > 0)) {
          bagRendered = true;
        } else {
          return { scanned: false, used: false, usedCount: 0, reason: 'bag_not_rendered' };
        }
      }

      var isUseBtnLabel = function (bTxt) {
        var t = cleanUiLabel(bTxt || '');
        if (!t || t.indexOf('ban') >= 0 ||
            t.indexOf('bo') >= 0 || t.indexOf('vut') >= 0 || t.indexOf('tach') >= 0 ||
            t.indexOf('cho') >= 0 || t.indexOf('thu') >= 0 || t.indexOf('kho') >= 0) return false;
        if (kind === 'dhb') {
          if (t === 'dung het' || t === 'mo het' || t === 'su dung tat ca' || t === 'mo tat ca') return true;
        }
        if (t.indexOf('het') >= 0 || t.indexOf('tat ca') >= 0) return false;
        return t === 'dung 1' || t === 'dung' || t === 'dung ngay' ||
          t === 'su dung' || t === 'su dung 1' || t === 'an' || t === 'uong' || t === 'mo';
      };

      var isBulkAllBtnLabel = function (lbl) {
        return lbl === 'dung het' || lbl === 'mo het' || lbl === 'su dung tat ca' || lbl === 'mo tat ca';
      };

      var hasOtherConsumable = function (txtNA) {
        if (kind === 'qht') return txtNA.indexOf('tien thao') >= 0;
        if (kind === 'ttl') return txtNA.indexOf('que hoa') >= 0 || txtNA.indexOf('dac biet') >= 0;
        if (kind === 'tt2') return txtNA.indexOf('que hoa') >= 0;
        if (kind === 'dhb') return txtNA.indexOf('dai hong bao') < 0 && txtNA.indexOf('hong bao') >= 0;
        return false;
      };

      var findUseBtnInScope = function (scopeEl) {
        if (!scopeEl || !isVis(scopeEl)) return null;
        var btns = scopeEl.querySelectorAll('button, [role="button"], a');
        var fallback = null;
        for (var j = 0; j < btns.length; j++) {
          if (!isVis(btns[j]) || btns[j].disabled) continue;
          var lbl = cleanUiLabel(btns[j].textContent || '');
          if (kind === 'dhb' && isBulkAllBtnLabel(lbl)) {
            return btns[j];
          }
          if (lbl === 'dung 1' || lbl === 'su dung 1') return btns[j];
          if (!fallback && isUseBtnLabel(btns[j].textContent || '')) fallback = btns[j];
        }
        return fallback;
      };

      var tryUseInsidePopup = async function (popupEl, slotSig) {
        if (!popupEl || !isVis(popupEl)) return 0;
        var pTxt = noAccent(popupEl.textContent || '');
        if (!matchConsumableRowText(pTxt, kind) || hasOtherConsumable(pTxt)) return 0;
        var uBtn = findUseBtnInScope(popupEl);
        if (!uBtn) return 0;
        if (slotSig) {
          if (!A._slotSigCache) A._slotSigCache = {};
          A._slotSigCache[kind] = slotSig;
        }
        var clicksDone = 0;
        var maxClicksHere = useAllMode ? Math.max(1, maxTotalUses - totalUsedAll) : 1;
        for (var ci = 0; ci < maxClicksHere; ci++) {
          if (!isVis(popupEl)) break;
          var txtNow = noAccent(popupEl.textContent || '');
          if (!matchConsumableRowText(txtNow, kind) || hasOtherConsumable(txtNow)) break;
          var btnNow = findUseBtnInScope(popupEl);
          if (!btnNow || !isVis(btnNow) || btnNow.disabled) break;
          var lblNow = cleanUiLabel(btnNow.textContent || '');
          var isBulkAll = (kind === 'dhb' && isBulkAllBtnLabel(lblNow));
          try { btnNow.click(); } catch (eU0) {}
          try { dispatchRealUiClick(btnNow); } catch (eU1) {}
          clicksDone++;
          await sleep(useAllMode ? 240 : 360);
          var cf = findGuildConfirmButton(btnNow);
          if (cf && isVis(cf)) {
            try { cf.click(); } catch (eU2) {}
            await sleep(220);
          }
          recordConsumableLocalTimer(kind);
          if (!useAllMode || isBulkAll) break;
        }
        await closeItemDetailPopupOnly(popupEl);
        return clicksDone;
      };

      var collectStackableSlots = function (rootEl) {
        var list = [];
        var seenEl = [];
        var nodes = rootEl.querySelectorAll('div, button, li, span, a');
        var cap = Math.min(nodes.length, 700);
        for (var i = 0; i < cap; i++) {
          var n = nodes[i];
          if (!n || !isVis(n) || n === rootEl) continue;
          if (n.children && n.children.length > 5) continue;
          var r = n.getBoundingClientRect ? n.getBoundingClientRect() : null;
          if (r && r.width > 0 && r.height > 0) {
            if (r.width > 180 || r.height > 180) continue;
            if (Math.abs(r.width - r.height) > Math.max(22, Math.max(r.width, r.height) * 0.75)) continue;
          }
          var rawT = String(n.textContent || '').trim();
          var isCountText = isPlainStackCount(rawT);
          // Voi DHB trong hanh trang/ruong: o co 1 tui thuong khong hien chu so luong -> van cho phep do o co anh
          if (!isCountText && !(useAllMode && rawT === '')) continue;
          var hasVisual = !!(n.querySelector && n.querySelector('img, canvas, svg')) ||
            (n.style && n.style.backgroundImage && n.style.backgroundImage !== 'none');
          if (!hasVisual && window.getComputedStyle) {
            var bgImg = window.getComputedStyle(n).backgroundImage;
            if (bgImg && bgImg !== 'none') hasVisual = true;
          }
          if (!hasVisual) continue;
          var clickNode = n;
          if (clickNode.parentElement && clickNode.parentElement !== rootEl) {
            var pr = clickNode.parentElement.getBoundingClientRect ? clickNode.parentElement.getBoundingClientRect() : null;
            if (pr && pr.width <= 180 && pr.height <= 180) {
              var pRaw = String(clickNode.parentElement.textContent || '').trim();
              if (isPlainStackCount(pRaw) || (useAllMode && pRaw === '')) clickNode = clickNode.parentElement;
            }
          }
          if (seenEl.indexOf(clickNode) >= 0) continue;
          seenEl.push(clickNode);
          var cntNum = Number(rawT.replace(/^[x×]\s*/i, '')) || (rawT === '' ? 1 : 0);
          list.push({ el: clickNode, sig: getSlotVisualSig(clickNode), cnt: cntNum });
        }
        return list;
      };

      var findScrollableBagBox = function (rootEl) {
        if (!rootEl) return null;
        var list = [rootEl];
        var ch = rootEl.querySelectorAll('div, section, ul');
        for (var i = 0; i < Math.min(ch.length, 60); i++) list.push(ch[i]);
        var best = null;
        var bestDiff = 24;
        for (var k = 0; k < list.length; k++) {
          var el = list[k];
          if (!el || !el.clientHeight) continue;
          var diff = (el.scrollHeight || 0) - el.clientHeight;
          if (diff > bestDiff) {
            bestDiff = diff;
            best = el;
          }
        }
        return best;
      };

      var outerMax = useAllMode ? 12 : 1;
      for (var outerRound = 0; outerRound < outerMax && totalUsedAll < maxTotalUses && A.cfg.on; outerRound++) {
        var usedThisRound = 0;

        // PASS 1: Khop nhanh qua metadata (title / data-* / text / img alt)
        var allNodes = ctx.root.querySelectorAll('.qrow, .item, .bag-item, .inv-item, .item-slot, [data-bag], [data-inv], [data-iid], [data-slot], [data-item], tr, li, div, span, p, button, img');
        var matches = [];
        for (var ri = 0; ri < allNodes.length; ri++) {
          var el = allNodes[ri];
          if (!isVis(el)) continue;
          var meta = noAccent(extractNodeMeta(el));
          if (!matchConsumableRowText(meta, kind)) continue;
          if (hasOtherConsumable(meta)) continue;
          matches.push({ el: el, len: meta.length });
        }
        matches.sort(function (a, b) { return a.len - b.len; });

        for (var mi = 0; mi < Math.min(matches.length, useAllMode ? 12 : 4) && totalUsedAll < maxTotalUses; mi++) {
          var targetEl = matches[mi].el;
          if (!targetEl || !targetEl.isConnected || !isVis(targetEl)) continue;
          var directUse = null;
          var cur = targetEl;
          for (var depth = 0; depth < 4 && cur && cur !== ctx.root && cur !== document.body; depth++) {
            var curTxt = noAccent((cur.textContent || '').replace(/\s+/g, ' ').trim());
            if (curTxt.length > 320 || hasOtherConsumable(curTxt)) break;
            directUse = findUseBtnInScope(cur);
            if (directUse) break;
            cur = cur.parentElement;
          }
          if (directUse) {
            var lblD = cleanUiLabel(directUse.textContent || '');
            var isBulkD = (kind === 'dhb' && isBulkAllBtnLabel(lblD));
            var loopD = (useAllMode && !isBulkD) ? Math.max(1, maxTotalUses - totalUsedAll) : 1;
            var inlineHits = 0;
            for (var idClk = 0; idClk < loopD; idClk++) {
              if (!isVis(directUse) || directUse.disabled) break;
              try { directUse.click(); } catch (eD0) {}
              inlineHits++;
              await sleep(240);
              recordConsumableLocalTimer(kind);
            }
            if (inlineHits > 0) {
              usedThisRound += inlineHits;
              totalUsedAll += inlineHits;
              lastReason = 'used_inline';
              if (!useAllMode) return { scanned: true, used: true, usedCount: totalUsedAll, reason: lastReason };
              continue;
            }
          }
          try { targetEl.click(); } catch (eT0) {}
          try { dispatchRealUiClick(targetEl); } catch (eT1) {}
          var pWait = Date.now() + 750;
          var pop = null;
          while (Date.now() < pWait) {
            pop = findOpenItemDetailPopup(ctx.root);
            if (pop) break;
            await sleep(75);
          }
          if (pop) {
            var usedPop = await tryUseInsidePopup(pop, getSlotVisualSig(targetEl));
            if (usedPop > 0) {
              usedThisRound += usedPop;
              totalUsedAll += usedPop;
              lastReason = 'used_meta_popup';
              if (!useAllMode) return { scanned: true, used: true, usedCount: totalUsedAll, reason: lastReason };
              continue;
            }
            await closeItemDetailPopupOnly(pop);
          }
        }

        if (usedThisRound > 0 && useAllMode) {
          await sleep(180);
          continue;
        }

        // PASS 2: Do luoi o bieu tuong (Hanh trang dang icon + so xep chong / o don)
        var cachedSig = (A._slotSigCache && A._slotSigCache[kind]) ? A._slotSigCache[kind] : '';
        var probedSigs = {};
        var probedNodes = [];
        var probedCount = 0;
        var maxProbe = useAllMode ? 64 : 36;
        var totalSlotsSeen = 0;
        var scrollBox = findScrollableBagBox(ctx.root);
        var origScrollTop = scrollBox ? (scrollBox.scrollTop || 0) : 0;
        var maxScrollPass = scrollBox ? (useAllMode ? 5 : 3) : 0;
        if (scrollBox && useAllMode) {
          try { scrollBox.scrollTop = 0; await sleep(60); } catch (eS0) {}
        }

        try {
          for (var sp = 0; sp <= maxScrollPass && probedCount < maxProbe && totalUsedAll < maxTotalUses; sp++) {
            if (sp > 0 && scrollBox) {
              var nextTop = Math.min(scrollBox.scrollHeight, (scrollBox.scrollTop || 0) + Math.max(80, Math.floor(scrollBox.clientHeight * 0.8)));
              if (nextTop <= (scrollBox.scrollTop || 0) + 4) break;
              scrollBox.scrollTop = nextTop;
              await sleep(90);
            }
            var slots = collectStackableSlots(ctx.root);
            if (slots.length > totalSlotsSeen) totalSlotsSeen = slots.length;
            if (slots.length > 1) {
              slots.sort(function (a, b) {
                var aCache = (cachedSig && a.sig === cachedSig) ? 1 : 0;
                var bCache = (cachedSig && b.sig === cachedSig) ? 1 : 0;
                if (bCache !== aCache) return bCache - aCache;
                return (b.cnt > 1 ? 1 : 0) - (a.cnt > 1 ? 1 : 0);
              });
            }

            for (var si = 0; si < slots.length && probedCount < maxProbe && totalUsedAll < maxTotalUses; si++) {
              var sl = slots[si];
              if (!sl.el || !sl.el.isConnected) continue;
              if (probedNodes.indexOf(sl.el) >= 0) continue;
              if (!useAllMode && sl.sig && sl.sig !== cachedSig && probedSigs[sl.sig]) continue;
              probedNodes.push(sl.el);
              if (sl.sig) probedSigs[sl.sig] = true;
              probedCount++;

              try { if (sl.el.scrollIntoView) sl.el.scrollIntoView({ block: 'nearest' }); } catch (eSv) {}
              try { sl.el.click(); } catch (eSl0) {
                try { dispatchRealUiClick(sl.el); } catch (eSl1) { continue; }
              }
              var popEnd = Date.now() + 420;
              var pop2 = null;
              while (Date.now() < popEnd) {
                pop2 = findOpenItemDetailPopup(ctx.root);
                if (pop2) {
                  try { stealthObj().hideNode(pop2); } catch (eHp2) {}
                  break;
                }
                await sleep(55);
              }
              if (!pop2) continue;
              var usedPop2 = await tryUseInsidePopup(pop2, sl.sig);
              if (usedPop2 > 0) {
                usedThisRound += usedPop2;
                totalUsedAll += usedPop2;
                lastReason = 'used_grid_probe';
                if (!useAllMode) return { scanned: true, used: true, usedCount: totalUsedAll, reason: lastReason };
                break; // Refetch grid cleanly after stack changes
              }
              await closeItemDetailPopupOnly(pop2);
              await sleep(35);
            }
            if (usedThisRound > 0) break;
          }
        } finally {
          if (scrollBox) {
            try { scrollBox.scrollTop = origScrollTop; } catch (eSr) {}
          }
        }

        if (usedThisRound === 0) {
          if (totalUsedAll === 0) {
            lastReason = 'not_found_in_bag(slots=' + totalSlotsSeen + ',probed=' + probedCount + ')';
          }
          break;
        }
        await sleep(180);
      }

      return { scanned: true, used: totalUsedAll > 0, usedCount: totalUsedAll, reason: lastReason };
    } finally {
      await closeHiddenBagModal(ctx);
      stealthObj().leave();
      unlockModal();
    }
  }  async function useOneBottleFromHiddenBagDom(kind) {
    var r = await scanAndUseOneFromHiddenBagDom(kind);
    return !!(r && r.used);
  }

  function findKtcBuyQtyInput(buyBtn) {
    var roots = [
      document.getElementById('cfModal'),
      document.getElementById('confirmModal'),
      document.getElementById('cModal'),
      document.querySelector('.confirm'),
      document.querySelector('[data-confirm]'),
      document.getElementById('mBody'),
      document.getElementById('modal'),
      document.body
    ];
    for (var r = 0; r < roots.length; r++) {
      var root = roots[r];
      if (!root || !isVis(root)) continue;
      var inps = root.querySelectorAll('input[type="number"], input[type="tel"], input[type="text"], input:not([type])');
      for (var i = inps.length - 1; i >= 0; i--) {
        var inp = inps[i];
        if (inp === buyBtn || inp.disabled || inp.readOnly || !isVis(inp)) continue;
        var id = (inp.id || '').toLowerCase();
        if (id === 'nau' || id === 'nap' || id === 'ngu' || id === 'ngp') continue;
        return inp;
      }
    }
    return null;
  }

  function findKtcBuyConfirmButton(qtyInp, buyBtn) {
    var scope = (qtyInp && qtyInp.closest ? qtyInp.closest('#cfModal, #confirmModal, #cModal, .confirm, [data-confirm], #mBody, #modal, .modal, .dialog, [role="dialog"], form, div') : null);
    var searchRoots = [
      scope,
      document.getElementById('cfModal'),
      document.getElementById('confirmModal'),
      document.getElementById('cModal'),
      document.querySelector('.confirm'),
      document.querySelector('[data-confirm]'),
      document.getElementById('modal'),
      document.body
    ];
    var candidates = [];
    for (var s = 0; s < searchRoots.length; s++) {
      var sr = searchRoots[s];
      if (!sr || !isVis(sr)) continue;
      var btns = sr.querySelectorAll('button, [role="button"], input[type="submit"], input[type="button"]');
      for (var i = 0; i < btns.length; i++) {
        var el = btns[i];
        if (el === buyBtn || el.disabled || !isVis(el)) continue;
        var t = noAccent(el.textContent || el.value || '');
        if (!t || t.length > 28) continue;
        if (t === 'huy' || t === 'dong' || t === 'dong lai' || t === 'bo qua' || t === 'khong') continue;
        var score = 0;
        if (t === 'mua') score = 220;
        else if (t.indexOf('mua') === 0) score = 160;
        else if (t === 'xac nhan' || t === 'dong y' || t === 'ok' || t === 'doi') score = 120;
        if (score > 0) candidates.push({ el: el, score: score });
      }
      if (candidates.length > 0) break;
    }
    candidates.sort(function (a, b) { return b.score - a.score; });
    return candidates.length > 0 ? candidates[0].el : null;
  }

  async function moBangKnbKhoa(md) {
    var mb = document.getElementById('mBody') || md;
    if (!mb) return false;
    var cands = mb.querySelectorAll('[data-kb], [role="tab"], button, a, .tab, div, span');
    var lockedTab = null;
    for (var i = 0; i < cands.length; i++) {
      var el = cands[i];
      if (!isVis(el) || el.disabled) continue;
      var t = stripCountText(el.textContent || '');
      if (!t || t.length > 36) continue;
      if (t === 'bang knb khoa' || t === 'knb khoa' || (t.indexOf('knb khoa') >= 0 && t.indexOf('doi') < 0 && t.indexOf('dung trong') < 0)) {
        lockedTab = el;
        break;
      }
    }
    if (lockedTab) {
      try { if (lockedTab.scrollIntoView) lockedTab.scrollIntoView({ inline: 'center', block: 'nearest' }); } catch (eSc) {}
      try { lockedTab.click(); } catch (e) {}
      await sleep(320);
      return true;
    }
    return false;
  }

  async function clickKtcSubTab(md, targetNames) {
    var mb = document.getElementById('mBody') || md;
    if (!mb) return false;
    var cands = mb.querySelectorAll('[data-kb], [data-ktc-sub], [data-sub], [role="tab"], button, a, .tab, .subtab');
    for (var i = 0; i < cands.length; i++) {
      var el = cands[i];
      if (!isVis(el) || el.disabled) continue;
      var t = stripCountText(el.textContent || '');
      if (!t || t.length > 32) continue;
      for (var k = 0; k < targetNames.length; k++) {
        if (t === targetNames[k] || t.indexOf(targetNames[k]) >= 0) {
          try { if (el.scrollIntoView) el.scrollIntoView({ inline: 'center', block: 'nearest' }); } catch (eSc) {}
          try { el.click(); } catch (eClk) {}
          await sleep(320);
          return true;
        }
      }
    }
    return false;
  }

  async function buyOneBottleFromHiddenKtcDom(kind) {
    if (!canRunHiddenConsumable()) return false;

    lockModal(20000);
    stealthObj().enter();
    try {
      var md = await moKtc();
      if (!md) return false;
      await sleep(220);

      // Duong dan chuan: Ky Tran Cac -> Bang KNB khoa -> vat pham -> Mua -> nhap so 1 -> an Mua
      await moBangKnbKhoa(md);

      var isBuyBtnLabel = function (txt) {
        var bt = stripCountText(txt || '');
        return bt === 'mua' || bt.indexOf('mua') === 0 || bt === 'doi';
      };

      var hasOtherShopItem = function (txtNA) {
        if (kind === 'qht') return txtNA.indexOf('tien thao') >= 0;
        if (kind === 'ttl') return txtNA.indexOf('que hoa') >= 0 || txtNA.indexOf('dac biet') >= 0;
        if (kind === 'tt2') return txtNA.indexOf('que hoa') >= 0;
        return false;
      };

      var findRowBuyBtn = function () {
        var mb = document.getElementById('mBody') || md;
        var nodes = mb.querySelectorAll('.kc, .shoprow, .qrow, .item, tr, li, div, span, p');
        var matches = [];
        for (var i = 0; i < nodes.length; i++) {
          var el = nodes[i];
          if (!isVis(el)) continue;
          var meta = noAccent(extractNodeMeta(el));
          if (!matchConsumableRowText(meta, kind)) continue;
          if (hasOtherShopItem(meta)) continue;
          matches.push({ el: el, len: meta.length });
        }
        matches.sort(function (a, b) { return a.len - b.len; });
        for (var mi = 0; mi < matches.length; mi++) {
          var cur = matches[mi].el;
          for (var depth = 0; depth < 5 && cur && cur !== mb && cur !== document.body; depth++) {
            var curTxt = noAccent((cur.textContent || '').replace(/\s+/g, ' ').trim());
            if (curTxt.length > 360 || hasOtherShopItem(curTxt)) break;
            var btns = cur.querySelectorAll ? cur.querySelectorAll('button, [role="button"], a') : [];
            var buyCount = 0;
            var picked = null;
            for (var j = 0; j < btns.length; j++) {
              if (!isVis(btns[j]) || btns[j].disabled) continue;
              if (isBuyBtnLabel(btns[j].textContent || '')) {
                buyCount++;
                if (!picked) picked = btns[j];
              }
            }
            if (buyCount === 1 && picked) return picked;
            if (buyCount > 1) break;
            cur = cur.parentElement;
          }
        }
        return null;
      };

      var buyBtn = findRowBuyBtn();
      if (!buyBtn) {
        await clickKtcSubTab(md, ['bua & thuoc', 'bua va thuoc', 'thuoc', 'duoc pham', 'tieu hao', 'vat pham', 'dac biet', 'tat ca']);
        buyBtn = findRowBuyBtn();
      }
      if (!buyBtn) {
        var mbTabs = (document.getElementById('mBody') || md).querySelectorAll('[data-kb], [data-ktc-sub], [role="tab"], button, a');
        for (var ti = 0; ti < mbTabs.length; ti++) {
          var tb = mbTabs[ti];
          if (!isVis(tb) || tb.disabled) continue;
          var tTxt = stripCountText(tb.textContent || '');
          if (!tTxt || tTxt.indexOf('bang kim nguyen bao') >= 0 || tTxt === 'knb' || tTxt === 'mua' || tTxt === 'doi' || tTxt === 'huy' || tTxt === 'dong') continue;
          try { if (tb.scrollIntoView) tb.scrollIntoView({ inline: 'center', block: 'nearest' }); } catch (eSc) {}
          try { tb.click(); } catch (e) {}
          await sleep(260);
          buyBtn = findRowBuyBtn();
          if (buyBtn) break;
        }
      }
      if (!buyBtn) return false;

      buyBtn.click();
      var qtyInp = null;
      var waitInp = Date.now() + 2000;
      while (Date.now() < waitInp) {
        qtyInp = findKtcBuyQtyInput(buyBtn);
        if (qtyInp) break;
        await sleep(90);
      }

      if (qtyInp) {
        fillInp(qtyInp, '1');
        await sleep(100);
        var confirmBuyBtn = findKtcBuyConfirmButton(qtyInp, buyBtn);
        if (!confirmBuyBtn) return false;
        confirmBuyBtn.click();
        var postEnd = Date.now() + 4500;
        var seenProcessing = false;
        while (Date.now() < postEnd) {
          await sleep(100);
          var dlgTxt = '';
          try {
            var dlg = (confirmBuyBtn.closest && confirmBuyBtn.closest('#cfModal, #confirmModal, #cModal, .confirm, [data-confirm], [role="dialog"], #modal')) || document.getElementById('modal');
            dlgTxt = noAccent(dlg ? dlg.textContent : '');
          } catch (eDlg) {}
          if (dlgTxt.indexOf('dang xu ly') >= 0) {
            seenProcessing = true;
            continue;
          }
          if (dlgTxt.indexOf('khong du') >= 0 || dlgTxt.indexOf('that bai') >= 0) {
            return false;
          }
          if (!findKtcBuyQtyInput(buyBtn)) {
            if (seenProcessing || Date.now() > postEnd - 3900) break;
          }
        }
      } else {
        var confirmNoInp = findKtcBuyConfirmButton(null, buyBtn);
        if (confirmNoInp) {
          confirmNoInp.click();
        }
        await sleep(500);
      }
      return true;
    } finally {
      await closeModalCleanly(document.getElementById('modal'));
      stealthObj().leave();
      unlockModal();
    }
  }

  async function ensureOneConsumable(I, itemSpec) {
    var tuiSources = [(I && I.tui) ? I.tui : {}, (A.st && A.st.tui) ? A.st.tui : {}, (A.info && A.info.tui) ? A.info.tui : {}];
    var used = false;
    var bagConfirmedEmpty = false;
    var bagReason = '';

    // 1. Gop danh sach key tui (co dinh + quet dong key co so luong > 0 trong I.tui)
    var tryKeys = itemSpec.tuiKeys.slice();
    if (itemSpec.kind === 'qht') {
      for (var dts = 0; dts < tuiSources.length; dts++) {
        var srcObj = tuiSources[dts];
        if (!srcObj || typeof srcObj !== 'object') continue;
        var kList = Object.keys(srcObj);
        for (var dk = 0; dk < kList.length; dk++) {
          var rawK = kList[dk];
          if ((srcObj[rawK] | 0) <= 0) continue;
          var kNA = noAccent(rawK).toLowerCase();
          if ((kNA.indexOf('qht') >= 0 || kNA.indexOf('que') >= 0 || kNA.indexOf('tuu') >= 0 || kNA.indexOf('ruou') >= 0 || kNA.indexOf('wine') >= 0) &&
              kNA !== 'tt' && kNA !== 'ttsp' && tryKeys.indexOf(rawK) < 0) {
            tryKeys.unshift(rawK);
          }
        }
      }
    }

    for (var ki = 0; ki < tryKeys.length && !used; ki++) {
      var tk = tryKeys[ki];
      var hasQty = false;
      for (var ts = 0; ts < tuiSources.length; ts++) {
        if ((tuiSources[ts][tk] | 0) > 0) { hasQty = true; break; }
      }
      if (hasQty || (itemSpec.kind === 'qht' && tk === 'qht')) {
        var rTui = await api('dungTui', { k: tk, n: 1 }, hasQty ? 4500 : 1800);
        if (rTui && rTui.ok && (rTui.n | 0) > 0) {
          used = true;
          note('dung 1 binh ' + itemSpec.label + ' (trong tui)');
          break;
        }
      }
    }

    if (!used) {
      if (!I.dead && canRunHiddenConsumable()) {
        var bagScanRes = await scanAndUseOneFromHiddenBagDom(itemSpec.kind);
        bagReason = (bagScanRes && bagScanRes.reason) ? bagScanRes.reason : '';
        if (bagScanRes && bagScanRes.used) {
          used = true;
          note('dung 1 binh ' + itemSpec.label + ' (an trong tui)');
        } else if (bagScanRes && bagScanRes.scanned) {
          bagConfirmedEmpty = true;
        }
      }
    }

    // 2. Khi tui het va nguoi dung bat mua -> mua qua KTC an (Bang KNB khoa) roi dung ngay
    if (!used && bagConfirmedEmpty && itemSpec.allowBuy && canRunHiddenConsumable()) {
      var bought = await buyOneBottleFromHiddenKtcDom(itemSpec.kind);
      if (!bought && itemSpec.ktcKey) {
        var ktcRes = await api('muaKtc', { k: itemSpec.ktcKey, n: 1 }, 2500);
        if (ktcRes && ktcRes.ok && (ktcRes.n | 0) > 0) {
          bought = true;
          used = true;
        }
      }
      if (bought && !used) {
        await sleep(360);
        var I2 = await info();
        var hud2 = scanHudBuffs(I2 || I);
        if (hud2[itemSpec.kind]) {
          used = true;
        } else {
          for (var ki2 = 0; ki2 < tryKeys.length; ki2++) {
            var tk2 = tryKeys[ki2];
            if (itemSpec.kind === 'qht' && tk2 !== 'qht' && !(I2 && I2.tui && (I2.tui[tk2] | 0) > 0)) continue;
            var r2 = await api('dungTui', { k: tk2, n: 1 }, 2500);
            if (r2 && r2.ok && r2.n) { used = true; break; }
          }
          if (!used) {
            var useAfterBuy = await scanAndUseOneFromHiddenBagDom(itemSpec.kind);
            used = !!(useAfterBuy && useAfterBuy.used);
          }
        }
      }
      if (bought && used) {
        note('mua an (Bang KNB khoa) va dung 1 binh ' + itemSpec.label);
      } else if (bought && !used) {
        note('da mua an ' + itemSpec.label + ' - se dung o nhip ke tiep');
      }
    }

    if (!used && itemSpec.kind === 'qht' && ready('qht_diag', 60000)) {
      var tuiKeyList = Object.keys((I && I.tui) ? I.tui : {}).slice(0, 10).join(',');
      note('[QHT] chua dung duoc (' + (bagReason || 'no_scan') + ', buy=' + (itemSpec.allowBuy ? 1 : 0) + ', tui=' + (tuiKeyList || 'none') + ')');
    }

    if (used && itemSpec.kind === 'qht') {
      dayAdd('qht', 1);
    }
    return { done: used || (bagConfirmedEmpty && !itemSpec.allowBuy), used: used };
  }
  async function tienThao(I, hudOpt) {
    var hud = hudOpt || scanHudBuffs(I);
    var allDone = true;
    var curI = I;
    if (A.cfg.ttl && !hud.ttl) {
      var r1 = await ensureOneConsumable(curI, {
        kind: 'ttl',
        label: 'Tiên Thảo Lộ',
        tuiKeys: ['tt', 'ttl'],
        ktcKey: 'tt',
        allowBuy: !!A.cfg.ttlMua
      });
      if (!r1 || !r1.done) allDone = false;
      curI = (await info()) || curI;
    }
    if (A.cfg.tt2 && !hud.tt2) {
      var r2 = await ensureOneConsumable(curI, {
        kind: 'tt2',
        label: 'Tiên Thảo Lộ Đặc Biệt',
        tuiKeys: ['ttsp', 'tt2'],
        ktcKey: 'ttsp',
        allowBuy: !!A.cfg.tt2Mua
      });
      if (!r2 || !r2.done) allDone = false;
    }
    return allDone;
  }

  async function queHoaTuu(I, hudOpt) {
    if (!A.cfg.qht) return true;
    if (isQhtLocalTimerActive()) return true;
    var hud = hudOpt || scanHudBuffs(I);
    if (hud.qht) return true;
    var r = await ensureOneConsumable(I, {
      kind: 'qht',
      label: 'Quế Hoa Tửu',
      tuiKeys: ['qht', 'queHoaTuu', 'tuu', 'que_hoa_tuu', 'qhtuu'],
      ktcKey: 'qht',
      allowBuy: !!A.cfg.qhtMua
    });
    return !!(r && r.done);
  }

  function computeNextBuffCheckDelayMs(hud) {
    var minRem = BUFF_SCAN_MAX_MS;
    var checks = [
      { on: !!A.cfg.ttl, rem: (hud.rem && hud.rem.ttl) || 0 },
      { on: !!A.cfg.tt2, rem: (hud.rem && hud.rem.tt2) || 0 },
      { on: !!A.cfg.qht, rem: (hud.rem && hud.rem.qht) || 0 }
    ];
    for (var i = 0; i < checks.length; i++) {
      if (!checks[i].on) continue;
      if (checks[i].rem <= BUFF_RENEW_LEAD_MS) return 20000;
      var waitForExpiry = checks[i].rem - 10000;
      if (waitForExpiry < minRem) minRem = waitForExpiry;
    }
    return Math.max(20000, Math.min(BUFF_SCAN_MAX_MS, minRem));
  }

  async function suDungVatPhamTieuHao(I) {
    if (A.cfg.thapNeDon && !isTowerDailyDoneForRun(I)) return;
    if (!A.cfg.ttl && !A.cfg.tt2 && !A.cfg.qht) return;
    if ((A.cool.buff_scan_15m || 0) > Date.now()) return;
    var hud = scanHudBuffs(I);
    var ttlExpiring = A.cfg.ttl && (!hud.ttl || ((hud.rem && hud.rem.ttl) || 0) <= BUFF_RENEW_LEAD_MS);
    var tt2Expiring = A.cfg.tt2 && (!hud.tt2 || ((hud.rem && hud.rem.tt2) || 0) <= BUFF_RENEW_LEAD_MS);
    var qhtExpiring = A.cfg.qht && !isQhtLocalTimerActive() && (!hud.qht || ((hud.rem && hud.rem.qht) || 0) <= BUFF_RENEW_LEAD_MS);

    if (!ttlExpiring && !tt2Expiring && !qhtExpiring) {
      // Căn chính xác theo thời gian còn lại của vật phẩm sắp hết nhất
      A.cool.buff_scan_15m = Date.now() + computeNextBuffCheckDelayMs(hud);
      return;
    }
    if (!await ensureHiddenModalReady()) return;
    // Đánh dấu hết hạn nếu còn <= 15s để dùng bù ngay lập tức
    var hudForUse = {
      ttl: !ttlExpiring && hud.ttl,
      tt2: !tt2Expiring && hud.tt2,
      qht: !qhtExpiring && hud.qht
    };
    var d1 = await tienThao(I, hudForUse);
    if (!A.cfg.on) return;
    var Icur = (await info()) || I;
    var hudCur = scanHudBuffs(Icur);
    var hudCurForUse = {
      ttl: hudCur.ttl,
      tt2: hudCur.tt2,
      qht: !qhtExpiring && hudCur.qht
    };
    var d2 = await queHoaTuu(Icur, hudCurForUse);
    if (d1 && d2) {
      var Ifinal = (await info()) || Icur;
      var hudFinal = scanHudBuffs(Ifinal);
      A.cool.buff_scan_15m = Date.now() + computeNextBuffCheckDelayMs(hudFinal);
    }
  }

  async function qua(I) {
    if (!A.cfg.qua) return;
    var q = I.qua || {};
    if (!(q.login || q.lvms)) return;
    if (!ready('qua', 20000)) return;

    var gotLogin = false;
    var gotLv = 0;
    for (var attempt = 0; attempt < 2; attempt++) {
      var r = await api('qua', {}, 15000);
      if (r && r.ok) {
        if (r.login) gotLogin = true;
        if (r.lv) gotLv += (r.lv | 0);
      }
      var I2 = await info();
      if (!I2 || !I2.qua || !(I2.qua.login || I2.qua.lvms)) break;
      await sleep(350);
    }
    if (gotLogin || gotLv > 0) {
      var ds = [];
      if (gotLogin) ds.push('điểm danh');
      if (gotLv > 0) ds.push(gotLv + ' mốc cấp');
      note('nhận quà trọn vẹn: ' + ds.join(', '));
    }
  }

  function readKnbkNow(I) {
    try {
      var h5 = window.H5;
      if (h5 && h5.st && h5.st.wallet && typeof h5.st.wallet.knbk === 'number' && isFinite(h5.st.wallet.knbk)) {
        return Math.max(0, h5.st.wallet.knbk | 0);
      }
      var sObj = h5 && typeof h5.G === 'function' ? h5.G('S') : null;
      if (sObj && typeof sObj.knbk === 'number' && isFinite(sObj.knbk)) {
        return Math.max(0, sObj.knbk | 0);
      }
    } catch (eKk) {}
    if (I && typeof I.knbk === 'number' && isFinite(I.knbk)) return Math.max(0, I.knbk | 0);
    return null;
  }

  function syncGameBlackScreenMode(I) {
    try {
      if (window.__pcVisibleInspect === true) return;
      var inTw = (typeof isInTowerNow === 'function') ? !!isInTowerNow() : !!(I && I.tower);
      var twDone = (typeof isTowerDailyDoneForRun === 'function') ? !!isTowerDailyDoneForRun(I) : false;
      var wantTowerFlow = !!(A.cfg.on && !twDone && (A._expectedMode === 'tower' || inTw || A.cfg.thapNeDon));
      var effTwMode = (typeof resolveTowerCombatMode === 'function') ? resolveTowerCombatMode(I) : 'NORMAL';
      var needOrbitCanvas = !!(wantTowerFlow && (effTwMode === 'ORBIT' || effTwMode === 'CORNER'));
      var wantBlack = !!(A.cfg.treoMayToiManHinh !== false && !needOrbitCanvas);
      var wantSaver = !!(wantBlack && !wantTowerFlow);
      var stateChanged = (A._lastBlackWant !== wantBlack || A._lastSaverWant !== wantSaver);
      if (!stateChanged && !ready('black_pref_sync', 10000)) return;
      A._lastBlackWant = wantBlack;
      A._lastSaverWant = wantSaver;

      var h5 = window.H5;
      var setUiPrefFn = (h5 && typeof h5.G === 'function') ? h5.G('setUiPref') : null;
      var uiPrefsFn = (h5 && typeof h5.G === 'function') ? h5.G('uiPrefs') : null;
      if (typeof setUiPrefFn === 'function') {
        var cur = (typeof uiPrefsFn === 'function') ? uiPrefsFn() : null;
        if (wantBlack) {
          if (!cur || !cur.black || Boolean(cur.saver) !== wantSaver || !cur.noSk || !cur.noAlly) {
            setUiPrefFn({ black: true, saver: wantSaver, noSk: true, noAlly: true });
            try { var ub1 = document.getElementById('uBlack'); if (ub1) ub1.checked = true; } catch (eUb1) {}
          }
          try {
            if (typeof window.S === 'object' && window.S) {
              if (!window.S.lowFx) window.S.lowFx = true;
              if (window.S.lookFx !== false) window.S.lookFx = false;
            }
            var cLow = document.getElementById('cLowFx');
            if (cLow && !cLow.checked) {
              cLow.checked = true;
              cLow.dispatchEvent(new Event('change', { bubbles: true }));
            }
          } catch (eFx) {}
        } else if (cur && (cur.black || (wantTowerFlow && cur.saver))) {
          setUiPrefFn({ black: false, saver: false });
          try { var ub0 = document.getElementById('uBlack'); if (ub0) ub0.checked = false; } catch (eUb0) {}
        }
      } else {
        try {
          var rawUi = localStorage.getItem('jxidle_ui');
          var objUi = rawUi ? (JSON.parse(rawUi) || {}) : {};
          if (wantBlack && (!objUi.black || !objUi.saver || !objUi.noSk || !objUi.noAlly)) {
            objUi.black = true;
            objUi.saver = true;
            objUi.noSk = true;
            objUi.noAlly = true;
            localStorage.setItem('jxidle_ui', JSON.stringify(objUi));
          } else if (!wantBlack && objUi.black) {
            objUi.black = false;
            localStorage.setItem('jxidle_ui', JSON.stringify(objUi));
          }
        } catch (eLsUi) {}
      }
      try {
        window.postMessage({ vlm: 'hoi', id: 'pc_den_' + Date.now(), k: 'den', on: !!wantBlack }, location.origin);
      } catch (eHoiDen) {}
    } catch (eBlk) {}
  }

  async function h5Rpc(cmd, arg) {
    var h5 = window.H5;
    if (!h5 || !h5.inGame) throw new Error('Chưa vào game');
    if (typeof h5.call === 'function') return await h5.call(cmd, arg || {});
    if (typeof h5.cmd === 'function') return await h5.cmd(cmd, arg || {});
    throw new Error('Không có cầu H5.call');
  }

  function getLienDauKnbkReserve(I) {
    if (!A.cfg.lienDau || A.cfg.thapNeDon) return { holdAll: false, reserveKnbk: 0 };
    var buyGoalCfg = Math.max(0, Math.min(20, A.cfg.lienDauMua | 0));
    if (buyGoalCfg <= 0) return { holdAll: false, reserveKnbk: 0 };
    var todayKey = vnDay();
    if (A.ldBuyMaxedDay === todayKey) return { holdAll: false, reserveKnbk: 0 };
    if (!A.ldState || !A.ldState.fetchedAt) {
      return { holdAll: true, reserveKnbk: 999999999 };
    }
    if (A.ldState.mo === false) return { holdAll: false, reserveKnbk: 0 };
    var buyGoal = Math.min(buyGoalCfg, (A.ldState.muaMax | 0) > 0 ? (A.ldState.muaMax | 0) : buyGoalCfg);
    var remBuy = Math.max(0, buyGoal - (A.ldState.mua | 0));
    if (remBuy <= 0) return { holdAll: false, reserveKnbk: 0 };
    var unitGia = (A.ldState.muaGia | 0) > 0 ? (A.ldState.muaGia | 0) : 20;
    return { holdAll: false, reserveKnbk: remBuy * unitGia };
  }

  async function lienDau(I) {
    if (!A.cfg.lienDau || A.cfg.thapNeDon) return;
    if (I && I._fallback) return;
    var h5 = window.H5;
    if (!h5 || !h5.inGame) return;
    var buyGoalCfg = Math.max(0, Math.min(20, A.cfg.lienDauMua | 0));
    var now = Date.now();
    if (A.cool.ld_err && now < A.cool.ld_err) return;
    var canTopUpMore = !!(
      A.ldState &&
      buyGoalCfg > 0 &&
      A.ldBuyMaxedDay !== vnDay() &&
      (A.ldState.mua | 0) < Math.min(buyGoalCfg, (A.ldState.muaMax | 0) > 0 ? (A.ldState.muaMax | 0) : buyGoalCfg) &&
      ((readKnbkNow(I) | 0) >= ((A.ldState.muaGia | 0) || 20))
    );
    if (!canTopUpMore && dayGet('ldDone') > 0 && A.ldLastTarget === buyGoalCfg) {
      if (!ready('ld_recheck_done', 600000)) return;
    } else {
      var gapMs = (canTopUpMore || (A.ldState && (A.ldState.con | 0) > 0)) ? 4500 : 25000;
      if (!ready('ld_tick', gapMs)) return;
    }

    try {
      var st = await h5Rpc('dt.xem', {});
      if (!st) return;
      if (st.mo === false) {
        var reqLv = (st.cap | 0) || 0;
        dayAdd('ldDone', 1);
        A.ldLastTarget = buyGoalCfg;
        A.ldState = {
          mo: false,
          cap: reqLv,
          con: 0,
          mua: 0,
          muaMax: 0,
          buyGoal: buyGoalCfg,
          muaGia: 0,
          xu: 0,
          done: true,
          fetchedAt: Date.now(),
          summary: 'Chưa mở (cấp ' + (reqLv || '?') + ')'
        };
        publishLiveTelemetry();
        return;
      }

      var me = st.me || {};
      var con = Math.max(0, me.con | 0);
      var mua = Math.max(0, me.mua | 0);
      var muaMax = Math.max(0, me.muaMax | 0);
      var muaGia = Math.max(0, me.muaGia | 0);
      var xu = Math.max(0, me.xu | 0);
      var pts = me.pts | 0;
      var hang = me.hang | 0;
      var buyGoal = Math.min(buyGoalCfg, muaMax > 0 ? muaMax : buyGoalCfg);
      var todayKey = vnDay();

      // Ưu tiên tuyệt đối: dùng KNB khóa mua FULL lượt Liên Đấu đã cấu hình trước khi đụng tới LBDT
      if (mua < buyGoal && A.ldBuyMaxedDay !== todayKey) {
        var knbkCur = readKnbkNow(I);
        var needBuyTurns = Math.max(0, buyGoal - mua);
        var unitPrice = muaGia > 0 ? muaGia : 20;
        var k2kRemLd = Math.max(0, (A.cfg.k2k | 0) - dayGet('k2k'));
        if (knbkCur !== null && knbkCur < needBuyTurns * unitPrice && k2kRemLd > 0 && (I.knb | 0) >= 10) {
          var convLd = await k2k((needBuyTurns * unitPrice) - knbkCur);
          if (convLd > 0) {
            var Iconv = await info();
            if (Iconv && !Iconv._fallback) I = Iconv;
            knbkCur = readKnbkNow(I);
          }
        }

        var boughtNow = 0;
        for (var bi = 0; bi < 20 && mua < buyGoal && A.cfg.on; bi++) {
          var knbkStep = readKnbkNow(I);
          if (knbkStep !== null && muaGia > 0 && knbkStep < muaGia) {
            if (boughtNow === 0 && ready('ld_low_knbk_note', 60000)) {
              note('🏆 Liên Đấu: cần ' + muaGia + ' KNB khóa/lượt (hiện có ' + knbkStep + ' — giữ ưu tiên chờ thêm KNB khóa trước LBDT)');
            }
            break;
          }
          try {
            var mRes = await h5Rpc('dt.mua', {});
            if (mRes) {
              if (typeof mRes.con === 'number') con = Math.max(0, mRes.con | 0);
              else con += 1;
              if (typeof mRes.mua === 'number') mua = Math.max(mua, mRes.mua | 0);
              else mua += 1;
            }
            boughtNow++;
            if (I && typeof I.knbk === 'number' && muaGia > 0) I.knbk = Math.max(0, (I.knbk | 0) - muaGia);
            if (mua < buyGoal) await sleep(350);
          } catch (eMua) {
            var mMsg = String((eMua && (eMua.msg || eMua.message)) || eMua || '');
            var mLow = noAccent(mMsg);
            note('🏆 Liên Đấu: dừng mua thêm lượt — ' + mMsg);
            if (mLow.indexOf('toi da') >= 0 || mLow.indexOf('het luot') >= 0 || mLow.indexOf('da mua du') >= 0 || mLow.indexOf('khong con luot') >= 0) {
              A.ldBuyMaxedDay = todayKey;
            } else if (mLow.indexOf('khong du') < 0) {
              A.cool.ld_err = Date.now() + 180000;
            }
            break;
          }
        }
        if (boughtNow > 0) {
          note('🏆 Liên Đấu: đã mua +' + boughtNow + ' lượt (' + mua + '/' + buyGoal + ', ưu tiên KNB khóa trước LBDT)');
        }
      }

      // Tự động khiêu chiến tối đa 3 trận mỗi nhịp (mô phỏng trực tiếp trên server, không bật replay overlay)
      var fights = 0;
      while (con > 0 && fights < 3 && A.cfg.on) {
        fights++;
        try {
          var fRes = await h5Rpc('dt.danh', {});
          if (fRes && fRes.me) {
            con = Math.max(0, fRes.me.con | 0);
            xu = Math.max(0, fRes.me.xu | 0);
            pts = fRes.me.pts | 0;
            hang = fRes.me.hang | 0;
          } else {
            con = Math.max(0, con - 1);
          }
          var oppName = (fRes && fRes.tran && fRes.tran.ten && fRes.tran.ten[1]) ? fRes.tran.ten[1] : 'đối thủ';
          var daTxt = (fRes && typeof fRes.da === 'number') ? ((fRes.da >= 0 ? '+' : '') + (fRes.da | 0) + 'đ') : '';
          var xuTxt = (fRes && typeof fRes.xu === 'number') ? ('+' + (fRes.xu | 0) + ' xu') : '';
          note('🏆 Liên Đấu: ' + (fRes && fRes.thang === 0 ? 'Thắng' : 'Thua') + ' ' + oppName + ' (' + daTxt + (xuTxt ? ', ' + xuTxt : '') + ', còn ' + con + ' lượt)');
          if (con > 0 && fights < 3) await sleep(1100);
        } catch (eDanh) {
          var dMsg = String((eDanh && (eDanh.msg || eDanh.message)) || eDanh || '');
          note('🏆 Liên Đấu: tạm dừng khiêu chiến — ' + dMsg);
          A.cool.ld_err = Date.now() + 180000;
          break;
        }
      }

      var knbkAfter = readKnbkNow(I);
      var cantBuyMore = (buyGoal <= 0) || (mua >= buyGoal) || (A.ldBuyMaxedDay === todayKey) ||
        (knbkAfter !== null && muaGia > 0 && knbkAfter < muaGia);
      var doneNow = (con <= 0) && cantBuyMore;
      if (doneNow) {
        dayAdd('ldDone', 1);
        A.ldLastTarget = buyGoalCfg;
      } else {
        dayClear('ldDone');
      }
      var sumTxt = doneNow
        ? ('Xong' + (buyGoal > 0 ? (' · Mua ' + mua + '/' + buyGoal) : '') + ' · ' + xu + ' xu')
        : ('Còn ' + con + ' lượt' + (buyGoal > 0 ? (' · Mua ' + mua + '/' + buyGoal) : '') + ' · ' + xu + ' xu');
      A.ldState = {
        mo: true,
        con: con,
        mua: mua,
        muaMax: muaMax,
        buyGoal: buyGoal,
        muaGia: muaGia,
        xu: xu,
        pts: pts,
        hang: hang,
        done: doneNow,
        fetchedAt: Date.now(),
        summary: sumTxt
      };
      publishLiveTelemetry();
    } catch (eLd) {
      var lMsg = String((eLd && (eLd.msg || eLd.message)) || eLd || '');
      if (ready('ld_err_log', 60000)) note('🏆 Liên Đấu: lỗi — ' + lMsg);
      A.cool.ld_err = Date.now() + 180000;
    }
  }

  function need(I) {
    var dt = (I && I.dt) || {};
    if (dt.du) return 0;
    var dtCon = (typeof dt.con === 'number')
      ? (dt.con | 0)
      : Math.max(0, ((dt.max | 0) > 0 ? (dt.max | 0) : 200) - (dt.today | 0));
    return Math.max(0, dtCon - ((I && I.ldt) | 0));
  }

  async function k2k(knbk) {
    var con = Math.max(0, (A.cfg.k2k | 0) - dayGet('k2k'));
    if (!con || knbk <= 0) return 0;
    var n = Math.min(con, Math.max(10, knbk));
    var devT = getCloudSafeDomTiming();
    var r = await api('k2k', { n: n }, devT.apiActionMs);
    if (r && r.ok && r.n > 0) {
      dayAdd('k2k', r.n);
      note('đổi ' + r.n + ' KNB → KNB khóa');
      return r.n;
    }
    return 0;
  }

  async function buyLdtFromHiddenKtcDom(maxQty) {
    var wantClicks = Math.max(1, Math.min(maxQty | 0, 10));
    var devT = getCloudSafeDomTiming();
    if (!await ensureHiddenModalReady(devT.modalLockWaitMs)) return 0;

    var readLdtCounterFromModal = function (root) {
      if (!root) return -1;
      try {
        var cardBtn = root.querySelector('[data-ktc="ldt"]');
        var scopeEl = cardBtn ? (cardBtn.closest ? (cardBtn.closest('.u2card, .kc, .shoprow, .item, tr, li, div') || root) : root) : root;
        var m = /hom\s*nay\s*(\d+)\s*\/\s*(\d+)/i.exec(noAccent(scopeEl.textContent || ''));
        if (m) return Number(m[1]);
      } catch (eRd) {}
      return -1;
    };

    var findLdtBuyBtn = function (root) {
      if (!root) return null;
      var direct = root.querySelector('[data-ktc="ldt"]');
      if (direct && isDomUsable(direct)) return direct;
      var rows = root.querySelectorAll('.u2card, .kc, .shoprow, .qrow, .item, tr, li, div');
      for (var ri = 0; ri < rows.length; ri++) {
        var row = rows[ri];
        if (!isDomUsable(row)) continue;
        var nested = row.querySelectorAll ? row.querySelectorAll('.u2card, .kc, .shoprow, .qrow, .item').length : 0;
        if (nested > 0) continue;
        var rt = noAccent(extractNodeMeta(row) + ' ' + (row.textContent || ''));
        if (!rt || rt.length > 260 || rt.indexOf('lenh bai da tau') < 0) continue;
        var btns = row.querySelectorAll('button, [role="button"], a');
        for (var bi = 0; bi < btns.length; bi++) {
          if (!isDomUsable(btns[bi])) continue;
          var bt = noAccent(btns[bi].textContent || '');
          if (bt === 'mua' || bt.indexOf('mua') === 0) return btns[bi];
        }
      }
      return null;
    };

    lockModal(24000);
    stealthObj().enter();
    var bought = 0;
    try {
      var md = await moKtc();
      if (!md || md.classList.contains('hidden')) {
        var extraEnd = Date.now() + devT.modalOpenWaitMs;
        while (Date.now() < extraEnd) {
          var mdCand = document.getElementById('modal');
          if (mdCand && !mdCand.classList.contains('hidden')) {
            md = mdCand;
            await sleep(160);
            break;
          }
          await sleep(120);
        }
      }
      if (!md || md.classList.contains('hidden')) return 0;

      var btn = findLdtBuyBtn(md);
      if (!btn) {
        var utilTab = md.querySelector('[data-kc="0"]');
        if (utilTab && isDomUsable(utilTab)) {
          try { utilTab.click(); } catch (eUt) { try { dispatchRealUiClick(utilTab); } catch (eUt2) {} }
        } else {
          await moBangKnbKhoa(md);
        }
        var subEnd = Date.now() + devT.subTabWaitMs;
        while (Date.now() < subEnd) {
          await sleep(120);
          btn = findLdtBuyBtn(md);
          if (btn) break;
        }
      }
      if (!btn || btn.disabled) return 0;

      for (var k = 0; k < wantClicks; k++) {
        if (!A.cfg.on || A.cfg.thapNeDon || !ranh()) break;
        btn = findLdtBuyBtn(md);
        if (!btn || btn.disabled) break;
        var beforeCnt = readLdtCounterFromModal(md);
        try { btn.click(); } catch (eClick0) {
          try { dispatchRealUiClick(btn); } catch (eClick1) { break; }
        }
        var clickConfirmEnd = Date.now() + 1400;
        var clickConfirmed = false;
        while (Date.now() < clickConfirmEnd) {
          await sleep(devT.domClickStepMs);
          var afterCnt = readLdtCounterFromModal(md);
          if (beforeCnt >= 0 && afterCnt > beforeCnt) {
            clickConfirmed = true;
            break;
          }
          var nextBtn = findLdtBuyBtn(md);
          if (beforeCnt < 0 && nextBtn !== btn) {
            clickConfirmed = true;
            break;
          }
          if (nextBtn && nextBtn.disabled) break;
        }
        if (clickConfirmed) {
          bought++;
        } else {
          var afterCheck = readLdtCounterFromModal(md);
          if (beforeCnt >= 0 && afterCheck > beforeCnt) bought++;
          break;
        }
      }
    } finally {
      await closeModalCleanly(document.getElementById('modal'));
      stealthObj().leave();
      unlockModal();
    }
    return bought;
  }

  async function daTau(I) {
    if (A.cfg.thapNeDon || !I || I._fallback) return;
    if ((I.lvl | 0) < 20) return;
    if ((I.ldtMax | 0) > 0) {
      if ((I.ldtMua | 0) >= (I.ldtMax | 0)) {
        dayAdd('ldtMuaDone', 1);
      } else if (dayGet('ldtMuaDone') > 0) {
        dayClear('ldtMuaDone');
      }
    }

    // 1. Mua Lenh Bai Da Tau bang KNB khoa (chi mua sau khi da giu du KNB khoa cho full luot Lien Dau)
    var ldResv0 = getLienDauKnbkReserve(I);
    var serverHasLdtRem = ((I.ldtMax | 0) > 0 && (I.ldtMua | 0) < (I.ldtMax | 0));
    var ldtDoneToday = (!serverHasLdtRem && dayGet('ldtMuaDone') >= 1);
    if (A.cfg.ldtMua && !ldtDoneToday && !ldResv0.holdAll) {
      var devT = getCloudSafeDomTiming();
      var remKtc0 = Math.max(0, (I.ldtMax | 0) - (I.ldtMua | 0));
      var wantN0 = A.cfg.dt ? Math.min(need(I), remKtc0) : remKtc0;
      var gia0 = (I.gia && I.gia.ldt) || 20;
      var knbk0 = Math.max(0, (I.knbk | 0) - ldResv0.reserveKnbk);
      var k2kRem0 = ldResv0.reserveKnbk > 0 ? 0 : Math.max(0, (A.cfg.k2k | 0) - dayGet('k2k'));
      var canAffordNow0 = Math.floor(knbk0 / gia0);
      var canConvert0 = (k2kRem0 > 0) && ((I.knb | 0) >= 10 || (knbk0 + k2kRem0) >= gia0);
      if (wantN0 > 0 && (canAffordNow0 > 0 || canConvert0) && ready('ldt', 18000)) {
        var got = 0, doi = false;
        for (var i = 0; i < 3; i++) {
          var ldResvLoop = getLienDauKnbkReserve(I);
          if (ldResvLoop.holdAll) break;
          var remKtc = Math.max(0, (I.ldtMax | 0) - (I.ldtMua | 0));
          var needNow = A.cfg.dt ? Math.min(need(I), remKtc) : remKtc;
          if (needNow <= 0) break;
          var gia = (I.gia && I.gia.ldt) || 20;
          var knbkNow = Math.max(0, (I.knbk | 0) - ldResvLoop.reserveKnbk);
          var k2kRem = ldResvLoop.reserveKnbk > 0 ? 0 : Math.max(0, (A.cfg.k2k | 0) - dayGet('k2k'));
          var afford = Math.floor(knbkNow / gia);
          if (afford < needNow && !doi && k2kRem > 0 && (I.knb | 0) >= 10) {
            doi = true;
            var shortfall = needNow * gia - knbkNow;
            var conv = await k2k(shortfall);
            if (conv > 0) {
              var I3 = await info();
              if (I3 && !I3._fallback) I = I3;
              remKtc = Math.max(0, (I.ldtMax | 0) - (I.ldtMua | 0));
              needNow = A.cfg.dt ? Math.min(need(I), remKtc) : remKtc;
              ldResvLoop = getLienDauKnbkReserve(I);
              knbkNow = Math.max(0, (I.knbk | 0) - ldResvLoop.reserveKnbk);
              afford = Math.floor(knbkNow / gia);
            }
          }
          var buyN = Math.min(needNow, afford);
          if (buyN <= 0) break;
          var ldtMuaBefore = (I.ldtMua | 0);
          var r = await api('muaKtc', { k: 'ldt', n: buyN }, devT.apiActionMs);
          var I2 = await info();
          if (I2 && !I2._fallback) I = I2;
          var apiAdded = (r && r.ok && r.n > 0) ? (r.n | 0) : 0;
          var infoAdded = (!I._fallback) ? Math.max(0, (I.ldtMua | 0) - ldtMuaBefore) : 0;
          var roundBought = Math.max(apiAdded, infoAdded);
          if (roundBought <= 0 && !I._fallback) {
            var domBefore = (I.ldtMua | 0);
            var domGot = await buyLdtFromHiddenKtcDom(Math.min(buyN, 10));
            if (domGot > 0) {
              var I4 = await info();
              if (I4 && !I4._fallback) I = I4;
              var domInfoAdded = (!I._fallback) ? Math.max(0, (I.ldtMua | 0) - domBefore) : 0;
              roundBought = Math.max(domGot, domInfoAdded);
            }
          }
          if (roundBought > 0) got += roundBought;
          if ((I.ldtMax | 0) > 0 && (I.ldtMua | 0) >= (I.ldtMax | 0)) {
            dayAdd('ldtMuaDone', 1);
            break;
          }
          if (roundBought <= 0) break;
          var remAfter = A.cfg.dt ? Math.min(need(I), Math.max(0, (I.ldtMax | 0) - (I.ldtMua | 0))) : Math.max(0, (I.ldtMax | 0) - (I.ldtMua | 0));
          if (remAfter <= 0 || roundBought >= buyN) break;
        }
        if (got > 0) note('mua ' + got + ' Lệnh Bài Dã Tẩu (KNB khóa)');
      }
    }

    // 2. Binh Phuc Duyen Lo + Ruong Phuc Duyen - doc lap voi Da Tau/need(I), co la mo ngay
    if (A.cfg.pd && ready('pd_open', 25000)) {
      var p = I.pdl || {};
      if (p && ((p.cho | 0) >= 10 || (p.l && p.l.some(function (n) { return n > 0; })))) {
        var r4 = await api('pdl');
        if (r4 && r4.ok && (r4.dong || r4.fd)) {
          note('bình Phúc Duyên Lộ: ' + (r4.dong ? 'đóng hết, ' : '') + 'dùng hết (+' + (r4.fd | 0) + ' Phúc Duyên)');
        }
        var I4 = await info();
        if (I4) I = I4;
      }
      var mo = 0;
      var ruongTrongTui = (I.tui && (I.tui.ruongPd || I.tui.pdBox || I.tui.ruong)) ? (I.tui.ruongPd || I.tui.pdBox || I.tui.ruong | 0) : 0;
      for (var j = 0; j < 25 && ((I.fd | 0) >= 10 || ruongTrongTui > 0); j++) {
        var batchN = (I.fd | 0) >= 10 ? Math.min(20, Math.floor((I.fd | 0) / 10)) : Math.min(20, ruongTrongTui);
        if (batchN <= 0) break;
        var r5 = await api('ruong', { n: batchN });
        if (!r5 || !r5.ok || !(r5.n > 0)) break;
        mo += (r5.n | 0);
        if (ruongTrongTui > 0) ruongTrongTui = Math.max(0, ruongTrongTui - (r5.n | 0));
        var I5 = await info();
        if (!I5) break;
        I = I5;
      }
      if (mo > 0) note('mở hết ' + mo + ' Rương Phúc Duyên');
    }
  }
  async function muaLb(I) {
    var cap = A.cfg.lbMua | 0;
    var stDailyCap = A.cfg.stUseMax | 0;
    var stDailyRem = (stDailyCap > 0) ? Math.max(0, stDailyCap - dayGet('stDailyUsed')) : 9999;
    var dailyNeed = (!A.cfg.thapNeDon && A.cfg.st && stDailyRem > 0);
    var postInfo = getPostTowerStQuotaInfo(I);
    var postNeed = !!(postInfo.enabled && postInfo.rem > 0);
    if ((!dailyNeed && !postNeed) || cap <= 0 || (I.lb | 0) > 0 || (I.lvl | 0) < 20 || !ready('lb', 3 * 60000)) return;
    var remByQuota = postNeed ? postInfo.rem : stDailyRem;
    var n = Math.min(10, cap - dayGet('lb'), remByQuota, Math.max(0, (I.lbMax | 0) - (I.lbMua | 0)));
    if (n <= 0) return;
    var r = await api('muaLb', { n: n });
    if (r && r.ok && r.n > 0) {
      dayAdd('lb', r.n);
      if (typeof A.stLastLb === 'number') A.stLastLb += (r.n | 0);
      note('mua ' + r.n + ' Lệnh Bài Sát Thủ (' + (r.n * 100) + ' KNB)');
    }
  }

  async function doiNguyenLieuThua(I) {
    var rawItems = Array.isArray(A.cfg.doiNguyenLieu) ? A.cfg.doiNguyenLieu : [];
    var items = [];
    var seenEv = {};
    for (var ri = 0; ri < rawItems.length; ri++) {
      var rawName = String(rawItems[ri] || '').trim();
      if (!rawName || rawName === '__ALL_OTHERS__' || rawName === '*') continue;
      var rawKey = cleanUiLabel(rawName);
      if (rawKey === 'tieu hong bao') rawKey = 'hong bao';
      if (!rawKey || seenEv[rawKey]) continue;
      seenEv[rawKey] = true;
      items.push(rawName);
    }
    if (items.length === 0 || dayGet('evAllDone') > 0) return;

    var isDaiHongBao = function (name) {
      var lbl = cleanUiLabel(name || '');
      return lbl === 'dai hong bao' || lbl.indexOf('dai hong bao') >= 0;
    };

    var canChay = function () {
      if (!A.cfg.on || !ranh()) return false;
      if (A.st && (A.st.o !== 'game' || Date.now() - A.stT >= 90000)) return false;
      if (A.st && ['phoban', 'bosstuan', 'thap', 'tbk', 'baokho'].indexOf(A.st.noi) >= 0) return false;
      if (I.dg || I.tower || I.sat || I.dead) return false;
      return true;
    };
    if (!canChay() || (A.cool.evHongBao > Date.now()) || isModalLocked()) return;

    var truthEv = readServerTruth(I).event;
    if (truthEv.serverConfirmed && !truthEv.active) {
      A.dhbMissingDay = vnDay();
      A.evDomSyncedDay = vnDay();
      if (items.length > 0) {
        A.cool.evHongBao = Date.now() + 5 * 60000;
      }
      publishLiveTelemetry();
      return;
    }

    if (truthEv.active && truthEv.evObj && truthEv.evSt && Array.isArray(truthEv.doiArr) && Array.isArray(truthEv.qArr) &&
        window.H5 && typeof window.H5.call === 'function') {
      if (!ready('evHongBao', 35000)) return;
      try {
        var evKeyMap = { dhb: 'dai hong bao', hb: 'hong bao', ttsp: 'tien thao lo dac biet', tt: 'tien thao lo', qht: 'que hoa tuu' };
        var rpcPrefix = truthEv.key; // 'gs' or 'ng'
        var doiArr = truthEv.doiArr;
        var qArr = truthEv.qArr;
        var evObj = truthEv.evObj;
        var evSt = truthEv.evSt;
        var qMap = (evSt && evSt.q) ? evSt.q : {};
        var canPayMats = function (needEach) {
          for (var qi = 0; qi < qArr.length; qi++) {
            var qk = qArr[qi] && qArr[qi][0];
            if (!qk || ((qMap[qk] | 0) < needEach)) return false;
          }
          return true;
        };
        var rowCurCount = function (row) {
          var k = row[0], isSrv = !!row[4];
          return isSrv ? (((evObj.hbd && evObj.hbd[k]) | 0)) : (((evSt.doi && evSt.doi[k]) | 0));
        };
        var findDoiRow = function (wantName) {
          var want = cleanUiLabel(wantName);
          if (want === 'tieu hong bao') want = 'hong bao';
          for (var idx = 0; idx < doiArr.length; idx++) {
            var r = doiArr[idx];
            if (!r) continue;
            var lbl = evKeyMap[r[0]] || cleanUiLabel(r[0]);
            if (lbl === want || (isDaiHongBao(wantName) && r[0] === 'dhb')) {
              return { idx: idx, row: r, label: lbl };
            }
          }
          return null;
        };

        var execRpcItems = items.slice();

        A.evDomSyncedDay = vnDay();
        A.dhbMissingDay = '';
        var rpcSeen = 0, rpcAllMax = true;
        for (var ei = 0; ei < execRpcItems.length; ei++) {
          var itemName = execRpcItems[ei];
          var foundRow = findDoiRow(itemName);
          if (!foundRow) { rpcAllMax = false; continue; }
          var rObj = foundRow.row;
          var rKey = rObj[0], rNeed = rObj[1] | 0, rMax = rObj[3] | 0;
          rpcSeen++;
          var exchangedN = 0;
          while (rowCurCount(rObj) < rMax && canPayMats(rNeed) && canChay() && exchangedN < rMax) {
            try {
              var doiRes = await window.H5.call(rpcPrefix + '.doi', { i: foundRow.idx });
              if (!doiRes) break;
              for (var qj = 0; qj < qArr.length; qj++) {
                var mKey = qArr[qj] && qArr[qj][0];
                if (mKey) qMap[mKey] = Math.max(0, (qMap[mKey] | 0) - rNeed);
              }
              if (rObj[4]) {
                evObj.hbd = Object.assign({}, evObj.hbd || {}, { [rKey]: Math.min(rMax, rowCurCount(rObj) + 1) });
              } else {
                evSt.doi = Object.assign({}, evSt.doi || {}, { [rKey]: Math.min(rMax, rowCurCount(rObj) + 1) });
              }
              exchangedN++;
              await sleep(180);
            } catch (eDoiRpc) {
              break;
            }
          }
          if (exchangedN > 0) {
            note('Đã đổi ' + exchangedN + ' ' + itemName + ' (RPC Sự kiện)');
            if (rKey === 'dhb') {
              A.cool.use_dhb = 0;
              A.cool.use_dhb_tui = 0;
            }
            try {
              var infoRes = await window.H5.call(rpcPrefix + '.info', {});
              var applyFn = h5Get(rpcPrefix + 'Apply');
              if (typeof applyFn === 'function' && infoRes) applyFn(infoRes, h5Get('SLOT'));
            } catch (eRefEv) {}
          }
          var afterC = rowCurCount(rObj);
          if (rKey === 'dhb') daySet('evDhb', afterC);
          else if (rKey === 'hb') daySet('evHb', afterC);
          if (afterC < rMax) {
            rpcAllMax = false;
          }
        }
        if (rpcSeen === execRpcItems.length && rpcAllMax) {
          dayAdd('evAllDone', 1);
          note('[SuKien] Đã đổi đủ 100% các mục đã chọn hôm nay (server xác nhận)');
        } else if (rpcSeen > 0) {
          A.cool.evHongBao = Date.now() + 4 * 60000;
        }
        publishLiveTelemetry();
        return;
      } catch (eEvRpc) {}
    }

    var md = document.getElementById('modal');
    var gift = document.getElementById('giftBtn');
    if (!gift || !isVis(gift)) {
      var gCands = document.querySelectorAll('[data-open="gift"], [data-act="gift"], [title*="Phần thưởng" i], [aria-label*="Phần thưởng" i], button, [role="button"], .btn');
      for (var gi = 0; gi < gCands.length; gi++) {
        var gc = gCands[gi];
        if (!isVis(gc) || gc.disabled || (md && md.contains(gc))) continue;
        var gt = cleanUiLabel(gc.textContent || gc.getAttribute('title') || gc.getAttribute('aria-label') || '');
        if (gt === 'phan thuong' || (gt.indexOf('phan thuong') >= 0 && gt.length <= 22)) {
          gift = gc;
          break;
        }
      }
    }
    if (!md || !md.classList.contains('hidden') || !gift || gift.disabled) return;
    if (!ready('evHongBao', 45000)) return;

    var giftMo = function () {
      return !md.classList.contains('hidden') && !!(document.querySelector('#mBody #giftTabs') || document.getElementById('giftTabs'));
    };

    var findEventTab = function () {
      var tabs = document.querySelectorAll('#mBody #giftTabs button, #giftTabs button, #mBody [data-g]');
      var fixedTabs = ['diem danh', 'moc cap', 'phuc duyen', 'thanh tuu'];
      var fallbackEv = null;
      for (var ti = 0; ti < tabs.length; ti++) {
        var tb = tabs[ti];
        if (!tb || tb.disabled || !isVis(tb)) continue;
        var dg = String(tb.getAttribute('data-g') || '').toLowerCase();
        var lbl = cleanUiLabel(tb.textContent || '');
        if (lbl.indexOf('giang sinh') >= 0 || lbl.indexOf('noel') >= 0 || lbl.indexOf('su kien') >= 0 ||
            lbl.indexOf('nha giao') >= 0 || lbl.indexOf('tet') >= 0 || lbl.indexOf('trung thu') >= 0 ||
            dg === 'gs' || dg === 'noel' || dg === 'xmas' || dg === 'ng' || dg === 'ev' || dg === 'event' || dg === 'sk') {
          return tb;
        }
        if (lbl && fixedTabs.indexOf(lbl) < 0 && !fallbackEv) {
          fallbackEv = tb;
        }
      }
      return fallbackEv;
    };

    var tenCuaHang = function (row) {
      if (!row) return '';
      var span = row.querySelector('span');
      var src = span || row;
      var clone = src.cloneNode(true);
      var rm = clone.querySelectorAll('small, button');
      for (var r = 0; r < rm.length; r++) rm[r].remove();
      var na = cleanUiLabel(clone.textContent || '');
      na = na.replace(/\s+\d+\s+moi\s+loai[\s\S]*/, '');
      na = na.replace(/\s+\d+\s+\d+\s+hom\s+nay[\s\S]*/, '');
      return na.replace(/^\d+\s+/, '').trim();
    };

    var findExchangeBtnInRow = function (row) {
      if (!row) return null;
      var btns = row.querySelectorAll('button, [role="button"]');
      for (var j = 0; j < btns.length; j++) {
        var b = btns[j];
        if (!b) continue;
        var attrs = b.attributes || [];
        for (var ai = 0; ai < attrs.length; ai++) {
          var an = attrs[ai].name || '';
          var av = String(attrs[ai].value || '');
          if (an.indexOf('data-') === 0 && av.indexOf('doi:') === 0) return b;
        }
        var lbl = cleanUiLabel(b.textContent || '');
        if (lbl === 'doi' || lbl.indexOf('doi ') === 0) {
          var rTxt = noAccent(row.textContent || '');
          if (/\d+\s*\/\s*\d+\s+hom\s+nay/i.test(rTxt) || rTxt.indexOf('moi loai') >= 0) return b;
        }
      }
      return null;
    };

    var nutTheoTen = function (ten) {
      if (!giftMo()) return null;
      var want = cleanUiLabel(ten);
      var rows = document.querySelectorAll('#mBody .qrow');
      for (var i = 0; i < rows.length; i++) {
        var b = findExchangeBtnInRow(rows[i]);
        if (!b) continue;
        if (tenCuaHang(rows[i]) === want) return b;
      }
      var allBtns = document.querySelectorAll('#mBody button');
      for (var k = 0; k < allBtns.length; k++) {
        var bk = allBtns[k];
        if (cleanUiLabel(bk.textContent || '') !== 'doi') continue;
        var parentRow = bk.closest ? (bk.closest('.qrow, .row, .item, li, tr') || bk.parentElement) : bk.parentElement;
        if (!parentRow) continue;
        var pTxt = noAccent(parentRow.textContent || '');
        if (!/\d+\s*\/\s*\d+\s+hom\s+nay/i.test(pTxt)) continue;
        if (tenCuaHang(parentRow) === want) return bk;
      }
      return null;
    };

    var dem = function (b) {
      var row = b && b.closest ? (b.closest('.qrow, .row, .item, li, tr') || b.parentElement) : null;
      if (!row) return null;
      var s = row.querySelector('small');
      var m = s ? /(\d+)\s*\/\s*(\d+)\s+hom\s+nay/i.exec(noAccent(s.textContent || '')) : null;
      if (!m) m = /(\d+)\s*\/\s*(\d+)\s+hom\s+nay/i.exec(noAccent(row.textContent || ''));
      if (!m) return null;
      var n = Number(m[1]), mx = Number(m[2]);
      if (!isFinite(n) || !isFinite(mx)) return null;
      if (n !== Math.floor(n) || mx !== Math.floor(mx)) return null;
      if (n < 0 || n > mx || mx > 1000) return null;
      return { n: n, mx: mx };
    };

    var discoverAllExchangeNames = function () {
      if (!giftMo()) return [];
      var found = [];
      var seen = {};
      var addRow = function (row) {
        var nm = tenCuaHang(row);
        if (!nm || seen[nm]) return;
        seen[nm] = true;
        found.push(nm);
      };
      var rows = document.querySelectorAll('#mBody .qrow');
      for (var i = 0; i < rows.length; i++) {
        if (findExchangeBtnInRow(rows[i])) addRow(rows[i]);
      }
      var allBtns = document.querySelectorAll('#mBody button');
      for (var k = 0; k < allBtns.length; k++) {
        var bk = allBtns[k];
        if (cleanUiLabel(bk.textContent || '') !== 'doi') continue;
        var parentRow = bk.closest ? (bk.closest('.qrow, .row, .item, li, tr') || bk.parentElement) : bk.parentElement;
        if (!parentRow) continue;
        var pTxt = noAccent(parentRow.textContent || '');
        if (!/\d+\s*\/\s*\d+\s+hom\s+nay/i.test(pTxt)) continue;
        addRow(parentRow);
      }
      return found;
    };

    var anyNut = function () {
      for (var i = 0; i < items.length; i++) {
        if (nutTheoTen(items[i])) return true;
      }
      return false;
    };

    var cho = async function (tim) {
      var end = Date.now() + 3000;
      while (canChay() && !tim() && Date.now() < end) await sleep(100);
      return canChay() && tim();
    };

    if (!canChay()) return;
    lockModal(25000);
    stealthObj().enter();
    try {
      gift.click();
      if (!await cho(giftMo)) { A.cool.evHongBao = Date.now() + 2 * 60000; return; }
      var tab = findEventTab();
      if (!tab || tab.disabled) {
        A.cool.evHongBao = Date.now() + 5 * 60000;
        note('[SuKien] Khong tim thay tab Su kien trong Phan thuong');
        return;
      }
      if (!canChay()) return;
      tab.click();
      if (!await cho(anyNut)) {
        A.cool.evHongBao = Date.now() + 3 * 60000;
        note('[SuKien] Khong tim thay muc Doi nguyen lieu thua trong tab ' + cleanUiLabel(tab.textContent || ''));
        return;
      }

      var execItems = items.slice();

      var rowTheoTen = function (ten) {
        if (!giftMo()) return null;
        var want = cleanUiLabel(ten);
        var rows = document.querySelectorAll('#mBody .qrow, #mBody .row, #mBody .item, #mBody li, #mBody tr');
        for (var i = 0; i < rows.length; i++) {
          var r = rows[i];
          if (!r) continue;
          var rt = noAccent(r.textContent || '');
          if (rt.length > 260) continue;
          if (tenCuaHang(r) === want) return r;
        }
        return null;
      };

      var demFromRow = function (row) {
        if (!row) return null;
        var s = row.querySelector('small');
        var rawTxt = noAccent((s && s.textContent) || '') || noAccent(row.textContent || '');
        var m = /(\d+)\s*\/\s*(\d+)\s+hom\s+nay/i.exec(rawTxt) || /(\d+)\s*\/\s*(\d+)/i.exec(rawTxt);
        if (m) {
          var n = Number(m[1]), mx = Number(m[2]);
          if (isFinite(n) && isFinite(mx) && n >= 0 && n <= mx && mx > 0 && mx <= 1000) {
            return { n: n, mx: mx };
          }
        }
        if (/da\s*doi|het\s*luot|da\s*het/i.test(rawTxt)) return { n: 1, mx: 1 };
        return null;
      };

      A.evDomSyncedDay = vnDay();
      var evSeen = 0;
      var evAllMax = true;
      for (var q = 0; q < execItems.length; q++) {
        var ten = execItems[q];
        if (!canChay()) break;

        var b = nutTheoTen(ten);
        var info0 = dem(b);
        if (!b || info0 === null) {
          var rowFb = rowTheoTen(ten);
          var dFb = demFromRow(rowFb);
          if (dFb !== null) {
            if (isDaiHongBao(ten)) {
              daySet('evDhb', dFb.n);
              A.dhbMissingDay = '';
            } else if (cleanUiLabel(ten) === 'hong bao') {
              daySet('evHb', dFb.n);
            }
            evSeen++;
            if (dFb.n < dFb.mx) {
              evAllMax = false;
            }
          } else {
            evAllMax = false;
            if (isDaiHongBao(ten) && rowFb === null) {
              A.dhbMissCount = (A.dhbMissCount | 0) + 1;
              if (A.dhbMissCount >= 2) A.dhbMissingDay = vnDay();
            }
          }
          continue;
        }
        if (isDaiHongBao(ten)) {
          A.dhbMissCount = 0;
          A.dhbMissingDay = '';
        }

        var count = 0;
        while (b && !b.disabled && canChay() && count < 500) {
          var d0 = dem(b);
          if (d0 === null || d0.n >= d0.mx) break;
          var t0 = d0.n;
          try { if (b.scrollIntoView) b.scrollIntoView({ block: 'center' }); } catch (eSc) {}
          b.click();

          var endWait = Date.now() + 2600;
          var confirmed = false;
          while (Date.now() < endWait && canChay()) {
            await sleep(100);
            b = nutTheoTen(ten);
            var d1 = dem(b);
            if (d1 !== null && d1.n > t0) {
              confirmed = true;
              count += (d1.n - t0);
              break;
            }
            if (!b || b.disabled) {
              await sleep(220);
              b = nutTheoTen(ten);
              var d2 = dem(b);
              if (d2 !== null && d2.n > t0) {
                confirmed = true;
                count += (d2.n - t0);
              }
              break;
            }
          }
          if (!confirmed) {
            if (!b || b.disabled) break;
            A.cool.evHongBao = Date.now() + 2 * 60000;
            note('[SuKien] Chua doi them duoc ' + ten + ' (co the thieu nguyen lieu), bo qua');
            break;
          }
          await sleep(120);
        }
        if (count > 0) {
          if (isDaiHongBao(ten)) {
            A.cool.use_dhb = 0;
            A.cool.use_dhb_tui = 0;
          }
          note('Da doi ' + count + ' ' + ten + ' (Su kien Giang Sinh)');
        }
        var dAfter = dem(nutTheoTen(ten));
        if (dAfter !== null) {
          if (isDaiHongBao(ten)) daySet('evDhb', dAfter.n);
          else if (cleanUiLabel(ten) === 'hong bao') daySet('evHb', dAfter.n);
          evSeen++;
          if (dAfter.n < dAfter.mx) evAllMax = false;
        } else {
          evAllMax = false;
        }
      }
      if (evSeen === execItems.length && evAllMax) {
        dayAdd('evAllDone', 1);
        note('[SuKien] Da doi du 100% cac muc da chon hom nay -> bo qua toi 00:00');
      } else if (blockedByDaiHongBao) {
        A.cool.evHongBao = Date.now() + 3 * 60000;
      } else if (evSeen > 0) {
        A.cool.evHongBao = Date.now() + 8 * 60000;
      }
    } finally {
      await closeModalCleanly(md);
      stealthObj().leave();
      unlockModal();
      publishLiveTelemetry();
    }
  }

  async function suDungDaiHongBao(I) {
    if (A.cfg.dungDaiHongBao === false) return;
    if (!A.cfg.on || !ranh()) return;
    if (I && (I.dg || I.tower || I.sat || I.dead)) return;
    if (A.st && ['phoban', 'bosstuan', 'thap', 'tbk', 'baokho'].indexOf(A.st.noi) >= 0) return;
    if (isModalLocked()) return;

    var bagDhbCount = countDhbInBag(I);
    if (bagDhbCount > 0) {
      if (!ready('use_dhb_tui', 8000)) return;
    } else {
      if (!ready('use_dhb', 45000)) return;
    }

    var usedTotal = 0;
    try {
      // Phase 0 (Server-Truth): Mo truc tiep qua H5.call('hb.mo', { k: 'dhb', n }) khi co H5.st.amat
      var amatObj = window.H5 && window.H5.st && window.H5.st.amat;
      if (amatObj && typeof amatObj === 'object' && typeof window.H5.call === 'function') {
        var curDhb = Math.max(0, amatObj.dhb | 0);
        if (curDhb > 0 && !(window.H5.busy && window.H5.busy.hb)) {
          var totalKnbGain = 0;
          for (var gHb = 0; gHb < 25 && curDhb > 0; gHb++) {
            var nBatch = Math.min(10, curDhb);
            try {
              var hbRes = await window.H5.call('hb.mo', { k: 'dhb', n: nBatch });
              var amtsLen = (hbRes && Array.isArray(hbRes.amts) && hbRes.amts.length > 0) ? hbRes.amts.length : nBatch;
              usedTotal += amtsLen;
              totalKnbGain += (hbRes && (hbRes.amt | 0) > 0) ? (hbRes.amt | 0) : 0;
              if (hbRes && typeof hbRes.n === 'number' && window.H5.st && window.H5.st.amat) {
                window.H5.st.amat.dhb = Math.max(0, hbRes.n | 0);
                curDhb = window.H5.st.amat.dhb;
              } else {
                curDhb = Math.max(0, ((window.H5.st && window.H5.st.amat && (window.H5.st.amat.dhb | 0)) < curDhb)
                  ? (window.H5.st.amat.dhb | 0)
                  : (curDhb - amtsLen));
                if (window.H5.st && window.H5.st.amat) window.H5.st.amat.dhb = curDhb;
              }
              await sleep(220);
            } catch (eHbRpc) {
              break;
            }
          }
          if (usedTotal > 0) {
            note('🧧 Đã mở hết Đại Hồng Bao trong túi tài khoản (' + usedTotal + ' gói' + (totalKnbGain > 0 ? (', +' + totalKnbGain + ' KNB không khóa') : '') + ')');
            try {
              var Iafter0 = await info();
              if (Iafter0 && typeof Iafter0 === 'object') {
                Iafter0._fetchedAt = Date.now();
                A.info = Iafter0;
              }
            } catch (eInf0) {}
            publishLiveTelemetry();
            if (countDhbInBag(A.info) > 0) {
              A.cool.use_dhb_tui = 0;
            } else {
              A.cool.use_dhb = Date.now() + 60000;
            }
          }
          return;
        }
        return;
      }

      // Phase 1 (Fallback cu): Mo moi key DHB trong I.tui qua API
      var tuiSources = [(I && I.tui) ? I.tui : {}, (A.st && A.st.tui) ? A.st.tui : {}, (A.info && A.info.tui) ? A.info.tui : {}];
      var mergedTui = {};
      for (var ts = 0; ts < tuiSources.length; ts++) {
        var srcObj = tuiSources[ts];
        if (!srcObj || typeof srcObj !== 'object') continue;
        var sKeys = Object.keys(srcObj);
        for (var sk = 0; sk < sKeys.length; sk++) {
          var keyName = sKeys[sk];
          if ((srcObj[keyName] | 0) > (mergedTui[keyName] | 0)) mergedTui[keyName] = srcObj[keyName] | 0;
        }
      }
      var keys = Object.keys(mergedTui);
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        var rem = mergedTui[k] | 0;
        if (rem <= 0 || !isDhbTuiKey(k)) continue;
        for (var guard = 0; guard < 40 && rem > 0; guard++) {
          var r = await api('dungTui', { k: k, n: rem }, 4000);
          var gotN = (r && r.ok) ? (r.n | 0) : 0;
          if (gotN <= 0) break;
          usedTotal += gotN;
          rem = Math.max(0, rem - gotN);
          await sleep(140);
        }
      }

      // Phase 2: Quet DOM ruong/hanh trang (chi khi khong co H5.st.amat)
      var domUsed = 0;
      if (canRunHiddenConsumable()) {
        var bagRes = await scanAndUseOneFromHiddenBagDom('dhb', { useAll: true, maxUses: 100 });
        if (bagRes && bagRes.usedCount > 0) {
          domUsed = bagRes.usedCount | 0;
          usedTotal += domUsed;
        }
      }

      if (usedTotal > 0) {
        note('🧧 Đã mở hết Đại Hồng Bao trong rương/hành trang (' + usedTotal + ' lượt, nhận KNB không khóa)');
        try {
          var Iafter = await info();
          if (Iafter && typeof Iafter === 'object') {
            Iafter._fetchedAt = Date.now();
            A.info = Iafter;
          }
        } catch (eInf) {}
        publishLiveTelemetry();
        if (countDhbInBag(A.info) > 0 || domUsed >= 100) {
          A.cool.use_dhb_tui = 0;
          A.cool.use_dhb = 0;
        } else {
          A.cool.use_dhb = Date.now() + 90000;
        }
      }
    } catch (eDhb) {}
  }

  var KNB_GIA = 1e4, KNB_NGAY = 1000;
  var knbGhiLoi = false;

  function dongBoKnb(totalToday) {
    if (knbGhiLoi) return false;
    if (daySet('knb', Math.min(KNB_NGAY, totalToday))) return true;
    knbGhiLoi = true;
    note('không ghi được bộ đếm ngày — dừng mua KNB');
    return false;
  }

  var demKnb = function () { return Math.min(KNB_NGAY, dayGet('knb')); };
  var sanKnb = function () { return Math.max(0, A.cfg.knbGiu | 0) + (A.cfg.knbGiu > 0 ? KNB_GIA : 0); };

  async function choViMoi(t) {
    var end = Date.now() + 3200;
    while (A.stT <= t && Date.now() < end) await sleep(100);
    if (A.stT > t && Date.now() - A.stT <= 3000) return true;
    return false;
  }

  function isAfter0005Vn() {
    var v = new Date(Date.now() + 7 * 3600e3);
    return (v.getUTCHours() * 60 + v.getUTCMinutes()) >= 5;
  }

  function viKnb(I) {
    try {
      var charObj = window.H5 && window.H5.st && window.H5.st.char;
      if (charObj && typeof charObj.gold === 'number' && isFinite(charObj.gold) && charObj.gold >= 0) {
        return Math.floor(charObj.gold);
      }
      var gameS = h5Get('S');
      if (gameS && typeof gameS.gold === 'number' && isFinite(gameS.gold) && gameS.gold >= 0) {
        return Math.floor(gameS.gold);
      }
    } catch (eG1) {}
    var l = (A.st && typeof A.st.luong === 'number') ? A.st.luong :
      (I && typeof I.luong === 'number' ? I.luong : null);
    if (typeof l === 'number' && isFinite(l) && l >= 0) return Math.floor(l) * KNB_GIA;
    // Dự phòng đọc số vạn từ thanh HUD đỉnh màn hình (vd: "33.492 vạn")
    try {
      var nodes = document.querySelectorAll('span, div, b');
      var cap = Math.min(nodes.length, 220);
      for (var i = 0; i < cap; i++) {
        var el = nodes[i];
        if (!el || (el.children && el.children.length > 1)) continue;
        var txt = (el.textContent || '').trim();
        if (txt.length < 4 || txt.length > 24) continue;
        var m = /([\d.,]+)\s*v[aạ]n/i.exec(txt);
        if (m) {
          var van = Number(m[1].replace(/[.,]/g, ''));
          if (isFinite(van) && van >= 0) return Math.floor(van) * KNB_GIA;
        }
      }
    } catch (eV) {}
    return null;
  }

  async function moKtc() {
    var md = document.getElementById('modal');
    if (!md) return null;
    if (!md.classList.contains('hidden')) {
      if (document.querySelector('#mBody [data-ktc="knb"], #mBody [data-kb]')) return md;
      var curTxt = noAccent(md.textContent || '');
      if (curTxt.indexOf('ky tran cac') >= 0 || curTxt.indexOf('knb khoa') >= 0) return md;
      return null;
    }
    var ids = ['ktcBtn', 'bKtcT', 'u20ktc'];
    var nut = null;
    for (var i = 0; i < ids.length; i++) {
      var el = document.getElementById(ids[i]);
      if (el && isVis(el) && !el.disabled) { nut = el; break; }
    }
    if (!nut) {
      var attrKtc = document.querySelectorAll(
        '[data-act="ktc"], [data-open="ktc"], [onclick*="ktc" i], ' +
        '[title*="Kỳ Trân Các" i], [aria-label*="Kỳ Trân Các" i]'
      );
      for (var ak = 0; ak < attrKtc.length; ak++) {
        if (isVis(attrKtc[ak]) && !attrKtc[ak].disabled && (!md || !md.contains(attrKtc[ak]))) {
          nut = attrKtc[ak];
          break;
        }
      }
    }
    if (!nut) {
      var btns = document.querySelectorAll('button, [role="button"], a, .btn');
      for (var j = 0; j < btns.length; j++) {
        if (!isVis(btns[j]) || btns[j].disabled) continue;
        if (md && md.contains(btns[j])) continue;
        var bt = noAccent(btns[j].textContent || btns[j].getAttribute('title') || btns[j].getAttribute('aria-label') || '');
        if (bt === 'ky tran cac' || bt.indexOf('ky tran') === 0 || bt === 'ktc' || (bt.indexOf('ky tran cac') >= 0 && bt.length <= 24)) {
          nut = btns[j];
          break;
        }
      }
    }
    if (!nut) return null;
    try { nut.click(); } catch (e) { return null; }
    var end = Date.now() + 2000;
    while (md.classList.contains('hidden') && Date.now() < end) await sleep(100);
    if (!md.classList.contains('hidden')) {
      var mbEnd = Date.now() + 1200;
      while (Date.now() < mbEnd) {
        var mb = document.getElementById('mBody') || md;
        if ((mb.textContent || '').trim().length > 0 || mb.children.length > 0) break;
        await sleep(80);
      }
      return md;
    }
    if (ready('knbMo', 10 * 60000)) note('Kỳ Trân Các: không mở được bảng');
    return null;
  }

  function dongKtc(md, moAt) {
    var dungBang = function () {
      return document.querySelector('#mBody [data-ktc="knb"], #mBody [data-kb], #mBody');
    };
    if (!modalCuaTa(md, moAt, dungBang)) return;
    var x = document.getElementById('mClose');
    if (x) { try { x.click(); } catch (e) {} }
    if (!modalCuaTa(md, moAt, dungBang)) return;
    try { md.click(); } catch (e) {}
  }

  function timNutMuaKnbDom() {
    var mb = document.getElementById('mBody');
    if (!mb) return null;
    var direct = mb.querySelector('[data-ktc="knb"]');
    if (direct && isVis(direct)) return direct;
    var rows = mb.querySelectorAll('.kc, .shoprow, .qrow, .item, tr, div');
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      if (!isVis(row)) continue;
      var rt = noAccent(row.textContent || '');
      if (rt.indexOf('kim nguyen bao') < 0 || rt.length > 220) continue;
      if (rt.indexOf('knb khoa') >= 0 && rt.indexOf('doi knb') >= 0) continue;
      var btns = row.querySelectorAll('button, [role="button"]');
      for (var j = 0; j < btns.length; j++) {
        if (!isVis(btns[j])) continue;
        var bt = noAccent(btns[j].textContent || '');
        if (bt === 'mua' || bt.indexOf('mua') === 0) return btns[j];
      }
    }
    return direct;
  }

  function nutKnb() {
    var mb = document.getElementById('mBody');
    if (!mb) return null;
    var found = timNutMuaKnbDom();
    if (found) return found;
    var ts = mb.querySelectorAll('[data-kb]');
    for (var i = 0; i < ts.length; i++) {
      if (/Kim Nguyên Bảo/i.test(ts[i].textContent || '')) {
        try { ts[i].click(); } catch (e) {}
        break;
      }
    }
    return timNutMuaKnbDom();
  }

  async function moBangKnb() {
    var existing = timNutMuaKnbDom();
    if (existing) return existing;
    var mb = document.getElementById('mBody');
    if (!mb) return null;

    var tab = null;
    var kbTabs = mb.querySelectorAll('[data-kb]');
    for (var i = 0; i < kbTabs.length; i++) {
      var t = noAccent(kbTabs[i].textContent || '');
      if (t.indexOf('kim nguyen bao') >= 0) { tab = kbTabs[i]; break; }
    }
    if (!tab) {
      var allTabs = mb.querySelectorAll('button, [role="tab"], [role="button"], a, div, span');
      for (var j = 0; j < allTabs.length; j++) {
        if (!isVis(allTabs[j])) continue;
        var t2 = noAccent(allTabs[j].textContent || '');
        if (t2 === 'bang kim nguyen bao' || (t2.indexOf('kim nguyen bao') >= 0 && t2.length <= 28)) {
          tab = allTabs[j];
          break;
        }
      }
    }
    if (tab) {
      try { tab.click(); } catch (e) {}
      var end = Date.now() + 1600;
      while (Date.now() < end) {
        await sleep(100);
        var btn = timNutMuaKnbDom();
        if (btn) return btn;
      }
    }
    return timNutMuaKnbDom();
  }

  function ngayKnb(b) {
    var row = b && b.closest ? b.closest('.kc, .shoprow, .qrow, .item, tr, li, div') : null;
    var s = row && (row.querySelector('.kc-s') || row.querySelector('small'));
    var rawText = (s && s.textContent) || (row && row.textContent) || '';
    if (!rawText) {
      var mb = document.getElementById('mBody');
      if (mb) {
        var mbRows = mb.querySelectorAll('.kc, .shoprow, .qrow, .item, tr, li, div');
        for (var ri = 0; ri < mbRows.length; ri++) {
          var rt = noAccent(mbRows[ri].textContent || '');
          if (rt.indexOf('kim nguyen bao') >= 0 && rt.length <= 240) {
            rawText = mbRows[ri].textContent || '';
            row = mbRows[ri];
            break;
          }
        }
      }
    }
    var text = noAccent(rawText);
    var m = /hom\s+nay\s+da\s+doi\s+(\d+)(?![\d.])/i.exec(text) ||
      /da\s+(?:doi|mua)\s+(\d+)(?![\d.])/i.exec(text) ||
      /(?:^|[^\d.\-+])(\d+)\s*\/\s*1000\s*(?:hom\s+nay)?/i.exec(text) ||
      /(\d+)\s*\/\s*1000/i.exec(text);
    if (m) {
      var n = Number(m[1]);
      if (isFinite(n) && n === Math.floor(n) && n >= 0 && n <= KNB_NGAY) return n;
    }
    var mRem = /con(?:\s+lai)?\s*(\d+)\s*(?:\/\s*1000|knb)/i.exec(text);
    if (mRem) {
      var rem = Number(mRem[1]);
      if (isFinite(rem) && rem >= 0 && rem <= KNB_NGAY) return Math.max(0, KNB_NGAY - Math.floor(rem));
    }
    if (/het\s*luot|da\s*dat\s*gioi\s*han|da\s*het|da\s*du\s*1000/i.test(text)) {
      return KNB_NGAY;
    }
    if (b && b.disabled && text.indexOf('khong du') < 0 && text.indexOf('thieu bac') < 0 && text.indexOf('thieu luong') < 0) {
      return KNB_NGAY;
    }
    return null;
  }

  function khopNgayKnb(b) {
    var n = ngayKnb(b);
    if (n === null) return true;
    A.knbDomSyncedDay = vnDay();
    return dongBoKnb(n);
  }

  function findKnbQtyInput(buyBtn) {
    var roots = [document.getElementById('mBody'), document.getElementById('modal'), document.body];
    for (var r = 0; r < roots.length; r++) {
      var root = roots[r];
      if (!root) continue;
      var inps = root.querySelectorAll('input[type="number"], input[type="tel"], input[type="text"], input:not([type])');
      for (var i = inps.length - 1; i >= 0; i--) {
        var inp = inps[i];
        if (inp === buyBtn || inp.disabled || inp.readOnly || !isVis(inp)) continue;
        var id = (inp.id || '').toLowerCase();
        if (id === 'nau' || id === 'nap' || id === 'ngu' || id === 'ngp') continue;
        return inp;
      }
    }
    return null;
  }

  function findKnbConfirmButton(qtyInp, buyBtn) {
    var scope = (qtyInp && qtyInp.closest ? qtyInp.closest('#mBody, #modal, .modal, .dialog, [role="dialog"], form, div') : null) ||
      document.getElementById('modal') || document.body;
    var candidates = [];
    var searchRoots = [scope, document.getElementById('modal'), document.body];
    for (var s = 0; s < searchRoots.length; s++) {
      var sr = searchRoots[s];
      if (!sr) continue;
      var btns = sr.querySelectorAll('button, [role="button"], input[type="submit"], input[type="button"]');
      for (var i = 0; i < btns.length; i++) {
        var el = btns[i];
        if (el === buyBtn || el.disabled || !isVis(el)) continue;
        var t = noAccent(el.textContent || el.value || '');
        if (!t || t.length > 25) continue;
        if (t === 'huy' || t === 'dong' || t === 'bo qua' || t === 'mua') continue;
        var score = 0;
        if (t === 'doi') score = 200;
        else if (t === 'xac nhan' || t === 'dong y' || t === 'ok') score = 140;
        else if (t.indexOf('doi') === 0) score = 100;
        if (score > 0) candidates.push({ el: el, score: score });
      }
      if (candidates.length > 0) break;
    }
    candidates.sort(function (a, b) { return b.score - a.score; });
    return candidates.length > 0 ? candidates[0].el : null;
  }

  async function bamKnb(n, k0) {
    if (Date.now() - A.stT > 3000 && !await choViMoi(A.stT)) {
      await info();
    }
    var md = document.getElementById('modal');
    if (!md || md.classList.contains('hidden')) return 0;

    var mot = await moBangKnb();
    if (!khopNgayKnb(mot)) return 0;
    if (mot || document.getElementById('mBody')) A.knbDomSyncedDay = vnDay();
    if (!mot || mot.disabled) return 0;

    var truocRaw = ngayKnb(mot);
    var truoc = truocRaw !== null ? truocRaw : demKnb();
    var vi = viKnb(A.info);
    if (vi === null) {
      var Iinf = await info();
      vi = viKnb(Iinf);
    }
    if (vi === null) return 0;

    var targetBuy = Math.min(n, (A.cfg.knbMua | 0) - truoc, KNB_NGAY - truoc,
      Math.floor((vi - sanKnb()) / KNB_GIA));
    if (targetBuy <= 0) return 0;

    // 1. Ấn nút Mua -> chờ bảng điền số KNB (mặc định tối đa 1000/ngày) rồi ấn Đổi
    var stAt = A.stT;
    try { mot.click(); } catch (e) { return 0; }

    var qtyInp = null;
    var waitInpEnd = Date.now() + 1800;
    while (Date.now() < waitInpEnd) {
      qtyInp = findKnbQtyInput(mot);
      if (qtyInp) break;
      await sleep(100);
    }

    if (qtyInp) {
      if (!A.cfg.on || !ranh()) return 0;
      fillInp(qtyInp, String(targetBuy));
      await sleep(120);
      var doiBtn = findKnbConfirmButton(qtyInp, mot);
      if (doiBtn) {
        try { doiBtn.click(); } catch (e) {}
        var endWait = Date.now() + 5000;
        var confirmed = false, sau = null, got = 0;
        while (Date.now() < endWait) {
          if (!A.cfg.on || !ranh()) break;
          await sleep(140);
          var nBtn = timNutMuaKnbDom();
          sau = ngayKnb(nBtn);
          if (sau !== null && sau > truoc) {
            got = sau - truoc;
            confirmed = true;
            break;
          }
          if (!findKnbQtyInput(mot)) {
            var Ichk = await info();
            var kNow = (Ichk && typeof Ichk.knb === 'number') ? (Ichk.knb | 0) : k0;
            if (kNow > k0) {
              got = Math.min(targetBuy, kNow - k0);
              confirmed = true;
              break;
            }
          }
        }
        if (confirmed && got > 0) {
          var nextDayCount = (sau !== null) ? sau : (truoc + got);
          dongBoKnb(nextDayCount);
          return got;
        }
        note('KNB: đã điền ' + targetBuy + ' và bấm Đổi nhưng chưa xác nhận — thử lại sau');
        return 0;
      }
    }

    // 2. Dự phòng: Nếu không mở ô nhập số lượng mà giao dịch trực tiếp hoặc nút 100/10/1
    var afterClickCount = ngayKnb(nutKnb());
    if (afterClickCount !== null && afterClickCount > truoc) {
      dongBoKnb(afterClickCount);
      return afterClickCount - truoc;
    }

    var du = n, gotLegacy = 0;
    for (var i = 0; i < 300 && du > 0; i++) {
      if (!A.cfg.on || !(A.cfg.knbMua > 0) || !ranh()) break;
      if (A.st && (A.st.o !== 'game' || Date.now() - A.stT >= 90000)) break;
      if (A.st && ['phoban', 'bosstuan', 'thap'].indexOf(A.st.noi) >= 0) break;
      md = document.getElementById('modal');
      if (!md || md.classList.contains('hidden')) break;
      mot = nutKnb();
      if (!mot || !khopNgayKnb(mot)) break;
      var tCur = ngayKnb(mot);
      if (tCur === null) break;
      var viCur = viKnb(A.info);
      if (viCur === null) break;
      du = Math.min(n - gotLegacy, (A.cfg.knbMua | 0) - tCur, KNB_NGAY - tCur,
        Math.floor((viCur - sanKnb()) / KNB_GIA));
      if (du <= 0 || mot.disabled) break;
      var b100 = document.querySelector('#mBody [data-ktc100="knb"]');
      var b10 = document.querySelector('#mBody [data-ktc10="knb"]');
      var nut = null;
      if (du >= 100 && b100 && !b100.disabled) nut = b100;
      else if (du >= 10 && b10 && !b10.disabled) nut = b10;
      else if (!mot.disabled) nut = mot;
      if (!nut) break;

      stAt = A.stT;
      try { nut.click(); } catch (e) { break; }
      var endL = Date.now() + 5500;
      var xongL = false, sauL = null;
      while (Date.now() < endL) {
        if (!A.cfg.on || !ranh()) break;
        sauL = ngayKnb(nutKnb());
        if (sauL !== null && sauL > tCur) { xongL = true; break; }
        await sleep(100);
      }
      if (!xongL) {
        note('KNB: chưa xác nhận giao dịch — thử lại sau');
        break;
      }
      if (!dongBoKnb(sauL)) break;
      var delta = Math.max(0, sauL - tCur);
      gotLegacy += delta;
      du -= delta;
      if (A.stT <= stAt) await choViMoi(stAt);
    }
    return gotLegacy;
  }

  function findTheGiaoDichBuyButton(root) {
    if (!root) return null;
    var rows = root.querySelectorAll('.kc, .shoprow, .qrow, .item, tr, li, div');
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      if (!isVis(row)) continue;
      var nested = row.querySelectorAll ? row.querySelectorAll('.kc, .shoprow, .qrow, .item').length : 0;
      if (nested > 0) continue;
      var rt = noAccent(extractNodeMeta(row));
      if (!rt || rt.length > 220) continue;
      if (rt.indexOf('the giao dich') < 0) continue;
      // Bỏ qua thanh trạng thái buff ở phía trên (không có nút Mua)
      var btns = row.querySelectorAll('button, [role="button"], a');
      for (var j = 0; j < btns.length; j++) {
        if (!isVis(btns[j]) || btns[j].disabled) continue;
        var bt = noAccent(btns[j].textContent || '');
        if (bt === 'mua' || bt.indexOf('mua') === 0) return btns[j];
      }
    }
    return null;
  }

  function vnClockMeta(nowMs) {
    var v = new Date((nowMs || Date.now()) + 7 * 3600000);
    var curMin = v.getUTCHours() * 60 + v.getUTCMinutes();
    var vnDateStr = v.getUTCFullYear() + '-' + (v.getUTCMonth() + 1) + '-' + v.getUTCDate();
    return { curMin: curMin, vnDate: vnDateStr };
  }

  function formatVnHm(tsMs) {
    if (!tsMs || tsMs <= 0) return '';
    var d = new Date(tsMs + 7 * 3600000);
    var hh = String(d.getUTCHours()); if (hh.length < 2) hh = '0' + hh;
    var mm = String(d.getUTCMinutes()); if (mm.length < 2) mm = '0' + mm;
    var day = d.getUTCDate() + '/' + (d.getUTCMonth() + 1);
    return hh + ':' + mm + ' (' + day + ')';
  }

  function tgdLastBuyDayGet() {
    try { return String(localStorage.getItem(dayKey('tgdLastBuyDay')) || ''); } catch (e) { return ''; }
  }

  function tgdLastBuyDaySet(d) {
    try { localStorage.setItem(dayKey('tgdLastBuyDay'), String(d || '')); } catch (e) {}
  }

  function evaluateSmartTgdPolicy(I) {
    var now = Date.now();
    var tgdUntilMs = 0;
    try {
      var tgdBuf = window.H5 && window.H5.st && window.H5.st.char && window.H5.st.char.buf && window.H5.st.char.buf.tgd;
      if (tgdBuf && Number(tgdBuf.until) > 0) tgdUntilMs = Number(tgdBuf.until);
    } catch (eBuf) {}

    if (!A.cfg.theGiaoDich) {
      return {
        state: 'DISABLED',
        allowBuyTgd: false,
        allowKnbExchange: true,
        tgdUntilMs: tgdUntilMs,
        note: ''
      };
    }

    var clk = vnClockMeta(now);
    var lastBuyDay = tgdLastBuyDayGet();

    if (tgdUntilMs > now + 120000 || (lastBuyDay && lastBuyDay === clk.vnDate && dayGet('theGd') >= 1)) {
      return {
        state: 'ACTIVE',
        allowBuyTgd: false,
        allowKnbExchange: true,
        tgdUntilMs: tgdUntilMs,
        note: tgdUntilMs > now + 120000
          ? ('Thẻ GD đang còn hạn tới ' + formatVnHm(tgdUntilMs) + ' (có thể đổi & dồn KNB ngay).')
          : 'Thẻ GD hôm nay đã kích hoạt — mở khóa đổi & dồn KNB.'
      };
    }

    var truthKnb = readServerTruth(I).knb;
    var usedToday = truthKnb.used | 0;
    var knbDoneToday = !!(truthKnb.done || dayGet('knbDone') > 0);

    if (clk.curMin < 720) {
      return {
        state: 'WAIT_NOON',
        allowBuyTgd: false,
        allowKnbExchange: false,
        tgdUntilMs: tgdUntilMs,
        note: 'Chưa tới 12:00 trưa — tạm hoãn mua Thẻ GD & đổi KNB ngày để dồn sang 12:00 dùng chung 2 ngày (tiết kiệm 200 KNB khóa).'
      };
    }

    var alreadyBenefitedTodayBeforeExpiry = (lastBuyDay !== clk.vnDate) && (knbDoneToday || usedToday > 0 || dayGet('tgdFreeDayUsed') > 0);
    if (alreadyBenefitedTodayBeforeExpiry) {
      return {
        state: 'HOLD_NEXT_CYCLE',
        allowBuyTgd: false,
        allowKnbExchange: false,
        tgdUntilMs: tgdUntilMs,
        note: 'Thẻ GD chu kỳ trước đã hết hạn sau 12:00 — đang giữ KNB phát sinh lại để lượt 12h mới mua Thẻ GD & dồn 1 lần (tiết kiệm 200 KNB khóa).'
      };
    }

    var knbkNow = (typeof readKnbkNow === 'function') ? readKnbkNow(I) : null;
    if (typeof knbkNow === 'number' && knbkNow < 200 && dayGet('theGd') < 1) {
      return {
        state: 'WAIT_KNBK',
        allowBuyTgd: true,
        allowKnbExchange: false,
        tgdUntilMs: tgdUntilMs,
        note: 'Chưa đủ 200 KNB khóa (' + knbkNow + '/200) để mua Thẻ GD — tạm hoãn đổi KNB để tránh bị khóa.'
      };
    }

    return {
      state: 'BUY_NOW',
      allowBuyTgd: true,
      allowKnbExchange: false,
      tgdUntilMs: tgdUntilMs,
      note: 'Đã tới chu kỳ ≥ 12:00 — chuẩn bị mua Thẻ GD (200 KNB khóa) dùng 24h tới 12:00 ngày mai.'
    };
  }

  async function muaTheGiaoDich(I) {
    if (!A.cfg.on || !A.cfg.theGiaoDich) return;
    var policy = evaluateSmartTgdPolicy(I);
    if (policy.state === 'ACTIVE') {
      daySet('theGd', 1);
      if (tgdLastBuyDayGet() !== vnDay()) daySet('tgdFreeDayUsed', 1);
      return;
    }
    if (!policy.allowBuyTgd) {
      if (ready('smart_tgd_note', 45000) && policy.note) note('🛡️ ' + policy.note);
      return;
    }
    if (dayGet('theGd') >= 1) return;
    if (I && I.dead) return;
    if (!await ensureHiddenModalReady()) return;
    if (!ready('theGd', 35000)) return;

    var knbkBefore = (I && typeof I.knbk === 'number') ? (I.knbk | 0) : null;
    lockModal(28000);
    stealthObj().enter();
    var bought = false;
    var alreadyBoughtToday = false;
    var errMsg = '';
    try {
      var md = await moKtc();
      if (!md) return;
      await sleep(220);

      // 1. Kỳ Trân Các -> Bảng KNB khóa -> tab Giao dịch -> Thẻ Giao Dịch -> Mua -> nhập 1 -> Mua
      await moBangKnbKhoa(md);
      var buyBtn = findTheGiaoDichBuyButton(document.getElementById('mBody') || md);
      if (!buyBtn) {
        await clickKtcSubTab(md, ['giao dich']);
        var waitGdEnd = Date.now() + 1200;
        while (Date.now() < waitGdEnd) {
          buyBtn = findTheGiaoDichBuyButton(document.getElementById('mBody') || md);
          if (buyBtn) break;
          await sleep(90);
        }
      }
      if (!buyBtn) {
        var mbTabs = (document.getElementById('mBody') || md).querySelectorAll('[data-kb], [data-ktc-sub], [role="tab"], button, a');
        for (var ti = 0; ti < mbTabs.length; ti++) {
          var tb = mbTabs[ti];
          if (!isVis(tb) || tb.disabled) continue;
          var tTxt = stripCountText(tb.textContent || '');
          if (tTxt.indexOf('giao dich') >= 0) {
            try { if (tb.scrollIntoView) tb.scrollIntoView({ inline: 'center', block: 'nearest' }); } catch (eSc) {}
            try { tb.click(); } catch (eClickTab) {}
            await sleep(320);
            buyBtn = findTheGiaoDichBuyButton(document.getElementById('mBody') || md);
            if (buyBtn) break;
          }
        }
      }
      if (!buyBtn) return;

      buyBtn.click();
      var qtyInp = null;
      var waitInp = Date.now() + 2200;
      while (Date.now() < waitInp) {
        qtyInp = findKtcBuyQtyInput(buyBtn);
        if (qtyInp) break;
        await sleep(90);
      }

      if (qtyInp) {
        fillInp(qtyInp, '1');
        await sleep(100);
        var confirmBuyBtn = findKtcBuyConfirmButton(qtyInp, buyBtn);
        if (!confirmBuyBtn) return;
        confirmBuyBtn.click();

        var postEnd = Date.now() + 5000;
        var seenProcessing = false;
        while (Date.now() < postEnd) {
          await sleep(110);
          var dlgTxt = '';
          try {
            var dlg = (confirmBuyBtn.closest && confirmBuyBtn.closest('#cfModal, #confirmModal, #cModal, .confirm, [data-confirm], [role="dialog"], #modal')) || document.getElementById('modal');
            dlgTxt = noAccent(dlg ? dlg.textContent : '');
          } catch (eDlg) {}
          if (dlgTxt.indexOf('dang xu ly') >= 0) {
            seenProcessing = true;
            continue;
          }
          if (dlgTxt.indexOf('da mua') >= 0 || dlgTxt.indexOf('het luot') >= 0 || dlgTxt.indexOf('toi da') >= 0) {
            alreadyBoughtToday = true;
            break;
          }
          if (dlgTxt.indexOf('khong du') >= 0 || dlgTxt.indexOf('thieu') >= 0) {
            errMsg = 'chưa đủ 200 KNB khóa để mua Thẻ Giao Dịch';
            break;
          }
          if (!findKtcBuyQtyInput(buyBtn)) {
            if (seenProcessing || Date.now() > postEnd - 4400) {
              bought = true;
              break;
            }
          }
        }
      } else {
        await sleep(600);
        bought = true;
      }
    } finally {
      await closeModalCleanly(document.getElementById('modal'));
      stealthObj().leave();
      unlockModal();
    }

    if (alreadyBoughtToday) {
      daySet('theGd', 1);
      tgdLastBuyDaySet(vnDay());
      note('Thẻ Giao Dịch hôm nay đã mua trước đó — mở khóa mua KNB');
      return;
    }

    if (errMsg) {
      note(errMsg + ' (tạm hoãn mua KNB bằng tiền vạn)');
      return;
    }

    if (bought) {
      var I2 = await info();
      if (I2 && typeof I2.knbk === 'number' && knbkBefore !== null && (I2.knbk | 0) > knbkBefore - 200) {
        // Nếu server từ chối âm thầm khiến KNB khóa không giảm nhưng không báo lỗi, vẫn kiểm tra thêm nếu đã đổi thành công
        if ((I2.knbk | 0) < 200) {
          note('Thẻ Giao Dịch: chưa đủ 200 KNB khóa (tạm hoãn mua KNB)');
          return;
        }
      }
      daySet('theGd', 1);
      tgdLastBuyDaySet(vnDay());
      note('00:00:00: đã mua ẩn 1 Thẻ Giao Dịch (200 KNB khóa, hiệu lực 24h tới 12h ngày mai)');
    }
  }

  async function muaKnb(I) {
    var cap = A.cfg.knbMua | 0;
    if (knbGhiLoi || !A.cfg.on || cap <= 0 || (I.lvl | 0) < 20 || !ranh()) return;
    if (I.dg || I.tower || I.sat || I.dead) return;

    var smartTgdKnb = evaluateSmartTgdPolicy(I);
    if (A.cfg.theGiaoDich && !smartTgdKnb.allowKnbExchange) {
      if (ready('smart_tgd_hold_knb', 60000) && smartTgdKnb.note) {
        note('⏳ Hoãn đổi KNB: ' + smartTgdKnb.note);
      }
      publishLiveTelemetry();
      return;
    }

    var truthKnb = readServerTruth(I).knb;
    if (truthKnb.serverConfirmed) {
      dongBoKnb(truthKnb.used);
      A.knbDomSyncedDay = vnDay();
      if (truthKnb.done) {
        dayAdd('knbDone', 1);
        publishLiveTelemetry();
        return;
      } else if (dayGet('knbDone') > 0) {
        dayClear('knbDone');
      }
    } else if (dayGet('knbDone') > 0) {
      return;
    }

    var daMua = truthKnb.used;
    var con = Math.min(cap - daMua, KNB_NGAY - daMua, KNB_NGAY);
    if (truthKnb.srvRem !== null) {
      con = Math.min(con, truthKnb.srvRem);
    } else if (typeof I.knbCon === 'number' && isFinite(I.knbCon)) {
      con = Math.min(con, Math.max(0, I.knbCon | 0));
      A.knbDomSyncedDay = vnDay();
      if (I.knbCon <= 0) {
        dongBoKnb(Math.max(daMua, Math.min(cap, KNB_NGAY)));
        dayAdd('knbDone', 1);
        publishLiveTelemetry();
        return;
      }
    }
    if (con <= 0) {
      dayAdd('knbDone', 1);
      publishLiveTelemetry();
      return;
    }

    var vi = viKnb(I);
    if (vi === null) return;
    var affordable = Math.floor((vi - sanKnb()) / KNB_GIA);
    con = Math.min(con, affordable);
    if (con <= 0) {
      if (!truthKnb.serverConfirmed && A.knbDomSyncedDay !== vnDay() && ranh() && !isModalLocked() && ready('knbSyncProbe', 45000)) {
        var mdProbeCheck = document.getElementById('modal');
        if (mdProbeCheck && mdProbeCheck.classList.contains('hidden')) {
          lockModal(15000);
          stealthObj().enter();
          try {
            var mdP = await moKtc();
            if (mdP) {
              var motP = await moBangKnb();
              khopNgayKnb(motP);
              A.knbDomSyncedDay = vnDay();
            }
          } finally {
            await closeModalCleanly(document.getElementById('modal'));
            stealthObj().leave();
            unlockModal();
          }
          if (demKnb() >= Math.min(cap, KNB_NGAY)) {
            dayAdd('knbDone', 1);
            note('Kỳ Trân Các: phát hiện KNB hôm nay đã đủ (' + demKnb() + '/' + Math.min(cap, KNB_NGAY) + ')');
          }
          publishLiveTelemetry();
        }
      }
      return;
    }
    if (!ready('knb', 30000)) return;

    // Uu tien goi truc tiep RPC H5.call('knb.doi', { n }) (nhanh, chinh xac 100%, khong mo DOM)
    if (truthKnb.serverConfirmed && window.H5 && typeof window.H5.call === 'function' && window.H5.st && !(window.H5.busy && window.H5.busy.knb)) {
      try {
        var beforeUsed = (window.H5.st.knbDay && window.H5.st.knbDay.used) | 0;
        var rpcBuyRes = await window.H5.call('knb.doi', { n: con });
        if (rpcBuyRes && rpcBuyRes.knbDay) {
          window.H5.st.knbDay = rpcBuyRes.knbDay;
          if (rpcBuyRes.knbMua) window.H5.st.knbMua = rpcBuyRes.knbMua;
          var afterUsed = Math.max(beforeUsed, rpcBuyRes.knbDay.used | 0);
          var boughtRpc = Math.max(0, afterUsed - beforeUsed);
          dongBoKnb(afterUsed);
          if (readServerTruth(I).knb.done) dayAdd('knbDone', 1);
          if (boughtRpc > 0) {
            note('Mua ' + boughtRpc + (rpcBuyRes.khoa ? ' KNB khóa (chưa có Thẻ GD)' : ' KNB') + ' qua Kỳ Trân Các RPC (' + (boughtRpc * KNB_GIA).toLocaleString('vi-VN') + ' lượng)');
          }
          publishLiveTelemetry();
          return;
        }
      } catch (eKnbRpc) {
        if (ready('knb_rpc_err', 30000)) {
          note('[KNB RPC] ' + (eKnbRpc && (eKnbRpc.msg || eKnbRpc.message) ? (eKnbRpc.msg || eKnbRpc.message) : 'thu lai KTC'));
        }
      }
    }

    var n = con;
    var k0 = I.knb | 0;
    var got = 0;

    if (!ranh() || isModalLocked()) return;
    var mdCheck = document.getElementById('modal');
    if (!mdCheck || !mdCheck.classList.contains('hidden')) return;
    var I1 = await info();
    if (!I1 || I1.dg || I1.tower || I1.sat || I1.dead) return;
    var vi1 = viKnb(I1);
    if (vi1 === null) return;
    n = Math.min(n, (A.cfg.knbMua | 0) - demKnb(), KNB_NGAY - demKnb(),
      Math.floor((vi1 - sanKnb()) / KNB_GIA));
    if (typeof I1.knbCon === 'number' && isFinite(I1.knbCon)) n = Math.min(n, Math.max(0, I1.knbCon | 0));
    if (n <= 0 || !ranh() || isModalLocked()) return;
    if (A.st && A.st.o && A.st.o !== 'game' && (Date.now() - A.stT < 90000)) return;
    if (!A.cfg.on || (A.cfg.knbMua | 0) <= 0) return;

    lockModal(25000);
    stealthObj().enter();
    try {
      var md = await moKtc();
      if (!md) return;
      got = await bamKnb(n, k0);
    } finally {
      await closeModalCleanly(document.getElementById('modal'));
      stealthObj().leave();
      unlockModal();
    }

    if (demKnb() >= Math.min(cap, KNB_NGAY)) {
      dayAdd('knbDone', 1);
    }
    publishLiveTelemetry();

    if (knbGhiLoi || got <= 0) return;

    var I2 = await info();
    var lech = (I2 && typeof I2.knb === 'number') ? (I2.knb | 0) - k0 : 0;
    var that = Math.max(lech, got);
    if (that > 0) {
      var soLuong = (that * KNB_GIA).toLocaleString('vi-VN');
      note('mua ẩn trọn vẹn ' + that + ' KNB (' + soLuong + ' lượng)');
      if (demKnb() >= Math.min(cap, KNB_NGAY) || (I2 && typeof I2.knbCon === 'number' && I2.knbCon <= 0)) dayAdd('knbDone', 1);
    } else if (ready('knbIm', 15 * 60000)) {
      note('Kỳ Trân Các: đã bấm mua nhưng chưa thấy KNB tăng — kiểm tra lại');
    }
  }

  async function syncKnbNow() {
    if (!A.cfg.on || (A.cfg.knbMua | 0) <= 0) return;
    var cap = Math.min(A.cfg.knbMua | 0, KNB_NGAY);
    if (demKnb() >= cap) return;
    var waitBusyEnd = Date.now() + 12000;
    while (A.busy && Date.now() < waitBusyEnd) {
      await sleep(200);
    }
    if (A.busy) {
      A.pendingTick = true;
      return;
    }
    A.busy = true;
    A.busySince = Date.now();
    try {
      A.knbSyncUntil = Date.now() + 35000;
      delete A.cool.knb;
      for (var attempt = 0; attempt < 2; attempt++) {
        if (!A.cfg.on || demKnb() >= cap) break;
        var I = await info();
        if (!I || I.dg || I.tower || I.sat || I.dead) break;
        delete A.cool.knb;
        await muaKnb(I);
        if (demKnb() >= cap) break;
        await sleep(1500);
      }
    } finally {
      A.busy = false;
      A.busySince = 0;
      if (A.pendingTick) {
        A.pendingTick = false;
        setTimeout(function () { tick().catch(function () {}); }, 250);
      }
    }
  }

  function getHpMpRatio(I) {
    var hpRatio = 1.0, mpRatio = 1.0;
    try {
      var s = (A.st && Date.now() - A.stT < 15000) ? A.st : null;
      var hp = (s && typeof s.hp === 'number') ? s.hp : (typeof I.hp === 'number' ? I.hp : null);
      var maxHp = (s && typeof s.maxHp === 'number' && s.maxHp > 0) ? s.maxHp : ((I && typeof I.maxHp === 'number' && I.maxHp > 0) ? I.maxHp : null);
      if (hp !== null && maxHp) hpRatio = Math.max(0, Math.min(1, hp / maxHp));
      else if (s && typeof s.hpPct === 'number') hpRatio = Math.max(0, Math.min(1, s.hpPct > 1 ? s.hpPct / 100 : s.hpPct));

      var mp = (s && typeof s.mp === 'number') ? s.mp : (typeof I.mp === 'number' ? I.mp : null);
      var maxMp = (s && typeof s.maxMp === 'number' && s.maxMp > 0) ? s.maxMp : ((I && typeof I.maxMp === 'number' && I.maxMp > 0) ? I.maxMp : null);
      if (mp !== null && maxMp) mpRatio = Math.max(0, Math.min(1, mp / maxMp));
      else if (s && typeof s.mpPct === 'number') mpRatio = Math.max(0, Math.min(1, s.mpPct > 1 ? s.mpPct / 100 : s.mpPct));
    } catch (eR) {}
    return { hp: hpRatio, mp: mpRatio };
  }

  function hasHeavyInjury(I) {
    try {
      if (I && (I.dead || I.trongThuong || I.injured)) return true;
      if (A.st && Date.now() - A.stT < 15000) {
        if (A.st.dead || A.st.trongThuong || A.st.injured) return true;
        if (typeof A.st.hp === 'number' && A.st.hp <= 0) return true;
      }
    } catch (eIn) {}
    return false;
  }

  function updateTowerTelemetry(now, I, inTowerNow) {
    var tm = A.towerMetric;
    var curFloor = 0;
    try {
      var stg = document.getElementById('stageLbl');
      var m = stg ? /(\d+)/.exec(stg.textContent || '') : null;
      if (m) curFloor = Number(m[1]) || 0;
      if (!curFloor && A.st && (A.st.thapFloor || A.st.floor || A.st.tang)) curFloor = Number(A.st.thapFloor || A.st.floor || A.st.tang) || 0;
      if (!curFloor && I && (I.thapFloor || I.floor || I.tang)) curFloor = Number(I.thapFloor || I.floor || I.tang) || 0;
    } catch (eT) {}

    if (inTowerNow) {
      if (!tm.wasInTower) {
        tm.wasInTower = true;
        var outMins = tm.leftTowerAt > 0 ? Math.max(0, Math.round((now - tm.leftTowerAt) / 60000)) : 0;
        var twSnapEnter = (typeof readExactTowerSnapshot === 'function') ? readExactTowerSnapshot() : null;
        var enterTodayTxt = (twSnapEnter && twSnapEnter.today >= 0) ? (' · ' + twSnapEnter.today + '/' + (twSnapEnter.max || 1000)) : '';
        var enterModeLbl = (typeof getTowerModeLabelJs === 'function') ? getTowerModeLabelJs(I) : 'Đánh bình thường';
        if (curFloor > 0 && tm.floor > 0 && curFloor < tm.floor) {
          // Vào lại tầng thấp hơn -> đo lại từ đầu nhưng vẫn giữ mốc tham chiếu lần trước (prevFloor / prevSecPerFloor)
          tm.prevFloor = tm.floor;
          tm.prevSecPerFloor = tm.secPerFloor;
          tm.floor = curFloor;
          tm.floorEnteredAt = now;
          note('🏔️ Vào lại Tháp tầng ' + curFloor + enterTodayTxt + ' (lần trước: tầng ' + tm.prevFloor + ', ngoài Tháp ' + outMins + 'p · ' + enterModeLbl + ')');
        } else {
          tm.floorEnteredAt = now;
          if (curFloor > 0) tm.floor = curFloor;
          if (ready('tw_enter_note', 6000)) {
            note('🏔️ Vào Leo Tháp' + (tm.floor > 0 ? (' tầng ' + tm.floor) : '') + enterTodayTxt + ' (' + enterModeLbl + ')');
          }
        }
        tm.leftTowerAt = 0;
        A.towerOutsideFailStreak = 0;
      } else if (curFloor > 0) {
        if (tm.floor > 0 && curFloor > tm.floor) {
          var elapsedSec = Math.max(1, Math.round((now - (tm.floorEnteredAt || now)) / 1000));
          tm.secPerFloor = elapsedSec;
          var runMins = Math.max(0.5, (now - (A.started || now - 60000)) / 60000);
          tm.floorsPer30m = Math.round((curFloor / runMins) * 30 * 10) / 10;
          tm.floorEnteredAt = now;
        }
        tm.floor = curFloor;
        if (ready('tw_progress_note', 60000)) {
          var twSnapProg = (typeof readExactTowerSnapshot === 'function') ? readExactTowerSnapshot() : null;
          var progTxt = (twSnapProg && twSnapProg.today >= 0) ? (' (' + twSnapProg.today + '/' + (twSnapProg.max || 1000) + ')') : '';
          var fpmVal = tm.secPerFloor > 0 ? (Math.round((60 / tm.secPerFloor) * 10) / 10) : 0;
          note('📊 Đang Leo Tháp: tầng ' + curFloor + progTxt + (fpmVal > 0 ? (' · ~' + fpmVal + ' tầng/phút') : ''));
        }
      }
    } else {
      if (tm.wasInTower) {
        tm.wasInTower = false;
        tm.leftTowerAt = now;
        if (A._expectedMode === 'tower' && A.cfg.on && ready('tw_left_warn', 6000)) {
          var deadNow = hasHeavyInjury(I);
          note(deadNow
            ? ('💀 Nhân vật gục/trọng thương khi Leo Tháp' + (tm.floor > 0 ? (' tầng ' + tm.floor) : '') + ' -> hồi phục nhanh & quay lại Tháp ngay!')
            : ('⚠️ Nhân vật vừa rời map Tháp' + (tm.floor > 0 ? (' tầng ' + tm.floor) : '') + ' -> kiểm tra & ép quay lại Tháp ngay!'));
        }
      }
      if (tm.floor > 0 && tm.leftTowerAt > 0) {
        var outsideMin = Math.max(0, Math.floor((now - tm.leftTowerAt) / 60000));
        var prevTag = tm.prevFloor > 0 ? (' · lần trước T' + tm.prevFloor) : '';
        var spdTag = tm.secPerFloor > 0 ? (tm.secPerFloor + 's/tầng · ') : '';
        A.last = '🤖 Tháp T' + tm.floor + ' (' + spdTag + 'ngoài Tháp ' + outsideMin + ' phút' + prevTag + ')';
      }
    }
  }

  // Danh sách nhóm bản đồ luyện công & thư mục con cấp độ / khu vực trong game
  var TRAINING_MAP_GROUPS = {
    'ba lang huyen': '',
    'hoa son': 'hoa son',
    'nga my phai': 'hoa son',
    'thien nhan giao tang 1': 'hoa son',
    'me cung day gieng': 'hoa son',
    'con lon phai': 'hoa son',
    'ngu doc giao': 'hoa son',
    'kiem cac tay bac': 'kiem cac tay bac',
    'manh ho dong': 'kiem cac tay bac',
    'hoa lang dong': 'kiem cac tay bac',
    'thuc cuong son': 'thuc cuong son',
    'tuyet bao dong tang 1': 'thuc cuong son',
    'yen tu dong': 'thuc cuong son',
    'me cung nhap mon': 'thuc cuong son',
    'diem thuong dong tang 1': 'diem thuong dong tang 1',
    'thien tam dong': 'thien tam dong',
    'day dong dinh ho tang 2': 'thien tam dong',
    'bang huyet dong': 'thien tam dong',
    'hoanh son phai': 'hoanh son phai',
    'lam du quan': 'lam du quan',
    'son bao dong': 'lam du quan',
    'linh coc dong': 'lam du quan',
    'chan nui truong bach': 'chan nui truong bach',
    'vu lang dong': 'chan nui truong bach',
    'phi thien dong': 'chan nui truong bach',
    'phu dung dong': 'chan nui truong bach',
    'nhan thach dong': 'chan nui truong bach',
    'sa mac son dong 1': 'sa mac son dong 1',
    'can vien dong': 'sa mac son dong 1',
    'khoa lang dong': 'sa mac son dong 1',
    'truong bach son nam': 'truong bach son nam',
    'truong bach son bac': 'truong bach son nam',
    'phong lang do': '',
    'mac bac thao nguyen': 'Vi sơn đảo',
    'vi son dao': 'Vi sơn đảo'
  };

  var KNOWN_CITY_NAMES = [
    'tuong duong', 'bien kinh', 'lam an', 'thanh do', 'duong chau',
    'dai ly', 'phuong tuong', 'ba lang', 'thong thien', 'ban do'
  ];

  function normalizeMapCompareKey(raw) {
    return noAccent(raw || '')
      .replace(/\[[^\]]*\]/g, ' ')
      .replace(/\([^)]*\)/g, ' ')
      .replace(/\bc[aấ]p\s*\d+[\s–-]*\d*\b/gi, ' ')
      .replace(/^[+\-•·*>,\s]+/, '')
      .replace(/\.+$/, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function simulateMousePointerClick(el) {
    if (!el) return false;
    var ok = false;
    try {
      var rect = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
      var hasRect = !!(rect && rect.width > 0 && rect.height > 0);
      var cx = hasRect ? Math.round(rect.left + rect.width * 0.5) : 10;
      var cy = hasRect ? Math.round(rect.top + rect.height * 0.5) : 10;

      if (typeof el.focus === 'function') {
        try { el.focus({ preventScroll: true }); } catch (eF1) { try { el.focus(); } catch (eF2) {} }
      }

      if (typeof PointerEvent === 'function') {
        try {
          el.dispatchEvent(new PointerEvent('pointerover', {
            view: window, bubbles: true, cancelable: true, composed: true,
            clientX: cx, clientY: cy, button: 0, buttons: 0, pointerId: 1, pointerType: 'mouse', isPrimary: true
          }));
          el.dispatchEvent(new PointerEvent('pointerenter', {
            view: window, bubbles: false, cancelable: false, composed: true,
            clientX: cx, clientY: cy, button: 0, buttons: 0, pointerId: 1, pointerType: 'mouse', isPrimary: true
          }));
          el.dispatchEvent(new PointerEvent('pointerdown', {
            view: window, bubbles: true, cancelable: true, composed: true,
            clientX: cx, clientY: cy, button: 0, buttons: 1, pointerId: 1, pointerType: 'mouse', isPrimary: true
          }));
        } catch (eP1) {}
      }

      el.dispatchEvent(new MouseEvent('mouseover', {
        view: window, bubbles: true, cancelable: true, composed: true,
        clientX: cx, clientY: cy, button: 0, buttons: 0
      }));
      el.dispatchEvent(new MouseEvent('mouseenter', {
        view: window, bubbles: false, cancelable: false, composed: true,
        clientX: cx, clientY: cy, button: 0, buttons: 0
      }));
      el.dispatchEvent(new MouseEvent('mousedown', {
        view: window, bubbles: true, cancelable: true, composed: true,
        clientX: cx, clientY: cy, button: 0, buttons: 1
      }));

      if (typeof PointerEvent === 'function') {
        try {
          el.dispatchEvent(new PointerEvent('pointerup', {
            view: window, bubbles: true, cancelable: true, composed: true,
            clientX: cx, clientY: cy, button: 0, buttons: 0, pointerId: 1, pointerType: 'mouse', isPrimary: true
          }));
        } catch (eP2) {}
      }

      el.dispatchEvent(new MouseEvent('mouseup', {
        view: window, bubbles: true, cancelable: true, composed: true,
        clientX: cx, clientY: cy, button: 0, buttons: 0
      }));

      if (typeof el.click === 'function') {
        el.click();
      }
      el.dispatchEvent(new MouseEvent('click', {
        view: window, bubbles: true, cancelable: true, composed: true,
        clientX: cx, clientY: cy, button: 0, buttons: 0
      }));

      if (typeof el.onclick === 'function') {
        try { el.onclick.call(el, new MouseEvent('click', { view: window, bubbles: true, cancelable: true, clientX: cx, clientY: cy })); } catch (eInline) {}
      }
      ok = true;
    } catch (eSim) {
      try { if (typeof el.click === 'function') { el.click(); ok = true; } } catch (eSimFb) {}
    }
    return ok;
  }

  function dispatchRealUiClick(el) {
    if (!el) return false;
    var ok = simulateMousePointerClick(el);
    try {
      var cur = el.parentElement;
      var depth = 0;
      while (cur && cur !== document.body && depth < 4) {
        var tag = (cur.tagName || '').toUpperCase();
        var hasClickAttr = cur.hasAttribute && (
          cur.hasAttribute('onclick') || cur.hasAttribute('data-map') ||
          cur.hasAttribute('data-id') || cur.hasAttribute('data-value') ||
          cur.getAttribute('role') === 'button'
        );
        if (tag === 'BUTTON' || tag === 'A' || tag === 'LI' || hasClickAttr || typeof cur.onclick === 'function') {
          if (isVis(cur) && !cur.disabled) {
            simulateMousePointerClick(cur);
            ok = true;
          }
        }
        cur = cur.parentElement;
        depth++;
      }
    } catch (eAnc) {}
    return ok;
  }

  function findMapPickerButton() {
    try {
      var md = document.getElementById('modal');
      var directIds = ['mapBtn', 'mMapBtn', 'btnMap', 'mapSelBtn', 'mapNameBtn', 'u20map', 'curMapBtn', 'mapLbl', 'curMap', 'mapSwitchBtn', 'bMap'];
      for (var i = 0; i < directIds.length; i++) {
        var el = document.getElementById(directIds[i]);
        if (el && isVis(el) && !el.disabled && (!md || !md.contains(el))) return el;
      }
      var attrEls = document.querySelectorAll('[data-open="map"], [data-act="map"], [data-map], [onclick*="map" i], [title*="Bản đồ" i], [aria-label*="Bản đồ" i]');
      for (var ai = 0; ai < attrEls.length; ai++) {
        var ae = attrEls[ai];
        if (ae && isVis(ae) && !ae.disabled && (!md || !md.contains(ae)) && ae.id !== 'vlmAuto') {
          var at = noAccent(ae.textContent || '');
          if (at.indexOf('hoa binh') < 0 && at.indexOf('che do') < 0) return ae;
        }
      }
      var winW = window.innerWidth || 800;
      var winH = window.innerHeight || 480;
      var els = document.querySelectorAll('button, [role="button"], .btn, a, div, span');
      var best = null, bestScore = -1;
      var cap = Math.min(els.length, 520);
      for (var bi = 0; bi < cap; bi++) {
        var b = els[bi];
        if (!b || !isVis(b) || b.disabled || b.id === 'vlmAuto' || b.id === 'mswBtn') continue;
        if (b.children && b.children.length > 3) continue;
        if (md && md.contains(b)) continue;
        if (b.closest && b.closest('#tabs, #chatLines, #u20lines, #logBox, #u20log, #modeSw, #mswMenu')) continue;
        var rect = b.getBoundingClientRect ? b.getBoundingClientRect() : null;
        if (!rect || rect.width < 24 || rect.height < 12 || rect.width > 280 || rect.height > 64) continue;
        if (rect.right < winW * 0.45 || rect.top < 8 || rect.top > winH * 0.65) continue;
        var rawText = (b.textContent || '').trim();
        var t = normalizeMapCompareKey(rawText);
        if (!t || t.length < 2 || t.length > 42) continue;
        if (/^[\d.,\s/k%]+$/.test(t)) continue;
        if (t.indexOf('hoa binh') >= 0 || t.indexOf('auto') >= 0 || t.indexOf('xuong ngua') >= 0 ||
            t.indexOf('len ngua') >= 0 || t.indexOf('xoay chieu') >= 0 || t.indexOf('che do') >= 0 ||
            t.indexOf('pk') === 0 || t.indexOf('do sat') >= 0 || t.indexOf('luc tay') >= 0 ||
            t.indexOf('van') === t.length - 3) continue;

        var score = 0;
        if (t.indexOf('mac bac') === 0 || t.indexOf('vi son') === 0) { score = 260; }
        for (var mk in TRAINING_MAP_GROUPS) {
          if (mk === t || (t.length >= 3 && mk.indexOf(t) === 0)) { score = 250; break; }
        }
        if (score === 0) {
          for (var ci = 0; ci < KNOWN_CITY_NAMES.length; ci++) {
            if (t.indexOf(KNOWN_CITY_NAMES[ci]) >= 0) { score = 200; break; }
          }
        }
        if (score === 0 && (b.tagName === 'BUTTON' || b.getAttribute('role') === 'button') && rawText.indexOf('...') >= 0) {
          score = 135;
        }
        if (score > bestScore) { bestScore = score; best = b; }
      }
      return bestScore >= 120 ? best : null;
    } catch (eMapBtn) {}
    return null;
  }

  function findOpenMapListContainer() {
    try {
      var winW = window.innerWidth || 800;
      var winH = window.innerHeight || 480;
      var cands = document.querySelectorAll('#mapModal, #mapList, #mapPop, #mapMenu, .popup, .modal, [role="dialog"], div, section, ul');
      var best = null;
      var bestArea = 999999999;
      var cap = Math.min(cands.length, 650);
      for (var i = 0; i < cap; i++) {
        var el = cands[i];
        if (!el || !isVis(el) || el.id === 'vlmAuto' || el === document.body || el === document.documentElement) continue;
        var rect = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
        if (!rect || rect.width < 140 || rect.height < 110) continue;
        if (rect.width >= winW * 0.94 && rect.height >= winH * 0.94) continue;
        var txt = noAccent(el.textContent || '');
        if (!txt || txt.length < 24) continue;
        var hits = 0;
        if (txt.indexOf('mac bac thao nguyen') >= 0 && txt.indexOf('vi son dao') >= 0) hits += 2;
        if (txt.indexOf('130') >= 0 && txt.indexOf('140') >= 0) hits += 1;
        if (txt.indexOf('phong lang do') >= 0) hits += 1;
        if (txt.indexOf('truong bach son') >= 0) hits += 1;
        if (txt.indexOf('sa mac son dong') >= 0) hits += 1;
        if (txt.indexOf('ban do luyen cong') >= 0 || txt.indexOf('chon ban do') >= 0) hits += 2;
        if (hits >= 2) {
          var area = rect.width * rect.height;
          if (area < bestArea) {
            bestArea = area;
            best = el;
          }
        }
      }
      if (best) return best;
    } catch (eFindPop) {}
    return null;
  }

  function isAlreadyOnTrainingMap(I, targetMapName) {
    var rawNA = noAccent(targetMapName || '').replace(/\s+/g, ' ').trim();
    var isViSon = rawNA.indexOf('vi son') >= 0 || rawNA.indexOf('son dao') >= 0;
    var isMacBac = rawNA.indexOf('mac bac') >= 0 || rawNA.indexOf('thao nguyen') >= 0;
    var want = isViSon ? 'vi son dao' : (isMacBac ? 'mac bac thao nguyen' : normalizeMapCompareKey(targetMapName || ''));
    if (!want) return true;
    try {
      var pickerBtn = findMapPickerButton();
      if (pickerBtn && isVis(pickerBtn)) {
        var btnKey = normalizeMapCompareKey(pickerBtn.textContent || '');
        if (btnKey.length >= 4) {
          if (isViSon) {
            if (btnKey.indexOf('vi son') === 0 || btnKey.indexOf('son dao') >= 0) return true;
            if (btnKey.indexOf('mac bac') === 0) return false;
          } else if (isMacBac) {
            if (btnKey.indexOf('mac bac') === 0 || btnKey.indexOf('thao nguyen') >= 0) return true;
            if (btnKey.indexOf('vi son') === 0) return false;
          } else if (btnKey === want) {
            return true;
          }
        }
      }
      var curNames = [];
      if (A.st && A.st.map) curNames.push(normalizeMapCompareKey(A.st.map));
      if (A.st && A.st.mapName) curNames.push(normalizeMapCompareKey(A.st.mapName));
      if (A.st && A.st.tenMap) curNames.push(normalizeMapCompareKey(A.st.tenMap));
      if (I && I.map) curNames.push(normalizeMapCompareKey(I.map));
      if (I && I.mapName) curNames.push(normalizeMapCompareKey(I.mapName));
      for (var i = 0; i < curNames.length; i++) {
        var cn = curNames[i];
        if (!cn || cn.length < 3) continue;
        if (isViSon && (cn.indexOf('vi son') === 0 || cn === 'vi son dao')) return true;
        if (isMacBac && (cn.indexOf('mac bac') === 0 || cn === 'mac bac thao nguyen')) return true;
        if (cn === want) return true;
      }
    } catch (eChk) {}
    return false;
  }
  function scoreMapCandidateElement(el, wantKey, mode) {
    if (!el || !isVis(el) || el.disabled) return -1;
    if (el.id === 'vlmAuto' || el.id === 'mswBtn' || el.id === 'mClose') return -1;
    var childCount = el.children ? el.children.length : 0;
    if (childCount > 10) return -1;

    var rect = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
    if (!rect || rect.width < 10 || rect.height < 6) return -1;
    if (rect.height > 180 || rect.width > 640) return -1;

    var rawText = (el.textContent || '').trim();
    if (!rawText || rawText.length > 110) return -1;

    var rawNA = noAccent(rawText).replace(/\s+/g, ' ').trim();
    if (rawNA.indexOf('ban do luyen cong') === 0 || rawNA.indexOf('chon ban do') === 0 || rawNA.indexOf('danh sach ban do') === 0) return -1;
    if (/^cap\s*\d+[\s–-]*\d*$/i.test(rawNA)) return -1;

    var t = normalizeMapCompareKey(rawText);
    if (!t || t.length < 2 || t.length > 72) return -1;

    var matched = false;
    var baseScore = 0;
    if (mode === 'exact') {
      matched = (t === wantKey);
      baseScore = 340;
    } else if (mode === 'prefix') {
      matched = (t.indexOf(wantKey) === 0 && (t.length === wantKey.length || t.charAt(wantKey.length) === ' '));
      baseScore = 260;
    } else if (mode === 'contains') {
      matched = (wantKey.length >= 3 && t.indexOf(wantKey) >= 0);
      baseScore = 170;
    }
    if (!matched) return -1;

    var tag = (el.tagName || '').toUpperCase();
    if (tag === 'BUTTON' || el.getAttribute('role') === 'button' || tag === 'A' || tag === 'LI') baseScore += 45;
    if (el.hasAttribute && (el.hasAttribute('onclick') || el.hasAttribute('data-map') || el.hasAttribute('data-id'))) baseScore += 35;
    if (childCount === 0) baseScore += 25;
    else if (childCount <= 4) baseScore += 15;
    if (rect.height <= 80) baseScore += 15;

    return baseScore;
  }

  function rankMapItemElements(root, wantKey) {
    if (!root) return [];
    var modes = ['exact', 'prefix', 'contains'];
    var els = root.querySelectorAll('button, [role="button"], .btn, span, div, li, a, tr, td, p');
    var scoredList = [];
    for (var m = 0; m < modes.length; m++) {
      for (var i = 0; i < els.length; i++) {
        var sc = scoreMapCandidateElement(els[i], wantKey, modes[m]);
        if (sc >= 0) {
          scoredList.push({ el: els[i], score: sc });
        }
      }
      if (scoredList.length > 0 && modes[m] === 'exact') break;
    }
    scoredList.sort(function (a, b) { return b.score - a.score; });
    var uniqueEls = [];
    for (var k = 0; k < scoredList.length; k++) {
      if (uniqueEls.indexOf(scoredList[k].el) < 0) uniqueEls.push(scoredList[k].el);
    }
    return uniqueEls;
  }

  function pickBestMapItemElement(root, wantKey, mode) {
    var list = rankMapItemElements(root, wantKey);
    return list.length > 0 ? list[0] : null;
  }

  async function ensureTrainingTabSelectedInMapPopup(popup) {
    if (!popup) return;
    try {
      var tabs = popup.querySelectorAll('button, [role="tab"], [role="button"], .tab, a, span, div');
      for (var i = 0; i < tabs.length; i++) {
        var tb = tabs[i];
        if (!tb || !isVis(tb) || tb.disabled || tb.id === 'vlmAuto') continue;
        if (tb.children && tb.children.length > 2) continue;
        var rect = tb.getBoundingClientRect ? tb.getBoundingClientRect() : null;
        if (!rect || rect.height > 72) continue;
        var tt = noAccent(tb.textContent || '').replace(/\s+/g, ' ').trim();
        if (tt === 'luyen cong' || tt === 'ban do luyen cong') {
          var isSel = (tb.getAttribute('aria-selected') === 'true') ||
            (tb.classList && (tb.classList.contains('active') || tb.classList.contains('on') || tb.classList.contains('selected')));
          if (!isSel) {
            dispatchRealUiClick(tb);
            await sleep(300);
          }
          break;
        }
      }
    } catch (eTabM) {}
  }

  function collectScrollContainers(root) {
    var scrollables = [];
    if (!root) return scrollables;
    try {
      var all = [root].concat(Array.prototype.slice.call(root.querySelectorAll('div, ul, ol, section, tbody')));
      for (var i = 0; i < all.length; i++) {
        var sEl = all[i];
        if (!sEl || !isVis(sEl)) continue;
        if (sEl.scrollHeight > sEl.clientHeight + 8) {
          scrollables.push(sEl);
        }
      }
    } catch (eColSc) {}
    return scrollables;
  }

  async function expandSubFoldersInMapPopup(popup, wantNA, groupNA) {
    if (!popup) return false;
    var expandedAny = false;
    try {
      var keysToOpen = [];
      if (groupNA) keysToOpen.push(normalizeMapCompareKey(groupNA));
      if (wantNA) keysToOpen.push(wantNA);

      var rows = popup.querySelectorAll('div, li, button, span, tr, section');
      for (var r = 0; r < rows.length; r++) {
        var row = rows[r];
        if (!row || !isVis(row) || row.id === 'vlmAuto') continue;
        var rect = row.getBoundingClientRect ? row.getBoundingClientRect() : null;
        if (!rect || rect.height > 140 || rect.width > 640) continue;
        var rt = noAccent(row.textContent || '').replace(/\s+/g, ' ').trim();
        if (!rt || rt.length > 130) continue;

        var matchesFolder = false;
        for (var k = 0; k < keysToOpen.length; k++) {
          var kw = keysToOpen[k];
          if (kw && kw.length >= 2 && rt.indexOf(kw) >= 0) {
            matchesFolder = true;
            break;
          }
        }
        var hasExpandMarker = (rt.indexOf('+') === 0 || rt.indexOf('▸') >= 0 || rt.indexOf('▶') >= 0 || rt.indexOf('▾') >= 0 || rt.indexOf('▼') >= 0 || /cap\s*\d+/i.test(rt));
        if (matchesFolder && (hasExpandMarker || row.getAttribute('aria-expanded') === 'false' || (row.className && /fold|group|folder|collapse|expand|header|cat/i.test(String(row.className))))) {
          var toggleBtn = row.querySelector('button, [role="button"], .toggle, .arrow, span') || row;
          try { if (row.scrollIntoView) row.scrollIntoView({ block: 'center' }); } catch (eScF) {}
          await sleep(160);
          dispatchRealUiClick(toggleBtn);
          await sleep(360);
          expandedAny = true;
        }
      }
    } catch (eExp) {}
    return expandedAny;
  }

  async function findMapItemAcrossScrolls(popup, wantNA, groupNA) {
    var curRoot = findOpenMapListContainer() || popup;
    var found = rankMapItemElements(curRoot, wantNA);
    if (found.length > 0) return found;

    var didExpand = await expandSubFoldersInMapPopup(curRoot, wantNA, groupNA);
    if (didExpand) {
      curRoot = findOpenMapListContainer() || curRoot;
      found = rankMapItemElements(curRoot, wantNA);
      if (found.length > 0) return found;
    }

    try {
      var scrollables = collectScrollContainers(curRoot);
      for (var s = 0; s < scrollables.length; s++) {
        var scBox = scrollables[s];
        var origTop = scBox.scrollTop || 0;
        var maxTop = Math.max(0, scBox.scrollHeight - scBox.clientHeight);
        var stepPx = Math.max(64, Math.floor(scBox.clientHeight * 0.65));
        for (var pos = 0; pos <= maxTop + stepPx; pos += stepPx) {
          var targetPos = Math.min(pos, maxTop);
          scBox.scrollTop = targetPos;
          try { scBox.dispatchEvent(new Event('scroll', { bubbles: true })); } catch (eEvSc) {}
          await sleep(130);

          var activeRoot = findOpenMapListContainer() || scBox;
          found = rankMapItemElements(activeRoot, wantNA);
          if (found.length > 0) return found;

          if (await expandSubFoldersInMapPopup(activeRoot, wantNA, groupNA)) {
            await sleep(220);
            activeRoot = findOpenMapListContainer() || activeRoot;
            found = rankMapItemElements(activeRoot, wantNA);
            if (found.length > 0) return found;
          }
          if (targetPos >= maxTop) break;
        }
        scBox.scrollTop = origTop;
      }
    } catch (eScr) {}
    return [];
  }

  function findMapConfirmButton(root) {
    var searchRoots = [root, document.getElementById('mBody'), document.getElementById('modal'), document.body];
    for (var s = 0; s < searchRoots.length; s++) {
      var sr = searchRoots[s];
      if (!sr || !isVis(sr)) continue;
      var btns = sr.querySelectorAll('button, [role="button"], .btn, a');
      for (var i = 0; i < btns.length; i++) {
        var b = btns[i];
        if (!b || !isVis(b) || b.disabled || b.id === 'vlmAuto' || b.id === 'mClose') continue;
        var bt = noAccent(b.textContent || '').replace(/\s+/g, ' ').trim();
        if (bt === 'vao' || bt === 'vao map' || bt === 'vao ban do' || bt === 'dich chuyen' || bt === 'xac nhan' || bt === 'chon') {
          return b;
        }
      }
    }
    return null;
  }

  async function selectTrainingMap(I, targetMapName) {
    var forceNow0 = !!(A.forceMapSwitchUntil && Date.now() < A.forceMapSwitchUntil);
    if (!forceNow0 && isUserControlling(4500)) return false;
    if (!forceNow0 && isModalLocked()) {
      await waitModalLockFree(getCloudSafeDomTiming().modalLockWaitMs);
      if (isModalLocked()) return false;
    }
    if (!forceNow0 && A.cool.select_map && Date.now() < A.cool.select_map) return false;
    if (forceNow0 && A.cool.select_map_force && Date.now() < A.cool.select_map_force) return false;
    if (isAlreadyOnTrainingMap(I, targetMapName)) {
      A.lastMapSelected = String(targetMapName || '').trim();
      A.forceMapSwitchUntil = 0;
      return true;
    }
    stealthObj().enter();
    try {
      return await _selectTrainingMapImpl(I, targetMapName);
    } finally {
      try { var zl0 = document.getElementById('u20zl'); if (zl0) zl0.classList.add('hidden'); } catch (eZl0) {}
      await closeModalCleanly(document.getElementById('modal'));
      stealthObj().leave();
    }
  }

  async function _selectTrainingMapImpl(I, targetMapName) {
    var rawNA = noAccent(targetMapName || '').replace(/\s+/g, ' ').trim();
    var isViSon = rawNA.indexOf('vi son') >= 0 || rawNA.indexOf('son dao') >= 0;
    var isMacBac = rawNA.indexOf('mac bac') >= 0 || rawNA.indexOf('thao nguyen') >= 0;
    var targetClean = isViSon ? 'Vi sơn đảo' : (isMacBac ? 'Mạc Bắc Thảo Nguyên' : String(targetMapName || '').trim());
    if (!targetClean) return false;
    var wantNA = isViSon ? 'vi son dao' : (isMacBac ? 'mac bac thao nguyen' : normalizeMapCompareKey(targetClean));

    if (isAlreadyOnTrainingMap(I, targetClean)) {
      A.lastMapSelected = targetClean;
      A.forceMapSwitchUntil = 0;
      return true;
    }

    var forceNow = !!(A.forceMapSwitchUntil && Date.now() < A.forceMapSwitchUntil);
    if (!forceNow && (isUserControlling(4500) || isModalLocked())) return false;
    if (!forceNow && !ready('select_map', 8000)) return false;
    if (forceNow && !ready('select_map_force', 1500)) return false;

    var pickerBtn = findMapPickerButton();

    function isExactTargetPill(el, allowHidden) {
      if (!el || el.disabled) return false;
      if (!allowHidden && !isVis(el)) return false;
      if (el.id === 'vlmAuto' || el.id === 'mswBtn' || el.id === 'mClose') return false;
      if (pickerBtn && (el === pickerBtn || pickerBtn.contains(el) || el.contains(pickerBtn))) return false;
      if (el.closest && el.closest('#vlmAuto, #tabs, #chatLines, #u20lines, #logBox, #u20log, #modeSw, #mswMenu')) return false;
      var rawTxt = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (!rawTxt || rawTxt.length > 32) return false;
      if (rawTxt.indexOf('+') >= 0 || rawTxt.indexOf('-') >= 0 || rawTxt.indexOf('...') >= 0) return false;
      var normTxt = noAccent(rawTxt).replace(/\s+/g, ' ').trim();
      if (normTxt.indexOf('cap') >= 0 || /\d/.test(normTxt)) return false;
      if (isViSon) return normTxt === 'vi son dao';
      if (isMacBac) return normTxt === 'mac bac thao nguyen';
      return normalizeMapCompareKey(rawTxt) === wantNA;
    }

    function pickBestPill(root, allowHidden) {
      if (!root) return null;
      var nodes = root.querySelectorAll('button, [role="button"], .btn, div, span, li, a');
      var best = null;
      var bestScore = -1;
      for (var i = 0; i < nodes.length; i++) {
        var el = nodes[i];
        if (!isExactTargetPill(el, allowHidden)) continue;
        var clickEl = el;
        var par = el.parentElement;
        if (par && par !== root && isExactTargetPill(par, allowHidden) && (par.tagName === 'BUTTON' || par.getAttribute('role') === 'button')) {
          clickEl = par;
        }
        var sc = 100;
        if (clickEl.tagName === 'BUTTON' || clickEl.getAttribute('role') === 'button') sc += 80;
        if (clickEl.children && clickEl.children.length === 0) sc += 30;
        if (typeof clickEl.onclick === 'function') sc += 40;
        if (sc > bestScore) { bestScore = sc; best = clickEl; }
      }
      return best;
    }

    function verifySwitched() {
      if (isAlreadyOnTrainingMap(I, targetClean)) return true;
      var pbNow = findMapPickerButton() || pickerBtn;
      if (pbNow && isVis(pbNow)) {
        var pbKey = normalizeMapCompareKey(pbNow.textContent || '');
        if (isViSon && (pbKey.indexOf('vi son') === 0 || pbKey.indexOf('son dao') >= 0)) return true;
        if (isMacBac && (pbKey.indexOf('mac bac') === 0 || pbKey.indexOf('thao nguyen') >= 0)) return true;
        if (!isViSon && !isMacBac && pbKey === wantNA) return true;
      }
      return false;
    }

    // Buoc 1: Thu kich hoat ngam neu nut map da co san trong DOM an
    try {
      var silentPill = pickBestPill(document, true);
      if (silentPill) {
        try { silentPill.click(); } catch (eS0) {}
        await sleep(320);
        if (verifySwitched()) {
          A.lastMapSelected = targetClean;
          A.forceMapSwitchUntil = 0;
          note('Da chuyen ngam sang map Luyen Cong: ' + targetClean);
          return true;
        }
      }
    } catch (eSilent) {}

    // Buoc 2: Mo popup map o trang thai an (opacity: 0), cuon xuong nhom 130-140, bam dung nut con roi dong ngay
    if (!pickerBtn) return false;
    var openedPopup = null;
    var savedOpacity = null;
    var savedTransition = null;
    var popupWasAlreadyOpen = !!findOpenMapListContainer();

    try {
      if (!popupWasAlreadyOpen) {
        dispatchRealUiClick(pickerBtn);
      }
      var waitEnd = Date.now() + getCloudSafeDomTiming().modalOpenWaitMs;
      while (Date.now() < waitEnd) {
        openedPopup = findOpenMapListContainer();
        if (openedPopup) break;
        await sleep(60);
      }
      if (!openedPopup) return false;

      try {
        savedOpacity = openedPopup.style.opacity;
        savedTransition = openedPopup.style.transition;
        openedPopup.style.transition = 'none';
        openedPopup.style.opacity = '0';
      } catch (eHide) {}

      await sleep(120);
      openedPopup = findOpenMapListContainer() || openedPopup;

      function scrollPopupToBottom(root) {
        var scs = collectScrollContainers(root);
        for (var si = 0; si < scs.length; si++) {
          try { scs[si].scrollTop = scs[si].scrollHeight; } catch (eSc) {}
        }
      }

      scrollPopupToBottom(openedPopup);
      await sleep(100);

      var pillBtn = pickBestPill(openedPopup, false);

      // Chi bam dau '+' de mo nhom 130-140 neu nut con chua hien, tuyet doi khong bam dau '-'
      if (!pillBtn && (isViSon || isMacBac)) {
        var rows = openedPopup.querySelectorAll('div, li, tr, section');
        for (var ri = 0; ri < rows.length; ri++) {
          var row = rows[ri];
          if (!row || !isVis(row)) continue;
          var rTxt = noAccent(row.textContent || '').replace(/\s+/g, ' ').trim();
          if (rTxt.length > 100) continue;
          if (rTxt.indexOf('130') >= 0 && rTxt.indexOf('140') >= 0) {
            var plusBtn = null;
            var subBtns = row.querySelectorAll('button, span, div');
            for (var sb = 0; sb < subBtns.length; sb++) {
              if ((subBtns[sb].textContent || '').trim() === '+') {
                plusBtn = subBtns[sb];
                break;
              }
            }
            if (plusBtn) {
              dispatchRealUiClick(plusBtn);
              await sleep(220);
              scrollPopupToBottom(openedPopup);
              await sleep(100);
              break;
            }
          }
        }
        pillBtn = pickBestPill(openedPopup, false);
      }

      var switched = false;
      if (pillBtn) {
        try { if (pillBtn.scrollIntoView) pillBtn.scrollIntoView({ block: 'center', inline: 'nearest' }); } catch (eSv) {}
        await sleep(80);
        dispatchRealUiClick(pillBtn);
        await sleep(360);
        switched = verifySwitched();
        if (!switched && pillBtn.isConnected) {
          try { pillBtn.click(); } catch (eCk2) {}
          await sleep(360);
          switched = verifySwitched();
        }
      }

      if (switched) {
        A.lastMapSelected = targetClean;
        A.forceMapSwitchUntil = 0;
        note('Da chuyen sang map Luyen Cong: ' + targetClean);
        return true;
      }

      A.cool.select_map = Date.now() + 4000;
      return false;
    } catch (eMapSel) {
      return false;
    } finally {
      try {
        var stillOpen = findOpenMapListContainer();
        if (stillOpen && !popupWasAlreadyOpen) {
          var closeBtn = stillOpen.querySelector('#mClose, .close, [data-close], button[aria-label*="Đóng" i], button[aria-label*="Close" i]');
          if (closeBtn && isVis(closeBtn)) {
            dispatchRealUiClick(closeBtn);
          } else if (pickerBtn && isVis(pickerBtn)) {
            dispatchRealUiClick(pickerBtn);
          }
          await sleep(120);
        }
      } catch (eCl) {}
      try {
        if (openedPopup && savedOpacity !== null) {
          openedPopup.style.opacity = savedOpacity;
          openedPopup.style.transition = savedTransition || '';
        }
      } catch (eRest) {}
    }
  }
  function analyzeDungeonPanelDom(root, isShownFn) {
    var out = { checked: false, exhausted: false, summary: '' };
    var showCheck = isShownFn || isDomUsable;
    if (!root || !showCheck(root)) return out;
    try {
      var txt = noAccent(root.textContent || '').replace(/\s+/g, ' ').trim();
      if (!txt) return out;
      if (txt.indexOf('tin vat thien bao kho') >= 0 || /\d+\s*\/\s*(60|120)\s*phut/.test(txt)) return out;

      var dgBtns = root.querySelectorAll('button[data-dg], [data-dg]');
      if (dgBtns && dgBtns.length > 0) {
        var availCount = 0;
        var hetDgCount = 0;
        var lockCount = 0;
        for (var di = 0; di < dgBtns.length; di++) {
          var db = dgBtns[di];
          if (!db) continue;
          var rawD = noAccent(db.textContent || '').replace(/\s+/g, ' ').trim();
          var dAvail = !db.disabled && rawD.indexOf('het luot') < 0 && rawD.indexOf('can cap') < 0 &&
            (rawD.indexOf('vao') >= 0 || /con\s+[1-9]/.test(rawD));
          if (dAvail) {
            availCount++;
          } else if (rawD.indexOf('het luot') >= 0 || /\b0\s*\/\s*[1-9]/.test(rawD)) {
            hetDgCount++;
          } else if (rawD.indexOf('can cap') >= 0) {
            lockCount++;
          }
        }
        if (availCount > 0) {
          return { checked: true, exhausted: false, summary: 'con_luot(dg=' + availCount + '/' + dgBtns.length + ')' };
        }
        if (hetDgCount >= 1 || lockCount === dgBtns.length) {
          return { checked: true, exhausted: true, summary: 'het=' + hetDgCount + ',lock=' + lockCount + '/' + dgBtns.length };
        }
      }

      var hasCardMarker = /\bcap\s*\d+/.test(txt) || txt.indexOf('duoc vuong') >= 0 || /\b\d+\s*phong\b/.test(txt) || /\bvao\b[^0-9]{0,12}\d+\s*\/\s*\d+/.test(txt) || txt.indexOf('tao phong') >= 0;
      if (!hasCardMarker) return out;

      var hasRemainText = /con\s+[1-9]\d*\s*\/\s*\d+/.test(txt) ||
        /[1-9]\d*\s*\/\s*\d+\s*luot/.test(txt) ||
        /\bvao\b[^0-9]{0,12}[1-9]\d*\s*\/\s*\d+/.test(txt);
      var hasEnabledEnterBtn = false;
      var btns = root.querySelectorAll('button, [role="button"], .btn');
      for (var bi = 0; bi < Math.min(btns.length, 140); bi++) {
        var b = btns[bi];
        if (!b || !showCheck(b) || b.disabled) continue;
        if (b.id === 'wbGo' || b.id === 'wbClaim') continue;
        var cardParent = b.closest ? b.closest('.card') : null;
        if (cardParent) {
          var cardTxt = noAccent(cardParent.textContent || '');
          if (cardTxt.indexOf('boss tuan') >= 0 || cardTxt.indexOf('het luot tuan nay') >= 0 || cardTxt.indexOf('ruong tuan') >= 0) continue;
        }
        var rawB = noAccent(b.textContent || '').replace(/\s+/g, ' ').trim();
        var bt = cleanUiLabel(rawB);
        if (bt === 'vao thien bao kho' || bt === 'vao bao kho' || bt === 'khieu chien' || bt === 'nhan ruong tuan') continue;
        if (bt === 'vao' || bt === 'vao pho ban' || bt === 'bat dau' || bt === 'tao phong' ||
            /\bvao\b[^0-9]{0,12}[1-9]\d*\s*\/\s*\d+/.test(rawB)) {
          hasEnabledEnterBtn = true;
          break;
        }
      }
      var hetCount = (txt.match(/het luot/g) || []).length;
      var zeroCount = (txt.match(/\bvao\s+0\s*\/\s*[1-9]\d*/g) || []).length + (txt.match(/\bcon\s+0\s*\/\s*[1-9]\d*/g) || []).length;
      var exhausted = !hasRemainText && !hasEnabledEnterBtn && (hetCount + zeroCount >= 2);
      if (hasRemainText || hasEnabledEnterBtn || hetCount + zeroCount >= 2) {
        return {
          checked: true,
          exhausted: exhausted,
          summary: exhausted ? ('het=' + hetCount + ',zero=' + zeroCount) : 'con_luot'
        };
      }
    } catch (eDgAn) {}
    return out;
  }

  function detectDungeonExhaustedInLiveUi() {
    try {
      var cards = document.querySelectorAll('.card.modec, #toast');
      for (var ci = 0; ci < cards.length; ci++) {
        var el = cards[ci];
        if (!el || !isVis(el)) continue;
        var ct = noAccent(el.textContent || '').replace(/\s+/g, ' ').trim();
        if (ct.indexOf('het luot pho ban') >= 0) return true;
      }
      var base = A.pbBaseLogSet;
      if (base) {
        var sels = ['#u20lines > div', '#chatLines > .cl', '#logBox > div'];
        for (var si = 0; si < sels.length; si++) {
          var nodes = document.querySelectorAll(sels[si]);
          var start = Math.max(0, nodes.length - 20);
          for (var ni = start; ni < nodes.length; ni++) {
            var txt = noAccent(nodes[ni].textContent || '').replace(/\s+/g, ' ').trim();
            if (txt && txt.indexOf('het luot pho ban') >= 0 && !base[txt]) {
              return true;
            }
          }
        }
      }
    } catch (eLiveDg) {}
    return false;
  }

  function isDungeonListExhaustedInDom() {
    try {
      var md = document.getElementById('modal');
      var root = (md && !md.classList.contains('hidden')) ? (document.getElementById('mBody') || md) : null;
      if (!root) {
        var pIds = ['t-quest', 'p-quest', 'questPane', 'questTab', 'nvPane'];
        for (var pi = 0; pi < pIds.length; pi++) {
          var pe = document.getElementById(pIds[pi]);
          if (pe && isVis(pe)) { root = pe; break; }
        }
      }
      return !!analyzeDungeonPanelDom(root, isDomUsable).exhausted;
    } catch (eDg) {}
    return false;
  }

  function parseTbkDetailPanel(rootEl) {
    var res = {
      found: false,
      usedMin: -1,
      maxMin: -1,
      barFull: false,
      btnCanEnter: false,
      btnExhausted: false,
      enterBtn: null,
      tvCount: -1,
      tvUsedToday: false,
      exhausted: false,
      summary: ''
    };
    if (!rootEl) return res;
    try {
      var rawAll = String(rootEl.textContent || '');
      var naAll = noAccent(rawAll).replace(/\s+/g, ' ').trim();
      if (naAll.indexOf('thien bao kho') < 0) return res;

      // 1. Doc dau hieu doc quyen Loai 2 (TBK theo phut: xx/60 phut, xx/120 phut)
      var mMin = /hom\s*nay\s*:?\s*(\d+)\s*\/\s*(60|120)\s*phut/i.exec(naAll);
      if (!mMin) mMin = /(\d+)\s*\/\s*(60|120)\s*phut/i.exec(naAll);
      if (!mMin) mMin = /hom\s*nay\s*:?\s*(\d+)\s*\/\s*(\d+)\s*phut/i.exec(naAll);
      if (mMin) {
        var uVal = Number(mMin[1]);
        var mVal = Number(mMin[2]);
        if (mVal >= 30) {
          res.usedMin = uVal;
          res.maxMin = mVal;
        }
      }

      // 2. Doc trang thai Tin vat Thien Bao Kho
      var hasTinVatText = (naAll.indexOf('tin vat thien bao kho') >= 0);
      var mTv = /tin\s*vat\s*thien\s*bao\s*kho\s*:?\s*(\d+)[^0-9]{0,20}hom\s*nay\s*(\d+)\s*\/\s*(\d+)/i.exec(naAll);
      if (mTv) {
        res.tvCount = Number(mTv[1]);
        res.tvUsedToday = Number(mTv[2]) >= Number(mTv[3]) && Number(mTv[3]) > 0;
      } else if (res.maxMin >= 120) {
        res.tvUsedToday = true;
      }

      // 3. Quet nut doc quyen Loai 2: "Vao Thien Bao Kho" / "Het phut hom nay - 0h mo lai"
      //    Tuyet doi KHONG bat nut "Vao 2/2" hay "Het luot" cua Pho Ban!
      var btns = rootEl.querySelectorAll('button, [role="button"], .btn, a, div, span');
      var cap = Math.min(btns.length, 320);
      for (var i = 0; i < cap; i++) {
        var el = btns[i];
        if (!el || el.id === 'vlmAuto' || el.id === 'mswBtn') continue;
        if ((el.tagName === 'DIV' || el.tagName === 'SPAN') && el.children && el.children.length > 2) continue;
        if (el.closest && el.closest('#tabs, #u20bar, #mswMenu, #chatLines, #u20lines, #logBox, #u20log')) continue;
        var st = window.getComputedStyle ? window.getComputedStyle(el) : null;
        if (st && st.display === 'none') continue;
        var lbl = cleanUiLabel(el.textContent || '');
        if (!lbl || lbl.length > 48) continue;

        if (lbl.indexOf('het phut hom nay') >= 0 || lbl.indexOf('0h mo lai') >= 0 || lbl.indexOf('het thoi gian hom nay') >= 0) {
          res.btnExhausted = true;
        }
        if ((lbl === 'vao thien bao kho' || lbl === 'vao bao kho') &&
            (el.tagName === 'BUTTON' || el.getAttribute('role') === 'button' || (el.className && String(el.className).indexOf('btn') >= 0) || !res.enterBtn)) {
          if (!el.disabled) {
            res.enterBtn = el;
            res.btnCanEnter = true;
          }
        }
      }

      // 4. Bat buoc co it nhat 1 bang chung doc quyen cua TBK theo phut (Loai 2)
      var hasExclusiveTimedProof = (res.maxMin > 0 && res.usedMin >= 0) || res.btnCanEnter || res.btnExhausted || hasTinVatText;
      if (!hasExclusiveTimedProof) return res;
      res.found = true;

      // 5. Kiem tra thanh tien do 100%
      var bars = rootEl.querySelectorAll('[style*="width"], progress');
      for (var bi = 0; bi < Math.min(bars.length, 60); bi++) {
        var bar = bars[bi];
        if (!bar) continue;
        if (bar.tagName === 'PROGRESS') {
          var pv = Number(bar.value || 0), pm = Number(bar.max || 0);
          if (pm > 0 && pv >= pm) { res.barFull = true; break; }
        } else {
          var sw = String((bar.style && bar.style.width) || '');
          var mw = /(\d+(?:\.\d+)?)\s*%/.exec(sw);
          if (mw && Number(mw[1]) >= 99.5) {
            var r = bar.getBoundingClientRect ? bar.getBoundingClientRect() : null;
            var __mBar = getUiScaleMetrics();
            if (r && r.height >= 2 && r.height <= 28 && r.width >= __mBar.minBarW) {
              res.barFull = true;
              break;
            }
          }
        }
      }

      // 6. Ket luan
      var hasMinByText = (res.maxMin > 0 && res.usedMin >= 0 && res.usedMin < res.maxMin);
      var fullByText = (res.maxMin > 0 && res.usedMin >= res.maxMin);
      if (res.btnExhausted) {
        res.exhausted = true;
      } else if (res.btnCanEnter && !fullByText) {
        res.exhausted = false;
      } else if (fullByText && !res.btnCanEnter) {
        res.exhausted = true;
      } else if (hasMinByText) {
        res.exhausted = false;
      } else if (res.barFull && !res.btnCanEnter) {
        res.exhausted = true;
      } else {
        res.exhausted = false;
      }

      var minStr = (res.maxMin > 0 && res.usedMin >= 0) ? (res.usedMin + '/' + res.maxMin + 'p') : '?';
      res.summary = minStr + (res.btnExhausted ? ' [Het phut hom nay - 0h mo lai]' : (res.btnCanEnter ? ' [Vao Thien Bao Kho]' : ''));
    } catch (eParse) {}
    return res;
  }
  function isTbkTimeExhaustedInDom(I) {
    try {
      var truthTbk = readServerTruth(I).tbk;
      if (truthTbk && truthTbk.serverConfirmed) {
        A.tbkStatus = { usedMin: truthTbk.usedMin, maxMin: truthTbk.maxMin };
        return truthTbk.done;
      }
      if (I) {
        if (typeof I.tbkCon === 'number' && I.tbkCon <= 0) return true;
        if (typeof I.towerCon === 'number' && I.towerCon <= 0) return true;
        if (I.tbkHet === true || I.towerHet === true) return true;
        if (typeof I.tbkMin === 'number' && typeof I.tbkMax === 'number' && I.tbkMax > 0 && I.tbkMin >= I.tbkMax) return true;
      }
      var md = document.getElementById('modal');
      if (md && !md.classList.contains('hidden')) {
        var parsed = parseTbkDetailPanel(document.getElementById('mBody') || md);
        if (parsed.found) return parsed.exhausted;
      }
    } catch (eTbkEx) {}
    return false;
  }
  async function leaveThienBaoKho() {
    try { if (typeof releaseOrbitKeys === 'function') releaseOrbitKeys(); } catch (eRel) {}
    var findLeaveBtn = function (wantConfirmOnly) {
      var btns = document.querySelectorAll('button, [role="button"], .btn, a, div');
      var cap = Math.min(btns.length, 320);
      var firstRoi = null;
      for (var i = 0; i < cap; i++) {
        var b = btns[i];
        if (!b || !isVis(b) || b.disabled || b.id === 'vlmAuto' || b.id === 'mswBtn') continue;
        if (b.children && b.children.length > 2) continue;
        if (b.closest && b.closest('#mswMenu, #tabs, #u20bar, #chatLines, #u20lines, #logBox, #u20log')) continue;
        var bt = stripCountText(b.textContent || '');
        if (!bt || bt.length > 32) continue;
        if (bt === 'bam lai de roi' || bt.indexOf('bam lai de roi') >= 0 || bt === 'an lai de roi' || bt.indexOf('xac nhan roi') >= 0) {
          return { el: b, isConfirm: true };
        }
        if (!wantConfirmOnly && (bt === 'roi' || bt === 'roi khoi' || bt === 'roi thien bao kho' || bt === 'roi bao kho' || bt === 'thoat thien bao kho')) {
          if (!firstRoi) firstRoi = b;
        }
      }
      return firstRoi ? { el: firstRoi, isConfirm: false } : null;
    };

    var step1 = findLeaveBtn(false);
    if (!step1) return false;
    try { dispatchRealUiClick(step1.el); } catch (e1) { try { step1.el.click(); } catch (e2) {} }
    if (step1.isConfirm) {
      await sleep(500);
      return true;
    }

    var waitEnd = Date.now() + 1800;
    var clickedSecond = false;
    while (Date.now() < waitEnd) {
      await sleep(110);
      var step2 = findLeaveBtn(true);
      if (step2 && step2.el) {
        try { dispatchRealUiClick(step2.el); } catch (e3) { try { step2.el.click(); } catch (e4) {} }
        clickedSecond = true;
        break;
      }
      var dlgBtns = document.querySelectorAll('#cfModal button, #confirmModal button, #cModal button, [role="dialog"] button, .confirm button');
      for (var d = 0; d < dlgBtns.length; d++) {
        if (!isVis(dlgBtns[d]) || dlgBtns[d].disabled) continue;
        var dt = stripCountText(dlgBtns[d].textContent || '');
        if (dt === 'roi' || dt === 'xac nhan' || dt === 'dong y' || dt === 'ok') {
          try { dlgBtns[d].click(); } catch (e5) {}
          clickedSecond = true;
          break;
        }
      }
      if (clickedSecond) break;
    }
    if (!clickedSecond) {
      var retryBtn = findLeaveBtn(false);
      if (retryBtn && retryBtn.el) {
        try { dispatchRealUiClick(retryBtn.el); } catch (e6) { try { retryBtn.el.click(); } catch (e7) {} }
      }
    }
    await sleep(550);
    return true;
  }

  async function probeDungeonInQuestTab() {
    var failOut = { checked: false, exhausted: false, summary: '' };
    if (!await ensureHiddenModalReady()) return failOut;

    var isShown = function (el) { return isDomUsable(el); };
    var findQuestTabBtn = function () { return findGameNavButton('quest'); };

    var getQuestRoot = function () {
      var md = document.getElementById('modal');
      if (md && !md.classList.contains('hidden')) return document.getElementById('mBody') || md;
      var pIds = ['t-quest', 'p-quest', 'questPane', 'questTab', 'nvPane'];
      for (var pi = 0; pi < pIds.length; pi++) {
        var pe = document.getElementById(pIds[pi]);
        if (pe && isShown(pe)) return pe;
      }
      return null;
    };

    var findPbItem = function (root) {
      if (!root) return null;
      try { root.scrollTop = 0; } catch (eSc) {}
      var directDg = root.querySelector('#actTabs [data-a="dg"], [data-act="dg"], [data-a="dg"]');
      if (directDg && isShown(directDg) && !directDg.disabled) return directDg;
      var els = root.querySelectorAll('button, [role="tab"], [role="button"], .tab, .qtab, li, a, div');
      var cap = Math.min(els.length, 320);
      for (var i = 0; i < cap; i++) {
        var el = els[i];
        if (!el || !isShown(el) || el.disabled || el.id === 'vlmAuto' || el.id === 'mswBtn') continue;
        if (el.closest && el.closest('#tabs, #u20bar, #modeSw, #mswMenu')) continue;
        if (el.children && el.children.length > 3) continue;
        var lbl = cleanUiLabel(el.textContent || '');
        if (!lbl || lbl.length > 26) continue;
        if (lbl === 'pho ban') return el;
      }
      return null;
    };

    var prevTabBtn = document.querySelector('#tabs .on, #tabs .active, #tabs [aria-selected="true"], #u20bar .on, #u20bar .active');
    var wasU20WinOpen = !!(document.body && document.body.classList && document.body.classList.contains('u20win'));
    var openedMoreBtnDg = null;
    var actBtnEl = document.getElementById('actBtn');
    var qBtn = (actBtnEl && isShown(actBtnEl) && !actBtnEl.disabled) ? actBtnEl : findQuestTabBtn();

    lockModal(12000);
    stealthObj().enter();
    try {
      var root = getQuestRoot();
      if (!root) {
        if (!qBtn) {
          var mbDg = findMoreNavButton();
          if (mbDg) {
            openedMoreBtnDg = mbDg;
            try { mbDg.click(); } catch (eMb0) {}
            await sleep(240);
            qBtn = findQuestTabBtn();
          }
        }
        if (!qBtn) return failOut;
        try { qBtn.click(); } catch (eQ0) { try { dispatchRealUiClick(qBtn); } catch (eQ1) {} }
        var wEnd = Date.now() + getCloudSafeDomTiming().modalOpenWaitMs;
        while (Date.now() < wEnd) {
          await sleep(120);
          root = getQuestRoot();
          if (root) {
            try { stealthObj().hideNode(root); } catch (eH) {}
            break;
          }
        }
      } else {
        try { stealthObj().hideNode(root); } catch (eH0) {}
      }
      if (!root) return failOut;

      var pbTab = findPbItem(root);
      if (!pbTab) {
        var actSub = root.querySelector('[data-qt="act"]');
        if (actSub && isShown(actSub) && !actSub.disabled) {
          try { actSub.click(); } catch (eAct0) { try { dispatchRealUiClick(actSub); } catch (eAct1) {} }
          await sleep(220);
          root = getQuestRoot() || root;
          pbTab = findPbItem(root);
        }
      }
      if (pbTab) {
        try { pbTab.click(); } catch (eP0) { try { dispatchRealUiClick(pbTab); } catch (eP1) {} }
        var pbPollMs = getDeviceProfileTiming().pbModalPollMs;
        var pbWaitEnd = Date.now() + pbPollMs;
        while (Date.now() < pbWaitEnd) {
          await sleep(150);
          var rChk = getQuestRoot() || root;
          if (rChk.querySelector && rChk.querySelector('[data-dg]')) {
            await sleep(180);
            break;
          }
          var tChk = noAccent(rChk.textContent || '').replace(/\s+/g, ' ').trim();
          if (/\bcap\s*\d+/.test(tChk) || tChk.indexOf('duoc vuong') >= 0 || /\bvao\b[^0-9]{0,12}\d+\s*\/\s*\d+/.test(tChk) || tChk.indexOf('het luot') >= 0) {
            await sleep(180);
            break;
          }
        }
      }
      root = getQuestRoot() || root;
      return analyzeDungeonPanelDom(root, isShown);
    } catch (ePbP) {
      return failOut;
    } finally {
      try {
        var mdEnd = document.getElementById('modal');
        if (mdEnd && !mdEnd.classList.contains('hidden')) {
          await closeModalCleanly(mdEnd);
        } else if (prevTabBtn && prevTabBtn.isConnected && prevTabBtn !== qBtn) {
          try { prevTabBtn.click(); } catch (ePr) {}
        }
        if (!wasU20WinOpen && document.body && document.body.classList && document.body.classList.contains('u20win')) {
          var u20Close = document.getElementById('u20wx');
          if (u20Close) { try { u20Close.click(); } catch (eU20x) {} }
        }
        if (openedMoreBtnDg && openedMoreBtnDg.isConnected) {
          var popDg = document.querySelector('#u20pop, .u20-pop, .u20-more, .more-menu, [data-more-pop]');
          if (popDg && isDomUsable(popDg)) { try { openedMoreBtnDg.click(); } catch (eMpDg) {} }
        }
      } catch (eCl) {}
      stealthObj().leave();
      unlockModal();
    }
  }
  async function probeThienBaoKhoInQuestTab(doEnter) {
    var failOut = { checked: false, entered: false, exhausted: false, usedMin: -1, maxMin: -1, tvUsedToday: false, tvCount: -1, summary: '' };
    if (!await ensureHiddenModalReady()) return failOut;

    var isShown = function (el) { return isDomUsable(el); };
    var findQuestTabBtn = function () { return findGameNavButton('quest'); };

    var getQuestRoot = function () {
      var md = document.getElementById('modal');
      if (md && !md.classList.contains('hidden')) return document.getElementById('mBody') || md;
      var pIds = ['t-quest', 'p-quest', 'questPane', 'questTab', 'nvPane'];
      for (var pi = 0; pi < pIds.length; pi++) {
        var pe = document.getElementById(pIds[pi]);
        if (pe && isShown(pe)) return pe;
      }
      return null;
    };

    var scrollQuestRootTop = function (root) {
      if (!root) return;
      try { root.scrollTop = 0; } catch (eS0) {}
      try {
        var scNodes = root.querySelectorAll('div, section, ul, main');
        var scCap = Math.min(scNodes.length, 60);
        for (var si = 0; si < scCap; si++) {
          if (scNodes[si].scrollTop > 0) scNodes[si].scrollTop = 0;
        }
      } catch (eS1) {}
    };

    var isDungeonCardText = function (rawS) {
      var s = noAccent(rawS || '').replace(/\s+/g, ' ').trim();
      if (!s) return false;
      return /\bcap\s*\d+/.test(s) || /\b\d+\s*phong\b/.test(s) || /\b\d+\s*giay\b/.test(s) ||
        /\bvao\s*\d+\s*\/\s*\d+/.test(s) || s.indexOf('knb khoa') >= 0 || s.indexOf('phuc duyen') >= 0 ||
        s.indexOf('het luot') >= 0 || s.indexOf('tao phong') >= 0 || s.indexOf('to doi') >= 0 ||
        s.indexOf('duoc vuong') >= 0 || s.indexOf('hang s') >= 0;
    };

    var scrollQuestRootTop = function (root) {
      if (!root) return;
      try { root.scrollTop = 0; } catch (eS0) {}
      try {
        var scNodes = root.querySelectorAll('div, section, ul, main');
        var scCap = Math.min(scNodes.length, 60);
        for (var si = 0; si < scCap; si++) {
          if (scNodes[si].scrollTop > 0) scNodes[si].scrollTop = 0;
        }
      } catch (eS1) {}
    };

    var isDungeonCardText = function (rawS) {
      var s = noAccent(rawS || '').replace(/\s+/g, ' ').trim();
      if (!s) return false;
      return /\bcap\s*\d+/.test(s) || /\b\d+\s*phong\b/.test(s) || /\b\d+\s*giay\b/.test(s) ||
        /\bvao\s*\d+\s*\/\s*\d+/.test(s) || s.indexOf('knb khoa') >= 0 || s.indexOf('phuc duyen') >= 0 ||
        s.indexOf('het luot') >= 0 || s.indexOf('tao phong') >= 0 || s.indexOf('to doi') >= 0 ||
        s.indexOf('duoc vuong') >= 0 || s.indexOf('hang s') >= 0;
    };

    var findTbkSidebarItem = function (root) {
      if (!root) return null;
      scrollQuestRootTop(root);
      var rootRect = root.getBoundingClientRect ? root.getBoundingClientRect() : null;
      var els = root.querySelectorAll('button, [role="tab"], [role="button"], .tab, .qtab, li, a, div, span');
      var cap = Math.min(els.length, 400);
      var best = null;
      var bestScore = -1;
      for (var i = 0; i < cap; i++) {
        var el = els[i];
        if (!el || !isShown(el) || el.disabled || el.id === 'vlmAuto' || el.id === 'mswBtn') continue;
        if (el.closest && el.closest('#tabs, #u20bar, #modeSw, #mswMenu')) continue;
        var rawElTxt = String(el.textContent || '').trim();
        if (!rawElTxt || rawElTxt.length > 32) continue;
        if (isDungeonCardText(rawElTxt)) continue;
        var lbl = cleanUiLabel(rawElTxt);
        // Chi chap nhan dung nut muc "Thien Bao Kho" (Loai 2), KHONG chap nhan "Thien Bao Kho cap 50-60..." (Loai 1)
        if (lbl !== 'thien bao kho') continue;

        var target = el.closest ? (el.closest('button, [role="tab"], [role="button"], li, a') || el) : el;
        if (!target || !isShown(target) || target.disabled) continue;
        var rawTargetTxt = String(target.textContent || '').trim();
        if (rawTargetTxt.length > 34 || isDungeonCardText(rawTargetTxt)) continue;
        var tLbl = cleanUiLabel(rawTargetTxt);
        if (tLbl !== 'thien bao kho') continue;

        // Kiem tra the cha trong pham vi root: chi loai neu dung la the Pho Ban don le (khong leo ra ngoai root)
        var inDgCard = false;
        var curP = target.parentElement;
        for (var depthP = 0; depthP < 2 && curP && curP !== root && root.contains(curP); depthP++) {
          var pTxt = String(curP.textContent || '');
          var pNa = noAccent(pTxt).replace(/\s+/g, ' ').trim();
          if (pNa.indexOf('pho ban') >= 0 || pNa.indexOf('da tau') >= 0 || pNa.indexOf('di thuyen') >= 0) break;
          if (pTxt.length < 300 && isDungeonCardText(pTxt)) {
            inDgCard = true;
            break;
          }
          curP = curP.parentElement;
        }
        if (inDgCard) continue;

        var r = target.getBoundingClientRect ? target.getBoundingClientRect() : null;
        var score = 240;
        if (target.tagName === 'BUTTON' || target.getAttribute('role') === 'tab' || target.getAttribute('role') === 'button') score += 80;
        if (r && r.width <= 260) score += 40;
        if (r && rootRect && rootRect.height > 80 && (r.top - rootRect.top) <= rootRect.height * 0.45) score += 60;
        if (score > bestScore) {
          bestScore = score;
          best = target;
        }
      }
      return best;
    };
    var prevTabBtn = document.querySelector('#tabs .on, #tabs .active, #tabs [aria-selected="true"], #u20bar .on, #u20bar .active');
    var openedMoreBtn = null;
    var nvBtn = null;

    lockModal(18000);
    stealthObj().enter();
    try {
      var root = getQuestRoot();
      var parsed = root ? parseTbkDetailPanel(root) : { found: false };

      if (!parsed.found) {
        if (!root) {
          nvBtn = findQuestTabBtn();
          if (!nvBtn) {
            var moreBtn = findMoreNavButton();
            if (moreBtn) {
              openedMoreBtn = moreBtn;
              try { moreBtn.click(); } catch (eM0) {}
              await sleep(240);
              nvBtn = findQuestTabBtn();
            }
          }
          if (!nvBtn) return failOut;
          try { nvBtn.click(); } catch (eNv0) {}
          var retriedNv = false;
          var wNv = Date.now() + 1800;
          while (Date.now() < wNv) {
            await sleep(110);
            root = getQuestRoot();
            if (root && (findTbkSidebarItem(root) || parseTbkDetailPanel(root).found)) break;
            if (!retriedNv && Date.now() > wNv - 1150) {
              retriedNv = true;
              try { dispatchRealUiClick(nvBtn); } catch (eNv1) {}
            }
          }
        }

        if (!root) return failOut;
        parsed = parseTbkDetailPanel(root);

        if (!parsed.found) {
          var sideItem = findTbkSidebarItem(root);
          if (sideItem) {
            try { if (sideItem.scrollIntoView) sideItem.scrollIntoView({ block: 'center' }); } catch (eSc0) {}
            await sleep(60);
            try { sideItem.click(); } catch (eSi0) {}
            var retriedSide = false;
            var wSide = Date.now() + 1800;
            while (Date.now() < wSide) {
              await sleep(110);
              root = getQuestRoot() || root;
              parsed = parseTbkDetailPanel(root);
              if (parsed.found) break;
              if (!retriedSide && Date.now() > wSide - 1150) {
                retriedSide = true;
                try { dispatchRealUiClick(sideItem); } catch (eSi1) {}
              }
            }
          }
        }
      }

      if (!parsed || !parsed.found) return failOut;
      if (parsed.maxMin <= 0 && !parsed.btnCanEnter && !parsed.btnExhausted) return failOut;
      A.tbkProbedAt = Date.now();
      A.tbkStatus = {
        usedMin: parsed.usedMin,
        maxMin: parsed.maxMin,
        exhausted: parsed.exhausted,
        btnCanEnter: parsed.btnCanEnter,
        btnExhausted: parsed.btnExhausted,
        tvUsedToday: parsed.tvUsedToday,
        tvCount: parsed.tvCount,
        summary: parsed.summary,
        at: Date.now()
      };

      var out = {
        checked: true,
        entered: false,
        exhausted: parsed.exhausted,
        usedMin: parsed.usedMin,
        maxMin: parsed.maxMin,
        tvUsedToday: parsed.tvUsedToday,
        tvCount: parsed.tvCount,
        summary: parsed.summary
      };

      if (doEnter && !parsed.exhausted && parsed.enterBtn) {
        try { if (parsed.enterBtn.scrollIntoView) parsed.enterBtn.scrollIntoView({ block: 'center' }); } catch (eSc1) {}
        await sleep(80);
        try { parsed.enterBtn.click(); } catch (eEn0) {}
        var retriedEn = false;
        var wEn = Date.now() + 1600;
        while (Date.now() < wEn) {
          await sleep(120);
          var mdNow = document.getElementById('modal');
          var modalClosed = !mdNow || mdNow.classList.contains('hidden');
          if (isInTbkNow() || modalClosed) {
            out.entered = true;
            break;
          }
          if (!retriedEn && Date.now() > wEn - 1000 && parsed.enterBtn && parsed.enterBtn.isConnected && !parsed.enterBtn.disabled) {
            retriedEn = true;
            try { dispatchRealUiClick(parsed.enterBtn); } catch (eEn1) {}
          }
        }
        ensureGameAutoOn(false);
      }

      return out;
    } finally {
      await closeModalCleanly(document.getElementById('modal'));
      if (prevTabBtn && prevTabBtn.isConnected && isVis(prevTabBtn)) {
        try { prevTabBtn.click(); } catch (ePv) {}
      }
      if (openedMoreBtn && openedMoreBtn.isConnected) {
        try {
          var pop = document.querySelector('#u20pop, .u20-pop, .u20-more, .more-menu, [data-more-pop]');
          if (pop && isVis(pop)) openedMoreBtn.click();
        } catch (eMp) {}
      }
      stealthObj().leave();
      unlockModal();
    }
  }

  async function enterThienBaoKhoViaQuestTab() {
    return await probeThienBaoKhoInQuestTab(true);
  }
  function findGuildConfirmButton(excludeBtn) {
    var isRectVisible = function (el) { return isDomUsable(el); };

    var all = document.querySelectorAll('button, [role="button"], input[type="submit"], input[type="button"], a, div, span');
    var best = null;
    var bestScore = -1;
    // Quet nguoc tu cuoi DOM len (popup xac nhan luon nam cuoi body) & khong cat nguong 220 nut
    for (var i = all.length - 1; i >= 0; i--) {
      var el = all[i];
      if (!el || el === excludeBtn || el.disabled) continue;
      if (el.id === 'vlmAuto' || el.id === 'mswBtn') continue;
      if ((el.tagName === 'DIV' || el.tagName === 'SPAN') && el.children && el.children.length > 2) continue;
      if (el.closest && el.closest('#tabs, #u20bar, #mswMenu, #chatLines, #u20lines, #logBox, #u20log')) continue;
      if (!isRectVisible(el)) continue;

      var t = cleanUiLabel(el.textContent || el.value || '');
      if (!t || t.length > 24) continue;
      if (t === 'huy' || t === 'huy bo' || t === 'dong' || t === 'dong lai' || t === 'khong' || t === 'bo qua') continue;

      var score = 0;
      if (t === 'dong y') score = 400;
      else if (t.indexOf('dong y') === 0) score = 320;
      else if (t === 'xac nhan') score = 260;
      else if (t === 'chap nhan') score = 220;
      else if (t === 'ok') score = 150;
      if (score <= 0) continue;

      if (el.tagName === 'BUTTON' || el.getAttribute('role') === 'button') score += 60;

      var cur = el.parentElement;
      for (var d = 0; d < 4 && cur && cur !== document.body; d++) {
        var pTxt = cleanUiLabel(cur.textContent || '');
        if (pTxt.length > 360) break;
        if (pTxt.indexOf('tin vat') >= 0 || pTxt.indexOf('cong hien') >= 0 || pTxt.indexOf('thien bao kho') >= 0) {
          score += 500;
          break;
        }
        if (pTxt.indexOf('huy') >= 0 && pTxt.indexOf('dong y') >= 0) {
          score += 300;
          break;
        }
        cur = cur.parentElement;
      }

      if (score > bestScore) {
        bestScore = score;
        best = el;
      }
    }
    return best;
  }
  function findGuildQtyInput() {
    var inStealth = !!(document.documentElement && document.documentElement.classList.contains('__vlm-stealth'));
    var isInpVis = function (el) {
      if (!el || !el.isConnected || el.disabled || el.readOnly) return false;
      try {
        var cur = el;
        while (cur && cur !== document.body && cur !== document.documentElement) {
          if (cur.classList && cur.classList.contains('hidden')) return false;
          cur = cur.parentElement;
        }
        var st = window.getComputedStyle ? window.getComputedStyle(el) : null;
        if (st) {
          if (st.display === 'none') return false;
          if (!inStealth && st.visibility === 'hidden') return false;
        }
        return isDomUsable(el);
      } catch (eIv) { return isVis(el); }
    };

    var inps = document.querySelectorAll('input');
    var best = null;
    var bestScore = -1;
    for (var i = inps.length - 1; i >= 0; i--) {
      var el = inps[i];
      if (!el) continue;
      var tp = String(el.type || 'text').toLowerCase();
      if (tp === 'hidden' || tp === 'checkbox' || tp === 'radio' || tp === 'button' || tp === 'submit' || tp === 'file') continue;
      if (el.id === 'chatInp' || el.id === 'vlmAuto') continue;
      if (el.closest && el.closest('#tabs, #u20bar, #mswMenu, #chatLines, #u20lines, #logBox, #u20log, #chatBox, #vlmAuto')) continue;
      if (!isInpVis(el)) continue;

      var score = (tp === 'number' ? 120 : 80);
      var cur = el.parentElement;
      for (var d = 0; d < 4 && cur && cur !== document.body; d++) {
        var pTxt = cleanUiLabel(cur.textContent || '');
        if (pTxt.length > 420) break;
        if (pTxt.indexOf('lenh bai') >= 0 || pTxt.indexOf('phuc duyen') >= 0 || pTxt.indexOf('so luong') >= 0 ||
            pTxt.indexOf('cong hien') >= 0 || pTxt.indexOf('diem') >= 0) {
          score += 300;
          break;
        }
        if (pTxt.indexOf('huy') >= 0 && (pTxt.indexOf('doi') >= 0 || pTxt.indexOf('dong y') >= 0)) {
          score += 220;
          break;
        }
        cur = cur.parentElement;
      }
      if (score > bestScore) {
        bestScore = score;
        best = el;
      }
    }
    return best;
  }

  function findGuildQtyConfirmBtn(qtyInp, excludeBtn) {
    if (!qtyInp) return findGuildConfirmButton(excludeBtn);
    var isBtnVis = function (el) { return !!(el && !el.disabled && isDomUsable(el)); };

    var cur = qtyInp.parentElement;
    for (var d = 0; d < 5 && cur && cur !== document.body && cur !== document.documentElement; d++) {
      var btns = cur.querySelectorAll('button, [role="button"], input[type="submit"], input[type="button"], a');
      if (btns.length > 10) break;
      var best = null;
      var bestScore = -1;
      for (var i = 0; i < btns.length; i++) {
        var b = btns[i];
        if (!b || b === excludeBtn || !isBtnVis(b)) continue;
        var t = cleanUiLabel(b.textContent || b.value || '');
        if (!t || t.length > 24) continue;
        if (t === 'huy' || t === 'huy bo' || t === 'dong' || t === 'dong lai' || t === 'khong' ||
            t === 'bo qua' || t === 'max' || t === 'toi da' || t === 'x') continue;
        var sc = 0;
        if (t === 'doi') sc = 500;
        else if (t === 'dong y') sc = 460;
        else if (t === 'xac nhan') sc = 420;
        else if (t === 'chap nhan') sc = 380;
        else if (t.indexOf('doi ') === 0) sc = 340;
        else if (t === 'mua') sc = 300;
        else if (t === 'ok') sc = 200;
        if (sc > bestScore) {
          bestScore = sc;
          best = b;
        }
      }
      if (best) return best;
      cur = cur.parentElement;
    }
    return findGuildConfirmButton(excludeBtn);
  }

  async function muaTinVatThienBaoKho(I) {
    var needTv = !!(A.cfg.tbkTinVat && dayGet('tbkTv2') < 1);
    var needLb = !!(A.cfg.bangLbdt && dayGet('bangLbdt') < 1);
    var needPd = !!(A.cfg.bangPd && dayGet('bangPd') < 1);
    if (!A.cfg.on || (!needTv && !needLb && !needPd)) return false;
    var gPre = readGuildMembershipStatus();
    if (!gPre.checked) {
      try {
        var xhRpcPre = h5Get('xhRpc');
        if (typeof xhRpcPre === 'function') {
          var bhPre = await xhRpcPre('bh_get', {});
          if (bhPre && typeof bhPre === 'object') {
            var hasBangPre = !!(bhPre.co && bhPre.bang && String(bhPre.bang.ten || '').trim());
            window.H5.bangSt = {
              checked: true,
              inGuild: hasBangPre,
              bangName: hasBangPre ? String(bhPre.bang.ten).trim() : '',
              checkedAt: Date.now(),
              source: 'bh_get'
            };
            A.guildStatus = window.H5.bangSt;
            gPre = readGuildMembershipStatus();
          }
        }
      } catch (eBhPre) {}
    }
    if (gPre.checked && gPre.inGuild === false) {
      if (!A._loggedNoGuildShopSkip) {
        A._loggedNoGuildShopSkip = true;
        note('[Bang] Chưa vào Bang -> bỏ qua Shop Bang (Tín vật TBK / LBDT / Phúc Duyên)');
      }
      return false;
    }
    if (I && (I.dead || I.dg || I.sat)) return false;
    if (!canRunHiddenConsumable()) return false;
    if (!ready('tbk_tinvat', 45000)) return false;

    var prevTabBtn = document.querySelector('#tabs .on, #tabs .active, #tabs [aria-selected="true"], #u20bar .on, #u20bar .active');
    var openedMoreBtn = null;

    var findBangHoiBtn = function () {
      var ids = ['guildBtn', 'bangBtn', 'btnBang', 'u20guild', 'u20bang', 'tabGuild', 'tabBang'];
      for (var ii = 0; ii < ids.length; ii++) {
        var g = document.getElementById(ids[ii]);
        if (g && isVis(g) && !g.disabled) return g;
      }
      var attr = document.querySelectorAll('[data-tab*="guild" i], [data-tab*="bang" i], [data-open*="guild" i], [data-open*="bang" i]');
      for (var ai = 0; ai < attr.length; ai++) {
        if (isVis(attr[ai]) && !attr[ai].disabled) return attr[ai];
      }
      var all = document.querySelectorAll('#u20bar > *, #u20bar button, #tabs > *, #tabs button, #u20pop button, .u20-pop button, .more-menu button, button, [role="button"], [role="tab"], a');
      var cap = Math.min(all.length, 320);
      for (var i = 0; i < cap; i++) {
        var el = all[i];
        if (!el || !isVis(el) || el.disabled || el.id === 'vlmAuto' || el.id === 'mswBtn') continue;
        if (el.closest && el.closest('#mswMenu, #chatLines, #u20lines, #logBox, #u20log')) continue;
        var t = cleanUiLabel((el.textContent || '') + ' ' + (el.getAttribute('title') || '') + ' ' + (el.getAttribute('aria-label') || ''));
        if (t === 'bang hoi' || t.indexOf('bang hoi') >= 0 || t === 'bang h' || t === 'bang') return el;
      }
      return null;
    };

    var boughtTinVat = false;
    var anyBought = false;
    var anyPointLack = false;

    lockModal(35000);
    stealthObj().enter();
    try {
      var bangBtn = findBangHoiBtn();
      if (!bangBtn) {
        var moreBtn = document.getElementById('u20more') || document.getElementById('moreBtn') || document.getElementById('btnMore');
        if (moreBtn && isVis(moreBtn) && !moreBtn.disabled) {
          openedMoreBtn = moreBtn;
          try { dispatchRealUiClick(moreBtn); } catch (eMo) { try { moreBtn.click(); } catch (eMo2) {} }
          await sleep(260);
          bangBtn = findBangHoiBtn();
        }
      }
      if (!bangBtn) {
        note('[Bang] Khong tim thay nut Bang Hoi de doi vat pham');
        return false;
      }

      try { bangBtn.click(); } catch (eB0) {}
      await sleep(180);
      try { dispatchRealUiClick(bangBtn); } catch (eB1) {}
      await sleep(340);

      var getGuildRoot = function () {
        var md = document.getElementById('modal');
        if (md && !md.classList.contains('hidden')) return document.getElementById('mBody') || md;
        var pIds = ['t-guild', 't-bang', 'p-guild', 'p-bang', 'tab-guild', 'tab-bang', 'guildTab', 'bangTab', 'guildPane', 'bangPane', 'u20guildPane'];
        for (var pi = 0; pi < pIds.length; pi++) {
          var pe = document.getElementById(pIds[pi]);
          if (pe && isVis(pe)) return pe;
        }
        return document.body;
      };

      var waitAndClickSubTab = async function (keywords, maxWaitMs) {
        var deadline = Date.now() + (maxWaitMs || 1500);
        while (Date.now() < deadline) {
          var root = getGuildRoot();
          if (root) {
            var els = root.querySelectorAll('button, [role="tab"], [role="button"], .tab, a, div, span');
            var cap = Math.min(els.length, 320);
            for (var i = 0; i < cap; i++) {
              var b = els[i];
              if (!b || !isVis(b) || b.disabled || b.id === 'vlmAuto' || b.id === 'mswBtn') continue;
              if (b.closest && b.closest('#tabs, #u20bar, #mswMenu, #chatLines, #u20lines, #logBox, #u20log')) continue;
              if ((b.tagName === 'DIV' || b.tagName === 'SPAN') && b.children && b.children.length > 2) continue;
              var bt = cleanUiLabel(b.textContent || '');
              if (!bt || bt.length > 24) continue;
              for (var k = 0; k < keywords.length; k++) {
                if (bt === keywords[k] || bt.indexOf(keywords[k]) === 0) {
                  try { b.click(); } catch (eK0) {}
                  try { dispatchRealUiClick(b); } catch (eK1) {}
                  await sleep(320);
                  return true;
                }
              }
            }
          }
          await sleep(110);
        }
        return false;
      };

      // Bang hoi -> Cua hang -> Vat pham
      var clickedShop = await waitAndClickSubTab(['cua hang', 'shop bang', 'tiem bang'], 1600);
      if (!clickedShop) {
        var rootNoShop = getGuildRoot();
        var rootNoShopTxt = cleanUiLabel(rootNoShop ? rootNoShop.textContent : '');
        var looksNoGuild = rootNoShopTxt.indexOf('chua co bang') >= 0 ||
          rootNoShopTxt.indexOf('chua gia nhap bang') >= 0 ||
          rootNoShopTxt.indexOf('tao bang') >= 0 ||
          rootNoShopTxt.indexOf('xin vao bang') >= 0 ||
          rootNoShopTxt.indexOf('danh sach bang') >= 0;
        if (looksNoGuild) {
          A.guildStatus = { checked: true, inGuild: false, bangName: '', checkedAt: Date.now(), source: 'dom' };
          if (window.H5) window.H5.bangSt = A.guildStatus;
          if (!A._loggedNoGuildShopSkip) {
            A._loggedNoGuildShopSkip = true;
            note('[Bang] Nhân vật chưa vào Bang -> bỏ qua Shop Bang, giới hạn TBK 60p');
          }
        } else {
          note('[Bang] Da mo Bang Hoi nhung khong thay muc Cua hang');
        }
        return false;
      }
      A.guildStatus = { checked: true, inGuild: true, bangName: (A.guildStatus && A.guildStatus.bangName) || '', checkedAt: Date.now(), source: 'dom_shop' };
      if (window.H5 && (!window.H5.bangSt || !window.H5.bangSt.inGuild)) window.H5.bangSt = A.guildStatus;
      A._loggedNoGuildShopSkip = false;
      await waitAndClickSubTab(['vat pham', 'dao cu', 'tieu hao'], 1400);

      var findGuildItemCard = function (matchFn, defaultMax) {
        var root = getGuildRoot();
        if (!root) return null;
        var nodes = root.querySelectorAll('.kc, .shoprow, .qrow, .item, tr, li, div, span, p');
        var matches = [];
        for (var ni = 0; ni < nodes.length; ni++) {
          var el = nodes[ni];
          if (!isVis(el)) continue;
          if (el.closest && el.closest('#tabs, #u20bar, #chatLines, #u20lines, #logBox, #u20log')) continue;
          var meta = cleanUiLabel(extractNodeMeta(el));
          if (!meta || meta.length > 420) continue;
          if (matchFn(meta)) matches.push({ el: el, len: meta.length });
        }
        matches.sort(function (a, b) { return a.len - b.len; });

        for (var mi = 0; mi < matches.length; mi++) {
          var cur = matches[mi].el;
          for (var depth = 0; depth < 6 && cur && cur !== root && cur !== document.body; depth++) {
            var rawTxt = String(cur.textContent || '');
            var curTxt = cleanUiLabel(rawTxt);
            if (curTxt.length > 460) break;
            var rowBtns = cur.querySelectorAll ? cur.querySelectorAll('button, [role="button"], a') : [];
            var doiBtns = [];
            var disabledDone = false;
            for (var rb = 0; rb < rowBtns.length; rb++) {
              var rBtn = rowBtns[rb];
              if (!isVis(rBtn)) continue;
              var rbt = cleanUiLabel(rBtn.textContent || '');
              if (rbt === 'da doi' || rbt === 'da mua' || rbt === 'het' || rbt === 'het hang') {
                disabledDone = true;
              } else if (rbt === 'doi' || rbt.indexOf('doi ') === 0 || rbt === 'mua' || rbt.indexOf('mua ') === 0) {
                doiBtns.push(rBtn);
              }
            }
            if (doiBtns.length > 1) break;
            if (doiBtns.length === 1 || disabledDone) {
              var mLim = /hom\s*nay\s*(\d+)\s*\/\s*(\d+)/i.exec(noAccent(rawTxt));
              var used = mLim ? Number(mLim[1]) : -1;
              var maxLim = mLim ? Number(mLim[2]) : defaultMax;
              var alreadyDone = disabledDone ||
                curTxt.indexOf('da doi') >= 0 || curTxt.indexOf('da mua') >= 0 || curTxt.indexOf('het hang') >= 0 ||
                (mLim && maxLim > 0 && used >= maxLim) ||
                (doiBtns.length === 1 && doiBtns[0].disabled);
              return {
                card: cur,
                btn: doiBtns.length === 1 ? doiBtns[0] : null,
                used: used,
                max: maxLim,
                alreadyDone: alreadyDone
              };
            }
            cur = cur.parentElement;
          }
        }
        return null;
      };

      var queue = [];
      if (needTv) {
        queue.push({
          key: 'tv',
          dayKey: 'tbkTv2',
          name: 'Tín vật Thiên Bảo Khố',
          needQty: false,
          defaultMax: 1,
          match: function (m) {
            return m.indexOf('tin vat thien bao kho') >= 0 || (m.indexOf('tin vat') >= 0 && m.indexOf('bao kho') >= 0);
          }
        });
      }
      if (needLb) {
        queue.push({
          key: 'lb',
          dayKey: 'bangLbdt',
          name: 'Lệnh Bài Dã Tẩu',
          needQty: true,
          defaultMax: 10,
          match: function (m) {
            return m.indexOf('lenh bai da tau') >= 0;
          }
        });
      }
      if (needPd) {
        queue.push({
          key: 'pd',
          dayKey: 'bangPd',
          name: 'Gói 10 Phúc Duyên',
          needQty: true,
          defaultMax: 10,
          match: function (m) {
            return m.indexOf('goi 10 phuc duyen') >= 0 || (m.indexOf('goi') >= 0 && m.indexOf('phuc duyen') >= 0);
          }
        });
      }

      for (var qi = 0; qi < queue.length; qi++) {
        var item = queue[qi];
        var cardInfo = null;
        var waitItem = Date.now() + 1600;
        while (Date.now() < waitItem) {
          cardInfo = findGuildItemCard(item.match, item.defaultMax);
          if (cardInfo) break;
          await sleep(120);
        }

        if (!cardInfo) {
          note('[Bang] Khong tim thay ' + item.name + ' trong Cua hang -> Vat pham');
          continue;
        }
        if (cardInfo.alreadyDone || !cardInfo.btn) {
          dayAdd(item.dayKey, 1);
          note('[Bang] Da doi du ' + item.name + ' hom nay');
          continue;
        }

        var beforeUsed = cardInfo.used;
        var maxLim = cardInfo.max > 0 ? cardInfo.max : item.defaultMax;
        var wantQty = (beforeUsed >= 0 && maxLim > beforeUsed) ? (maxLim - beforeUsed) : item.defaultMax;
        if (wantQty < 1) wantQty = 1;

        var buyBtn = cardInfo.btn;
        try { if (buyBtn.scrollIntoView) buyBtn.scrollIntoView({ block: 'center' }); } catch (eScr) {}
        await sleep(100);
        try { buyBtn.click(); } catch (eM0) {}

        var qtyInp = null;
        var confirmBtn = null;
        var retriedBuy = false;
        var waitPop = Date.now() + 2500;
        while (Date.now() < waitPop) {
          await sleep(100);
          if (item.needQty) {
            qtyInp = findGuildQtyInput();
            if (qtyInp) break;
          }
          confirmBtn = findGuildConfirmButton(buyBtn);
          if (confirmBtn && !item.needQty) break;
          if (!retriedBuy && Date.now() > waitPop - 1800) {
            retriedBuy = true;
            try { dispatchRealUiClick(buyBtn); } catch (eM1) {}
          }
        }

        if (item.needQty && qtyInp) {
          try { qtyInp.focus(); } catch (eFoc) {}
          try { fillInp(qtyInp, String(wantQty)); } catch (eFill) {}
          if (String(qtyInp.value || '') !== String(wantQty)) {
            try {
              qtyInp.value = String(wantQty);
              qtyInp.dispatchEvent(new Event('input', { bubbles: true }));
              qtyInp.dispatchEvent(new Event('change', { bubbles: true }));
            } catch (eSet) {}
          }
          await sleep(150);
          var qtyConfirm = findGuildQtyConfirmBtn(qtyInp, buyBtn);
          if (!qtyConfirm) {
            note('[Bang] Da nhap ' + wantQty + ' cho ' + item.name + ' nhung khong thay nut Doi xac nhan');
            continue;
          }
          try { qtyConfirm.click(); } catch (eQc0) {}
          await sleep(420);
          var stillInp = findGuildQtyInput();
          if (stillInp) {
            var qtyConfirm2 = findGuildQtyConfirmBtn(stillInp, buyBtn);
            if (qtyConfirm2) {
              try { dispatchRealUiClick(qtyConfirm2); } catch (eQc1) {}
              await sleep(450);
            }
          }
          // Neu game hien them hop thoai xac nhan Dong y sau khi nhap so luong
          var extraCf = findGuildConfirmButton(buyBtn);
          if (extraCf) {
            try { extraCf.click(); } catch (eEx0) {}
            await sleep(380);
            var extraCf2 = findGuildConfirmButton(buyBtn);
            if (extraCf2) {
              try { dispatchRealUiClick(extraCf2); } catch (eEx1) {}
              await sleep(380);
            }
          }
        } else if (confirmBtn) {
          try { confirmBtn.click(); } catch (eCf0) {}
          await sleep(420);
          var stillThere = findGuildConfirmButton(buyBtn);
          if (stillThere) {
            try { dispatchRealUiClick(stillThere); } catch (eCf1) {}
            await sleep(450);
          }
          var stillAfter2 = findGuildConfirmButton(buyBtn);
          if (stillAfter2) {
            note('[Bang] Da bam Dong y (' + item.name + ') nhung hop thoai van con');
            continue;
          }
        } else {
          note('[Bang] Da bam Doi (' + item.name + ') nhung khong thay hop thoai xac nhan');
          continue;
        }

        await sleep(420);
        var afterInfo = findGuildItemCard(item.match, item.defaultMax);
        var checkRoot = document.getElementById('modal') || getGuildRoot() || document.body;
        var checkTxt = cleanUiLabel(checkRoot ? checkRoot.textContent : '');
        var progressed = !!(afterInfo && (afterInfo.alreadyDone || (beforeUsed >= 0 && afterInfo.used > beforeUsed)));

        if (!progressed && (checkTxt.indexOf('khong du') >= 0 || checkTxt.indexOf('thieu diem') >= 0 || checkTxt.indexOf('that bai') >= 0)) {
          anyPointLack = true;
          note('[Bang] Chua doi duoc ' + item.name + ' (khong du diem cong hien)');
          continue;
        }
        if (!progressed && beforeUsed >= 0 && afterInfo && afterInfo.used === beforeUsed) {
          note('[Bang] Chua ghi nhan tang luot doi ' + item.name + ' (' + afterInfo.used + '/' + maxLim + '), se thu lai');
          continue;
        }

        var doneAll = !afterInfo || afterInfo.alreadyDone || (afterInfo.used >= maxLim);
        if (doneAll) {
          dayAdd(item.dayKey, 1);
        }
        anyBought = true;
        if (item.key === 'tv') {
          boughtTinVat = true;
          tbkClearXong();
          A.tbkFailCount = 0;
          note('Da doi 1 Tin vat Thien Bao Kho (+60p -> toi da 120p)');
        } else {
          var gotCount = (afterInfo && beforeUsed >= 0 && afterInfo.used > beforeUsed) ? (afterInfo.used - beforeUsed) : wantQty;
          note('Da doi ' + gotCount + ' ' + item.name + ' (Bang hoi -> Cua hang -> Vat pham)');
        }
        await sleep(250);
      }

      if (!anyBought && anyPointLack) {
        A.cool.tbk_tinvat = Date.now() + 600000;
      }
      return boughtTinVat;
    } finally {
      await closeModalCleanly(document.getElementById('modal'));
      if (prevTabBtn && prevTabBtn.isConnected && isVis(prevTabBtn)) {
        try { prevTabBtn.click(); } catch (ePr) {}
      }
      if (openedMoreBtn && openedMoreBtn.isConnected) {
        try {
          var pop = document.querySelector('#u20pop, .u20-pop, .u20-more, .more-menu, [data-more-pop]');
          if (pop && isVis(pop)) openedMoreBtn.click();
        } catch (eMp) {}
      }
      stealthObj().leave();
      unlockModal();
    }
  }
  async function dungTinVatThienBaoKho(I, forceAfterBuy) {
    if (!A.cfg.on || !A.cfg.tbkTinVat) return false;
    var gUseChk = readGuildMembershipStatus();
    if (gUseChk.checked && gUseChk.inGuild === false) return false;
    if (dayGet('tbkTvUse') >= 1) return false;
    if (I && (I.dead || I.dg || I.sat)) return false;
    if (isModalLocked()) await waitModalLockFree(5000);
    if (forceAfterBuy) {
      var mdWaitEnd = Date.now() + 1800;
      while (Date.now() < mdWaitEnd) {
        var mdPre = document.getElementById('modal');
        if (!mdPre || mdPre.classList.contains('hidden')) break;
        await closeModalCleanly(mdPre);
        await sleep(120);
      }
      if (isAuthOrProtectedModalOpen()) {
        note('[TBK] Tam hoan dung Tin vat vi dang mo hop thoai dang nhap/bao ve');
        return false;
      }
    } else if (!canRunHiddenConsumable()) {
      return false;
    }
    if (!forceAfterBuy && !ready('tbk_use_tinvat', 30000)) return false;
    if (forceAfterBuy) A.cool.tbk_use_tinvat = Date.now() + 15000;

    var isElemShown = function (el) { return isDomUsable(el); };

    var getQuestRoot = function () {
      var md = document.getElementById('modal');
      if (md && !md.classList.contains('hidden')) return document.getElementById('mBody') || md;
      var pIds = ['t-quest', 'p-quest', 'questPane', 'questTab', 'nvPane'];
      for (var pi = 0; pi < pIds.length; pi++) {
        var pe = document.getElementById(pIds[pi]);
        if (pe && isElemShown(pe)) return pe;
      }
      return null;
    };

    var isUseLabel = function (t) {
      if (!t || t.length > 36) return false;
      if (t.indexOf('bam lai') >= 0 || t.indexOf('an lai') >= 0 || t.indexOf('huy') >= 0 || t.indexOf('dong') >= 0) return false;
      return t === 'dung' || t === 'su dung' || t === 'dung ngay' ||
        /^dung\s*\(?\s*\d+\s*\)?$/.test(t) ||
        /^su\s*dung\s*\(?\s*\d+\s*\)?$/.test(t) ||
        t.indexOf('dung tin vat') === 0 ||
        t.indexOf('dung +60') === 0;
    };

    var isConfirmUseLabel = function (t) {
      if (!t || t.length > 44) return false;
      return t === 'bam lai de dung' || t.indexOf('bam lai de dung') >= 0 ||
        t === 'an lai de dung' || t.indexOf('an lai de dung') >= 0 ||
        t.indexOf('xac nhan dung') >= 0;
    };

    var findTbkSection = function () {
      var qRoot = getQuestRoot();
      var roots = qRoot ? [qRoot, document] : [document];
      for (var ri = 0; ri < roots.length; ri++) {
        var root = roots[ri];
        var nodes = root.querySelectorAll('div, section, li, tr, p, span');
        var matches = [];
        var cap = (root === document) ? Math.min(nodes.length, 3000) : nodes.length;
        for (var i = 0; i < cap; i++) {
          var el = nodes[i];
          if (!el || !isElemShown(el)) continue;
          if (el.id === 'vlmAuto' || el.id === 'mswBtn') continue;
          if (el.closest && el.closest('#tabs, #u20bar, #modeSw, #mswMenu, #chatLines, #u20lines, #logBox, #u20log, #vlmAuto')) continue;
          var lbl = cleanUiLabel(el.textContent || '');
          if (!lbl || lbl.length > 360) continue;
          if (lbl.indexOf('tin vat thien bao kho') >= 0 || (lbl.indexOf('tin vat') >= 0 && lbl.indexOf('bao kho') >= 0)) {
            matches.push({ el: el, len: lbl.length });
          }
        }
        matches.sort(function (a, b) { return a.len - b.len; });

        for (var mi = 0; mi < matches.length; mi++) {
          var cur = matches[mi].el;
          var fallbackSec = cur;
          for (var d = 0; d < 5 && cur && cur !== document.body && cur !== document.documentElement; d++) {
            if (cur.querySelector && cur.querySelector('canvas, #tabs, #u20bar')) break;
            var cTxt = cleanUiLabel(cur.textContent || '');
            if (cTxt.length > 720) break;
            fallbackSec = cur;
            var btns = cur.querySelectorAll ? cur.querySelectorAll('button, [role="button"], a') : [];
            for (var bi = 0; bi < btns.length; bi++) {
              var bt = cleanUiLabel(btns[bi].textContent || '');
              if (isUseLabel(bt) || isConfirmUseLabel(bt)) {
                return cur;
              }
            }
            cur = cur.parentElement;
          }
          if (fallbackSec) return fallbackSec;
        }
      }
      return null;
    };

    var parseTbkSecState = function (secEl) {
      if (!secEl) return { usedToday: false, cnt: -1 };
      var na = noAccent(secEl.textContent || '').replace(/\s+/g, ' ').trim();
      var pNa = na;
      if (secEl.parentElement) {
        var pt = noAccent(secEl.parentElement.textContent || '').replace(/\s+/g, ' ').trim();
        if (pt.length < 950) pNa = pt;
      }
      var usedToday = /hom\s*nay\s*1\s*\/\s*1/i.test(na) ||
        /\/\s*120\s*phut/i.test(pNa) ||
        /120\s*\/\s*120/i.test(pNa);
      var mCnt = /tin\s*vat\s*thien\s*bao\s*kho\s*:?\s*(\d+)/i.exec(na);
      var cnt = mCnt ? Number(mCnt[1]) : -1;
      return { usedToday: usedToday, cnt: cnt };
    };

    var findTbkUseBtnIn = function (secEl, confirmOnly) {
      if (!secEl) return null;
      var scopes = [secEl];
      if (secEl.parentElement && (secEl.parentElement.textContent || '').length < 950) {
        scopes.push(secEl.parentElement);
      }
      for (var si = 0; si < scopes.length; si++) {
        var btns = scopes[si].querySelectorAll('button, [role="button"], a');
        for (var i = 0; i < btns.length; i++) {
          var b = btns[i];
          if (!b || !isElemShown(b)) continue;
          if (b.id === 'vlmAuto' || b.id === 'mswBtn') continue;
          var t = cleanUiLabel(b.textContent || '');
          if (isConfirmUseLabel(t)) {
            return { el: b, isConfirm: true, disabled: !!b.disabled };
          }
          if (!confirmOnly && isUseLabel(t)) {
            return { el: b, isConfirm: false, disabled: !!b.disabled };
          }
        }
      }
      if (confirmOnly) {
        var cfModalBtn = findGuildConfirmButton(null);
        if (cfModalBtn && isElemShown(cfModalBtn) && !cfModalBtn.disabled) {
          return { el: cfModalBtn, isConfirm: true, disabled: false };
        }
      }
      return null;
    };

    var findQuestTabBtn = function () {
      var ids = ['questBtn', 'nvBtn', 'btnQuest', 'btnNv', 'u20quest', 'u20nv', 'tabQuest', 'tabNv'];
      for (var ii = 0; ii < ids.length; ii++) {
        var q = document.getElementById(ids[ii]);
        if (q && isElemShown(q) && !q.disabled) return q;
      }
      var attr = document.querySelectorAll('[data-tab*="quest" i], [data-tab*="nv" i], [data-open*="quest" i], [title*="Nhiệm vụ" i], [aria-label*="Nhiệm vụ" i]');
      for (var ai = 0; ai < attr.length; ai++) {
        if (isElemShown(attr[ai]) && !attr[ai].disabled) return attr[ai];
      }
      var prioSelectors = ['#u20bar > *, #u20bar button, #tabs > *, #tabs button, #u20pop button, .u20-pop button, .more-menu button', 'button, [role="button"], [role="tab"], a'];
      for (var ps = 0; ps < prioSelectors.length; ps++) {
        var all = document.querySelectorAll(prioSelectors[ps]);
        var cap = Math.min(all.length, 600);
        for (var i = 0; i < cap; i++) {
          var el = all[i];
          if (!el || !isElemShown(el) || el.disabled) continue;
          if (el.id === 'vlmAuto' || el.id === 'mswBtn') continue;
          if (el.closest && el.closest('#modeSw, #mswMenu, #chatLines, #u20lines, #logBox, #u20log')) continue;
          var t = cleanUiLabel((el.textContent || '') + ' ' + (el.getAttribute('title') || '') + ' ' + (el.getAttribute('aria-label') || ''));
          if (t === 'nhiem vu') return el;
        }
      }
      return null;
    };

    var findTbkTileBtn = function () {
      var qRoot = getQuestRoot();
      var roots = qRoot ? [qRoot, document] : [document];
      for (var ri = 0; ri < roots.length; ri++) {
        var root = roots[ri];
        var els = root.querySelectorAll('button, [role="tab"], [role="button"], .tab, .qtab, li, a, div, span');
        var cap = (root === document) ? Math.min(els.length, 2500) : els.length;
        var best = null;
        var bestScore = -1;
        for (var i = 0; i < cap; i++) {
          var el = els[i];
          if (!el || !isElemShown(el) || el.disabled) continue;
          if (el.id === 'vlmAuto' || el.id === 'mswBtn') continue;
          if (el.closest && el.closest('#tabs, #u20bar, #modeSw, #mswMenu, #chatLines, #u20lines, #logBox, #u20log, #vlmAuto')) continue;
          if ((el.tagName === 'DIV' || el.tagName === 'SPAN') && el.children && el.children.length > 3) continue;
          var t = cleanUiLabel(el.textContent || '');
          if (!t || t.length > 56) continue;
          if (t.indexOf('vao thien bao kho') >= 0 || t.indexOf('tin vat') >= 0 || t.indexOf('huy theo doi') >= 0) continue;
          if (t === 'thien bao kho' || t.indexOf('thien bao kho ') === 0) {
            var pBtn = el.closest ? (el.closest('button, [role="button"], [role="tab"], li, a') || el) : el;
            if (!pBtn || !isElemShown(pBtn) || pBtn.disabled) continue;
            var pLbl = cleanUiLabel(pBtn.textContent || '');
            if (pLbl.length > 68 || pLbl.indexOf('huy theo doi') >= 0 || pLbl.indexOf('hom nay') >= 0) continue;
            var score = (t === 'thien bao kho' ? 200 : 140) + (pBtn.tagName === 'BUTTON' || pBtn.getAttribute('role') === 'tab' ? 50 : 0);
            if (score > bestScore) {
              bestScore = score;
              best = pBtn;
            }
          }
        }
        if (best) return best;
      }
      return null;
    };

    var prevTabBtn = document.querySelector('#tabs .on, #tabs .active, #tabs [aria-selected="true"], #u20bar .on, #u20bar .active');
    var openedMoreBtn = null;
    var nvBtn = null;
    var wasAlreadyOpen = !!findTbkSection();

    lockModal(22000);
    stealthObj().enter();
    try {
      var sec = findTbkSection();
      if (!sec) {
        var tilePre = findTbkTileBtn();
        if (!tilePre) {
          nvBtn = findQuestTabBtn();
          if (!nvBtn) {
            var moreBtn = document.getElementById('u20more') || document.getElementById('moreBtn') || document.getElementById('btnMore');
            if (moreBtn && isElemShown(moreBtn) && !moreBtn.disabled) {
              openedMoreBtn = moreBtn;
              try { moreBtn.click(); } catch (eMo0) {}
              await sleep(240);
              nvBtn = findQuestTabBtn();
            }
          }
          if (!nvBtn) {
            note('[TBK] Khong tim thay nut Nhiem vu de dung Tin vat');
            return false;
          }
          try { nvBtn.click(); } catch (eNv0) {}
          var retriedNv = false;
          var wNv = Date.now() + 1600;
          while (Date.now() < wNv) {
            await sleep(110);
            sec = findTbkSection();
            tilePre = findTbkTileBtn();
            if (sec || tilePre) break;
            if (!retriedNv && Date.now() > wNv - 1050) {
              retriedNv = true;
              try { dispatchRealUiClick(nvBtn); } catch (eNv1) {}
            }
          }
        }

        if (!sec && tilePre) {
          try { if (tilePre.scrollIntoView) tilePre.scrollIntoView({ block: 'center' }); } catch (eSc0) {}
          await sleep(70);
          try { tilePre.click(); } catch (eTl0) {}
          var retriedTl = false;
          var wTl = Date.now() + 1600;
          while (Date.now() < wTl) {
            await sleep(110);
            sec = findTbkSection();
            if (sec) break;
            if (!retriedTl && Date.now() > wTl - 1050) {
              retriedTl = true;
              try { dispatchRealUiClick(tilePre); } catch (eTl1) {}
            }
          }
        }
      }

      if (!sec) {
        note('[TBK] Da mo Nhiem vu nhung khong thay muc Tin vat Thien Bao Kho');
        return false;
      }

      var st0 = parseTbkSecState(sec);
      if (st0.usedToday) {
        dayAdd('tbkTvUse', 1);
        tbkClearXong();
        A.tbkFailCount = 0;
        note('[TBK] Da dung Tin vat Thien Bao Kho hom nay (120p)');
        return true;
      }
      if (st0.cnt === 0) {
        note('[TBK] Chua co Tin vat Thien Bao Kho (0 cai) de dung');
        return false;
      }

      var u1 = findTbkUseBtnIn(sec, false);
      if (!u1 || !u1.el || u1.disabled) {
        var stChk = parseTbkSecState(sec);
        if (stChk.usedToday) {
          dayAdd('tbkTvUse', 1);
          tbkClearXong();
          A.tbkFailCount = 0;
          return true;
        }
        note('[TBK] Khong tim thay nut Dung Tin vat dang hoat dong');
        return false;
      }

      var u2 = null;
      if (u1.isConfirm) {
        u2 = u1;
      } else {
        try { if (u1.el.scrollIntoView) u1.el.scrollIntoView({ block: 'center' }); } catch (eSc1) {}
        await sleep(80);
        try { u1.el.click(); } catch (eU1a) {}

        var retriedU1 = false;
        var wCf = Date.now() + 2000;
        while (Date.now() < wCf) {
          await sleep(100);
          var curSec1 = findTbkSection() || sec;
          if (parseTbkSecState(curSec1).usedToday) {
            dayAdd('tbkTvUse', 1);
            tbkClearXong();
            A.tbkFailCount = 0;
            note('Da dung Tin vat Thien Bao Kho (+60p -> 120p/ngay)');
            return true;
          }
          u2 = findTbkUseBtnIn(curSec1, true);
          if (u2 && u2.el) break;
          if (!retriedU1 && Date.now() > wCf - 1350) {
            retriedU1 = true;
            var u1Now = findTbkUseBtnIn(curSec1, false);
            if (u1Now && u1Now.el && !u1Now.isConfirm) {
              try { dispatchRealUiClick(u1Now.el); } catch (eU1b) {}
            }
          }
        }
      }

      if (!u2 || !u2.el) {
        note('[TBK] Da bam Dung nhung khong thay nut Bam lai de dung');
        return false;
      }

      try { u2.el.click(); } catch (eU2a) {}
      var retriedU2 = false;
      var confirmed = false;
      var wDone = Date.now() + 2400;
      while (Date.now() < wDone) {
        await sleep(120);
        var curSec2 = findTbkSection() || sec;
        var st2 = parseTbkSecState(curSec2);
        var uNow2 = findTbkUseBtnIn(curSec2, false);
        if (st2.usedToday || (st0.cnt > 0 && st2.cnt >= 0 && st2.cnt < st0.cnt) || (uNow2 && !uNow2.isConfirm && uNow2.disabled)) {
          confirmed = true;
          break;
        }
        if (!retriedU2 && Date.now() > wDone - 1750 && uNow2 && uNow2.isConfirm && uNow2.el) {
          retriedU2 = true;
          try { dispatchRealUiClick(uNow2.el); } catch (eU2b) {}
        }
      }

      if (!confirmed) {
        note('[TBK] Da bam Bam lai de dung nhung chua thay cap nhat 120p, se thu lai');
        return false;
      }

      dayAdd('tbkTvUse', 1);
      tbkClearXong();
      A.tbkFailCount = 0;
      note('Da dung Tin vat Thien Bao Kho (+60p -> tong 120p/ngay)');
      return true;
    } finally {
      await closeModalCleanly(document.getElementById('modal'));
      if (!wasAlreadyOpen) {
        if (prevTabBtn && prevTabBtn.isConnected && isVis(prevTabBtn)) {
          try { prevTabBtn.click(); } catch (ePr2) {}
        } else if (nvBtn && nvBtn.isConnected && findTbkSection()) {
          try { nvBtn.click(); } catch (eFold) {}
        }
      }
      if (openedMoreBtn && openedMoreBtn.isConnected) {
        try {
          var pop = document.querySelector('#u20pop, .u20-pop, .u20-more, .more-menu, [data-more-pop]');
          if (pop && isVis(pop)) openedMoreBtn.click();
        } catch (eMp2) {}
      }
      stealthObj().leave();
      unlockModal();
    }
  }

  async function muaVaDungTinVatThienBaoKho(I) {
    var gWrapChk = readGuildMembershipStatus();
    if (gWrapChk.checked && gWrapChk.inGuild === false) return false;
    var boughtTv = await muaTinVatThienBaoKho(I);
    if (A.cfg.on && A.cfg.tbkTinVat && dayGet('tbkTvUse') < 1) {
      if (boughtTv) {
        delete A.cool.tbk_use_tinvat;
        await sleep(450);
      }
      var usedTv = await dungTinVatThienBaoKho(I, !!boughtTv);
      if (boughtTv && !usedTv && A.cfg.on && dayGet('tbkTvUse') < 1) {
        await sleep(900);
        delete A.cool.tbk_use_tinvat;
        usedTv = await dungTinVatThienBaoKho(I, true);
      }
      return !!(boughtTv || usedTv);
    }
    return boughtTv;
  }
  function getLiveCombatBlocker(I) {
    try {
      var now = Date.now();
      var h5 = (typeof window !== 'undefined' && window.H5) ? window.H5 : null;
      var h5st = (h5 && h5.st && typeof h5.st === 'object') ? h5.st : null;
      var blk = '';
      if (h5 && h5.busy && h5.busy.run) blk = 'busy_run';
      else if (h5st && h5st.run && typeof h5st.run === 'object' && h5st.run.mode &&
               h5st.run.mode !== 'tw' && h5st.run.mode !== 'farm') {
        blk = 'run_' + String(h5st.run.mode);
      } else if (h5st && h5st.ve && typeof h5st.ve === 'object' &&
                 h5st.ve.kind === 'st' && (!h5st.ve.exp || h5st.ve.exp > now)) {
        blk = 'sat_ve';
      } else if (h5 && h5.tbkSt && h5.tbkSt.dang) {
        blk = 'tbk';
      } else if (I && I.sat) {
        blk = 'sat';
      } else if (I && I.dg) {
        blk = 'dg';
      } else if (typeof isInTbkNow === 'function' && isInTbkNow()) {
        blk = 'tbk';
      } else if (typeof isInWbNow === 'function' && isInWbNow()) {
        blk = 'wb';
      } else if (A.st && (now - A.stT < 15000) && A.st.noi) {
        var noiS = noAccent(String(A.st.noi)).toLowerCase();
        if (noiS === 'satthu' || noiS === 'phoban' || noiS === 'thuyen' ||
            noiS === 'bosstuan' || noiS === 'tbk' || noiS === 'baokho') {
          blk = 'noi_' + noiS;
        }
      }
      if (blk) {
        A._lastBlockerAt = now;
        A._lastBlockerType = blk;
      }
      return blk;
    } catch (eBlk) {}
    return '';
  }

  async function cheDo(I) {
    var now = Date.now();
    var devTiming = getDeviceProfileTiming();
    var lv = (I.lvl | 0) > 0 ? (I.lvl | 0) : 100;
    var t = I.dt || {};
    var domMode = readDomModeFallback();
    var mode = domMode || I.mode || 'farm';
    var inTowerRightNow = !!(I.tower || (A.st && A.st.noi === 'thap') || isInTowerNow());
    updateTowerTelemetry(now, I, inTowerRightNow);

    // 1. Theo dõi tiến triển Dã Tẩu (chống kẹt 30p) & Phó Bản (chống kẹt 3h + nhận diện hết lượt nhanh 15s)
    var dtToday = (t.today | 0);
    var dtProgressed = (dtToday !== A.dtLastToday);
    if (dtProgressed) {
      A.dtLastToday = dtToday;
      A.dtLastProgressAt = now;
    } else if (!A.dtLastProgressAt) {
      A.dtLastProgressAt = now;
    }
    var stFresh = !!(A.st && (now - A.stT < 20000));
    var dtDoneByApi = !!(t.du || (dtToday >= ((t.max | 0) > 0 ? (t.max | 0) : 200) && ((I.ldt | 0) <= 0 || !(typeof t.con === 'number' && t.con > 0))));
    if (dtProgressed || (I.ldt | 0) > (A.dtLastLdt | 0)) {
      delete A.cool.dt_stall_skip;
      A.dtQuestSince = 0;
    }
    A.dtLastLdt = (I.ldt | 0);
    if (A.cfg.dt && !dtDoneByApi && mode === 'quest' && !I.sat && !I.dg && !I.dead) {
      var noMoreLdt = ((I.ldt | 0) <= 0) && (!A.cfg.ldtMua || dayGet('ldtMuaDone') > 0 || ((I.ldtMax | 0) > 0 && (I.ldtMua | 0) >= (I.ldtMax | 0)));
      var dtStallLim = noMoreLdt ? (3 * 60000) : (6 * 60000);
      if (!A.dtQuestSince) A.dtQuestSince = now;
      else if (now - A.dtQuestSince >= 120000 && (I.ldt | 0) > 0 && dayGet('dtCancel') < 5 && ready('dt_cancel_try', 45000)) {
        // Kiem tra kẹt Dã Tẩu map/quái khó -> thử đổi nhiệm vụ bằng #dtCancel (giữ chuỗi, tối đa 5 lần/ngày)
        var dtCancelBtn = document.getElementById('dtCancel');
        if (dtCancelBtn && !dtCancelBtn.disabled && !isModalLocked()) {
          try {
            dtCancelBtn.click();
            await sleep(260);
            var askBoxEl = document.getElementById('askBox');
            var askTxt = askBoxEl ? noAccent(askBoxEl.textContent || '') : '';
            if (askBoxEl && isVis(askBoxEl)) {
              var okBtnDt = document.getElementById('askOk');
              var noBtnDt = document.getElementById('askNo');
              if (askTxt.indexOf('lenh bai') >= 0 && (I.ldt | 0) > 0 && okBtnDt) {
                okBtnDt.click();
                dayAdd('dtCancel', 1);
                A.dtQuestSince = now;
                A.dtUnreach = false;
                note('Da Tau ket map kho -> dung 1 LBDT doi nhiem vu giu chuoi (' + dayGet('dtCancel') + '/5)');
              } else if (noBtnDt) {
                noBtnDt.click();
                A.dtUnreach = true;
              }
            }
          } catch (eDtCan) {}
        }
      }
      if (now - A.dtQuestSince > dtStallLim) {
        A.cool.dt_stall_skip = now + 20 * 60000;
        A.dtQuestSince = 0;
        A.dtUnreach = true;
        note('Da Tau khong tien trien qua ' + Math.round(dtStallLim / 60000) + 'p (LBDT=' + (I.ldt | 0) + ') -> tam bo qua 20p de chuyen tiep hoat dong');
      }
    } else {
      A.dtQuestSince = 0;
      if (dtDoneByApi) A.dtUnreach = false;
    }
    var dtNoProg8m = !!(A.cfg.dt && !dtDoneByApi && A.dtLastProgressAt > 0 && (now - A.dtLastProgressAt > 8 * 60000));
    if (dtNoProg8m && !(A.cool.dt_stall_skip && now < A.cool.dt_stall_skip)) {
      A.cool.dt_stall_skip = now + 20 * 60000;
      note('Dã Tẩu không tăng tiến độ > 8p -> tạm bỏ qua 20p để nhường lượt Leo Tháp');
    }
    var dtStalled30m = !!(A.cfg.dt && !dtDoneByApi && (dtNoProg8m || (A.cool.dt_stall_skip && now < A.cool.dt_stall_skip)));

    var truthCheDo = readServerTruth(I);
    var curDgCheDo = getCurDungeonState();
    var inPbNow = !!(curDgCheDo.inNormalDg || (!curDgCheDo.inMuDg && (I.dg || (stFresh && A.st.noi === 'phoban') || mode === 'dg')));
    if (inPbNow && !pbXong()) {
      if (!A.pbStartedAt) A.pbStartedAt = now;
      var pbSigCur = [I.exp || 0, lv, I.luong || 0, I.knb || 0, I.knbk || 0, (t.today | 0), (A.info && A.info.towerToday) | 0].join('|');
      if (pbSigCur !== A.pbSig) {
        A.pbSig = pbSigCur;
        A.pbSigAt = now;
      } else if (A.pbSigAt > 0 && (now - A.pbSigAt >= 8 * 60000)) {
        A.cool.pb_soft_skip = now + 10 * 60000;
        A.pbSigAt = now;
        A.pbOut = 0;
        A.pendingTick = true;
        note('Pho Ban dung im chi so 8p -> tam nghi 10p chuyen hoat dong khac');
      }
    } else {
      A.pbStartedAt = 0;
      A.pbSig = '';
      A.pbSigAt = 0;
    }
    var pbOver3h = !!(A.pbStartedAt > 0 && (now - A.pbStartedAt > 3 * 3600000));

    if (pbOver3h && !pbXong()) {
      dayAdd('pbx', 1);
      A.pbStartedAt = 0;
      A.pbOut = 0;
      note('Phó Bản quá 3 giờ không dứt → nhả về lịch bình thường (10p quét lại)');
    } else if (A.cfg.pb && !pbXong()) {
      var pbApi = getPbApiRem(I);
      var pbHetApi = pbApi.serverConfirmed ? pbApi.hasZero : (pbApi.hasZero || isDungeonListExhaustedInDom());
      if (!pbApi.serverConfirmed && !pbHetApi && !I.dg && A.pbInitProbedDay !== vnDay() && ready('pb_init_probe', 25000)) {
        var pbInitRes = await probeDungeonInQuestTab();
        if (pbInitRes && pbInitRes.checked) {
          A.pbInitProbedDay = vnDay();
          if (pbInitRes.exhausted) {
            pbHetApi = true;
            A.pbxDomVerifiedToday = vnDay();
            A.pbxApiBaseline = pbApi.maxPos;
            note('Quét đầu phiên: Phó bản đã hết lượt hôm nay (' + pbInitRes.summary + ')');
          }
        }
      }
      if (pbHetApi) {
        dayAdd('pbx', 1);
        A.pbOut = 0;
        A.pbLiveHetHits = 0;
        A.pbLiveHetFirstAt = 0;
        A.pbBaseLogSet = null;
        A.pbStartedAt = 0;
        A.pbSoftSkipCount = 0;
        note('xong phó bản hôm nay → chuyển tiếp hoạt động');
      } else {
        var trong = !!(curDgCheDo.inNormalDg || (!curDgCheDo.inMuDg && (I.dg || (stFresh && A.st.noi === 'phoban'))));
        if (trong) A.pbSoftSkipCount = 0;
        var ltOk = !stFresh || !A.st.lt || A.st.lt === 'noi' || A.st.lt === 'khong';
        var lien = A.pbSeen && now - A.pbSeen < 180000;
        A.pbSeen = now;
        if (mode !== 'dg' || trong || I.dead || I.sat || !lien) {
          A.pbOut = 0;
          A.pbLiveHetHits = 0;
          A.pbLiveHetFirstAt = 0;
          A.pbBaseLogSet = null;
        } else if (!A.pbOut) {
          A.pbOut = now;
          A.pbLiveHetHits = 0;
          A.pbLiveHetFirstAt = 0;
          A.pbBaseLogSet = snapshotBossHkChatSet();
        } else {
          var liveHet = detectDungeonExhaustedInLiveUi();
          if (liveHet) {
            A.pbLiveHetHits = (A.pbLiveHetHits | 0) + 1;
            if (!A.pbLiveHetFirstAt) A.pbLiveHetFirstAt = now;
          }
          var outElapsed = now - A.pbOut;
          var shouldEarlyProbe = (liveHet && outElapsed >= 3000) || (outElapsed > devTiming.pbFirstProbeMs);
          if (shouldEarlyProbe && ready('pb_probe', devTiming.pbProbeCoolMs)) {
            var pbProbeRes = await probeDungeonInQuestTab();
            if (pbProbeRes && pbProbeRes.checked && pbProbeRes.exhausted) {
              dayAdd('pbx', 1);
              A.pbxDomVerifiedToday = vnDay();
              A.pbxApiBaseline = pbApi.maxPos;
              delete A.cool.pb_soft_skip;
              A.pbSoftSkipConfirmedHasTurns = false;
              A.pbSoftSkipCount = 0;
              A.pbOut = 0;
              A.pbLiveHetHits = 0;
              A.pbLiveHetFirstAt = 0;
              A.pbBaseLogSet = null;
              A.pbStartedAt = 0;
              A.pendingTick = true;
              note('Xác minh Nhiệm vụ -> Phó bản hết lượt (' + pbProbeRes.summary + ') -> chuyển tiếp hoạt động');
              publishLiveTelemetry();
            } else if (liveHet && (!pbProbeRes || !pbProbeRes.checked) && (A.pbLiveHetHits >= 2) && (now - A.pbLiveHetFirstAt >= 4000)) {
              dayAdd('pbx', 1);
              A.pbxDomVerifiedToday = vnDay();
              A.pbxApiBaseline = pbApi.maxPos;
              delete A.cool.pb_soft_skip;
              A.pbSoftSkipConfirmedHasTurns = false;
              A.pbSoftSkipCount = 0;
              A.pbOut = 0;
              A.pbLiveHetHits = 0;
              A.pbLiveHetFirstAt = 0;
              A.pbBaseLogSet = null;
              A.pbStartedAt = 0;
              A.pendingTick = true;
              note('Thông báo game: Hết lượt Phó bản -> chuyển tiếp hoạt động');
              publishLiveTelemetry();
            } else if (pbProbeRes && pbProbeRes.checked && !pbProbeRes.exhausted && (outElapsed > devTiming.pbSecondProbeMs)) {
              A.pbSoftSkipCount = (A.pbSoftSkipCount | 0) + 1;
              var pbSkipMin = (A.pbSoftSkipCount >= 2) ? 15 : 5;
              A.pbSoftSkipConfirmedHasTurns = true;
              A.cool.pb_soft_skip = now + pbSkipMin * 60000;
              A.pbOut = 0;
              A.pbLiveHetHits = 0;
              A.pbLiveHetFirstAt = 0;
              A.pbBaseLogSet = null;
              A.pbStartedAt = 0;
              A.pendingTick = true;
              note('Phó Bản còn lượt (' + pbProbeRes.summary + ') nhưng chưa vào được sau ' + Math.round(outElapsed / 1000) + 's -> tạm nghỉ ' + pbSkipMin + 'p rồi thử lại');
            }
          } else if ((ltOk && (outElapsed > devTiming.pbSecondProbeMs)) || (outElapsed > devTiming.pbSoftSkipMaxMs)) {
            var pbProbeFinal = await probeDungeonInQuestTab();
            if (pbProbeFinal && pbProbeFinal.checked && pbProbeFinal.exhausted) {
              dayAdd('pbx', 1);
              A.pbxDomVerifiedToday = vnDay();
              A.pbxApiBaseline = pbApi.maxPos;
              delete A.cool.pb_soft_skip;
              A.pbSoftSkipConfirmedHasTurns = false;
              A.pbSoftSkipCount = 0;
              A.pbOut = 0;
              A.pbLiveHetHits = 0;
              A.pbLiveHetFirstAt = 0;
              A.pbBaseLogSet = null;
              A.pbStartedAt = 0;
              A.pendingTick = true;
              note('Xác minh Nhiệm vụ -> Phó bản hết lượt hôm nay (' + pbProbeFinal.summary + ') -> chuyển tiếp hoạt động');
              publishLiveTelemetry();
            } else if (liveHet && (!pbProbeFinal || !pbProbeFinal.checked) && (A.pbLiveHetHits >= 2) && (now - A.pbLiveHetFirstAt >= 4000)) {
              dayAdd('pbx', 1);
              A.pbxDomVerifiedToday = vnDay();
              A.pbxApiBaseline = pbApi.maxPos;
              delete A.cool.pb_soft_skip;
              A.pbSoftSkipConfirmedHasTurns = false;
              A.pbSoftSkipCount = 0;
              A.pbOut = 0;
              A.pbLiveHetHits = 0;
              A.pbLiveHetFirstAt = 0;
              A.pbBaseLogSet = null;
              A.pbStartedAt = 0;
              A.pendingTick = true;
              note('Thông báo game: Hết lượt Phó bản -> chuyển tiếp hoạt động');
              publishLiveTelemetry();
            } else {
              A.pbSoftSkipCount = (A.pbSoftSkipCount | 0) + 1;
              var pbSkipMinF = (A.pbSoftSkipCount >= 2) ? 15 : 5;
              A.pbSoftSkipConfirmedHasTurns = false;
              A.cool.pb_soft_skip = now + pbSkipMinF * 60000;
              A.pbOut = 0;
              A.pbLiveHetHits = 0;
              A.pbLiveHetFirstAt = 0;
              A.pbBaseLogSet = null;
              A.pbStartedAt = 0;
              A.pendingTick = true;
              note('Chưa xác nhận hết lượt Phó Bản sau ' + Math.round(outElapsed / 1000) + 's -> tạm bỏ qua ' + pbSkipMinF + 'p để quét lại (không khóa cả ngày)');
              publishLiveTelemetry();
            }
          }
        }
      }
    }
    if (isUserControlling(3500)) return;

    var forceOnlyTower = !!A.cfg.thapNeDon;

    // 2. Hồi phục nhanh sau khi gục/trọng thương -> quay lại Tháp ngay, không chờ lâu bên ngoài
    if (hasHeavyInjury(I)) {
      A.koWaitingRecovery = true;
      if (!A.koDetectedAt) A.koDetectedAt = now;
      var koDeadElapsed = now - (A.koDetectedAt || now);
      if ((A._expectedMode === 'tower' || (A.towerMetric && A.towerMetric.wasInTower)) && ready('ko_dead_tower_note', 8000)) {
        var twKoFl = (A.towerMetric && A.towerMetric.floor > 0) ? (' tầng ' + A.towerMetric.floor) : '';
        note('💀 Nhân vật gục/trọng thương khi Leo Tháp' + twKoFl + ' -> đang chờ hồi sinh để vào lại Tháp ngay!');
      }
      if ((A._expectedMode === 'tower' || (A.towerMetric && A.towerMetric.wasInTower))) {
        window.__vlmOrbitTowerActive = false;
        if (koDeadElapsed >= 6000 && koDeadElapsed < 75000 && A.cfg.on && !isUserControlling(3500) && ready('ko_soft_revive', 12000)) {
          try {
            var h5Soft = window.H5;
            var setPrefSoft = (h5Soft && typeof h5Soft.G === 'function') ? h5Soft.G('setUiPref') : null;
            if (typeof setPrefSoft === 'function') setPrefSoft({ black: false, saver: false });
          } catch (eSoft) {}
          var revBtn = document.querySelector('#btnRevive, #bRevive, [data-revive]');
          if (revBtn && isVis(revBtn) && !revBtn.disabled) {
            try { revBtn.click(); } catch (eRev) {}
          } else if (isInTowerNow()) {
            await switchMode('farm');
          }
        }
        if (koDeadElapsed >= 75000 && A.cfg.on && !isUserControlling(8000)) {
          A.koDetectedAt = now;
          try {
            var h5D = window.H5;
            var setPrefDead = (h5D && typeof h5D.G === 'function') ? h5D.G('setUiPref') : null;
            if (typeof setPrefDead === 'function') setPrefDead({ black: false, saver: false });
          } catch (eDp) {}
          note('🔄 [Leo Tháp] Kẹt chết không hồi sinh > 75s ở chế độ ẩn -> tự tải lại cửa sổ acc để hồi phục!');
          setTimeout(function () { try { location.reload(); } catch (eRlDead) {} }, 350);
          return;
        }
      }
      if (A.cfg.on && !A._fastDeadTimer) {
        A._fastDeadTimer = setTimeout(function () {
          A._fastDeadTimer = 0;
          if (!A.busy && A.cfg.on) tick().catch(function () {});
        }, 1200);
      }
      return;
    }
    if (A.koWaitingRecovery) {
      var ratios = getHpMpRatio(I);
      // Không đợi cứng 25s tới 95% HP/MP ở ngoài Luyện Công: chỉ cần hồi xong trọng thương + tối đa 2.5s (hoặc HP >= 35% & MP >= 25%) là vào thẳng Tháp
      var recoveredEnough = (ratios.hp >= 0.35 && ratios.mp >= 0.25) || (now - (A.koDetectedAt || now) >= 2500);
      if (!recoveredEnough) {
        if (ready('ko_wait_note', 8000)) {
          note('⚡ Đang hồi nhanh sau gục (HP ' + Math.round(ratios.hp * 100) + '% · MP ' + Math.round(ratios.mp * 100) + '%) -> chuẩn bị vào Tháp ngay...');
        }
        if (A.cfg.on && !A._fastDeadTimer) {
          A._fastDeadTimer = setTimeout(function () {
            A._fastDeadTimer = 0;
            if (!A.busy && A.cfg.on) tick().catch(function () {});
          }, 900);
        }
        return;
      }
      A.koWaitingRecovery = false;
      A.koDetectedAt = 0;
      A.lastDeadRecovAt = now;
      delete A.cool.mode_tower;
      delete A.cool.tower_soft_limit;
      delete A.cool.tower_reenter;
      A.towerRejectCount = 0;
      A.towerStuckDomSince = 0;
      A.pendingTick = true;
      if (A._expectedMode === 'tower' && ready('ko_reenter_note', 4000)) {
        note('⚡ Đã hồi sinh (HP ' + Math.round(ratios.hp * 100) + '%) -> quay lại Leo Tháp ngay!');
      }
    }

    if (forceOnlyTower) {
      towerLockSet(true);
    }

    async function switchMode(targetMode) {
      if (targetMode !== 'tower' && targetMode !== 'tbk') {
        try { if (typeof releaseOrbitKeys === 'function') releaseOrbitKeys(); } catch (eSwRel) {}
        var r = await api('cheDo', { m: targetMode }, getCloudSafeDomTiming().apiActionMs);
        if (r && r.ok && r.m === targetMode) {
          await sleep(300);
          var dmAfterApi = readDomModeFallback();
          if (!dmAfterApi || dmAfterApi === targetMode) {
            ensureGameAutoOn(false);
            return true;
          }
        }
      }

      var modeKeywords = {
        farm: ['luyen cong'],
        dg: ['pho ban'],
        tower: ['leo thap'],
        tbk: ['thien bao kho'],
        quest: ['nhiem vu', 'da tau']
      };
      var kws = modeKeywords[targetMode] || [];

      var matchItemText = function (rawTxt) {
        var txt = noAccent(rawTxt || '').replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
        if (!txt || txt.length > 28 || txt.indexOf('che do') === 0) return false;
        if (targetMode === 'tower' && (txt.indexOf('bao kho') >= 0 || txt.indexOf('thien bao') >= 0)) return false;
        if (targetMode === 'tbk' && (txt.indexOf('leo thap') >= 0 || txt.indexOf('pho ban') >= 0)) return false;
        if (targetMode === 'farm' && (txt.indexOf('pho ban') >= 0 || txt.indexOf('nhiem vu') >= 0 || txt.indexOf('bao kho') >= 0 || txt.indexOf('leo thap') >= 0)) return false;
        for (var k = 0; k < kws.length; k++) {
          if (txt === kws[k] || txt.indexOf(kws[k]) >= 0) return true;
        }
        return false;
      };

      var findModeTriggerBtn = function () {
        var b = document.getElementById('mswBtn');
        if (b && isVis(b)) return b;
        var btns = document.querySelectorAll('button, [role="button"], .btn, div');
        var cap = Math.min(btns.length, 220);
        for (var i = 0; i < cap; i++) {
          var el = btns[i];
          if (!el || !isVis(el) || el.id === 'vlmAuto') continue;
          if (el.children && el.children.length > 3) continue;
          var bt = noAccent(el.textContent || '').replace(/\s+/g, ' ').trim();
          if (bt.indexOf('che do:') === 0 || bt.indexOf('che do ') === 0) return el;
        }
        return null;
      };

      var findModeMenuItem = function (requireVis, triggerEl) {
        if (targetMode !== 'tower' && targetMode !== 'tbk') {
          var direct = document.querySelector('#mswMenu [data-msw="' + targetMode + '"], [data-msw="' + targetMode + '"], [data-mode="' + targetMode + '"]');
          if (direct && (!requireVis || isVis(direct))) return direct;
        } else {
          var directSpec = document.querySelectorAll('#mswMenu [data-msw], [data-msw], [data-mode]');
          for (var dt = 0; dt < directSpec.length; dt++) {
            var dEl = directSpec[dt];
            if (!dEl || dEl.id === 'mswBtn' || dEl.id === 'vlmAuto') continue;
            if (requireVis && !isVis(dEl)) continue;
            if (matchItemText(dEl.textContent || '')) return dEl;
          }
        }

        var containers = [];
        var mMenu = document.getElementById('mswMenu');
        var mSw = document.getElementById('modeSw');
        if (mMenu) containers.push(mMenu);
        if (mSw && mSw !== mMenu) containers.push(mSw);
        if (requireVis) containers.push(document.body);

        var trigRect = (triggerEl && triggerEl.getBoundingClientRect) ? triggerEl.getBoundingClientRect() : null;
        var best = null;
        var bestScore = -99999;

        for (var ci = 0; ci < containers.length; ci++) {
          var rootEl = containers[ci];
          var nodes = rootEl.querySelectorAll('button, [role="button"], [role="menuitem"], .item, li, a, div, span');
          var cap = Math.min(nodes.length, 320);
          for (var i = 0; i < cap; i++) {
            var el = nodes[i];
            if (!el || el.id === 'mswBtn' || el.id === 'vlmAuto') continue;
            if (requireVis && !isVis(el)) continue;
            if (el.closest && el.closest('#modal, #tabs, #u20bar, #chatLines, #u20lines, #logBox, #u20log')) continue;
            if (el.children && el.children.length > 3) continue;
            if (!matchItemText(el.textContent || '')) continue;

            var score = 200 - (el.textContent || '').trim().length;
            if (mMenu && mMenu.contains(el)) score += 300;
            else if (mSw && mSw.contains(el)) score += 200;
            if (el.tagName === 'BUTTON' || el.getAttribute('role') === 'button' || el.getAttribute('role') === 'menuitem') score += 40;
            if (trigRect && el.getBoundingClientRect) {
              var er = el.getBoundingClientRect();
              var dx = Math.abs(er.left - trigRect.left);
              var dy = Math.abs(er.top - trigRect.top);
              if (dx <= 140 && dy <= 340) score += 160;
              else if (rootEl === document.body) score -= 120;
            }
            if (score > bestScore) {
              bestScore = score;
              best = el;
            }
          }
          if (best && ci < 2) return best;
        }
        return best;
      };

      var verifySwitched = async function () {
        var domM = readDomModeFallback();
        if (targetMode === 'tower') return !!(domM === 'tower' || isInTowerNow());
        if (targetMode === 'tbk') return !!(domM === 'tbk' || isInTbkNow());
        if (domM) return domM === targetMode;
        var Icheck = await info();
        return !!(Icheck && Icheck.mode === targetMode);
      };

      stealthObj().enter();
      try {
        var mBtn = findModeTriggerBtn();
        var menu = document.getElementById('mswMenu');
        var item = findModeMenuItem(true, mBtn);
        if (mBtn && (!item || (menu && menu.classList.contains('hidden')))) {
          try { mBtn.click(); } catch (eB0) {
            try { dispatchRealUiClick(mBtn); } catch (eB1) {}
          }
          await sleep(240);
          item = findModeMenuItem(true, mBtn);
          if (!item) {
            try { dispatchRealUiClick(mBtn); } catch (eB2) {}
            await sleep(240);
            item = findModeMenuItem(true, mBtn);
          }
        }
        if (!item) item = findModeMenuItem(false, mBtn);

        if (item) {
          try { item.click(); } catch (eI0) {
            try { dispatchRealUiClick(item); } catch (eI1) {}
          }
          await sleep(360);
          if (await verifySwitched()) {
            if (menu && !menu.classList.contains('hidden')) {
              try { menu.classList.add('hidden'); } catch (eM1) {}
            }
            ensureGameAutoOn(false);
            return true;
          }
          try { dispatchRealUiClick(item); } catch (eI2) {}
          await sleep(360);
          if (menu && !menu.classList.contains('hidden')) {
            try { menu.classList.add('hidden'); } catch (eM2) {}
          }
          if (await verifySwitched()) {
            ensureGameAutoOn(false);
            return true;
          }
        }

        if (targetMode !== 'tower' && targetMode !== 'tbk') {
          var selects = document.querySelectorAll('select');
          for (var si = 0; si < selects.length; si++) {
            var sel = selects[si];
            if (!isVis(sel)) continue;
            var opts = sel.options || [];
            for (var oi = 0; oi < opts.length; oi++) {
              var opt = opts[oi];
              var ot = noAccent((opt.text || '') + ' ' + (opt.value || ''));
              var hit = (opt.value === targetMode);
              for (var kk = 0; !hit && kk < kws.length; kk++) {
                if (ot.indexOf(kws[kk]) >= 0) hit = true;
              }
              if (hit) {
                sel.value = opt.value;
                sel.dispatchEvent(new Event('change', { bubbles: true }));
                await sleep(280);
                if (readDomModeFallback() === targetMode) {
                  ensureGameAutoOn(false);
                  return true;
                }
              }
            }
          }
        }
      } catch (eDom) {
      } finally {
        try { var mMenuEnd = document.getElementById('mswMenu'); if (mMenuEnd) mMenuEnd.classList.add('hidden'); } catch (eMe) {}
        stealthObj().leave();
      }
      return false;
    }
    // 3. UU TIEN SO 1 - KHUNG GIO BOSS HOANG KIM (12:00, 15:30, 19:30, 22:00 — 30 phut/moc):
    // Den gio Boss HK, chuyen NGAY sang Luyen Cong de vao to doi giet Boss nhanh nhat, ke ca dang o che do khac;
    // tu dong phat hien Boss chet de bao ve host out nhuong slot va phuc hoi sau khi xong Boss.
    var activeBossSlot = getActiveBossHkSlot();
    var savedBossPrev = bossHkPrevGet();
    var bossHkPhase = activeBossSlot ? detectBossHkState(activeBossSlot, I, mode) : 'none';
    var bossHkNeedsFarm = !!(activeBossSlot && bossHkPhase !== 'dead');
    if (bossHkNeedsFarm && A.bossHkUserBypassSlot !== activeBossSlot) {
      var touchedAfterSwitch = (A.userAt > (A.bossHkSwitchedAt || 0)) || ((A.touchK || 0) > (A.bossHkSwitchedAt || 0));
      if (A.bossHkSwitchedSlot === activeBossSlot && mode !== 'farm' && touchedAfterSwitch && isUserControlling(15000)) {
        A.bossHkUserBypassSlot = activeBossSlot;
        if (savedBossPrev) bossHkPrevSet(null);
        note('Giu che do ' + (MODE_VI[mode] || mode) + ' theo thao tac thu cong trong khung gio Boss HK');
      } else {
        if (!savedBossPrev && mode && mode !== 'farm') {
          bossHkPrevSet(mode);
        } else if (!savedBossPrev && forceOnlyTower) {
          bossHkPrevSet('tower');
        }
        if (mode !== 'farm') {
          if (I.dead || isUserControlling(3500) || !ready('mode_bosshk', 5000)) return;
          if (inTbkRightNow && typeof leaveThienBaoKho === 'function') {
            await leaveThienBaoKho();
          }
          if (await switchMode('farm')) {
            A.bossHkSwitchedSlot = activeBossSlot;
            A.bossHkSwitchedAt = Date.now();
            note('👹 Đến giờ Boss Hoàng Kim (Ưu tiên số 1) → chuyển NGAY Luyện Công lập tổ đội đánh Boss');
          }
        } else {
          A.bossHkSwitchedSlot = activeBossSlot;
          if (!A.bossHkSwitchedAt) A.bossHkSwitchedAt = Date.now();
          ensureGameAutoOn(false);
        }
        return;
      }
    } else if (savedBossPrev) {
      var towerDoneBoss = isTowerDailyDoneForRun(I);
      var postBossInfo = getPostTowerStQuotaInfo(I);
      var postBossStReady = !!(postBossInfo.enabled && postBossInfo.rem > 0 && !I._fallback && !stXong() && ((I.lb | 0) > 0 || !!I.sat));
      var restoreTargetMode = (forceOnlyTower && !towerDoneBoss)
        ? 'tower'
        : (towerDoneBoss && (forceOnlyTower || savedBossPrev === 'tower')
            ? (postBossStReady ? 'quest' : 'farm')
            : savedBossPrev);
      if (!I.dead && !I.dg && !I.sat && !isUserControlling(3500) && ready('mode_bosshk_restore', 6000)) {
        if (mode !== restoreTargetMode) {
          if (await switchMode(restoreTargetMode)) {
            bossHkPrevSet(null);
            note((bossHkPhase === 'dead' ? '🏆 Boss Hoàng Kim đã chết → trở về ' : '✅ Xong khung giờ Boss Hoàng Kim → trở về ') + (MODE_VI[restoreTargetMode] || restoreTargetMode));
          }
        } else {
          bossHkPrevSet(null);
          if (bossHkPhase === 'dead') {
            note('🏆 Boss Hoàng Kim đã chết → tiếp tục ' + (MODE_VI[restoreTargetMode] || restoreTargetMode));
          }
        }
        return;
      } else if (!I.dg && !I.sat) {
        return;
      }
    }

    // 4. Bộ quét việc sót 10 phút/lần: rà soát lại Dã Tẩu, Sát Thủ, Phó Bản và KNB
    if (now - (A.lastSweep10mAt || 0) >= 10 * 60000) {
      A.lastSweep10mAt = now;
      var knbCap = A.cfg.knbMua | 0;
      if (knbCap > 0 && demKnb() < Math.min(knbCap, KNB_NGAY) && !I.dg && !I.tower && !I.sat && !I.dead) {
        delete A.cool.knb;
        note('quét 10p: kiểm tra mua KNB (' + demKnb() + '/' + Math.min(knbCap, KNB_NGAY) + ')');
        await muaKnb(I);
      }
      if (!forceOnlyTower) {
        var stDailyCapSweep = A.cfg.stUseMax | 0;
        var stDailyHitSweep = (stDailyCapSweep > 0 && dayGet('stDailyUsed') >= stDailyCapSweep);
        var hasMissedDt = !!(A.cfg.dt && lv >= 20 && !t.du && !dtStalled30m && ((t.today | 0) < (t.max | 0) || ((I.ldt | 0) > 0 && (t.con | 0) > 0)));
        var hasMissedSt = !!(A.cfg.st && !stDailyHitSweep && lv >= 20 && (I.lb | 0) > 0 && !stXong());
        var hasMissedPb = !!(A.cfg.pb && !pbXong() && !pbOver3h);
        var hasMissedPbMu = !!(A.cfg.pbMu && !pbMuXong() && (lv >= 20 || (readServerTruth(I).reborn | 0) > 0));
        if (hasMissedSt && A.cool.st_soft_skip && now >= A.cool.st_soft_skip) {
          delete A.cool.st_soft_skip;
        }
        if (hasMissedPb && A.cool.pb_soft_skip && now >= A.cool.pb_soft_skip) {
          delete A.cool.pb_soft_skip;
        }
        if (hasMissedPbMu && A.cool.pbmu_soft_skip && now >= A.cool.pbmu_soft_skip) {
          delete A.cool.pbmu_soft_skip;
        }
        if ((hasMissedDt || hasMissedSt || hasMissedPb || hasMissedPbMu) && (mode === 'tower' || mode === 'farm')) {
          note('quét 10p: phát hiện còn lượt ' + (hasMissedDt ? 'Dã Tẩu' : (hasMissedSt ? 'Sát Thủ' : (hasMissedPb ? 'Phó Bản' : 'Phó Bản MU'))) + ' → ưu tiên xử lý');
        }
      }
    }

    // 5. Máy trạng thái kịch bản theo lượt hoạt động:
    //    (1) Nhiệm vụ (Dã Tẩu / Sát Thủ / Phong Lăng Độ) -> 'quest'
    //    (2) Phó Bản -> 'dg'
    //    (3) Ưu tiên hành động khi hết lượt -> 'farm' (+ Chọn map) hoặc 'tower' (Xa em ra / Bình thường)
    var justSaved = !!(A.saveGraceUntil && now < A.saveGraceUntil);
    var dtMax = (t.max | 0) > 0 ? (t.max | 0) : 200;
    var hasDtInfo = !!(I && I.ok && !I._fallback && I.dt);
    var dtCon = hasDtInfo && A.cfg.dt && lv >= 20 && !dtDoneByApi && !dtStalled30m &&
      ((t.today | 0) < dtMax || ((I.ldt | 0) > 0 && (t.con | 0) > 0));

    var stHetApi = !!(!I._fallback && (I.stDu || I.satDu ||
      (typeof I.stCon === 'number' && I.stCon <= 0) ||
      (typeof I.satCon === 'number' && I.satCon <= 0)));
    var truthCheDo = readServerTruth(I);
    if (stHetApi && !truthCheDo.st.canBuyMoreLb && !stXong()) dayAdd('stx', 1);
    if (I.sat || (A._stLastSpentAt && now - A._stLastSpentAt < 60000) || (typeof A.stLastLb === 'number' && (I.lb | 0) < A.stLastLb)) {
      A.stIdleSince = 0;
      A.stNoHelperSince = 0;
      A.stSoftSkipCount = 0;
      delete A.cool.st_soft_skip;
    }
    A.stLastLb = (I.lb | 0);
    var onBoatNow = !!(stFresh && A.st.noi === 'thuyen');
    if (onBoatNow) {
      delete A.cool.pld_skip;
      A.pldIdleSince = 0;
    }
    var stDailyCap = (A.cfg.stUseMax | 0);
    var stDailyQuotaHit = (stDailyCap > 0 && dayGet('stDailyUsed') >= stDailyCap);
    var stSoftSkipped = !!(A.cool.st_soft_skip && now < A.cool.st_soft_skip);
    var h5CheDo = (typeof window !== 'undefined' && window.H5) ? window.H5 : null;
    var h5stCheDo = (h5CheDo && h5CheDo.st && typeof h5CheDo.st === 'object') ? h5CheDo.st : null;
    var liveBlocker = getLiveCombatBlocker(I);
    var blockerSettling = !liveBlocker && !!(A._lastBlockerAt && (now - A._lastBlockerAt < 2200));
    var satInProgressNow = !!(I.sat || (h5stCheDo && ((h5stCheDo.run && h5stCheDo.run.mode === 'st') || (h5stCheDo.ve && h5stCheDo.ve.kind === 'st' && (!h5stCheDo.ve.exp || h5stCheDo.ve.exp > now)))));
    var stCon = !forceOnlyTower && (satInProgressNow || (A.cfg.st && !stDailyQuotaHit && lv >= 20 && (I.lb | 0) > 0 && !stXong() && !stSoftSkipped));
    var pldOpenApi = (typeof I.pldOpen === 'boolean') ? I.pldOpen : true;
    var pldRawCon = !!(onBoatNow || ((I.pldCon > 0) && pldOpenApi));
    if (I.pldCon > 0 && !pldOpenApi && !onBoatNow) {
      A.cool.pld_skip = Math.max(A.cool.pld_skip || 0, now + 30 * 60000);
      A.pldIdleSince = 0;
    } else if (mode === 'quest' && !dtCon && !stCon && pldRawCon && !(A.cool.pld_skip && now < A.cool.pld_skip) && !onBoatNow && !I.sat && !I.dg && !I.dead) {
      if (!A.pldIdleSince) A.pldIdleSince = now;
      else if (now - A.pldIdleSince > devTiming.pldIdleMs) {
        A.cool.pld_skip = now + 30 * 60000;
        A.pldIdleSince = 0;
        note('Phong Lang Do chua mo chuyen thuyen -> tam bo qua 30p de chuyen tiep hoat dong');
      }
    } else {
      A.pldIdleSince = 0;
    }
    var pldSkipped = !!(A.cool.pld_skip && now < A.cool.pld_skip);
    var pldCon = !pldSkipped && pldRawCon;
    var pbSoftSkipped = !!(A.cool.pb_soft_skip && now < A.cool.pb_soft_skip);
    var pbNormCon = A.cfg.pb && !pbXong() && !pbOver3h && !pbSoftSkipped;
    var inMuRightNow = curDgCheDo.inMuDg;
    if (inMuRightNow && !pbMuXong()) {
      if (!A.pbMuStartedAt) A.pbMuStartedAt = now;
      var muSigCur = [I.exp || 0, lv, I.luong || 0, (truthCheDo.pbMu ? truthCheDo.pbMu.used : 0)].join('|');
      if (muSigCur !== A.pbMuSig) {
        A.pbMuSig = muSigCur;
        A.pbMuSigAt = now;
      } else if (A.pbMuSigAt > 0 && (now - A.pbMuSigAt >= 8 * 60000)) {
        A.cool.pbmu_soft_skip = now + 10 * 60000;
        A.pbMuSigAt = now;
        A.pbMuOut = 0;
        A.pendingTick = true;
        note('Pho Ban MU dung im chi so 8p -> tam nghi 10p chuyen hoat dong khac');
      }
    } else {
      A.pbMuStartedAt = 0;
      A.pbMuSig = '';
      A.pbMuSigAt = 0;
    }
    var pbMuOver3h = !!(A.pbMuStartedAt > 0 && (now - A.pbMuStartedAt > 3 * 3600000));
    if (pbMuOver3h && !pbMuXong()) {
      dayAdd('pbmux', 1);
      A.pbMuStartedAt = 0;
      A.pbMuOut = 0;
      note('Pho Ban MU qua 3 gio -> nha ve lich binh thuong');
    }
    var pbMuSoftSkipped = !!(A.cool.pbmu_soft_skip && now < A.cool.pbmu_soft_skip);
    var pbMuCon = !forceOnlyTower && !!A.cfg.pbMu && (lv >= 20 || (truthCheDo.reborn | 0) > 0) &&
      !pbMuXong() && !pbMuOver3h && !pbMuSoftSkipped && !(truthCheDo.pbMu && (truthCheDo.pbMu.notOpen || truthCheDo.pbMu.done));
    var pbCon = pbNormCon || pbMuCon;
    try { syncMuDungeonSkipAndStorage(A.cfg, truthCheDo.pbMu ? truthCheDo.pbMu.maxTier : getMuMaxUnlockedTier(lv, truthCheDo.reborn)); } catch (eMuSk) {}
    var tbkEnabled = !forceOnlyTower && !!A.cfg.tbk;
    var inTbkRightNow = isInTbkNow();
    inTowerRightNow = isInTowerNow();

    if (!forceOnlyTower && I._fallback) {
      ensureGameAutoOn(false);
      return;
    }

    var inGuildTbk = readGuildMembershipStatus().inGuild;
    if (tbkEnabled && !tbkXong() && isTbkTimeExhaustedInDom(I)) {
      if (inGuildTbk !== false && A.cfg.tbkTinVat && (dayGet('tbkTv2') < 1 || dayGet('tbkTvUse') < 1)) {
        await muaVaDungTinVatThienBaoKho(I);
      } else {
        var truthTbkCheck = readServerTruth(I).tbk;
        if (truthTbkCheck.serverConfirmed && truthTbkCheck.done) {
          dayAdd('tbkx2', 1);
          A.tbkStatus = { usedMin: truthTbkCheck.usedMin, maxMin: truthTbkCheck.maxMin };
          note('Đã hết thời gian Thiên Bảo Khố hôm nay (' + truthTbkCheck.usedMin + '/' + truthTbkCheck.maxMin + 'p) -> bỏ qua tới 00:00');
        } else {
          var verEx = await probeThienBaoKhoInQuestTab(false);
          if (verEx && verEx.checked && verEx.exhausted) {
            dayAdd('tbkx2', 1);
            note('Da het thoi gian Thien Bao Kho hom nay (' + verEx.summary + ') -> bo qua toi 00:00');
          }
        }
      }
    }

    if (isInWbNow()) {
      ensureGameAutoOn(false);
      return;
    }

    var tbkCon = tbkEnabled && !tbkXong() && !(A.cool.tbk_skip_err && now < A.cool.tbk_skip_err);
    var wbTruth = truthCheDo.wb;
    var wbCon = !forceOnlyTower && !!A.cfg.wb && (lv >= 20 || (truthCheDo.reborn | 0) > 0) && !wbTruth.done && !(A.cool.wb_skip && now < A.cool.wb_skip);
    var dailyDone = !dtCon && !stCon && !pldCon && !pbNormCon && !pbMuCon && !tbkCon && !wbCon;
    var towerDone = isTowerDailyDoneForRun(I);
    var twSnapLive = readExactTowerSnapshot();
    if (!towerDone && !inTowerRightNow && !I.dead && !A.koWaitingRecovery && !(twSnapLive && twSnapLive.fromServer) && detectTower1000InLiveUi()) {
      dayAdd('thap1000Done', 1);
      towerDone = true;
      note('Thong bao game: Da dat gioi han 1000 tang thap hom nay -> chuyen hoat dong sau Thap');
    }
    var afterTowerSelected = !forceOnlyTower && !!(A.cfg.afterDailyEnabled && A.cfg.thap && !A.cfg.afterDailyFarm);
    var inPostTowerOnly = !!(forceOnlyTower && towerDone);
    var inPostTowerAfter = !!(afterTowerSelected && dailyDone && towerDone);
    var postTowerActiveNow = (inPostTowerOnly || inPostTowerAfter);
    var postStInfo = postTowerActiveNow ? getPostTowerStQuotaInfo(I) : { enabled: false, max: 0, used: 0, rem: 0 };
    if (postStInfo.enabled && !A._postTowerStEntered) {
      A._postTowerStEntered = true;
      delete A.cool.st_soft_skip;
      A.stSoftSkipCount = 0;
      A.stIdleSince = 0;
      A.stNoHelperSince = 0;
    }
    var postStSoftSkipped = !!(A.cool.st_soft_skip && now < A.cool.st_soft_skip);
    var postTowerStCon = !!(postTowerActiveNow && postStInfo.enabled && postStInfo.rem > 0 && lv >= 20 && ((I.lb | 0) > 0 || !!I.sat) && !stHetApi && !stXong() && !postStSoftSkipped);

    var stHelperConfirmed = !!(!I._fallback && I.autoSt === true);
    var stAnyWantNow = !!(stCon || postTowerStCon);
    var stWaitEligible = !!(stAnyWantNow && !dtCon && mode === 'quest' && !onBoatNow && !I.sat && !I.dg && !I.dead);
    if (stWaitEligible) {
      if (stHelperConfirmed) {
        A.stNoHelperSince = 0;
        if (!A.stIdleSince) A.stIdleSince = now;
        else if (now - A.stIdleSince > devTiming.stIdleMs) {
          A.stSoftSkipCount = (A.stSoftSkipCount | 0) + 1;
          var stSkipMin = (A.stSoftSkipCount >= 2) ? 18 : 8;
          A.cool.st_soft_skip = now + stSkipMin * 60000;
          A.stIdleSince = 0;
          note('Sát Thủ chưa gọi được sau ' + Math.round(devTiming.stIdleMs / 1000) + 's (có thể đang hồi/lag) -> tạm bỏ qua ' + stSkipMin + 'p rồi quét lại (không khóa cả ngày)');
        }
      } else {
        A.stIdleSince = 0;
        if (!A.stNoHelperSince) A.stNoHelperSince = now;
        else if (now - A.stNoHelperSince > (devTiming.stIdleMs + 20000)) {
          A.stSoftSkipCount = (A.stSoftSkipCount | 0) + 1;
          var stNoHelperSkipMin = (A.stSoftSkipCount >= 2) ? 18 : 8;
          A.cool.st_soft_skip = now + stNoHelperSkipMin * 60000;
          A.stNoHelperSince = 0;
          note('Sát Thủ chưa bật Trợ thủ hoặc đang hồi sau ' + Math.round((devTiming.stIdleMs + 20000) / 1000) + 's -> tạm bỏ qua ' + stNoHelperSkipMin + 'p để chuyển tiếp hoạt động');
        }
      }
    } else {
      A.stIdleSince = 0;
      A.stNoHelperSince = 0;
    }

    var afterTowerActive = afterTowerSelected && dailyDone && !towerDone;
    var postTowerFarmActive = postTowerActiveNow && !postTowerStCon;
    var afterFarmActive = (!forceOnlyTower && !!(A.cfg.afterDailyEnabled && !afterTowerSelected && (A.cfg.afterDailyFarm || A.cfg.farmMap)) && dailyDone) || postTowerFarmActive;
    var towerModeLabel = getTowerModeLabelJs(I);

    if (forceOnlyTower && !towerDone && justSaved && ready('only_tower_note', 8000)) {
      var rOnly = resolveOrbitStyle();
      var styleDesc = rOnly.style ? (' · ' + (rOnly.skill || rOnly.sect || 'Tu nhan dien') + ' -> ' + (rOnly.style === 'melee' ? 'Danh gan 90' : 'Danh xa 400')) : '';
      note('Che do Chi Leo Thap (' + towerModeLabel + styleDesc + ') · Dung tu uong buff');
    } else if (postTowerActiveNow && justSaved && ready('post_tower_note', 8000)) {
      note(postTowerStCon
        ? ('Het 1000 tang thap -> Boss Sat Thu (' + (postStInfo.max > 0 ? ('toi da ' + postStInfo.max + ' LB') : 'dung het LB') + ') -> Luyen Cong (' + (A.cfg.farmMap || 'Mac Bac') + ')')
        : ('Het 1000 tang thap -> Luyen Cong (' + (A.cfg.farmMap || 'Mac Bac') + ')'));
    } else if (afterFarmActive && justSaved && ready('after_daily_ok_note', 8000)) {
      note('Da xong hoat dong -> chuyen Luyen Cong' + (A.cfg.farmMap ? (' (' + A.cfg.farmMap + ')') : ''));
    } else if (afterTowerActive && justSaved && ready('after_daily_ok_note', 8000)) {
      note('Da xong hoat dong -> chuyen Leo Thap (' + towerModeLabel + ')');
    } else if (!forceOnlyTower && A.cfg.afterDailyEnabled && !dailyDone && justSaved && ready('after_daily_wait_note', 8000)) {
      var pend = [];
      if (dtCon) pend.push('Da Tau ' + dtToday + '/' + dtMax);
      if (stCon) pend.push('Sat Thu (' + (I.lb | 0) + ')');
      if (pldCon) pend.push('Phong Lang Do');
      if (pbNormCon) pend.push('Pho Ban');
      if (pbMuCon) pend.push('Pho Ban MU');
      if (tbkCon) pend.push('Thien Bao Kho' + (A.tbkStatus && A.tbkStatus.maxMin > 0 ? (' ' + A.tbkStatus.usedMin + '/' + A.tbkStatus.maxMin + 'p') : ''));
      if (wbCon) pend.push('Boss Tuan (' + wbTruth.tries + '/' + wbTruth.maxTries + (wbTruth.rank ? (' ' + wbTruth.rank) : '') + ')');
      note('Thu tu hoat dong con lai: ' + pend.join(' -> '));
    }

    async function enterThienBaoKho() {
      var canUseGuildTv = (readGuildMembershipStatus().inGuild !== false);
      if (canUseGuildTv && A.cfg.tbkTinVat && (dayGet('tbkTv2') < 1 || dayGet('tbkTvUse') < 1)) {
        await muaVaDungTinVatThienBaoKho(I);
      }
      var qRes = await probeThienBaoKhoInQuestTab(true);
      if (qRes && qRes.checked) {
        if (qRes.exhausted) return qRes;
        if (qRes.entered || isInTbkNow()) {
          qRes.entered = true;
          return qRes;
        }
        // Da xac nhan con phut TBK (Loai 2) -> du phong bam Che Do -> Thien Bao Kho
        if (await switchMode('tbk')) {
          await sleep(500);
          if (isInTbkNow()) {
            qRes.entered = true;
            return qRes;
          }
        }
        return qRes;
      }
      // Neu tam thoi khong doc duoc bang Nhiem vu -> du phong bam truc tiep Che Do -> Thien Bao Kho
      if (await switchMode('tbk')) {
        await sleep(500);
        if (isInTbkNow()) {
          return { checked: false, entered: true, exhausted: false, summary: 'qua Che Do' };
        }
      }
      return { checked: false, entered: isInTbkNow(), exhausted: false, summary: '' };
    }
    // Thu tu: Neu Chi Leo Thap -> 'tower'.
    // Nguoc lai: (1) Da Tau -> (2) Sat Thu / PLD -> (3) Pho Ban -> (4) Thong Thien Thap (TBK) -> (5) Boss Tuan -> (6) Luyen Cong hoac Leo Thap
    var want = forceOnlyTower
      ? (!towerDone ? 'tower' : (postTowerStCon ? 'quest' : 'farm'))
      : (dtCon
          ? 'quest'
          : ((stCon || pldCon)
              ? 'quest'
              : (pbCon
                  ? 'dg'
                  : (tbkCon
                      ? 'tbk'
                      : (wbCon
                          ? 'wb'
                          : (afterTowerActive
                              ? 'tower'
                              : (postTowerStCon
                                  ? 'quest'
                                  : (afterFarmActive ? 'farm' : null))))))));
    var prev = prevGet();

    // Đối chiếu strict chế độ thực tế (H5.G('S').mode / DOM) vs chế độ kỳ vọng (want)
    var realGameS = h5Get('S');
    var realSMode = (realGameS && typeof realGameS.mode === 'string' && realGameS.mode) ? realGameS.mode : '';
    var actualModeNow = realSMode || domMode || mode || '';
    A._expectedMode = want || '';
    A._actualMode = actualModeNow;
    if (want && actualModeNow && want !== actualModeNow) {
      A.modeMismatchHits = (A.modeMismatchHits | 0) + 1;
      if (A.modeMismatchHits >= 2 && !liveBlocker && !blockerSettling && !I.dead && !I.sat && !isUserControlling(15000)) {
        delete A.cool['mode_' + want];
        delete A.cool.mode_tower;
      }
    } else {
      A.modeMismatchHits = 0;
    }

    if (want === 'tower' && !liveBlocker) {
      window.__vlmOrbitTowerActive = true;
      towerLockSet(inTowerRightNow || mode === 'tower');
    } else {
      if (liveBlocker) window.__vlmOrbitTowerActive = false;
      towerLockSet(false);
    }

    // Neu dang trong Thien Bao Kho nhung can roi som -> bam Roi -> Bam lai de roi
    if (inTbkRightNow && want && want !== 'tbk') {
      if (I.dead) return;
      if (!justSaved && isUserControlling(3500)) return;
      if (justSaved || ready('tbk_leave_early', 4500)) {
        A.cool.tbk_leave_early = Date.now() + 4500;
        var leftOk = await leaveThienBaoKho();
        if (leftOk) {
          note('Roi Thien Bao Kho som de chuyen ' + (MODE_VI[want] || want));
        }
      }
      return;
    }

    if (want === 'wb') {
      if (I.dead || I.sat || I.dg || isInTowerNow() || isInTbkNow()) return;
      if (!justSaved && isUserControlling(3500)) return;
      await bossTuanAction(I);
    } else if (want === 'tbk') {
      if (I.dead || I.sat || I.dg) return;
      if (!justSaved && isUserControlling(3500)) return;
      if (inTbkRightNow) {
        A.tbkFailCount = 0;
        ensureGameAutoOn(false);
      } else if (justSaved || ready('tbk_enter', 8000)) {
        A.cool.tbk_enter = Date.now() + 8000;
        var entRes = await enterThienBaoKho();
        if (entRes && entRes.checked && entRes.exhausted) {
          var canExpand = !!(readGuildMembershipStatus().inGuild !== false && A.cfg.tbkTinVat && !entRes.tvUsedToday && (entRes.maxMin <= 60 || dayGet('tbkTvUse') < 1));
          if (canExpand) {
            delete A.cool.tbk_tinvat;
            delete A.cool.tbk_use_tinvat;
            var okLate = await muaVaDungTinVatThienBaoKho(I);
            if (okLate) {
              delete A.cool.tbk_enter;
              return;
            }
          }
          dayAdd('tbkx2', 1);
          A.tbkFailCount = 0;
          A.pendingTick = true;
          note('Da het thoi gian Thien Bao Kho hom nay (' + (entRes.summary || 'Het phut hom nay - 0h mo lai') + ') -> bo qua toi 00:00');
        } else if (entRes && entRes.entered) {
          A.tbkFailCount = 0;
          tbkClearXong();
          note('Vao Thien Bao Kho (Auto in-game' + (entRes.summary ? ', ' + entRes.summary : '') + ')');
        } else {
          A.tbkFailCount = (A.tbkFailCount | 0) + 1;
          if (A.tbkFailCount >= 3) {
            A.tbkFailCount = 0;
            A.cool.tbk_skip_err = Date.now() + 5 * 60000;
            A.pendingTick = true;
            note('[TBK] Khong vao duoc sau 3 lan thu' + (entRes && entRes.summary ? (' (' + entRes.summary + ')') : '') + ' -> tam chuyen Luyen Cong 5p roi thu lai');
          } else if (ready('tbk_retry_note', 20000)) {
            note('[TBK] Chua vao duoc (lan ' + A.tbkFailCount + '/3' + (entRes && entRes.summary ? (', ' + entRes.summary) : '') + '), se thu lai');
          }
        }
      }
    } else if (want === 'tower') {
      if (I.dead || liveBlocker || blockerSettling) {
        window.__vlmOrbitTowerActive = false;
        towerLockSet(false);
        try { if (typeof releaseOrbitKeys === 'function') releaseOrbitKeys(); } catch (eRelBlk) {}
        if (I.dead && A.cfg.on && !A._fastDeadTimer) {
          A._fastDeadTimer = setTimeout(function () {
            A._fastDeadTimer = 0;
            if (!A.busy && A.cfg.on) tick().catch(function () {});
          }, 1200);
        } else if (blockerSettling && A.cfg.on) {
          A.pendingTick = true;
        }
        return;
      }
      if (!justSaved && isUserControlling(2200)) return;
      var domModeTower = readDomModeFallback();
      if (inTowerRightNow) {
        A.towerStuckDomSince = 0;
        A.towerRejectCount = 0;
        A.towerTryAt = 0;
        A.towerOutsideFailStreak = 0;
        delete A.cool.tower_soft_limit;
        var towerSig = 'tower:' + towerModeLabel;
        if (!forceOnlyTower && afterTowerActive && A._lastAfterDailyLogSig !== towerSig) {
          A._lastAfterDailyLogSig = towerSig;
          note('🏔️ Xong hoạt động -> Leo Tháp (' + towerModeLabel + ')');
        }
        ensureGameAutoOn(false);
        logTowerCombatProfileOnce();
      } else {
        var twSnapMode = readExactTowerSnapshot();
        if (!(twSnapMode && twSnapMode.fromServer) && detectTower1000InLiveUi()) {
          dayAdd('thap1000Done', 1);
          A.towerRejectCount = 0;
          A.towerTryAt = 0;
          A.towerOutsideFailStreak = 0;
          towerLockSet(false);
          try { if (typeof releaseOrbitKeys === 'function') releaseOrbitKeys(); } catch (eRelLim) {}
          note('🏆 Đạt mốc 1000 tầng Tháp hôm nay -> chuyển chế độ sau Tháp');
          A.pendingTick = true;
          return;
        }
        if (A.towerTryAt && (now - A.towerTryAt >= 3800)) {
          A.towerRejectCount = (A.towerRejectCount | 0) + 1;
          A.towerTryAt = 0;
          if (A.towerRejectCount >= 2 && ready('tower_probe', 12000)) {
            // Thu vao truc tiep qua nut #gThapVao trong bang Thap + kiem tra moc 1000 tang
            var twProbe = await probeTowerInQuestTab(true);
            if (twProbe && twProbe.checked && twProbe.exhausted) {
              dayAdd('thap1000Done', 1);
              A.towerRejectCount = 0;
              A.towerOutsideFailStreak = 0;
              towerLockSet(false);
              try { if (typeof releaseOrbitKeys === 'function') releaseOrbitKeys(); } catch (eRelPrb) {}
              note('🏆 Xác minh Tháp đã hết 1000 tầng hôm nay (' + (twProbe.summary || '1000/1000') + ') -> chuyển chế độ sau Tháp');
              A.pendingTick = true;
              return;
            }
            if ((twProbe && twProbe.entered) || isInTowerNow()) {
              A.towerRejectCount = 0;
              A.towerOutsideFailStreak = 0;
              A.towerStuckDomSince = 0;
              note('🏔️ Đã bấm nút Vào Tháp (#gThapVao) -> quay lại Leo Tháp ngay (' + towerModeLabel + ')');
              return;
            }
          }
          if (A.towerRejectCount >= 3) {
            A.towerRejectCount = 0;
            A.towerOutsideFailStreak = (A.towerOutsideFailStreak | 0) + 1;
            if (A.towerOutsideFailStreak >= 2 && A.cfg.on && !isUserControlling(8000)) {
              A.towerOutsideFailStreak = 0;
              note('🔄 [Leo Tháp] Bị đẩy ngoài Tháp không vào lại được (nghi lag) -> tự tải lại cửa sổ acc để khôi phục!');
              setTimeout(function () { try { location.reload(); } catch (eRlTw) {} }, 350);
              return;
            }
            // Khong khoa 10 phut: chi tam nghi ngan 20s roi ep vao lai
            A.cool.tower_soft_limit = now + 20000;
            towerLockSet(false);
            try { if (typeof releaseOrbitKeys === 'function') releaseOrbitKeys(); } catch (eRelSoft) {}
            note('⚠️ Chưa vào lại được Tháp sau 3 lần thử (có thể lag) -> thử lại sau 20s');
            A.pendingTick = true;
            return;
          }
        }
        var allowJustSavedTower = justSaved && !liveBlocker && !blockerSettling;
        if (!allowJustSavedTower && (isUserControlling(2200) || !ready('mode_tower', 3500))) return;
        A.cool.mode_tower = Date.now() + 3500;
        if (domModeTower === 'tower') {
          if (!A.towerStuckDomSince) A.towerStuckDomSince = now;
          if (now - A.towerStuckDomSince >= 8000 && ready('tower_reenter', 15000)) {
            A.towerStuckDomSince = now;
            if (ready('tw_stuck_warn', 15000)) {
              note('⚠️ Đang lệch ngoài map Tháp (Chế độ: Leo Tháp nhưng chưa ở trong Tháp) -> thử vào lại Tháp!');
            }
            var twFallbackRes = await probeTowerInQuestTab(true);
            if ((twFallbackRes && twFallbackRes.entered) || isInTowerNow()) {
              A.towerTryAt = 0;
              A.towerRejectCount = 0;
              A.towerOutsideFailStreak = 0;
              A._lastAfterDailyLogSig = 'tower:' + towerModeLabel;
              note((forceOnlyTower ? 'Chỉ Leo Tháp: ' : 'Xong hoạt động -> ') + 'Vào lại Tháp qua #gThapVao (' + towerModeLabel + ')');
              logTowerCombatProfileOnce();
              return;
            }
            if (!getLiveCombatBlocker(I)) {
              await switchMode('farm');
              await sleep(320);
              if (!getLiveCombatBlocker(I) && await switchMode('tower')) {
                A.towerTryAt = Date.now();
                A._lastAfterDailyLogSig = 'tower:' + towerModeLabel;
                note((forceOnlyTower ? 'Chỉ Leo Tháp: ' : 'Xong hoạt động -> ') + 'Ép vào lại Leo Tháp (' + towerModeLabel + ')');
                logTowerCombatProfileOnce();
              }
            }
          }
        } else {
          A.towerStuckDomSince = 0;
          if (ready('tw_out_warn', 15000) && A.towerMetric && A.towerMetric.floor > 0 && mode !== 'tower') {
            note('⚠️ Đang ở ngoài Tháp (' + (MODE_VI[mode] || mode) + ') -> chuyển ngay vào Leo Tháp (' + towerModeLabel + ')');
          }
          if (await switchMode('tower')) {
            A.towerTryAt = Date.now();
            A._lastAfterDailyLogSig = 'tower:' + towerModeLabel;
            note((forceOnlyTower ? 'Chỉ Leo Tháp: ' : 'Xong hoạt động -> ') + 'Chuyển Leo Tháp (' + towerModeLabel + ')');
            logTowerCombatProfileOnce();
          } else {
            var twDirectRes = await probeTowerInQuestTab(true);
            if ((twDirectRes && twDirectRes.entered) || isInTowerNow()) {
              A.towerTryAt = 0;
              A.towerRejectCount = 0;
              note('🏔️ Vào Leo Tháp trực tiếp qua #gThapVao (' + towerModeLabel + ')');
              logTowerCombatProfileOnce();
            } else {
              A.towerTryAt = Date.now();
            }
          }
        }
      }
    } else if (want && (mode !== want || (domMode && domMode !== want))) {
      var inRealDg = !!(I.dg || (stFresh && A.st.noi === 'phoban'));
      if (I.dead || I.sat || (inRealDg && want !== 'dg') || (liveBlocker && want !== 'dg' && !(want === 'quest' && liveBlocker.indexOf('sat') >= 0))) return;
      var okTiming = justSaved || ((want === 'farm' ? !isUserControlling(3500) : ranh()) && ready('mode_' + want, 3500));
      if (!okTiming) return;
      var savedPrev = prev || mode;
      if (await switchMode(want)) {
        if (!prev && !afterFarmActive && !afterTowerActive) prevSet(savedPrev);
        A.pbOut = 0;
        A.cool['mode_' + want] = Date.now() + 3500;
        if (want === 'dg' && !A.pbStartedAt) A.pbStartedAt = now;
        if (want === 'farm' && afterFarmActive) {
          A._lastAfterDailyLogSig = 'farm:' + (A.cfg.farmMap || '');
          note('Chuyen Che do: Luyen Cong (xong hoat dong ngay)');
          if (A.cfg.farmMap) {
            await sleep(420);
            await selectTrainingMap(I, A.cfg.farmMap);
          }
        } else {
          A._lastAfterDailyLogSig = '';
          note(want === 'dg'
            ? 'Chuyen Pho Ban (con luot)'
            : ('Chuyen Nhiem Vu (' + (dtCon ? ('Da Tau ' + dtToday + '/' + dtMax) : (postTowerStCon ? 'Boss Sat Thu (sau Thap)' : (stCon ? 'Sat Thu' : 'Phong Lang Do'))) + ')'));
        }
      }
    } else if (want && mode === want) {
      ensureGameAutoOn(false);
      if (want === 'dg' && !pbNormCon && pbMuCon && !I.dg && !I.dead && !I.sat && !curDgCheDo.inDg) {
        if (!A.pbMuOut) A.pbMuOut = now;
        var enteredMu = await runNextMuDungeonNow(I, truthCheDo);
        if (enteredMu) {
          A.pbMuOut = 0;
        } else if (A.pbMuOut && (now - A.pbMuOut > 45000)) {
          A.cool.pbmu_soft_skip = now + 10 * 60000;
          A.pbMuOut = 0;
          A.pendingTick = true;
          note('Pho Ban MU chua vao duoc sau 45s -> tam bo qua 10p');
        }
      } else {
        A.pbMuOut = 0;
      }
      if (afterFarmActive && mode === 'farm') {
        var farmSig = 'farm:' + (A.cfg.farmMap || '');
        if (A._lastAfterDailyLogSig !== farmSig) {
          A._lastAfterDailyLogSig = farmSig;
          note('Xong hoat dong -> duy tri Luyen Cong' + (A.cfg.farmMap ? (' (' + A.cfg.farmMap + ')') : ''));
        }
        if (A.cfg.farmMap && !I.dg && !I.tower && !I.sat && !I.dead && !isInTowerNow() && !isInTbkNow()) {
          if (!isAlreadyOnTrainingMap(I, A.cfg.farmMap)) {
            await selectTrainingMap(I, A.cfg.farmMap);
          }
        }
      } else {
        A._lastAfterDailyLogSig = '';
      }
    } else if (!want && prev && MODE_VI[prev] && mode !== prev && (mode === 'quest' || mode === 'dg' || mode === 'tbk')) {
      if (liveBlocker || I.dg || I.sat || !ranh() || !ready('mode_restore', 8000)) return;
      if (await switchMode(prev)) {
        prevSet(null);
        note('hoàn tất tự động: trở về trạng thái ban đầu (' + MODE_VI[prev] + ')');
      }
    } else if (!want && prev && (mode === prev || mode === 'tower')) {
      prevSet(null);
    }
  }
  function syncDailyDoneFlags(I) {
    if (!I) return;
    try {
      var truth = readServerTruth(I);
      if (I.khan === true) dayAdd('khanDone', 1);
      if (!I._fallback) {
        if (isTowerApiExhausted(I)) dayAdd('thap1000Done', 1);
        if (typeof A.stLastLb === 'number' && (I.lb | 0) < A.stLastLb && (I.lb | 0) >= 0) {
          var lbDelta = A.stLastLb - (I.lb | 0);
          if (lbDelta >= 1 && lbDelta <= 10) {
            A._stLastSpentAt = Date.now();
            if (isPostTowerStActiveNow(I)) dayAdd('stThapUsed', lbDelta);
            else dayAdd('stDailyUsed', lbDelta);
          }
        }
        A.stLastLb = (I.lb | 0);
      }
      if (!I._fallback && (I.ldtMax | 0) > 0) {
        if ((I.ldtMua | 0) >= (I.ldtMax | 0)) dayAdd('ldtMuaDone', 1);
        else if (dayGet('ldtMuaDone') > 0) dayClear('ldtMuaDone');
      }

      // KNB ngay (dong bo truc tiep tu H5.st.knbDay)
      if (truth.knb.serverConfirmed) {
        dongBoKnb(truth.knb.used);
        A.knbDomSyncedDay = vnDay();
        if (truth.knb.done) dayAdd('knbDone', 1);
        else if (dayGet('knbDone') > 0) dayClear('knbDone');
      } else if (truth.knb.cap > 0) {
        var knbDoneNow = demKnb() >= Math.min(truth.knb.cap, KNB_NGAY) || (typeof I.knbCon === 'number' && isFinite(I.knbCon) && I.knbCon <= 0);
        if (knbDoneNow) dayAdd('knbDone', 1);
      }

      // Event DHB / HB (dong bo truc tiep tu GS / NG)
      if (truth.event.serverConfirmed) {
        daySet('evDhb', truth.event.dhbDone);
        daySet('evHb', truth.event.hbDone);
        if (truth.event.active && truth.event.dhbDone < 1 && dayGet('evAllDone') > 0) {
          dayClear('evAllDone');
        }
      }

      // Lenh bai Sat Thu
      var lbCap = A.cfg.lbMua | 0;
      if (A.cfg.st && lbCap > 0) {
        var lbDoneNow = dayGet('lb') >= lbCap || ((I.lbMax | 0) > 0 && (I.lbMua | 0) >= (I.lbMax | 0));
        if (lbDoneNow) dayAdd('lbDone', 1);
      }

      // Pho Ban (dong bo truc tiep tu H5.st.used.dg + tu chua co pbx sai)
      if (truth.pb.serverConfirmed) {
        if (truth.pb.rem > 0 && pbXong()) {
          try {
            A.pbxDomVerifiedToday = '';
            A.pbxApiBaseline = 0;
            var whoPb0 = dayWho();
            localStorage.removeItem('vlm_auto_' + (whoPb0 ? whoPb0 + '_' : '') + 'pbx');
            localStorage.removeItem('vlm_auto_pbx');
          } catch (ePbS) {}
        } else if (A.cfg.pb && truth.pb.rem <= 0 && !pbXong()) {
          dayAdd('pbx', 1);
        }
      } else {
        var pbApiSync = getPbApiRem(I);
        var pbConApi = pbApiSync.hasPos;
        var pbAllowResetPbx = !(A.pbxDomVerifiedToday === vnDay() && pbApiSync.maxPos <= (A.pbxApiBaseline | 0));
        if (pbConApi && pbXong() && pbAllowResetPbx) {
          try {
            A.pbxDomVerifiedToday = '';
            A.pbxApiBaseline = 0;
            var whoPb = dayWho();
            localStorage.removeItem('vlm_auto_' + (whoPb ? whoPb + '_' : '') + 'pbx');
            localStorage.removeItem('vlm_auto_pbx');
          } catch (ePbR) {}
        }
        if (A.cfg.pb && !pbXong()) {
          if (pbApiSync.hasZero) dayAdd('pbx', 1);
        }
      }

      // Pho Ban MU (dong bo truc tiep tu H5.st.used.dg mu_qq + mu_hl)
      if (truth.pbMu && truth.pbMu.serverConfirmed) {
        if (A.cfg.pbMu && !truth.pbMu.notOpen && truth.pbMu.rem > 0 && pbMuXong()) {
          dayClear('pbmux');
        } else if (A.cfg.pbMu && (truth.pbMu.notOpen || (truth.pbMu.done && truth.pbMu.rem <= 0)) && !pbMuXong()) {
          dayAdd('pbmux', 1);
        }
      }

      // Thien Bao Kho (dong bo truc tiep tu H5.tbkSt + tu chua co tbkx2 sai)
      if (truth.tbk.serverConfirmed) {
        A.tbkStatus = { usedMin: truth.tbk.usedMin, maxMin: truth.tbk.maxMin };
        if (!truth.tbk.done && tbkXong()) {
          tbkClearXong();
        } else if (A.cfg.tbk && truth.tbk.done && !tbkXong()) {
          dayAdd('tbkx2', 1);
        }
      }

      // Sat Thu (tu chua co stx sai neu con LB co the di/mua)
      if (A.cfg.st && !truth.st.done && stXong()) {
        try { dayClear('stx'); } catch (eStR0) {}
      }
      var stConApi = !I._fallback && !I.stDu && !I.satDu &&
        !!(I.sat || (typeof I.stCon === 'number' && I.stCon > 0) || (typeof I.satCon === 'number' && I.satCon > 0));
      if (stConApi && stXong()) { try { dayClear('stx'); } catch (eStR) {} }
      if (A.cfg.st && !stXong() && truth.st.done) {
        dayAdd('stx', 1);
      }

      // Boss HK (dong bo H5.st.gb.killed)
      if (truth.gb.killed) {
        var slotNow = getActiveBossHkSlot();
        if (slotNow) {
          A.bossHkClearedSlot = slotNow;
          bossHkClearedSet(slotNow);
          recordBossHkSlotDone(slotNow);
        }
      }
    } catch (eSync) {}
  }

  function buildDailyChecklistReport(I) {
    var todo = [];
    var acts = [];
    var done = [];
    var truth = readServerTruth(I);
    var lv = truth.lvl > 0 ? truth.lvl : 100;

    if (A.cfg.qua) {
      if (!truth.quaDone) todo.push('Qua');
      else done.push('Qua');
    }
    if (A.cfg.khan) {
      if (truth.khanDone) done.push('Khan');
      else todo.push('Khan');
    }
    if (A.cfg.ldtMua && lv >= 20) {
      var remLdt = Math.max(0, ((I && I.ldtMax) | 0) - ((I && I.ldtMua) | 0));
      if (dayGet('ldtMuaDone') > 0 || ((I && (I.ldtMax | 0) > 0) && remLdt <= 0)) done.push('LBDT-KTC');
      else if (!A.cfg.dt || need(I) > 0) todo.push('LBDT-KTC');
    }
    if (A.cfg.tbkTinVat || A.cfg.bangLbdt || A.cfg.bangPd) {
      var gRep = readGuildMembershipStatus();
      if (gRep.checked && gRep.inGuild === false) {
        done.push('ShopBang(ChuaBang)');
      } else {
        var bangPend = [];
        if (A.cfg.tbkTinVat && (dayGet('tbkTv2') < 1 || dayGet('tbkTvUse') < 1)) bangPend.push('TV');
        if (A.cfg.bangLbdt && dayGet('bangLbdt') < 1) bangPend.push('LB');
        if (A.cfg.bangPd && dayGet('bangPd') < 1) bangPend.push('PD');
        if (bangPend.length > 0) todo.push('Bang(' + bangPend.join('+') + ')');
        else done.push('BangHoi');
      }
    }
    if (A.cfg.theGiaoDich) {
      if (dayGet('theGd') >= 1) done.push('TheGD');
      else todo.push('TheGD');
    }
    if (truth.knb.cap > 0 && lv >= 20) {
      if (truth.knb.done) done.push('KNB(' + truth.knb.used + '/' + truth.knb.cap + ')');
      else todo.push('KNB(' + truth.knb.used + '/' + truth.knb.cap + ')');
    }
    if (A.cfg.doiNguyenLieu && A.cfg.doiNguyenLieu.length > 0) {
      if (truth.event.serverConfirmed && !truth.event.active) done.push('SuKien(KhongMo)');
      else if (truth.event.dhbDone >= 1 || dayGet('evAllDone') > 0) done.push('SuKien');
      else todo.push('SuKien');
    }
    if (A.cfg.dungDaiHongBao !== false && truth.dhbBag.count > 0) {
      todo.push('MoDHB(' + truth.dhbBag.count + ')');
    }
    if (A.cfg.st && (A.cfg.lbMua | 0) > 0 && lv >= 20) {
      if (dayGet('lbDone') > 0) done.push('LB-ST');
      else todo.push('LB-ST');
    }

    if (A.cfg.dt && lv >= 20) {
      if (!truth.dt.done) acts.push('DaTau(' + truth.dt.today + '/' + truth.dt.max + ')');
      else done.push('DaTau(' + truth.dt.today + '/' + truth.dt.max + ')');
    }
    if (A.cfg.st && lv >= 20) {
      var nowRep = Date.now();
      if (truth.st.done) done.push('SatThu');
      else acts.push((A.cool.st_soft_skip && nowRep < A.cool.st_soft_skip) ? 'SatThu(cho)' : ('SatThu(' + truth.st.lb + ' LB)'));
    }
    if (I && (I.pldCon > 0)) {
      var nowPldRep = Date.now();
      var pldOpenRep = (typeof I.pldOpen === 'boolean') ? I.pldOpen : true;
      if (!pldOpenRep || (A.cool.pld_skip && nowPldRep < A.cool.pld_skip)) done.push('PLD(cho)');
      else acts.push('PhongLangDo');
    }
    if (A.cfg.pb) {
      var nowPbRep = Date.now();
      var pbLbl = truth.pb.serverConfirmed ? ('PhoBan(' + truth.pb.used + '/' + truth.pb.total + ')') : 'PhoBan';
      if (truth.pb.done) done.push(pbLbl);
      else acts.push((A.cool.pb_soft_skip && nowPbRep < A.cool.pb_soft_skip) ? (pbLbl + '(cho)') : pbLbl);
    }
    if (A.cfg.pbMu && (lv >= 20 || (truth.reborn | 0) > 0)) {
      var nowMuRep = Date.now();
      var muLbl = truth.pbMu.notOpen ? 'PhoBanMU(ChuaMo)' : (truth.pbMu.serverConfirmed ? ('PhoBanMU(' + truth.pbMu.used + '/' + truth.pbMu.total + ')') : 'PhoBanMU');
      if (truth.pbMu.done) done.push(muLbl);
      else acts.push((A.cool.pbmu_soft_skip && nowMuRep < A.cool.pbmu_soft_skip) ? (muLbl + '(cho)') : muLbl);
    }
    if (A.cfg.tbk && !A.cfg.thapNeDon) {
      var tbkTag = truth.tbk.serverConfirmed ? ('TBK(' + truth.tbk.usedMin + '/' + truth.tbk.maxMin + 'p)') : 'TBK';
      if (truth.tbk.done) done.push(tbkTag);
      else acts.push((A.cool.tbk_skip_err && Date.now() < A.cool.tbk_skip_err) ? (tbkTag + '(cho)') : tbkTag);
    }
    if (A.cfg.wb && !A.cfg.thapNeDon && (lv >= 20 || (truth.reborn | 0) > 0)) {
      var wbTag = 'BossTuan(' + truth.wb.tries + '/' + truth.wb.maxTries + (truth.wb.rank ? (',' + truth.wb.rank) : '') + ')';
      if (truth.wb.done) done.push(wbTag);
      else acts.push((A.cool.wb_skip && Date.now() < A.cool.wb_skip) ? (wbTag + '(cho)') : wbTag);
    }

    var sig = todo.join(',') + '|' + acts.join(',') + '|' + done.join(',');
    return { todo: todo, acts: acts, done: done, sig: sig };
  }

  function logDailyChecklist(I, force) {
    try {
      var rep = buildDailyChecklistReport(I);
      if (!force && rep.sig === A._lastDailyScanSig) return;
      if (!force && !ready('daily_scan_log', 12000)) return;
      A._lastDailyScanSig = rep.sig;
      var parts = [];
      if (rep.todo.length) parts.push('Viec ngay: ' + rep.todo.join(', '));
      if (rep.acts.length) parts.push('HD con: ' + rep.acts.join(' -> '));
      if (rep.done.length) parts.push('Da xong (bo qua): ' + rep.done.join(', '));
      if (parts.length) note('[Quet ngay] ' + parts.join(' | '));
    } catch (eLog) {}
  }

  async function tick() {
    if (!A.cfg.on) return;
    var nowTick0 = Date.now();
    if (A.busy) {
      if (A.busySince && (nowTick0 - A.busySince > 55000)) {
        A.busy = false;
        A.busySince = 0;
        try { var oldBtn = document.getElementById('vlmAuto'); if (oldBtn) oldBtn.remove(); } catch (eWb) {}
        window.__vlmApiQueue = Promise.resolve();
        unlockModal();
        try {
          if (window.__vlmStealth) {
            window.__vlmStealth.count = 0;
            window.__vlmStealth.stopObserver();
            window.__vlmStealth.clearTagged();
            window.__vlmStealth.restoreCompact = false;
          }
          document.documentElement.classList.remove('__vlm-stealth');
          if (document.body && document.body.classList.contains('__vlm-was-compact')) {
            document.body.classList.remove('__vlm-was-compact');
            document.body.classList.add('compact');
          }
        } catch (eWs) {}
        note('[Auto] Phat hien treo tac vu >55s -> tu dong go ket & quet lai');
      } else {
        if (A.saveGraceUntil && nowTick0 < A.saveGraceUntil) A.pendingTick = true;
        return;
      }
    }
    var isUrgentTick = !!(A.immediate || A.pendingTick || (A.saveGraceUntil && nowTick0 < A.saveGraceUntil));
    if (!isUrgentTick && A.lastTickStartAt && (nowTick0 - A.lastTickStartAt < getDeviceProfileTiming().tickGapMs)) return;
    if (isUserControlling(1500)) return;
    var curTradeDay = vnTradeDay();
    if (curTradeDay !== A.lastTradeDay) {
      A.lastTradeDay = curTradeDay;
      delete A.cool.theGd;
      A.immediate = true;
      A.immUntil = Math.max(A.immUntil || 0, Date.now() + 180000);
    }
    var curDay = vnDay();
    if (curDay !== A.lastDay) {
      A.lastDay = curDay;
      resetDay(true);
      delete A.cool.khan;
      delete A.cool.qua;
      delete A.cool.ldt;
      delete A.cool.pd_open;
      delete A.cool.lb;
      delete A.cool.tt;
      delete A.cool.knb;
      delete A.cool.theGd;
      delete A.cool.evHongBao;
      delete A.cool.tbk_tinvat;
      delete A.cool.tbk_use_tinvat;
      delete A.cool.tbk_enter;
      A._lastDailyScanSig = '';
      A.tbkStatus = null;
      A.tbkProbedAt = 0;
      delete A.cool.tbk_probe;
      A.tbkFailCount = 0;
      A.immediate = true;
      A.immUntil = Date.now() + 180000;
      A.started = Date.now() - 60000;
      note('00:00:01 (GMT+7): sang ngay moi -> mo khoa va quet lai toan bo hoat dong ngay');
    }

    var hasRecentSt = !!(A.st && A.st.o === 'game' && Date.now() - A.stT < 90000);
    var hasHudDom = false;
    try {
      var mswEl = document.getElementById('modeSw');
      hasHudDom = !!(mswEl && !mswEl.classList.contains('hidden')) || !!document.getElementById('ktcBtn') || !!document.getElementById('mswBtn');
    } catch (eHud) {}

    var ingame = hasRecentSt || hasHudDom;
    if (ingame) {
      await closeStaleModalIfNeeded();
      await autoCollapseUiIfIdle();
    }

    if (hasRecentSt && (A.st.v | 0) > 0 && (A.st.v | 0) < 990) {
      if (!A.gate) {
        A.gate = 1;
        note('ban game ' + (A.st.v | 0) + ' < 990 - khong chay tu dong');
      }
      return;
    }
    if (!ingame) { A.started = 0; return; }

    if (!A.started) A.started = Date.now();
    if (!A.immediate && A.immUntil <= Date.now() && Date.now() - A.started < 2500) return;

    A.busy = true;
    A.busySince = Date.now();
    A.lastTickStartAt = A.busySince;
    try {
      var I0 = await info();
      if (!I0) return;
      var infoFailLim = (A._expectedMode === 'tower' || (A.towerMetric && A.towerMetric.wasInTower)) ? 3 : 5;
      var towerH5LagFreeze = !!(
        A._expectedMode === 'tower' &&
        I0._fallback &&
        A.stT > 0 &&
        (Date.now() - A.stT >= 28000)
      );
      if (A.cfg.on && ((A.infoFailStreak | 0) >= infoFailLim || towerH5LagFreeze) && !isUserControlling(15000)) {
        A.infoFailStreak = 0;
        note(towerH5LagFreeze
          ? '🔄 [Leo Tháp] Phát hiện lag/treo cầu game H5 (>28s không phản hồi) -> tự tải lại cửa sổ acc để khôi phục!'
          : '🔄 [Auto] Phát hiện mất phản hồi cầu game (' + infoFailLim + ' nhịp) -> tự tải lại cửa sổ acc để khôi phục');
        setTimeout(function () { try { location.reload(); } catch (eRl) {} }, 350);
        return;
      }
      await syncServerTruthAux(I0);
      syncDailyDoneFlags(I0);
      syncGameBlackScreenMode(I0);
      applyStandardGamePrefsOnce(I0);
      runAutoSellJunkIfDue();
      if (ready('tel_hb', 10000)) publishLiveTelemetry();
      logDailyChecklist(I0, !!(A.saveGraceUntil && Date.now() < A.saveGraceUntil));

      var runSeq = (A.cfgSeq | 0);
      var safeStep = async function (fn, tag) {
        if (!A.cfg.on || (A.cfgSeq | 0) !== runSeq) {
          A.pendingTick = true;
          return false;
        }
        var Ic = (await getCachedInfo(1800)) || I0;
        syncDailyDoneFlags(Ic);
        try { await fn(Ic); } catch (eStep) {
          if (ready('err_' + tag, 30000)) note('[Loi ' + tag + '] ' + (eStep && eStep.message ? eStep.message : eStep));
        }
        return true;
      };

      // BUOC 1: Viec nhe chay qua API (uu tien Lien Dau mua full luot bang KNB khoa TRUOC Da Tau/LBDT)
      var apiTasks = [
        [qua, 'qua'],
        [troThu, 'troThu'],
        [lienDau, 'lienDau'],
        [daTau, 'daTau'],
        [muaLb, 'muaLb']
      ];
      for (var ai = 0; ai < apiTasks.length; ai++) {
        if (!await safeStep(apiTasks[ai][0], apiTasks[ai][1])) break;
      }

      // BUOC 2: Viec ngay can mo bang/modal -> chay TRUOC khi chui vao Pho Ban / Thien Bao Kho de khong bi bo sot
      var Ipre = (await getCachedInfo(1800)) || I0;
      syncDailyDoneFlags(Ipre);
      var inBusyZone = !!(Ipre.dg || Ipre.tower || Ipre.sat || Ipre.dead || isInTowerNow() || isInTbkNow() || isInWbNow());
      if (!inBusyZone && A.cfg.on && (A.cfgSeq | 0) === runSeq) {
        var prevBangPd = dayGet('bangPd');
        var prevBangLb = dayGet('bangLbdt');
        var modalTasks = (A.cfg.thapNeDon && !isTowerDailyDoneForRun(Ipre)) ? [
          [khan, 'khan'],
          [muaVaDungTinVatThienBaoKho, 'bangHoi'],
          [muaTheGiaoDich, 'theGd'],
          [muaKnb, 'knb'],
          [doiNguyenLieuThua, 'suKien'],
          [suDungDaiHongBao, 'daiHongBao']
        ] : [
          [suDungVatPhamTieuHao, 'buff'],
          [khan, 'khan'],
          [muaVaDungTinVatThienBaoKho, 'bangHoi'],
          [muaTheGiaoDich, 'theGd'],
          [muaKnb, 'knb'],
          [doiNguyenLieuThua, 'suKien'],
          [suDungDaiHongBao, 'daiHongBao']
        ];
        for (var mi = 0; mi < modalTasks.length; mi++) {
          if (isModalLocked()) await waitModalLockFree(getCloudSafeDomTiming().modalLockWaitMs);
          if (!await safeStep(modalTasks[mi][0], modalTasks[mi][1])) break;
        }
        // Chi mo lai Phuc Duyen / mua LBDT ngay neu Bang Hoi vua doi them trong nhip nay
        if (!A.cfg.thapNeDon && A.cfg.pd && A.cfg.on && (A.cfgSeq | 0) === runSeq &&
            (dayGet('bangPd') !== prevBangPd || dayGet('bangLbdt') !== prevBangLb)) {
          delete A.cool.pd_open;
          await safeStep(daTau, 'pdAfterBang');
        }
      }

      // BUOC 3: Chuyen & duy tri 3 hoat dong chinh theo thu tu: Da Tau -> Pho Ban -> Thien Bao Kho -> Luyen Cong
      if (A.cfg.on && (A.cfgSeq | 0) === runSeq) {
        var Imode = (await info()) || Ipre;
        syncDailyDoneFlags(Imode);
        try { await cheDo(Imode); } catch (eChe) {
          note('[Loi cheDo] ' + (eChe && eChe.message ? eChe.message : eChe));
        }
      }

      if (!A.cfg.on) return;

      // BUOC 4: Xac nhan ve dung map Luyen Cong sau khi xong ca Da Tau + Pho Ban + Thien Bao Kho
      try {
        var Iafter = (await info()) || I0;
        syncDailyDoneFlags(Iafter);
        var nowAfter = Date.now();
        var truthA = readServerTruth(Iafter);
        var lvA = (Iafter.lvl | 0) > 0 ? (Iafter.lvl | 0) : 100;
        var dtSkipA = !!(A.cool.dt_stall_skip && nowAfter < A.cool.dt_stall_skip) || !!(A.dtLastProgressAt > 0 && (nowAfter - A.dtLastProgressAt > 30 * 60000));
        var dtDoneA = dtSkipA || !(A.cfg.dt && lvA >= 20 && truthA.dt.conNow);
        var stDoneA = !!(A.cool.st_soft_skip && nowAfter < A.cool.st_soft_skip) || truthA.st.done;
        var pbDoneA = !A.cfg.pb || truthA.pb.done || !!(A.cool.pb_soft_skip && nowAfter < A.cool.pb_soft_skip);
        var pbMuDoneA = !A.cfg.pbMu || truthA.pbMu.done || !!(A.cool.pbmu_soft_skip && nowAfter < A.cool.pbmu_soft_skip);
        var pldOpenA = (typeof Iafter.pldOpen === 'boolean') ? Iafter.pldOpen : true;
        var pldDoneA = !((Iafter.pldCon > 0) && pldOpenA && !(A.cool.pld_skip && nowAfter < A.cool.pld_skip));
        var tbkDoneA = !A.cfg.tbk || truthA.tbk.done || !!(A.cool.tbk_skip_err && nowAfter < A.cool.tbk_skip_err);
        var wbDoneA = !A.cfg.wb || truthA.wb.done || !!(A.cool.wb_skip && nowAfter < A.cool.wb_skip);
        var curM = readDomModeFallback() || Iafter.mode || 'farm';
        var towerDoneA = isTowerDailyDoneForRun(Iafter);
        var postInfoA = getPostTowerStQuotaInfo(Iafter);
        var postStDoneA = !(postInfoA.enabled && postInfoA.rem > 0 && lvA >= 20 && ((Iafter.lb | 0) > 0 || !!Iafter.sat) && !stXong() && !(A.cool.st_soft_skip && nowAfter < A.cool.st_soft_skip));
        var allowAfterDailyFarmA = !A.cfg.thapNeDon && A.cfg.afterDailyEnabled && !A.cfg.thap && (A.cfg.afterDailyFarm || A.cfg.farmMap) && dtDoneA && stDoneA && pbDoneA && pbMuDoneA && pldDoneA && tbkDoneA && wbDoneA;
        var allowPostTowerFarmA = towerDoneA && postStDoneA && (A.cfg.thapNeDon || (A.cfg.afterDailyEnabled && A.cfg.thap && !A.cfg.afterDailyFarm && dtDoneA && stDoneA && pbDoneA && pbMuDoneA && pldDoneA && tbkDoneA && wbDoneA));
        if (!Iafter._fallback && A.cfg.farmMap && (allowAfterDailyFarmA || allowPostTowerFarmA) &&
            curM === 'farm' && !Iafter.dg && !Iafter.tower && !Iafter.sat && !Iafter.dead && !isInTowerNow() && !isInTbkNow() && !isInWbNow() &&
            !isAlreadyOnTrainingMap(Iafter, A.cfg.farmMap)) {
          await selectTrainingMap(Iafter, A.cfg.farmMap);
        }
        logDailyChecklist(Iafter, false);
      } catch (eMapForce) {}

      publishLiveTelemetry('');
    } catch (e) {
    } finally {
      A.busy = false;
      if (A.immUntil <= Date.now()) A.immediate = false;
      if (A.pendingTick && A.cfg.on) {
        A.pendingTick = false;
        setTimeout(function () { tick().catch(function () {}); }, 180);
      } else if (A.cfg.on && A._expectedMode === 'tower' && !isInTowerNow() &&
          !(A.cool && A.cool.tower_soft_limit && Date.now() < A.cool.tower_soft_limit) &&
          !A._towerFastRetryTimer) {
        A._towerFastRetryTimer = setTimeout(function () {
          A._towerFastRetryTimer = 0;
          if (!A.busy && A.cfg.on) tick().catch(function () {});
        }, 2800);
      }
    }
  }

  // =========================================================================
  // LEO THAP: LAY TOA DO TRUNG TAM MAP LAM DIEM TAP TRUNG, GIU AUTO GAME BAT
  // =========================================================================
  // Chi dung phim mui ten dieu huong hoac joystick (KHONG gui W/A/S/D hay click canvas de tranh doi chieu)
  var ORBIT_KEY_GROUPS = {
    up: [{ key: 'ArrowUp', code: 'ArrowUp', keyCode: 38 }],
    down: [{ key: 'ArrowDown', code: 'ArrowDown', keyCode: 40 }],
    left: [{ key: 'ArrowLeft', code: 'ArrowLeft', keyCode: 37 }],
    right: [{ key: 'ArrowRight', code: 'ArrowRight', keyCode: 39 }]
  };

  var O = {
    active: false,
    moving: false,
    style: '',
    skillName: '',
    theta: 0,
    orbitDir: 1, // +1 thuận chiều kim đồng hồ, -1 ngược chiều (tự đảo chiều để tránh 4 góc & 4 cạnh)
    lastAt: 0,
    moveStartedAt: 0,
    lastClickAt: 0,
    lastBeatIdx: -1,
    phaseStart: 0,
    towerEnteredAt: 0,
    wasInTower: false,
    lastFloorNum: -1,
    detectedFloorFromCanvas: -1,
    lastStageText: '',
    returningToCenter: false,
    returnStartedAt: 0,
    returnLockUntil: 0,
    noTargetSince: 0,
    hadTargetInFloor: false,
    prevMapX: 0,
    prevMapY: 0,
    stuckBeats: 0,
    lastTargetScreenX: 0,
    lastTargetScreenY: 0,
    lastTargetAt: 0,
    lastRetClickAt: 0,
    lastMiniScanAt: 0,
    miniDiamond: null,    // { cx, cy, rx, ry } tự hiệu chuẩn tâm & bán trục thật của hình thoi Minimap
    obsPlayer: null,      // { nx, ny, at } từ chữ tên nhân vật trên canvas chính
    obsTargetRing: null,  // { nx, ny, at } từ vòng tròn đỏ dưới chân mục tiêu ĐANG CHỌN
    obsEnemies: [],       // [{ nx, ny, name, at }] tất cả quái đang hiển thị trên canvas chính
    obsMiniPlayer: null,  // { nx, ny, ndx, ndy, at } chấm nhân vật chuẩn hóa theo tâm thật hình thoi
    obsMiniEnemies: [],   // [{ nx, ny, at }] các chấm đỏ quái trên Minimap
    miniCanvas: null,
    autoSawOn: false,
    autoPreMoveSig: '',
    lastAutoRestoreAt: 0,
    autoPauseUntil: 0,
    moveEndTimer: 0,
    lastNoteAt: 0,
    joyPtrActive: false,
    held: { up: false, down: false, left: false, right: false },
    targetEl: null
  };

  // Bảng tham chiếu theo TÊN CHIÊU 9x (chỉ đọc lựa chọn của người chơi, không bao giờ tự đổi skill trong game)
  var ORBIT_MELEE_SKILLS = [
    { key: 'dat ma do giang', label: 'Đạt Ma Độ Giang', sect: 'Thiếu Lâm' },
    { key: 'hoanh tao thien quan', label: 'Hoành Tảo Thiên Quân', sect: 'Thiếu Lâm' },
    { key: 'van long kich', label: 'Vân Long Kích', sect: 'Thiên Nhẫn' },
    { key: 'nhan kiem hop nhat', label: 'Nhân Kiếm Hợp Nhất', sect: 'Võ Đang' },
    { key: 'truy tinh truc nguyet', label: 'Truy Tinh Trục Nguyệt', sect: 'Thiên Vương' },
    { key: 'truy phong quyet', label: 'Truy Phong Quyết', sect: 'Thiên Vương' },
    { key: 'pha thien tram', label: 'Phá Thiên Trảm', sect: 'Thiên Vương' }
  ];

  var ORBIT_RANGED_SKILLS = [
    { key: 'vo tuong tram', label: 'Vô Tướng Trảm', sect: 'Thiếu Lâm' },
    { key: 'thien ngoai luu tinh', label: 'Thiên Ngoại Lưu Tinh', sect: 'Thiên Nhẫn' },
    { key: 'ngao tuyet tieu phong', label: 'Ngạo Tuyết Tiêu Phong', sect: 'Côn Lôn' },
    { key: 'loi dong cuu thien', label: 'Lôi Động Cửu Thiên', sect: 'Côn Lôn' },
    { key: 'tam nga te tuyet', label: 'Tam Nga Tề Tuyết', sect: 'Nga Mi' },
    { key: 'phong suong toai anh', label: 'Phong Sương Toái Ảnh', sect: 'Nga Mi' },
    { key: 'bao vu le hoa', label: 'Bạo Vũ Lê Hoa', sect: 'Đường Môn' },
    { key: 'nhiep hon nguyet anh', label: 'Nhiếp Hồn Nguyệt Ảnh', sect: 'Đường Môn' },
    { key: 'cuu cung phi tinh', label: 'Cửu Cung Phi Tinh', sect: 'Đường Môn' },
    { key: 'phi long tai thien', label: 'Phi Long Tại Thiên', sect: 'Cái Bang' },
    { key: 'thien ha vo cau', label: 'Thiên Hạ Vô Cẩu', sect: 'Cái Bang' },
    { key: 'thien dia vo cuc', label: 'Thiên Địa Vô Cực', sect: 'Võ Đang' },
    { key: 'bang tung vo anh', label: 'Băng Tung Vô Ảnh', sect: 'Thúy Yên' },
    { key: 'bang tam tien tu', label: 'Băng Tâm Tiên Tử', sect: 'Thúy Yên' },
    { key: 'am phong thuc cot', label: 'Âm Phong Thực Cốt', sect: 'Ngũ Độc' },
    { key: 'huyen am tram', label: 'Huyền Âm Trảm', sect: 'Ngũ Độc' }
  ];

  var KNOWN_SECTS = [
    { key: 'thieu lam', label: 'Thiếu Lâm', abbr: 'TL' },
    { key: 'shaolin', label: 'Thiếu Lâm', abbr: 'TL' },
    { key: 'thien vuong', label: 'Thiên Vương', abbr: 'TV' },
    { key: 'tianwang', label: 'Thiên Vương', abbr: 'TV' },
    { key: 'duong mon', label: 'Đường Môn', abbr: 'ĐM' },
    { key: 'tangmen', label: 'Đường Môn', abbr: 'ĐM' },
    { key: 'ngu doc', label: 'Ngũ Độc', abbr: 'NĐ' },
    { key: 'wudu', label: 'Ngũ Độc', abbr: 'NĐ' },
    { key: 'nga mi', label: 'Nga Mi', abbr: 'NM' },
    { key: 'nga my', label: 'Nga Mi', abbr: 'NM' },
    { key: 'emei', label: 'Nga Mi', abbr: 'NM' },
    { key: 'thuy yen', label: 'Thúy Yên', abbr: 'TY' },
    { key: 'cuiyan', label: 'Thúy Yên', abbr: 'TY' },
    { key: 'cai bang', label: 'Cái Bang', abbr: 'CB' },
    { key: 'gaibang', label: 'Cái Bang', abbr: 'CB' },
    { key: 'thien nhan', label: 'Thiên Nhẫn', abbr: 'TN' },
    { key: 'tianren', label: 'Thiên Nhẫn', abbr: 'TN' },
    { key: 'vo dang', label: 'Võ Đang', abbr: 'VĐ' },
    { key: 'wudang', label: 'Võ Đang', abbr: 'VĐ' },
    { key: 'con lon', label: 'Côn Lôn', abbr: 'CL' },
    { key: 'con luan', label: 'Côn Lôn', abbr: 'CL' },
    { key: 'kunlun', label: 'Côn Lôn', abbr: 'CL' },
    { key: 'hoa son', label: 'Hoa Sơn', abbr: 'HS' },
    { key: 'huashan', label: 'Hoa Sơn', abbr: 'HS' }
  ];

  function parseCssRgb(fs) {
    if (!fs || typeof fs !== 'string') return null;
    var s = fs.toLowerCase().trim();
    if (s === 'white') return { r: 255, g: 255, b: 255 };
    if (s === 'red') return { r: 255, g: 0, b: 0 };
    if (s === 'lime' || s === 'green') return { r: 0, g: 255, b: 0 };
    if (s === 'yellow') return { r: 255, g: 255, b: 0 };
    if (s === 'cyan') return { r: 0, g: 255, b: 255 };
    if (s === 'orange') return { r: 255, g: 165, b: 0 };
    if (s.charAt(0) === '#') {
      var hex = s.slice(1);
      if (hex.length === 3) {
        return {
          r: parseInt(hex.charAt(0) + hex.charAt(0), 16),
          g: parseInt(hex.charAt(1) + hex.charAt(1), 16),
          b: parseInt(hex.charAt(2) + hex.charAt(2), 16)
        };
      }
      if (hex.length >= 6) {
        return {
          r: parseInt(hex.slice(0, 2), 16),
          g: parseInt(hex.slice(2, 4), 16),
          b: parseInt(hex.slice(4, 6), 16)
        };
      }
    }
    var m = /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(s);
    if (m) return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]) };
    return null;
  }

  function isMinimapCanvasEl(cv) {
    if (!cv || cv === O.targetEl) return false;
    var idCls = ((cv.id || '') + ' ' + (typeof cv.className === 'string' ? cv.className : '')).toLowerCase();
    if (idCls.indexOf('minimap') >= 0 || idCls.indexOf('radar') >= 0 || idCls === 'mm ' || idCls.indexOf('mm-') >= 0) return true;
    try {
      var r = cv.getBoundingClientRect ? cv.getBoundingClientRect() : null;
      if (!r || r.width < 36 || r.width > 260 || r.height < 32 || r.height > 240) return false;
      var inTopRight = r.right > (window.innerWidth || 800) * 0.50 && r.top < (window.innerHeight || 480) * 0.48;
      return inTopRight;
    } catch (e) { return false; }
  }

  function findMinimapCanvas() {
    if (O.miniCanvas && O.miniCanvas.isConnected && isVis(O.miniCanvas)) return O.miniCanvas;
    try {
      var cvs = document.querySelectorAll('canvas');
      for (var i = 0; i < cvs.length; i++) {
        if (isVis(cvs[i]) && isMinimapCanvasEl(cvs[i])) {
          O.miniCanvas = cvs[i];
          return cvs[i];
        }
      }
    } catch (e) {}
    return null;
  }

  // VÙNG CẤM HÌNH THOI CHUẨN HÓA THEO TÂM THẬT (ndx, ndy trong -1..+1):
  // - (0, 0) là đúng tâm hình thoi; |ndx| + |ndy| = 1.0 là đúng 4 cạnh tường chéo.
  // - Vùng chơi an toàn tuyệt đối: cách 4 cạnh >= 32% (edgeDist < 0.68) và cắt 4 góc nhọn (cornerDist < 0.56).
  // - Trả về: 0 = tâm bản đồ; >= 0.85 = cảnh báo cạnh/góc; >= 0.96 = bắt buộc quay về tâm ngay.
  function arenaDangerScore(ndx, ndy) {
    var edgeDist = Math.abs(ndx) + Math.abs(ndy);
    var cornerDist = Math.max(Math.abs(ndx), Math.abs(ndy));
    return Math.max(edgeDist / 0.68, cornerDist / 0.56);
  }

  function classifyMinimapRgb(rgb) {
    if (!rgb) return '';
    var r = rgb.r, g = rgb.g, b = rgb.b;
    // Chấm đỏ / cam = quái / boss trên minimap
    if (r >= 120 && (r - g) >= 48 && (r - b) >= 48) return 'enemy';
    // Chấm sáng của nhân vật (thực tế RGB 135..255 trên nền tối ~58)
    var avg = (r + g + b) / 3;
    if (avg >= 128 && g >= r - 35) return 'player';
    if (g >= 170 && r <= 145) return 'player';
    return '';
  }

  // Tự hiệu chuẩn tâm & bán trục hình thoi + quét chấm nhân vật/quái trực tiếp trên Minimap (10/10 khung hình)
  function scanMinimapPixels(now) {
    if (now - O.lastMiniScanAt < 85) return;
    O.lastMiniScanAt = now;
    var cv = findMinimapCanvas();
    if (!cv || cv.width < 20 || cv.height < 20) return;
    try {
      var ctx = cv.getContext('2d');
      if (!ctx) return;
      var w = cv.width, h = cv.height;
      var data = ctx.getImageData(0, 0, w, h).data;
      var bx1 = Math.max(3, Math.floor(w * 0.05)), bx2 = Math.min(w - 3, Math.floor(w * 0.95));
      var by1 = Math.max(3, Math.floor(h * 0.05)), by2 = Math.min(h - 3, Math.floor(h * 0.95));
      var step = Math.max(1, Math.floor(Math.min(w, h) / 100));

      // Bước 1: Tự đo biên hình thoi sàn xám (gray 25..120) để tìm chính xác tâm thật (dcx, dcy) và bán trục (drx, dry)
      var dMinX = w, dMaxX = 0, dMinY = h, dMaxY = 0, dCount = 0, floorSum = 0;
      for (var y = by1; y < by2; y += step) {
        for (var x = bx1; x < bx2; x += step) {
          var idx = (y * w + x) * 4;
          if (data[idx + 3] < 140) continue;
          var gAvg = (data[idx] + data[idx + 1] + data[idx + 2]) / 3;
          if (gAvg > 25 && gAvg < 120) {
            if (x < dMinX) dMinX = x;
            if (x > dMaxX) dMaxX = x;
            if (y < dMinY) dMinY = y;
            if (y > dMaxY) dMaxY = y;
            floorSum += gAvg;
            dCount++;
          }
        }
      }
      if (dCount < 20) return;

      var dcx = (dMinX + dMaxX) * 0.5;
      var dcy = (dMinY + dMaxY) * 0.5;
      var drx = Math.max(8, (dMaxX - dMinX) * 0.5);
      var dry = Math.max(6, (dMaxY - dMinY) * 0.5);
      var floorMed = floorSum / dCount;

      if (!O.miniDiamond) {
        O.miniDiamond = { cx: dcx, cy: dcy, rx: drx, ry: dry };
      } else {
        O.miniDiamond.cx = O.miniDiamond.cx * 0.70 + dcx * 0.30;
        O.miniDiamond.cy = O.miniDiamond.cy * 0.70 + dcy * 0.30;
        O.miniDiamond.rx = O.miniDiamond.rx * 0.70 + drx * 0.30;
        O.miniDiamond.ry = O.miniDiamond.ry * 0.70 + dry * 0.30;
      }
      var md = O.miniDiamond;

      // Bước 2: Tìm chấm sáng nhất (nhân vật, vượt nền >= +40) và chấm đỏ (quái) bên trong hình thoi thật
      var maxBright = 0;
      var pList = [];
      var enemies = [];
      var py1 = Math.max(by1, Math.floor(md.cy - md.ry * 1.06));
      var py2 = Math.min(by2, Math.ceil(md.cy + md.ry * 1.06));
      var px1 = Math.max(bx1, Math.floor(md.cx - md.rx * 1.06));
      var px2 = Math.min(bx2, Math.ceil(md.cx + md.rx * 1.06));

      for (var py = py1; py <= py2; py += step) {
        for (var px = px1; px <= px2; px += step) {
          if ((Math.abs(px - md.cx) / (md.rx * 1.08) + Math.abs(py - md.cy) / (md.ry * 1.08)) > 1.08) continue;
          var pIdx = (py * w + px) * 4;
          if (data[pIdx + 3] < 140) continue;
          var r = data[pIdx], g = data[pIdx + 1], b = data[pIdx + 2];
          var lum = (r + g + b) / 3;
          if (lum >= floorMed + 40 && g >= r - 35) {
            if (lum > maxBright) maxBright = lum;
            pList.push({ x: px, y: py, w: lum - floorMed, lum: lum });
          } else if (r >= 120 && (r - g) >= 48 && (r - b) >= 48) {
            if (enemies.length < 24) enemies.push({ nx: px / w, ny: py / h, at: now });
          }
        }
      }

      if (pList.length > 0) {
        var cut = Math.max(floorMed + 40, maxBright - 24);
        var sx = 0, sy = 0, sw = 0;
        for (var k = 0; k < pList.length; k++) {
          if (pList[k].lum >= cut) {
            sx += pList[k].x * pList[k].w;
            sy += pList[k].y * pList[k].w;
            sw += pList[k].w;
          }
        }
        if (sw > 0) {
          var fx = sx / sw, fy = sy / sw;
          O.obsMiniPlayer = {
            nx: fx / w,
            ny: fy / h,
            ndx: (fx - md.cx) / md.rx,
            ndy: (fy - md.cy) / md.ry,
            at: now
          };
        }
      }
      // Xóa ngay danh sách chấm đỏ cũ khi minimap sạch quái để lập tức chạy về tâm
      O.obsMiniEnemies = enemies;
    } catch (ePix) {
      // Nếu canvas bị tainted thì dùng fallback từ vector hook
    }
  }

  function handleCanvasSpyText(ctx, text, rawX, rawY) {
    try {
      if (!ctx || !ctx.canvas) return;
      var cv = ctx.canvas;
      if (cv !== O.targetEl || cv.width < 160 || cv.height < 160) return;
      var txt = String(text || '').replace(/\s+/g, ' ').trim();
      if (!txt || txt.length < 3 || txt.length > 42) return;
      if (/^[\d.,+\-%/\s]+$/.test(txt)) return;
      var tNA = noAccent(txt);

      // Bắt số tầng trực tiếp từ tên quái hoặc thông báo trên canvas (vd: "Hoa Ho Tang 2", "Tang 48")
      var flMatch = /\btang\s*(\d{1,4})\b/.exec(tNA);
      if (flMatch) {
        var flNum = Number(flMatch[1]);
        if (isFinite(flNum) && flNum > 0) {
          O.detectedFloorFromCanvas = flNum;
        }
      }

      if (tNA.indexOf('ban ') === 0 || tNA.indexOf('luong') >= 0 || tNA.indexOf('to doi') >= 0 ||
          tNA.indexOf('thong thien') >= 0 || tNA.indexOf('che do') >= 0 || tNA.indexOf('len ngua') >= 0 ||
          tNA.indexOf('xoay chieu') >= 0 || tNA.indexOf('auto') === 0 || tNA.indexOf('knb') >= 0) return;

      var sx = Number(rawX) || 0, sy = Number(rawY) || 0;
      if (typeof ctx.getTransform === 'function') {
        try {
          var m = ctx.getTransform();
          if (m) {
            sx = m.a * sx + m.c * sy + m.e;
            sy = m.b * (Number(rawX) || 0) + m.d * sy + m.f;
          }
        } catch (eTr) {}
      }
      var nx = sx / cv.width;
      var ny = sy / cv.height;
      if (!isFinite(nx) || !isFinite(ny) || nx < 0.06 || nx > 0.94 || ny < 0.14 || ny > 0.82) return;

      var now = Date.now();
      var charName = (A.st && A.st.ten) ? noAccent(String(A.st.ten)) : ((A.info && (A.info.ten || A.info.name)) ? noAccent(String(A.info.ten || A.info.name)) : '');
      if (charName && (tNA === charName || (charName.length >= 3 && tNA.indexOf(charName) >= 0))) {
        O.obsPlayer = { nx: nx, ny: ny, at: now };
        return;
      }

      // Khóa loại trừ vùng tên trên đầu nhân vật ở giữa màn hình để KHÔNG BAO GIỜ nhận nhầm tên mình thành quái
      var inPlayerOverhead = (Math.abs(nx - 0.50) < 0.10 && ny >= 0.34 && ny <= 0.49);
      var isEnemyKeyword = (
        tNA.indexOf('tang ') >= 0 || tNA.indexOf('boss') >= 0 || tNA.indexOf('thu linh') >= 0 ||
        tNA.indexOf('cao thu') >= 0 || tNA.indexOf('sat thu') >= 0 || tNA.indexOf('de tu') >= 0 ||
        tNA.indexOf('vu tang') >= 0 || tNA.indexOf('ho phap') >= 0 || tNA.indexOf('kim ho') >= 0 ||
        tNA.indexOf('tu la') >= 0 || txt.indexOf('☆') >= 0 || txt.indexOf('★') >= 0
      );
      if (inPlayerOverhead && !isEnemyKeyword) {
        if (!charName) O.obsPlayer = { nx: nx, ny: ny, at: now };
        return;
      }

      var rgb = parseCssRgb(ctx.fillStyle);
      var isEnemyColor = !!(rgb && (
        (rgb.r >= 195 && rgb.g <= 155 && rgb.b <= 130) ||
        (rgb.r >= 220 && rgb.g >= 180 && rgb.b <= 120) ||
        (rgb.r >= 180 && rgb.b >= 180 && rgb.g <= 140)
      ));

      if (isEnemyColor || isEnemyKeyword) {
        var foundIdx = -1;
        for (var i = 0; i < O.obsEnemies.length; i++) {
          if (O.obsEnemies[i].name === tNA && Math.hypot(O.obsEnemies[i].nx - nx, O.obsEnemies[i].ny - ny) < 0.14) {
            foundIdx = i;
            break;
          }
        }
        var entry = { nx: nx, ny: ny, name: tNA, at: now };
        if (foundIdx >= 0) O.obsEnemies[foundIdx] = entry;
        else {
          O.obsEnemies.push(entry);
          if (O.obsEnemies.length > 16) O.obsEnemies.shift();
        }
      }
    } catch (eSpy) {}
  }

  function handleCanvasSpyShape(ctx, rawX, rawY, radW, radH, isStroke) {
    try {
      if (!isStroke || !ctx || !ctx.canvas || ctx.canvas !== O.targetEl) return;
      var cv = ctx.canvas;
      var rMax = Math.max(radW || 0, radH || 0);
      if (rMax < 8 || rMax > 75) return;
      var sRgb = parseCssRgb(ctx.strokeStyle);
      if (!sRgb || sRgb.r < 190 || sRgb.g > 95 || sRgb.b > 95) return;

      var sx = Number(rawX) || 0, sy = Number(rawY) || 0;
      if (typeof ctx.getTransform === 'function') {
        try {
          var m = ctx.getTransform();
          if (m) {
            sx = m.a * sx + m.c * sy + m.e;
            sy = m.b * (Number(rawX) || 0) + m.d * sy + m.f;
          }
        } catch (eTr) {}
      }
      var nx = sx / cv.width;
      var ny = sy / cv.height;
      if (isFinite(nx) && isFinite(ny) && nx >= 0.04 && nx <= 0.96 && ny >= 0.16 && ny <= 0.84) {
        O.obsTargetRing = { nx: nx, ny: ny, at: Date.now() };
      }
    } catch (eShp) {}
  }

  // Chỉ cài Canvas2D hook tối giản (bỏ fillRect & fill để giảm >95% tải GPU/CPU) khi đang trong Tháp
  function installArenaCanvasSpy() {
    window.__vlmOrbitSpyCb = {
      text: handleCanvasSpyText,
      shape: handleCanvasSpyShape
    };
    window.__vlmOrbitSpyActive = true;
    if (window.__vlmOrbitCanvasSpyInstalled) return;
    try {
      if (typeof CanvasRenderingContext2D === 'undefined' || !CanvasRenderingContext2D.prototype) return;
      var proto = CanvasRenderingContext2D.prototype;
      if (!window.__vlmOrigCtx2D) {
        window.__vlmOrigCtx2D = {
          fillText: proto.fillText,
          strokeText: proto.strokeText,
          arc: proto.arc,
          ellipse: proto.ellipse,
          stroke: proto.stroke,
          beginPath: proto.beginPath
        };
      }
      var orig = window.__vlmOrigCtx2D;
      window.__vlmOrbitCanvasSpyInstalled = true;

      if (orig.beginPath) {
        proto.beginPath = function () {
          this.__vlmShape = null;
          return orig.beginPath.apply(this, arguments);
        };
      }
      if (orig.fillText) {
        proto.fillText = function (text, x, y) {
          if (window.__vlmOrbitSpyActive && window.__vlmOrbitSpyCb && window.__vlmOrbitSpyCb.text) {
            window.__vlmOrbitSpyCb.text(this, text, x, y);
          }
          return orig.fillText.apply(this, arguments);
        };
      }
      if (orig.strokeText) {
        proto.strokeText = function (text, x, y) {
          if (window.__vlmOrbitSpyActive && window.__vlmOrbitSpyCb && window.__vlmOrbitSpyCb.text) {
            window.__vlmOrbitSpyCb.text(this, text, x, y);
          }
          return orig.strokeText.apply(this, arguments);
        };
      }
      if (orig.arc) {
        proto.arc = function (x, y, r) {
          if (window.__vlmOrbitSpyActive) {
            this.__vlmShape = { x: x, y: y, rw: r || 0, rh: r || 0 };
          }
          return orig.arc.apply(this, arguments);
        };
      }
      if (orig.ellipse) {
        proto.ellipse = function (x, y, rx, ry) {
          if (window.__vlmOrbitSpyActive) {
            this.__vlmShape = { x: x, y: y, rw: rx || 0, rh: ry || 0 };
          }
          return orig.ellipse.apply(this, arguments);
        };
      }
      if (orig.stroke) {
        proto.stroke = function () {
          if (window.__vlmOrbitSpyActive && this.__vlmShape && window.__vlmOrbitSpyCb && window.__vlmOrbitSpyCb.shape) {
            var sh = this.__vlmShape;
            window.__vlmOrbitSpyCb.shape(this, sh.x, sh.y, sh.rw, sh.rh, true);
          }
          return orig.stroke.apply(this, arguments);
        };
      }
    } catch (eHook) {}
  }

  // Gỡ trả nguyên bản 100% Canvas2D prototype khi rời Tháp / chuyển chế độ (0% lag trên Xiaomi & máy yếu)
  function uninstallArenaCanvasSpy() {
    window.__vlmOrbitSpyActive = false;
    if (!window.__vlmOrbitCanvasSpyInstalled) return;
    window.__vlmOrbitCanvasSpyInstalled = false;
    try {
      var orig = window.__vlmOrigCtx2D;
      if (!orig || typeof CanvasRenderingContext2D === 'undefined' || !CanvasRenderingContext2D.prototype) return;
      var proto = CanvasRenderingContext2D.prototype;
      if (orig.fillText) proto.fillText = orig.fillText;
      if (orig.strokeText) proto.strokeText = orig.strokeText;
      if (orig.arc) proto.arc = orig.arc;
      if (orig.ellipse) proto.ellipse = orig.ellipse;
      if (orig.stroke) proto.stroke = orig.stroke;
      if (orig.beginPath) proto.beginPath = orig.beginPath;
    } catch (eUnhook) {}
  }

  function findGameAutoButton() {
    try {
      var md = document.getElementById('modal');
      var mdOpenCheck = !!(md && !md.classList.contains('hidden'));
      var directIds = ['ctrlBtn', 'autoBtn', 'bAuto', 'btnAuto', 'u20auto', 'autoAtk', 'atkAuto', 'tAuto', 'autoPlay', 'btnTuDanh', 'tuDanhBtn', 'u20Auto'];
      for (var i = 0; i < directIds.length; i++) {
        var el = document.getElementById(directIds[i]);
        if (el && (isVis(el) || el.id === 'ctrlBtn') && !el.disabled && (!md || !md.contains(el))) return el;
      }
      var attrEls = document.querySelectorAll(
        '[data-act="auto"], [data-cmd="auto"], [data-btn="auto"], [data-k="auto"], [data-auto], ' +
        '[onclick*="toggleAuto" i], [onclick*="autoAtk" i], [onclick*="tuDanh" i], [onclick*="setAuto" i]'
      );
      for (var ai = 0; ai < attrEls.length; ai++) {
        var ae = attrEls[ai];
        if (ae && isVis(ae) && !ae.disabled && (!md || !md.contains(ae)) && ae.id !== 'vlmAuto') return ae;
      }
      var btns = document.querySelectorAll('button, [role="button"], .btn, [onclick]');
      for (var bi = 0; bi < btns.length; bi++) {
        var b = btns[bi];
        if (!b || b.id === 'vlmAuto' || b.id === 'mswBtn' || !isVis(b) || b.disabled) continue;
        if (md && md.contains(b)) continue;
        if (b.closest && b.closest('#modeSw, #mswMenu, #tabs, #t-inv, #t-char, #chatLines, #u20lines, #logBox, #u20log')) continue;
        var imgEl = b.querySelector ? b.querySelector('img') : null;
        var idCls = ((b.id || '') + ' ' + (typeof b.className === 'string' ? b.className : '') + ' ' + (imgEl ? (imgEl.getAttribute('src') || '') : '')).toLowerCase();
        var raw = (b.textContent || '') + ' ' + (b.getAttribute('title') || '') + ' ' +
          (b.getAttribute('aria-label') || '') + ' ' + (b.getAttribute('data-tip') || '') + ' ' +
          (b.getAttribute('data-tooltip') || '') + ' ' + (imgEl ? ((imgEl.getAttribute('alt') || '') + ' ' + (imgEl.getAttribute('title') || '')) : '');
        var t = noAccent(raw);
        if (t.indexOf('che do') >= 0 || t.indexOf('da tau') >= 0 || t.indexOf('sat thu') >= 0 ||
            t.indexOf('hanh trang') >= 0 || t.indexOf('pho ban') >= 0 || t.indexOf('nhiem vu') >= 0 ||
            t.indexOf('leo thap') >= 0 || t.indexOf('luyen cong') >= 0 || t.indexOf('ky tran') >= 0 ||
            t.indexOf('vlm') >= 0) continue;
        if (/(?:^|[^a-z])(auto|tudanh|tuchien)(?:$|[^a-z])/.test(idCls) && idCls.indexOf('vlm') < 0) {
          return b;
        }
        if (!t || t.length > 28) continue;
        if (t === 'auto' || t.indexOf('auto ') === 0 || t.indexOf('auto:') === 0 ||
            t === 'tu danh' || t.indexOf('tu danh') === 0 || t === 'tu chien' ||
            t.indexOf('tu chien') === 0 || t.indexOf('auto danh') >= 0 ||
            t === 'bat auto' || t === 'tat auto' || t === 'dang auto') {
          return b;
        }
      }
    } catch (eAutoBtn) {}
    return null;
  }

  function autoBtnVisualSignature(btn) {
    if (!btn) return '';
    var bg = '';
    try {
      var cs = window.getComputedStyle ? window.getComputedStyle(btn) : null;
      if (cs) {
        bg = (cs.backgroundColor || '') + '|' + (cs.color || '') + '|' +
          (cs.borderColor || '') + '|' + (cs.boxShadow || '') + '|' + (cs.filter || '') + '|' + (cs.opacity || '');
      }
    } catch (eCs) {}
    var inlineStyle = (btn.getAttribute && btn.getAttribute('style')) || '';
    return String(btn.className || '') + '||' + String(inlineStyle) + '||' + noAccent(btn.textContent || '') + '||' + bg;
  }

  function detectGameAutoState(btn) {
    try {
      if (A.st && Date.now() - A.stT < 15000) {
        if (typeof A.st.auto === 'boolean') return A.st.auto ? 'on' : 'off';
        if (typeof A.st.tuDanh === 'boolean') return A.st.tuDanh ? 'on' : 'off';
        if (typeof A.st.autoAtk === 'boolean') return A.st.autoAtk ? 'on' : 'off';
      }
      if (A.info) {
        if (typeof A.info.auto === 'boolean') return A.info.auto ? 'on' : 'off';
        if (typeof A.info.tuDanh === 'boolean') return A.info.tuDanh ? 'on' : 'off';
        if (typeof A.info.autoAtk === 'boolean') return A.info.autoAtk ? 'on' : 'off';
      }
      if (!btn) return 'unknown';

      var titleNA = noAccent(btn.getAttribute ? (btn.getAttribute('title') || '') : '');
      if (btn.id === 'ctrlBtn' || titleNA.indexOf('tu dieu khien') >= 0 || titleNA.indexOf('tu dong danh') >= 0) {
        if (btn.classList && btn.classList.contains('on')) return 'on';
        if (titleNA.indexOf('tu dieu khien') >= 0 || (btn.classList && !btn.classList.contains('on'))) return 'off';
      }

      var ap = btn.getAttribute && btn.getAttribute('aria-pressed');
      if (ap === 'true') return 'on';
      if (ap === 'false') return 'off';

      var ac = btn.getAttribute && btn.getAttribute('aria-checked');
      if (ac === 'true') return 'on';
      if (ac === 'false') return 'off';

      var dataFlags = ['data-on', 'data-active', 'data-auto', 'data-state'];
      for (var di = 0; di < dataFlags.length; di++) {
        var dv = btn.getAttribute && btn.getAttribute(dataFlags[di]);
        if (dv === '1' || dv === 'true' || dv === 'on') return 'on';
        if (dv === '0' || dv === 'false' || dv === 'off') return 'off';
      }

      var t = noAccent(btn.textContent || '');
      if (/(?:^|\b)(auto\s*:?\s*(bat|on)|dang\s*auto|tu\s*danh\s*:?\s*(bat|on)|tat\s*auto)(?:\b|$)/.test(t)) return 'on';
      if (/(?:^|\b)(auto\s*:?\s*(tat|off)|tu\s*danh\s*:?\s*(tat|off)|bat\s*auto)(?:\b|$)/.test(t)) return 'off';

      var cl = btn.classList;
      if (cl) {
        if (cl.contains('on') || cl.contains('active') || cl.contains('checked') || cl.contains('enabled') ||
            cl.contains('is-on') || cl.contains('btn-on') || cl.contains('lit') || cl.contains('glow') ||
            cl.contains('selected') || cl.contains('running') || cl.contains('green') || cl.contains('emerald')) {
          return 'on';
        }
        if (cl.contains('off') || cl.contains('inactive') || cl.contains('is-off') || cl.contains('btn-off') || cl.contains('disabled')) {
          return 'off';
        }
      }

      try {
        var cs = window.getComputedStyle ? window.getComputedStyle(btn) : null;
        if (cs && cs.filter && cs.filter.indexOf('grayscale') >= 0) return 'off';
      } catch (eFilt) {}

      if (O.autoSawOn && O.autoPreMoveSig) {
        var curSig = autoBtnVisualSignature(btn);
        if (curSig && curSig !== O.autoPreMoveSig) return 'off';
      }
    } catch (eDet) {}
    return 'unknown';
  }

  function ensureGameAutoOn(afterMovePulse) {
    try {
      if (isUserControlling(2500)) return false;
      var now = Date.now();
      if (!afterMovePulse && now - O.lastAutoRestoreAt < 250) return false;
      if (afterMovePulse && now - O.lastAutoRestoreAt < 90) return false;

      var btn = findGameAutoButton();
      if (!btn) {
        var directCtrl = document.getElementById('ctrlBtn') || document.getElementById('autoBtn');
        if (directCtrl && !directCtrl.disabled && !mdOpenCheck) {
          btn = directCtrl;
        }
      }
      var state = detectGameAutoState(btn);
      if (state === 'on') {
        O.autoSawOn = true;
        if (btn) O.autoPreMoveSig = autoBtnVisualSignature(btn);
        return false;
      }

      if (btn && state === 'off') {
        O.lastAutoRestoreAt = now;
        var pauseMs1 = getOrbitAutoPauseMs();
        if (pauseMs1 > 0) O.autoPauseUntil = now + pauseMs1;
        try { btn.click(); } catch (eClk) {}
        return true;
      }

      if (afterMovePulse && btn && O.autoSawOn && O.autoPreMoveSig) {
        var sigNow = autoBtnVisualSignature(btn);
        if (sigNow && sigNow !== O.autoPreMoveSig) {
          O.lastAutoRestoreAt = now;
          var pauseMs2 = getOrbitAutoPauseMs();
          if (pauseMs2 > 0) O.autoPauseUntil = now + pauseMs2;
          try { btn.click(); } catch (eClk2) {}
          return true;
        }
      }
    } catch (eEns) {}
    return false;
  }

  function pauseOrbitMovement() {
    if (O.moveEndTimer) {
      clearTimeout(O.moveEndTimer);
      O.moveEndTimer = 0;
    }
    O.moving = false;
    O.moveStartedAt = 0;
  }

  function releaseOrbitKeys() {
    window.__vlmOrbitTowerActive = false;
    try {
      var envRel = readSmartKiteEnv();
      if (envRel) clearOwnSmartMoveTarget(envRel.INPUT);
    } catch (eRelSmart) {}
    pauseOrbitMovement();
    uninstallArenaCanvasSpy();
    O.active = false;
    O.wasInTower = false;
    O.towerEnteredAt = 0;
    O.lastFloorNum = -1;
    O.detectedFloorFromCanvas = -1;
    O.lastStageText = '';
    O.returningToCenter = false;
    O.returnStartedAt = 0;
    O.returnLockUntil = 0;
    O.noTargetSince = 0;
    O.hadTargetInFloor = false;
    O.prevMapX = 0;
    O.prevMapY = 0;
    O.stuckBeats = 0;
    O.lastTargetScreenX = 0;
    O.lastTargetScreenY = 0;
    O.lastTargetAt = 0;
    O.lastRetClickAt = 0;
    O.lastClickAt = 0;
    O.lastAt = 0;
    O.phaseStart = 0;
    O.lastBeatIdx = -1;
    O.orbitDir = 1;
    O.miniDiamond = null;
    O.miniCanvas = null;
    O.targetEl = null;
    O.obsEnemies = [];
    O.obsMiniEnemies = [];
    O.obsTargetRing = null;
    O.autoSawOn = false;
    O.autoPreMoveSig = '';
    O.autoPauseUntil = 0;
  }

  window.__vlmOrbitRelease = releaseOrbitKeys;

  function matchSkillInList(normTxt, list) {
    if (!normTxt) return null;
    var normSpace = String(normTxt).replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
    var normCompact = normSpace.replace(/\s+/g, '');
    for (var i = 0; i < list.length; i++) {
      var k = list[i].key;
      if (normSpace === k || normCompact === k.replace(/\s+/g, '')) return list[i];
    }
    for (var j = 0; j < list.length; j++) {
      var k2 = list[j].key;
      if (normSpace.indexOf(k2) >= 0 || normCompact.indexOf(k2.replace(/\s+/g, '')) >= 0) return list[j];
    }
    return null;
  }

  function findKnownSectEntry(rawSect) {
    var s = String(rawSect || '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (!s) return null;
    var na = noAccent(s);
    for (var i = 0; i < KNOWN_SECTS.length; i++) {
      if (na === KNOWN_SECTS[i].key || na.indexOf(KNOWN_SECTS[i].key) >= 0) return KNOWN_SECTS[i];
    }
    return null;
  }

  function normalizeSectLabel(rawSect) {
    var entry = findKnownSectEntry(rawSect);
    if (entry) return entry.label;
    return String(rawSect || '').replace(/\s+/g, ' ').trim();
  }

  function toVnInitials(text) {
    var s = String(text || '').replace(/\s+/g, ' ').trim();
    if (!s) return '';
    var parts = s.split(/[\s\-_]+/);
    var out = '';
    for (var i = 0; i < parts.length; i++) {
      var w = parts[i].replace(/^[^a-zA-Z\u00C0-\u1EF9]+/, '');
      if (!w) continue;
      var ch = w.charAt(0);
      if (ch === 'đ' || ch === 'Đ') {
        out += 'Đ';
      } else {
        var ascii = noAccent(ch).replace(/[^a-z0-9]/gi, '').toUpperCase();
        if (ascii) out += ascii.charAt(0);
      }
    }
    return out;
  }

  function formatSectSkillAbbr(sectName, skillName) {
    var entry = findKnownSectEntry(sectName);
    var sec = entry ? entry.abbr : toVnInitials(normalizeSectLabel(sectName));
    var skNorm = noAccent(skillName || '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
    var mSk = skNorm ? (matchSkillInList(skNorm, ORBIT_MELEE_SKILLS) || matchSkillInList(skNorm, ORBIT_RANGED_SKILLS)) : null;
    var vnSkillLabel = mSk ? mSk.label : (String(skillName || '').indexOf(' ') >= 0 ? String(skillName || '') : '');
    var sk = vnSkillLabel ? toVnInitials(vnSkillLabel) : '';
    if (sec && sk) return sec + '-' + sk;
    return sec || sk || '';
  }

  function detectSectAndMainSkill(I) {
    var now = Date.now();
    if (A._sectMeta && (now - (A._sectMeta.at || 0)) < 10000) {
      return A._sectMeta;
    }
    var inf = I || A.info || {};
    var h5c = (window.H5 && window.H5.st && window.H5.st.char) ? window.H5.st.char : null;
    var sectRaw = '';
    try {
      var srcs = [h5c, A.st, inf];
      for (var si = 0; si < srcs.length && !sectRaw; si++) {
        var sr = srcs[si];
        if (sr && typeof sr === 'object') {
          sectRaw = String(sr.phai || sr.sect || sr.monPhai || sr.tenPhai || sr.faction || '').trim();
        }
      }
      if (!sectRaw) {
        var tCharEl = document.getElementById('t-char');
        if (tCharEl) {
          var tcNA = noAccent(tCharEl.textContent || '');
          for (var ki = 0; ki < KNOWN_SECTS.length; ki++) {
            if (tcNA.indexOf(KNOWN_SECTS[ki].key) >= 0) { sectRaw = KNOWN_SECTS[ki].label; break; }
          }
        }
      }
    } catch (eS) {}
    sectRaw = normalizeSectLabel(sectRaw);

    var foundSkill = null;
    var foundStyle = '';
    var foundSource = 'none';

    // Tang 0: Chi dinh chieu thu cong cua nguoi dung (neu co)
    var cfgSkill = String((A.cfg && A.cfg.thapMainSkill) || '').trim();
    if (cfgSkill) {
      var cfgNA = noAccent(cfgSkill);
      var cm = matchSkillInList(cfgNA, ORBIT_MELEE_SKILLS);
      var cr = cm ? null : matchSkillInList(cfgNA, ORBIT_RANGED_SKILLS);
      foundSkill = cm ? cm.label : (cr ? cr.label : cfgSkill);
      foundStyle = cm ? 'melee' : (cr ? 'ranged' : '');
      foundSource = 'cfg';
      if (!sectRaw && (cm || cr)) sectRaw = (cm || cr).sect;
    }

    // Tang 1: Doc ten chieu tu API / trang thai nhan vat
    var tryApiSkills = function (src) {
      if (!src || typeof src !== 'object' || foundSkill) return;
      var fields = [src.mainSkill, src.activeSkill, src.skill, src.chieu, src.curSkill, src.curSk, src.activeSk, src.sk0];
      if (Array.isArray(src.skills)) {
        for (var i = 0; i < src.skills.length; i++) {
          var sk = src.skills[i];
          fields.push(typeof sk === 'string' ? sk : (sk && (sk.name || sk.ten || sk.id || sk.label)));
        }
      }
      for (var fi = 0; fi < fields.length; fi++) {
        var rawStr = String(fields[fi] || '').trim();
        var rawF = noAccent(rawStr);
        if (!rawF) continue;
        var mF = matchSkillInList(rawF, ORBIT_MELEE_SKILLS);
        if (mF) {
          foundSkill = mF.label;
          foundStyle = 'melee';
          foundSource = 'auto_api';
          if (!sectRaw) sectRaw = mF.sect;
          return;
        }
        var rF = matchSkillInList(rawF, ORBIT_RANGED_SKILLS);
        if (rF) {
          foundSkill = rF.label;
          foundStyle = 'ranged';
          foundSource = 'auto_api';
          if (!sectRaw) sectRaw = rF.sect;
          return;
        }
      }
    };
    tryApiSkills(h5c);
    tryApiSkills(A.st);
    tryApiSkills(inf);

    // Tang 2: Quet thanh chieu thuc tren HUD DOM (uu tien o chieu dang bat/chon)
    if (!foundSkill) {
      try {
        var nodes = document.querySelectorAll('button, [role="button"], .skill, .sk, [data-skill], [title], [aria-label]');
        var cap = Math.min(nodes.length, 260);
        var bestHit = null;
        var bestScore = -1;
        for (var i = 0; i < cap; i++) {
          var el = nodes[i];
          if (!el || !isVis(el) || el.id === 'vlmAuto' || el.id === 'mswBtn') continue;
          if (el.closest && el.closest('#modal, #chatLines, #u20lines, #logBox, #u20log, #mswMenu, #tabs, #u20bar')) continue;
          var txt = noAccent((el.textContent || '') + ' ' + (el.getAttribute('title') || '') + ' ' + (el.getAttribute('aria-label') || '') + ' ' + (el.getAttribute('data-skill') || ''));
          if (!txt || txt.length > 90) continue;
          var mD = matchSkillInList(txt, ORBIT_MELEE_SKILLS);
          var rD = mD ? null : matchSkillInList(txt, ORBIT_RANGED_SKILLS);
          var hit = mD || rD;
          if (!hit) continue;
          var cls = String(el.className || '').toLowerCase();
          var score = 100;
          if (cls.indexOf('active') >= 0 || cls.indexOf('on') >= 0 || cls.indexOf('sel') >= 0 ||
              cls.indexOf('cur') >= 0 || el.getAttribute('aria-pressed') === 'true') {
            score += 80;
          }
          if (txt.length <= 36) score += 25;
          if (score > bestScore) {
            bestScore = score;
            bestHit = { style: mD ? 'melee' : 'ranged', skill: hit.label, sect: hit.sect };
          }
        }
        if (bestHit) {
          foundSkill = bestHit.skill;
          foundStyle = bestHit.style;
          foundSource = 'auto_hud';
          if (!sectRaw) sectRaw = bestHit.sect;
        }
      } catch (eHud) {}
    }

    var meta = {
      sect: sectRaw || '',
      skill: foundSkill || '',
      style: foundStyle || '',
      source: foundSource,
      short: formatSectSkillAbbr(sectRaw, foundSkill),
      at: now
    };
    A._sectMeta = meta;
    return meta;
  }

  function autoDetectTowerCombatProfile() {
    var now = Date.now();
    if (A._autoTowerProfile && (now - (A._autoTowerProfile.at || 0)) < 20000 && A._autoTowerProfile.style) {
      return A._autoTowerProfile;
    }
    var det = detectSectAndMainSkill(A.info);
    var sectRaw = det.sect;
    var sectNA = noAccent(sectRaw);
    var found = det.style ? { style: det.style, skill: det.skill, sect: sectRaw, source: det.source } : null;

    // Tang 3: Suy luan theo Mon phai (neu game an ten chieu tren HUD)
    if (!found && sectNA) {
      if (sectNA.indexOf('thien vuong') >= 0) {
        found = { style: 'melee', skill: det.skill || '', sect: 'Thiên Vương', source: 'auto_sect' };
      } else if (sectNA.indexOf('con lon') >= 0 || sectNA.indexOf('nga mi') >= 0 || sectNA.indexOf('nga my') >= 0 ||
                 sectNA.indexOf('duong mon') >= 0 || sectNA.indexOf('cai bang') >= 0 ||
                 sectNA.indexOf('thuy yen') >= 0 || sectNA.indexOf('ngu doc') >= 0) {
        found = { style: 'ranged', skill: det.skill || '', sect: sectRaw, source: 'auto_sect' };
      } else if (sectNA.indexOf('vo dang') >= 0) {
        found = { style: (sectNA.indexOf('kiem') >= 0 ? 'melee' : 'ranged'), skill: det.skill || '', sect: sectRaw, source: 'auto_sect' };
      } else if (sectNA.indexOf('thien nhan') >= 0) {
        found = { style: (sectNA.indexOf('kich') >= 0 || sectNA.indexOf('chien') >= 0 ? 'melee' : 'ranged'), skill: det.skill || '', sect: sectRaw, source: 'auto_sect' };
      } else if (sectNA.indexOf('thieu lam') >= 0) {
        found = { style: (sectNA.indexOf('dao') >= 0 ? 'ranged' : 'melee'), skill: det.skill || '', sect: sectRaw, source: 'auto_sect' };
      }
    }

    var res = found || { style: '', skill: det.skill || '', sect: sectRaw, source: 'none' };
    res.at = now;
    A._autoTowerProfile = res;
    return res;
  }

  function resolveOrbitStyle() {
    var cfgStyle = normalizeOrbitStyleJs(A.cfg.thapNeDonStyle);
    var cleanedSkill = String(A.cfg.thapMainSkill || '').replace(/\([^)]*\)/g, ' ');
    var chosenRaw = noAccent(cleanedSkill);
    var mChosen = chosenRaw ? matchSkillInList(chosenRaw, ORBIT_MELEE_SKILLS) : null;
    var rChosen = chosenRaw ? matchSkillInList(chosenRaw, ORBIT_RANGED_SKILLS) : null;

    if (cfgStyle === 'MELEE') {
      return { style: 'melee', skill: (mChosen || rChosen) ? (mChosen || rChosen).label : '', sect: '', source: 'manual_style' };
    }
    if (cfgStyle === 'RANGED') {
      return { style: 'ranged', skill: (mChosen || rChosen) ? (mChosen || rChosen).label : '', sect: '', source: 'manual_style' };
    }

    if (mChosen) return { style: 'melee', skill: mChosen.label, sect: '', source: 'manual_skill' };
    if (rChosen) return { style: 'ranged', skill: rChosen.label, sect: '', source: 'manual_skill' };

    return autoDetectTowerCombatProfile();
  }

  function resolveTowerCombatMode(I) {
    var raw = String((A.cfg && A.cfg.thapAfterMode) || 'AUTO').toUpperCase().trim();
    if (raw === 'NORMAL' || raw === 'ORBIT' || raw === 'CORNER') return raw;
    var prof = resolveOrbitStyle();
    if (prof && prof.style === 'ranged') return 'ORBIT';
    return 'NORMAL';
  }

  function getTowerModeLabelJs(I) {
    var raw = String((A.cfg && A.cfg.thapAfterMode) || 'AUTO').toUpperCase().trim();
    var eff = resolveTowerCombatMode(I);
    if (raw === 'CORNER') return 'Ôm góc';
    if (raw === 'ORBIT') return 'Né quái';
    if (raw === 'NORMAL') return 'Đánh bình thường';
    return eff === 'ORBIT' ? 'Tự động (Né quái)' : 'Tự động (Đánh thường)';
  }

  function logTowerCombatProfileOnce() {
    try {
      var raw = String((A.cfg && A.cfg.thapAfterMode) || 'AUTO').toUpperCase().trim();
      var effMode = resolveTowerCombatMode(A.info);
      var r = resolveOrbitStyle();
      var effStyle = r.style || (effMode === 'ORBIT' ? 'ranged' : 'melee');
      var sig = raw + '|' + effMode + '|' + (r.skill || '') + '|' + (r.sect || '') + '|' + effStyle;
      if (A._lastOrbitStyleLogSig === sig) return;
      A._lastOrbitStyleLogSig = sig;
      var whoStr = r.skill ? (r.skill + (r.sect ? (' · ' + r.sect) : '')) : (r.sect ? r.sect : 'Chưa rõ chiêu');
      if (raw === 'AUTO') {
        note('[LeoThap] Tự nhận diện (' + whoStr + ' · ' + (effStyle === 'ranged' ? 'Đánh xa' : 'Đánh gần') + ') -> Khuyên dùng & chọn: ' + (effMode === 'ORBIT' ? 'Né quái' : 'Đánh bình thường'));
      } else if (effMode === 'CORNER') {
        note('[LeoThap] Chế độ Ôm góc (' + whoStr + ')');
      } else if (effMode === 'ORBIT') {
        note('[LeoThap] Né quái (' + whoStr + ' -> ' + (effStyle === 'melee' ? 'Đánh gần R90' : 'Đánh xa R400') + ')');
      }
    } catch (eLogOrb) {}
  }

  function isInTbkNow() {
    try {
      var stNow = (A.st && Date.now() - A.stT < 15000) ? A.st : null;
      if (stNow) {
        if (stNow.o && stNow.o !== 'game') return false;
        if (stNow.dead || (typeof stNow.hp === 'number' && stNow.hp <= 0)) return false;
        if (stNow.noi) {
          var noiS = noAccent(String(stNow.noi)).toLowerCase();
          if (noiS === 'phoban' || noiS === 'bosstuan' || noiS === 'thap' || noiS === 'thuyen') return false;
          if (noiS === 'tbk' || noiS === 'baokho' || noiS === 'thienbaokho' ||
              noiS.indexOf('baokho') >= 0 || noiS.indexOf('thienbao') >= 0) return true;
        }
      }
      if (A.info) {
        if (A.info.dead || A.info.dg === true) return false;
        if (A.info.tbk === true) return true;
      }

      var mBtn = document.getElementById('mswBtn');
      var mTxt = mBtn ? noAccent(mBtn.textContent || '') : '';
      if (mTxt.indexOf('pho ban') >= 0 || mTxt.indexOf('leo thap') >= 0) return false;

      var stg = document.getElementById('stageLbl');
      var stTxt = stg ? noAccent(stg.textContent || '') : '';
      if (mTxt.indexOf('thien bao') >= 0 || mTxt.indexOf('bao kho') >= 0) {
        if (stTxt.indexOf('chua di') < 0) return true;
      }
      var nonTbkMode = (mTxt.indexOf('luyen cong') >= 0 || mTxt.indexOf('nhiem vu') >= 0);
      if (!nonTbkMode && (stTxt.indexOf('thien bao') >= 0 || stTxt.indexOf('bao kho') >= 0)) {
        if (stTxt.indexOf('chua di') < 0 && stTxt.indexOf('luot') < 0 && stTxt.indexOf('phong') < 0 && !/\bcap\s*\d+/.test(stTxt) && !/\b[0-2]\s*\/\s*2\b/.test(stTxt)) {
          return true;
        }
      }
      if (!nonTbkMode) {
        var rBtns = document.querySelectorAll('button, [role="button"], .btn');
        var rCap = Math.min(rBtns.length, 140);
        for (var ri = 0; ri < rCap; ri++) {
          var rb = rBtns[ri];
          if (!rb || !isVis(rb) || rb.disabled || rb.id === 'vlmAuto' || rb.id === 'mswBtn') continue;
          if (rb.closest && rb.closest('#modal, #mswMenu, #tabs, #u20bar, #chatLines, #u20lines, #logBox, #u20log')) continue;
          var rt = cleanUiLabel(rb.textContent || '');
          if (rt === 'roi' || rt === 'bam lai de roi' || rt === 'roi thien bao kho' || rt === 'roi bao kho') {
            return true;
          }
        }
      }
    } catch (eTbkNow) {}
    return false;
  }
  function readExactTowerSnapshot() {
    var out = { today: -1, max: 1000, du: false, absFloor: -1, best: 0, fromServer: false };
    try {
      var h5 = window.H5;
      if (h5) {
        if (typeof h5.twNg === 'function') {
          var ng = h5.twNg();
          if (ng && typeof ng === 'object') {
            out.today = Math.max(0, ng.n | 0);
            out.max = (ng.max | 0) > 0 ? (ng.max | 0) : 1000;
            out.du = !!ng.du || out.today >= out.max;
            out.fromServer = true;
          }
        }
        var tw = h5.st && h5.st.tw ? h5.st.tw : null;
        if (!out.fromServer && tw && (tw.ngMax | 0) > 0) {
          out.max = tw.ngMax | 0;
          out.today = (tw.ngD === vnDay()) ? Math.max(0, Math.min(out.max, tw.ngN | 0)) : 0;
          out.du = out.today >= out.max;
          out.fromServer = true;
        }
        if (tw && (tw.best | 0) > 0) out.best = tw.best | 0;
        var runF = (h5.st && h5.st.run && h5.st.run.mode === 'tw' && (h5.st.run.f | 0) > 0) ? (h5.st.run.f | 0) : 0;
        var rF = 0;
        try {
          var gR = typeof h5.G === 'function' ? h5.G('R') : null;
          if (gR && gR.tower && (gR.tower.floor | 0) > 0) rF = gR.tower.floor | 0;
        } catch (eRf) {}
        var twFrom = (tw && (tw.from | 0) > 0) ? (tw.from | 0) : 0;
        if (runF > 0) out.absFloor = runF;
        else if (rF > 0) out.absFloor = rF;
        else if (twFrom > 0) out.absFloor = twFrom;
      }
    } catch (eTwSnap) {}
    return out;
  }

  function isTowerApiExhausted(I) {
    var snap = readExactTowerSnapshot();
    if (snap && snap.du) return true;
    if (!I || I._fallback) return false;
    if (I.thapHet === true || I.towerHet === true || I.towerDu === true) return true;
    if (typeof I.towerCon === 'number' && I.towerCon <= 0) return true;
    if (typeof I.thapCon === 'number' && I.thapCon <= 0) return true;
    if (typeof I.towerToday === 'number' && typeof I.towerMax === 'number' && I.towerMax > 0 && I.towerToday >= I.towerMax) return true;
    return false;
  }

  function isTowerDailyDoneNow(I) {
    var snap = readExactTowerSnapshot();
    if (snap && snap.fromServer) {
      if (snap.du) {
        dayAdd('thap1000Done', 1);
        return true;
      }
      if (dayGet('thap1000Done') > 0) dayClear('thap1000Done');
      return false;
    }
    if (dayGet('thap1000Done') > 0) return true;
    if (isTowerApiExhausted(I)) {
      dayAdd('thap1000Done', 1);
      return true;
    }
    return false;
  }

  function isTowerDailyDoneForRun(I) {
    if (isTowerDailyDoneNow(I)) return true;
    if (A.cool && A.cool.tower_soft_limit && Date.now() < A.cool.tower_soft_limit) return true;
    return false;
  }

  function getPostTowerStQuotaInfo(I) {
    var action = A.cfg.thapNeDon
      ? (A.cfg.onlyTowerHetAction || 'FARM')
      : ((A.cfg.afterDailyEnabled && A.cfg.thap && !A.cfg.afterDailyFarm) ? (A.cfg.afterTowerHetAction || 'FARM') : 'FARM');
    var maxUse = A.cfg.thapNeDon ? (A.cfg.onlyTowerStMax | 0) : (A.cfg.afterTowerStMax | 0);
    var used = dayGet('stThapUsed');
    var rem = (maxUse > 0) ? Math.max(0, maxUse - used) : 9999;
    return {
      enabled: (action === 'SAT_THU'),
      max: maxUse,
      used: used,
      rem: rem
    };
  }

  function isPostTowerStActiveNow(I) {
    if (!I || I._fallback) return false;
    if (!isTowerDailyDoneForRun(I)) return false;
    if (!A.cfg.thapNeDon && !(A.cfg.afterDailyEnabled && A.cfg.thap && !A.cfg.afterDailyFarm)) return false;
    var pInfo = getPostTowerStQuotaInfo(I);
    if (!pInfo.enabled || pInfo.rem <= 0) return false;
    if ((I.lvl | 0) < 20 || stXong()) return false;
    var stHetApi = !!(I.stDu || I.satDu || (typeof I.stCon === 'number' && I.stCon <= 0) || (typeof I.satCon === 'number' && I.satCon <= 0));
    if (stHetApi) return false;
    return ((I.lb | 0) > 0 || !!I.sat);
  }

  function isTower1000LimitText(rawTxt) {
    var na = noAccent(rawTxt || '').replace(/\s+/g, ' ').trim();
    if (!na) return false;
    if (/\bcon\s+[1-9]\d*\s*tang\b/.test(na)) return false;
    var ratioM = /(\d+)\s*\/\s*(\d+)\s*tang\b/.exec(na);
    if (ratioM) {
      var curT = parseInt(ratioM[1], 10);
      var maxT = parseInt(ratioM[2], 10);
      if (isFinite(curT) && isFinite(maxT) && maxT >= 100) {
        return curT >= maxT;
      }
    }
    if (na.indexOf('hom nay da du tang') >= 0 || na.indexOf('da du, 0 gio leo tiep') >= 0) return true;
    if (na.indexOf('da du 1000 tang') >= 0 || na.indexOf('da dat gioi han 1000 tang') >= 0) return true;
    if ((na.indexOf('thap') >= 0 || na.indexOf('leo thap') >= 0) &&
        (na.indexOf('het luot hom nay') >= 0 || na.indexOf('het tang hom nay') >= 0)) {
      return true;
    }
    return false;
  }

  function detectTower1000InLiveUi() {
    try {
      var snapLive = readExactTowerSnapshot();
      if (snapLive && snapLive.fromServer) return !!snapLive.du;
      var directNodes = document.querySelectorAll('.card.modec, #toast, #stageLbl');
      for (var di = 0; di < directNodes.length; di++) {
        var el = directNodes[di];
        if (!el || !isVis(el)) continue;
        if (isTower1000LimitText(el.textContent || '')) return true;
      }
      var chatNodes = document.querySelectorAll('#chatLines li, #chatLines div, #u20lines li, #u20lines div, #logBox div, #u20log div');
      var start = Math.max(0, chatNodes.length - 12);
      for (var ci = chatNodes.length - 1; ci >= start; ci--) {
        if (isTower1000LimitText(chatNodes[ci].textContent || '')) return true;
      }
    } catch (eTwLive) {}
    return false;
  }

  async function probeTowerInQuestTab(enterNow) {
    var snapSrv = readExactTowerSnapshot();
    if (snapSrv && snapSrv.fromServer) {
      if (snapSrv.du || !enterNow) {
        return {
          checked: true,
          entered: false,
          exhausted: !!snapSrv.du,
          summary: snapSrv.today + '/' + snapSrv.max + ' tang (server)'
        };
      }
    }
    var failOut = { checked: false, entered: false, exhausted: false, summary: '' };
    if (enterNow && !isAuthOrProtectedModalOpen() && !isUserControlling(2500)) {
      try {
        var mdPre = document.getElementById('modal');
        if (mdPre && !mdPre.classList.contains('hidden')) {
          await closeModalCleanly(mdPre);
        }
      } catch (eMdCl) {}
    }
    if (!await ensureHiddenModalReady()) return failOut;

    var isShown = function (el) { return isDomUsable(el); };
    var getQuestRoot = function () {
      var md = document.getElementById('modal');
      if (md && !md.classList.contains('hidden')) return document.getElementById('mBody') || md;
      var pIds = ['t-quest', 'p-quest', 'questPane', 'questTab', 'nvPane'];
      for (var pi = 0; pi < pIds.length; pi++) {
        var pe = document.getElementById(pIds[pi]);
        if (pe && isShown(pe)) return pe;
      }
      return null;
    };
    var findTowerActBtn = function (root) {
      if (!root) return null;
      var direct = root.querySelector('[data-qt="thap"], #actTabs [data-a="thap"], [data-act="thap"], [data-a="thap"]');
      if (direct && isShown(direct)) return direct;
      var els = root.querySelectorAll('button, [role="tab"], [role="button"], .tab, .qtab, li, a');
      for (var i = 0; i < Math.min(els.length, 240); i++) {
        var el = els[i];
        if (!el || !isShown(el) || el.id === 'vlmAuto' || el.id === 'mswBtn') continue;
        var lbl = cleanUiLabel(el.textContent || '');
        if (lbl === 'thap' || lbl === 'leo thap') return el;
      }
      return null;
    };

    var prevTabBtn = document.querySelector('#tabs .on, #tabs .active, #tabs [aria-selected="true"], #u20bar .on, #u20bar .active');
    var wasU20WinOpen = !!(document.body && document.body.classList && document.body.classList.contains('u20win'));
    var openedMoreBtnTw = null;
    var actBtnEl = document.getElementById('actBtn');
    var qBtn = (actBtnEl && isShown(actBtnEl) && !actBtnEl.disabled) ? actBtnEl : findGameNavButton('quest');

    lockModal(12000);
    stealthObj().enter();
    try {
      var root = getQuestRoot();
      if (!root) {
        if (!qBtn) {
          var mbTw = findMoreNavButton();
          if (mbTw) {
            openedMoreBtnTw = mbTw;
            try { mbTw.click(); } catch (eMb0) {}
            await sleep(240);
            qBtn = findGameNavButton('quest');
          }
        }
        if (!qBtn) return failOut;
        try { qBtn.click(); } catch (eQ0) { try { dispatchRealUiClick(qBtn); } catch (eQ1) {} }
        var wEnd = Date.now() + getCloudSafeDomTiming().modalOpenWaitMs;
        while (Date.now() < wEnd) {
          await sleep(120);
          root = getQuestRoot();
          if (root) {
            try { stealthObj().hideNode(root); } catch (eH) {}
            break;
          }
        }
      }
      if (!root) return failOut;

      var twTab = findTowerActBtn(root);
      if (!twTab) {
        var actSub = root.querySelector('[data-qt="act"]');
        if (actSub && isShown(actSub) && !actSub.disabled) {
          try { actSub.click(); } catch (eAct0) { try { dispatchRealUiClick(actSub); } catch (eAct1) {} }
          await sleep(220);
          root = getQuestRoot() || root;
          twTab = findTowerActBtn(root);
        }
      }
      if (twTab) {
        try { twTab.click(); } catch (eTw0) { try { dispatchRealUiClick(twTab); } catch (eTw1) {} }
        await sleep(360);
        root = getQuestRoot() || root;
      }

      var rawTxt = noAccent(root.textContent || '').replace(/\s+/g, ' ').trim();
      var gThapVao = root.querySelector('#gThapVao');
      var gThapRa = root.querySelector('#gThapRa');
      if (enterNow && gThapVao && !gThapVao.disabled) {
        try { gThapVao.click(); } catch (eGv0) { try { dispatchRealUiClick(gThapVao); } catch (eGv1) {} }
        await sleep(450);
        return { checked: true, entered: true, exhausted: false, summary: 'bam #gThapVao' };
      }
      if ((gThapVao && !gThapVao.disabled) || gThapRa) {
        return { checked: true, entered: !!gThapRa, exhausted: false, summary: 'con luot leo thap' };
      }
      var hasLimText = isTower1000LimitText(rawTxt);
      if (hasLimText) {
        return { checked: true, entered: false, exhausted: true, summary: '1000 tang/ngay' };
      }
      return failOut;
    } finally {
      var mdNow = document.getElementById('modal');
      if (mdNow && !mdNow.classList.contains('hidden')) {
        await closeModalCleanly(mdNow);
      }
      var isU20After = !!(document.body && document.body.classList && document.body.classList.contains('u20'));
      if (isU20After && !wasU20WinOpen) {
        var wx = document.getElementById('u20wx');
        if (wx) { try { wx.click(); } catch (eWx) {} }
      } else if (prevTabBtn && prevTabBtn.isConnected) {
        try { prevTabBtn.click(); } catch (ePr) {}
      }
      if (openedMoreBtnTw && openedMoreBtnTw.isConnected) {
        try { openedMoreBtnTw.click(); } catch (eMc) {}
      }
      stealthObj().leave();
      unlockModal();
    }
  }

  function isInTowerNow() {
    try {
      if (isInTbkNow()) return false;
      if (typeof isInWbNow === 'function' && isInWbNow()) return false;
      var freshApiDead = !!(A.info && !A.info._fallback && (Date.now() - (A.infoFetchedAt || 0)) < 5000);
      var h5Tw = (typeof window !== 'undefined' && window.H5) ? window.H5 : null;
      var h5TwSt = (h5Tw && h5Tw.st && typeof h5Tw.st === 'object') ? h5Tw.st : null;
      if (h5TwSt && h5TwSt.run && typeof h5TwSt.run === 'object' && h5TwSt.run.mode) {
        if (h5TwSt.run.mode !== 'tw') return false;
        if (A.info && A.info.dead) return false;
        if (A.st && Date.now() - A.stT < 15000 && !freshApiDead && (A.st.dead || (typeof A.st.hp === 'number' && A.st.hp <= 0))) return false;
        return true;
      }
      if (A.info && !A.info._fallback) {
        if (A.info.dead || A.info.sat || A.info.dg) return false;
        if (A.info.tower === true) return true;
      }
      if (A.st && Date.now() - A.stT < 15000) {
        if (A.st.o && A.st.o !== 'game') return false;
        if (!freshApiDead && (A.st.dead || (typeof A.st.hp === 'number' && A.st.hp <= 0))) return false;
        if (A.st.noi) {
          var noiS = noAccent(String(A.st.noi)).toLowerCase();
          if (noiS === 'thap' || (noiS.indexOf('thap') >= 0 && noiS.indexOf('baokho') < 0)) return true;
          if (noiS === 'satthu' || noiS === 'phoban' || noiS === 'thuyen' || noiS === 'bosstuan') return false;
        }
      }
      if (A.info && (A.info.dead || A.info.sat || A.info.dg)) return false;
      if (readDomModeFallback() === 'tower') {
        var stg = document.getElementById('stageLbl');
        var stTxt = stg ? noAccent(stg.textContent || '') : '';
        if (stTxt.indexOf('chua di') >= 0) return false;
        var apiSaysNotTower = !!(A.info && !A.info._fallback && A.info.tower === false);
        var stSaysNotTower = !!(A.st && Date.now() - A.stT < 15000 && A.st.noi && noAccent(String(A.st.noi)).toLowerCase().indexOf('thap') < 0);
        if (!apiSaysNotTower && !stSaysNotTower && (stTxt.indexOf('tang') >= 0 || stTxt.indexOf('thap') >= 0 || (A.info && A.info.tower === true))) {
          return true;
        }
      }
    } catch (e) {}
    return false;
  }

  function isTowerOrbitEnabled() {
    if (!A.cfg.on) return false;
    var effMode = (typeof resolveTowerCombatMode === 'function') ? resolveTowerCombatMode(A.info) : 'NORMAL';
    if (effMode !== 'ORBIT' && effMode !== 'CORNER') return false;
    if (isTowerDailyDoneForRun(A.info)) return false;
    if (A.cfg.thapNeDon) return true;
    return !!(A.cfg.afterDailyEnabled && A.cfg.thap && !A.cfg.afterDailyFarm);
  }
  function isOrbitEligible() {
    if (!isTowerOrbitEnabled()) return false;
    if (isUserControlling(3500)) return false;
    try {
      var ae = document.activeElement;
      if (ae) {
        var tg = (ae.tagName || '').toUpperCase();
        if (tg === 'INPUT' || tg === 'TEXTAREA' || tg === 'SELECT') return false;
      }
      if (isModalLocked() || document.documentElement.classList.contains('__vlm-stealth')) return false;
      if (isAuthOrProtectedModalOpen()) return false;
      var md = document.getElementById('modal');
      if (md && !md.classList.contains('hidden')) return false;
      var popIds = ['mswMenu', 'cfModal', 'confirmModal', 'cModal', 'itemModal', 'detailModal'];
      for (var pi = 0; pi < popIds.length; pi++) {
        var pe = document.getElementById(popIds[pi]);
        if (pe && !pe.classList.contains('hidden') && isVis(pe)) return false;
      }
    } catch (e) { return false; }
    return !isInTbkNow() && isInTowerNow();
  }

  function findPrimaryGameCanvas() {
    var best = null;
    var bestArea = 0;
    try {
      var canvases = document.querySelectorAll('canvas');
      for (var i = 0; i < canvases.length; i++) {
        var c = canvases[i];
        if (!isVis(c)) continue;
        if (c.closest && c.closest('#modal, #minimap, .minimap')) continue;
        if (isMinimapCanvasEl(c)) continue;
        var rect = c.getBoundingClientRect ? c.getBoundingClientRect() : null;
        if (!rect || rect.width < 120 || rect.height < 120) continue;
        var area = rect.width * rect.height;
        if (area > bestArea) {
          bestArea = area;
          best = { canvas: c, rect: rect };
        }
      }
    } catch (e) {}
    return best;
  }

  // Công thức elip mặt đất isometric đồng nhất cho Đánh gần (R=90) và Đánh xa (R=400), hỗ trợ 3 mức tốc độ né quái (NORMAL / FAST / TURBO)
  function computeOrbitParams(style, stageRect) {
    var minDim = stageRect ? Math.min(stageRect.width, stageRect.height) : 360;
    var isMelee = (style === 'melee');
    var spd = getOrbitSpeedKey();
    var rx = isMelee
      ? Math.max(54, Math.min(76, minDim * 0.165))   // R=90: ôm sát ngay ngoài hitbox thân quái
      : Math.max(125, Math.min(185, minDim * 0.38)); // R=400: giữ tầm xa rộng quanh mục tiêu
    if (spd === 'TURBO') {
      return {
        speed: 'TURBO',
        speedLabel: 'Siêu nhanh',
        isMelee: isMelee,
        worldRadius: isMelee ? 90 : 400,
        stepsPerCircle: isMelee ? 8 : 12,
        stepRad: isMelee ? (Math.PI * 0.24) : (Math.PI * 0.17),
        rx: rx,
        ry: rx * (isMelee ? 0.74 : 0.78),
        minStridePx: isMelee ? 70 : 85,
        maxStridePx: isMelee ? 165 : Math.max(165, Math.min(250, minDim * 0.56)),
        cycleMs: isMelee ? 175 : 200,
        retClickMs: 85,
        orbitPollMs: 50,
        autoRestoreDelayMs: 45
      };
    }
    if (spd === 'FAST') {
      return {
        speed: 'FAST',
        speedLabel: 'Nhanh',
        isMelee: isMelee,
        worldRadius: isMelee ? 90 : 400,
        stepsPerCircle: isMelee ? 10 : 14,
        stepRad: isMelee ? (Math.PI * 0.20) : (Math.PI * 0.14),
        rx: rx,
        ry: rx * (isMelee ? 0.74 : 0.78),
        minStridePx: isMelee ? 58 : 68,
        maxStridePx: isMelee ? 135 : Math.max(135, Math.min(210, minDim * 0.48)),
        cycleMs: isMelee ? 260 : 300,
        retClickMs: 110,
        orbitPollMs: 60,
        autoRestoreDelayMs: 55
      };
    }
    return {
      speed: 'NORMAL',
      speedLabel: 'Vừa',
      isMelee: isMelee,
      worldRadius: isMelee ? 90 : 400,
      stepsPerCircle: isMelee ? 12 : 18,
      stepRad: isMelee ? (Math.PI / 6) : (Math.PI / 9), // 30° (12 nhịp) vs 20° (18 nhịp)
      rx: rx,
      ry: rx * (isMelee ? 0.74 : 0.78),
      minStridePx: isMelee ? 42 : 48,
      maxStridePx: isMelee ? 95 : Math.max(95, Math.min(155, minDim * 0.36)),
      cycleMs: isMelee ? 480 : 500,
      retClickMs: 170,
      orbitPollMs: 90,
      autoRestoreDelayMs: 80
    };
  }

  function pushOutOfEnemyHitbox(gx, gy, tx, ty) {
    // Đẩy điểm click ra khỏi hộp thân/đầu quái (rộng ±28px, cao 6..56px trên chân quái) để 100% click chạm nền đất
    if (Math.abs(gx - tx) < 28 && (ty - gy) > 6 && (ty - gy) < 56) {
      var side = (gx >= tx) ? 1 : -1;
      return { x: tx + side * 36, y: gy };
    }
    return { x: gx, y: gy };
  }

  function readCurrentTowerFloor() {
    try {
      var snap = readExactTowerSnapshot();
      if (snap && snap.absFloor > 0) return snap.absFloor;
      var inTw = (typeof isInTowerNow === 'function') ? !!isInTowerNow() : false;
      if (inTw && A.st && Date.now() - A.stT < 15000) {
        var sf = Number(A.st.thapFloor || A.st.floor || A.st.tang || -1);
        if (isFinite(sf) && sf > 0) return sf;
      }
      if (inTw && A.info) {
        var inf = Number(A.info.thapFloor || A.info.floor || A.info.tang || -1);
        if (isFinite(inf) && inf > 0) return inf;
      }
      var stg = document.getElementById('stageLbl');
      if (inTw && stg) {
        var stgNa = noAccent(stg.textContent || '');
        var m = /(?:thap|tang)\D*(\d+)/.exec(stgNa);
        if (m) {
          var nf = Number(m[1]);
          if (isFinite(nf) && nf > 0) return nf;
        }
      }
      if (inTw && O.detectedFloorFromCanvas > 0) return O.detectedFloorFromCanvas;
    } catch (eFl) {}
    return -1;
  }

  // Đọc vị trí thật của nhân vật chuẩn hóa theo tâm thật hình thoi (ndx, ndy trong -1..+1; (0,0) = đúng tâm map)
  function readTrueMapPosition(now) {
    var rObj = h5Get('R');
    var hObj = h5Get('H');
    if (rObj && typeof rObj.x === 'number' && typeof rObj.y === 'number' && hObj && typeof hObj.w === 'number' && typeof hObj.h === 'number' && hObj.w > 0 && hObj.h > 0) {
      return {
        hasMapPos: true,
        ndx: (rObj.x - hObj.w * 0.5) / (hObj.w * 0.5),
        ndy: (rObj.y - hObj.h * 0.5) / (hObj.h * 0.5),
        source: 'h5g_direct'
      };
    }
    var srcs = [];
    if (A.st && now - A.stT < 15000) srcs.push(A.st);
    if (A.info) srcs.push(A.info);
    for (var i = 0; i < srcs.length; i++) {
      var s = srcs[i];
      if (!s || typeof s !== 'object') continue;
      var px = typeof s.x === 'number' ? s.x : (typeof s.px === 'number' ? s.px : null);
      var py = typeof s.y === 'number' ? s.y : (typeof s.py === 'number' ? s.py : null);
      var mw = typeof s.mapW === 'number' ? s.mapW : (typeof s.w === 'number' ? s.w : null);
      var mh = typeof s.mapH === 'number' ? s.mapH : (typeof s.h === 'number' ? s.h : null);
      if (px !== null && py !== null && mw && mh && mw > 0 && mh > 0) {
        var mapCx = typeof s.mapCx === 'number' ? s.mapCx : (mw * 0.5);
        var mapCy = typeof s.mapCy === 'number' ? s.mapCy : (mh * 0.5);
        return {
          hasMapPos: true,
          ndx: (px - mapCx) / (mw * 0.5),
          ndy: (py - mapCy) / (mh * 0.5),
          source: 'state'
        };
      }
    }

    if (O.obsMiniPlayer && now - O.obsMiniPlayer.at < 2500 && typeof O.obsMiniPlayer.ndx === 'number') {
      return {
        hasMapPos: true,
        ndx: O.obsMiniPlayer.ndx,
        ndy: O.obsMiniPlayer.ndy,
        source: 'minimap'
      };
    }

    return { hasMapPos: false, ndx: 0, ndy: 0, source: 'none' };
  }

  // Tính tọa độ CHÂN nhân vật (px, py) và CHÂN mục tiêu đang chọn (tx, ty) theo CSS pixel màn hình
  function resolveScreenEntities(now, stage) {
    var r = stage.rect;
    var isPortrait = r.height > r.width;
    var nameToFeetPx = Math.min(56, Math.max(36, Math.min(r.width, r.height) * 0.135));

    // 1. Vị trí CHÂN nhân vật
    var px = r.left + r.width * 0.50;
    var py = r.top + r.height * (isPortrait ? 0.495 : 0.50);
    if (O.obsPlayer && now - O.obsPlayer.at < 900) {
      var estPx = r.left + O.obsPlayer.nx * r.width;
      var estPy = r.top + O.obsPlayer.ny * r.height + nameToFeetPx;
      if (estPx > r.left + r.width * 0.12 && estPx < r.left + r.width * 0.88 &&
          estPy > r.top + r.height * 0.22 && estPy < r.top + r.height * 0.82) {
        px = estPx;
        py = estPy;
      }
    }

    // 0. Ưu tiên cao nhất: Đọc trực tiếp tọa độ H5.G('R'/'H'/'CAM') (0 hook Canvas, nhẹ 100%)
    var rUnit = h5Get('R');
    var hWorld = h5Get('H');
    if (rUnit && typeof rUnit.x === 'number' && typeof rUnit.y === 'number' && hWorld) {
      var cam = h5Get('CAM');
      var zoom = (cam && typeof cam.zoom === 'number' && cam.zoom > 0) ? cam.zoom : 1;
      var lists = [];
      if (Array.isArray(hWorld.mobs)) lists.push(hWorld.mobs);
      if (Array.isArray(hWorld.enemies)) lists.push(hWorld.enemies);
      if (Array.isArray(hWorld.units)) lists.push(hWorld.units);
      if (Array.isArray(hWorld.list)) lists.push(hWorld.list);
      var bestH5Mob = null;
      var bestH5Dist = 1e9;
      if (rUnit.target && typeof rUnit.target.x === 'number' && typeof rUnit.target.y === 'number' && !(rUnit.target.dead) && !(rUnit.target.deadT > 0) && (rUnit.target.hp === undefined || rUnit.target.hp > 0)) {
        bestH5Mob = rUnit.target;
      } else {
        for (var li = 0; li < lists.length; li++) {
          var arr = lists[li];
          for (var ui = 0; ui < arr.length; ui++) {
            var u = arr[ui];
            if (!u || u === rUnit || u.dead || (u.deadT > 0) || (typeof u.hp === 'number' && u.hp <= 0)) continue;
            if (typeof u.x !== 'number' || typeof u.y !== 'number') continue;
            if (u.kind && u.kind !== 'mob' && u.kind !== 'boss' && u.kind !== 'enemy') continue;
            if (!u.kind && !u.isMob && !u.monster && u.acc) continue;
            var dMob = Math.hypot(u.x - rUnit.x, u.y - rUnit.y);
            if (dMob < bestH5Dist) {
              bestH5Dist = dMob;
              bestH5Mob = u;
            }
          }
        }
      }
      if (bestH5Mob) {
        return {
          px: px, py: py,
          hasTarget: true,
          tx: px + (bestH5Mob.x - rUnit.x) * zoom,
          ty: py + (bestH5Mob.y - rUnit.y) * zoom,
          targetSource: 'h5g_direct'
        };
      }
      // Nếu đọc được H5.G nhưng bản đồ hiện không có quái sống -> trả về ngay nếu chắc chắn danh sách trống
      if (lists.length > 0 && !(rUnit.deadT > 0)) {
        return {
          px: px, py: py,
          hasTarget: false,
          tx: px, ty: py,
          targetSource: 'h5g_empty'
        };
      }
    }

    // 2. Ưu tiên #1: Vòng tròn đỏ dưới chân mục tiêu ĐANG CHỌN
    if (O.obsTargetRing && now - O.obsTargetRing.at < 380) {
      var rx = r.left + O.obsTargetRing.nx * r.width;
      var ry = r.top + O.obsTargetRing.ny * r.height;
      return {
        px: px, py: py,
        hasTarget: true,
        tx: rx, ty: ry,
        targetSource: 'red_ring'
      };
    }

    // 3. Ưu tiên #2: Tên quái hiển thị trên canvas chính (tươi 360ms để nhận biết hết quái cực nhanh)
    var freshEnemies = [];
    for (var i = 0; i < O.obsEnemies.length; i++) {
      var e = O.obsEnemies[i];
      if (now - e.at < 360) freshEnemies.push(e);
    }
    O.obsEnemies = freshEnemies;

    if (freshEnemies.length > 0) {
      var best = null;
      var bestScore = 1e9;
      var hasPrev = (O.lastTargetAt > 0 && now - O.lastTargetAt < 900);
      for (var j = 0; j < freshEnemies.length; j++) {
        var fe = freshEnemies[j];
        var ex = r.left + fe.nx * r.width;
        var ey = r.top + fe.ny * r.height + nameToFeetPx;
        var dPlayer = Math.hypot(ex - px, ey - py);
        var dPrev = hasPrev ? Math.hypot(ex - O.lastTargetScreenX, ey - O.lastTargetScreenY) : dPlayer;
        var score = hasPrev ? (dPrev * 0.65 + dPlayer * 0.35) : dPlayer;
        if (score < bestScore) {
          bestScore = score;
          best = { tx: ex, ty: ey };
        }
      }
      if (best) {
        return {
          px: px, py: py,
          hasTarget: true,
          tx: best.tx, ty: best.ty,
          targetSource: 'canvas_name'
        };
      }
    }

    // 4. Ưu tiên #3: Chấm đỏ quái gần nhất trên Minimap
    var freshMiniE = [];
    for (var k = 0; k < O.obsMiniEnemies.length; k++) {
      if (now - O.obsMiniEnemies[k].at < 450) freshMiniE.push(O.obsMiniEnemies[k]);
    }
    O.obsMiniEnemies = freshMiniE;
    if (O.obsMiniPlayer && now - O.obsMiniPlayer.at < 1500 && freshMiniE.length > 0) {
      var bestM = null, bestMD = 1e9;
      for (var m = 0; m < freshMiniE.length; m++) {
        var mdx = freshMiniE[m].nx - O.obsMiniPlayer.nx;
        var mdy = freshMiniE[m].ny - O.obsMiniPlayer.ny;
        var md = Math.hypot(mdx, mdy);
        if (md > 0.004 && md < bestMD) {
          bestMD = md;
          bestM = { dx: mdx, dy: mdy };
        }
      }
      if (bestM) {
        var scalePx = Math.min(r.width, r.height) * 2.2;
        return {
          px: px, py: py,
          hasTarget: true,
          tx: px + bestM.dx * scalePx,
          ty: py + bestM.dy * scalePx,
          targetSource: 'minimap_dot'
        };
      }
    }

    return {
      px: px, py: py,
      hasTarget: false,
      tx: px, ty: py,
      targetSource: 'none'
    };
  }

  function dispatchOrbitPointer(target, type, x, y) {
    try {
      var pEv = (typeof PointerEvent === 'function')
        ? new PointerEvent(type, {
            clientX: x,
            clientY: y,
            bubbles: true,
            cancelable: true,
            button: 0,
            buttons: type === 'pointerup' || type === 'mouseup' ? 0 : 1,
            pointerId: 1,
            pointerType: 'mouse',
            isPrimary: true
          })
        : null;
      if (pEv && type.indexOf('pointer') === 0) {
        target.dispatchEvent(pEv);
        return;
      }
      var mEv = new MouseEvent(type, {
        clientX: x,
        clientY: y,
        bubbles: true,
        cancelable: true,
        button: 0,
        buttons: type === 'mouseup' ? 0 : 1
      });
      target.dispatchEvent(mEv);
    } catch (e) {}
  }

  // Click chuột trái trực tiếp tại tọa độ màn hình (rawX, rawY), tự kẹp vào vùng sàn đấu an toàn không đè HUD
  function clickScreenPoint(stage, rawX, rawY) {
    if (!stage || !stage.canvas || !stage.rect) return false;
    var r = stage.rect;
    var isPortrait = r.height > r.width;
    var minX = r.left + r.width * 0.14;
    var maxX = r.left + r.width * (isPortrait ? 0.86 : 0.82);
    var minY = r.top + r.height * (isPortrait ? 0.27 : 0.18);
    var maxY = r.top + r.height * (isPortrait ? 0.79 : 0.79);
    var cx = Math.max(minX, Math.min(maxX, rawX));
    var cy = Math.max(minY, Math.min(maxY, rawY));

    try {
      dispatchOrbitPointer(stage.canvas, 'pointerdown', cx, cy);
      dispatchOrbitPointer(stage.canvas, 'mousedown', cx, cy);
      setTimeout(function () {
        try {
          dispatchOrbitPointer(stage.canvas, 'pointerup', cx, cy);
          dispatchOrbitPointer(stage.canvas, 'mouseup', cx, cy);
          var cEv = new MouseEvent('click', {
            clientX: cx,
            clientY: cy,
            bubbles: true,
            cancelable: true,
            button: 0,
            buttons: 0
          });
          stage.canvas.dispatchEvent(cEv);
        } catch (eUp) {}
      }, 28);
      return true;
    } catch (eClk) {
      return false;
    }
  }

  // CÔNG THỨC XOAY VÒNG TRÒN ĐỒNG NHẤT (vlmauto-29):
  // - Đánh gần (R=90): tiến pha góc liên tục (không bị loạn atan2 khi sát quái) + đẩy ra ngoài hitbox thân quái
  // - Đánh xa (R=400): giữ vành tròn rộng quanh mục tiêu, lượn ngang khi quái áp sát
  // - Cả hai đều dự đoán arenaDangerScore trên hình thoi thật để tránh tuyệt đối 4 cạnh và 4 góc
  function computeNextCircularClick(ent, mapPos, params) {
    var px = ent.px, py = ent.py;
    var dx = px - ent.tx;
    var dy = py - ent.ty;
    var dist = Math.hypot(dx, dy);
    var curDanger = mapPos.hasMapPos ? arenaDangerScore(mapPos.ndx, mapPos.ndy) : 0;

    // Chọn góc gốc ổn định:
    // - Nếu đang ở xa vành tròn (dist > rx * 1.25) -> bám theo góc thực tế để kéo mượt về đúng vành tròn
    // - Nếu đang bám sát vành tròn (đặc biệt là Đánh gần R=90) -> dùng pha liên tục O.theta để xoay tròn đều không giật
    var useContinuousTheta = (params.isMelee && dist <= params.rx * 1.35) || (dist <= 16);
    var baseAng = useContinuousTheta ? O.theta : Math.atan2(dy / 0.76, dx);

    var stepAng = params.stepRad;
    if (!params.isMelee) {
      if (dist < params.rx * 0.78) stepAng = Math.max(params.stepRad, Math.PI * 0.22); // ~40° lượn ngang mở tầm xa
      else if (dist > params.rx * 1.28) stepAng = params.stepRad * 0.55;
    } else if (dist > params.rx * 1.35) {
      stepAng = params.stepRad * 0.50; // Áp sát nhanh về đúng bán kính 90
    }

    var evalStep = function (gx, gy, ang, dir) {
      if (params.isMelee) {
        var safePt = pushOutOfEnemyHitbox(gx, gy, ent.tx, ent.ty);
        gx = safePt.x;
        gy = safePt.y;
      }
      var mvx = gx - px;
      var mvy = gy - py;
      var mvLen = Math.hypot(mvx, mvy);
      if (mvLen < params.minStridePx) {
        if (mvLen < 4) {
          var tangAng = baseAng + dir * (Math.PI * 0.5);
          mvx = Math.cos(tangAng) * params.minStridePx;
          mvy = Math.sin(tangAng) * params.minStridePx * 0.76;
        } else {
          var sUp = params.minStridePx / mvLen;
          mvx *= sUp;
          mvy *= sUp;
        }
        mvLen = Math.hypot(mvx, mvy) || params.minStridePx;
      } else if (mvLen > params.maxStridePx) {
        mvx = (mvx / mvLen) * params.maxStridePx;
        mvy = (mvy / mvLen) * params.maxStridePx;
        mvLen = params.maxStridePx;
      }

      var ux = mvx / (mvLen || 1);
      var uy = mvy / (mvLen || 1);
      var predDanger = 0;
      if (mapPos.hasMapPos) {
        // Dự đoán dịch chuyển trong hệ tọa độ hình thoi chuẩn hóa (-1..+1)
        predDanger = arenaDangerScore(mapPos.ndx + ux * 0.16, mapPos.ndy + uy * 0.16);
      }
      return { x: px + mvx, y: py + mvy, ang: ang, predDanger: predDanger, dir: dir };
    };

    var calcOrbitCandidate = function (dir) {
      var nextAng = baseAng + dir * stepAng;
      var gx = ent.tx + params.rx * Math.cos(nextAng);
      var gy = ent.ty + params.ry * Math.sin(nextAng);
      return evalStep(gx, gy, nextAng, dir);
    };

    var primary = calcOrbitCandidate(O.orbitDir);
    if (!mapPos.hasMapPos || primary.predDanger < 0.85) {
      O.theta = primary.ang;
      return { x: primary.x, y: primary.y, mustReturnCenter: false };
    }

    // Chiều hiện tại sắp chạm 4 cạnh hoặc 4 góc -> đảo chiều xoay ngược lại
    var flipped = calcOrbitCandidate(-O.orbitDir);
    if (flipped.predDanger < 0.85 || (flipped.predDanger < primary.predDanger - 0.05 && flipped.predDanger < 0.94)) {
      O.orbitDir = -O.orbitDir;
      O.theta = flipped.ang;
      return { x: flipped.x, y: flipped.y, mustReturnCenter: false };
    }

    // Cả 2 chiều đều chạm vùng cấm -> lượn mạnh hướng về tâm bản đồ hoặc bật hẳn chế độ về tâm
    var safer = (flipped.predDanger < primary.predDanger) ? flipped : primary;
    var toCx = -mapPos.ndx * 1.45;
    var toCy = -mapPos.ndy;
    var cLen = Math.hypot(toCx, toCy) || 1;
    var blended = evalStep(
      px + (safer.x - px) * 0.35 + (toCx / cLen) * params.maxStridePx * 0.65,
      py + (safer.y - py) * 0.35 + (toCy / cLen) * params.maxStridePx * 0.65,
      safer.ang,
      safer.dir
    );
    if (blended.predDanger < curDanger - 0.03 && blended.predDanger < 0.92) {
      O.orbitDir = safer.dir;
      O.theta = blended.ang;
      return { x: blended.x, y: blended.y, mustReturnCenter: false };
    }

    return { x: px, y: py, mustReturnCenter: true };
  }

  function startReturnToCenter(now, lockMs) {
    O.returningToCenter = true;
    O.returnStartedAt = now;
    if (lockMs && lockMs > 0) {
      O.returnLockUntil = Math.max(O.returnLockUntil || 0, now + lockMs);
    }
    O.stuckBeats = 0;
  }

  // === Smart World-Space Tower Kite (học từ PC ĐSTK __vlmTowerKiteStep) ===
  function readSmartKiteEnv() {
    try {
      var rObj = (typeof R !== 'undefined' && R && typeof R === 'object') ? R : h5Get('R');
      var hObj = (typeof H !== 'undefined' && H && typeof H === 'object') ? H : h5Get('H');
      var obsObj = (typeof OBS !== 'undefined' && OBS && typeof OBS === 'object') ? OBS : h5Get('OBS');
      var inpObj = (typeof INPUT !== 'undefined' && INPUT && typeof INPUT === 'object') ? INPUT : h5Get('INPUT');
      if (!rObj || !hObj || !inpObj) return null;
      var obsWalkFn = (typeof obsWalk === 'function') ? obsWalk : h5Get('obsWalk');
      var jxdEFn = (typeof jxdE === 'function') ? jxdE : h5Get('jxdE');
      var jxKVal = (typeof JX_K === 'number' && JX_K > 0) ? JX_K : (Number(h5Get('JX_K')) || 1);
      var distIso = (typeof jxdEFn === 'function')
        ? jxdEFn
        : function (a, b) { return Math.hypot((b.x || 0) - (a.x || 0), ((b.y || 0) - (a.y || 0)) * 2) / jxKVal; };
      return {
        R: rObj,
        H: hObj,
        OBS: obsObj || null,
        INPUT: inpObj,
        obsWalk: typeof obsWalkFn === 'function' ? obsWalkFn : null,
        jxdE: distIso,
        JX_K: jxKVal
      };
    } catch (eEnv) {
      return null;
    }
  }

  function clearOwnSmartMoveTarget(inp) {
    if (inp && inp.__vlmAutoTarget) {
      inp.target = null;
      inp.tmp = false;
      inp.__vlmAutoTarget = false;
    }
  }

  function setOwnSmartMoveTarget(inp, x, y) {
    if (!inp) return;
    inp.target = { x: Math.round(x), y: Math.round(y) };
    inp.tmp = true;
    inp.__vlmAutoTarget = true;
  }

  function getSmartTowerArena(rObj, obsObj, jxKVal) {
    var g = obsObj && obsObj.g ? obsObj.g : null;
    var key = (obsObj && obsObj.key) || (g ? (g.gw + 'x' + g.gh) : 'default');
    if (rObj.__vlmArenaCache && rObj.__vlmArenaCache.key === key) {
      return rObj.__vlmArenaCache;
    }
    var cx = null;
    var cy = null;
    var wallIsoR = 900;
    if (g && g.ok && g.gw > 0 && g.gh > 0) {
      var sumX = 0;
      var sumY = 0;
      var cnt = 0;
      for (var r = 0; r < g.gh; r++) {
        var rowOff = r * g.gw;
        var y = (r + 0.5) * g.ch;
        for (var c = 0; c < g.gw; c++) {
          if (g.ok[rowOff + c] !== 1) continue;
          sumX += (c + 0.5) * g.cw;
          sumY += y;
          cnt++;
        }
      }
      if (cnt > 0) {
        cx = sumX / cnt;
        cy = sumY / cnt;
        var minWallIso = Infinity;
        for (var r2 = 0; r2 < g.gh; r2++) {
          var rowOff2 = r2 * g.gw;
          var y2 = (r2 + 0.5) * g.ch;
          for (var c2 = 0; c2 < g.gw; c2++) {
            if (g.ok[rowOff2 + c2] === 1) continue;
            var x2 = (c2 + 0.5) * g.cw;
            var dIso = Math.hypot(x2 - cx, (y2 - cy) * 2) / (jxKVal || 1);
            if (dIso < minWallIso) minWallIso = dIso;
          }
        }
        if (isFinite(minWallIso) && minWallIso > 120) wallIsoR = minWallIso;
      }
    }
    if (cx === null || cy === null) {
      cx = 1536;
      cy = 1536;
    }
    var arena = { key: key, cx: cx, cy: cy, wallIsoR: wallIsoR };
    rObj.__vlmArenaCache = arena;
    return arena;
  }

  function getSmartTowerCorners(rObj, obsObj, obsWalkFn) {
    var g = obsObj && obsObj.g ? obsObj.g : null;
    var key = (obsObj && obsObj.key) || (g ? (g.gw + 'x' + g.gh) : 'default');
    if (rObj.__vlmCornerCache && rObj.__vlmCornerCache.key === key && rObj.__vlmCornerCache.corners.length === 4) {
      return rObj.__vlmCornerCache.corners;
    }
    var canPlace = function (x, y) {
      if (!obsWalkFn) return true;
      return obsWalkFn(x, y) && obsWalkFn(x + 14, y) && obsWalkFn(x - 14, y) && obsWalkFn(x, y + 8) && obsWalkFn(x, y - 8);
    };
    var corners = [];
    if (g && g.ok && g.gw > 0 && g.gh > 0) {
      var sumX = 0, sumY = 0, cnt = 0;
      var minY = 1e9, maxY = -1, minX = 1e9, maxX = -1;
      var minSum = 1e9, maxSum = -1e9, minDiff = 1e9, maxDiff = -1e9;
      var ptT = null, ptB = null, ptL = null, ptR = null;
      var ptTL = null, ptTR = null, ptBL = null, ptBR = null;
      for (var r = 0; r < g.gh; r++) {
        var rowOff = r * g.gw;
        var y = (r + 0.5) * g.ch;
        for (var c = 0; c < g.gw; c++) {
          if (g.ok[rowOff + c] !== 1) continue;
          var x = (c + 0.5) * g.cw;
          sumX += x; sumY += y; cnt++;
          if (y < minY) { minY = y; ptT = { x: x, y: y }; }
          if (y > maxY) { maxY = y; ptB = { x: x, y: y }; }
          if (x < minX) { minX = x; ptL = { x: x, y: y }; }
          if (x > maxX) { maxX = x; ptR = { x: x, y: y }; }
          if (x + y < minSum) { minSum = x + y; ptTL = { x: x, y: y }; }
          if (x + y > maxSum) { maxSum = x + y; ptBR = { x: x, y: y }; }
          if (x - y < minDiff) { minDiff = x - y; ptBL = { x: x, y: y }; }
          if (x - y > maxDiff) { maxDiff = x - y; ptTR = { x: x, y: y }; }
        }
      }
      if (cnt > 0) {
        var cx = sumX / cnt;
        var cy = sumY / cnt;
        var isDiamond = !!(ptT && ptB && ptL && ptR &&
          Math.hypot(ptT.x - ptL.x, ptT.y - ptL.y) >= 200 &&
          Math.hypot(ptB.x - ptR.x, ptB.y - ptR.y) >= 200 &&
          Math.hypot(ptT.x - ptR.x, ptT.y - ptR.y) >= 200);
        var rawPts = isDiamond ? [ptT, ptR, ptB, ptL] : [ptTL, ptTR, ptBR, ptBL];
        for (var pi = 0; pi < rawPts.length; pi++) {
          var p = rawPts[pi];
          if (!p) continue;
          var dx = cx - p.x;
          var dy = cy - p.y;
          var len = Math.hypot(dx, dy) || 1;
          var ux = dx / len;
          var uy = dy / len;
          var placed = null;
          var steps = [20, 32, 48, 64, 80];
          for (var si = 0; si < steps.length; si++) {
            var tx = p.x + ux * steps[si];
            var ty = p.y + uy * steps[si];
            if (canPlace(tx, ty)) {
              placed = { x: Math.round(tx), y: Math.round(ty) };
              break;
            }
          }
          corners.push(placed || { x: Math.round(p.x + ux * 32), y: Math.round(p.y + uy * 32) });
        }
      }
    }
    if (corners.length < 4) {
      corners = [
        { x: 1536, y: 800 },
        { x: 2272, y: 1536 },
        { x: 1536, y: 2272 },
        { x: 800, y: 1536 }
      ];
    }
    rObj.__vlmCornerCache = { key: key, corners: corners };
    return corners;
  }

  function isSafeSmartTowerPos(x, y, arena, obsWalkFn, jxdEFn) {
    if (jxdEFn({ x: x, y: y }, { x: arena.cx, y: arena.cy }) > Math.max(220, arena.wallIsoR - 140)) return false;
    if (obsWalkFn) {
      if (!obsWalkFn(x, y)) return false;
      if (!obsWalkFn(x + 26, y) || !obsWalkFn(x - 26, y) || !obsWalkFn(x, y + 16) || !obsWalkFn(x, y - 16)) return false;
    }
    return true;
  }

  function runSmartTowerKiteStep(effTowerMode, resolvedStyle, now) {
    var env = readSmartKiteEnv();
    if (!env) return false;
    var rObj = env.R;
    var hObj = env.H;
    var obsObj = env.OBS;
    var inp = env.INPUT;
    var obsWalkFn = env.obsWalk;
    var jxdEFn = env.jxdE;
    var jxKVal = env.JX_K;

    if (!rObj.tower || rObj.town || rObj.dg || (rObj.deadT || 0) > 0 || (rObj.stunT || 0) > 0) {
      window.__vlmOrbitTowerActive = false;
      clearOwnSmartMoveTarget(inp);
      rObj.__vlmKiteGoal = null;
      return true;
    }

    if (inp.__vlmAutoTarget && !inp.target) {
      inp.tmp = false;
      inp.__vlmAutoTarget = false;
    }
    var userMoving = (inp.active && inp.moved) ||
      !!(inp.keys && (inp.keys.ArrowRight || inp.keys.d || inp.keys.ArrowLeft || inp.keys.a || inp.keys.ArrowDown || inp.keys.s || inp.keys.ArrowUp || inp.keys.w)) ||
      (inp.target && !inp.__vlmAutoTarget && Math.hypot(inp.target.x - hObj.x, inp.target.y - hObj.y) >= 6);
    if (userMoving) {
      window.__vlmOrbitTowerActive = false;
      inp.__vlmAutoTarget = false;
      rObj.__vlmKiteGoal = null;
      return true;
    }

    var allEn = Array.isArray(rObj.enemies) ? rObj.enemies : [];
    var live = [];
    for (var ei = 0; ei < allEn.length; ei++) {
      var ee = allEn[ei];
      if (ee && !ee.dead && (ee.hp || 0) > 0) live.push(ee);
    }

    var dt = Math.max(0.04, Math.min(0.35, (now - (rObj.__vlmKiteLastTickMs || now)) / 1000));
    rObj.__vlmKiteLastTickMs = now;
    var clockNow = (typeof rObj.clock === 'number' && isFinite(rObj.clock)) ? rObj.clock : (now / 1000);
    var mainSkill = rObj.P && rObj.P.main ? rObj.P.main : null;
    var rawReach = mainSkill
      ? (mainSkill.geo && mainSkill.geo.k === 'self' ? (mainSkill.geo.r || mainSkill.rad) : mainSkill.rad)
      : 140;

    // KIỂU 3: ÔM GÓC (dùng 4 góc thật từ OBS.g)
    if (effTowerMode === 'CORNER') {
      window.__vlmOrbitTowerActive = false;
      var corners = getSmartTowerCorners(rObj, obsObj, obsWalkFn);
      if (!corners.length) return true;
      var mapKey = (obsObj && obsObj.key) || 'tower';
      if (rObj.__vlmCornerKey !== mapKey || rObj.__vlmCornerIdx === undefined || !corners[rObj.__vlmCornerIdx]) {
        var bestIdx = 0;
        var bestSc = Infinity;
        for (var ci = 0; ci < corners.length; ci++) {
          var cc = corners[ci];
          var sc = Math.hypot(cc.x - hObj.x, cc.y - hObj.y);
          for (var ej = 0; ej < live.length; ej++) {
            if (Math.hypot(live[ej].x - cc.x, live[ej].y - cc.y) < 160) sc += 220;
          }
          if (sc < bestSc) { bestSc = sc; bestIdx = ci; }
        }
        rObj.__vlmCornerIdx = bestIdx;
        rObj.__vlmCornerKey = mapKey;
      }
      var corner = corners[rObj.__vlmCornerIdx];
      var distCorner = Math.hypot(corner.x - hObj.x, corner.y - hObj.y);
      if (live.length > 0) {
        var effSkillRC = Math.max(85, rawReach || 180);
        var minDC = Infinity;
        for (var ec = 0; ec < live.length; ec++) {
          var dc = jxdEFn(hObj, live[ec]);
          if (dc < minDC) minDC = dc;
        }
        if (minDC > effSkillRC * 0.96 && (clockNow - (rObj.tgtHitT || 0)) >= 4.5) {
          clearOwnSmartMoveTarget(inp);
          rObj.moveTo = null;
          return true;
        }
      }
      if (distCorner <= 18) {
        clearOwnSmartMoveTarget(inp);
        rObj.moveTo = null;
      } else {
        rObj.moveTo = null;
        setOwnSmartMoveTarget(inp, corner.x, corner.y);
      }
      ensureGameAutoOn(false);
      if (now - O.lastNoteAt > 25000) {
        O.lastNoteAt = now;
        note('📐 Leo Tháp (ĐSTK Corner): ôm góc an toàn thật từ lưới bản đồ');
      }
      return true;
    }

    // KIỂU 2: NÉ QUÁI (WORLD-SPACE SMART KITE)
    window.__vlmOrbitTowerActive = live.length > 0;
    var arena = getSmartTowerArena(rObj, obsObj, jxKVal);
    var arenaCx = arena.cx;
    var arenaCy = arena.cy;
    var dCenterNow = jxdEFn(hObj, { x: arenaCx, y: arenaCy });

    var isRanged = resolvedStyle === 'ranged';
    if (mainSkill && resolvedStyle !== 'melee' && resolvedStyle !== 'ranged') {
      isRanged = !mainSkill.melee && (rawReach || 0) >= 130;
    }

    // Cận chiến: Hit & Run — khi sắp ra chiêu thì dừng chạy để áp sát đánh ngay
    if (live.length > 0 && !isRanged && (rObj.atkT || 0) <= 0.08) {
      clearOwnSmartMoveTarget(inp);
      rObj.__vlmKiteGoal = null;
      return true;
    }

    // Theo dõi bước chạy hiện tại & tự chống kẹt (0.55s < 6px -> đảo chiều)
    if (inp.__vlmAutoTarget && inp.target) {
      var remOwn = Math.hypot(inp.target.x - hObj.x, inp.target.y - hObj.y);
      var goalAge = clockNow - (rObj.__vlmKiteGoalAt || 0);
      var staleBetweenFloors = !live.length && (dCenterNow <= 220 || Math.hypot(inp.target.x - arenaCx, inp.target.y - arenaCy) > 60);
      if (remOwn < 14 || goalAge >= 2.4 || goalAge < -0.5 || staleBetweenFloors) {
        clearOwnSmartMoveTarget(inp);
        rObj.__vlmKiteGoal = null;
        if (remOwn < 14 && live.length > 0) {
          rObj.__vlmKiteLastEndAt = clockNow;
          rObj.__vlmKiteLastHitRef = rObj.tgtHitT || 0;
          return true;
        }
      } else {
        if (rObj.__vlmKiteLastX === undefined || rObj.__vlmKiteLastX === null) {
          rObj.__vlmKiteLastX = hObj.x;
          rObj.__vlmKiteLastY = hObj.y;
        }
        rObj.__vlmKiteStuckT = (rObj.__vlmKiteStuckT || 0) + dt;
        if (rObj.__vlmKiteStuckT >= 0.55) {
          var movedS = Math.hypot(hObj.x - rObj.__vlmKiteLastX, hObj.y - rObj.__vlmKiteLastY);
          rObj.__vlmKiteLastX = hObj.x;
          rObj.__vlmKiteLastY = hObj.y;
          rObj.__vlmKiteStuckT = 0;
          if (movedS < 6) {
            rObj.__vlmKiteDir = -(rObj.__vlmKiteDir || 1);
            rObj.__vlmKiteFlipT = clockNow;
            rObj.__vlmKiteEscapeT = 0.7;
            clearOwnSmartMoveTarget(inp);
            rObj.__vlmKiteGoal = null;
          } else {
            return true;
          }
        } else {
          return true;
        }
      }
    }

    if ((rObj.__vlmKiteEscapeT || 0) > 0) rObj.__vlmKiteEscapeT = Math.max(0, rObj.__vlmKiteEscapeT - dt);

    // Không còn quái -> quay về trung tâm thật chờ đợt mới
    if (!live.length) {
      if (dCenterNow > 220 && Math.hypot(arenaCx - hObj.x, arenaCy - hObj.y) >= 14) {
        rObj.__vlmKiteGoal = { x: arenaCx, y: arenaCy, at: clockNow };
        rObj.__vlmKiteGoalAt = clockNow;
        rObj.__vlmKiteLastX = hObj.x;
        rObj.__vlmKiteLastY = hObj.y;
        rObj.__vlmKiteStuckT = 0;
        setOwnSmartMoveTarget(inp, arenaCx, arenaCy);
        return true;
      }
      clearOwnSmartMoveTarget(inp);
      rObj.__vlmKiteGoal = null;
      return true;
    }

    var sumX = 0, sumY = 0, minD = Infinity, nearest = live[0], maxMReach = 60;
    for (var mi = 0; mi < live.length; mi++) {
      var em = live[mi];
      sumX += em.x;
      sumY += em.y;
      var dm = jxdEFn(hObj, em);
      var mr = em.ranged ? (em.reach || 200) : Math.max(((em.r || 17) + 24) / jxKVal, Math.min(em.reach || 0, 90));
      if (dm < minD) {
        minD = dm;
        nearest = em;
        maxMReach = mr;
      }
    }
    var focusTgt = (rObj.tgt && !rObj.tgt.dead && (rObj.tgt.hp || 0) > 0 && live.indexOf(rObj.tgt) >= 0) ? rObj.tgt : nearest;
    var cx = sumX / live.length;
    var cy = sumY / live.length;
    var effSkillR = Math.max(135, rawReach || 220);
    var orbitR = isRanged
      ? Math.max(105, Math.min(effSkillR * 0.85, Math.max(maxMReach + 55, effSkillR * 0.72)))
      : Math.max(95, Math.min(145, maxMReach + 42));
    var safeMin = isRanged
      ? Math.min(orbitR - 12, maxMReach + 34)
      : Math.max(70, maxMReach + 22);
    var ringR = isRanged
      ? Math.min(arena.wallIsoR * 0.40, Math.max(290, Math.min(355, effSkillR * 1.25)))
      : Math.min(arena.wallIsoR * 0.34, Math.max(210, Math.min(265, orbitR * 1.85)));
    var homeMaxR = Math.min(arena.wallIsoR - 240, ringR + 115);
    var chaseStray = (clockNow - (rObj.tgtHitT || 0)) >= 4.0 && jxdEFn(hObj, focusTgt) > effSkillR * 0.96;
    var effHomeMaxR = chaseStray ? arena.wallIsoR - 180 : homeMaxR;

    var ox, oy;
    if (!chaseStray) {
      var packX = focusTgt.x * 0.6 + cx * 0.4;
      var packY = focusTgt.y * 0.6 + cy * 0.4;
      var offX = (packX - arenaCx) * 0.15;
      var offY = (packY - arenaCy) * 0.15;
      var offIso = Math.hypot(offX, offY * 2) / jxKVal;
      var maxOffIso = Math.min(85, arena.wallIsoR * 0.10);
      if (offIso > maxOffIso && offIso > 0) {
        var scOff = maxOffIso / offIso;
        offX *= scOff;
        offY *= scOff;
      }
      ox = arenaCx + offX;
      oy = arenaCy + offY;
    } else {
      ox = (arenaCx + focusTgt.x) * 0.5;
      oy = (arenaCy + focusTgt.y) * 0.5;
    }

    if (isRanged && rObj.moveTo && minD < safeMin && jxdEFn(hObj, focusTgt) <= effSkillR * 0.94) {
      rObj.moveTo = null;
    }

    var dangerR = isRanged
      ? (nearest.ranged
        ? Math.min(effSkillR * 0.65, Math.max(115, safeMin * 0.72))
        : Math.max(115, Math.min(155, maxMReach + 65)))
      : safeMin;

    // Hit & Run gate: đánh xa chờ ra ít nhất 1 chiêu rồi mới né tiếp (trừ khi quái áp sát quá gần)
    if (isRanged) {
      var sinceEnd = clockNow - (rObj.__vlmKiteLastEndAt || -99);
      var hitSinceLastStride = (rObj.tgtHitT || 0) > (rObj.__vlmKiteLastHitRef || -1) + 0.01;
      var pointBlank = minD < Math.max(62, maxMReach + 12);
      if (!hitSinceLastStride && sinceEnd < 1.15 && !pointBlank && !chaseStray) {
        clearOwnSmartMoveTarget(inp);
        rObj.__vlmKiteGoal = null;
        return true;
      }
    }
    if (minD >= dangerR && dCenterNow <= homeMaxR && !chaseStray) {
      clearOwnSmartMoveTarget(inp);
      rObj.__vlmKiteGoal = null;
      return true;
    }

    rObj.__vlmKiteDir = rObj.__vlmKiteDir || 1;
    rObj.__vlmKiteFlipT = rObj.__vlmKiteFlipT || 0;
    rObj.__vlmKiteStuckT = rObj.__vlmKiteStuckT || 0;

    var ix = (hObj.x - ox) / jxKVal;
    var iy = ((hObj.y - oy) * 2) / jxKVal;
    var baseAng = Math.atan2(iy, ix);
    var targetStepPx = isRanged ? 275 : 165;
    var pxPerRad = ringR * jxKVal * Math.hypot(Math.sin(baseAng), 0.5 * Math.cos(baseAng));
    var stepAng = Math.max(0.85, Math.min(1.60, targetStepPx / Math.max(70, pxPerRad)));
    var outerR = Math.min(effHomeMaxR - 20, ringR + 65);
    var desiredR = minD < safeMin ? Math.min(outerR, ringR + 35) : ringR;
    var dir = rObj.__vlmKiteDir;

    var toCx = arenaCx - hObj.x;
    var toCy = arenaCy - hObj.y;
    var toCDist = Math.hypot(toCx, toCy) || 1;
    var retAng = Math.atan2(toCy, toCx) + dir * 0.35;
    var retDist = Math.min(targetStepPx, Math.max(60, toCDist));

    var candidates = [
      { tx: ox + Math.cos(baseAng + dir * stepAng) * desiredR * jxKVal, ty: oy + Math.sin(baseAng + dir * stepAng) * desiredR * jxKVal * 0.5, dir: dir, bias: 22 },
      { tx: ox + Math.cos(baseAng + dir * Math.min(1.75, stepAng * 1.15)) * outerR * jxKVal, ty: oy + Math.sin(baseAng + dir * Math.min(1.75, stepAng * 1.15)) * outerR * jxKVal * 0.5, dir: dir, bias: 14 },
      { tx: ox + Math.cos(baseAng + dir * (stepAng * 0.78)) * desiredR * jxKVal, ty: oy + Math.sin(baseAng + dir * (stepAng * 0.78)) * desiredR * jxKVal * 0.5, dir: dir, bias: 8 },
      { tx: ox + Math.cos(baseAng - dir * stepAng) * desiredR * jxKVal, ty: oy + Math.sin(baseAng - dir * stepAng) * desiredR * jxKVal * 0.5, dir: -dir, bias: 2 },
      { tx: ox + Math.cos(baseAng - dir * Math.min(1.75, stepAng * 1.15)) * outerR * jxKVal, ty: oy + Math.sin(baseAng - dir * Math.min(1.75, stepAng * 1.15)) * outerR * jxKVal * 0.5, dir: -dir, bias: -2 },
      { tx: hObj.x + Math.cos(retAng) * retDist, ty: hObj.y + Math.sin(retAng) * retDist, dir: dir, bias: (dCenterNow > homeMaxR || (rObj.__vlmKiteEscapeT || 0) > 0) ? 36 : -8 }
    ];

    var best = null;
    var bestScore = -1e9;
    var maxSkillCap = isRanged ? effSkillR * 0.95 : orbitR * 1.3;
    var fracs = [0.35, 0.65, 1.0];
    for (var ki = 0; ki < candidates.length; ki++) {
      var cand = candidates[ki];
      var tx = cand.tx;
      var ty = cand.ty;
      if (obsWalkFn && !obsWalkFn(tx, ty)) continue;
      var score = cand.bias;
      if (isSafeSmartTowerPos(tx, ty, arena, obsWalkFn, jxdEFn)) score += 45;
      else score -= 60;

      var segMinD = Infinity;
      for (var fi = 0; fi < fracs.length; fi++) {
        var f = fracs[fi];
        var px = hObj.x + (tx - hObj.x) * f;
        var py = hObj.y + (ty - hObj.y) * f;
        for (var li = 0; li < live.length; li++) {
          var ds = jxdEFn({ x: px, y: py }, live[li]);
          if (ds < segMinD) segMinD = ds;
        }
      }
      if (segMinD >= safeMin) score += 48;
      else score -= (safeMin - segMinD) * 2.2;

      var dCandCenter = jxdEFn({ x: tx, y: ty }, { x: arenaCx, y: arenaCy });
      if (dCandCenter <= effHomeMaxR) score += 65 - Math.abs(dCandCenter - ringR) * 0.12;
      else score -= 130 + (dCandCenter - effHomeMaxR) * 1.4;

      var stepPx = Math.hypot(tx - hObj.x, ty - hObj.y);
      if (stepPx >= targetStepPx * 0.72) score += 24;
      else if (stepPx < targetStepPx * 0.45) score -= 40;

      var dFoc = jxdEFn({ x: tx, y: ty }, focusTgt);
      if (dFoc <= maxSkillCap) score += 12;
      else score -= Math.min(35, (dFoc - maxSkillCap) * 0.15);

      if (score > bestScore) {
        bestScore = score;
        best = { tx: tx, ty: ty, dir: cand.dir };
      }
    }

    var goalX, goalY;
    if (best) {
      if (best.dir !== rObj.__vlmKiteDir && (clockNow - rObj.__vlmKiteFlipT) > 0.7) {
        rObj.__vlmKiteDir = best.dir;
        rObj.__vlmKiteFlipT = clockNow;
      }
      goalX = best.tx;
      goalY = best.ty;
    } else {
      var pullDist = Math.min(targetStepPx, toCDist);
      goalX = hObj.x + (toCx / toCDist) * pullDist;
      goalY = hObj.y + (toCy / toCDist) * pullDist;
    }

    if (Math.hypot(goalX - hObj.x, goalY - hObj.y) >= 14) {
      rObj.__vlmKiteGoal = { x: goalX, y: goalY, at: clockNow };
      rObj.__vlmKiteGoalAt = clockNow;
      rObj.__vlmKiteLastX = hObj.x;
      rObj.__vlmKiteLastY = hObj.y;
      rObj.__vlmKiteStuckT = 0;
      setOwnSmartMoveTarget(inp, goalX, goalY);
    }
    ensureGameAutoOn(false);
    if (now - O.lastNoteAt > 25000) {
      O.lastNoteAt = now;
      note('🌀 Leo Tháp (ĐSTK Kite): ' + (isRanged ? 'Đánh xa Hit & Run' : 'Cận chiến áp sát-né') + ' · lưới OBS thật');
    }
    return true;
  }

  function orbitTick() {
    if (!isTowerOrbitEnabled() || !isOrbitEligible()) {
      if (O.active || O.moving || O.wasInTower || window.__vlmOrbitCanvasSpyInstalled || window.__vlmOrbitSpyActive) {
        releaseOrbitKeys();
      }
      return false;
    }

    var now = Date.now();
    var effTowerModeSmart = resolveTowerCombatMode(A.info);
    var resolvedSmart = resolveOrbitStyle();
    if (runSmartTowerKiteStep(effTowerModeSmart, resolvedSmart.style || 'ranged', now)) {
      uninstallArenaCanvasSpy();
      window.__vlmOrbitSpyActive = false;
      O.active = true;
      O.wasInTower = true;
      O.style = resolvedSmart.style || 'ranged';
      O.skillName = resolvedSmart.skill || '';
      return true;
    }

    var stage = findPrimaryGameCanvas();
    if (!stage) {
      if (O.active || O.moving || window.__vlmOrbitCanvasSpyInstalled || window.__vlmOrbitTowerActive) releaseOrbitKeys();
      return false;
    }

    var hDirectH5 = h5Get('H');
    window.__vlmOrbitTowerActive = true;
    if (hDirectH5 && typeof hDirectH5.x === 'number' && typeof hDirectH5.y === 'number') {
      uninstallArenaCanvasSpy();
      window.__vlmOrbitSpyActive = false;
    } else {
      installArenaCanvasSpy();
      window.__vlmOrbitSpyActive = true;
    }
    O.targetEl = stage.canvas;

    if (!O.wasInTower) {
      O.wasInTower = true;
      O.towerEnteredAt = now;
      O.lastClickAt = 0;
    }

    // Tự hiệu chuẩn hình thoi & quét chấm nhân vật trên Minimap mỗi 85ms
    scanMinimapPixels(now);

    var effTowerMode = resolveTowerCombatMode(A.info);
    var resolved = resolveOrbitStyle();
    var style = resolved.style || 'ranged';
    var params = computeOrbitParams(style, stage.rect);
    O.style = style;
    O.skillName = resolved.skill || '';

    // 1. Phát hiện vượt tầng (từ state/info/#stageLbl HOẶC trực tiếp từ tên quái/thông báo trên canvas)
    var curFloor = readCurrentTowerFloor();
    var stgEl = document.getElementById('stageLbl');
    var curStageText = stgEl ? noAccent(stgEl.textContent || '') : '';
    var floorChanged = false;
    if (curFloor > 0) {
      if (O.lastFloorNum > 0 && curFloor > O.lastFloorNum) floorChanged = true;
      O.lastFloorNum = curFloor;
    }
    if (curStageText && O.lastStageText && curStageText !== O.lastStageText && curStageText.indexOf('tang') >= 0) {
      floorChanged = true;
    }
    if (curStageText) O.lastStageText = curStageText;

    var mapPos = readTrueMapPosition(now);
    var ent = resolveScreenEntities(now, stage);
    var danger = mapPos.hasMapPos ? arenaDangerScore(mapPos.ndx, mapPos.ndy) : 0;
    var centerDist = mapPos.hasMapPos ? (Math.abs(mapPos.ndx) + Math.abs(mapPos.ndy)) : 0;

    // KIỂU 3: ÔM GÓC (CORNER) — chạy về góc an toàn hình thoi để tránh bị quái đánh hội đồng, giữ Auto in-game bật
    if (effTowerMode === 'CORNER') {
      if (floorChanged) {
        O.stuckBeats = 0;
        O.lastClickAt = 0;
      }
      var cornerTargets = [
        { x: 0, y: 0.72, name: 'Góc Dưới' },
        { x: 0.72, y: 0, name: 'Góc Phải' },
        { x: -0.72, y: 0, name: 'Góc Trái' },
        { x: 0, y: -0.72, name: 'Góc Trên' }
      ];
      if (typeof O.cornerIdx !== 'number') O.cornerIdx = 0;
      var cPt = cornerTargets[O.cornerIdx % cornerTargets.length];
      if (mapPos.hasMapPos) {
        var cDist = Math.hypot(mapPos.ndx - cPt.x, mapPos.ndy - cPt.y);
        if (cDist > 0.16 && (now - (O.lastClickAt || 0)) >= Math.max(150, params.retClickMs || 170)) {
          var movedC = Math.hypot(mapPos.ndx - O.prevMapX, mapPos.ndy - O.prevMapY);
          O.prevMapX = mapPos.ndx;
          O.prevMapY = mapPos.ndy;
          if (movedC < 0.02) {
            O.stuckBeats = (O.stuckBeats | 0) + 1;
            if (O.stuckBeats >= 3) {
              O.stuckBeats = 0;
              O.cornerIdx = (O.cornerIdx + 1) % cornerTargets.length;
              cPt = cornerTargets[O.cornerIdx];
            }
          } else {
            O.stuckBeats = 0;
          }
          O.lastClickAt = now;
          O.lastAt = now;
          var toCxC = (cPt.x - mapPos.ndx) * 1.45;
          var toCyC = (cPt.y - mapPos.ndy);
          var lenCorner = Math.hypot(toCxC, toCyC) || 1;
          var strideCorner = Math.min(stage.rect.width, stage.rect.height) * 0.34;
          clickScreenPoint(stage, ent.px + (toCxC / lenCorner) * strideCorner, ent.py + (toCyC / lenCorner) * strideCorner);
          setTimeout(function () {
            try { if (A.cfg.on) ensureGameAutoOn(true); } catch (eAc) {}
          }, params.autoRestoreDelayMs || 55);
        } else {
          ensureGameAutoOn(false);
        }
      } else {
        ensureGameAutoOn(false);
      }
      if (!O.active) {
        O.active = true;
        if (now - O.lastNoteAt > 20000) {
          O.lastNoteAt = now;
          note('📐 Leo Tháp: Ôm góc an toàn (' + cPt.name + ' · Tốc độ: ' + params.speedLabel + (O.skillName ? (' · ' + O.skillName) : '') + ')');
        }
      }
      return true;
    }

    if (floorChanged) {
      O.hadTargetInFloor = false;
      O.lastTargetAt = 0;
      O.noTargetSince = now;
      O.obsEnemies = [];
      O.obsMiniEnemies = [];
      O.obsTargetRing = null;
      startReturnToCenter(now, 1200); // Khóa về tâm tối thiểu 1.2s khi vừa vượt tầng
    }

    // 2. Phát hiện hết mục tiêu (diệt xong quái của đợt/tầng) -> NGAY LẬP TỨC chạy nhanh về chính giữa bản đồ
    if (ent.hasTarget) {
      O.noTargetSince = 0;
    } else {
      if (!O.noTargetSince) O.noTargetSince = now;
      if (!O.returningToCenter && (now - O.noTargetSince >= 220) && mapPos.hasMapPos && centerDist > 0.18) {
        startReturnToCenter(now, 950);
      }
    }

    // 3. Phát hiện tiến vào vùng cấm (sát bất kỳ cạnh nào hoặc 4 góc hình thoi) -> lập tức quay về giữa map
    if (mapPos.hasMapPos && danger >= 0.96 && !O.returningToCenter) {
      startReturnToCenter(now, 800);
    }

    // 4. Trạng thái chạy nhanh thẳng về chính giữa bản đồ (sau khi hết mục tiêu / vượt tầng / chạm cạnh-góc)
    if (O.returningToCenter) {
      if (!mapPos.hasMapPos) {
        O.returningToCenter = false;
        O.returnStartedAt = 0;
        O.returnLockUntil = 0;
        ensureGameAutoOn(true);
        return true;
      }
      var returnElapsed = now - (O.returnStartedAt || now);
      var reachedCenter = (centerDist <= 0.18);
      if (reachedCenter || returnElapsed > 2800) {
        O.returningToCenter = false;
        O.returnStartedAt = 0;
        O.returnLockUntil = 0;
        O.lastClickAt = 0; // Sẵn sàng bắt vòng tròn ngay khi có mục tiêu mới
        ensureGameAutoOn(true);
        return true;
      }
      if (now - (O.lastRetClickAt || 0) >= (params.retClickMs || 170)) {
        O.lastRetClickAt = now;
        // Bù tỷ lệ isometric 2:1 (trục ngang hình thoi rộng hơn trục dọc ~1.45 lần)
        var toCx = -mapPos.ndx * 1.45;
        var toCy = -mapPos.ndy;
        var lenC = Math.hypot(toCx, toCy) || 1;
        var strideC = Math.min(stage.rect.width, stage.rect.height) * 0.34;
        clickScreenPoint(stage, ent.px + (toCx / lenC) * strideC, ent.py + (toCy / lenC) * strideC);
        ensureGameAutoOn(true);
      }
      O.active = true;
      return true;
    }

    // 5. Nếu đang ở giữa map mà chưa có mục tiêu -> giữ yên ở giữa map chờ đợt quái mới
    if (!ent.hasTarget) {
      ensureGameAutoOn(true);
      return true;
    }

    // 6. Kiểm tra nhịp thời gian giữa 2 lần click vòng tròn (480ms đánh gần / 500ms đánh xa)
    if (now < O.autoPauseUntil) return true;
    if (now - O.lastClickAt < params.cycleMs) {
      ensureGameAutoOn(false);
      return true;
    }

    // Kiểm tra kẹt đứng yên 2 nhịp khi lệch xa tâm map -> quay về trung tâm map ngay
    if (mapPos.hasMapPos) {
      var movedM = Math.hypot(mapPos.ndx - O.prevMapX, mapPos.ndy - O.prevMapY);
      O.prevMapX = mapPos.ndx;
      O.prevMapY = mapPos.ndy;
      if (movedM < 0.025 && danger > 0.50) {
        O.stuckBeats++;
        if (O.stuckBeats >= 2) {
          startReturnToCenter(now, 800);
          return true;
        }
      } else {
        O.stuckBeats = 0;
      }
    }

    // Lưu vị trí mục tiêu đang bám
    O.hadTargetInFloor = true;
    O.lastTargetScreenX = ent.tx;
    O.lastTargetScreenY = ent.ty;
    O.lastTargetAt = now;

    // 7. Tính tọa độ click kế tiếp theo công thức đồng nhất (R=400 đánh xa / R=90 đánh gần), tránh tuyệt đối 4 cạnh & 4 góc
    var plan = computeNextCircularClick(ent, mapPos, params);
    if (plan.mustReturnCenter && mapPos.hasMapPos) {
      startReturnToCenter(now, 800);
      return true;
    }

    var autoBtnBefore = findGameAutoButton();
    if (autoBtnBefore && detectGameAutoState(autoBtnBefore) !== 'off') {
      O.autoSawOn = true;
      O.autoPreMoveSig = autoBtnVisualSignature(autoBtnBefore);
    }

    O.lastClickAt = now;
    O.lastAt = now;
    clickScreenPoint(stage, plan.x, plan.y);

    setTimeout(function () {
      try { if (A.cfg.on) ensureGameAutoOn(true); } catch (eA) {}
    }, params.autoRestoreDelayMs || 55);

    if (!O.active) {
      O.active = true;
      if (now - O.lastNoteAt > 20000) {
        O.lastNoteAt = now;
        var skInfo = O.skillName ? (' · ' + O.skillName) : '';
        note('🌀 Leo Tháp: xoay vòng tròn tránh cạnh/góc (' + (style === 'melee' ? 'Đánh gần R90' : 'Đánh xa R400') + ' · Tốc độ: ' + params.speedLabel + skInfo + ')');
      }
    }
    return true;
  }

  window.__vlmAuto = {
    ver: VER,
    setCfg: setCfg,
    resetDay: resetDay,
    onEnteredGame: onEnteredGame,
    onMidnight000000: onMidnight000000,
    onNewVnDay: onNewVnDay,
    onSweep7Min: onSweep7Min,
    tick: tick,
    syncKnbNow: syncKnbNow,
    readGuildMembershipStatus: readGuildMembershipStatus,
    readServerTruth: readServerTruth,
    detectSectMeta: function (inf) {
      A._sectMeta = null;
      return detectSectAndMainSkill(inf);
    },
    evaluateSmartTgdPolicy: evaluateSmartTgdPolicy,
    orbitTick: orbitTick,
    orbitState: function () {
      return {
        active: O.active,
        moving: O.moving,
        style: O.style,
        speed: getOrbitSpeedKey(),
        skill: O.skillName,
        theta: O.theta,
        orbitDir: O.orbitDir,
        miniPlayer: O.obsMiniPlayer,
        targetRing: O.obsTargetRing,
        enemies: O.obsEnemies.length
      };
    },
    trangThai: function () {
      return { on: !!A.cfg.on, busy: A.busy, last: A.last, lastAt: A.lastAt, st: A.st, orbit: { active: O.active, moving: O.moving, style: O.style, skill: O.skillName } };
    }
  };

  setCfg(CFG0, TOUCH0, IMM0);
  A._bootFirstCfgDone = true;
  installInGameTgdHook();
  setTimeout(syncTheGiaoDichWithGame, 1200);
  if (window.__vlmTgdSyncTimer) clearInterval(window.__vlmTgdSyncTimer);
  window.__vlmTgdSyncTimer = setInterval(syncTheGiaoDichWithGame, 1500);
  if (IMM0 && A.cfg.on) {
    setTimeout(function () { tick().catch(function () {}); }, 250);
  }
  function scheduleNextOrbitTick() {
    if (window.__vlmOrbitTimer) {
      clearTimeout(window.__vlmOrbitTimer);
      window.__vlmOrbitTimer = 0;
    }
    var inTower = false;
    try { inTower = !!orbitTick(); } catch (eOrb) { inTower = false; }
    // Tối ưu CPU/pin trên điện thoại, giả lập & cloudphone: 50-90ms trong Tháp tùy mức tốc độ, 900ms ngoài Tháp, 2400ms khi tắt auto/ngủ/nền
    var delayMs = inTower ? getOrbitPollMs() : ((!A.cfg.on || window.__isSleepMode || (window.__isAppInBackground && !isTowerOrbitEnabled())) ? 2400 : 900);
    window.__vlmOrbitTimer = setTimeout(scheduleNextOrbitTick, delayMs);
  }

  var __tabPhaseMs = ((TAB | 0) % 8) * 1800;
  window.__vlmTickDelayTimer = setTimeout(function () {
    window.__vlmTickDelayTimer = 0;
    tick().catch(function () {});
    window.__vlmTickTimer = setInterval(function () { tick().catch(function () {}); }, 15000);
    window.__vlmIdleUiTimer = setInterval(function () { autoCollapseUiIfIdle().catch(function () {}); }, 5000);
    window.__vlmBossHkWatchTimer = setInterval(function () {
      try {
        if (!A.cfg.on || isAuthOrProtectedModalOpen()) return;
        var activeSlot = getActiveBossHkSlot();
        if (!activeSlot || A.bossHkClearedSlot === activeSlot) return;
        var liveMode = readDomModeFallback() || (A.st && A.st.m) || '';
        var ph = detectBossHkState(activeSlot, A.info || A.st, liveMode);
        if (ph !== 'dead' && liveMode && liveMode !== 'farm' && !A.busy && A.bossHkUserBypassSlot !== activeSlot) {
          tick().catch(function () {});
        }
      } catch (eBw) {}
    }, 3000);
  }, __tabPhaseMs);
  window.__vlmOrbitTimer = setTimeout(scheduleNextOrbitTick, 250);
  return 'installed';
})();
