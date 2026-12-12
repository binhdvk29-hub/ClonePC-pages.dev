let state = {
  schedulerRunning: false,
  settings: {},
  proxyGroups: [],
  accounts: [],
  shifts: [],
  logs: []
};

let editMode = { kind: 'account', accountId: null };
let pinRunningTop = false;
try { pinRunningTop = localStorage.getItem('vlm_pin_running_top') === '1'; } catch {}
let dragAccountId = null;

async function api(url, method = 'GET', body = null) {
  const opts = { method, headers: {} };
  if (body !== null) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  const res = await fetch(url, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data;
}

function fmtNum(n) {
  const num = Number(n || 0);
  if (!num) return '0';
  if (num >= 1e9) return (num / 1e9).toFixed(2) + 'B';
  if (num >= 1e6) return (num / 1e6).toFixed(2) + 'M';
  if (num >= 1e3) return (num / 1e3).toFixed(1) + 'K';
  return String(num);
}

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function statusBadge(st) {
  if (st === 'RUNNING') return `<span class="badge b-run">Đang cày</span>`;
  if (st === 'TRANSFERRING') return `<span class="badge b-warn">Đang dồn Thư</span>`;
  if (st === 'STARTING' || st === 'LOGGING_IN') return `<span class="badge b-warn">${esc(st)}</span>`;
  if (st === 'PAUSED_VISIBLE') return `<span class="badge b-main">Đang xem cửa sổ</span>`;
  if (st === 'ERROR') return `<span class="badge b-err">Lỗi</span>`;
  return `<span class="badge b-off">Đang dừng</span>`;
}

function renderAll() {
  const accounts = state.accounts || [];
  const running = accounts.filter((a) => ['RUNNING', 'LOGGING_IN', 'STARTING', 'TRANSFERRING'].includes(a.runtime?.status));
  const totalHeap = accounts.reduce((s, a) => s + (Number(a.runtime?.heapMb) || 0), 0);
  const totalKnbSent = accounts.reduce((s, a) => s + (Number(a.stats?.totalKnbSent) || 0), 0);
  const totalItemsSent = accounts.reduce((s, a) => s + (Number(a.stats?.totalItemsSent) || 0), 0);
  const mains = accounts.filter((a) => a.role === 'MAIN');
  const sys = state.system || {};
  const ramPct = Number(sys.ramPercent || 0);
  const ramColor = ramPct >= 85 ? 'var(--red)' : ramPct >= 72 ? 'var(--accent)' : 'var(--green)';
  const ramMainText = sys.totalRamGb
    ? `<span style="color:${ramColor}">${sys.usedRamGb} / ${sys.totalRamGb} GB (${ramPct}%)</span>`
    : `${totalHeap.toFixed(1)} MB`;
  const engLabel = sys.activeEngine === 'chrome-headless-shell'
    ? 'Headless-Shell'
    : (sys.activeEngine === 'msedge' ? 'Edge' : (sys.activeEngine || 'Browser'));
  const realPerTab = sys.perTabRealMb ? ` (~${sys.perTabRealMb} MB/tab)` : '';
  const ramSubText = sys.totalRamGb
    ? `${engLabel}: ${sys.browserPrivateMb || 0} MB${realPerTab} • JS Heap: ${totalHeap.toFixed(0)} MB`
    : (state.settings?.headless !== false ? 'Headless + Chặn ảnh/âm thanh' : 'Chế độ có giao diện');

  const qSum = state.queueSummary || {};
  const bossInfo = qSum.bossHk || {};
  const towerEvalTxt = (qSum.towerTotalCount > 0)
    ? (qSum.towerEvalReady
      ? ` • 🏁 Đã xếp hạng tốc Tháp`
      : ` • 📊 Đang đo tốc Tháp (đánh giá sau ~${qSum.towerEvalHoursLeft ?? 24}h)`)
    : '';
  const phaseSub = qSum.phase === 'DAILY'
    ? `Pha 1 HĐ ngày: <b>${qSum.dailyDoneCount ?? qSum.farmDoneCount ?? 0}/${qSum.dailyTotalCount ?? qSum.totalEnabled}</b>${towerEvalTxt}`
    : (qSum.phase === 'TOWER'
      ? `Pha 2 🗼 Tháp: <b>${qSum.towerDoneCount || 0}/${qSum.towerTotalCount || 0}</b>${qSum.topTowerFpm > 0 ? ` • Top ${qSum.topTowerFpm}t/p` : ''}${towerEvalTxt}`
      : `Xong ngày: <b>${qSum.farmDoneCount || 0}/${qSum.totalEnabled}</b>${towerEvalTxt}`);
  const queueSub = qSum.totalEnabled
    ? `${phaseSub} (${qSum.schedulerMode === 'FIXED_SHIFT' ? 'Xoay ca' : 'Cuốn chiếu'})`
    : (state.schedulerRunning ? '🟢 Hệ thống đang chạy' : '⚪ Chế độ chờ');
  const avgSecText = bossInfo.avgKillSec > 0 ? ` • TB ${bossInfo.avgKillSec}s/acc` : '';
  const todayKillText = bossInfo.totalKillsToday > 0 ? ` • Hạ hôm nay: <b>${bossInfo.totalKillsToday}</b> lượt${avgSecText}` : '';
  const bossSub = (bossInfo.active && !bossInfo.completedEarly)
    ? `👹 Boss HK <b>${esc(bossInfo.label)}</b> (${bossInfo.doneCount || 0}/${bossInfo.totalEnabled || 0} xong • còn ${bossInfo.minutesRemaining ?? '?'}p${avgSecText} • Luyện công tổ đội)`
    : (bossInfo.nextLabel ? `👹 Boss HK kế: ${esc(bossInfo.nextLabel)} (còn ${bossInfo.minutesUntilNext ?? '?'}p)${todayKillText}` : `Giới hạn: ${state.effectiveMaxConcurrentTabs ? `${state.effectiveMaxConcurrentTabs} tab` : (state.settings?.maxConcurrentTabs ? `${state.settings.maxConcurrentTabs} tab` : 'Theo nhóm IP ≤ 8/IP')}`);

  document.getElementById('statsGrid').innerHTML = `
    <div class="card">
      <div class="stat-label">Tổng Tài Khoản</div>
      <div class="stat-val">${accounts.length} <span style="font-size:13px;color:var(--muted)">(${mains.length} Chính / ${accounts.length - mains.length} Clone)</span></div>
      <div class="stat-sub">${state.schedulerRunning ? '🟢 Đang chạy' : '⚪ Chế độ chờ'} • ${queueSub}</div>
    </div>
    <div class="card">
      <div class="stat-label">Đang Online &amp; Boss HK</div>
      <div class="stat-val">${running.length} tab</div>
      <div class="stat-sub">${bossSub}</div>
    </div>
    <div class="card">
      <div class="stat-label">RAM Máy (PC)</div>
      <div class="stat-val">${ramMainText}</div>
      <div class="stat-sub">${ramSubText}</div>
    </div>
    <div class="card">
      <div class="stat-label">Tổng Đã Dồn Về Main</div>
      <div class="stat-val">${fmtNum(totalKnbSent)} KNB</div>
      <div class="stat-sub">+ ${totalItemsSent} vật phẩm quý qua Hòm thư <button class="sm" id="btnResetTransferStats" style="margin-left:6px;padding:1px 6px;">🗑 Reset</button></div>
    </div>
  `;

  // Proxy & Shift bar
  const shifts = state.shifts || [];
  const autoWarp = state.autoWarp || {};
  const warpExtraChips = [];
  if (autoWarp.state === 'PREPARING') {
    warpExtraChips.push(`
      <div class="proxy-chip">
        <div>
          <div style="font-weight:700">☁️ Auto-WARP miễn phí</div>
          <div class="muted">⏳ Đang khởi tạo &amp; kiểm tra IPv4 riêng...</div>
        </div>
      </div>
    `);
  } else if (autoWarp.activeCount === 0 && autoWarp.lastError && Boolean(state.settings?.autoWarpEnabled)) {
    warpExtraChips.push(`
      <div class="proxy-chip">
        <div>
          <div style="font-weight:700">☁️ Auto-WARP dự phòng</div>
          <div class="muted" title="${esc(autoWarp.lastError)}">⚠️ ${esc(autoWarp.lastError)} → Xoay ca IP Gốc ≤ 8 acc</div>
        </div>
      </div>
    `);
  }
  document.getElementById('proxyStrip').innerHTML = shifts.map((sh) => {
    const warn = sh.onlineCount >= sh.cap ? 'full' : '';
    const rotateBtn = sh.needsRotation && sh.totalShifts > 1
      ? `<button class="sm info" data-rotate="${esc(sh.groupId)}">🔄 Đổi Ca (${sh.currentShiftIdx + 1}/${sh.totalShifts})</button>`
      : '';
    return `
      <div class="proxy-chip ${warn}">
        <div>
          <div style="font-weight:700">${esc(sh.groupName)} ${sh.proxyUrl ? `<span class="muted">(${esc(sh.proxyUrl)})</span>` : ''}</div>
          <div class="muted">Online: <b>${sh.onlineCount}/${sh.cap}</b> | Tổng gán: ${sh.totalAccounts} acc</div>
        </div>
        ${rotateBtn}
      </div>
    `;
  }).concat(warpExtraChips).join('');

  const chkPinEl = document.getElementById('chkPinRunningTop');
  if (chkPinEl) chkPinEl.checked = pinRunningTop;
  document.getElementById('accCountHint').textContent = `${accounts.length} tài khoản đã lưu`;

  const savedIdxMap = new Map(accounts.map((a, i) => [a.id, i]));
  const isOnlineStatus = (st) => ['RUNNING', 'LOGGING_IN', 'STARTING', 'TRANSFERRING', 'PAUSED_VISIBLE'].includes(st);
  const displayAccounts = pinRunningTop
    ? [...accounts].sort((a, b) => {
        const oa = isOnlineStatus(a.runtime?.status) ? 0 : 1;
        const ob = isOnlineStatus(b.runtime?.status) ? 0 : 1;
        if (oa !== ob) return oa - ob;
        return (savedIdxMap.get(a.id) ?? 0) - (savedIdxMap.get(b.id) ?? 0);
      })
    : accounts;

  const pxMap = new Map((state.proxyGroups || []).map((g) => [g.id, g]));
  document.getElementById('accountsTbody').innerHTML = displayAccounts.map((acc) => {
    const rt = acc.runtime || {};
    const px = pxMap.get(acc.proxyGroupId || 'direct');
    const isOnline = ['RUNNING', 'LOGGING_IN', 'STARTING', 'TRANSFERRING'].includes(rt.status);
    const savedIdx = savedIdxMap.get(acc.id) ?? 0;
    const lockMove = pinRunningTop;
    const vnDate = state.queueSummary?.vnDate || '';
    const isDoneToday = Boolean(vnDate && acc.dailyProgress?.farmDoneDate === vnDate);
    const tel = rt.telemetry || {};
    const dtTxt = tel.daTauQuest ? `DT: ${esc(tel.daTauQuest)}` : '';
    const pbVal = tel.pbSummary || (typeof tel.pbDone === 'boolean' ? (tel.pbDone ? 'Xong' : 'Chưa') : '');
    const pbTxt = pbVal ? ` | PB: ${esc(pbVal)}` : '';
    const knbTxt = tel.knbSummary ? ` | KNB: ${esc(tel.knbSummary)}` : '';
    const dhbBagSuffix = Number(tel.dhbInBag || 0) > 0 ? ` (túi ${Number(tel.dhbInBag || 0)})` : '';
    const dhbTxt = tel.daiHongBao ? ` | ĐHB: ${esc(tel.daiHongBao)}${dhbBagSuffix}` : '';
    const tbkTxt = (acc.autoConfig?.tbk && tel.tbkSummary) ? ` | TBK: ${esc(tel.tbkSummary)}` : '';
    const stTxt = (acc.autoConfig?.st && tel.stSummary) ? ` | ST: ${esc(tel.stSummary)}` : '';
    const ldTxt = (acc.autoConfig?.lienDau && tel.lienDauSummary) ? ` | LD: ${esc(tel.lienDauSummary)}` : '';
    const hkTxt = tel.bossHoangKim ? ` | HK: ${esc(tel.bossHoangKim)}` : '';
    const waitList = Array.isArray(rt.waitingFor) ? rt.waitingFor : [];
    const waitTxt = rt.status === 'RUNNING' && waitList.length > 0
      ? `<span class="muted">${acc.keepRunningAfterDaily ? '⏳ Đang làm (xong giữ chạy)' : '⏳ Chờ để out'}: ${esc(waitList.join(', '))}</span>`
      : '';
    const keepBadge = acc.keepRunningAfterDaily && isDoneToday && rt.status === 'RUNNING'
      ? `<span class="badge b-main" style="margin-right:4px">📌 Đang giữ chạy</span>`
      : '';
    const blackBadge = (rt.status === 'RUNNING' && tel.blackScreenOn === true)
      ? `<span class="badge b-clone" style="margin-right:4px" title="Game đang bật Màn hình đen tiết kiệm RAM/CPU">🌑 Màn đen</span>`
      : '';
    const wantsTower = Boolean(acc.autoConfig?.thapNeDon || (acc.autoConfig?.afterDailyEnabled && acc.autoConfig?.thap && !acc.autoConfig?.afterDailyFarm));
    const isTowerDone = Boolean(vnDate && acc.dailyProgress?.towerDoneDate === vnDate);
    const liveFpm = (typeof rt.towerLiveFpm === 'number' && rt.towerLiveFpm >= 0) ? rt.towerLiveFpm : Number(acc.dailyProgress?.towerSpeedFpm || 0);
    const floorNum = (typeof rt.towerLatestFloor === 'number' && rt.towerLatestFloor >= 0) ? rt.towerLatestFloor : Number(acc.dailyProgress?.towerFloorToday || 0);
    const absFloor = (typeof rt.towerAbsFloor === 'number' && rt.towerAbsFloor > 0) ? rt.towerAbsFloor : Number(acc.dailyProgress?.towerAbsFloor || 0);
    const towerBadge = isTowerDone
      ? `<span class="badge b-run" style="margin-right:4px">🏆 Xong Tháp 1000${absFloor > 0 ? ` (T.${absFloor})` : ''}</span>`
      : ((liveFpm > 0 || (rt.status === 'RUNNING' && floorNum >= 0 && wantsTower) || floorNum > 0)
        ? `<span class="badge b-info" style="margin-right:4px">🗼 ${floorNum}/1000${absFloor > 0 ? ` (T.${absFloor})` : ''}${liveFpm > 0 ? ` ⚡${liveFpm}t/p` : ''}</span>`
        : (isDoneToday && wantsTower ? `<span class="badge b-clone" style="margin-right:4px">🗼 Chờ Pha 2 Tháp</span>` : ''));
    const spEv = acc.towerSpeedEval;
    const speedRankBadge = spEv && spEv.label
      ? `<span class="badge ${spEv.tier === 'FAST' ? 'b-run' : (spEv.tier === 'SLOW' ? 'b-err' : (spEv.tier === 'MEDIUM' ? 'b-info' : 'b-clone'))}" style="margin-right:4px" title="Xếp hạng tốc độ leo tháp (${spEv.rank}/${spEv.totalRanked})">${esc(spEv.label)}</span>`
      : '';
    const doneTag = isDoneToday ? `<span class="badge b-run" style="margin-right:4px">✅ Xong ngày</span>` : '';
    const progress = [doneTag + towerBadge + speedRankBadge + blackBadge + keepBadge + (rt.actionStatus || rt.phase || ''), dtTxt + pbTxt + knbTxt + dhbTxt + tbkTxt + stTxt + ldTxt + hkTxt, waitTxt].filter(Boolean).join('<br>');
    const targetPrefix = acc.role === 'MAIN' ? 'Dồn đi' : 'Về';

    return `
      <tr data-acc-id="${esc(acc.id)}" draggable="${!lockMove}">
        <td style="white-space:nowrap;">
          <div style="display:flex;align-items:center;gap:4px;">
            <span class="muted" style="min-width:20px;font-weight:700" title="${lockMove ? 'Bỏ chọn Ghim đang chạy để kéo/đổi vị trí' : 'Kéo thả hàng hoặc bấm mũi tên để đổi thứ tự'}">${lockMove ? `${savedIdx + 1}` : `⠿ ${savedIdx + 1}`}</span>
            <div style="display:flex;flex-direction:column;gap:2px;">
              <button class="sm" style="padding:0 5px;line-height:1.15;font-size:10px" data-act="move-up" data-id="${esc(acc.id)}" ${(lockMove || savedIdx === 0) ? 'disabled' : ''} title="Đẩy lên trên">▲</button>
              <button class="sm" style="padding:0 5px;line-height:1.15;font-size:10px" data-act="move-down" data-id="${esc(acc.id)}" ${(lockMove || savedIdx >= accounts.length - 1) ? 'disabled' : ''} title="Đẩy xuống dưới">▼</button>
            </div>
          </div>
        </td>
        <td><span class="badge ${acc.role === 'MAIN' ? 'b-main' : 'b-clone'}">${acc.role}</span></td>
        <td>
          <div><b>${esc(acc.username)}</b> ${acc.charName ? `— <span style="color:#fbbf24">${esc(acc.charName)}</span>` : (acc.role === 'MAIN' ? `<span style="color:#fbbf24;font-size:11px"> (⏳ Chưa có tên NV)</span>` : '')}</div>
          <div class="muted">${esc(rt.mapName || '')}${acc.transferConfig?.targetMainCharName ? ` → ${targetPrefix}: ${esc(acc.transferConfig.targetMainCharName)}` : ''}</div>
        </td>
        <td>
          <div style="${String(acc.effectiveProxyGroupId || '').startsWith('auto-warp-') ? 'color:#6ee7b7;font-weight:600;' : ''}">${esc(acc.effectiveProxyName || px?.name || acc.proxyGroupId)}</div>
          <div class="muted">${acc.shiftGroup > 0 ? `Ca #${acc.shiftGroup}` : 'Tự xếp ca'}</div>
          <label class="chk" style="margin-top:4px;font-size:11px;display:inline-flex;align-items:center;gap:4px;cursor:pointer" title="Giữ tài khoản tiếp tục chạy sau khi xong hết hoạt động ngày (không tự out)"><input type="checkbox" data-act="toggle-keep" data-id="${esc(acc.id)}" ${acc.keepRunningAfterDaily ? 'checked' : ''} /> 📌 Giữ chạy</label>
        </td>
        <td>
          ${statusBadge(rt.status)}
          ${rt.error ? `<div class="muted" style="color:#fca5a5">${esc(rt.error)}</div>` : ''}
        </td>
        <td>
          <div>Bạc: <b>${fmtNum(rt.gold)}</b></div>
          <div class="muted">KNB: ${fmtNum(rt.knb)}</div>
        </td>
        <td style="max-width:260px">${progress || '<span class="muted">—</span>'}</td>
        <td>
          <div>${fmtNum(acc.stats?.totalKnbSent)} KNB</div>
          <div class="muted">${acc.stats?.totalItemsSent || 0} đồ (${acc.stats?.totalTransfers || 0} lần)</div>
        </td>
        <td title="JS Heap riêng của V8 (RAM thật tiến trình trung bình ~${sys.perTabRealMb || '?'} MB/tab)">${rt.heapMb ? `${rt.heapMb} MB` : '—'}</td>
        <td>
          <div style="display:flex;flex-wrap:wrap;gap:4px">
            ${isOnline
              ? `<button class="sm danger" data-act="stop" data-id="${esc(acc.id)}">Dừng</button>`
              : `<button class="sm success" data-act="start" data-id="${esc(acc.id)}">Chạy</button>`}
            <button class="sm" data-act="visible" data-id="${esc(acc.id)}" title="Tạm dừng headless & mở cửa sổ xem">👁 Xem</button>
            ${acc.role === 'MAIN' ? `<button class="sm info" data-act="scan-name" data-id="${esc(acc.id)}" title="Quét nhanh tên nhân vật Nick Chính để đồng bộ cho Clone">🔍 Quét tên</button>` : ''}
            <button class="sm info" data-act="transfer" data-id="${esc(acc.id)}">${acc.role === 'MAIN' ? '📦 Thu/Dồn Thư' : '📦 Dồn Thư'}</button>
            <button class="sm" data-act="edit" data-id="${esc(acc.id)}">⚙ Sửa</button>
            <button class="sm danger" data-act="del" data-id="${esc(acc.id)}">✕</button>
          </div>
        </td>
      </tr>
    `;
  }).join('');

  renderLogs();
}

function renderLogs() {
  const box = document.getElementById('logsBox');
  const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 60;
  box.innerHTML = (state.logs || []).map((l) => {
    const t = new Date(l.at).toLocaleTimeString('vi-VN', { hour12: false });
    const cls = l.level === 'success' ? 'log-success' : l.level === 'warn' ? 'log-warn' : l.level === 'error' ? 'log-error' : '';
    return `<div class="log-line ${cls}"><span class="log-time">[${t}]</span><span class="log-tag">[${esc(l.tag)}]</span>${esc(l.message)}</div>`;
  }).join('');
  if (nearBottom) box.scrollTop = box.scrollHeight;
}

function openAccountDialog({ kind, account = null }) {
  editMode = { kind, accountId: account?.id || null };
  const isPreset = kind === 'preset';
  document.getElementById('dlgAccTitle').textContent = isPreset
    ? 'Áp dụng Preset Auto & Dồn Đồ cho TẤT CẢ CLONE'
    : (account ? `Sửa tài khoản: ${account.username}` : 'Thêm Tài khoản mới');

  const ac = account?.autoConfig || {
    on: true, dt: true, ldtMua: true, pd: true, st: true, stUseMax: 0, pb: true, tbk: true,
    afterDailyEnabled: !isPreset || true, afterDailyFarm: true, farmMap: 'Mạc Bắc Thảo Nguyên',
    thap: false, thapNeDon: false, thapAfterMode: 'NORMAL', thapNeDonStyle: 'AUTO', thapOrbitSpeed: 'FAST',
    onlyTowerHetAction: 'FARM', onlyTowerStMax: 0, afterTowerHetAction: 'FARM', afterTowerStMax: 0,
    qua: true, khan: true, ttl: true, tt2: true, theGiaoDich: false, knbMua: 0,
    tbkTinVat: false, bangLbdt: false, bangPd: false,
    lienDau: false, lienDauMua: 0, uyThacWhenOut: false, treoMayToiManHinh: true,
    doiNguyenLieu: []
  };
  const afterActionVal = !ac.afterDailyEnabled ? 'OFF' : ((ac.thap && !ac.afterDailyFarm) ? 'TOWER' : 'FARM');
  const towerModeVal = String(ac.thapAfterMode || 'NORMAL').toUpperCase() === 'ORBIT' ? 'ORBIT' : 'NORMAL';
  const rawStyle = String(ac.thapNeDonStyle || 'AUTO').toUpperCase();
  const towerStyleVal = ['AUTO', 'RANGED', 'MELEE'].includes(rawStyle) ? rawStyle : 'AUTO';
  const rawSpeed = String(ac.thapOrbitSpeed || 'FAST').toUpperCase();
  const towerSpeedVal = ['NORMAL', 'FAST', 'TURBO'].includes(rawSpeed) ? rawSpeed : 'FAST';
  const dnlList = Array.isArray(ac.doiNguyenLieu) ? ac.doiNguyenLieu : [];
  const normDnl = (s) => String(s || '')
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/\s+/g, ' ');
  const hasDaiHongBao = dnlList.some((x) => normDnl(x).includes('dai hong bao'));
  const hasAllOthers = dnlList.some((x) => x === '__ALL_OTHERS__' || x === '*');
  const customDnlItems = dnlList.filter((x) => x !== '__ALL_OTHERS__' && x !== '*' && !normDnl(x).includes('dai hong bao'));
  const tc = account?.transferConfig || {
    enabled: true, targetMainCharName: '', keepKnb: 0, sendKnbThreshold: 1000,
    intervalMinutes: 60, transferAfterDaily: true,
    categories: ['dophotim']
  };
  const cats = new Set(tc.categories || []);
  const proxyOpts = (state.proxyGroups || []).map((g) => `<option value="${esc(g.id)}" ${(account?.proxyGroupId || 'direct') === g.id ? 'selected' : ''}>${esc(g.name)}</option>`).join('');
  const mainOpts = [`<option value="">-- Tự chọn Nick Chính đầu tiên --</option>`]
    .concat((state.accounts || []).filter((a) => a.role === 'MAIN').map((m) => `<option value="${esc(m.id)}" ${account?.mainAccountId === m.id ? 'selected' : ''}>${esc(m.charName || m.username)}</option>`))
    .join('');

  document.getElementById('dlgAccBody').innerHTML = `
    ${isPreset ? `<p class="muted">Lưu ý: cấu hình dưới đây sẽ cập nhật đồng loạt toàn bộ tài khoản có vai trò <b>CLONE</b> (kể cả những tab đang chạy).</p>` : `
    <div class="grid-2">
      <div class="field"><label>Tên đăng nhập</label><input type="text" id="fUser" value="${esc(account?.username || '')}" /></div>
      <div class="field"><label>Mật khẩu ${account ? '(để trống = giữ nguyên)' : ''}</label><input type="password" id="fPass" value="${account ? '••••••' : ''}" /></div>
      <div class="field"><label>Vai trò</label>
        <select id="fRole">
          <option value="CLONE" ${(account?.role || 'CLONE') === 'CLONE' ? 'selected' : ''}>CLONE (Cày & Dồn tài nguyên)</option>
          <option value="MAIN" ${account?.role === 'MAIN' ? 'selected' : ''}>MAIN (Nick Chính nhận tài nguyên)</option>
        </select>
      </div>
      <div class="field"><label>Tên nhân vật (tự nhận khi vào game)</label><input type="text" id="fChar" value="${esc(account?.charName || '')}" /></div>
      <div class="field"><label>Nhóm IP / Proxy</label><select id="fProxy">${proxyOpts}</select></div>
      <div class="field"><label>Số Ca cố định (0 = tự chia ≤ 8/IP)</label><input type="number" id="fShift" min="0" value="${account?.shiftGroup || 0}" /></div>
      <div class="field"><label>Gửi về Nick Chính</label><select id="fMainId">${mainOpts}</select></div>
      <div class="field" style="grid-column:1 / -1"><label class="chk"><input type="checkbox" id="fKeepRunning" ${account?.keepRunningAfterDaily ? 'checked' : ''} /> 📌 Giữ chạy sau khi hết tất cả hoạt động (không tự out nhường slot)</label></div>
    </div>
    <hr class="sep" />`}

    <h4 style="margin:0 0 6px 0;">Cài đặt AutoPilot (Lõi đồng bộ v107)</h4>
    <div class="checks">
      <label class="chk"><input type="checkbox" id="aOn" ${ac.on ? 'checked' : ''} /> Bật AutoPilot</label>
      <label class="chk"><input type="checkbox" id="aDt" ${ac.dt ? 'checked' : ''} /> Dã Tẩu</label>
      <label class="chk"><input type="checkbox" id="aLdtMua" ${ac.ldtMua ? 'checked' : ''} /> Mua LBDT KTC</label>
      <label class="chk"><input type="checkbox" id="aPd" ${ac.pd ? 'checked' : ''} /> Phong Đăng</label>
      <label class="chk"><input type="checkbox" id="aSt" ${ac.st ? 'checked' : ''} /> Boss Sát Thủ</label>
      <label class="chk"><input type="checkbox" id="aPb" ${ac.pb ? 'checked' : ''} /> Phó Bản</label>
      <label class="chk"><input type="checkbox" id="aTbk" ${ac.tbk ? 'checked' : ''} /> Thủ Bảo Khố</label>
      <label class="chk"><input type="checkbox" id="aLienDau" ${ac.lienDau ? 'checked' : ''} /> 🏆 Liên Đấu</label>
      <label class="chk"><input type="checkbox" id="aThapOnly" ${ac.thapNeDon ? 'checked' : ''} /> 🗼 Chỉ Leo Tháp</label>
      <label class="chk"><input type="checkbox" id="aQua" ${ac.qua ? 'checked' : ''} /> Nhận Quà</label>
      <label class="chk"><input type="checkbox" id="aKhan" ${ac.khan ? 'checked' : ''} /> Khẩn / Phúc Lợi</label>
      <label class="chk"><input type="checkbox" id="aTtl" ${ac.ttl ? 'checked' : ''} /> Tiên Thảo Lộ</label>
      <label class="chk"><input type="checkbox" id="aTt2" ${ac.tt2 ? 'checked' : ''} /> Tiên Thảo Lộ ĐB</label>
      <label class="chk"><input type="checkbox" id="aGd" ${ac.theGiaoDich ? 'checked' : ''} /> Mua Thẻ Giao Dịch</label>
      <label class="chk"><input type="checkbox" id="aTreoMayBlack" ${ac.treoMayToiManHinh !== false ? 'checked' : ''} /> 🌑 Treo máy (Tối màn hình trong game)</label>
    </div>
    <div class="grid-2">
      <div class="field"><label>Sau khi xong hết hoạt động ngày</label>
        <select id="aAfterAction">
          <option value="FARM" ${afterActionVal === 'FARM' ? 'selected' : ''}>Luyện công (chọn map)</option>
          <option value="TOWER" ${afterActionVal === 'TOWER' ? 'selected' : ''}>🗼 Leo Tháp</option>
          <option value="OFF" ${afterActionVal === 'OFF' ? 'selected' : ''}>Tắt (dừng / nhường slot)</option>
        </select>
      </div>
      <div class="field"><label>Kiểu đánh Leo Tháp (Chỉ Leo Tháp &amp; Xong HĐ → Leo Tháp)</label>
        <select id="aThapMode">
          <option value="NORMAL" ${towerModeVal === 'NORMAL' ? 'selected' : ''}>⚔️ Đánh bình thường</option>
          <option value="ORBIT" ${towerModeVal === 'ORBIT' ? 'selected' : ''}>🌀 Né quái (Chạy vòng tròn)</option>
        </select>
      </div>
      <div class="field"><label>Tầm đánh khi Né quái (Chạy vòng tròn)</label>
        <select id="aThapStyle">
          <option value="AUTO" ${towerStyleVal === 'AUTO' ? 'selected' : ''}>Tự nhận diện theo chiêu / phái</option>
          <option value="RANGED" ${towerStyleVal === 'RANGED' ? 'selected' : ''}>Đánh xa (chạy vòng rộng)</option>
          <option value="MELEE" ${towerStyleVal === 'MELEE' ? 'selected' : ''}>Đánh gần (chạy vòng sát)</option>
        </select>
      </div>
      <div class="field"><label>Tốc độ di chuyển khi Né quái (Chạy vòng tròn)</label>
        <select id="aThapSpeed">
          <option value="NORMAL" ${towerSpeedVal === 'NORMAL' ? 'selected' : ''}>Vừa (cân bằng đánh &amp; chạy)</option>
          <option value="FAST" ${towerSpeedVal === 'FAST' ? 'selected' : ''}>⚡ Nhanh (Khuyên dùng)</option>
          <option value="TURBO" ${towerSpeedVal === 'TURBO' ? 'selected' : ''}>🚀 Siêu nhanh (né liên tục)</option>
        </select>
      </div>
      <div class="field"><label>Hết 1000 tầng Tháp → Làm gì</label>
        <select id="aThapHet">
          <option value="FARM" ${ac.onlyTowerHetAction !== 'SAT_THU' ? 'selected' : ''}>Luyện công - Chọn map</option>
          <option value="SAT_THU" ${ac.onlyTowerHetAction === 'SAT_THU' ? 'selected' : ''}>Đánh Boss ST → Luyện công</option>
        </select>
      </div>
      <div class="field"><label>Map Luyện công (130+)</label>
        <select id="aFarmMap">
          <option value="Mạc Bắc Thảo Nguyên" ${ac.farmMap === 'Mạc Bắc Thảo Nguyên' ? 'selected' : ''}>Mạc Bắc Thảo Nguyên</option>
          <option value="Vi sơn đảo" ${ac.farmMap === 'Vi sơn đảo' ? 'selected' : ''}>Vi sơn đảo</option>
        </select>
      </div>
      <div class="field"><label>Số LB Sát Thủ dùng tối đa/ngày (0 = không giới hạn)</label><input type="number" id="aStMax" min="0" value="${ac.stUseMax || 0}" /></div>
      <div class="field"><label>Mua KNB mỗi ngày</label><input type="number" id="aKnbMua" min="0" max="1000" value="${ac.knbMua || 0}" /></div>
      <div class="field"><label>Mua lượt Liên Đấu/ngày (KNB khóa, 0 = không mua)</label><input type="number" id="aLienDauMua" min="0" max="20" value="${ac.lienDauMua || 0}" /></div>
    </div>
    <div class="muted" id="aTowerHint" style="margin-top:4px"></div>

    <hr class="sep" />
    <h4 style="margin:0 0 6px 0;">Cửa hàng Bang Hội (Vật phẩm)</h4>
    <div class="checks">
      <label class="chk"><input type="checkbox" id="aTbkTinVat" ${ac.tbkTinVat ? 'checked' : ''} /> 🏛️ Bang: Tín vật Thiên Bảo Khố</label>
      <label class="chk"><input type="checkbox" id="aBangLbdt" ${ac.bangLbdt ? 'checked' : ''} /> 🏛️ Bang: Lệnh bài Dã Tẩu</label>
      <label class="chk"><input type="checkbox" id="aBangPd" ${ac.bangPd ? 'checked' : ''} /> 🏛️ Bang: Gói 10 Phúc Duyên</label>
    </div>

    <hr class="sep" />
    <h4 style="margin:0 0 6px 0;">Đổi Nguyên Liệu Thừa (Tab Sự Kiện — Ưu tiên Đại Hồng Bao trước)</h4>
    <div class="checks">
      <label class="chk"><input type="checkbox" id="aDnlDaiHongBao" ${hasDaiHongBao ? 'checked' : ''} /> 1. Đại Hồng Bao (Luôn đổi trước #1)</label>
      <label class="chk"><input type="checkbox" id="aDnlAllOthers" ${hasAllOthers ? 'checked' : ''} /> 2. Đổi tất cả các loại còn lại (sau Đại Hồng Bao)</label>
      <label class="chk"><input type="checkbox" id="aDungDhb" ${ac.dungDaiHongBao !== false ? 'checked' : ''} /> 🧧 Tự động mở/dùng Đại Hồng Bao (lấy KNB không khóa)</label>
    </div>
    <div class="field">
      <label>Mục đổi cụ thể ưu tiên sau Đại Hồng Bao (tùy chọn, cách nhau bằng dấu phẩy)</label>
      <input type="text" id="aDnlCustom" value="${esc(customDnlItems.join(', '))}" placeholder="VD: Tiểu Hồng Bao, Rương Quà, Tiên Thảo Lộ" />
    </div>
    <div class="muted" id="aDnlOrderHint"></div>

    <hr class="sep" />
    <h4 style="margin:0 0 6px 0;">${account?.role === 'MAIN' ? 'Nhận &amp; Chuyển tiếp Thư cho Nick Chính (Main)' : 'Tự động Dồn Tài Nguyên (Hòm Thư → Nick Chính: KNB không khóa &amp; Đồ)'}</h4>
    <div class="checks">
      <label class="chk"><input type="checkbox" id="tEnabled" ${tc.enabled ? 'checked' : ''} /> ${account?.role === 'MAIN' ? 'Tự động thu Thư &amp; gửi tiếp KNB/Đồ đi' : 'Tự động gửi Thư dồn về Main'}</label>
      <label class="chk"><input type="checkbox" id="tAfterDaily" ${tc.transferAfterDaily !== false ? 'checked' : ''} /> Dồn ngay trước khi Đổi Ca / Out</label>
    </div>
    <div class="grid-2">
      <div class="field"><label>${account?.role === 'MAIN' ? 'Tên nhân vật nhận Thư từ Main (để trống = chỉ nhận thư từ Clone; điền tên = Main tự dồn KNB &amp; đồ đi như Clone)' : 'Tên Nhân Vật Chính (ưu tiên nếu khác Nick Chính mặc định)'}</label><input type="text" id="tMainName" value="${esc(tc.targetMainCharName || '')}" placeholder="${account?.role === 'MAIN' ? 'VD: TenNhanVatTongKNB' : 'Để trống = lấy tự động theo Nick Chính'}" /></div>
      <div class="field"><label>Chu kỳ kiểm tra &amp; dồn đồ (phút)</label><input type="number" id="tInterval" min="10" value="${tc.intervalMinutes || 60}" /></div>
      <div class="field"><label>KNB không khóa giữ lại cho Clone</label><input type="number" id="tKeepKnb" min="0" value="${tc.keepKnb ?? 0}" /></div>
      <div class="field"><label>Ngưỡng KNB không khóa tối thiểu mới gửi (0 = gửi hết phần dư)</label><input type="number" id="tThresholdKnb" min="0" value="${tc.sendKnbThreshold ?? 1000}" /></div>
    </div>
    <div class="field"><label>Loại vật phẩm tự động gom gửi Thư (Mặc định: chỉ gửi KNB không khóa &amp; Đồ phổ các loại)</label></div>
    <div class="checks">
      <label class="chk"><input type="checkbox" class="tCat" value="dophotim" ${cats.has('dophotim') ? 'checked' : ''} /> <b>Đồ phổ các loại</b> (Mặc định)</label>
      <label class="chk"><input type="checkbox" class="tCat" value="vlmt" ${cats.has('vlmt') ? 'checked' : ''} /> Võ Lâm Mật Tịch</label>
      <label class="chk"><input type="checkbox" class="tCat" value="ttk" ${cats.has('ttk') ? 'checked' : ''} /> Tẩy Tủy Kinh</label>
      <label class="chk"><input type="checkbox" class="tCat" value="rngua" ${cats.has('rngua') ? 'checked' : ''} /> Rương Ngựa</label>
      <label class="chk"><input type="checkbox" class="tCat" value="hkmp" ${cats.has('hkmp') ? 'checked' : ''} /> HKMP</label>
      <label class="chk"><input type="checkbox" class="tCat" value="hk" ${cats.has('hk') ? 'checked' : ''} /> Đồ Hoàng Kim</label>
      <label class="chk"><input type="checkbox" class="tCat" value="bk" ${cats.has('bk') ? 'checked' : ''} /> Đồ Bạch Kim</label>
      <label class="chk"><input type="checkbox" class="tCat" value="htbt" ${cats.has('htbt') ? 'checked' : ''} /> Huyền Tinh / Thủy Tinh / Bảo Thạch</label>
    </div>
  `;

  document.getElementById('dlgAccount').showModal();

  const updateDnlHint = () => {
    const order = [];
    if (document.getElementById('aDnlDaiHongBao')?.checked) order.push('Đại Hồng Bao');
    const customRaw = document.getElementById('aDnlCustom')?.value || '';
    for (const part of customRaw.split(/[,;\n]+/)) {
      const t = part.trim();
      if (!t) continue;
      if (normDnl(t).includes('dai hong bao')) {
        if (!order.some((x) => normDnl(x).includes('dai hong bao'))) order.unshift(t);
      } else if (!order.some((x) => normDnl(x) === normDnl(t))) {
        order.push(t);
      }
    }
    if (document.getElementById('aDnlAllOthers')?.checked) order.push('Tất cả các loại còn lại');
    const hintEl = document.getElementById('aDnlOrderHint');
    if (hintEl) {
      hintEl.textContent = order.length > 0
        ? `Thứ tự ưu tiên: ${order.join(' → ')}`
        : 'Đang tắt (chưa chọn mục đổi nguyên liệu thừa nào)';
    }
  };
  document.getElementById('aDnlDaiHongBao')?.addEventListener('change', updateDnlHint);
  document.getElementById('aDnlAllOthers')?.addEventListener('change', updateDnlHint);
  document.getElementById('aDnlCustom')?.addEventListener('input', updateDnlHint);
  updateDnlHint();

  const syncTowerUi = () => {
    const onlyEl = document.getElementById('aThapOnly');
    const afterEl = document.getElementById('aAfterAction');
    const modeEl = document.getElementById('aThapMode');
    const styleEl = document.getElementById('aThapStyle');
    const speedEl = document.getElementById('aThapSpeed');
    const hintEl = document.getElementById('aTowerHint');
    const onlyOn = Boolean(onlyEl?.checked);
    const isOrbit = modeEl?.value === 'ORBIT';
    const usingTower = onlyOn || afterEl?.value === 'TOWER';
    if (afterEl) afterEl.disabled = onlyOn;
    if (modeEl) modeEl.disabled = !usingTower;
    if (styleEl) styleEl.disabled = !usingTower || !isOrbit;
    if (speedEl) speedEl.disabled = !usingTower || !isOrbit;
    const spdLabel = speedEl?.value === 'TURBO' ? 'Siêu nhanh' : (speedEl?.value === 'NORMAL' ? 'Vừa' : 'Nhanh');
    if (hintEl) {
      if (onlyOn) {
        hintEl.textContent = `🗼 Đang chọn Chỉ Leo Tháp (${isOrbit ? `Né quái — Chạy vòng tròn · Tốc độ: ${spdLabel}` : 'Đánh bình thường'}) → bỏ qua các hoạt động ngày khác để vào thẳng Tháp.`;
      } else if (afterEl?.value === 'TOWER') {
        hintEl.textContent = `🗼 Sau khi xong hết hoạt động ngày sẽ tự chuyển sang Leo Tháp (${isOrbit ? `Né quái — Chạy vòng tròn · Tốc độ: ${spdLabel}` : 'Đánh bình thường'}).`;
      } else {
        hintEl.textContent = 'Đang tắt Leo Tháp (chỉ chạy hoạt động ngày đã chọn).';
      }
    }
  };
  document.getElementById('aThapOnly')?.addEventListener('change', syncTowerUi);
  document.getElementById('aAfterAction')?.addEventListener('change', syncTowerUi);
  document.getElementById('aThapMode')?.addEventListener('change', syncTowerUi);
  document.getElementById('aThapStyle')?.addEventListener('change', syncTowerUi);
  document.getElementById('aThapSpeed')?.addEventListener('change', syncTowerUi);
  syncTowerUi();
}

function collectAutoAndTransferForm() {
  const normDnl = (s) => String(s || '')
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/\s+/g, ' ');
  const doiNguyenLieu = [];
  const seenDnl = new Set();
  if (document.getElementById('aDnlDaiHongBao')?.checked) {
    doiNguyenLieu.push('Đại Hồng Bao');
    seenDnl.add('dai hong bao');
  }
  const customRaw = document.getElementById('aDnlCustom')?.value || '';
  for (const part of customRaw.split(/[,;\n]+/)) {
    const t = part.trim();
    if (!t) continue;
    const k = normDnl(t);
    if (!k || seenDnl.has(k)) continue;
    seenDnl.add(k);
    if (k.includes('dai hong bao')) doiNguyenLieu.unshift(t);
    else doiNguyenLieu.push(t);
  }
  if (document.getElementById('aDnlAllOthers')?.checked) {
    doiNguyenLieu.push('__ALL_OTHERS__');
  }

  const onlyTower = document.getElementById('aThapOnly').checked;
  const afterAction = document.getElementById('aAfterAction').value;
  const thapAfterMode = document.getElementById('aThapMode').value === 'ORBIT' ? 'ORBIT' : 'NORMAL';
  const thapNeDonStyle = document.getElementById('aThapStyle').value || 'AUTO';
  const thapOrbitSpeed = document.getElementById('aThapSpeed')?.value || 'FAST';

  const autoConfig = {
    on: document.getElementById('aOn').checked,
    dt: document.getElementById('aDt').checked,
    ldtMua: document.getElementById('aLdtMua').checked,
    pd: document.getElementById('aPd').checked,
    st: document.getElementById('aSt').checked,
    stUseMax: Number(document.getElementById('aStMax').value || 0),
    pb: document.getElementById('aPb').checked,
    tbk: document.getElementById('aTbk').checked,
    thap: afterAction === 'TOWER',
    thapNeDon: onlyTower,
    thapAfterMode,
    thapNeDonStyle,
    thapOrbitSpeed,
    qua: document.getElementById('aQua').checked,
    khan: document.getElementById('aKhan').checked,
    ttl: document.getElementById('aTtl').checked,
    tt2: document.getElementById('aTt2').checked,
    theGiaoDich: document.getElementById('aGd').checked,
    lienDau: Boolean(document.getElementById('aLienDau')?.checked),
    lienDauMua: Math.max(0, Math.min(20, Math.floor(Number(document.getElementById('aLienDauMua')?.value || 0)))),
    treoMayToiManHinh: document.getElementById('aTreoMayBlack') ? document.getElementById('aTreoMayBlack').checked : true,
    tbkTinVat: Boolean(document.getElementById('aTbkTinVat')?.checked),
    bangLbdt: Boolean(document.getElementById('aBangLbdt')?.checked),
    bangPd: Boolean(document.getElementById('aBangPd')?.checked),
    uyThacWhenOut: false,
    knbMua: Number(document.getElementById('aKnbMua').value || 0),
    afterDailyEnabled: afterAction !== 'OFF',
    afterDailyFarm: afterAction === 'FARM',
    farmMap: document.getElementById('aFarmMap').value,
    onlyTowerHetAction: document.getElementById('aThapHet').value,
    afterTowerHetAction: document.getElementById('aThapHet').value,
    doiNguyenLieu,
    dungDaiHongBao: document.getElementById('aDungDhb').checked
  };
  const transferConfig = {
    enabled: document.getElementById('tEnabled').checked,
    transferAfterDaily: document.getElementById('tAfterDaily').checked,
    targetMainCharName: document.getElementById('tMainName').value.trim(),
    intervalMinutes: Number(document.getElementById('tInterval').value || 60),
    keepKnb: Number(document.getElementById('tKeepKnb').value || 0),
    sendKnbThreshold: Number(document.getElementById('tThresholdKnb').value || 0),
    categories: Array.from(document.querySelectorAll('.tCat:checked')).map((c) => c.value)
  };
  return { autoConfig, transferConfig };
}

document.getElementById('btnSaveAccount').addEventListener('click', async () => {
  try {
    const { autoConfig, transferConfig } = collectAutoAndTransferForm();

    if (editMode.kind === 'preset') {
      await api('/api/accounts/preset', 'POST', { autoConfig, transferConfig });
    } else {
      await api('/api/accounts', 'POST', {
        id: editMode.accountId || undefined,
        username: document.getElementById('fUser').value.trim(),
        password: document.getElementById('fPass').value,
        role: document.getElementById('fRole').value,
        charName: document.getElementById('fChar').value.trim(),
        proxyGroupId: document.getElementById('fProxy').value,
        shiftGroup: Number(document.getElementById('fShift').value || 0),
        mainAccountId: document.getElementById('fMainId').value,
        keepRunningAfterDaily: Boolean(document.getElementById('fKeepRunning')?.checked),
        autoConfig,
        transferConfig,
        pushRunning: Boolean(editMode.accountId)
      });
    }
    document.getElementById('dlgAccount').close();
  } catch (err) {
    alert(err.message);
  }
});

document.getElementById('btnSaveAutoAllTabs').addEventListener('click', async () => {
  try {
    const { autoConfig, transferConfig } = collectAutoAndTransferForm();
    if (editMode.kind === 'account') {
      const uEl = document.getElementById('fUser');
      const username = uEl ? uEl.value.trim() : '';
      if (username) {
        await api('/api/accounts', 'POST', {
          id: editMode.accountId || undefined,
          username,
          password: document.getElementById('fPass').value,
          role: document.getElementById('fRole').value,
          charName: document.getElementById('fChar').value.trim(),
          proxyGroupId: document.getElementById('fProxy').value,
          shiftGroup: Number(document.getElementById('fShift').value || 0),
          mainAccountId: document.getElementById('fMainId').value,
          keepRunningAfterDaily: Boolean(document.getElementById('fKeepRunning')?.checked),
          autoConfig,
          transferConfig,
          pushRunning: false
        });
      }
    } else if (editMode.kind === 'preset') {
      await api('/api/accounts/preset', 'POST', { transferConfig, scope: 'CLONE' });
    }

    const res = await api('/api/accounts/apply-auto-all', 'POST', { autoConfig });
    document.getElementById('dlgAccount').close();
    alert(`Đã lưu & áp dụng tùy chọn Auto cho TẤT CẢ ${res.updatedCount} tài khoản (${res.pushedRunningCount} tab đang chạy)!`);
  } catch (err) {
    alert(err.message);
  }
});

// Header buttons
document.getElementById('btnStartAll').onclick = () => api('/api/system/start-all', 'POST').catch((e) => alert(e.message));
document.getElementById('btnStopAll').onclick = () => api('/api/system/stop-all', 'POST').catch((e) => alert(e.message));
document.getElementById('btnCompactPreset').onclick = async () => {
  if (!confirm('Áp dụng Preset Farm Gọn KNB (DT + Phó Bản + Mua 1000 KNB không khóa + Train/Đổi/Mở Đại Hồng Bao + Boss HK + Dồn Thư; tắt các hoạt động thừa) cho TẤT CẢ tài khoản và bật Cuốn chiếu?')) {
    return;
  }
  try {
    const res = await api('/api/accounts/apply-compact-preset', 'POST');
    alert(`Đã áp dụng Preset Farm Gọn KNB cho ${res.updatedCount} tài khoản (${res.pushedRunningCount} tab đang chạy) & bật Cuốn chiếu + Boss HK!`);
  } catch (err) {
    alert(err.message);
  }
};
document.getElementById('btnResetDailyQueue').onclick = async () => {
  if (!confirm('Đặt lại trạng thái Đã xong ngày cho tất cả tài khoản để chạy lại vòng hàng chờ?')) return;
  try {
    const res = await api('/api/system/reset-daily-queue', 'POST', {});
    alert(`Đã đặt lại hàng chờ ngày hôm nay cho ${res.resetCount} tài khoản.`);
  } catch (err) {
    alert(err.message);
  }
};
document.getElementById('btnClaimAll').onclick = () => api('/api/mains/claim-all', 'POST').catch((e) => alert(e.message));
document.getElementById('btnAddAcc').onclick = () => openAccountDialog({ kind: 'account', account: null });
document.getElementById('btnClonePreset').onclick = () => openAccountDialog({ kind: 'preset', account: null });

document.getElementById('btnFreeRam').onclick = async () => {
  const btn = document.getElementById('btnFreeRam');
  const prevText = btn.textContent;
  btn.disabled = true;
  btn.textContent = '⏳ Đang dọn...';
  try {
    const res = await api('/api/system/free-ram', 'POST');
    const sys = res.system || {};
    const orphanTxt = res.orphansKilled > 0 ? `\nĐã diệt ${res.orphansKilled} tiến trình trình duyệt mồ côi.` : '';
    alert(`Đã ép dọn RAM trên ${res.tabsCleaned || 0} tab.${orphanTxt}\nRAM trình duyệt thật: ${sys.browserPrivateMb || 0} MB\nRAM máy hiện tại: ${sys.usedRamGb || '?'} / ${sys.totalRamGb || '?'} GB (${sys.ramPercent || '?'}%).`);
  } catch (err) {
    alert(err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = prevText;
  }
};

document.getElementById('btnExitApp').onclick = async () => {
  if (!confirm('Thoát hoàn toàn ứng dụng và tắt sạch tất cả trình duyệt ảo để giải phóng 100% RAM?')) {
    return;
  }
  try {
    const overlay = document.getElementById('updateOverlay');
    const msgEl = document.getElementById('updateOverlayMsg');
    if (overlay) {
      const titleDiv = overlay.querySelector('div');
      if (titleDiv) titleDiv.textContent = '⏻ Đang tắt sạch trình duyệt ảo & giải phóng RAM...';
      if (msgEl) msgEl.textContent = 'Đã lưu phiên đăng nhập. Vui lòng đợi vài giây để giải phóng 100% tiến trình nền.';
      overlay.style.display = 'flex';
    }
    await api('/api/system/exit-app', 'POST');
    setTimeout(() => {
      try { window.close(); } catch {}
    }, 1200);
  } catch (err) {
    const overlay = document.getElementById('updateOverlay');
    if (overlay) overlay.style.display = 'none';
    alert(err.message);
  }
};

async function refreshUpdateStatus(force = false) {
  try {
    const st = await api(`/api/system/update-status${force ? '?force=1' : ''}`);
    const badge = document.getElementById('buildBadge');
    if (badge) {
      const verTag = st.currentReleaseTag || (st.currentVersion ? `v${st.currentVersion}` : (st.currentBuildId || 'dev'));
      badge.textContent = `Headless CDP • 1.0x • Max 8/IP • ${verTag}`;
    }
    const btn = document.getElementById('btnUpdateApp');
    if (btn) {
      if (st.hasStagedUpdate || st.hasSourceChanges || st.hasGithubUpdate) {
        btn.classList.add('success');
        const labelTag = st.githubTargetId ? ` (${st.githubTargetId})` : '';
        btn.textContent = st.hasGithubUpdate
          ? `🔄 Cập nhật từ GitHub${labelTag}!`
          : '🔄 Cập nhật App (Có bản mới!)';
      } else {
        btn.classList.remove('success');
        btn.textContent = '🔄 Cập nhật App';
      }
    }
    return st;
  } catch {
    return null;
  }
}

document.getElementById('btnUpdateApp').onclick = async () => {
  const btn = document.getElementById('btnUpdateApp');
  const prevBtnText = btn ? btn.textContent : '';
  if (btn) {
    btn.disabled = true;
    btn.textContent = '⏳ Đang kiểm tra GitHub...';
  }
  try {
    const st = await refreshUpdateStatus(true);
    if (st && st.isPortable && !st.hasStagedUpdate && !st.hasSourceChanges && !st.hasGithubUpdate && !st.canBuildFromSource) {
      const errNote = st.githubError ? `\n(Lưu ý mạng GitHub: ${st.githubError})` : '';
      alert(`Đang chạy bản mới nhất (${st.currentReleaseTag || st.currentBuildId}) từ GitHub (${st.githubRepo}). Chưa có bản cập nhật mới.${errNote}`);
      return;
    }

    const useGithub = Boolean(st?.isPortable && !st.hasStagedUpdate && !st.hasSourceChanges && st.hasGithubUpdate);
    let msg = 'Build lại bản Windows Portable (dist/ClonePC) ngay bây giờ?';
    if (st?.isPortable) {
      if (useGithub) {
        const srcDesc = st.githubSource === 'release'
          ? `GitHub Release ${st.githubTargetId}`
          : `GitHub commit mới (${st.githubTargetId}: ${st.githubNotes || 'cập nhật mã nguồn'})`;
        msg = `Phát hiện bản mới từ ${srcDesc}.\nApp sẽ tải gói cập nhật, lưu phiên các tab, cài đặt & tự khởi động lại. Tiếp tục?`;
      } else if (st.hasStagedUpdate) {
        msg = `Phát hiện bản build mới (${st.stagedBuildId}).\nApp sẽ lưu phiên các tab, cập nhật & tự khởi động lại. Tiếp tục?`;
      } else {
        msg = 'Đóng gói lại từ mã nguồn mới nhất, cập nhật & tự khởi động lại App?';
      }
    }
    if (!confirm(msg)) return;

    const overlay = document.getElementById('updateOverlay');
    const msgEl = document.getElementById('updateOverlayMsg');
    if (st?.isPortable && overlay) {
      const titleDiv = overlay.querySelector('div');
      if (titleDiv) {
        titleDiv.textContent = useGithub
          ? `⬇ Đang tải & cập nhật từ GitHub (${st.githubTargetId})...`
          : '🔄 Đang cập nhật & khởi động lại ứng dụng...';
      }
      if (msgEl) {
        msgEl.textContent = 'Đang tải gói cập nhật, lưu phiên đăng nhập và tự động khởi động lại. Vui lòng đợi...';
      }
      overlay.style.display = 'flex';
    }

    const res = await api('/api/system/apply-update', 'POST', {
      rebuildIfNeeded: true,
      openUiAfterRestart: false,
      source: useGithub ? 'github' : 'auto'
    });

    if (res.restarting) {
      if (overlay) overlay.style.display = 'flex';
      const oldBuild = st?.currentBuildId || '';
      const deadline = Date.now() + 90000;
      const pollReady = async () => {
        if (Date.now() > deadline) {
          if (msgEl) msgEl.textContent = 'Quá thời gian chờ. Vui lòng mở lại app từ khay hệ thống hoặc nhấn F5.';
          return;
        }
        try {
          const h = await fetch('/api/health', { cache: 'no-store' });
          if (h.ok) {
            const hj = await h.json().catch(() => ({}));
            if (!oldBuild || hj.buildId !== oldBuild || Date.now() > deadline - 80000) {
              window.location.reload();
              return;
            }
          }
        } catch {}
        setTimeout(pollReady, 1200);
      };
      setTimeout(pollReady, 1800);
    } else {
      if (overlay) overlay.style.display = 'none';
      alert(res.message || 'Đã cập nhật xong!');
      refreshUpdateStatus();
    }
  } catch (err) {
    const overlay = document.getElementById('updateOverlay');
    if (overlay) overlay.style.display = 'none';
    alert(err.message);
  } finally {
    if (btn) {
      btn.disabled = false;
      refreshUpdateStatus(false);
    } else if (prevBtnText) {
      // noop
    }
  }
};

// Bulk import & export
document.getElementById('btnBulkImport').onclick = () => {
  document.getElementById('bulkProxy').innerHTML = (state.proxyGroups || [])
    .map((g) => `<option value="${esc(g.id)}">${esc(g.name)}</option>`).join('');
  document.getElementById('dlgBulk').showModal();
};
document.getElementById('btnBulkPickFile').onclick = () => {
  const inp = document.getElementById('bulkFileInput');
  if (inp) {
    inp.value = '';
    inp.click();
  }
};
document.getElementById('bulkFileInput').onchange = async (ev) => {
  const file = ev.target?.files?.[0];
  if (!file) return;
  try {
    const content = await file.text();
    document.getElementById('bulkText').value = content;
  } catch (err) {
    alert(`Không đọc được file: ${err.message}`);
  }
};
document.getElementById('btnBulkLoadCurrent').onclick = async () => {
  try {
    const res = await api('/api/accounts/export');
    document.getElementById('bulkText').value = res.text || '';
  } catch (err) {
    alert(err.message);
  }
};
document.getElementById('btnBulkExportFile').onclick = async () => {
  try {
    const res = await api('/api/accounts/export');
    const filename = res.filename || 'volam-accounts.txt';
    const content = res.text || '';
    if (window.__androidNativeUi?.exportAccountsFile && window.__androidNativeUi.exportAccountsFile(filename, content)) {
      return;
    }
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      try { document.body.removeChild(a); URL.revokeObjectURL(url); } catch {}
    }, 500);
  } catch (err) {
    alert(err.message);
  }
};
document.getElementById('btnRunBulk').onclick = async () => {
  try {
    const res = await api('/api/accounts/bulk', 'POST', {
      text: document.getElementById('bulkText').value,
      updateExisting: Boolean(document.getElementById('bulkUpdateExisting')?.checked),
      defaults: {
        role: document.getElementById('bulkRole').value,
        proxyGroupId: document.getElementById('bulkProxy').value
      }
    });
    document.getElementById('bulkText').value = '';
    document.getElementById('dlgBulk').close();
    const parts = [`Đã thêm ${res.addedCount || 0} tài khoản`];
    if (res.updatedCount) parts.push(`cập nhật ${res.updatedCount}`);
    if (res.skipped?.length) parts.push(`bỏ qua trùng: ${res.skipped.join(', ')}`);
    alert(parts.join(' · ') + '.');
  } catch (err) {
    alert(err.message);
  }
};

// Proxy manager
function renderProxyListEdit() {
  document.getElementById('proxyListEdit').innerHTML = (state.proxyGroups || []).map((g) => {
    const isWg = g.type === 'wireguard';
    const live = g.liveTunnel;
    const wgLine = isWg
      ? `🔐 WireGuard (${esc(g.wgEndpoint || '')})${g.autoPool !== false ? ' · Auto-Pool' : ''}${live?.alive ? ` · <span style="color:#6ee7b7">Exit: ${esc(live.exitIp)}${live.colo ? ` (${esc(live.colo)})` : ''} · ${live.maxOnline}/${live.baseMaxOnline} slot</span>` : (live?.lastError ? ` · <span style="color:#fca5a5">${esc(live.lastError)}</span>` : ' · Chờ chạy')}`
      : (g.proxyUrl ? esc(g.proxyUrl) : 'Mạng trực tiếp PC');
    return `
      <div class="proxy-chip" style="margin-bottom:6px;width:100%">
        <div>
          <b>${esc(g.name)}</b> <span class="muted">[${esc(g.id)}]</span>
          <div class="muted">${wgLine} — Max ${g.maxOnline}/IP</div>
        </div>
        <div style="display:flex;gap:6px;align-items:center;">
          ${isWg ? `<button class="sm info" data-test-wg="${esc(g.id)}">🧪 Test IP</button>` : ''}
          ${g.id !== 'direct' ? `<button class="sm danger" data-del-px="${esc(g.id)}">Xóa</button>` : ''}
        </div>
      </div>
    `;
  }).join('');
}
document.getElementById('btnProxyMgr').onclick = () => {
  renderProxyListEdit();
  document.getElementById('dlgProxy').showModal();
};
document.getElementById('wgFile')?.addEventListener('change', (ev) => {
  const file = ev.target?.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    document.getElementById('wgConfText').value = String(reader.result || '');
    const nameEl = document.getElementById('wgName');
    if (nameEl && !nameEl.value.trim()) {
      nameEl.value = String(file.name || '').replace(/\.(conf|txt)$/i, '');
    }
  };
  reader.readAsText(file);
});
document.getElementById('btnAddWgProxy')?.addEventListener('click', async () => {
  const wgConfText = document.getElementById('wgConfText').value.trim();
  if (!wgConfText) {
    alert('Hãy chọn file .conf hoặc dán nội dung cấu hình WireGuard trước.');
    return;
  }
  try {
    await api('/api/proxies', 'POST', {
      type: 'wireguard',
      name: document.getElementById('wgName').value.trim(),
      wgConfText,
      autoPool: Boolean(document.getElementById('wgAutoPool')?.checked),
      maxOnline: Number(document.getElementById('wgMax').value || 8)
    });
    document.getElementById('wgName').value = '';
    document.getElementById('wgConfText').value = '';
    const fileEl = document.getElementById('wgFile');
    if (fileEl) fileEl.value = '';
    renderProxyListEdit();
  } catch (err) {
    alert(err.message);
  }
});
document.getElementById('btnAddProxy').onclick = async () => {
  try {
    await api('/api/proxies', 'POST', {
      name: document.getElementById('pxName').value.trim(),
      rawProxy: document.getElementById('pxRaw').value.trim(),
      maxOnline: Number(document.getElementById('pxMax').value || 8)
    });
    document.getElementById('pxName').value = '';
    document.getElementById('pxRaw').value = '';
    renderProxyListEdit();
  } catch (err) {
    alert(err.message);
  }
};
document.getElementById('proxyListEdit').addEventListener('click', async (ev) => {
  const testId = ev.target?.dataset?.testWg;
  if (testId) {
    const btn = ev.target;
    const prev = btn.textContent;
    btn.disabled = true;
    btn.textContent = '⏳ Đang test...';
    try {
      const r = await api(`/api/proxies/${encodeURIComponent(testId)}/test-wg`, 'POST');
      alert(`✅ WireGuard kết nối tốt tới game!\nExit IP: ${r.exitIp}${r.colo ? ` (${r.colo})` : ''}\nIP gốc máy: ${r.hostDirectIp || '?'}\nKhác IP gốc: ${r.distinctFromHost ? 'Có (+8 slot sạch!)' : 'KHÔNG (trùng IP!)'}`);
    } catch (err) {
      alert(`❌ Lỗi test WireGuard: ${err.message}`);
    } finally {
      btn.disabled = false;
      btn.textContent = prev;
    }
    return;
  }
  const id = ev.target?.dataset?.delPx;
  if (!id) return;
  try {
    await api(`/api/proxies/${encodeURIComponent(id)}`, 'DELETE');
    renderProxyListEdit();
  } catch (err) {
    alert(err.message);
  }
});

// Settings dialog
function renderEngineBox(sys) {
  const txtEl = document.getElementById('engineStatusText');
  const btnEl = document.getElementById('btnInstallShell');
  const hs = sys?.headlessShell || {};
  if (txtEl) {
    const cur = sys?.activeEngine === 'chrome-headless-shell'
      ? `Đang dùng: chrome-headless-shell${hs.version ? ` v${hs.version}` : ''}`
      : `Đang dùng: ${sys?.activeEngine || 'msedge'} (${hs.installed ? `đã cài chrome-headless-shell v${hs.version || '?'}` : 'chưa cài chrome-headless-shell'})`;
    txtEl.textContent = cur;
  }
  if (btnEl) {
    btnEl.textContent = hs.installed
      ? '✅ Đã cài chrome-headless-shell (Cập nhật lại)'
      : '⚡ Tải & Cài chrome-headless-shell';
  }
}

document.getElementById('btnSettings').onclick = () => {
  const s = state.settings || {};
  document.getElementById('setUrl').value = s.gameUrl || 'https://volamidle.pages.dev';
  document.getElementById('setBrowser').value = s.browserPath || '';
  document.getElementById('setFps').value = s.fpsHeadlessMs || 115;
  document.getElementById('setStagger').value = s.staggerLoginMs || 4500;
  document.getElementById('setReload').value = s.softReloadMinutes || 120;
  document.getElementById('setShiftMin').value = s.shiftDurationMinutes || 90;
  document.getElementById('setV8Heap').value = s.v8MaxHeapMb || 128;
  document.getElementById('setTabHeapLimit').value = s.tabHeapLimitMb || 140;
  document.getElementById('setMaxTabs').value = s.maxConcurrentTabs ?? 8;
  document.getElementById('setSchedulerMode').value = s.schedulerMode === 'FIXED_SHIFT' ? 'FIXED_SHIFT' : 'DYNAMIC_QUEUE';
  document.getElementById('setMaxAccMin').value = s.maxMinutesPerAccount || 120;
  document.getElementById('setBossHkMode').value = ['AUTO', 'RELAY_WAVE', 'ALL_GROUPS_BURST'].includes(s.bossHkMode) ? s.bossHkMode : 'AUTO';
  document.getElementById('setBossHkPrep').value = s.bossHkPrepMinutes ?? 3;
  document.getElementById('setBossHkMaxFight').value = s.bossHkMaxFightMinutes ?? 0;
  document.getElementById('setBossHkBurstTabs').value = s.bossHkBurstMaxTabs ?? 16;
  document.getElementById('setAutoWarpMax').value = s.autoWarpMaxTunnels ?? 1;
  document.getElementById('setHeadless').checked = s.headless !== false;
  document.getElementById('setPreferShell').checked = s.preferHeadlessShell !== false;
  document.getElementById('setLowRam').checked = s.lowRamMode !== false;
  document.getElementById('setBlockAssets').checked = s.blockHeavyAssets !== false;
  document.getElementById('setLightCanvas').checked = s.disableCanvasRender !== false;
  document.getElementById('setShiftOn').checked = s.shiftRotationEnabled !== false;
  document.getElementById('setShiftEarly').checked = s.autoSwitchWhenDailyDone !== false;
  document.getElementById('setMainYield').checked = s.mainYieldSlotWhenDone !== false;
  document.getElementById('setBossHkOn').checked = s.bossHkSchedulerEnabled !== false;
  document.getElementById('setAutoWarp').checked = Boolean(s.autoWarpEnabled);
  renderEngineBox(state.system);
  document.getElementById('dlgSettings').showModal();
};
document.getElementById('btnInstallShell').onclick = async () => {
  const btn = document.getElementById('btnInstallShell');
  const prev = btn.textContent;
  btn.disabled = true;
  btn.textContent = '⏳ Đang tải (~100MB)...';
  try {
    const res = await api('/api/system/install-headless-shell', 'POST');
    document.getElementById('setPreferShell').checked = true;
    const info = await api('/api/system/browser-info').catch(() => null);
    if (info?.system) {
      state.system = info.system;
      renderEngineBox(state.system);
    }
    alert(`Đã cài xong chrome-headless-shell v${res.version}!\nHãy bấm "Dừng Tất Cả" rồi "Chạy Tất Cả" để các tab chuyển sang lõi siêu nhẹ mới.`);
  } catch (err) {
    alert(`Lỗi cài chrome-headless-shell: ${err.message}`);
    btn.textContent = prev;
  } finally {
    btn.disabled = false;
  }
};
document.getElementById('btnSaveSettings').onclick = async () => {
  try {
    await api('/api/settings', 'POST', {
      gameUrl: document.getElementById('setUrl').value.trim(),
      browserPath: document.getElementById('setBrowser').value.trim(),
      fpsHeadlessMs: Number(document.getElementById('setFps').value || 115),
      staggerLoginMs: Number(document.getElementById('setStagger').value || 4500),
      softReloadMinutes: Number(document.getElementById('setReload').value || 120),
      shiftDurationMinutes: Number(document.getElementById('setShiftMin').value || 90),
      v8MaxHeapMb: Number(document.getElementById('setV8Heap').value || 128),
      tabHeapLimitMb: Number(document.getElementById('setTabHeapLimit').value || 140),
      maxConcurrentTabs: Number(document.getElementById('setMaxTabs').value || 0),
      schedulerMode: document.getElementById('setSchedulerMode').value,
      maxMinutesPerAccount: Number(document.getElementById('setMaxAccMin').value || 120),
      bossHkMode: document.getElementById('setBossHkMode').value,
      bossHkPrepMinutes: Number(document.getElementById('setBossHkPrep').value || 3),
      bossHkMaxFightMinutes: document.getElementById('setBossHkMaxFight').value === '' ? 0 : Number(document.getElementById('setBossHkMaxFight').value),
      bossHkBurstMaxTabs: Number(document.getElementById('setBossHkBurstTabs').value || 16),
      autoWarpEnabled: document.getElementById('setAutoWarp').checked,
      autoWarpMaxTunnels: Number(document.getElementById('setAutoWarpMax').value || 1),
      headless: document.getElementById('setHeadless').checked,
      preferHeadlessShell: document.getElementById('setPreferShell').checked,
      lowRamMode: document.getElementById('setLowRam').checked,
      blockHeavyAssets: document.getElementById('setBlockAssets').checked,
      disableCanvasRender: document.getElementById('setLightCanvas').checked,
      shiftRotationEnabled: document.getElementById('setShiftOn').checked,
      autoSwitchWhenDailyDone: document.getElementById('setShiftEarly').checked,
      mainYieldSlotWhenDone: document.getElementById('setMainYield').checked,
      bossHkSchedulerEnabled: document.getElementById('setBossHkOn').checked
    });
    document.getElementById('dlgSettings').close();
  } catch (err) {
    alert(err.message);
  }
};

// Table & proxy action delegates
document.getElementById('accountsTbody').addEventListener('change', async (ev) => {
  const chk = ev.target.closest('input[type="checkbox"][data-act="toggle-keep"]');
  if (!chk) return;
  const id = chk.dataset.id;
  const checked = chk.checked;
  chk.disabled = true;
  try {
    await api('/api/accounts', 'POST', { id, keepRunningAfterDaily: checked });
  } catch (err) {
    chk.checked = !checked;
    alert(err.message);
  } finally {
    chk.disabled = false;
  }
});

document.getElementById('chkPinRunningTop')?.addEventListener('change', (ev) => {
  pinRunningTop = Boolean(ev.target.checked);
  try { localStorage.setItem('vlm_pin_running_top', pinRunningTop ? '1' : '0'); } catch {}
  render();
});

document.getElementById('selQuickSort')?.addEventListener('change', async (ev) => {
  const sortBy = ev.target.value;
  if (!sortBy) return;
  try {
    await api('/api/accounts/reorder', 'POST', { sortBy });
  } catch (err) {
    alert(err.message);
  } finally {
    ev.target.value = '';
  }
});

document.getElementById('accountsTbody').addEventListener('dragstart', (ev) => {
  if (pinRunningTop || ev.target.closest('button, input, select')) {
    ev.preventDefault();
    return;
  }
  const tr = ev.target.closest('tr[data-acc-id]');
  if (!tr) return;
  dragAccountId = tr.dataset.accId;
  tr.style.opacity = '0.5';
});

document.getElementById('accountsTbody').addEventListener('dragend', (ev) => {
  const tr = ev.target.closest('tr[data-acc-id]');
  if (tr) tr.style.opacity = '';
  dragAccountId = null;
});

document.getElementById('accountsTbody').addEventListener('dragover', (ev) => {
  if (!dragAccountId || pinRunningTop) return;
  const tr = ev.target.closest('tr[data-acc-id]');
  if (tr) ev.preventDefault();
});

document.getElementById('accountsTbody').addEventListener('drop', async (ev) => {
  if (!dragAccountId || pinRunningTop) return;
  const tr = ev.target.closest('tr[data-acc-id]');
  if (!tr) return;
  ev.preventDefault();
  const targetId = tr.dataset.accId;
  const srcId = dragAccountId;
  dragAccountId = null;
  if (!targetId || srcId === targetId) return;
  const ids = (state.accounts || []).map((a) => a.id);
  const fromIdx = ids.indexOf(srcId);
  const toIdx = ids.indexOf(targetId);
  if (fromIdx < 0 || toIdx < 0) return;
  ids.splice(fromIdx, 1);
  ids.splice(toIdx, 0, srcId);
  try {
    await api('/api/accounts/reorder', 'POST', { orderedIds: ids });
  } catch (err) {
    alert(err.message);
  }
});

document.getElementById('accountsTbody').addEventListener('click', async (ev) => {
  const btn = ev.target.closest('button[data-act]');
  if (!btn) return;
  const act = btn.dataset.act;
  const id = btn.dataset.id;
  try {
    if (act === 'move-up') await api('/api/accounts/reorder', 'POST', { accountId: id, direction: 'up' });
    else if (act === 'move-down') await api('/api/accounts/reorder', 'POST', { accountId: id, direction: 'down' });
    else if (act === 'start') await api(`/api/accounts/${encodeURIComponent(id)}/start`, 'POST');
    else if (act === 'stop') await api(`/api/accounts/${encodeURIComponent(id)}/stop`, 'POST');
    else if (act === 'visible') await api(`/api/accounts/${encodeURIComponent(id)}/visible`, 'POST');
    else if (act === 'scan-name') {
      const rScan = await api(`/api/accounts/${encodeURIComponent(id)}/scan-name`, 'POST');
      if (rScan.blocked) alert(`Không thể tự mở Nick Chính để quét tên: ${rScan.reason}`);
      else if (rScan.charName) alert(`Đã quét tên nhân vật Chính: ${rScan.charName} (đã đồng bộ cho các Clone)`);
      else if (rScan.started || rScan.pending) alert('Đang đăng nhập nhanh Nick Chính để quét tên nhân vật, sẽ tự đồng bộ cho các Clone ngay khi vào game.');
    }
    else if (act === 'transfer') await api(`/api/accounts/${encodeURIComponent(id)}/transfer`, 'POST');
    else if (act === 'edit') {
      const acc = state.accounts.find((a) => a.id === id);
      if (acc) openAccountDialog({ kind: 'account', account: acc });
    } else if (act === 'del') {
      if (confirm('Xóa tài khoản này?')) await api(`/api/accounts/${encodeURIComponent(id)}`, 'DELETE');
    }
  } catch (err) {
    alert(err.message);
  }
});

document.getElementById('proxyStrip').addEventListener('click', async (ev) => {
  const btn = ev.target.closest('button[data-rotate]');
  if (!btn) return;
  try {
    await api(`/api/proxies/${encodeURIComponent(btn.dataset.rotate)}/rotate`, 'POST');
  } catch (err) {
    alert(err.message);
  }
});

document.getElementById('btnClearLogUi').onclick = () => {
  state.logs = [];
  renderLogs();
};

document.getElementById('statsGrid').addEventListener('click', async (ev) => {
  const btn = ev.target.closest('#btnResetTransferStats');
  if (!btn) return;
  if (!confirm('Đặt lại số liệu thống kê KNB/đồ đã dồn về 0?')) return;
  try {
    await api('/api/system/reset-transfer-stats', 'POST');
  } catch (err) {
    alert(err.message);
  }
});

// Live SSE connection
function connectEvents() {
  const es = new EventSource('/api/events');
  es.addEventListener('state', (ev) => {
    try {
      state = JSON.parse(ev.data);
      renderAll();
    } catch {}
  });
  es.addEventListener('log', (ev) => {
    try {
      const entry = JSON.parse(ev.data);
      state.logs.push(entry);
      if (state.logs.length > 150) state.logs.shift();
      renderLogs();
    } catch {}
  });
  es.onerror = () => {
    es.close();
    setTimeout(connectEvents, 2500);
  };
}

api('/api/state').then((s) => {
  state = s;
  renderAll();
  connectEvents();
  refreshUpdateStatus(false);
  setInterval(() => refreshUpdateStatus(false), 300000);
}).catch(console.error);

// Chế độ Treo máy tối màn hình toàn App (bảo vệ màn hình OLED/tiết kiệm pin)
(function initSleepOverlay() {
  const overlay = document.getElementById('sleepScreenOverlay');
  const card = document.getElementById('sleepCard');
  const clockEl = document.getElementById('sleepClock');
  const statsEl = document.getElementById('sleepStats');
  const btnSleep = document.getElementById('btnSleepScreen');
  const btnWake = document.getElementById('btnWakeScreen');
  if (!overlay || !btnSleep) return;

  let timer = null;
  let lastTapAt = 0;

  function updateSleepView() {
    if (clockEl) {
      clockEl.textContent = new Date().toLocaleTimeString('vi-VN', { hour12: false });
    }
    if (statsEl && state) {
      const accs = state.accounts || [];
      const runningCount = accs.filter((a) => ['RUNNING', 'LOGGING_IN', 'STARTING', 'TRANSFERRING'].includes(a.runtime?.status)).length;
      const q = state.queueSummary || {};
      statsEl.innerHTML = `🌑 Đang treo nền: <b>${runningCount}/${accs.length}</b> tài khoản • Pha <b>${esc(q.phase || 'IDLE')}</b> • Đã xong ngày: <b>${q.farmDoneCount || 0}/${q.totalEnabled || 0}</b>`;
    }
    if (card) {
      const minMark = Math.floor(Date.now() / 60000);
      const dx = ((minMark * 17) % 24) - 12;
      const dy = ((minMark * 29) % 36) - 18;
      card.style.transform = `translate(${dx}px, ${dy}px)`;
    }
  }

  function setSleepMode(on) {
    overlay.classList.toggle('hidden', !on);
    try { window.__androidNativeUi?.setScreenDimMode(Boolean(on)); } catch {}
    if (on) {
      updateSleepView();
      if (timer) clearInterval(timer);
      timer = setInterval(updateSleepView, 1000);
    } else if (timer) {
      clearInterval(timer);
      timer = null;
    }
  }

  btnSleep.addEventListener('click', () => setSleepMode(true));
  if (btnWake) btnWake.addEventListener('click', (e) => { e.stopPropagation(); setSleepMode(false); });
  overlay.addEventListener('dblclick', () => setSleepMode(false));
  overlay.addEventListener('touchend', (e) => {
    if (e.target === btnWake) return;
    const now = Date.now();
    if (now - lastTapAt < 400) {
      setSleepMode(false);
      lastTapAt = 0;
    } else {
      lastTapAt = now;
    }
  });
  document.addEventListener('keydown', (e) => {
    if (!overlay.classList.contains('hidden') && (e.key === 'Escape' || e.key === ' ' || e.key === 'Enter')) {
      setSleepMode(false);
    }
  });
})();
