/**
 * Automation helpers for Clone -> Main resource funneling via In-Game Mail (`Y0("mail")`).
 * Transfers ONLY Unbound KNB (`Kim Nguyên Bảo không khóa`) and unlocked matching items.
 * Real DOM selectors verified against volamidle.pages.dev v1041:
 *  - #u20mail (or #netBtn) -> #netTabs [data-nt="mail"]
 *  - Unbound KNB display: #knbTop ("222k 🔒1700") and .ml-have ("có 2000 KNB")
 *  - Mail form: #nmTo, #nmGold, #nmNote, #nmGdOn (must stay UNCHECKED), #nmInv [data-uid], #nmSend
 *  - Main claim: #nmAll ("Nhận tất cả")
 */

const DEFAULT_CATEGORIES = ['dophotim'];

/**
 * Parses unbound KNB text such as "222k 🔒1700", "1.5M 🔒500", "12.5 vạn 🔒99", "0 🔒1698", "3500".
 * Locked KNB after `🔒` is strictly ignored.
 */
export function parseUnboundKnbText(rawText) {
  const left = String(rawText || '').split('🔒')[0].trim();
  if (!left) return 0;
  const m = left.match(/([\d.,]+)\s*(?:(v[ạa]n|[kmb])(?![a-zA-Z]))?/i);
  if (!m) return 0;
  const numStr = m[1];
  const unit = (m[2] || '').toLowerCase();
  let val = 0;
  if (unit) {
    val = parseFloat(numStr.replace(/,/g, '.')) || 0;
    if (unit === 'k') val *= 1e3;
    else if (unit === 'm') val *= 1e6;
    else if (unit === 'b') val *= 1e9;
    else val *= 1e4; // vạn
  } else {
    val = parseInt(numStr.replace(/[.,]/g, ''), 10) || 0;
  }
  return Math.max(0, Math.floor(val));
}

/**
 * Classifies an item display text / image path / CSS class into transfer funnel categories.
 */
export function matchTransferCategory(rawText, rawClassName = '', categories = DEFAULT_CATEGORIES, rawImgSrc = '') {
  const list = Array.isArray(categories) ? categories : DEFAULT_CATEGORIES;
  const cats = new Set(list.map((c) => String(c).toLowerCase()));
  if (cats.size === 0) return null;
  if (cats.has('all')) return 'all';

  const txt = String(rawText || '').toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd');
  const cls = String(rawClassName || '').toLowerCase();
  const img = String(rawImgSrc || '').toLowerCase();

  if (cats.has('vlmt') && (txt.includes('vo lam mat tich') || /\bvlmt\b/.test(txt) || /\/vlmt\./i.test(img))) return 'vlmt';
  if (cats.has('ttk') && (txt.includes('tay tuy kinh') || /\bttk\b/.test(txt) || /\/ttk\./i.test(img))) return 'ttk';
  if (cats.has('rngua') && (txt.includes('ruong ngua') || txt.includes('ruong chien ma') || txt.includes('tuong ma') || /rngua|horse/i.test(img))) return 'rngua';
  if (cats.has('hkmp') && (txt.includes('hoang kim mon phai') || /\bhkmp\b/.test(txt) || cls.includes('hkmp'))) return 'hkmp';
  if (cats.has('hk') && (txt.includes('hoang kim') || cls.includes('r-hk') || cls.includes('rar-gold') || /\br4\b/.test(cls))) return 'hk';
  if (cats.has('bk') && (txt.includes('bach kim') || cls.includes('r-bk') || cls.includes('platina') || /\br5\b/.test(cls))) return 'bk';
  if (cats.has('dophotim') && (txt.includes('do pho') || /\/dp[^/]*\./i.test(img))) return 'dophotim';
  if (cats.has('htbt') && (
    txt.includes('huyen tinh') || txt.includes('thuy tinh') ||
    txt.includes('tinh hong bao thach') || txt.includes('bao thach') ||
    /\/(thbt|dtbk|ht|ttsp)\./i.test(img)
  )) return 'htbt';
  return null;
}

