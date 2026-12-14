/**
 * Builds an evaluation snippet to inspect the page state and advance Login / Char Select / Kick recovery.
 */
export function buildLoginAndProbeScript({ username, password, charName = '', preferredServer = '' }) {
  return `(async function () {
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function norm(s) {
    return String(s || '').toLowerCase().normalize('NFC').replace(/\\s+/g, ' ').trim();
  }
  function isVis(el) {
    if (!el) return false;
    try {
      var cur = el;
      while (cur && cur !== document.body && cur !== document.documentElement) {
        if (cur.hidden) return false;
        if (cur.classList && cur.classList.contains('hidden')) return false;
        if (cur.getAttribute && cur.getAttribute('aria-hidden') === 'true') return false;
        var st = window.getComputedStyle ? getComputedStyle(cur) : null;
        if (st && (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0)) return false;
        cur = cur.parentElement;
      }
      if (typeof el.getClientRects === 'function') {
        return !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
      }
      return true;
    } catch (e) {
      return !!(el.offsetWidth || el.offsetHeight);
    }
  }
  function pickVis(ids) {
    for (var i = 0; i < ids.length; i++) {
      var el = document.getElementById(ids[i]);
      if (isVis(el)) return el;
    }
    return null;
  }
  function canClickCooled(key, ms) {
    var map = (window.__pcLoginCool = window.__pcLoginCool || {});
    var now = Date.now();
    if (map[key] && now - map[key] < (ms || 2500)) return false;
    map[key] = now;
    return true;
  }
  function readAuthError() {
    var sels = ['#ngErr', '#naErr', '#ngMsg', '#naMsg', '.ng-err', '.err-msg'];
    for (var i = 0; i < sels.length; i++) {
      var el = document.querySelector(sels[i]);
      if (isVis(el)) {
        var txt = String(el.textContent || '').replace(/\\s+/g, ' ').trim();
        if (txt && /lỗi|sai|không|thất bại|hết|khóa|chậm|quá|trùng|invalid|error/i.test(txt)) {
          return txt.slice(0, 140);
        }
      }
    }
    return '';
  }
  function realClick(el) {
    if (!el) return false;
    try { if (el.scrollIntoView) el.scrollIntoView({ block: 'center', inline: 'center' }); } catch (e) {}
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
  function findBtnByText(re, rootEl) {
    var scope = rootEl || document;
    var btns = scope.querySelectorAll('button, [role="button"], .btn');
    for (var i = 0; i < btns.length; i++) {
      var b = btns[i];
      if (!isVis(b) || b.disabled) continue;
      if (re.test(norm(b.innerText || b.textContent || ''))) return b;
    }
    return null;
  }

  // 1. Multi-session conflict modal (#ssHere "Chơi ở đây")
  var ssHere = document.getElementById('ssHere');
  if (isVis(ssHere)) {
    if (canClickCooled('ssHere', 2000)) realClick(ssHere);
    return { phase: 'KICK_RECOVERING', action: 'Bấm Chơi ở đây (#ssHere)' };
  }

  // 2. Forced notice modal (#fcOk)
  var fcOk = document.getElementById('fcOk');
  if (isVis(fcOk)) {
    if (canClickCooled('fcOk', 1500)) realClick(fcOk);
  }

  // 2b. Offline Uy Thac screen (#utBack "Vao lai game")
  var utBack = document.getElementById('utBack');
  if (isVis(utBack) && !utBack.disabled) {
    if (canClickCooled('utBack', 3000)) realClick(utBack);
    return { phase: 'LOGGING_IN', action: 'Rời Ủy Thác vào lại game (#utBack)' };
  }

  // 2c. H5 Maintenance overlay (#h5bt) & Connection Lost (#h5lost / #h5lGo)
  var h5Bt = document.getElementById('h5bt');
  if (isVis(h5Bt)) {
    return { phase: 'MAINTENANCE', action: 'Máy chủ đang bảo trì (#h5bt)' };
  }
  var h5Lost = document.getElementById('h5lost');
  if (isVis(h5Lost)) {
    var h5Go = document.getElementById('h5lGo');
    if (isVis(h5Go) && !h5Go.disabled && canClickCooled('h5lGo', 10000)) {
      realClick(h5Go);
    }
    return { phase: 'RETRYING', action: 'Kết nối lại máy chủ H5 (#h5lGo)', loginError: readAuthError() };
  }

  // 2d. New H5 Server Selection overlay (#svChon / #svOk) — checked BEFORE #ngStart!
  var svChon = document.getElementById('svChon');
  var svOk = document.getElementById('svOk');
  if (isVis(svChon) || isVis(svOk)) {
    var svScope = svChon || document;
    var foldSv = function (s) {
      return String(s || '').normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().replace(/\\s+/g, ' ').trim();
    };
    var wantSv = foldSv(${JSON.stringify(String(preferredServer || ''))});
    var svItems = Array.prototype.slice.call(svScope.querySelectorAll('[data-sv]'));
    var chosenSv = null;
    if (wantSv && svItems.length > 0) {
      var lockedMatch = null;
      for (var si = 0; si < svItems.length; si++) {
        var elSv = svItems[si];
        var svCode = foldSv(elSv.getAttribute('data-sv') || '');
        var svText = foldSv(elSv.textContent || '');
        if (svCode === wantSv || svText.indexOf(wantSv) >= 0) {
          if (elSv.classList && elSv.classList.contains('x')) {
            lockedMatch = elSv;
          } else {
            chosenSv = elSv;
            break;
          }
        }
      }
      if (!chosenSv && lockedMatch) {
        return {
          phase: 'SERVER_LOCKED',
          action: 'Máy chủ [' + ${JSON.stringify(String(preferredServer || ''))} + '] chưa mở / đang bảo trì',
          loginError: 'Máy chủ đã chọn chưa mở — dừng chờ 60s, không tự sang máy chủ khác'
        };
      }
    }
    if (!chosenSv) {
      chosenSv = svScope.querySelector('[data-sv].on:not(.x)') || svScope.querySelector('[data-sv]:not(.x)');
    }
    if (chosenSv && !(chosenSv.classList && chosenSv.classList.contains('on'))) {
      if (canClickCooled('svPick', 1200)) {
        realClick(chosenSv);
        await sleep(140);
      }
    }
    if (isVis(svOk) && !svOk.disabled && canClickCooled('svOk', 2500)) {
      realClick(svOk);
    }
    return {
      phase: 'SERVER_SELECT',
      action: 'Chọn máy chủ' + (wantSv ? ' (' + ${JSON.stringify(String(preferredServer || ''))} + ')' : '') + ' & xác nhận (#svOk)'
    };
  }

  // 3. NetGate / server reconnect retry buttons (#ngRetry, #sfRe)
  var retryBtn = pickVis(['ngRetry', 'sfRe']);
  if (retryBtn && !retryBtn.disabled) {
    if (canClickCooled('retry_' + retryBtn.id, 2500)) realClick(retryBtn);
    return { phase: 'RETRYING', action: 'Thử kết nối lại (#' + retryBtn.id + ')', loginError: readAuthError() };
  }

  // 4. Visible Login Form (#ngU/#ngP fullscreen NetGate OR #naU/#naP online account modal)
  var ngU = document.getElementById('ngU');
  var ngP = document.getElementById('ngP');
  var naU = document.getElementById('naU');
  var naP = document.getElementById('naP');
  var ngPair = isVis(ngU) && isVis(ngP);
  var naPair = !ngPair && isVis(naU) && isVis(naP);

  if (ngPair || naPair) {
    var uEl = ngPair ? ngU : naU;
    var pEl = ngPair ? ngP : naP;
    if (uEl.value !== ${JSON.stringify(username)}) setInputVal(uEl, ${JSON.stringify(username)});
    if (pEl.value !== ${JSON.stringify(password)}) setInputVal(pEl, ${JSON.stringify(password)});

    var submitBtn = ngPair
      ? (pickVis(['ngIn']) || findBtnByText(/đăng nhập|vào game|bắt đầu/i))
      : (pickVis(['naIn']) || findBtnByText(/đăng nhập|xác nhận/i));
    var errTxt = readAuthError();

    if (submitBtn && !submitBtn.disabled) {
      if (canClickCooled('loginSubmit', 4500)) {
        realClick(submitBtn);
      }
      return {
        phase: 'LOGGING_IN',
        action: 'Đã gửi đăng nhập (' + (ngPair ? '#ngIn' : '#naIn') + ')',
        loginError: errTxt
      };
    }
    return {
      phase: 'LOGGING_IN',
      action: 'Đang chờ xác thực máy chủ...',
      loginError: errTxt
    };
  }

  // 5. Character Select (#csel / #csGo) — checked BEFORE inGameHud!
  var cselEl = document.getElementById('csel');
  var csGoEl = document.getElementById('csGo');
  if (isVis(csGoEl) || isVis(cselEl)) {
    var ipDuUntil = 0;
    try { ipDuUntil = Number(localStorage.getItem('h5_ipdu') || 0) || 0; } catch (eIp) {}
    var ipFullToast = '';
    try {
      var warnEls = document.querySelectorAll('#toast, .toast, [class*="toast"], .cs-warn');
      for (var wi = 0; wi < warnEls.length; wi++) {
        if (!isVis(warnEls[wi])) continue;
        var wTxt = String(warnEls[wi].innerText || warnEls[wi].textContent || '').replace(/\\s+/g, ' ').trim();
        if (wTxt && /đã đủ số tài khoản đang chơi|tối đa.*tài khoản.*ip|ip_du/i.test(wTxt)) {
          ipFullToast = wTxt.slice(0, 140);
          break;
        }
      }
    } catch (eWarn) {}
    if ((ipDuUntil && ipDuUntil > Date.now()) || ipFullToast) {
      return {
        phase: 'IP_FULL',
        action: ipFullToast || 'IP này đã đủ số tài khoản đang chơi (ip_du)',
        loginError: ipFullToast || 'IP đã đủ 8 tài khoản đang chơi (ip_du)',
        ipFullUntil: ipDuUntil > Date.now() ? ipDuUntil : (Date.now() + 180000)
      };
    }

    var targetChar = norm(${JSON.stringify(charName)});
    var cardScope = isVis(cselEl) ? cselEl : document;
    var cards = cardScope.querySelectorAll('[data-slot], .cs-slot, .slot-card, .cs-card');
    var pickedCard = false;
    var hasSelected = false;
    for (var hc = 0; hc < cards.length; hc++) {
      if (!isVis(cards[hc])) continue;
      if (cards[hc].classList && (cards[hc].classList.contains('active') || cards[hc].classList.contains('selected') || cards[hc].classList.contains('on'))) {
        hasSelected = true;
        break;
      }
    }
    if (targetChar) {
      for (var c = 0; c < cards.length; c++) {
        if (!isVis(cards[c])) continue;
        if (norm(cards[c].innerText || cards[c].textContent || '').indexOf(targetChar) >= 0) {
          realClick(cards[c]);
          pickedCard = true;
          break;
        }
      }
    }
    if (!pickedCard && (!hasSelected || (csGoEl && csGoEl.disabled))) {
      for (var fc = 0; fc < cards.length; fc++) {
        var card = cards[fc];
        if (!isVis(card)) continue;
        var cTxt = norm(card.innerText || card.textContent || '');
        if (!cTxt || cTxt.indexOf('tạo mới') >= 0 || cTxt.indexOf('ô trống') >= 0) continue;
        realClick(card);
        pickedCard = true;
        break;
      }
    }
    if (pickedCard) await sleep(150);
    if (isVis(csGoEl) && !csGoEl.disabled && canClickCooled('csGo', 2500)) {
      realClick(csGoEl);
    }
    return { phase: 'CHAR_SELECT', action: 'Chọn nhân vật & vào game (#csGo)' };
  }

  // 6. NetGate Start / Splash (#ngStart or visible #netGate/#ngGate container)
  var ngStart = pickVis(['ngStart']);
  if (ngStart && !ngStart.disabled) {
    if (canClickCooled('ngStart', 2000)) realClick(ngStart);
    return { phase: 'SPLASH', action: 'Bấm Bắt đầu (#ngStart)' };
  }
  var ngGate = pickVis(['netGate', 'ngGate']);
  if (ngGate) {
    var gateBtn = findBtnByText(/bắt đầu|chơi ngay|vào game|đăng nhập|thử lại|tiếp tục/i, ngGate);
    if (gateBtn && canClickCooled('ngGateBtn', 2000)) {
      realClick(gateBtn);
    }
    return {
      phase: 'SPLASH',
      action: gateBtn ? ('Bấm ' + (gateBtn.textContent || '').trim()) : 'Đang chờ màn hình đăng nhập...',
      loginError: readAuthError()
    };
  }

  // Fallback for visible "Bắt đầu trò chơi" / "Chơi ngay" button inside #modal or splash overlay
  var globalStartBtn = findBtnByText(/bắt đầu trò chơi|bắt đầu ngay|chơi ngay/i, document);
  if (globalStartBtn && canClickCooled('globalStartBtn', 2000)) {
    realClick(globalStartBtn);
    return { phase: 'SPLASH', action: 'Bấm ' + (globalStartBtn.textContent || 'Bắt đầu trò chơi').trim() };
  }

  // 7. True IN_GAME check (ONLY when NO auth overlay is visible!)
  var netBtn = document.getElementById('netBtn');
  var tabs = document.getElementById('tabs');
  var mdEl = document.getElementById('modal');
  var mdOpenTxt = (mdEl && !mdEl.classList.contains('hidden')) ? norm(mdEl.innerText || mdEl.textContent || '') : '';
  var authModalLoading = !!(mdOpenTxt && (
    mdOpenTxt.indexOf('đang đăng nhập') >= 0 ||
    mdOpenTxt.indexOf('đang kết nối') >= 0 ||
    mdOpenTxt.indexOf('đang tải nhân vật') >= 0 ||
    mdOpenTxt.indexOf('bắt đầu trò chơi') >= 0
  ));
  if (authModalLoading) {
    return { phase: 'LOGGING_IN', action: 'Đang kết nối vào máy chủ...' };
  }

  var anyAuthBlocking = !!pickVis(['ngU', 'ngP', 'ngStart', 'ngIn', 'svChon', 'svOk', 'h5lost', 'h5bt', 'csel', 'csGo', 'sfRe', 'ngRetry', 'ssHere', 'netGate', 'ngGate', 'utBack']);
  var hasHudEl = !!(
    isVis(document.getElementById('hud')) ||
    isVis(document.getElementById('ktcBtn')) ||
    isVis(document.getElementById('giftBtn')) ||
    isVis(document.getElementById('bHp')) ||
    isVis(document.getElementById('modeSw')) ||
    isVis(document.getElementById('mswBtn')) ||
    isVis(tabs) ||
    (isVis(netBtn) && isVis(document.getElementById('t-char')))
  );
  var inGameHud = !anyAuthBlocking && document.readyState === 'complete' && hasHudEl;

  if (inGameHud) {
    if (mdOpenTxt && (mdOpenTxt.indexOf('ủy thác') >= 0 || mdOpenTxt.indexOf('rời mạng') >= 0) && !mdEl.querySelector('#utBack')) {
      var utClose = document.getElementById('mClose') || findBtnByText(/^đóng$|^nhận$|^xác nhận$/i, mdEl);
      if (utClose && canClickCooled('utModalClose', 2000)) realClick(utClose);
    }
    if (isVis(netBtn)) {
      var netTxt = norm(netBtn.textContent || '');
      if (netTxt.indexOf('chưa đăng nhập') >= 0 || netTxt === 'đăng nhập' || netTxt.indexOf('offline') >= 0) {
        if (canClickCooled('netBtnOpen', 4000)) realClick(netBtn);
        return { phase: 'OPENING_NET', action: 'Mở khung đăng nhập Cloud (#netBtn)' };
      }
    }

    var autoState = null;
    try {
      if (window.__vlmAuto && window.__vlmAuto.trangThai) {
        autoState = window.__vlmAuto.trangThai();
      }
    } catch (eAuto) {}

    var charText = '';
    var goldNum = 0;
    var knbNum = 0;
    var mapText = '';
    try {
      var stObj = window.__pcGameState || null;
      if (window.__pcCharName && norm(window.__pcCharName) !== 'võ lâm idle') {
        charText = String(window.__pcCharName).trim();
      } else if (stObj && (stObj.ten || stObj.name)) {
        var stNm = String(stObj.ten || stObj.name).trim();
        if (stNm && norm(stNm) !== 'võ lâm idle') charText = stNm;
      }
      if (!charText) {
        var nameEl = document.querySelector('#hName, #charName, .h-name, [data-char-name], #heroName');
        if (nameEl) {
          var rawName = (nameEl.textContent || '').trim();
          if (rawName && norm(rawName) !== 'võ lâm idle') charText = rawName;
        }
      }

      var parseAmt = function (raw) {
        var s = String(raw || '').trim();
        if (!s) return 0;
        var m = s.match(/([\\d.,]+)\\s*(v[ạa]n|[kmb])?/i);
        if (!m) return 0;
        var u = (m[2] || '').toLowerCase();
        var val = 0;
        if (u) {
          val = parseFloat(m[1].replace(/,/g, '.')) || 0;
          if (u === 'k') val *= 1e3;
          else if (u === 'm') val *= 1e6;
          else if (u === 'b') val *= 1e9;
          else val *= 1e4;
        } else {
          val = parseInt(m[1].replace(/[.,]/g, ''), 10) || 0;
        }
        return Math.max(0, Math.round(val));
      };

      if (stObj && typeof stObj.luong === 'number' && isFinite(stObj.luong) && stObj.luong > 0) {
        goldNum = Math.round(stObj.luong);
      } else {
        var goldEl = document.getElementById('gold');
        if (goldEl) {
          goldNum = parseAmt(goldEl.textContent || '');
        } else {
          var hudText = (document.getElementById('hud') || document.body).innerText || '';
          var mGold = hudText.match(/B[ạa]c[:\\s]*([\\d.,]+\\s*(?:v[ạa]n|[KMB])?)/i);
          if (mGold) goldNum = parseAmt(mGold[1]);
        }
      }

      if (stObj && typeof stObj.knb === 'number' && isFinite(stObj.knb) && stObj.knb >= 0) {
        knbNum = Math.round(stObj.knb);
      } else {
        var knbEl = document.getElementById('knbTop');
        if (knbEl) {
          knbNum = parseAmt(String(knbEl.textContent || '').split('🔒')[0]);
        } else {
          var hudKnbText = (document.getElementById('hud') || document.body).innerText || '';
          var mKnb = hudKnbText.match(/(?:KNB|Kim Nguyên Bảo)[:\\s]*([\\d.,]+\\s*(?:v[ạa]n|[KMB])?)/i);
          if (mKnb) knbNum = parseAmt(mKnb[1]);
        }
      }

      var stageEl = document.getElementById('stageLbl');
      if (stageEl) {
        mapText = (stageEl.textContent || '').replace(/^[^\\p{L}\\d]+/u, '').split('·')[0].trim();
      } else {
        var mapEl = document.querySelector('#mapName, .map-name, #hMap');
        if (mapEl) mapText = (mapEl.textContent || '').trim();
      }
    } catch (eHud) {}

    return {
      phase: 'IN_GAME',
      charName: charText,
      gold: goldNum,
      knb: knbNum,
      mapName: mapText,
      autoState: autoState
    };
  }

  // 8. Fallback splash / #netBtn
  var startBtn = findBtnByText(/bắt đầu trò chơi|bắt đầu|chơi ngay|vào game|tài khoản|đăng nhập/i);
  if (startBtn) {
    if (canClickCooled('splashStart', 2000)) realClick(startBtn);
    return { phase: 'SPLASH', action: 'Bấm ' + (startBtn.textContent || '').trim() };
  }

  if (isVis(netBtn) && !inGameHud) {
    if (canClickCooled('netBtnFallback', 4000)) realClick(netBtn);
    return { phase: 'OPENING_NET', action: 'Bấm #netBtn' };
  }

  return {
    phase: 'LOADING',
    title: document.title || '',
    readyState: document.readyState || '',
    loginError: readAuthError()
  };
})();
`;
}

