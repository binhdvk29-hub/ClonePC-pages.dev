import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

function readJsonSafe(filePath) {
  try {
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

const DEFAULT_GITHUB_REPO = 'binhdvk29-hub/ClonePC-pages.dev';
const DEFAULT_GITHUB_BRANCH = 'main';
const GITHUB_CHECK_CACHE_MS = 15 * 60 * 1000;

export function parseTagFromReleaseLocation(locationHeader) {
  const m = /\/releases\/tag\/([^/?#]+)/i.exec(String(locationHeader || '').trim());
  if (!m) return '';
  try {
    return decodeURIComponent(m[1]).trim();
  } catch {
    return m[1].trim();
  }
}

export function extractUpdateAssetFromHtml(html, repo, tag) {
  const text = String(html || '');
  const hrefRe = /href\s*=\s*["']([^"']*\/releases\/download\/[^"']+)["']/gi;
  let fallback = null;
  let match;
  while ((match = hrefRe.exec(text)) !== null) {
    const rawHref = match[1].trim();
    const absUrl = rawHref.startsWith('http') ? rawHref : `https://github.com${rawHref.startsWith('/') ? '' : '/'}${rawHref}`;
    const fileName = decodeURIComponent(absUrl.split('?')[0].split('/').pop() || '');
    if (/^ClonePC-Update\.zip$/i.test(fileName)) {
      return { url: absUrl, name: fileName };
    }
    if (!fallback && /update.*\.zip$/i.test(fileName)) {
      fallback = { url: absUrl, name: fileName };
    }
  }
  if (fallback) return fallback;
  if (tag) {
    return {
      url: `https://github.com/${repo}/releases/download/${encodeURIComponent(tag)}/ClonePC-Update.zip`,
      name: 'ClonePC-Update.zip'
    };
  }
  return null;
}

export function compareVersions(a, b) {
  const mA = /^v?(\d+)\.(\d+)\.(\d+)/i.exec(String(a || '').trim());
  const mB = /^v?(\d+)\.(\d+)\.(\d+)/i.exec(String(b || '').trim());
  if (!mA || !mB) return null;
  for (let i = 1; i <= 3; i++) {
    const nA = Number.parseInt(mA[i], 10);
    const nB = Number.parseInt(mB[i], 10);
    if (nA !== nB) return nA > nB ? 1 : -1;
  }
  return 0;
}

function getLatestMtimeMs(dirPath) {
  if (!dirPath || !fs.existsSync(dirPath)) return 0;
  let maxMtime = 0;
  const walk = (d) => {
    let entries = [];
    try {
      entries = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.name === 'node_modules' || e.name === 'favicon.ico' || e.name === 'assets') continue;
      const full = path.join(d, e.name);
      if (e.isDirectory()) {
        walk(full);
      } else if (/\.(js|mjs|html|cs|json)$/i.test(e.name)) {
        try {
          const st = fs.statSync(full);
          if (st.mtimeMs > maxMtime) maxMtime = st.mtimeMs;
        } catch {}
      }
    }
  };
  walk(dirPath);
  return maxMtime;
}

function psSingleQuote(s) {
  return String(s || '').replace(/'/g, "''");
}

function writeApplyUpdatePs1({ portableRoot, nodePid, launcherPid, launchArgs }) {
  const logsDir = path.join(portableRoot, 'logs');
  fs.mkdirSync(logsDir, { recursive: true });
  const ps1Path = path.join(logsDir, 'apply-update.ps1');
  const updateLogPath = path.join(logsDir, 'update.log');
  const argLiteral = launchArgs.length > 0
    ? `@(${launchArgs.map((a) => `'${psSingleQuote(a)}'`).join(', ')})`
    : '@()';

  const script = [
    "$ErrorActionPreference = 'Stop'",
    "$ProgressPreference = 'SilentlyContinue'",
    `$root = '${psSingleQuote(portableRoot)}'`,
    'Set-Location -LiteralPath $root',
    `$upd = Join-Path $root '.update'`,
    `$logFile = '${psSingleQuote(updateLogPath)}'`,
    `$nodePid = ${Number(nodePid) || 0}`,
    `$launcherPid = ${Number(launcherPid) || 0}`,
    `$launchArgs = ${argLiteral}`,
    '',
    'function Write-UpdLog($msg) {',
    '  $line = "[" + (Get-Date -Format "yyyy-MM-dd HH:mm:ss") + "] " + $msg',
    '  Add-Content -Path $logFile -Value $line -Encoding UTF8',
    '}',
    '',
    'function Wait-ExitOrKill($procId, $name) {',
    '  if ($procId -le 0) { return }',
    '  $deadline = (Get-Date).AddSeconds(12)',
    '  while ((Get-Date) -lt $deadline) {',
    '    $p = Get-Process -Id $procId -ErrorAction SilentlyContinue',
    '    if (-not $p) { return }',
    '    Start-Sleep -Milliseconds 250',
    '  }',
    '  try {',
    '    Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue',
    '    Write-UpdLog "Da ep dong $name (PID=$procId)"',
    '    Start-Sleep -Milliseconds 400',
    '  } catch {}',
    '}',
    '',
    'try {',
    '  Write-UpdLog "Bat dau ap dung ban cap nhat tu $upd"',
    '  Wait-ExitOrKill $nodePid "node.exe"',
    '  Wait-ExitOrKill $launcherPid "ClonePC.exe"',
    '  try {',
    '    $shellExeDir = Join-Path $root "data\\runtime\\chrome-headless-shell"',
    '    $poolDir = Join-Path $root "data\\profiles\\pool-"',
    '    Get-CimInstance Win32_Process | Where-Object { ($_.ExecutablePath -and $_.ExecutablePath.StartsWith($shellExeDir, [System.StringComparison]::OrdinalIgnoreCase)) -or ($_.CommandLine -and $_.CommandLine.IndexOf($poolDir, [System.StringComparison]::OrdinalIgnoreCase) -ge 0) } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }',
    '  } catch {}',
    '  Start-Sleep -Milliseconds 350',
    '',
    '  $srcExe = Join-Path $upd "ClonePC.exe"',
    '  $dstExe = Join-Path $root "ClonePC.exe"',
    '  if (Test-Path -LiteralPath $srcExe) {',
    '    $copied = $false',
    '    for ($i = 0; $i -lt 10; $i++) {',
    '      try {',
    '        Copy-Item -Path $srcExe -Destination $dstExe -Force',
    '        $copied = $true',
    '        break',
    '      } catch {',
    '        Start-Sleep -Milliseconds 400',
    '      }',
    '    }',
    '    if (-not $copied) { throw "Khong the ghi de ClonePC.exe sau nhieu lan thu" }',
    '  }',
    '',
    '  $srcIco = Join-Path $upd "app.ico"',
    '  if (Test-Path $srcIco) {',
    '    Copy-Item -Path $srcIco -Destination (Join-Path $root "app.ico") -Force',
    '  }',
    '',
    '  $srcApp = Join-Path $upd "app"',
    '  $dstApp = Join-Path $root "app"',
    '  if (Test-Path -LiteralPath $dstApp) {',
    '    for ($j = 0; $j -lt 8; $j++) {',
    '      try {',
    '        Remove-Item -LiteralPath $dstApp -Recurse -Force',
    '        break',
    '      } catch {',
    '        if ($j -eq 7) { throw }',
    '        Start-Sleep -Milliseconds 350',
    '      }',
    '    }',
    '  }',
    '  Copy-Item -LiteralPath $srcApp -Destination $dstApp -Recurse -Force',
    '',
    '  Remove-Item -Path $upd -Recurse -Force -ErrorAction SilentlyContinue',
    '  Write-UpdLog "Cap nhat file hoan tat. Dang khoi dong lai ClonePC.exe..."',
    '',
    '  if ($launchArgs.Count -gt 0) {',
    '    Start-Process -FilePath $dstExe -ArgumentList $launchArgs -WorkingDirectory $root',
    '  } else {',
    '    Start-Process -FilePath $dstExe -WorkingDirectory $root',
    '  }',
    '} catch {',
    '  Write-UpdLog ("LOI CAP NHAT: " + $_.Exception.Message)',
    '  exit 1',
    '}'
  ].join('\r\n');

  fs.writeFileSync(ps1Path, `\uFEFF${script}`, 'utf8');
  return ps1Path;
}

function findExtractedRoot(extractDir, predicate) {
  if (predicate(extractDir)) return extractDir;
  let entries = [];
  try {
    entries = fs.readdirSync(extractDir, { withFileTypes: true });
  } catch {
    return null;
  }
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    const sub = path.join(extractDir, e.name);
    if (predicate(sub)) return sub;
  }
  return null;
}

export function createAppUpdater({
  projectRoot,
  onShutdown,
  githubRepo = '',
  githubBranch = '',
  fetchImpl = globalThis.fetch
}) {
  const absProjectRoot = path.resolve(projectRoot);
  const currentMeta = readJsonSafe(path.join(absProjectRoot, 'build-meta.json'));
  const parentExe = path.join(path.dirname(absProjectRoot), 'ClonePC.exe');
  const isPortable = path.basename(absProjectRoot).toLowerCase() === 'app' && fs.existsSync(parentExe);
  const portableRoot = isPortable ? path.dirname(absProjectRoot) : path.join(absProjectRoot, 'dist', 'ClonePC');

  const repo = String(githubRepo || currentMeta?.githubRepo || DEFAULT_GITHUB_REPO).trim() || DEFAULT_GITHUB_REPO;
  const branch = String(githubBranch || currentMeta?.githubBranch || DEFAULT_GITHUB_BRANCH).trim() || DEFAULT_GITHUB_BRANCH;

  const candidateSource = currentMeta?.sourceDir && fs.existsSync(currentMeta.sourceDir)
    ? path.resolve(currentMeta.sourceDir)
    : (fs.existsSync(path.join(absProjectRoot, 'build', 'build-app.mjs')) ? absProjectRoot : '');

  let ghCache = null;

  async function fetchWithTimeout(url, timeoutMs = 10000, accept = 'application/vnd.github+json', extraOpts = {}) {
    if (typeof fetchImpl !== 'function') {
      throw new Error('Fetch API không khả dụng trên phiên bản Node.js này');
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      return await fetchImpl(url, {
        ...extraOpts,
        headers: {
          Accept: accept,
          'User-Agent': 'ClonePC-Updater',
          ...(extraOpts.headers || {})
        },
        signal: ctrl.signal
      });
    } finally {
      clearTimeout(timer);
    }
  }

  function evaluateReleaseMatch({ tag, assetUrl, assetName, notes, publishedAt, currentBuiltAtMs, baseEmpty }) {
    const curTag = String(currentMeta?.releaseTag || '').trim();
    const curVer = String(currentMeta?.version || '').trim();
    const semCmp = compareVersions(tag, curTag || curVer);
    const sameRelease = Boolean(
      tag &&
      ((curTag && curTag === tag) ||
        (currentMeta?.buildId && tag.replace(/^v/i, '') === currentMeta.buildId) ||
        (semCmp === 0))
    );
    const publishedAtMs = Date.parse(publishedAt || '') || 0;
    const isRemoteNewer = (semCmp !== null)
      ? (semCmp > 0)
      : (!sameRelease && (!currentMeta?.builtAt || publishedAtMs > currentBuiltAtMs + 120_000));

    if (assetUrl && !sameRelease && isRemoteNewer) {
      return {
        ...baseEmpty,
        hasGithubUpdate: true,
        githubSource: 'release',
        githubTargetId: tag,
        githubPublishedAt: String(publishedAt || ''),
        githubDownloadUrl: assetUrl,
        githubAssetName: assetName,
        githubNotes: String(notes || tag)
      };
    }
    return { ...baseEmpty, githubError: '' };
  }

  async function checkGithubWebFallback(currentBuiltAtMs, baseEmpty) {
    const webRes = await fetchWithTimeout(
      `https://github.com/${repo}/releases/latest`,
      10000,
      'text/html',
      { redirect: 'manual' }
    );
    const loc = webRes?.headers?.get?.('location') || webRes?.url || '';
    const tag = parseTagFromReleaseLocation(loc);
    if (!tag) return null;

    let asset = null;
    try {
      const expRes = await fetchWithTimeout(
        `https://github.com/${repo}/releases/expanded_assets/${encodeURIComponent(tag)}`,
        10000,
        'text/html'
      );
      if (expRes?.ok && typeof expRes.text === 'function') {
        asset = extractUpdateAssetFromHtml(await expRes.text(), repo, tag);
      }
    } catch {}
    if (!asset) {
      asset = extractUpdateAssetFromHtml('', repo, tag);
    }
    return evaluateReleaseMatch({
      tag,
      assetUrl: asset?.url || '',
      assetName: asset?.name || 'ClonePC-Update.zip',
      notes: `Clone PC pages.dev ${tag}`,
      publishedAt: '',
      currentBuiltAtMs,
      baseEmpty
    });
  }

  const checkGithubUpdate = async ({ force = false } = {}) => {
    if (!force && ghCache && (Date.now() - ghCache.checkedAt) < GITHUB_CHECK_CACHE_MS) {
      return ghCache;
    }

    const baseEmpty = {
      checkedAt: Date.now(),
      hasGithubUpdate: false,
      githubSource: 'none',
      githubTargetId: null,
      githubPublishedAt: '',
      githubDownloadUrl: '',
      githubAssetName: '',
      githubCommitSha: '',
      githubNotes: '',
      githubError: ''
    };

    try {
      const currentBuiltAtMs = Date.parse(currentMeta?.builtAt || '') || 0;
      let releaseErr = '';

      // 1. Check latest GitHub Release (REST API)
      try {
        const relRes = await fetchWithTimeout(`https://api.github.com/repos/${repo}/releases/latest`, 10000);
        if (relRes.ok) {
          const release = await relRes.json();
          const assets = Array.isArray(release?.assets) ? release.assets : [];
          const asset =
            assets.find((a) => /ClonePC-Update\.zip$/i.test(String(a?.name || ''))) ||
            assets.find((a) => /update.*\.zip$/i.test(String(a?.name || '')));
          const tag = String(release?.tag_name || '').trim();
          ghCache = evaluateReleaseMatch({
            tag,
            assetUrl: asset?.browser_download_url || '',
            assetName: asset?.name || '',
            notes: release?.name || tag,
            publishedAt: release?.published_at || release?.created_at || '',
            currentBuiltAtMs,
            baseEmpty
          });
          return ghCache;
        } else if (relRes.status !== 404) {
          releaseErr = `GitHub Release HTTP ${relRes.status}`;
        }
      } catch (eRel) {
        releaseErr = eRel?.message || 'Lỗi kiểm tra GitHub Release';
      }

      // 1b. Web Fallback when api.github.com hits 403/429 rate-limit or fails (zero API quota limit)
      try {
        const webMatch = await checkGithubWebFallback(currentBuiltAtMs, baseEmpty);
        if (webMatch) {
          ghCache = webMatch;
          return ghCache;
        }
      } catch {}

      // 2. Fallback: Check latest commit on GitHub branch (zipball)
      try {
        const comRes = await fetchWithTimeout(
          `https://api.github.com/repos/${repo}/commits/${encodeURIComponent(branch)}`,
          10000
        );
        if (comRes.ok) {
          const com = await comRes.json();
          const sha = String(com?.sha || '').trim();
          const commitDate = String(com?.commit?.committer?.date || com?.commit?.author?.date || '');
          const commitDateMs = Date.parse(commitDate) || 0;
          const msg = String(com?.commit?.message || '').split(/\r?\n/)[0].trim();

          if (
            sha &&
            sha !== currentMeta?.commitSha &&
            (!currentMeta?.builtAt || commitDateMs > currentBuiltAtMs + 60_000)
          ) {
            ghCache = {
              ...baseEmpty,
              hasGithubUpdate: true,
              githubSource: 'branch',
              githubTargetId: `gh-${sha.slice(0, 7)}`,
              githubCommitSha: sha,
              githubPublishedAt: commitDate,
              githubDownloadUrl: `https://api.github.com/repos/${repo}/zipball/${encodeURIComponent(branch)}`,
              githubAssetName: `${branch}.zip`,
              githubNotes: msg || `Commit ${sha.slice(0, 7)}`
            };
            return ghCache;
          }
          ghCache = { ...baseEmpty, githubError: '' };
          return ghCache;
        }
        ghCache = {
          ...baseEmpty,
          githubError: releaseErr || `GitHub Branch HTTP ${comRes.status}`
        };
        return ghCache;
      } catch (eCom) {
        ghCache = {
          ...baseEmpty,
          githubError: releaseErr || eCom?.message || 'Không kết nối được GitHub'
        };
        return ghCache;
      }
    } catch (err) {
      ghCache = { ...baseEmpty, githubError: err?.message || 'Lỗi kiểm tra GitHub' };
      return ghCache;
    }
  };

  const stageUpdateFromGithub = async (ghInfo) => {
    if (!ghInfo || !ghInfo.hasGithubUpdate || !ghInfo.githubDownloadUrl) {
      throw new Error('Không tìm thấy gói cập nhật hợp lệ trên GitHub.');
    }

    fs.mkdirSync(portableRoot, { recursive: true });
    const dlZip = path.join(portableRoot, '.update-dl.zip');
    const extractDir = path.join(portableRoot, '.update-extract');
    const updateDir = path.join(portableRoot, '.update');

    try {
      fs.rmSync(dlZip, { force: true });
      fs.rmSync(extractDir, { recursive: true, force: true });

      const dlRes = await fetchWithTimeout(ghInfo.githubDownloadUrl, 90000, 'application/octet-stream');
      if (!dlRes.ok) {
        throw new Error(`Tải gói cập nhật GitHub thất bại (HTTP ${dlRes.status})`);
      }
      const buf = Buffer.from(await dlRes.arrayBuffer());
      if (buf.length < 1024) {
        throw new Error('Gói cập nhật tải từ GitHub bị rỗng hoặc hỏng.');
      }
      fs.writeFileSync(dlZip, buf);

      fs.mkdirSync(extractDir, { recursive: true });
      const psExtract = [
        "$ErrorActionPreference = 'Stop'",
        'Add-Type -AssemblyName System.IO.Compression.FileSystem',
        `[System.IO.Compression.ZipFile]::ExtractToDirectory('${psSingleQuote(dlZip)}', '${psSingleQuote(extractDir)}')`
      ].join('; ');
      const enc = Buffer.from(psExtract, 'utf16le').toString('base64');
      execFileSync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-EncodedCommand', enc],
        { windowsHide: true, timeout: 60000, stdio: ['ignore', 'pipe', 'pipe'] }
      );

      fs.rmSync(updateDir, { recursive: true, force: true });
      fs.mkdirSync(updateDir, { recursive: true });

      if (ghInfo.githubSource === 'release') {
        const relRoot = findExtractedRoot(extractDir, (d) => (
          fs.existsSync(path.join(d, 'app', 'src', 'main.js'))
        ));
        if (!relRoot) {
          throw new Error('Gói Release GitHub không đúng cấu trúc (thiếu app/src/main.js).');
        }

        fs.cpSync(path.join(relRoot, 'app'), path.join(updateDir, 'app'), { recursive: true });

        const exeSrc = fs.existsSync(path.join(relRoot, 'ClonePC.exe'))
          ? path.join(relRoot, 'ClonePC.exe')
          : (fs.existsSync(path.join(portableRoot, 'ClonePC.exe')) ? path.join(portableRoot, 'ClonePC.exe') : '');
        if (exeSrc) fs.copyFileSync(exeSrc, path.join(updateDir, 'ClonePC.exe'));

        const icoSrc = fs.existsSync(path.join(relRoot, 'app.ico'))
          ? path.join(relRoot, 'app.ico')
          : (fs.existsSync(path.join(portableRoot, 'app.ico')) ? path.join(portableRoot, 'app.ico') : '');
        if (icoSrc) fs.copyFileSync(icoSrc, path.join(updateDir, 'app.ico'));

        const relMeta =
          readJsonSafe(path.join(relRoot, 'build-meta.json')) ||
          readJsonSafe(path.join(updateDir, 'app', 'build-meta.json')) ||
          {};
        const tagVer = compareVersions(ghInfo.githubTargetId, '0.0.0') !== null
          ? ghInfo.githubTargetId.replace(/^v/i, '')
          : '';
        const mergedMeta = {
          version: relMeta.version || tagVer || currentMeta?.version || '1.2.2',
          buildId: relMeta.buildId || ghInfo.githubTargetId.replace(/^v/i, ''),
          builtAt: relMeta.builtAt || ghInfo.githubPublishedAt || new Date().toISOString(),
          commitSha: relMeta.commitSha || currentMeta?.commitSha || '',
          releaseTag: ghInfo.githubTargetId,
          githubRepo: repo,
          githubBranch: branch
        };

        fs.writeFileSync(path.join(updateDir, 'build-meta.json'), JSON.stringify(mergedMeta, null, 2), 'utf8');
        fs.writeFileSync(path.join(updateDir, 'app', 'build-meta.json'), JSON.stringify(mergedMeta, null, 2), 'utf8');
      } else {
        const srcRoot = findExtractedRoot(extractDir, (d) => (
          fs.existsSync(path.join(d, 'src', 'main.js')) && fs.existsSync(path.join(d, 'package.json'))
        ));
        if (!srcRoot) {
          throw new Error('Gói mã nguồn GitHub không đúng cấu trúc (thiếu src/main.js).');
        }

        const stagedAppDir = path.join(updateDir, 'app');
        fs.mkdirSync(stagedAppDir, { recursive: true });
        fs.cpSync(path.join(srcRoot, 'src'), path.join(stagedAppDir, 'src'), { recursive: true });
        fs.copyFileSync(path.join(srcRoot, 'package.json'), path.join(stagedAppDir, 'package.json'));
        if (fs.existsSync(path.join(srcRoot, 'README.md'))) {
          fs.copyFileSync(path.join(srcRoot, 'README.md'), path.join(stagedAppDir, 'README.md'));
        }

        if (fs.existsSync(path.join(portableRoot, 'ClonePC.exe'))) {
          fs.copyFileSync(path.join(portableRoot, 'ClonePC.exe'), path.join(updateDir, 'ClonePC.exe'));
        }
        const icoSrc = fs.existsSync(path.join(portableRoot, 'app.ico'))
          ? path.join(portableRoot, 'app.ico')
          : path.join(absProjectRoot, 'src', 'ui', 'favicon.ico');
        if (fs.existsSync(icoSrc)) {
          fs.copyFileSync(icoSrc, path.join(updateDir, 'app.ico'));
          fs.copyFileSync(icoSrc, path.join(stagedAppDir, 'src', 'ui', 'favicon.ico'));
        }

        const pkgJson = readJsonSafe(path.join(srcRoot, 'package.json'));
        const branchMeta = {
          version: pkgJson?.version || currentMeta?.version || '1.0.0',
          buildId: ghInfo.githubTargetId,
          builtAt: ghInfo.githubPublishedAt || new Date().toISOString(),
          commitSha: ghInfo.githubCommitSha || '',
          githubRepo: repo,
          githubBranch: branch
        };
        if (currentMeta?.sourceDir) branchMeta.sourceDir = currentMeta.sourceDir;

        fs.writeFileSync(path.join(updateDir, 'build-meta.json'), JSON.stringify(branchMeta, null, 2), 'utf8');
        fs.writeFileSync(path.join(stagedAppDir, 'build-meta.json'), JSON.stringify(branchMeta, null, 2), 'utf8');
      }

      ghCache = null;
      return updateDir;
    } finally {
      fs.rmSync(dlZip, { force: true });
      fs.rmSync(extractDir, { recursive: true, force: true });
    }
  };

  const getStatus = () => {
    const updateDir = path.join(portableRoot, '.update');
    const stagedMeta = readJsonSafe(path.join(updateDir, 'build-meta.json'));
    const stagedFilesOk = Boolean(
      stagedMeta &&
      fs.existsSync(path.join(updateDir, 'app', 'src', 'main.js')) &&
      (fs.existsSync(path.join(updateDir, 'ClonePC.exe')) || fs.existsSync(path.join(portableRoot, 'ClonePC.exe')))
    );
    const stagedSemCmp = stagedMeta
      ? compareVersions(stagedMeta.releaseTag || stagedMeta.version, currentMeta?.releaseTag || currentMeta?.version)
      : null;
    const sameStagedRelease = Boolean(
      stagedMeta &&
      stagedMeta.releaseTag &&
      currentMeta?.releaseTag &&
      stagedMeta.releaseTag === currentMeta.releaseTag &&
      (!stagedMeta.commitSha || !currentMeta?.commitSha || stagedMeta.commitSha === currentMeta.commitSha)
    );
    const isStagedNewer = Boolean(
      stagedMeta &&
      stagedMeta.buildId !== currentMeta?.buildId &&
      !sameStagedRelease &&
      (stagedSemCmp === null || stagedSemCmp >= 0)
    );
    const hasStagedUpdate = stagedFilesOk && isStagedNewer;

    const canBuildFromSource = Boolean(
      candidateSource && fs.existsSync(path.join(candidateSource, 'build', 'build-app.mjs'))
    );

    let hasSourceChanges = false;
    if (canBuildFromSource && currentMeta?.builtAt) {
      const builtAtMs = Date.parse(currentMeta.builtAt) || 0;
      const newestSrc = Math.max(
        getLatestMtimeMs(path.join(candidateSource, 'src')),
        getLatestMtimeMs(path.join(candidateSource, 'build', 'launcher'))
      );
      const baselineMs = hasStagedUpdate && stagedMeta?.builtAt
        ? Math.max(builtAtMs, Date.parse(stagedMeta.builtAt) || 0)
        : builtAtMs;
      hasSourceChanges = newestSrc > baselineMs + 2000;
    }

    return {
      isPortable,
      portableRoot,
      currentVersion: currentMeta?.version || '1.0.0',
      currentBuildId: currentMeta?.buildId || 'dev',
      currentBuiltAt: currentMeta?.builtAt || null,
      currentCommitSha: currentMeta?.commitSha || '',
      currentReleaseTag: currentMeta?.releaseTag || '',
      githubRepo: repo,
      githubBranch: branch,
      sourceDir: candidateSource,
      canBuildFromSource,
      hasStagedUpdate,
      stagedBuildId: stagedMeta?.buildId || null,
      stagedBuiltAt: stagedMeta?.builtAt || null,
      hasSourceChanges,
      hasGithubUpdate: Boolean(ghCache?.hasGithubUpdate),
      githubSource: ghCache?.githubSource || 'none',
      githubTargetId: ghCache?.githubTargetId || null,
      githubNotes: ghCache?.githubNotes || '',
      githubError: ghCache?.githubError || ''
    };
  };

  const getStatusAsync = async ({ forceRemote = false } = {}) => {
    await checkGithubUpdate({ force: forceRemote });
    return getStatus();
  };

  const applyUpdate = async ({ rebuildIfNeeded = true, openUiAfterRestart = false, source = 'auto' } = {}) => {
    const status = getStatus();

    if (!status.isPortable) {
      if (!status.canBuildFromSource) {
        throw new Error('Không tìm thấy build/build-app.mjs trong thư mục dự án.');
      }
      execFileSync(process.execPath, [path.join(status.sourceDir, 'build', 'build-app.mjs')], {
        cwd: status.sourceDir,
        encoding: 'utf8'
      });
      return {
        ok: true,
        mode: 'dev_rebuilt',
        restarting: false,
        message: 'Đã build lại bản dist/ClonePC thành công.'
      };
    }

    if (source === 'github') {
      const gh = await checkGithubUpdate({ force: true });
      if (!gh.hasGithubUpdate) {
        throw new Error(gh.githubError || 'Đang chạy phiên bản mới nhất trên GitHub.');
      }
      await stageUpdateFromGithub(gh);
    } else if ((!status.hasStagedUpdate || status.hasSourceChanges) && rebuildIfNeeded && status.canBuildFromSource) {
      execFileSync(
        process.execPath,
        [path.join(status.sourceDir, 'build', 'build-app.mjs'), '--stage', '--no-shortcut'],
        { cwd: status.sourceDir, encoding: 'utf8' }
      );
    } else if (!status.hasStagedUpdate) {
      const gh = await checkGithubUpdate({ force: true });
      if (gh.hasGithubUpdate) {
        await stageUpdateFromGithub(gh);
      }
    }

    const updateDir = path.join(portableRoot, '.update');
    const stagedMain = path.join(updateDir, 'app', 'src', 'main.js');
    if (!fs.existsSync(stagedMain)) {
      throw new Error('Chưa có bản cập nhật mới trong .update/ hoặc trên GitHub.');
    }

    const freshStagedMeta = readJsonSafe(path.join(updateDir, 'build-meta.json'));
    const launchArgs = [];
    if (!openUiAfterRestart) launchArgs.push('--no-ui');
    const envPort = Number.parseInt(process.env.CLONEPC_PORT || '', 10);
    if (Number.isInteger(envPort) && envPort > 0 && envPort <= 65535) {
      launchArgs.push(`--port=${envPort}`);
    }

    const ps1Path = writeApplyUpdatePs1({
      portableRoot,
      nodePid: process.pid,
      launcherPid: Number.parseInt(process.env.CLONEPC_LAUNCHER_PID || '0', 10) || 0,
      launchArgs
    });

    const escapedPs1 = ps1Path.replace(/'/g, "''").replace(/"/g, '`"');
    const escapedRoot = portableRoot.replace(/'/g, "''");
    const psCmd = `$ProgressPreference='SilentlyContinue'; Start-Process -FilePath 'powershell.exe' -WorkingDirectory '${escapedRoot}' -WindowStyle Hidden -ArgumentList '-NoProfile -ExecutionPolicy Bypass -File "${escapedPs1}"'`;
    const encoded = Buffer.from(psCmd, 'utf16le').toString('base64');
    execFileSync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
      { windowsHide: true, cwd: portableRoot, stdio: 'ignore' }
    );

    setTimeout(() => {
      Promise.resolve(onShutdown(42)).catch(() => process.exit(42));
    }, 150);

    return {
      ok: true,
      mode: 'portable_updating',
      restarting: true,
      targetBuildId: freshStagedMeta?.buildId || ''
    };
  };

  return { getStatus, getStatusAsync, checkGithubUpdate, applyUpdate };
}