/**
 * Builds an in-page script to send Unbound KNB and up to 10 matching unlocked items per Mail batch from Clone -> Main.
 * Strictly verifies post-send balance/inventory reduction before reporting success.
 */
export function buildCloneSendMailScript({
  targetMainCharName,
  keepKnb = 0,
  sendKnbThreshold = 1000,
  categories = DEFAULT_CATEGORIES,
  note = 'Auto PC'
}) {
  const safeCats = JSON.stringify(Array.isArray(categories) ? categories : DEFAULT_CATEGORIES);
  return `(async function () {
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function noAccent(s) {
    return String(s || '').toLowerCase().normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').replace(/đ/g, 'd').trim();
  }
  function parseUnboundKnb(raw) {
    var left = String(raw || '').split('🔒')[0].trim();
    if (!left) return 0;
    var m = left.match(/([\\d.,]+)\\s*(?:(v[ạa]n|[kmb])(?![a-zA-Z]))?/i);
    if (!m) return 0;
    var numStr = m[1];
    var unit = (m[2] || '').toLowerCase();
    var val = 0;
    if (unit) {
      val = parseFloat(numStr.replace(/,/g, '.')) || 0;
      if (unit === 'k') val *= 1e3;
      else if (unit === 'm') val *= 1e6;
      else if (unit === 'b') val *= 1e9;
      else val *= 1e4;
    } else {
      val = parseInt(numStr.replace(/[.,]/g, ''), 10) || 0;
    }
    return Math.max(0, Math.floor(val));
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
  function isVis(el) {
    if (!el) return false;
    try {
      var cur = el;
      while (cur && cur !== document.body && cur !== document.documentElement) {
        if (cur.hidden) return false;
        if (cur.classList && cur.classList.contains('hidden')) return false;
        var st = window.getComputedStyle ? getComputedStyle(cur) : null;
        if (st && (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0)) return false;
        cur = cur.parentElement;
      }
      return !!(el.offsetWidth || el.offsetHeight || (el.getClientRects && el.getClientRects().length));
    } catch (e) {
      return !!(el.offsetWidth || el.offsetHeight);
    }
  }
  function isLockedEl(el) {
    var html = el.innerHTML || '';
    var txt = el.textContent || '';
    return txt.indexOf('🔒') >= 0 || html.indexOf('lock') >= 0 || el.dataset.lock === '1';
  }
  function matchCat(labelText, imgSrc, clsRaw, cats) {
    if (!cats || !cats.length) return null;
    if (cats.indexOf('all') >= 0) return 'all';
    var txt = noAccent(labelText || '');
    var cls = String(clsRaw || '').toLowerCase();
    var img = String(imgSrc || '').toLowerCase();
    for (var i = 0; i < cats.length; i++) {
      var c = String(cats[i]).toLowerCase();
      if (c === 'vlmt' && (txt.indexOf('vo lam mat tich') >= 0 || /\\bvlmt\\b/.test(txt) || /\\/vlmt\\./i.test(img))) return 'vlmt';
      if (c === 'ttk' && (txt.indexOf('tay tuy kinh') >= 0 || /\\bttk\\b/.test(txt) || /\\/ttk\\./i.test(img))) return 'ttk';
      if (c === 'rngua' && (txt.indexOf('ruong ngua') >= 0 || txt.indexOf('chien ma') >= 0 || /rngua|horse/i.test(img))) return 'rngua';
      if (c === 'hkmp' && (txt.indexOf('hoang kim mon phai') >= 0 || /\\bhkmp\\b/.test(txt) || cls.indexOf('hkmp') >= 0)) return 'hkmp';
      if (c === 'hk' && (txt.indexOf('hoang kim') >= 0 || cls.indexOf('gold') >= 0 || cls.indexOf('r-hk') >= 0 || /\\br4\\b/.test(cls))) return 'hk';
      if (c === 'bk' && (txt.indexOf('bach kim') >= 0 || cls.indexOf('plat') >= 0 || cls.indexOf('r-bk') >= 0 || /\\br5\\b/.test(cls))) return 'bk';
      if (c === 'dophotim' && (txt.indexOf('do pho') >= 0 || /\\/dp[^/]*\\./i.test(img))) return 'dophotim';
      if (c === 'htbt' && (
        txt.indexOf('huyen tinh') >= 0 || txt.indexOf('thuy tinh') >= 0 ||
        txt.indexOf('tinh hong bao thach') >= 0 || txt.indexOf('bao thach') >= 0 ||
        /\\/(thbt|dtbk|ht|ttsp)\\./i.test(img)
      )) return 'htbt';
    }
    return null;
  }
  function readMailUnboundKnb() {
    if (window.__pcGameState && typeof window.__pcGameState.knb === 'number' && isFinite(window.__pcGameState.knb)) {
      return Math.max(0, Math.floor(window.__pcGameState.knb));
    }
    var haveEl = document.querySelector('#modal .ml-have, .ml-have');
    if (haveEl) {
      return parseUnboundKnb(haveEl.textContent || '');
    }
    var knbEl = document.getElementById('knbTop');
    if (knbEl) return parseUnboundKnb(knbEl.textContent || '');
    var topEl = document.getElementById('top');
    if (topEl) {
      var mTop = (topEl.innerText || '').match(/([\\d.,]+\\s*(?:v[ạa]n|[kmb])?)\\s*🔒/i);
      if (mTop) return parseUnboundKnb(mTop[1]);
    }
    return 0;
  }
  function readDomHaveKnb() {
    var haveEl = document.querySelector('#modal .ml-have, .ml-have');
    if (haveEl) return parseUnboundKnb(haveEl.textContent || '');
    return null;
  }
  function readMailError() {
    var els = document.querySelectorAll('#toast, .toast, #nmMsg, #nmErr, .err, .msg-err, #modal .err, #modal .warn');
    for (var i = 0; i < els.length; i++) {
      if (!isVis(els[i])) continue;
      var t = String(els[i].textContent || '').replace(/\\s+/g, ' ').trim();
      if (t && /lỗi|không|cần|thiếu|thẻ giao dịch|tối thiểu|chưa|quá|tự gửi|sai/i.test(t)) {
        return t.slice(0, 160);
      }
    }
    return '';
  }
  function closeModals() {
    var btns = document.querySelectorAll('#mClose, .mclose, [data-close-modal], .modal .close');
    for (var i = 0; i < btns.length; i++) {
      try { btns[i].click(); } catch (e) {}
    }
    try { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); } catch (e2) {}
  }

  var target = ${JSON.stringify(String(targetMainCharName || '').trim())};
  if (!target) return { ok: false, error: 'Chưa cấu hình tên nhân vật Chính nhận Thư' };

  var onlineBtn = document.getElementById('u20mail') || document.getElementById('netBtn');
  if (!onlineBtn) return { ok: false, error: 'Chưa vào game (#u20mail/#netBtn không tồn tại)' };
  onlineBtn.click();
  await sleep(750);

  var mailTab = document.querySelector('#netTabs [data-nt="mail"], [data-nt="mail"]');
  if (mailTab) {
    mailTab.click();
    await sleep(900);
  }

  var nmTo = document.getElementById('nmTo');
  var nmGold = document.getElementById('nmGold');
  var nmNote = document.getElementById('nmNote');
  var nmSend = document.getElementById('nmSend');
  var nmGdOn = document.getElementById('nmGdOn');
  if (!nmTo || !nmSend) {
    closeModals();
    return { ok: false, error: 'Không mở được khung gửi Thư (#nmTo/#nmSend thiếu)' };
  }

  // Ensure COD checkbox is UNCHECKED so Main receives free with 0% tax
  if (nmGdOn && nmGdOn.checked) {
    try { nmGdOn.click(); } catch (eGd) { nmGdOn.checked = false; }
    await sleep(80);
  }

  var knbBefore = readMailUnboundKnb();
  var domHaveBefore = readDomHaveKnb();
  if (domHaveBefore !== null && domHaveBefore < knbBefore) knbBefore = domHaveBefore;

  var keepK = ${Math.max(0, Number(keepKnb) || 0)};
  var thresholdK = ${Math.max(0, Number(sendKnbThreshold) || 0)};
  var knbToSend = 0;
  if (knbBefore > Math.max(keepK, thresholdK)) {
    knbToSend = knbBefore - keepK;
  }

  // Inspect #nmInv [data-uid] items using selection summary box + tooltip + image/class hints
  var cats = ${safeCats};
  var nmInv = document.getElementById('nmInv');
  var selBox = document.getElementById('nmSel') || (nmInv ? nmInv.nextElementSibling : null);
  function getSelText() {
    return selBox ? String(selBox.textContent || '').replace(/\\s+/g, ' ').trim() : '';
  }
  function getTipText() {
    var tip = document.querySelector('#tip, .tip, .tooltip');
    return (tip && isVis(tip)) ? String(tip.textContent || '').replace(/\\s+/g, ' ').trim() : '';
  }

  var invNodes = Array.prototype.slice.call(document.querySelectorAll('#nmInv [data-uid]'));
  var invCountBefore = invNodes.length;
  var selected = [];
  var scanStartAt = Date.now();

  for (var i = 0; i < invNodes.length && selected.length < 10; i++) {
    if (Date.now() - scanStartAt > 14000) break;
    var node = invNodes[i];
    if (isLockedEl(node)) continue;
    var imgEl = node.querySelector('img');
    var imgSrc = imgEl ? (imgEl.getAttribute('src') || '') : '';
    var titleTxt = node.getAttribute('title') || node.getAttribute('aria-label') || node.getAttribute('data-name') || node.getAttribute('data-tip') || '';
    var nodeTxt = String(node.textContent || '').replace(/\\s+/g, ' ').trim();
    var knownLabel = [titleTxt, nodeTxt].join(' ').trim();

    // Fast pre-check from DOM metadata/img before spending ~80-120ms clicking to probe tooltip
    var preMatched = matchCat(knownLabel, imgSrc, node.className, cats);
    if (preMatched) {
      node.click();
      await sleep(35);
      selected.push({ uid: node.dataset.uid, label: (titleTxt || nodeTxt || imgSrc || node.dataset.uid).slice(0, 60) });
      continue;
    }
    // If DOM attribute/title already reveals a specific item name (>= 6 chars), skip pointless click-probe
    if (titleTxt && titleTxt.trim().length >= 6) {
      continue;
    }

    var beforeSel = getSelText();
    // Click to preview selection label in selBox/tooltip
    node.click();
    await sleep(45);
    var afterSel = getSelText();
    var addedLabel = titleTxt || getTipText();
    if (afterSel && afterSel !== beforeSel && afterSel.indexOf('Chưa chọn món nào') < 0) {
      if (beforeSel.indexOf('Chưa chọn món nào') >= 0 || !beforeSel) {
        addedLabel = afterSel;
      } else if (afterSel.length > beforeSel.length) {
        addedLabel = afterSel.slice(beforeSel.length).replace(/^[,·\\s]+/, '').trim();
      }
    }
    var combinedLabel = [addedLabel, nodeTxt].join(' ').trim();
    if (matchCat(combinedLabel, imgSrc, node.className, cats)) {
      selected.push({ uid: node.dataset.uid, label: (addedLabel || imgSrc || node.dataset.uid).slice(0, 60) });
    } else {
      // Deselect non-matching item
      node.click();
      await sleep(30);
    }
  }

  if (knbToSend <= 0 && selected.length === 0) {
    closeModals();
    return {
      ok: true,
      skipped: true,
      reason: 'Không có KNB không khóa dư hoặc vật phẩm cần dồn',
      sentKnb: 0,
      sentItems: 0,
      knbAfter: knbBefore
    };
  }

  setInputVal(nmTo, target);
  if (nmGold) setInputVal(nmGold, knbToSend > 0 ? String(knbToSend) : '');
  if (nmNote) setInputVal(nmNote, ${JSON.stringify(String(note || 'Auto PC'))});
  await sleep(100);
  nmSend.click();
  await sleep(500);

  // ALWAYS check for confirmation modal (both for KNB-only and item transfers)
  var cfBtn = document.querySelector('#cfY, #cfOk, #x1Ok, #mOk');
  if (cfBtn && isVis(cfBtn) && !cfBtn.disabled) {
    cfBtn.click();
  } else {
    var modalBtns = document.querySelectorAll('button, .btn');
    for (var b = 0; b < modalBtns.length; b++) {
      var bt = (modalBtns[b].textContent || '').replace(/\\s+/g, ' ').trim();
      if (modalBtns[b] !== nmSend && isVis(modalBtns[b]) && !modalBtns[b].disabled &&
          /^(gửi|gửi thư|xác nhận|đồng ý|ok)$/i.test(bt)) {
        modalBtns[b].click();
        break;
      }
    }
  }

  // Strictly verify post-send balance/inventory reduction up to 3.2s
  var knbNow = knbBefore;
  var invCountNow = invCountBefore;
  var errMsg = '';
  var formCleared = false;
  var waitDeadline = Date.now() + 3200;
  while (Date.now() < waitDeadline) {
    await sleep(250);
    var curStateKnb = readMailUnboundKnb();
    var curDomKnb = readDomHaveKnb();
    knbNow = (curDomKnb !== null && curDomKnb < curStateKnb) ? curDomKnb : curStateKnb;
    invCountNow = document.querySelectorAll('#nmInv [data-uid]').length;
    formCleared = (nmGold && nmGold.value === '') || (nmTo && nmTo.value === '');
    errMsg = readMailError();
    if (errMsg || (knbToSend > 0 && knbNow < knbBefore) || (selected.length > 0 && invCountNow < invCountBefore)) {
      break;
    }
  }

  var actualSentKnb = knbToSend > 0 ? Math.min(knbToSend, Math.max(0, knbBefore - knbNow)) : 0;
  var actualSentItems = selected.length > 0 ? Math.max(0, Math.min(selected.length, invCountBefore - invCountNow)) : 0;
  if (actualSentItems === 0 && selected.length > 0 && formCleared && !errMsg && (knbToSend === 0 || actualSentKnb > 0)) {
    actualSentItems = selected.length;
  }

  closeModals();

  if (actualSentKnb === 0 && actualSentItems === 0) {
    return {
      ok: false,
      skipped: false,
      error: errMsg || 'Gửi thư không thành công (KNB & vật phẩm không giảm — kiểm tra Thẻ Giao Dịch hoặc tên nhân vật nhận)',
      sentKnb: 0,
      sentItems: 0,
      knbAfter: knbNow
    };
  }

  return {
    ok: true,
    skipped: false,
    sentKnb: actualSentKnb,
    sentItems: actualSentItems,
    knbAfter: knbNow,
    items: selected
  };
})();
`;
}

