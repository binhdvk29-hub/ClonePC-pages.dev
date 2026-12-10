import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export const CFT_JSON_URL =
  'https://googlechromelabs.github.io/chrome-for-testing/last-known-good-versions-with-downloads.json';

export function getHeadlessShellDir(dataDir) {
  return path.join(path.resolve(dataDir), 'runtime', 'chrome-headless-shell');
}

export function findInstalledHeadlessShell(dataDir) {
  if (!dataDir) return null;
  const exe = path.join(getHeadlessShellDir(dataDir), 'chrome-headless-shell.exe');
  return fs.existsSync(exe) ? exe : null;
}

export function getHeadlessShellMeta(dataDir) {
  const exe = findInstalledHeadlessShell(dataDir);
  if (!exe) {
    return { installed: false, executablePath: null, version: '' };
  }
  let version = '';
  try {
    const metaPath = path.join(getHeadlessShellDir(dataDir), 'version.json');
    if (fs.existsSync(metaPath)) {
      const parsed = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
      version = String(parsed.version || '');
    }
  } catch {}
  return { installed: true, executablePath: exe, version };
}

function findFileRecursive(dir, targetName) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      const found = findFileRecursive(full, targetName);
      if (found) return found;
    } else if (e.name.toLowerCase() === targetName.toLowerCase()) {
      return full;
    }
  }
  return null;
}

async function extractZipWindows(zipPath, extractDir) {
  const escZip = zipPath.replace(/'/g, "''");
  const escOut = extractDir.replace(/'/g, "''");
  const ps = [
    "$ErrorActionPreference = 'Stop'",
    "$ProgressPreference = 'SilentlyContinue'",
    'Add-Type -AssemblyName System.IO.Compression.FileSystem',
    `[System.IO.Compression.ZipFile]::ExtractToDirectory('${escZip}', '${escOut}')`
  ].join('; ');
  const encoded = Buffer.from(ps, 'utf16le').toString('base64');
  await execFileAsync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
    { windowsHide: true, timeout: 120000 }
  );
}

/**
 * Downloads and installs official Google Chrome for Testing `chrome-headless-shell` (win64)
 * into `<dataDir>/runtime/chrome-headless-shell/`.
 */
export async function installChromeHeadlessShell(dataDir, onStatus = null) {
  const report = (msg) => {
    if (typeof onStatus === 'function') {
      try { onStatus(msg); } catch {}
    }
  };

  const runtimeDir = path.join(path.resolve(dataDir), 'runtime');
  const targetDir = getHeadlessShellDir(dataDir);
  const tmpZip = path.join(runtimeDir, '_chs_tmp.zip');
  const tmpExtract = path.join(runtimeDir, '_chs_extract');

  fs.mkdirSync(runtimeDir, { recursive: true });
  fs.rmSync(tmpZip, { force: true });
  fs.rmSync(tmpExtract, { recursive: true, force: true });

  report('⚡ Đang kiểm tra phiên bản chrome-headless-shell chính chủ Google...');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20000);
  let manifest;
  try {
    const res = await fetch(CFT_JSON_URL, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status} khi tải manifest Chrome for Testing`);
    manifest = await res.json();
  } finally {
    clearTimeout(timer);
  }

  const stable = manifest?.channels?.Stable;
  const version = String(stable?.version || '');
  const dlList = stable?.downloads?.['chrome-headless-shell'] || [];
  const win64 = dlList.find((d) => d.platform === 'win64');
  if (!win64?.url) {
    throw new Error('Không tìm thấy gói win64 của chrome-headless-shell từ Chrome for Testing.');
  }

  report(`⬇️ Đang tải chrome-headless-shell v${version} (win64)...`);
  const dlRes = await fetch(win64.url);
  if (!dlRes.ok || !dlRes.body) {
    throw new Error(`Tải thất bại (HTTP ${dlRes.status})`);
  }

  await pipeline(Readable.fromWeb(dlRes.body), fs.createWriteStream(tmpZip));
  report('📦 Đang giải nén lõi trình duyệt siêu nhẹ...');
  fs.mkdirSync(tmpExtract, { recursive: true });
  await extractZipWindows(tmpZip, tmpExtract);

  const foundExe = findFileRecursive(tmpExtract, 'chrome-headless-shell.exe');
  if (!foundExe) {
    throw new Error('Không tìm thấy chrome-headless-shell.exe sau khi giải nén.');
  }
  const sourceShellDir = path.dirname(foundExe);

  fs.rmSync(targetDir, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(targetDir), { recursive: true });
  try {
    fs.renameSync(sourceShellDir, targetDir);
  } catch {
    fs.cpSync(sourceShellDir, targetDir, { recursive: true });
  }

  const finalExe = path.join(targetDir, 'chrome-headless-shell.exe');
  if (!fs.existsSync(finalExe)) {
    throw new Error('Cài đặt thất bại: thiếu file chrome-headless-shell.exe.');
  }

  fs.writeFileSync(
    path.join(targetDir, 'version.json'),
    JSON.stringify({ version, installedAt: new Date().toISOString() }, null, 2),
    'utf8'
  );

  fs.rmSync(tmpZip, { force: true });
  fs.rmSync(tmpExtract, { recursive: true, force: true });

  return { ok: true, version, executablePath: finalExe };
}
