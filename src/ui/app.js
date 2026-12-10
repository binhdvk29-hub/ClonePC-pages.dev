let state = {
  schedulerRunning: false,
  settings: {},
  proxyGroups: [],
  accounts: [],
  shifts: [],
  logs: []
};

let editMode = { kind: 'account', accountId: null };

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
  const totalGoldSent = accounts.reduce((s, a) => s + (Number(a.stats?.totalGoldSent) || 0), 0);
  const totalItemsSent = accounts.reduce((s, a) => s + (Number(a.stats?.totalItemsSent) || 0), 0);
  const mains = accounts.filter((a) => a.role === 'MAIN');

  document.getElementById('statsGrid').innerHTML = `
    <div class="card">
      <div class="stat-label">Tổng Tài Khoản</div>
      <div class="stat-val">${accounts.length} <span style="font-size:13px;color:var(--muted)">(${mains.length} Chính / ${accounts.length - mains.length} Clone)</span></div>
      <div class="stat-sub">Trạng thái: ${state.schedulerRunning ? '🟢 Hệ thống đang chạy' : '⚪ Chế độ chờ'}</div>
    </div>
    <div class="card">
      <div class="stat-label">Đang Online</div>
      <div class="stat-val">${running.length} tab</div>
      <div class="stat-sub">Giới hạn an toàn: ≤ 8 acc / 1 IP</div>
    </div>
    <div class="card">
      <div class="stat-label">Tổng JS Heap RAM</div>
      <div class="stat-val">${totalHeap.toFixed(1)} MB</div>
      <div class="stat-sub">${state.settings?.headless !== false ? 'Headless + Chặn ảnh/âm thanh' : 'Chế độ có giao diện'}</div>
    </div>
    <div class="card">
      <div class="stat-label">Tổng Đã Dồn Về Main</div>
      <div class="stat-val">${fmtNum(totalGoldSent)} Bạc</div>
      <div class="stat-sub">+ ${totalItemsSent} vật phẩm quý qua Hòm thư</div>
    </div>
  `;

  // Proxy & Shift bar
  const shifts = state.shifts || [];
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
  }).join('');

  document.getElementById('accCountHint').textContent = `${accounts.length} tài khoản đã lưu`;

  const pxMap = new Map((state.proxyGroups || []).map((g) => [g.id, g]));
  document.getElementById('accountsTbody').innerHTML = accounts.map((acc) => {
    const rt = acc.runtime || {};
    const px = pxMap.get(acc.proxyGroupId || 'direct');
    const isOnline = ['RUNNING', 'LOGGING_IN', 'STARTING', 'TRANSFERRING'].includes(rt.status);
    const dtTxt = rt.telemetry?.daTauQuest ? `DT: ${esc(rt.telemetry.daTauQuest)}` : '';
    const hkTxt = rt.telemetry?.bossHoangKim ? ` | HK: ${esc(rt.telemetry.bossHoangKim)}` : '';
    const progress = [rt.actionStatus || rt.phase, dtTxt + hkTxt].filter(Boolean).join('<br>');

    return `
      <tr>
        <td><span class="badge ${acc.role === 'MAIN' ? 'b-main' : 'b-clone'}">${acc.role}</span></td>
        <td>
          <div><b>${esc(acc.username)}</b> ${acc.charName ? `— <span style="color:#fbbf24">${esc(acc.charName)}</span>` : ''}</div>
          <div class="muted">${esc(rt.mapName || '')}${acc.transferConfig?.targetMainCharName ? ` → Về: ${esc(acc.transferConfig.targetMainCharName)}` : ''}</div>
        </td>
        <td>
          <div>${esc(px?.name || acc.proxyGroupId)}</div>
          <div class="muted">${acc.shiftGroup > 0 ? `Ca #${acc.shiftGroup}` : 'Tự xếp ca'}</div>
        </td>
        <td>
          ${statusBadge(rt.status)}
          ${rt.error ? `<div class="muted" style="color:#fca5a5">${esc(rt.error)}</div>` : ''}
        </td>
        <td>
          <div>Bạc: <b>${fmtNum(rt.gold)}</b></div>
          <div class="muted">KNB: ${fmtNum(rt.knb)}</div>
        </td>
        <td style="max-width:240px">${progress || '<span class="muted">—</span>'}</td>
        <td>
          <div>${fmtNum(acc.stats?.totalGoldSent)} Bạc</div>
          <div class="muted">${acc.stats?.totalItemsSent || 0} đồ (${acc.stats?.totalTransfers || 0} lần)</div>
        </td>
        <td>${rt.heapMb ? `${rt.heapMb} MB` : '—'}</td>
        <td>
          <div style="display:flex;flex-wrap:wrap;gap:4px">
            ${isOnline
              ? `<button class="sm danger" data-act="stop" data-id="${esc(acc.id)}">Dừng</button>`
              : `<button class="sm success" data-act="start" data-id="${esc(acc.id)}">Chạy</button>`}
            <button class="sm" data-act="visible" data-id="${esc(acc.id)}" title="Tạm dừng headless & mở cửa sổ xem">👁 Xem</button>
            ${acc.role === 'CLONE' ? `<button class="sm info" data-act="transfer" data-id="${esc(acc.id)}">📦 Dồn Thư</button>` : ''}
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
    thap: false, onlyTowerHetAction: 'FARM', onlyTowerStMax: 0, afterTowerHetAction: 'FARM', afterTowerStMax: 0,
    qua: true, khan: true, ttl: true, tt2: true, theGiaoDich: false, knbMua: 0
  };
  const tc = account?.transferConfig || {
    enabled: true, targetMainCharName: '', keepGold: 500000, sendGoldThreshold: 1000000,
    intervalMinutes: 60, transferAfterDaily: true,
    categories: ['vlmt', 'ttk', 'rngua', 'hkmp', 'hk', 'bk', 'dophotim']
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
      <label class="chk"><input type="checkbox" id="aThap" ${ac.thap ? 'checked' : ''} /> Chỉ Leo Tháp</label>
      <label class="chk"><input type="checkbox" id="aQua" ${ac.qua ? 'checked' : ''} /> Nhận Quà</label>
      <label class="chk"><input type="checkbox" id="aKhan" ${ac.khan ? 'checked' : ''} /> Khẩn / Phúc Lợi</label>
      <label class="chk"><input type="checkbox" id="aTtl" ${ac.ttl ? 'checked' : ''} /> Tiên Thảo Lộ</label>
      <label class="chk"><input type="checkbox" id="aTt2" ${ac.tt2 ? 'checked' : ''} /> Tiên Thảo Lộ ĐB</label>
      <label class="chk"><input type="checkbox" id="aGd" ${ac.theGiaoDich ? 'checked' : ''} /> Mua Thẻ Giao Dịch</label>
      <label class="chk"><input type="checkbox" id="aAfter" ${ac.afterDailyEnabled ? 'checked' : ''} /> Xong ngày → Luyện công / Tháp</label>
    </div>
    <div class="grid-2">
      <div class="field"><label>Số LB Sát Thủ dùng tối đa/ngày (0 = không giới hạn)</label><input type="number" id="aStMax" min="0" value="${ac.stUseMax || 0}" /></div>
      <div class="field"><label>Map Luyện công (130+)</label>
        <select id="aFarmMap">
          <option value="Mạc Bắc Thảo Nguyên" ${ac.farmMap === 'Mạc Bắc Thảo Nguyên' ? 'selected' : ''}>Mạc Bắc Thảo Nguyên</option>
          <option value="Vi sơn đảo" ${ac.farmMap === 'Vi sơn đảo' ? 'selected' : ''}>Vi sơn đảo</option>
        </select>
      </div>
      <div class="field"><label>Hết 1000 tầng Tháp → Làm gì</label>
        <select id="aThapHet">
          <option value="FARM" ${ac.onlyTowerHetAction !== 'SAT_THU' ? 'selected' : ''}>Luyện công - Chọn map</option>
          <option value="SAT_THU" ${ac.onlyTowerHetAction === 'SAT_THU' ? 'selected' : ''}>Đánh Boss ST → Luyện công</option>
        </select>
      </div>
      <div class="field"><label>Mua KNB mỗi ngày</label><input type="number" id="aKnbMua" min="0" max="1000" value="${ac.knbMua || 0}" /></div>
    </div>

    <hr class="sep" />
    <h4 style="margin:0 0 6px 0;">Tự động Dồn Tài Nguyên (Hòm Thư → Nick Chính)</h4>
    <div class="checks">
      <label class="chk"><input type="checkbox" id="tEnabled" ${tc.enabled ? 'checked' : ''} /> Tự động gửi Thư dồn về Main</label>
      <label class="chk"><input type="checkbox" id="tAfterDaily" ${tc.transferAfterDaily !== false ? 'checked' : ''} /> Dồn ngay trước khi Đổi Ca</label>
    </div>
    <div class="grid-2">
      <div class="field"><label>Tên Nhân Vật Chính (ưu tiên nếu khác Nick Chính mặc định)</label><input type="text" id="tMainName" value="${esc(tc.targetMainCharName || '')}" placeholder="Để trống = lấy tự động theo Nick Chính" /></div>
      <div class="field"><label>Chu kỳ kiểm tra &amp; dồn đồ (phút)</label><input type="number" id="tInterval" min="10" value="${tc.intervalMinutes || 60}" /></div>
      <div class="field"><label>Bạc giữ lại cho Clone (làm Dã Tẩu)</label><input type="number" id="tKeepGold" min="0" value="${tc.keepGold ?? 500000}" /></div>
      <div class="field"><label>Ngưỡng Bạc tối thiểu mới gửi</label><input type="number" id="tThresholdGold" min="0" value="${tc.sendGoldThreshold ?? 1000000}" /></div>
    </div>
    <div class="field"><label>Loại vật phẩm tự động gom gửi Thư về Chính</label></div>
    <div class="checks">
      <label class="chk"><input type="checkbox" class="tCat" value="vlmt" ${cats.has('vlmt') ? 'checked' : ''} /> Võ Lâm Mật Tịch</label>
      <label class="chk"><input type="checkbox" class="tCat" value="ttk" ${cats.has('ttk') ? 'checked' : ''} /> Tẩy Tủy Kinh</label>
      <label class="chk"><input type="checkbox" class="tCat" value="rngua" ${cats.has('rngua') ? 'checked' : ''} /> Rương Ngựa</label>
      <label class="chk"><input type="checkbox" class="tCat" value="hkmp" ${cats.has('hkmp') ? 'checked' : ''} /> HKMP</label>
      <label class="chk"><input type="checkbox" class="tCat" value="hk" ${cats.has('hk') ? 'checked' : ''} /> Đồ Hoàng Kim</label>
      <label class="chk"><input type="checkbox" class="tCat" value="bk" ${cats.has('bk') ? 'checked' : ''} /> Đồ Bạch Kim</label>
      <label class="chk"><input type="checkbox" class="tCat" value="dophotim" ${cats.has('dophotim') ? 'checked' : ''} /> Đồ Phổ / Huyền Tinh / Bảo Thạch</label>
    </div>
  `;

  document.getElementById('dlgAccount').showModal();
}

document.getElementById('btnSaveAccount').addEventListener('click', async () => {
  try {
    const autoConfig = {
      on: document.getElementById('aOn').checked,
      dt: document.getElementById('aDt').checked,
      ldtMua: document.getElementById('aLdtMua').checked,
      pd: document.getElementById('aPd').checked,
      st: document.getElementById('aSt').checked,
      stUseMax: Number(document.getElementById('aStMax').value || 0),
      pb: document.getElementById('aPb').checked,
      tbk: document.getElementById('aTbk').checked,
      thap: document.getElementById('aThap').checked,
      qua: document.getElementById('aQua').checked,
      khan: document.getElementById('aKhan').checked,
      ttl: document.getElementById('aTtl').checked,
      tt2: document.getElementById('aTt2').checked,
      theGiaoDich: document.getElementById('aGd').checked,
      knbMua: Number(document.getElementById('aKnbMua').value || 0),
      afterDailyEnabled: document.getElementById('aAfter').checked,
      afterDailyFarm: document.getElementById('aAfter').checked,
      farmMap: document.getElementById('aFarmMap').value,
      onlyTowerHetAction: document.getElementById('aThapHet').value,
      afterTowerHetAction: document.getElementById('aThapHet').value
    };
    const transferConfig = {
      enabled: document.getElementById('tEnabled').checked,
      transferAfterDaily: document.getElementById('tAfterDaily').checked,
      targetMainCharName: document.getElementById('tMainName').value.trim(),
      intervalMinutes: Number(document.getElementById('tInterval').value || 60),
      keepGold: Number(document.getElementById('tKeepGold').value || 0),
      sendGoldThreshold: Number(document.getElementById('tThresholdGold').value || 0),
      categories: Array.from(document.querySelectorAll('.tCat:checked')).map((c) => c.value)
    };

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

// Header buttons
document.getElementById('btnStartAll').onclick = () => api('/api/system/start-all', 'POST').catch((e) => alert(e.message));
document.getElementById('btnStopAll').onclick = () => api('/api/system/stop-all', 'POST').catch((e) => alert(e.message));
document.getElementById('btnClaimAll').onclick = () => api('/api/mains/claim-all', 'POST').catch((e) => alert(e.message));
document.getElementById('btnAddAcc').onclick = () => openAccountDialog({ kind: 'account', account: null });
document.getElementById('btnClonePreset').onclick = () => openAccountDialog({ kind: 'preset', account: null });

// Bulk import
document.getElementById('btnBulkImport').onclick = () => {
  document.getElementById('bulkProxy').innerHTML = (state.proxyGroups || [])
    .map((g) => `<option value="${esc(g.id)}">${esc(g.name)}</option>`).join('');
  document.getElementById('dlgBulk').showModal();
};
document.getElementById('btnRunBulk').onclick = async () => {
  try {
    const res = await api('/api/accounts/bulk', 'POST', {
      text: document.getElementById('bulkText').value,
      defaults: {
        role: document.getElementById('bulkRole').value,
        proxyGroupId: document.getElementById('bulkProxy').value
      }
    });
    document.getElementById('bulkText').value = '';
    document.getElementById('dlgBulk').close();
    alert(`Đã nhập ${res.addedCount} tài khoản.${res.skipped.length ? ' Bỏ qua trùng: ' + res.skipped.join(', ') : ''}`);
  } catch (err) {
    alert(err.message);
  }
};

// Proxy manager
function renderProxyListEdit() {
  document.getElementById('proxyListEdit').innerHTML = (state.proxyGroups || []).map((g) => `
    <div class="proxy-chip" style="margin-bottom:6px;width:100%">
      <div>
        <b>${esc(g.name)}</b> <span class="muted">[${esc(g.id)}]</span>
        <div class="muted">${g.proxyUrl ? esc(g.proxyUrl) : 'Mạng trực tiếp PC'} — Max ${g.maxOnline}/IP</div>
      </div>
      ${g.id !== 'direct' ? `<button class="sm danger" data-del-px="${esc(g.id)}">Xóa</button>` : ''}
    </div>
  `).join('');
}
document.getElementById('btnProxyMgr').onclick = () => {
  renderProxyListEdit();
  document.getElementById('dlgProxy').showModal();
};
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
document.getElementById('btnSettings').onclick = () => {
  const s = state.settings || {};
  document.getElementById('setUrl').value = s.gameUrl || 'https://volamidle.pages.dev';
  document.getElementById('setBrowser').value = s.browserPath || '';
  document.getElementById('setFps').value = s.fpsHeadlessMs || 115;
  document.getElementById('setStagger').value = s.staggerLoginMs || 4500;
  document.getElementById('setReload').value = s.softReloadMinutes || 240;
  document.getElementById('setShiftMin').value = s.shiftDurationMinutes || 90;
  document.getElementById('setHeadless').checked = s.headless !== false;
  document.getElementById('setBlockAssets').checked = s.blockHeavyAssets !== false;
  document.getElementById('setLightCanvas').checked = Boolean(s.disableCanvasRender);
  document.getElementById('setShiftOn').checked = s.shiftRotationEnabled !== false;
  document.getElementById('setShiftEarly').checked = s.autoSwitchWhenDailyDone !== false;
  document.getElementById('dlgSettings').showModal();
};
document.getElementById('btnSaveSettings').onclick = async () => {
  try {
    await api('/api/settings', 'POST', {
      gameUrl: document.getElementById('setUrl').value.trim(),
      browserPath: document.getElementById('setBrowser').value.trim(),
      fpsHeadlessMs: Number(document.getElementById('setFps').value || 115),
      staggerLoginMs: Number(document.getElementById('setStagger').value || 4500),
      softReloadMinutes: Number(document.getElementById('setReload').value || 240),
      shiftDurationMinutes: Number(document.getElementById('setShiftMin').value || 90),
      headless: document.getElementById('setHeadless').checked,
      blockHeavyAssets: document.getElementById('setBlockAssets').checked,
      disableCanvasRender: document.getElementById('setLightCanvas').checked,
      shiftRotationEnabled: document.getElementById('setShiftOn').checked,
      autoSwitchWhenDailyDone: document.getElementById('setShiftEarly').checked
    });
    document.getElementById('dlgSettings').close();
  } catch (err) {
    alert(err.message);
  }
};

// Table & proxy action delegates
document.getElementById('accountsTbody').addEventListener('click', async (ev) => {
  const btn = ev.target.closest('button[data-act]');
  if (!btn) return;
  const act = btn.dataset.act;
  const id = btn.dataset.id;
  try {
    if (act === 'start') await api(`/api/accounts/${encodeURIComponent(id)}/start`, 'POST');
    else if (act === 'stop') await api(`/api/accounts/${encodeURIComponent(id)}/stop`, 'POST');
    else if (act === 'visible') await api(`/api/accounts/${encodeURIComponent(id)}/visible`, 'POST');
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
}).catch(console.error);
