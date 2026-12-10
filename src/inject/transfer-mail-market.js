/**
 * Automation helpers for Clone -> Main resource funneling via In-Game Mail (`Y0("mail")`).
 * Uses real DOM selectors verified against volam-free-idle-main/src/client/online/auth-chat-and-market-03.js:
 *  - #netBtn -> #netTabs [data-nt="mail"]
 *  - #nmTo, #nmGold, #nmNote, #nmInv [data-uid], #nmSend, confirmation modal button "Gửi"
 *  - Main claim: #nmAll ("Nhận tất cả")
 */

const DEFAULT_CATEGORIES = ['vlmt', 'ttk', 'rngua', 'hkmp', 'hk', 'bk', 'dophotim'];

/**
 * Classifies an item DOM node's display text/HTML into transfer funnel categories.
 */
export function matchTransferCategory(rawText, rawClassName = '', categories = DEFAULT_CATEGORIES) {
  const cats = new Set((categories || DEFAULT_CATEGORIES).map((c) => String(c).toLowerCase()));
  if (cats.has('all')) return 'all';

  const txt = String(rawText || '').toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd');
  const cls = String(rawClassName || '').toLowerCase();

  if (cats.has('vlmt') && (txt.includes('vo lam mat tich') || /\bvlmt\b/.test(txt))) return 'vlmt';
  if (cats.has('ttk') && (txt.includes('tay tuy kinh') || /\bttk\b/.test(txt))) return 'ttk';
  if (cats.has('rngua') && (txt.includes('ruong ngua') || txt.includes('ruong chien ma') || txt.includes('tuong ma'))) return 'rngua';
  if (cats.has('hkmp') && (txt.includes('hoang kim mon phai') || /\bhkmp\b/.test(txt) || cls.includes('hkmp'))) return 'hkmp';
  if (cats.has('hk') && (txt.includes('hoang kim') || cls.includes('r-hk') || cls.includes('rar-gold'))) return 'hk';
  if (cats.has('bk') && (txt.includes('bach kim') || cls.includes('r-bk') || cls.includes('platina'))) return 'bk';
  if (cats.has('dophotim') && (txt.includes('do pho') || txt.includes('huyen tinh') || txt.includes('thuy tinh') || txt.includes('tinh hong bao thach'))) return 'dophotim';
  return null;
}

/**
 * Builds an in-page script to send Gold and up to 10 matching unlocked items per Mail batch from Clone -> Main.
 */
