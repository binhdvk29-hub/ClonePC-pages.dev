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

export function createDashboardServer({ store, coordinator }) {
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
    }, 180);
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
        broadcast('state', coordinator.getDashboardSnapshot());
        return sendJson(res, 200, { ok: true, proxyGroup: record });
      }
      const proxyRotateMatch = p.match(/^\/api\/proxies\/([^/]+)\/rotate$/);
      if (m === 'POST' && proxyRotateMatch) {
        await coordinator.rotateProxyGroupShift(decodeURIComponent(proxyRotateMatch[1]));
        return sendJson(res, 200, { ok: true });
      }
      const proxyDelMatch = p.match(/^\/api\/proxies\/([^/]+)$/);
      if (m === 'DELETE' && proxyDelMatch) {
        store.deleteProxyGroup(decodeURIComponent(proxyDelMatch[1]));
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
        if (body.pushRunning) {
          await coordinator.pushAutoConfigToRunning(acc.id).catch(() => {});
        }
        broadcast('state', coordinator.getDashboardSnapshot());
        return sendJson(res, 200, { ok: true, account: { ...acc, password: '••••••' } });
      }
      if (m === 'POST' && p === '/api/accounts/bulk') {
        const body = await readJsonBody(req);
        const result = store.bulkImportAccounts(body.text || '', body.defaults || {});
        broadcast('state', coordinator.getDashboardSnapshot());
        return sendJson(res, 200, { ok: true, addedCount: result.added.length, skipped: result.skipped });
      }
      if (m === 'POST' && p === '/api/accounts/preset') {
        const body = await readJsonBody(req);
        const count = store.applyPresetToClones(body);
        for (const acc of store.listAccounts()) {
          if (acc.role === 'CLONE' || (body.accountIds && body.accountIds.includes(acc.id))) {
            await coordinator.pushAutoConfigToRunning(acc.id).catch(() => {});
          }
        }
        broadcast('state', coordinator.getDashboardSnapshot());
        return sendJson(res, 200, { ok: true, updatedCount: count });
      }
      if (m === 'POST' && p === '/api/mains/claim-all') {
        const results = await coordinator.claimAllOnMains();
        return sendJson(res, 200, { ok: true, results });
      }

      const accActionMatch = p.match(/^\/api\/accounts\/([^/]+)\/(start|stop|visible|transfer|push-auto)$/);
      if (m === 'POST' && accActionMatch) {
        const id = decodeURIComponent(accActionMatch[1]);
        const action = accActionMatch[2];
        if (action === 'start') await coordinator.startAccount(id, { bypassStagger: true });
        else if (action === 'stop') await coordinator.stopAccount(id);
        else if (action === 'visible') await coordinator.openVisibleInspector(id);
        else if (action === 'transfer') {
          const resTransfer = await coordinator.runTransferForClone(id);
          return sendJson(res, 200, resTransfer);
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
