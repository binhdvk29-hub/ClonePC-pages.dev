import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { spawn, execFile, execFileSync } from 'node:child_process';
import { CdpClient, CdpPageSession } from './cdp-client.js';
import { buildLoginAndProbeScript } from '../inject/login-step.js';
import { findInstalledHeadlessShell } from './browser-installer.js';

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

const CANDIDATE_VISIBLE_BROWSERS = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe'
];

export function isHeadlessShellPath(exePath = '') {
  return /chrome-headless-shell/i.test(path.basename(String(exePath || '')));
}

export function findBrowserExecutable(configuredPath = '', { dataDir = '', preferHeadlessShell = false, requireVisibleGui = false } = {}) {
  if (configuredPath && fs.existsSync(configuredPath)) {
    if (!requireVisibleGui || !isHeadlessShellPath(configuredPath)) {
      return configuredPath;
    }
  }
  if (!requireVisibleGui && preferHeadlessShell && dataDir) {
    const shellExe = findInstalledHeadlessShell(dataDir);
    if (shellExe) return shellExe;
  }
  const list = requireVisibleGui ? CANDIDATE_VISIBLE_BROWSERS : CANDIDATE_BROWSERS;
  for (const p of list) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

export function buildVisibleLaunchArgs({
  port = 0,
  userDataDir,
  gameUrl,
  proxyGroup = null,
  needsAuth = false
}) {
  const args = [];
  if (port > 0) args.push(`--remote-debugging-port=${port}`);
  if (userDataDir) args.push(`--user-data-dir=${userDataDir}`);
  args.push(
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-sync',
    '--disable-background-mode',
    '--disable-background-networking',
    '--disable-component-update',
    '--disable-default-apps',
    '--disable-domain-reliability',
    '--disable-client-side-phishing-detection',
    '--disable-breakpad',
    '--disable-hang-monitor',
    '--disable-popup-blocking',
    '--metrics-recording-only',
    '--no-pings',
    '--renderer-process-limit=1',
    '--disk-cache-size=20971520',
    '--js-flags=--max-old-space-size=192',
    '--disable-features=msEdgeFirstRunExperience,msEdgeSidebarV2,EdgeDiscoverFeed,EdgeShoppingAssist,EdgeFollow,EdgeCollections,EdgeWorkspaces,msEdgeMiniMenu,Translate,OptimizationHints,MediaRouter,CalculateNativeWinOcclusion',
    '--window-size=450,820',
    `--app=${needsAuth ? 'about:blank' : gameUrl}`
  );
  if (proxyGroup?.proxyUrl) {
    args.push(`--proxy-server=${proxyGroup.proxyUrl}`);
  }
  return args;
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

export function buildHeadlessLaunchArgs({
  port,
  userDataDir,
  headless = true,
  lowRamMode = true,
  v8MaxHeapMb = 128,
  isHeadlessShell = false
}) {
  const args = [
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${userDataDir}`,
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
    `--window-size=${headless ? '360,640' : '460,840'}`
  ];

  if (headless) {
    if (!isHeadlessShell) {
      args.push('--headless=new');
    }
    args.push(
      '--disable-gpu',
      '--disable-gpu-compositing',
      '--disable-software-rasterizer',
      '--blink-settings=imagesEnabled=false'
    );
  }

  if (headless && lowRamMode) {
    const heap = Math.max(64, Math.min(512, Number(v8MaxHeapMb) || 128));
    args.push(
      `--js-flags=--max-old-space-size=${heap} --max-semi-space-size=2 --optimize-for-size`,
      '--disable-webgl',
      '--disable-webgl2',
      '--disable-accelerated-2d-canvas',
      '--disable-2d-canvas-clip-aa',
      '--disable-canvas-aa',
      '--disable-dev-shm-usage',
      '--aggressive-cache-discard',
      '--disk-cache-size=1048576',
      '--media-cache-size=1',
      '--disable-site-isolation-trials',
      '--disable-features=BackForwardCache,Translate,OptimizationHints,MediaRouter,CalculateNativeWinOcclusion,SitePerProcess,IsolateOrigins,ProcessPerSiteUpToMainFrameThreshold,AudioServiceOutOfProcess,SpareRendererForSitePerProcess',
      '--disable-component-update',
      '--disable-client-side-phishing-detection',
      '--disable-domain-reliability',
      '--no-pings',
      '--metrics-recording-only',
      '--disable-breakpad',
      '--disable-crash-reporter',
      '--disable-hang-monitor',
      '--disable-smooth-scrolling',
      '--disable-ipc-flooding-protection'
    );
  }

  return args;
}

class BrowserInstance {
  constructor({ id, exePath, userDataDir, port, headless, maxContexts = 8, lowRamMode = true, v8MaxHeapMb = 128 }) {
    this.id = id;
    this.exePath = exePath;
    this.isHeadlessShell = isHeadlessShellPath(exePath);
    this.userDataDir = userDataDir;
    this.port = port;
    this.headless = headless;
    this.maxContexts = maxContexts;
    this.lowRamMode = lowRamMode;
    this.v8MaxHeapMb = v8MaxHeapMb;
    this.proc = null;
    this.client = null;
    this.activeContexts = new Set();
    this.closing = false;
  }

  async launch() {
    fs.mkdirSync(this.userDataDir, { recursive: true });
    const args = buildHeadlessLaunchArgs({
      port: this.port,
      userDataDir: this.userDataDir,
      headless: this.headless,
      lowRamMode: this.lowRamMode,
      v8MaxHeapMb: this.v8MaxHeapMb,
      isHeadlessShell: this.isHeadlessShell
    });

    this.proc = spawn(this.exePath, args, {
      stdio: 'ignore',
      windowsHide: this.headless
    });

    this.proc.on('exit', () => {
      this.closing = true;
      try { this.client?.close(); } catch {}
    });

    try {
      const wsUrl = await waitForCdpWsUrl(this.port, 15000);
      this.client = new CdpClient(wsUrl);
      await this.client.connect();
      await this.client.send('Target.setDiscoverTargets', { discover: true }).catch(() => {});
      return this;
    } catch (err) {
      await this.close().catch(() => {});
      throw err;
    }
  }

  isAlive() {
    return !this.closing && this.proc && this.proc.exitCode === null && this.client && !this.client.closed;
  }

  async close() {
    this.closing = true;
    if (this.client && !this.client.closed) {
      await Promise.race([
        this.client.send('Browser.close').catch(() => {}),
        new Promise((r) => setTimeout(r, 1000))
      ]);
    }
    try { this.client?.close(); } catch {}

    const proc = this.proc;
    if (proc && proc.exitCode === null) {
      await new Promise((resolve) => {
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          resolve();
        };
        proc.once('exit', finish);
        if (process.platform === 'win32') {
          // Give Browser.close 600ms to exit cleanly, then kill the entire process tree (/T /F)
          // Never send SIGTERM on Windows before taskkill — it only kills the parent PID and orphans renderers!
          setTimeout(() => {
            if (proc.exitCode === null && proc.pid) {
              execFile('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { windowsHide: true }, () => finish());
              return;
            }
            finish();
          }, 600).unref();
        } else {
          try { proc.kill('SIGTERM'); } catch {}
          setTimeout(() => {
            if (proc.exitCode === null) {
              try { proc.kill('SIGKILL'); } catch {}
            }
            finish();
          }, 1200).unref();
        }
      });
    }

    if (path.basename(this.userDataDir).startsWith('pool-')) {
      try {
        fs.rmSync(this.userDataDir, { recursive: true, force: true });
      } catch {
        setTimeout(() => {
          try { fs.rmSync(this.userDataDir, { recursive: true, force: true }); } catch {}
        }, 400).unref();
      }
    }
  }
}

export class BrowserPoolManager {
  constructor({ profilesDir, dataDir = '', settingsGetter, maxTabsPerBrowser = 8 }) {
    this.profilesDir = profilesDir;
    this.dataDir = dataDir;
    this.getSettings = settingsGetter;
    this.maxTabsPerBrowser = maxTabsPerBrowser;
    this.instances = [];
    this._launchLock = Promise.resolve();
    this._lastMemCheckAt = 0;
    this._lastMemStats = { totalPrivateMb: 0, totalWorkingSetMb: 0, processCount: 0 };

    this.cleanupOrphanBrowsers();
    this.cleanupStaleProfiles();
  }

  cleanupOrphanBrowsers({ forceAll = false } = {}) {
    if (process.platform !== 'win32' || (!this.profilesDir && !this.dataDir)) return { killedCount: 0 };
    try {
      const poolPrefix = this.profilesDir ? `${path.resolve(this.profilesDir)}${path.sep}pool-` : '';
      const inspectPrefix = this.profilesDir ? `${path.resolve(this.profilesDir)}${path.sep}inspect-` : '';
      const shellDir = this.dataDir
        ? path.resolve(this.dataDir, 'runtime', 'chrome-headless-shell')
        : '';

      const escPool = poolPrefix.replace(/'/g, "''");
      const escInspect = inspectPrefix.replace(/'/g, "''");
      const escShell = shellDir.replace(/'/g, "''");

      const activePids = forceAll
        ? []
        : this.instances
          .filter((b) => b.isAlive() && b.proc?.pid)
          .map((b) => Number(b.proc.pid))
          .filter((n) => n > 0);
      const pidList = activePids.length > 0 ? `@(${activePids.join(',')})` : '@()';

      const ps = [
        "$ErrorActionPreference = 'SilentlyContinue'",
        "$ProgressPreference = 'SilentlyContinue'",
        `$poolPrefix = '${escPool}'`,
        `$inspectPrefix = '${escInspect}'`,
        `$shellDir = '${escShell}'`,
        `$activeRoots = ${pidList}`,
        "$all = Get-CimInstance Win32_Process | Where-Object { $_.Name -in @('msedge.exe','chrome.exe','chrome-headless-shell.exe','brave.exe') }",
        '$activeTree = New-Object System.Collections.Generic.HashSet[int]',
        'foreach ($r in $activeRoots) { [void]$activeTree.Add([int]$r) }',
        '$chg = $true',
        'while ($chg) {',
        '  $chg = $false',
        '  foreach ($p in $all) {',
        '    if ($activeTree.Contains([int]$p.ParentProcessId) -and -not $activeTree.Contains([int]$p.ProcessId)) {',
        '      [void]$activeTree.Add([int]$p.ProcessId)',
        '      $chg = $true',
        '    }',
        '  }',
        '}',
        '$toKill = New-Object System.Collections.Generic.HashSet[int]',
        'foreach ($p in $all) {',
        '  $cmd = [string]$p.CommandLine',
        '  $exe = [string]$p.ExecutablePath',
        '  $match = $false',
        '  if ($poolPrefix -and $cmd -and $cmd.IndexOf($poolPrefix, [System.StringComparison]::OrdinalIgnoreCase) -ge 0) { $match = $true }',
        '  if ($inspectPrefix -and $cmd -and $cmd.IndexOf($inspectPrefix, [System.StringComparison]::OrdinalIgnoreCase) -ge 0) { $match = $true }',
        '  if ($shellDir -and $exe -and $exe.StartsWith($shellDir, [System.StringComparison]::OrdinalIgnoreCase)) { $match = $true }',
        '  if ($match) { [void]$toKill.Add([int]$p.ProcessId) }',
        '}',
        '$chg2 = $true',
        'while ($chg2) {',
        '  $chg2 = $false',
        '  foreach ($p in $all) {',
        '    if ($toKill.Contains([int]$p.ParentProcessId) -and -not $toKill.Contains([int]$p.ProcessId)) {',
        '      [void]$toKill.Add([int]$p.ProcessId)',
        '      $chg2 = $true',
        '    }',
        '  }',
        '}',
        '$killed = 0',
        'foreach ($id in $toKill) {',
        '  if ($activeTree.Contains($id)) { continue }',
        '  Stop-Process -Id $id -Force -ErrorAction SilentlyContinue',
        '  $killed++',
        '}',
        'Write-Output $killed'
      ].join('; ');

      const encoded = Buffer.from(ps, 'utf16le').toString('base64');
      const out = execFileSync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
        { encoding: 'utf8', windowsHide: true, timeout: 10000, stdio: ['ignore', 'pipe', 'ignore'] }
      );
      const killedCount = Number.parseInt(String(out || '').trim(), 10) || 0;
      return { killedCount };
    } catch {
      return { killedCount: 0 };
    }
  }

  async getPoolMemoryStats(force = false) {
    const alive = this.instances.filter((b) => b.isAlive() && b.proc?.pid);
    if (alive.length === 0) {
      this._lastMemStats = { totalPrivateMb: 0, totalWorkingSetMb: 0, processCount: 0, maxRendererPrivMb: 0, byRootPid: {} };
      return this._lastMemStats;
    }
    if (!force && Date.now() - this._lastMemCheckAt < 5000) {
      return this._lastMemStats;
    }
    if (process.platform !== 'win32') return this._lastMemStats;

    const rootPids = alive.map((b) => Number(b.proc.pid)).filter((n) => n > 0);
    const ps = [
      "$ErrorActionPreference = 'SilentlyContinue'",
      "$ProgressPreference = 'SilentlyContinue'",
      `$roots = @(${rootPids.join(',')})`,
      "$all = Get-CimInstance Win32_Process | Where-Object { $_.Name -in @('msedge.exe','chrome.exe','chrome-headless-shell.exe','brave.exe') }",
      '$parentOf = @{}',
      '$cmdOf = @{}',
      'foreach ($p in $all) { $parentOf[[int]$p.ProcessId] = [int]$p.ParentProcessId; $cmdOf[[int]$p.ProcessId] = [string]$p.CommandLine }',
      '$rootOf = @{}',
      'foreach ($r in $roots) { $rootOf[[int]$r] = [int]$r }',
      '$changed = $true',
      'while ($changed) {',
      '  $changed = $false',
      '  foreach ($p in $all) {',
      '    $pid0 = [int]$p.ProcessId; $ppid0 = [int]$p.ParentProcessId',
      '    if ($rootOf.ContainsKey($ppid0) -and -not $rootOf.ContainsKey($pid0)) { $rootOf[$pid0] = $rootOf[$ppid0]; $changed = $true }',
      '  }',
      '}',
      '$priv = 0L; $ws = 0L; $cnt = 0; $maxRend = 0.0; $byRoot = @{}',
      'foreach ($kv in $rootOf.GetEnumerator()) {',
      '  $gp = Get-Process -Id $kv.Key -ErrorAction SilentlyContinue',
      '  if ($gp) {',
      '    $pBytes = $gp.PrivateMemorySize64; $wBytes = $gp.WorkingSet64',
      '    $priv += $pBytes; $ws += $wBytes; $cnt++',
      '    $pMb = [math]::Round($pBytes / 1MB, 1)',
      '    $isRend = ($cmdOf[$kv.Key] -match "--type=renderer")',
      '    if ($isRend -and $pMb -gt $maxRend) { $maxRend = $pMb }',
      '    $rk = [string]$kv.Value',
      '    if (-not $byRoot.ContainsKey($rk)) { $byRoot[$rk] = @{ priv = 0.0; maxRend = 0.0; cnt = 0 } }',
      '    $byRoot[$rk].priv += $pMb; $byRoot[$rk].cnt++',
      '    if ($isRend -and $pMb -gt $byRoot[$rk].maxRend) { $byRoot[$rk].maxRend = $pMb }',
      '  }',
      '}',
      '$rParts = foreach ($rk in $byRoot.Keys) { "{0}:{1}:{2}" -f $rk, [math]::Round($byRoot[$rk].priv, 1), $byRoot[$rk].maxRend }',
      'Write-Output ("{0}|{1}|{2}|{3}|{4}" -f [math]::Round($priv / 1MB, 1), [math]::Round($ws / 1MB, 1), $cnt, $maxRend, ($rParts -join ","))'
    ].join('; ');

    const encoded = Buffer.from(ps, 'utf16le').toString('base64');
    try {
      const out = await new Promise((resolve) => {
        execFile(
          'powershell.exe',
          ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
          { encoding: 'utf8', windowsHide: true, timeout: 8000 },
          (err, stdout) => resolve(err ? '' : String(stdout || '').trim())
        );
      });
      const parts = out.split('|');
      if (parts.length >= 3) {
        const byRootPid = {};
        if (parts[4]) {
          for (const seg of parts[4].split(',')) {
            const [rPid, pMb, maxR] = seg.split(':');
            if (rPid) byRootPid[rPid] = { privMb: Number(pMb) || 0, maxRendMb: Number(maxR) || 0 };
          }
        }
        this._lastMemStats = {
          totalPrivateMb: Number(parts[0]) || 0,
          totalWorkingSetMb: Number(parts[1]) || 0,
          processCount: Number(parts[2]) || 0,
          maxRendererPrivMb: Number(parts[3]) || 0,
          byRootPid
        };
        this._lastMemCheckAt = Date.now();
      }
    } catch {}
    return this._lastMemStats;
  }

  cleanupStaleProfiles() {
    try {
      if (!fs.existsSync(this.profilesDir)) return;
      const activeDirs = new Set(
        this.instances
          .filter((b) => b.isAlive() && b.userDataDir)
          .map((b) => path.resolve(b.userDataDir).toLowerCase())
      );
      for (const entry of fs.readdirSync(this.profilesDir, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        if (!entry.name.startsWith('pool-') && !entry.name.startsWith('inspect-')) continue;
        const full = path.join(this.profilesDir, entry.name);
        if (activeDirs.has(path.resolve(full).toLowerCase())) continue;
        try {
          fs.rmSync(full, { recursive: true, force: true });
        } catch {}
      }
    } catch {}
  }

  async _acquireHeadlessBrowser() {
    let release;
    const prev = this._launchLock;
    this._launchLock = new Promise((r) => { release = r; });
    await prev;
    try {
      // Prune dead instances
      this.instances = this.instances.filter((b) => b.isAlive());
      const settings = this.getSettings();
      const exePath = findBrowserExecutable(settings.browserPath, {
        dataDir: this.dataDir,
        preferHeadlessShell: settings.preferHeadlessShell !== false,
        requireVisibleGui: false
      });
      if (!exePath) {
        throw new Error('Không tìm thấy chrome-headless-shell, Microsoft Edge hoặc Google Chrome trên máy.');
      }

      const reusable = this.instances.find(
        (b) => b.headless && b.exePath === exePath && b.activeContexts.size < this.maxTabsPerBrowser
      );
      if (reusable) return reusable;

      const id = `pool-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      const port = await getFreePort();
      const userDataDir = path.join(this.profilesDir, id);
      const inst = new BrowserInstance({
        id,
        exePath,
        userDataDir,
        port,
        headless: settings.headless !== false,
        maxContexts: this.maxTabsPerBrowser,
        lowRamMode: settings.lowRamMode !== false,
        v8MaxHeapMb: settings.v8MaxHeapMb || 128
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
        width: 360,
        height: 640
      });
      targetId = created.targetId;

      const { sessionId } = await inst.client.send('Target.attachToTarget', {
        targetId,
        flatten: true
      });

      const page = new CdpPageSession(inst.client, targetId, sessionId, browserContextId);
      page.browserPid = inst.proc?.pid || 0;
      await page.send('Page.enable');
      await page.send('Runtime.enable');
      await page.send('Performance.enable').catch(() => {});
      await page.send('Emulation.setDeviceMetricsOverride', {
        width: 360,
        height: 640,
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

      const needsAuth = Boolean(proxyGroup?.proxyUrl && proxyGroup?.username && !/^socks/i.test(proxyGroup.proxyUrl));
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
   * Restores cookies + localStorage + sessionStorage and auto-advances login straight into the game.
   * Caller pauses headless worker first so `sess_ok` doesn't collide!
   */
  async launchVisibleWindow({
    accountId,
    tabIndex = 0,
    gameUrl,
    proxyGroup,
    sessionSnapshot = null,
    sessionStorageSnapshot = null,
    cookies = [],
    credentials = null,
    autoInjectScript = '',
    onBridgePayload = null,
    onAutoInstalled = null,
    onStorageSnapshot = null,
    onLog = null
  }) {
    const settings = this.getSettings();
    const exePath = findBrowserExecutable(settings.browserPath, {
      dataDir: this.dataDir,
      preferHeadlessShell: false,
      requireVisibleGui: true
    });
    if (!exePath) throw new Error('Không tìm thấy Edge hoặc Chrome.');

    const port = await getFreePort();
    const userDataDir = path.join(this.profilesDir, `inspect-${accountId}-${Date.now().toString(36)}`);
    fs.mkdirSync(userDataDir, { recursive: true });
    const cleanupInspectProfile = () => {
      try {
        fs.rmSync(userDataDir, { recursive: true, force: true });
      } catch {
        setTimeout(() => {
          try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
        }, 500).unref();
      }
    };

    const needsAuth = Boolean(proxyGroup?.proxyUrl && proxyGroup?.username && !/^socks/i.test(proxyGroup.proxyUrl));
    const args = buildVisibleLaunchArgs({
      port,
      userDataDir,
      gameUrl,
      proxyGroup,
      needsAuth
    });

    const proc = spawn(exePath, args, { stdio: 'ignore', windowsHide: false });
    proc.once('exit', cleanupInspectProfile);

    const wsUrl = await waitForCdpWsUrl(port, 20000).catch((err) => {
      if (onLog) onLog(`⚠️ Cửa sổ Xem không kết nối được CDP (${err.message}), chuyển sang mở trực tiếp.`, 'warn');
      return null;
    });

    if (!wsUrl) {
      if (proc.exitCode === null && proc.pid) {
        if (process.platform === 'win32') {
          execFile('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { windowsHide: true }, () => {});
        } else {
          try { proc.kill('SIGKILL'); } catch {}
        }
      }
      const fallbackDir = path.join(this.profilesDir, `inspect-${accountId}-fb-${Date.now().toString(36)}`);
      fs.mkdirSync(fallbackDir, { recursive: true });
      const fbArgs = buildVisibleLaunchArgs({
        port: 0,
        userDataDir: fallbackDir,
        gameUrl,
        proxyGroup,
        needsAuth: false
      });
      const fbProc = spawn(exePath, fbArgs, { stdio: 'ignore', windowsHide: false });
      fbProc.once('exit', () => {
        try { fs.rmSync(fallbackDir, { recursive: true, force: true }); } catch {}
      });
      return fbProc;
    }

    try {
      const client = await new CdpClient(wsUrl).connect();
      let snapTimer = null;
      proc.once('exit', () => {
        if (snapTimer) { clearInterval(snapTimer); snapTimer = null; }
        try { client.close(); } catch {}
      });

      let pageTarget = null;
      const isInternalUrl = (u = '') => /^(edge|chrome|devtools|chrome-extension):\/\//i.test(String(u));
      for (let tTry = 0; tTry < 40 && proc.exitCode === null; tTry++) {
        const resTargets = await client.send('Target.getTargets').catch(() => null);
        const list = Array.isArray(resTargets?.targetInfos) ? resTargets.targetInfos : [];
        pageTarget = list.find((t) => t.type === 'page' && !isInternalUrl(t.url));
        if (pageTarget) break;
        if (tTry === 12) {
          const created = await client.send('Target.createTarget', { url: 'about:blank' }).catch(() => null);
          if (created?.targetId) {
            pageTarget = { targetId: created.targetId, type: 'page', url: 'about:blank' };
            break;
          }
        }
        await new Promise((r) => setTimeout(r, 250));
      }

      if (pageTarget) {
        const { sessionId } = await client.send('Target.attachToTarget', {
          targetId: pageTarget.targetId,
          flatten: true
        });
        await client.send('Page.enable', {}, sessionId).catch(() => {});
        await client.send('Runtime.enable', {}, sessionId).catch(() => {});
        await client.send('Network.enable', {}, sessionId).catch(() => {});
        await client.send('Runtime.addBinding', { name: '__pcBridgeEmit' }, sessionId).catch(() => {});

        if (typeof onBridgePayload === 'function') {
          client.on(`session:${sessionId}:Runtime.bindingCalled`, (ev) => {
            if (ev && ev.name === '__pcBridgeEmit') {
              try { onBridgePayload(ev.payload); } catch {}
            }
          });
        }

        if (needsAuth) {
          await client.send('Fetch.enable', {
            patterns: [{ urlPattern: '*', requestStage: 'Request' }],
            handleAuthRequests: true
          }, sessionId).catch(() => {});
          client.on(`session:${sessionId}:Fetch.requestPaused`, (ev) => {
            client.send('Fetch.continueRequest', { requestId: ev.requestId }, sessionId).catch(() => {});
          });
          client.on(`session:${sessionId}:Fetch.authRequired`, (ev) => {
            client.send('Fetch.continueWithAuth', {
              requestId: ev.requestId,
              authChallengeResponse: {
                response: 'ProvideCredentials',
                username: proxyGroup.username,
                password: proxyGroup.password || ''
              }
            }, sessionId).catch(() => {});
          });
        }

        if (Array.isArray(cookies) && cookies.length > 0) {
          const cleanCookies = cookies
            .filter((c) => c && c.name && c.value !== undefined && (c.domain || gameUrl))
            .map((c) => {
              const item = {
                name: c.name,
                value: String(c.value),
                path: c.path || '/',
                secure: Boolean(c.secure),
                httpOnly: Boolean(c.httpOnly)
              };
              if (c.domain) item.domain = c.domain;
              else item.url = gameUrl;
              if (c.sameSite) item.sameSite = c.sameSite;
              if (typeof c.expires === 'number' && c.expires > 0) item.expires = c.expires;
              return item;
            });
          if (cleanCookies.length > 0) {
            await client.send('Network.setCookies', { cookies: cleanCookies }, sessionId).catch(() => {});
          }
        }

        const hasLocal = sessionSnapshot && typeof sessionSnapshot === 'object' && Object.keys(sessionSnapshot).length > 0;
        const hasSess = sessionStorageSnapshot && typeof sessionStorageSnapshot === 'object' && Object.keys(sessionStorageSnapshot).length > 0;
        const localJson = JSON.stringify(hasLocal ? sessionSnapshot : {});
        const sessJson = JSON.stringify(hasSess ? sessionStorageSnapshot : {});
        const accJson = JSON.stringify(String(accountId || ''));
        const bridgePreload = `(function(){try{
          window.__pcVisibleInspect = true;
          window.__pcTabIndex = ${Number(tabIndex) || 0};
          window.__pcAccountId = ${accJson};
          var dl = ${localJson};
          for (var k in dl) if (Object.prototype.hasOwnProperty.call(dl, k) && typeof dl[k] === 'string') localStorage.setItem(k, dl[k]);
          if (dl.__sessionStorage && typeof dl.__sessionStorage === 'object') {
            for (var sk in dl.__sessionStorage) if (Object.prototype.hasOwnProperty.call(dl.__sessionStorage, sk) && typeof dl.__sessionStorage[sk] === 'string') sessionStorage.setItem(sk, dl.__sessionStorage[sk]);
          }
          var ds = ${sessJson};
          for (var s in ds) if (Object.prototype.hasOwnProperty.call(ds, s) && typeof ds[s] === 'string') sessionStorage.setItem(s, ds[s]);
          function emitToHost(type, data) {
            try {
              if (typeof window.__pcBridgeEmit === 'function') {
                window.__pcBridgeEmit(JSON.stringify({ type: type, tab: window.__pcTabIndex, accountId: window.__pcAccountId, at: Date.now(), data: data }));
              }
            } catch (eEmit) {}
          }
          window.__pcEmitHost = emitToHost;
          window.AndroidBridge = {
            onGameLog: function (_tab, formatted) { emitToHost('gameLog', String(formatted || '')); },
            onLiveTelemetry: function (_tab, jsonStr) {
              try { emitToHost('telemetry', JSON.parse(String(jsonStr || '{}'))); }
              catch (eP) { emitToHost('telemetry', { raw: String(jsonStr || '') }); }
            }
          };
          var lastStAt = 0, lastKnb = null, lastGold = null;
          window.__pcCharName = window.__pcCharName || '';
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
                var ck = typeof d.st.knb === 'number' ? d.st.knb : null;
                var cg = typeof d.st.luong === 'number' ? d.st.luong : null;
                var nw = Date.now();
                if (((ck !== lastKnb || cg !== lastGold) && nw - lastStAt >= 400) || (nw - lastStAt >= 2000)) {
                  lastStAt = nw; lastKnb = ck; lastGold = cg;
                  emitToHost('gameState', { ten: nm || window.__pcCharName || '', knb: ck, knbk: typeof d.st.knbk === 'number' ? d.st.knbk : null, luong: cg, cap: typeof d.st.cap === 'number' ? d.st.cap : null });
                }
              }
            } catch (eSt) {}
          });
        }catch(e){}})();`;
        await client.send('Page.addScriptToEvaluateOnNewDocument', { source: bridgePreload }, sessionId).catch(() => {});

        proc._visibleHandle = {
          evaluate: async (expr) => {
            if (proc.exitCode !== null || client.closed) return null;
            const res = await client.send('Runtime.evaluate', {
              expression: expr,
              returnByValue: true,
              awaitPromise: true
            }, sessionId).catch(() => null);
            return res?.result?.value;
          },
          close: () => {
            if (proc.exitCode === null && proc.pid) {
              if (process.platform === 'win32') {
                execFile('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { windowsHide: true }, () => {});
              } else {
                try { proc.kill('SIGKILL'); } catch {}
              }
            }
          }
        };

        // Navigate / reload AFTER cookies & storage preload are armed so the game reads them cleanly
        if (needsAuth) {
          await client.send('Page.navigate', { url: gameUrl }, sessionId).catch(() => {});
        } else {
          await client.send('Page.reload', { ignoreCache: false }, sessionId).catch(async () => {
            await client.send('Page.navigate', { url: gameUrl }, sessionId).catch(() => {});
          });
        }

        const runVisibleBootAndInject = async () => {
          if (proc.exitCode !== null || client.closed) return;
          if (credentials && credentials.username) {
            const probeSrc = buildLoginAndProbeScript({
              username: credentials.username,
              password: credentials.password || '',
              charName: credentials.charName || '',
              preferredServer: credentials.preferredServer || ''
            });
            for (let attempt = 0; attempt < 45; attempt++) {
              if (proc.exitCode !== null || client.closed) return;
              await new Promise((r) => setTimeout(r, 1000));
              if (proc.exitCode !== null || client.closed) return;
              const evalRes = await client.send('Runtime.evaluate', {
                expression: probeSrc,
                returnByValue: true,
                awaitPromise: true
              }, sessionId).catch(() => null);
              const phase = evalRes?.result?.value?.phase;
              if (phase === 'IN_GAME') break;
            }
          }
          if (proc.exitCode !== null || client.closed) return;
          if (autoInjectScript) {
            const alreadyRes = await client.send('Runtime.evaluate', {
              expression: 'Boolean(window.__vlmAuto && window.__vlmAuto.ver)',
              returnByValue: true
            }, sessionId).catch(() => null);
            if (!alreadyRes?.result?.value) {
              await client.send('Runtime.evaluate', {
                expression: autoInjectScript,
                returnByValue: false,
                awaitPromise: false
              }, sessionId).catch(() => {});
              if (typeof onAutoInstalled === 'function') {
                try { onAutoInstalled(); } catch {}
              }
            }
          }
        };

        let bootRunning = false;
        const triggerBoot = () => {
          if (bootRunning) return;
          bootRunning = true;
          runVisibleBootAndInject().finally(() => { bootRunning = false; });
        };
        triggerBoot();
        client.on(`session:${sessionId}:Page.loadEventFired`, () => {
          setTimeout(triggerBoot, 1500);
        });

        if (typeof onStorageSnapshot === 'function') {
          snapTimer = setInterval(async () => {
            if (proc.exitCode !== null || client.closed) return;
            const resSnap = await client.send('Runtime.evaluate', {
              expression: '(function(){var o={};try{for(var i=0;i<localStorage.length;i++){var k=localStorage.key(i);if(k)o[k]=localStorage.getItem(k);}}catch(e){}try{var sa={};for(var j=0;j<sessionStorage.length;j++){var sk=sessionStorage.key(j);if(sk&&(/^(h5auth_)?jxidle_auth/.test(sk)||sk==="jxidle_in")){var sv=sessionStorage.getItem(sk);if(typeof sv==="string")sa[sk]=sv;}}if(Object.keys(sa).length>0)o.__sessionStorage=sa;}catch(e2){}return o;})()',
              returnByValue: true
            }, sessionId).catch(() => null);
            if (resSnap?.result?.value && typeof resSnap.result.value === 'object') {
              try { onStorageSnapshot(resSnap.result.value); } catch {}
            }
          }, 25_000);
          snapTimer.unref();
        }
      } else {
        if (onLog) onLog('⚠️ Không tìm thấy tab trang web trong cửa sổ Xem.', 'warn');
        client.close();
      }
    } catch (err) {
      if (onLog) onLog(`⚠️ Lỗi điều khiển cửa sổ Xem: ${err.message}`, 'warn');
    }

    return proc;
  }

  async shutdownAll() {
    const all = [...this.instances];
    this.instances = [];
    await Promise.all(all.map((b) => b.close()));
    this.cleanupOrphanBrowsers({ forceAll: true });
    this.cleanupStaleProfiles();
  }
}