export function buildCloneSendMailScript({
  targetMainCharName,
  keepGold = 500000,
  sendGoldThreshold = 1000000,
  categories = DEFAULT_CATEGORIES,
  note = 'Auto PC'
}) {
  const safeCats = JSON.stringify(categories || DEFAULT_CATEGORIES);
  return `(async function () {
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function noAccent(s) {
    return String(s || '').toLowerCase().normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').replace(/đ/g, 'd').trim();
  }
  function isLockedEl(el) {
    var html = el.innerHTML || '';
    var txt = el.textContent || '';
    return txt.indexOf('🔒') >= 0 || html.indexOf('lock') >= 0 || el.dataset.lock === '1';
  }
  function matchCat(el, cats) {
    if (!cats || !cats.length) return null;
    if (cats.indexOf('all') >= 0) return 'all';
    var txt = noAccent(el.textContent || '');
    var cls = String(el.className || '').toLowerCase();
    for (var i = 0; i < cats.length; i++) {
      var c = String(cats[i]).toLowerCase();
      if (c === 'vlmt' && (txt.indexOf('vo lam mat tich') >= 0 || /\\bvlmt\\b/.test(txt))) return 'vlmt';
      if (c === 'ttk' && (txt.indexOf('tay tuy kinh') >= 0 || /\\bttk\\b/.test(txt))) return 'ttk';
      if (c === 'rngua' && (txt.indexOf('ruong ngua') >= 0 || txt.indexOf('chien ma') >= 0)) return 'rngua';
      if (c === 'hkmp' && (txt.indexOf('hoang kim mon phai') >= 0 || /\\bhkmp\\b/.test(txt))) return 'hkmp';
      if (c === 'hk' && (txt.indexOf('hoang kim') >= 0 || cls.indexOf('gold') >= 0)) return 'hk';
      if (c === 'bk' && (txt.indexOf('bach kim') >= 0 || cls.indexOf('plat') >= 0)) return 'bk';
      if (c === 'dophotim' && (txt.indexOf('do pho') >= 0 || txt.indexOf('huyen tinh') >= 0 || txt.indexOf('thuy tinh') >= 0 || txt.indexOf('bao thach') >= 0)) return 'dophotim';
    }
    return null;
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

  var netBtn = document.getElementById('netBtn');
  if (!netBtn) return { ok: false, error: 'Chưa vào game (#netBtn không tồn tại)' };
  netBtn.click();
  await sleep(750);

  var mailTab = document.querySelector('#netTabs [data-nt="mail"]');
  if (mailTab) {
    mailTab.click();
    await sleep(900);
  }

  var nmTo = document.getElementById('nmTo');
  var nmGold = document.getElementById('nmGold');
  var nmNote = document.getElementById('nmNote');
  var nmSend = document.getElementById('nmSend');
  if (!nmTo || !nmSend) {
    closeModals();
    return { ok: false, error: 'Không mở được khung gửi Thư (#nmTo/#nmSend thiếu)' };
  }

  // Parse current gold from HUD/body text
  var curGold = 0;
  try {
    var hudText = (document.getElementById('hud') || document.body).innerText || '';
    var mg = hudText.match(/B[ạa]c[:\\s]*([\\d.,]+)\\s*([KMB])?/i);
    if (mg) {
      var v = parseFloat(mg[1].replace(/,/g, '')) || 0;
      var u = (mg[2] || '').toUpperCase();
      if (u === 'K') v *= 1e3; else if (u === 'M') v *= 1e6; else if (u === 'B') v *= 1e9;
      curGold = Math.floor(v);
    }
  } catch (eG) {}

  var keepG = ${Math.max(0, Number(keepGold) || 0)};
  var thresholdG = ${Math.max(0, Number(sendGoldThreshold) || 0)};
  var goldToSend = 0;
  if (curGold > Math.max(keepG, thresholdG)) {
    goldToSend = curGold - keepG;
  }

  var cats = ${safeCats};
  var invNodes = Array.prototype.slice.call(document.querySelectorAll('#nmInv [data-uid]'));
  var selected = [];
  for (var i = 0; i < invNodes.length && selected.length < 10; i++) {
    var node = invNodes[i];
    if (isLockedEl(node)) continue;
    if (matchCat(node, cats)) {
      node.click();
      selected.push({ uid: node.dataset.uid, label: (node.textContent || '').trim().slice(0, 48) });
      await sleep(80);
    }
  }

  if (goldToSend <= 0 && selected.length === 0) {
    closeModals();
    return { ok: true, skipped: true, reason: 'Không có Bạc dư hoặc vật phẩm cần dồn', sentGold: 0, sentItems: 0 };
  }

  nmTo.value = target;
  if (nmGold) nmGold.value = goldToSend > 0 ? String(goldToSend) : '';
  if (nmNote) nmNote.value = ${JSON.stringify(String(note || 'Auto PC'))};
  nmSend.click();
  await sleep(650);

  // If items were selected, game pops X1 confirmation modal with button "Gửi"
  if (selected.length > 0) {
    var modalBtns = document.querySelectorAll('button, .btn');
    for (var b = 0; b < modalBtns.length; b++) {
      var bt = (modalBtns[b].textContent || '').trim();
      if (modalBtns[b] !== nmSend && (bt === 'Gửi' || bt === 'Xác nhận' || bt === 'Đồng ý')) {
        modalBtns[b].click();
        await sleep(900);
        break;
      }
    }
  } else {
    await sleep(900);
  }

  closeModals();
  return {
    ok: true,
    skipped: false,
    sentGold: goldToSend,
    sentItems: selected.length,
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

  var netBtn = document.getElementById('netBtn');
  if (!netBtn) return { ok: false, error: 'Chưa vào game (#netBtn thiếu)' };
  netBtn.click();
  await sleep(750);

  var mailTab = document.querySelector('#netTabs [data-nt="mail"]');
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
