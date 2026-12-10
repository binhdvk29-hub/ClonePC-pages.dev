/**
 * Builds an evaluation snippet to inspect the page state and advance Login / Char Select / Kick recovery.
 */
export function buildLoginAndProbeScript({ username, password, charName = '' }) {
  return `(async function () {
  function norm(s) {
    return String(s || '').toLowerCase().normalize('NFC').replace(/\\s+/g, ' ').trim();
  }
  function isVis(el) {
    if (!el) return false;
    var st = window.getComputedStyle ? getComputedStyle(el) : null;
    if (st && (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0)) return false;
    return !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
  }
  function realClick(el) {
    if (!el) return false;
    try { el.scrollIntoView({ block: 'center', inline: 'center' }); } catch (e) {}
    try { el.click(); return true; } catch (e2) {}
    return false;
  }
  function setInputVal(el, val) {
    if (!el) return;
    try {
      var proto = window.HTMLInputElement && window.HTMLInputElement.prototype;
      var desc = proto ? Object.getOwnPropertyDescriptor(proto, 'value') : null;
      if (desc && desc.set) desc.set.call(el, val);
      else el.value = val;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    } catch (e) { el.value = val; }
  }
  function findBtnByText(re) {
    var btns = document.querySelectorAll('button, [role="button"], .btn');
    for (var i = 0; i < btns.length; i++) {
      var b = btns[i];
      if (!isVis(b) || b.disabled) continue;
      if (re.test(norm(b.innerText || b.textContent || ''))) return b;
    }
    return null;
  }

  // 1. Check multi-session conflict modal (#ssHere "Chơi ở đây")
  var ssHere = document.getElementById('ssHere');
  if (isVis(ssHere)) {
    realClick(ssHere);
    return { phase: 'KICK_RECOVERING', action: 'Clicked #ssHere (Chơi ở đây)' };
  }

  // 2. Check news/forced confirm modals (#fcOk)
  var fcOk = document.getElementById('fcOk');
  if (isVis(fcOk)) {
    realClick(fcOk);
  }

  // 3. Check if already in-game (bottom tabs #tabs or HUD #netBtn visible and no splash start button blocking)
  var netBtn = document.getElementById('netBtn');
  var tabs = document.getElementById('tabs');
  var inGameHud = !!(isVis(tabs) || (isVis(netBtn) && document.getElementById('t-char')));

  // Collect snapshot info when in game
  if (inGameHud) {
    var autoState = null;
    try {
      if (window.__vlmAuto && window.__vlmAuto.trangThai) {
        autoState = window.__vlmAuto.trangThai();
      }
    } catch (eAuto) {}

    // Try reading HUD char info cleanly from DOM
    var charText = '';
    var goldNum = 0;
    var knbNum = 0;
    var mapText = '';
    try {
      var nameEl = document.querySelector('#hName, #charName, .h-name, [data-char-name]');
      if (nameEl) charText = (nameEl.textContent || '').trim();
      var hudText = (document.getElementById('hud') || document.body).innerText || '';
      var mGold = hudText.match(/B[ạa]c[:\\s]*([\\d.,]+)\\s*([KMB])?/i);
      if (mGold) {
        var gBase = parseFloat(mGold[1].replace(/,/g, '')) || 0;
        var unit = (mGold[2] || '').toUpperCase();
        if (unit === 'K') gBase *= 1e3;
        else if (unit === 'M') gBase *= 1e6;
        else if (unit === 'B') gBase *= 1e9;
        goldNum = Math.round(gBase);
      }
      var mKnb = hudText.match(/(?:KNB|Kim Nguyên Bảo)[:\\s]*([\\d.,]+)/i);
      if (mKnb) knbNum = parseInt(mKnb[1].replace(/[.,]/g, ''), 10) || 0;
      var mapEl = document.querySelector('#mapName, .map-name, #hMap');
      if (mapEl) mapText = (mapEl.textContent || '').trim();
    } catch (eHud) {}

    // If not yet logged into cloud account (#netBtn says Chưa đăng nhập or modal #naU open), check!
    var naU = document.getElementById('naU');
    var naP = document.getElementById('naP');
    var naIn = document.getElementById('naIn');
    if (isVis(naU) && isVis(naP)) {
      if (naU.value !== ${JSON.stringify(username)}) setInputVal(naU, ${JSON.stringify(username)});
      if (naP.value !== ${JSON.stringify(password)}) setInputVal(naP, ${JSON.stringify(password)});
      if (isVis(naIn) && !naIn.disabled) {
        realClick(naIn);
        return { phase: 'LOGGING_IN_ONLINE', action: 'Submitted #naU/#naP online modal' };
      }
    }

    return {
      phase: 'IN_GAME',
      charName: charText,
      gold: goldNum,
      knb: knbNum,
      mapName: mapText,
      autoState: autoState
    };
  }

  // 4. Not in game yet: check character select (#csGo)
  var csGo = document.getElementById('csGo');
  if (isVis(csGo)) {
    var targetChar = norm(${JSON.stringify(charName)});
    if (targetChar) {
      var cards = document.querySelectorAll('[data-slot], .cs-slot, .slot-card');
      for (var c = 0; c < cards.length; c++) {
        if (norm(cards[c].innerText).indexOf(targetChar) >= 0) {
          realClick(cards[c]);
          break;
        }
      }
    }
    realClick(csGo);
    return { phase: 'CHAR_SELECT', action: 'Clicked #csGo' };
  }

  // 5. Check inline login form (#naU/#naP or #ngU/#ngP)
  var uEl = document.getElementById('naU') || document.getElementById('ngU');
  var pEl = document.getElementById('naP') || document.getElementById('ngP');
  if (isVis(uEl) && isVis(pEl)) {
    if (uEl.value !== ${JSON.stringify(username)}) setInputVal(uEl, ${JSON.stringify(username)});
    if (pEl.value !== ${JSON.stringify(password)}) setInputVal(pEl, ${JSON.stringify(password)});
    var submitBtn = document.getElementById('naIn') || document.getElementById('ngIn') || findBtnByText(/đăng nhập|vào game|bắt đầu/i);
    if (submitBtn) {
      realClick(submitBtn);
      return { phase: 'LOGGING_IN', action: 'Submitted login form' };
    }
  }

  // 6. Check splash / start button ("Bắt Đầu Trò Chơi" / "Đăng Nhập")
  var startBtn = findBtnByText(/bắt đầu trò chơi|chơi ngay|vào game|tài khoản|đăng nhập/i);
  if (startBtn) {
    realClick(startBtn);
    return { phase: 'SPLASH', action: 'Clicked ' + (startBtn.textContent || '').trim() };
  }

  // If netBtn is visible cleanly, click it so online login tab opens
  if (isVis(netBtn) && !inGameHud) {
    realClick(netBtn);
    return { phase: 'OPENING_NET', action: 'Clicked #netBtn' };
  }

  return { phase: 'LOADING', title: document.title || '' };
})();
`;
}

/**
 * Cleanly logs out the online session before rotating to the next IP shift.
 */
export function buildCleanLogoutScript() {
  return `(async function () {
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function click(el) { if (el) { el.click(); return true; } return false; }

  var netBtn = document.getElementById('netBtn');
  if (netBtn) {
    click(netBtn);
    await sleep(600);
  }
  var accTab = document.querySelector('#netTabs [data-nt="acc"]');
  if (accTab) {
    click(accTab);
    await sleep(600);
  }
  var btns = document.querySelectorAll('button, .btn');
  for (var i = 0; i < btns.length; i++) {
    var txt = (btns[i].textContent || '').toLowerCase();
    if (txt.indexOf('đăng xuất') >= 0 || txt.indexOf('thoát tài khoản') >= 0) {
      click(btns[i]);
      await sleep(500);
      break;
    }
  }
  var loY = document.getElementById('loY');
  if (loY) {
    click(loY);
    await sleep(700);
    return { loggedOut: true };
  }
  return { loggedOut: false };
})();
`;
}
