import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { CdpClient, CdpPageSession } from './cdp-client.js';

const TRANSPARENT_PNG_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGMAAQAABQABDQottAAAAABJRU5ErkJggg==';
const EMPTY_MP3_HEADERS = [
  { name: 'Content-Type', value: 'audio/mpeg' },
  { name: 'Cache-Control', value: 'public, max-age=86400' }
];

const CANDIDATE_BROWSERS = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe'
];

export function findBrowserExecutable(configuredPath = '') {
  if (configuredPath && fs.existsSync(configuredPath)) return configuredPath;
  for (const p of CANDIDATE_BROWSERS) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = http.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

async function fetchJson(url, timeoutMs = 4000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(t);
  }
}

async function waitForCdpWsUrl(port, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const ver = await fetchJson(`http://127.0.0.1:${port}/json/version`, 1500);
      if (ver?.webSocketDebuggerUrl) return ver.webSocketDebuggerUrl;
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Không kết nối được CDP trên port ${port} sau ${timeoutMs}ms`);
}

class BrowserInstance {
  constructor({ id, exePath, userDataDir, port, headless, maxContexts = 8 }) {
    this.id = id;
    this.exePath = exePath;
    this.userDataDir = userDataDir;
    this.port = port;
    this.headless = headless;
    this.maxContexts = maxContexts;
    this.proc = null;
    this.client = null;
    this.activeContexts = new Set();
    this.closing = false;
  }

  async launch() {
    fs.mkdirSync(this.userDataDir, { recursive: true });
    const args = [
      `--remote-debugging-port=${this.port}`,
      `--user-data-dir=${this.userDataDir}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      '--disable-sync',
      '--disable-translate',
      '--disable-background-networking',
      '--disable-default-apps',
      '--disable-popup-blocking',
      '--disable-renderer-backgrounding',
      '--disable-background-timer-throttling',
      '--disable-backgrounding-occluded-windows',
      '--mute-audio',
      '--window-size=460,840'
    ];

    if (this.headless) {
      args.push(
        '--headless=new',
        '--disable-gpu',
        '--disable-software-rasterizer',
        '--blink-settings=imagesEnabled=false'
      );
    }

    this.proc = spawn(this.exePath, args, {
      stdio: 'ignore',
      windowsHide: this.headless
    });

    this.proc.on('exit', () => {
      this.closing = true;
      try { this.client?.close(); } catch {}
    });

    const wsUrl = await waitForCdpWsUrl(this.port, 15000);
    this.client = new CdpClient(wsUrl);
    await this.client.connect();
    await this.client.send('Target.setDiscoverTargets', { discover: true }).catch(() => {});
    return this;
  }

  isAlive() {
    return !this.closing && this.proc && this.proc.exitCode === null && this.client && !this.client.closed;
  }

  async close() {
    this.closing = true;
    try { this.client?.close(); } catch {}
    if (this.proc && this.proc.exitCode === null) {
      try { this.proc.kill('SIGTERM'); } catch {}
      setTimeout(() => {
        if (this.proc && this.proc.exitCode === null) {
          try { this.proc.kill('SIGKILL'); } catch {}
        }
      }, 1500).unref();
    }
  }
}

export class BrowserPoolManager {
  constructor({ profilesDir, settingsGetter, maxTabsPerBrowser = 8 }) {
    this.profilesDir = profilesDir;
    this.getSettings = settingsGetter;
    this.maxTabsPerBrowser = maxTabsPerBrowser;
    this.instances = [];
    this._launchLock = Promise.resolve();
  }

