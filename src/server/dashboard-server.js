import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UI_DIR = path.resolve(__dirname, '../ui');

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function readJsonBody(req, maxBytes = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (c) => {
      total += c.length;
      if (total > maxBytes) {
        req.destroy();
        reject(new Error('Payload too large'));
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

export function createDashboardServer({ store, coordinator, shutdownToken = '', onShutdown = null, updater = null }) {
  const sseClients = new Set();

  const broadcast = (event, payload) => {
    const msg = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const res of sseClients) {
      try { res.write(msg); } catch { sseClients.delete(res); }
    }
  };

  let stateTimer = null;
  const onState = () => {
    if (stateTimer) return;
    stateTimer = setTimeout(() => {
      stateTimer = null;
      broadcast('state', coordinator.getDashboardSnapshot());
    }, 100);
  };
  const onLog = (entry) => broadcast('log', entry);

  coordinator.on('state', onState);
  coordinator.on('log', onLog);

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
      const p = url.pathname;
      const m = req.method || 'GET';

      // Static UI assets
      if (m === 'GET' && (p === '/' || p === '/index.html')) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(fs.readFileSync(path.join(UI_DIR, 'index.html'), 'utf8'));
        return;
      }
      if (m === 'GET' && p === '/app.js') {
        res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
        res.end(fs.readFileSync(path.join(UI_DIR, 'app.js'), 'utf8'));
        return;
      }
      if (m === 'GET' && p === '/favicon.ico') {
        const icoPath = path.join(UI_DIR, 'favicon.ico');
        if (fs.existsSync(icoPath)) {
          res.writeHead(200, {
            'Content-Type': 'image/x-icon',
            'Cache-Control': 'public, max-age=86400'
          });
          res.end(fs.readFileSync(icoPath));
        } else {
          res.writeHead(204);
          res.end();
        }
        return;
      }

      // Health Check
      if (m === 'GET' && p === '/api/health') {
        return sendJson(res, 200, {
          ok: true,
          pid: process.pid,
          port: server.address()?.port || store.getSettings().port,
          accounts: store.listAccounts().length,
          uptimeSec: Math.floor(process.uptime()),
          buildId: updater ? updater.getStatus().currentBuildId : 'dev',
          system: coordinator.getSystemMetrics()
        });
      }

      // SSE Stream
      if (m === 'GET' && p === '/api/events') {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive'
        });
        res.write(`event: state\ndata: ${JSON.stringify(coordinator.getDashboardSnapshot())}\n\n`);
        sseClients.add(res);
        const keepAlive = setInterval(() => {
          try { res.write(': ping\n\n'); } catch {}
        }, 15000);
        req.on('close', () => {
          clearInterval(keepAlive);
          sseClients.delete(res);
        });
        return;
      }

      // State Snapshot
      if (m === 'GET' && p === '/api/state') {
        return sendJson(res, 200, coordinator.getDashboardSnapshot());
      }

      // System controls
      if (m === 'POST' && p === '/api/system/start-all') {
        await coordinator.startAllWithShiftPlan();
        return sendJson(res, 200, { ok: true });
      }
      if (m === 'POST' && p === '/api/system/stop-all') {
        await coordinator.stopAll();
        return sendJson(res, 200, { ok: true });
      }
      if (m === 'POST' && p === '/api/system/free-ram') {
        const result = await coordinator.freeRamAll();
        return sendJson(res, 200, result);
      }
      if (m === 'POST' && p === '/api/system/reset-transfer-stats') {
        const resetCount = coordinator.resetTransferStats();
        return sendJson(res, 200, { ok: true, resetCount });
      }
      if (m === 'POST' && p === '/api/system/reset-daily-queue') {
        const body = await readJsonBody(req).catch(() => ({}));
        const resetCount = coordinator.resetDailyQueue(body?.accountId || null);
        broadcast('state', coordinator.getDashboardSnapshot());
        return sendJson(res, 200, { ok: true, resetCount });
      }
      if (m === 'POST' && p === '/api/system/clear-rare-loot') {
        const clearedCount = store.clearRareLootHistory();
        broadcast('state', coordinator.getDashboardSnapshot());
        return sendJson(res, 200, { ok: true, clearedCount });
      }
      if (m === 'GET' && p === '/api/system/browser-info') {
        return sendJson(res, 200, { ok: true, system: coordinator.getSystemMetrics() });
      }
      if (m === 'POST' && p === '/api/system/install-headless-shell') {
        const result = await coordinator.installHeadlessShellEngine();
        broadcast('state', coordinator.getDashboardSnapshot());
        return sendJson(res, 200, result);
      }
      if (m === 'GET' && p === '/api/system/update-status') {
        const forceRemote = url.searchParams.get('force') === '1';
        const st = updater
          ? (updater.getStatusAsync ? await updater.getStatusAsync({ forceRemote }) : updater.getStatus())
          : { isPortable: false, hasStagedUpdate: false, hasSourceChanges: false, hasGithubUpdate: false, currentBuildId: 'dev' };
        return sendJson(res, 200, { ok: true, ...st });
      }
      if (m === 'POST' && p === '/api/system/apply-update') {
        if (!updater) {
          return sendJson(res, 400, { ok: false, error: 'Chức năng cập nhật chưa được kích hoạt' });
        }
        const body = await readJsonBody(req);
        const result = await updater.applyUpdate({
          rebuildIfNeeded: body.rebuildIfNeeded !== false,
          openUiAfterRestart: Boolean(body.openUiAfterRestart),
          source: body.source || 'auto'
        });
        return sendJson(res, 200, result);
      }
      if (m === 'POST' && p === '/api/system/shutdown') {
        if (!shutdownToken || typeof onShutdown !== 'function') {
          return sendJson(res, 403, { ok: false, error: 'Shutdown endpoint disabled' });
        }
        const reqToken = String(req.headers['x-shutdown-token'] || '');
        if (reqToken !== shutdownToken) {
          return sendJson(res, 403, { ok: false, error: 'Forbidden' });
        }
        sendJson(res, 200, { ok: true, shuttingDown: true });
        setTimeout(() => {
          Promise.resolve(onShutdown(0)).catch(() => process.exit(0));
        }, 50);
        return;
      }
      if (m === 'POST' && p === '/api/system/exit-app') {
        if (typeof onShutdown !== 'function') {
          return sendJson(res, 400, { ok: false, error: 'Chức năng thoát ứng dụng chưa được kích hoạt' });
        }
        sendJson(res, 200, { ok: true, exiting: true });
        setTimeout(() => {
          Promise.resolve(onShutdown(43)).catch(() => process.exit(43));
        }, 60);
        return;
      }
      if (m === 'POST' && p === '/api/settings') {
        const body = await readJsonBody(req);
        const updated = store.updateSettings(body);
        broadcast('state', coordinator.getDashboardSnapshot());
        return sendJson(res, 200, { ok: true, settings: updated });
      }

      // Proxy Groups
      if (m === 'POST' && p === '/api/proxies') {
        const body = await readJsonBody(req);
        const record = store.upsertProxyGroup(body);
        if (record.type === 'proxy' && coordinator.schedulerRunning) {
          await coordinator.socksBridge.syncAll(store.listProxyGroups()).catch(() => {});
        }
        broadcast('state', coordinator.getDashboardSnapshot());
        return sendJson(res, 200, { ok: true, proxyGroup: coordinator.sanitizeProxyGroupForUi(record) });
      }
      const proxyTestMatch = p.match(/^\/api\/proxies\/([^/]+)\/test$/);
      if (m === 'POST' && proxyTestMatch) {
        const result = await coordinator.testStandardProxy(decodeURIComponent(proxyTestMatch[1]));
        return sendJson(res, 200, result);
      }
      const proxyTestWgMatch = p.match(/^\/api\/proxies\/([^/]+)\/test-wg$/);
      if (m === 'POST' && proxyTestWgMatch) {
        const result = await coordinator.testWireGuardProxy(decodeURIComponent(proxyTestWgMatch[1]));
        return sendJson(res, 200, result);
      }
      const proxyRotateMatch = p.match(/^\/api\/proxies\/([^/]+)\/rotate$/);
      if (m === 'POST' && proxyRotateMatch) {
        await coordinator.rotateProxyGroupShift(decodeURIComponent(proxyRotateMatch[1]));
        return sendJson(res, 200, { ok: true });
      }
      const proxyDelMatch = p.match(/^\/api\/proxies\/([^/]+)$/);
      if (m === 'DELETE' && proxyDelMatch) {
        const gid = decodeURIComponent(proxyDelMatch[1]);
        store.deleteProxyGroup(gid);
        await coordinator.socksBridge.syncAll(store.listProxyGroups()).catch(() => {});
        broadcast('state', coordinator.getDashboardSnapshot());
        return sendJson(res, 200, { ok: true });
      }

      // Accounts CRUD + Bulk + Preset
      if (m === 'POST' && p === '/api/accounts') {
        const body = await readJsonBody(req);
        if (body.id && (body.password === '' || body.password === '••••••')) {
          const existing = store.getAccount(body.id);
          if (existing) body.password = existing.password;
        }
        const acc = store.upsertAccount(body);
        if (acc.role === 'MAIN' && body.username !== undefined) {
          if (acc.charName) {
            coordinator.syncMainCharNameToClones(acc.id, acc.charName);
          } else {
            coordinator.scanMainCharName(acc.id).catch(() => {});
          }
        }
        if (body.pushRunning) {
          await coordinator.pushAutoConfigToRunning(acc.id).catch(() => {});
        }
        broadcast('state', coordinator.getDashboardSnapshot());
        return sendJson(res, 200, { ok: true, account: { ...acc, password: '••••••' } });
      }
      if (m === 'GET' && p === '/api/accounts/export') {
        const text = store.exportAccountsText();
        const filename = 'volam-accounts.txt';
        if (url.searchParams.get('download') === '1') {
          res.writeHead(200, {
            'Content-Type': 'text/plain; charset=utf-8',
            'Content-Disposition': `attachment; filename="${filename}"`,
            'Cache-Control': 'no-store'
          });
          res.end(text, 'utf8');
          return;
        }
        return sendJson(res, 200, { ok: true, filename, count: store.listAccounts().length, text });
      }
      if (m === 'POST' && p === '/api/accounts/bulk') {
        const body = await readJsonBody(req);
        const result = store.bulkImportAccounts(body.text || '', body.defaults || {}, {
          updateExisting: Boolean(body.updateExisting)
        });
        broadcast('state', coordinator.getDashboardSnapshot());
        return sendJson(res, 200, {
          ok: true,
          addedCount: result.added.length,
          updatedCount: (result.updated || []).length,
          skipped: result.skipped
        });
      }
      if (m === 'POST' && p === '/api/accounts/reorder') {
        const body = await readJsonBody(req);
        const list = store.reorderAccounts({
          orderedIds: Array.isArray(body.orderedIds) ? body.orderedIds : null,
          accountId: String(body.accountId || ''),
          direction: String(body.direction || ''),
          targetIndex: body.targetIndex !== undefined ? body.targetIndex : null,
          sortBy: String(body.sortBy || '')
        });
        broadcast('state', coordinator.getDashboardSnapshot());
        return sendJson(res, 200, { ok: true, count: list.length });
      }
      if (m === 'POST' && p === '/api/accounts/preset') {
        const body = await readJsonBody(req);
        const scope = String(body.scope || 'CLONE').toUpperCase() === 'ALL' ? 'ALL' : 'CLONE';
        const count = store.applyPresetToClones({
          autoConfig: body.autoConfig,
          transferConfig: body.transferConfig,
          accountIds: body.accountIds,
          scope
        });
        for (const acc of store.listAccounts()) {
          const shouldPush = scope === 'ALL' || acc.role === 'CLONE' || (body.accountIds && body.accountIds.includes(acc.id));
          if (shouldPush) {
            await coordinator.pushAutoConfigToRunning(acc.id).catch(() => {});
          }
        }
        broadcast('state', coordinator.getDashboardSnapshot());
        return sendJson(res, 200, { ok: true, updatedCount: count });
      }
      if (m === 'POST' && p === '/api/accounts/apply-auto-all') {
        const body = await readJsonBody(req);
        if (!body.autoConfig || typeof body.autoConfig !== 'object') {
          return sendJson(res, 400, { ok: false, error: 'Thiếu dữ liệu autoConfig' });
        }
        const updatedCount = store.applyAutoToAllAccounts(body.autoConfig);
        let pushedRunningCount = 0;
        for (const acc of store.listAccounts()) {
          const rt = coordinator.workers.get(acc.id);
          if (rt && rt.page && rt.status === 'RUNNING') {
            await coordinator.pushAutoConfigToRunning(acc.id).then(() => {
              pushedRunningCount++;
            }).catch(() => {});
          }
        }
        broadcast('state', coordinator.getDashboardSnapshot());
        return sendJson(res, 200, { ok: true, updatedCount, pushedRunningCount });
      }
      if (m === 'POST' && p === '/api/accounts/apply-compact-preset') {
        const resPreset = await coordinator.applyCompactFarmPresetAll();
        broadcast('state', coordinator.getDashboardSnapshot());
        return sendJson(res, 200, { ok: true, ...resPreset });
      }
      if (m === 'POST' && p === '/api/mains/claim-all') {
        const results = await coordinator.claimAllOnMains();
        return sendJson(res, 200, { ok: true, results });
      }

      const accActionMatch = p.match(/^\/api\/accounts\/([^/]+)\/(start|stop|visible|transfer|push-auto|scan-name)$/);
      if (m === 'POST' && accActionMatch) {
        const id = decodeURIComponent(accActionMatch[1]);
        const action = accActionMatch[2];
        if (action === 'start') await coordinator.startAccount(id, { bypassStagger: true });
        else if (action === 'stop') await coordinator.stopAccount(id, { manualPause: true });
        else if (action === 'visible') await coordinator.openVisibleInspector(id);
        else if (action === 'transfer') {
          const resTransfer = await coordinator.runTransferForAccount(id, { manual: true });
          return sendJson(res, 200, resTransfer);
        } else if (action === 'scan-name') {
          const resScan = await coordinator.scanMainCharName(id);
          broadcast('state', coordinator.getDashboardSnapshot());
          return sendJson(res, 200, { ok: true, ...resScan });
        } else if (action === 'push-auto') {
          const body = await readJsonBody(req);
          if (body.autoConfig || body.transferConfig) {
            store.upsertAccount({ id, autoConfig: body.autoConfig, transferConfig: body.transferConfig });
          }
          await coordinator.pushAutoConfigToRunning(id);
        }
        broadcast('state', coordinator.getDashboardSnapshot());
        return sendJson(res, 200, { ok: true });
      }

      const accDelMatch = p.match(/^\/api\/accounts\/([^/]+)$/);
      if (m === 'DELETE' && accDelMatch) {
        const id = decodeURIComponent(accDelMatch[1]);
        await coordinator.stopAccount(id).catch(() => {});
        store.deleteAccount(id);
        broadcast('state', coordinator.getDashboardSnapshot());
        return sendJson(res, 200, { ok: true });
      }

      sendJson(res, 404, { ok: false, error: 'Not Found' });
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err.message });
    }
  });

  server.cleanup = () => {
    coordinator.off('state', onState);
    coordinator.off('log', onLog);
    if (stateTimer) clearTimeout(stateTimer);
    for (const r of sseClients) {
      try { r.end(); } catch {}
    }
    sseClients.clear();
  };

  return server;
}