/**
 * Builds an in-page script for the Main account to claim all incoming mail (`#nmAll`).
 */
export function buildMainClaimMailScript() {
  return `(async function () {
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function closeModals() {
    var btns = document.querySelectorAll('#mClose, .mclose, [data-close-modal], .modal .close');
    for (var i = 0; i < btns.length; i++) { try { btns[i].click(); } catch (e) {} }
    try { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); } catch (e2) {}
  }

  var onlineBtn = document.getElementById('u20mail') || document.getElementById('netBtn');
  if (!onlineBtn) return { ok: false, error: 'Chưa vào game (#u20mail/#netBtn thiếu)' };
  onlineBtn.click();
  await sleep(750);

  var mailTab = document.querySelector('#netTabs [data-nt="mail"], [data-nt="mail"]');
  if (mailTab) {
    mailTab.click();
    await sleep(900);
  }

  var mailCount = document.querySelectorAll('[data-take]').length;
  var nmAll = document.getElementById('nmAll');
  if (!mailCount || !nmAll) {
    closeModals();
    return { ok: true, claimed: 0, message: 'Không có thư mới' };
  }

  nmAll.click();
  await sleep(1600);
  var remaining = document.querySelectorAll('[data-take]').length;
  closeModals();
  return {
    ok: true,
    claimed: Math.max(0, mailCount - remaining),
    remaining: remaining
  };
})();
`;
}
