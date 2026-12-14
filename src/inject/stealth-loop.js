/**
 * Builds the preload script injected via CDP `Page.addScriptToEvaluateOnNewDocument`.
 * - Restores saved localStorage snapshot before page scripts initialize.
 * - Bridges `window.AndroidBridge` telemetry & logs to Node via `window.__pcBridgeEmit`.
 * - Enforces 1.0x stealth rAF throttling (~8.7 FPS headless) with safeDelta <= 155ms.
 * - Spoofs `visibilityState = 'visible'` so Chrome headless never freezes game loops.
 */
export function buildPreloadScript({
  tabIndex = 0,
  accountId = '',
  fpsHeadlessMs = 115,
  disableCanvasRender = false,
  sessionSnapshot = null,
  deviceIdSeed = ''
}) {
  const snapJson = sessionSnapshot && typeof sessionSnapshot === 'object'
    ? JSON.stringify(sessionSnapshot)
    : 'null';
  const clampedMs = Math.max(50, Math.min(500, Number(fpsHeadlessMs) || 115));
  const cleanDev = /^[a-zA-Z0-9-]{8,64}$/.test(String(deviceIdSeed || '')) ? String(deviceIdSeed) : '';

  return `(function () {
  'use strict';
  if (window.__pcStealthInstalled) return;
  window.__pcStealthInstalled = true;
  window.__pcTabIndex = ${Number(tabIndex) | 0};
  window.__pcAccountId = ${JSON.stringify(String(accountId || ''))};
  window.__deviceOptProfile = 'mobile_tablet';

  // 1. Restore saved localStorage & sessionStorage auth tokens before game scripts read them
  try {
    var initSnap = ${snapJson};
    if (initSnap && typeof initSnap === 'object') {
      var keys = Object.keys(initSnap);
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        if (typeof initSnap[k] === 'string') {
          localStorage.setItem(k, initSnap[k]);
        }
      }
      if (initSnap.__sessionStorage && typeof initSnap.__sessionStorage === 'object') {
        var sKeys = Object.keys(initSnap.__sessionStorage);
        for (var si = 0; si < sKeys.length; si++) {
          var sk = sKeys[si];
          if (typeof initSnap.__sessionStorage[sk] === 'string' && !sessionStorage.getItem(sk)) {
            sessionStorage.setItem(sk, initSnap.__sessionStorage[sk]);
          }
        }
      }
      if (typeof initSnap.jxidle_slot === 'string' && /^[0-9]$/.test(initSnap.jxidle_slot) && !sessionStorage.getItem('jxidle_in')) {
        sessionStorage.setItem('jxidle_in', initSnap.jxidle_slot);
      }
    }
    var devSeed = ${JSON.stringify(cleanDev)};
    if (devSeed) {
      if (!localStorage.getItem('jxDev')) localStorage.setItem('jxDev', devSeed);
      document.cookie = 'jxdev=' + devSeed + '; path=/; max-age=31536000; SameSite=Lax; Secure';
    }
  } catch (eSnap) {}

  // 2. Helper to export current localStorage + sessionStorage auth snapshot
  window.__pcSnapshotStorage = function () {
    var out = {};
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k) out[k] = localStorage.getItem(k);
      }
    } catch (eOut) {}
    try {
      var sessAuth = {};
      for (var j = 0; j < sessionStorage.length; j++) {
        var sk = sessionStorage.key(j);
        if (sk && (/^(h5auth_)?jxidle_auth/.test(sk) || sk === 'jxidle_in')) {
          var sv = sessionStorage.getItem(sk);
          if (typeof sv === 'string') sessAuth[sk] = sv;
        }
      }
      if (Object.keys(sessAuth).length > 0) out.__sessionStorage = sessAuth;
    } catch (eSessOut) {}
    return out;
  };

  // 3. Bridge AndroidBridge -> Node CDP binding (__pcBridgeEmit)
  function emitToHost(type, data) {
    try {
      if (typeof window.__pcBridgeEmit === 'function') {
        window.__pcBridgeEmit(JSON.stringify({
          type: type,
          tab: window.__pcTabIndex,
          accountId: window.__pcAccountId,
          at: Date.now(),
          data: data
        }));
      }
    } catch (eEmit) {}
  }
  window.__pcEmitHost = emitToHost;

  window.AndroidBridge = {
    onGameLog: function (tab, formatted) {
      emitToHost('gameLog', String(formatted || ''));
    },
    onLiveTelemetry: function (tab, jsonStr) {
      try {
        emitToHost('telemetry', JSON.parse(String(jsonStr || '{}')));
      } catch (eParse) {
        emitToHost('telemetry', { raw: String(jsonStr || '') });
      }
    }
  };

  // 3b. Capture live game state (vlm: 'st'), multi-session/rare-drop alerts, and vlm:hoi <-> vlm:tra protocol
  try {
    window.__pcGameState = null;
    window.__pcCharName = '';
    window.__pcLastMoiId = 0;
    var lastStateEmitAt = 0;
    var lastMultiSessionEmitAt = 0;
    var lastEmitGold = null;
    var lastEmitKnb = null;
    var pendingHoi = {};
    var hoiSeq = 0;

    window.__pcQueryGame = function (k, extra, timeoutMs) {
      return new Promise(function (resolve) {
        var hid = 'pc_hoi_' + (++hoiSeq) + '_' + Date.now();
        var timer = setTimeout(function () {
          delete pendingHoi[hid];
          resolve(null);
        }, Math.max(500, Number(timeoutMs) || 4000));
        pendingHoi[hid] = function (res) {
          clearTimeout(timer);
          delete pendingHoi[hid];
          resolve(res);
        };
        try {
          var msgObj = Object.assign({ vlm: 'hoi', id: hid, k: String(k || '') }, extra && typeof extra === 'object' ? extra : {});
          window.postMessage(msgObj, location.origin);
        } catch (ePost) {
          clearTimeout(timer);
          delete pendingHoi[hid];
          resolve(null);
        }
      });
    };

    window.addEventListener('message', function (e) {
      try {
        var d = e && e.data;
        if (!d || typeof d !== 'object' || e.source !== window) return;
        if (d.vlm === 'tra' && typeof d.id === 'string' && pendingHoi[d.id]) {
          pendingHoi[d.id](d.r || null);
          return;
        }
        if (d.vlm === 'st' && d.st && typeof d.st === 'object') {
          window.__pcGameState = d.st;
          var nm = String(d.st.ten || d.st.name || '').trim();
          if (nm && nm.toLowerCase() !== 'võ lâm idle' && nm !== window.__pcCharName) {
            window.__pcCharName = nm;
            emitToHost('charName', nm);
          }
          var nw = Date.now();
          if (d.st.phien === 'da' && nw - lastMultiSessionEmitAt >= 60000) {
            lastMultiSessionEmitAt = nw;
            emitToHost('multiSession', { ten: nm || window.__pcCharName || '', phien: 'da' });
          }
          if (Array.isArray(d.st.moi)) {
            for (var mi = 0; mi < d.st.moi.length; mi++) {
              var m = d.st.moi[mi];
              if (m && typeof m.id === 'number' && m.id > (window.__pcLastMoiId || 0)) {
                window.__pcLastMoiId = m.id;
                emitToHost('rareDrop', { id: m.id, k: m.k || '', n: m.n || '' });
              }
            }
          }
          var curKnb = typeof d.st.knb === 'number' ? d.st.knb : null;
          var curGold = typeof d.st.luong === 'number' ? d.st.luong : null;
          var changedCur = (curKnb !== lastEmitKnb || curGold !== lastEmitGold);
          if ((changedCur && nw - lastStateEmitAt >= 400) || (nw - lastStateEmitAt >= 2000)) {
            lastStateEmitAt = nw;
            lastEmitKnb = curKnb;
            lastEmitGold = curGold;
            emitToHost('gameState', {
              ten: nm || window.__pcCharName || '',
              knb: curKnb,
              knbk: typeof d.st.knbk === 'number' ? d.st.knbk : null,
              luong: curGold,
              cap: typeof d.st.cap === 'number' ? d.st.cap : null,
              phien: d.st.phien || ''
            });
          }
        }
      } catch (eSt) {}
    });
  } catch (eMsg) {}

  // 4. Keep page logically visible in headless browser
  try {
    Object.defineProperty(document, 'hidden', { configurable: true, get: function () { return false; } });
    Object.defineProperty(document, 'webkitHidden', { configurable: true, get: function () { return false; } });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: function () { return 'visible'; } });
    var origDocAdd = document.addEventListener.bind(document);
    document.addEventListener = function (type, listener, options) {
      if (type === 'visibilitychange' || type === 'webkitvisibilitychange') return;
      return origDocAdd(type, listener, options);
    };
    var origWinAdd = window.addEventListener.bind(window);
    window.addEventListener = function (type, listener, options) {
      if (type === 'blur' || type === 'pagehide' || type === 'visibilitychange') return;
      return origWinAdd(type, listener, options);
    };
  } catch (eVis) {}

  // 5. 1.0x Speed Stealth rAF throttle (identical anti-speedhack safety to Android safeDelta <= 155ms)
  try {
    var origPerfNow = performance.now.bind(performance);
    var origRaf = window.requestAnimationFrame ? window.requestAnimationFrame.bind(window) : null;
    var origCancelRaf = window.cancelAnimationFrame ? window.cancelAnimationFrame.bind(window) : null;
    var targetInterval = ${clampedMs};
    var rafId = 1;
    var queue = new Map();
    var lastRealNow = origPerfNow();
    var virtualNow = lastRealNow;
    var loopRunning = false;

    function flushRaf() {
      loopRunning = false;
      var nowReal = origPerfNow();
      var elapsed = nowReal - lastRealNow;
      lastRealNow = nowReal;
      var safeDelta = Math.min(Math.max(0, elapsed), 155);
      virtualNow += safeDelta;

      var items = Array.from(queue.entries());
      queue.clear();
      for (var i = 0; i < items.length; i++) {
        try {
          items[i][1](virtualNow);
        } catch (eCb) {}
      }
    }

    function scheduleTick() {
      if (loopRunning) return;
      loopRunning = true;
      var effectiveInterval = window.__vlmOrbitSpyActive
        ? Math.min(targetInterval, 40)
        : (window.__vlmOrbitTowerActive ? Math.min(targetInterval, 70) : targetInterval);
      setTimeout(flushRaf, effectiveInterval);
    }

    window.requestAnimationFrame = function (cb) {
      if (typeof cb !== 'function') return 0;
      var id = rafId++;
      queue.set(id, cb);
      scheduleTick();
      return id;
    };

    window.cancelAnimationFrame = function (id) {
      if (queue.has(id)) queue.delete(id);
      if (origCancelRaf) {
        try { origCancelRaf(id); } catch (eC) {}
      }
    };
    window.__pcOrigRaf = origRaf;
  } catch (eRaf) {}

  // 6. Ultra-low CPU/RAM canvas + DOM CSS + log node pruning in headless mode
  // Fallback Canvas Spy only enables when H5.G('R') is unavailable (__vlmOrbitSpyActive = true)
  if (${disableCanvasRender ? 'true' : 'false'}) {
    try {
      var injectNoCssFx = function () {
        try {
          if (document.getElementById('__pcNoCssFx')) return;
          var st = document.createElement('style');
          st.id = '__pcNoCssFx';
          st.textContent = '*,*::before,*::after{animation:none!important;transition:none!important;box-shadow:none!important;text-shadow:none!important;}';
          (document.head || document.documentElement).appendChild(st);
        } catch (eStCss) {}
      };
      if (document.head || document.documentElement) injectNoCssFx();
      document.addEventListener('DOMContentLoaded', injectNoCssFx, { once: true });

      var __trimT = setInterval(function () {
        try {
          var logIds = ['u20lines', 'chatLines', 'logBox', 'u20log'];
          for (var li = 0; li < logIds.length; li++) {
            var el = document.getElementById(logIds[li]);
            if (el && el.children && el.children.length > 55) {
              while (el.children.length > 40) el.removeChild(el.firstElementChild);
            }
          }
        } catch (eTrim) {}
      }, 30000);
      if (__trimT && typeof __trimT.unref === 'function') __trimT.unref();

      var noopDraw = function () {};
      var wrapSkiaSkip = function (origFn) {
        if (typeof origFn !== 'function') return noopDraw;
        return function () {
          if (!window.__vlmOrbitSpyActive) return;
          return origFn.apply(this, arguments);
        };
      };
      var origGetCtx = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (kind) {
        var ctx = origGetCtx.apply(this, arguments);
        if (ctx && kind === '2d' && !ctx.__pcLightPatched) {
          ctx.__pcLightPatched = true;
          try {
            Object.defineProperty(ctx, 'shadowBlur', { configurable: true, get: function () { return 0; }, set: function () {} });
            ctx.imageSmoothingEnabled = false;
            var cv = ctx.canvas;
            if (cv && (cv.width > 240 || cv.height > 240)) {
              ctx.drawImage = noopDraw;
              ctx.putImageData = noopDraw;
              ctx.fill = wrapSkiaSkip(ctx.fill);
              ctx.stroke = wrapSkiaSkip(ctx.stroke);
              ctx.fillRect = wrapSkiaSkip(ctx.fillRect);
              ctx.strokeRect = wrapSkiaSkip(ctx.strokeRect);
              ctx.clearRect = wrapSkiaSkip(ctx.clearRect);
              ctx.fillText = wrapSkiaSkip(ctx.fillText);
              ctx.strokeText = wrapSkiaSkip(ctx.strokeText);
              ctx.arc = wrapSkiaSkip(ctx.arc);
              ctx.ellipse = wrapSkiaSkip(ctx.ellipse);
            }
          } catch (eProp) {}
        }
        return ctx;
      };
    } catch (eCv) {}
  }

  // 7. Auto-dismiss alert/confirm native dialogs so headless tabs never block
  try {
    window.alert = function (msg) { emitToHost('alert', String(msg || '')); };
  } catch (eDlg) {}
})();
`;
}