/**
 * Cleanly logs out the online session before rotating to the next IP shift.
 */
export function buildCleanLogoutScript({ enableUyThac = false } = {}) {
  return `(async function () {
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function click(el) { if (el) { el.click(); return true; } return false; }

  var wantUyThac = ${enableUyThac ? 'true' : 'false'};
  if (wantUyThac) {
    try {
      var h5 = window.H5;
      var callFn = h5 && (typeof h5.cmd === 'function' ? h5.cmd : (typeof h5.call === 'function' ? h5.call : null));
      if (h5 && h5.inGame && callFn) {
        if (h5.st && h5.st.run && h5.st.run.mode) {
          try { await callFn.call(h5, 'mode.leave', {}); await sleep(500); } catch (eLv) {}
        }
        var dayLeft = (h5.st && h5.st.ut && typeof h5.st.ut.dayLeftSecs === 'number') ? h5.st.ut.dayLeftSecs : null;
        if (dayLeft === null || dayLeft >= 60) {
          var utRes = await callFn.call(h5, 'uythac.start', {});
          await sleep(300);
          try {
            var netObj = h5.G ? h5.G('NET') : null;
            if (netObj && netObj.sb && netObj.sb.auth) {
              netObj.loggingOut = true;
              await netObj.sb.auth.signOut();
            }
          } catch (eSo) {}
          return { loggedOut: true, uyThac: true, dayLeftSecs: (utRes && typeof utRes.dayLeftSecs === 'number') ? utRes.dayLeftSecs : 0 };
        }
      }
    } catch (eUt) {}
  }

  var netBtn = document.getElementById('u20mail') || document.getElementById('netBtn');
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

/**
 * Rapidly reads the in-game character name from vlm:st bridge or #u20mail Account tab.
 */
export function buildScanCharNameScript() {
  return `(async function () {
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function validName(raw) {
    var s = String(raw || '').trim();
    if (!s || s.toLowerCase() === 'võ lâm idle') return '';
    return s;
  }

  var quick = validName(window.__pcCharName || (window.__pcGameState && (window.__pcGameState.ten || window.__pcGameState.name)));
  if (quick) return { ok: true, charName: quick, source: 'bridge' };

  // Wait up to 2.5s for vlm:'st' state broadcast
  for (var w = 0; w < 10; w++) {
    await sleep(250);
    var polled = validName(window.__pcCharName || (window.__pcGameState && (window.__pcGameState.ten || window.__pcGameState.name)));
    if (polled) return { ok: true, charName: polled, source: 'bridge' };
  }

  // Fallback: open #u20mail -> Account tab [data-nt="acc"] and parse "Nhân vật đang chơi: <name> · ..."
  var onlineBtn = document.getElementById('u20mail') || document.getElementById('netBtn');
  if (!onlineBtn) return { ok: false, charName: '', source: 'no_button' };
  onlineBtn.click();
  await sleep(700);
  var accTab = document.querySelector('#netTabs [data-nt="acc"], [data-nt="acc"]');
  if (accTab) {
    accTab.click();
    await sleep(700);
  }
  var found = '';
  var md = document.getElementById('modal');
  if (md) {
    var txt = String(md.innerText || md.textContent || '').replace(/\\s+/g, ' ');
    var m = txt.match(/Nhân vật đang chơi[:\\s]+([^·\\n]+)/i);
    if (m) found = validName(m[1]);
  }
  var closeBtn = document.getElementById('mClose');
  if (closeBtn) {
    try { closeBtn.click(); } catch (e) {}
  }
  return { ok: Boolean(found), charName: found, source: 'acc_tab' };
})();
`;
}