  async _acquireHeadlessBrowser() {
    let release;
    const prev = this._launchLock;
    this._launchLock = new Promise((r) => { release = r; });
    await prev;
    try {
      // Prune dead instances
      this.instances = this.instances.filter((b) => b.isAlive());
      const reusable = this.instances.find(
        (b) => b.headless && b.activeContexts.size < this.maxTabsPerBrowser
      );
      if (reusable) return reusable;

      const settings = this.getSettings();
      const exePath = findBrowserExecutable(settings.browserPath);
      if (!exePath) {
        throw new Error('Không tìm thấy Microsoft Edge hoặc Google Chrome trên máy.');
      }

      const id = `pool-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      const port = await getFreePort();
      const userDataDir = path.join(this.profilesDir, id);
      const inst = new BrowserInstance({
        id,
        exePath,
        userDataDir,
        port,
        headless: settings.headless !== false,
        maxContexts: this.maxTabsPerBrowser
      });
      await inst.launch();
      this.instances.push(inst);
      return inst;
    } finally {
      release();
    }
  }

  /**
   * Opens an isolated headless tab (BrowserContext) with optional proxy + resource blocker + preload script.
   */
  async createIsolatedPage({ accountId, proxyGroup, preloadScript = '', blockHeavyAssets = true, onBridgeMessage = null }) {
    const inst = await this._acquireHeadlessBrowser();
    const ctxParams = { disposeOnDetach: true };
    if (proxyGroup?.proxyUrl) {
      ctxParams.proxyServer = proxyGroup.proxyUrl;
      ctxParams.proxyBypassList = '127.0.0.1;localhost';
    }

    const { browserContextId } = await inst.client.send('Target.createBrowserContext', ctxParams);
    inst.activeContexts.add(browserContextId);

    let targetId = null;
    try {
      const created = await inst.client.send('Target.createTarget', {
        url: 'about:blank',
        browserContextId,
        width: 460,
        height: 840
      });
      targetId = created.targetId;

      const { sessionId } = await inst.client.send('Target.attachToTarget', {
        targetId,
        flatten: true
      });

      const page = new CdpPageSession(inst.client, targetId, sessionId, browserContextId);
      await page.send('Page.enable');
      await page.send('Runtime.enable');
      await page.send('Performance.enable').catch(() => {});
      await page.send('Emulation.setDeviceMetricsOverride', {
        width: 440,
        height: 820,
        deviceScaleFactor: 1,
        mobile: true
      }).catch(() => {});

      if (preloadScript) {
        await page.send('Page.addScriptToEvaluateOnNewDocument', {
          source: preloadScript
        });
      }

      if (onBridgeMessage) {
        await page.send('Runtime.addBinding', { name: '__pcBridgeEmit' });
        page.onCdp('Runtime.bindingCalled', (params) => {
          if (params.name === '__pcBridgeEmit') {
            onBridgeMessage(params.payload);
          }
        });
      }

      const needsAuth = Boolean(proxyGroup?.proxyUrl && proxyGroup?.username);
      if (blockHeavyAssets || needsAuth) {
        const patterns = [];
        if (blockHeavyAssets) {
          patterns.push(
            { resourceType: 'Image', requestStage: 'Request' },
            { resourceType: 'Media', requestStage: 'Request' },
            { resourceType: 'Font', requestStage: 'Request' }
          );
        } else {
          patterns.push({ urlPattern: '*', requestStage: 'Request' });
        }
        await page.send('Fetch.enable', {
          patterns,
          handleAuthRequests: needsAuth
        });

        page.onCdp('Fetch.requestPaused', async (ev) => {
          try {
            const type = ev.resourceType;
            const url = String(ev.request?.url || '').toLowerCase();
            if (blockHeavyAssets && (type === 'Image' || /\.(png|jpg|jpeg|gif|webp|ico|bmp)(\?|$)/i.test(url))) {
              await page.send('Fetch.fulfillRequest', {
                requestId: ev.requestId,
                responseCode: 200,
                responseHeaders: [
                  { name: 'Content-Type', value: 'image/png' },
                  { name: 'Cache-Control', value: 'public, max-age=86400' }
                ],
                body: TRANSPARENT_PNG_B64
              });
              return;
            }
            if (blockHeavyAssets && (type === 'Media' || type === 'Font' || /\.(mp3|ogg|wav|m4a|woff|woff2|ttf)(\?|$)/i.test(url))) {
              await page.send('Fetch.fulfillRequest', {
                requestId: ev.requestId,
                responseCode: 200,
                responseHeaders: EMPTY_MP3_HEADERS,
                body: ''
              });
              return;
            }
            await page.send('Fetch.continueRequest', { requestId: ev.requestId });
          } catch {}
        });

        if (needsAuth) {
          page.onCdp('Fetch.authRequired', async (ev) => {
            try {
              await page.send('Fetch.continueWithAuth', {
                requestId: ev.requestId,
                authChallengeResponse: {
                  response: 'ProvideCredentials',
                  username: proxyGroup.username,
                  password: proxyGroup.password || ''
                }
              });
            } catch {}
          });
        }
      }

      const closePage = async () => {
        page.destroyListeners();
        try {
          if (inst.isAlive()) {
            await inst.client.send('Target.closeTarget', { targetId }).catch(() => {});
            await inst.client.send('Target.disposeBrowserContext', { browserContextId }).catch(() => {});
          }
        } finally {
          inst.activeContexts.delete(browserContextId);
          if (inst.activeContexts.size === 0) {
            await inst.close();
            this.instances = this.instances.filter((b) => b !== inst);
          }
        }
      };

      return { instance: inst, page, closePage };
    } catch (err) {
      if (targetId && inst.isAlive()) {
        await inst.client.send('Target.closeTarget', { targetId }).catch(() => {});
      }
      if (inst.isAlive()) {
        await inst.client.send('Target.disposeBrowserContext', { browserContextId }).catch(() => {});
      }
      inst.activeContexts.delete(browserContextId);
      throw err;
    }
  }

  /**
   * Opens a visible browser window for manual inspection of an account.
   * Caller pauses headless worker first so `sess_ok` doesn't collide!
   */
  async launchVisibleWindow({ accountId, gameUrl, proxyGroup, sessionSnapshot }) {
    const settings = this.getSettings();
    const exePath = findBrowserExecutable(settings.browserPath);
    if (!exePath) throw new Error('Không tìm thấy Edge hoặc Chrome.');

    const port = await getFreePort();
    const userDataDir = path.join(this.profilesDir, `inspect-${accountId}`);
    fs.mkdirSync(userDataDir, { recursive: true });
    const args = [
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${userDataDir}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--window-size=480,860',
      `--app=${gameUrl}`
    ];
    if (proxyGroup?.proxyUrl) {
      args.push(`--proxy-server=${proxyGroup.proxyUrl}`);
    }

    const proc = spawn(exePath, args, { stdio: 'ignore', windowsHide: false });
    const wsUrl = await waitForCdpWsUrl(port, 12000).catch(() => null);
    if (wsUrl && sessionSnapshot && Object.keys(sessionSnapshot).length > 0) {
      try {
        const client = await new CdpClient(wsUrl).connect();
        const { targetInfos } = await client.send('Target.getTargets');
        const pageTarget = targetInfos.find((t) => t.type === 'page');
        if (pageTarget) {
          const { sessionId } = await client.send('Target.attachToTarget', {
            targetId: pageTarget.targetId,
            flatten: true
          });
          const snapJson = JSON.stringify(sessionSnapshot);
          await client.send('Page.addScriptToEvaluateOnNewDocument', {
            source: `(function(){try{var d=${snapJson};for(var k in d)if(Object.prototype.hasOwnProperty.call(d,k))localStorage.setItem(k,d[k]);}catch(e){}})();`
          }, sessionId);
          await client.send('Page.reload', { ignoreCache: false }, sessionId);
        }
        client.close();
      } catch {}
    }

    return proc;
  }

  async shutdownAll() {
    const all = [...this.instances];
    this.instances = [];
    await Promise.all(all.map((b) => b.close()));
  }
}
