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
  sessionSnapshot = null
}) {
  const snapJson = sessionSnapshot && typeof sessionSnapshot === 'object'
    ? JSON.stringify(sessionSnapshot)
    : 'null';
  const clampedMs = Math.max(50, Math.min(500, Number(fpsHeadlessMs) || 115));

  return `(function () {
  'use strict';
  if (window.__pcStealthInstalled) return;
  window.__pcStealthInstalled = true;
  window.__pcTabIndex = ${Number(tabIndex) | 0};
  window.__pcAccountId = ${JSON.stringify(String(accountId || ''))};
  window.__deviceOptProfile = 'mobile_tablet';

  // 1. Restore saved localStorage before game scripts read it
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
    }
  } catch (eSnap) {}

  // 2. Helper to export current localStorage snapshot
  window.__pcSnapshotStorage = function () {
    var out = {};
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k) out[k] = localStorage.getItem(k);
      }
    } catch (eOut) {}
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

  // 3b. Capture live game state broadcast (vlm: 'st') immediately for charName, KNB, and Gold
  try {
    window.__pcGameState = null;
    window.__pcCharName = '';
    var lastStateEmitAt = 0;
    var lastEmitGold = null;
    var lastEmitKnb = null;
    window.addEventListener('message', function (e) {
      try {
        var d = e && e.data;
        if (!d || typeof d !== 'object' || e.source !== window) return;
        if (d.vlm === 'st' && d.st && typeof d.st === 'object') {
          window.__pcGameState = d.st;
          var nm = String(d.st.ten || d.st.name || '').trim();
          if (nm && nm.toLowerCase() !== 'võ lâm idle' && nm !== window.__pcCharName) {
            window.__pcCharName = nm;
            emitToHost('charName', nm);
          }
          var curKnb = typeof d.st.knb === 'number' ? d.st.knb : null;
          var curGold = typeof d.st.luong === 'number' ? d.st.luong : null;
          var changedCur = (curKnb !== lastEmitKnb || curGold !== lastEmitGold);
          var now = Date.now();
          if ((changedCur && now - lastStateEmitAt >= 400) || (now - lastStateEmitAt >= 2000)) {
            lastStateEmitAt = now;
            lastEmitKnb = curKnb;
            lastEmitGold = curGold;
            emitToHost('gameState', {
              ten: nm || window.__pcCharName || '',
              knb: curKnb,
              knbk: typeof d.st.knbk === 'number' ? d.st.knbk : null,
              luong: curGold,
              cap: typeof d.st.cap === 'number' ? d.st.cap : null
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
      var effectiveInterval = window.__vlmOrbitSpyActive ? Math.min(targetInterval, 40) : targetInterval;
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

  // 6. Optional light canvas paint optimization for ultra-low CPU & RAM
  // Preserves fillText/strokeText (used by enemy/player observer) and minimap <= 240px (used by Tower Orbit)
  if (${disableCanvasRender ? 'true' : 'false'}) {
    try {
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
              ctx.drawImage = function () {};
              ctx.putImageData = function () {};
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
