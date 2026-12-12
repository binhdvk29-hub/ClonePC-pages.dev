import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST_APP_DIR = path.join(ROOT, 'dist', 'ClonePC');
const STAGE_UPD_DIR = path.join(ROOT, 'dist', '_upd_stage');
const OUT_UPDATE_ZIP = path.join(ROOT, 'dist', 'ClonePC-Update.zip');
const OUT_STANDALONE_ZIP = path.join(ROOT, 'dist', 'ClonePC-Standalone.zip');

function makeTagTimestamp() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `v${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
}

function getDefaultSemverTag() {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    if (pkg.version) return `v${pkg.version}`;
  } catch {}
  return makeTagTimestamp();
}

function zipDirContents(srcDir, dstZip) {
  if (fs.existsSync(dstZip)) fs.rmSync(dstZip, { force: true });
  const ps = [
    "$ErrorActionPreference = 'Stop'",
    'Add-Type -AssemblyName System.IO.Compression.FileSystem',
    `[System.IO.Compression.ZipFile]::CreateFromDirectory('${srcDir.replace(/'/g, "''")}', '${dstZip.replace(/'/g, "''")}', [System.IO.Compression.CompressionLevel]::Optimal, $false)`
  ].join('; ');
  const enc = Buffer.from(ps, 'utf16le').toString('base64');
  execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', enc], {
    stdio: 'inherit',
    windowsHide: true,
    timeout: 120000
  });
}

function main() {
  const args = process.argv.slice(2);
  const noUpload = args.includes('--no-upload');
  const tagArg = args.find((a) => a.startsWith('--tag=')) || '';
  const notesArg = args.find((a) => a.startsWith('--notes=')) || '';
  const tag = tagArg ? tagArg.slice(6).trim() : getDefaultSemverTag();
  const customNotes = notesArg ? notesArg.slice(8).trim() : '';

  console.log(`=== Phat hanh Clone PC pages.dev (${tag}) ===`);

  // 1. Stage local portable build stamped with releaseTag + commitSha
  execFileSync(
    process.execPath,
    [path.join(ROOT, 'build', 'build-app.mjs'), '--stage', '--no-shortcut', `--tag=${tag}`],
    { cwd: ROOT, stdio: 'inherit' }
  );

  // 2. Build lightweight ClonePC-Update.zip (~200KB: ClonePC.exe + app/ + build-meta.json without sourceDir)
  try {
    fs.rmSync(STAGE_UPD_DIR, { recursive: true, force: true });
    fs.mkdirSync(STAGE_UPD_DIR, { recursive: true });

    const stagedUpdate = path.join(DIST_APP_DIR, '.update');
    fs.copyFileSync(path.join(stagedUpdate, 'ClonePC.exe'), path.join(STAGE_UPD_DIR, 'ClonePC.exe'));
    if (fs.existsSync(path.join(stagedUpdate, 'app.ico'))) {
      fs.copyFileSync(path.join(stagedUpdate, 'app.ico'), path.join(STAGE_UPD_DIR, 'app.ico'));
    }
    fs.cpSync(path.join(stagedUpdate, 'app'), path.join(STAGE_UPD_DIR, 'app'), { recursive: true });

    const metaPath = path.join(STAGE_UPD_DIR, 'app', 'build-meta.json');
    if (fs.existsSync(metaPath)) {
      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
      delete meta.sourceDir;
      fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2), 'utf8');
      fs.writeFileSync(path.join(STAGE_UPD_DIR, 'build-meta.json'), JSON.stringify(meta, null, 2), 'utf8');
    }

    zipDirContents(STAGE_UPD_DIR, OUT_UPDATE_ZIP);
    const updKb = (fs.statSync(OUT_UPDATE_ZIP).size / 1024).toFixed(1);
    console.log(`[Release] Da tao ${OUT_UPDATE_ZIP} (${updKb} KB)`);
  } finally {
    fs.rmSync(STAGE_UPD_DIR, { recursive: true, force: true });
  }

  // 3. Build clean ClonePC-Standalone.zip for new users
  execFileSync(process.execPath, [path.join(ROOT, 'build', 'package-share.mjs')], {
    cwd: ROOT,
    stdio: 'inherit'
  });

  if (noUpload) {
    console.log('Bo qua upload GitHub Release (--no-upload).');
    return;
  }

  // 4. Create & upload GitHub Release via gh CLI
  const notes = customNotes || [
    `Bản cập nhật ${tag} cho **Clone PC pages.dev**:`,
    '- Người đang dùng app: mở giao diện Web và bấm **`🔄 Cập nhật App`** để tự động tải và cập nhật trực tiếp từ GitHub (không mất dữ liệu/phiên).',
    '- Người cài mới: tải **`ClonePC-Standalone.zip`**, giải nén nguyên thư mục `ClonePC` và chạy **`ClonePC.exe`** (không cần cài thêm Node.js).'
  ].join('\n');

  console.log(`[Release] Dang upload GitHub Release ${tag} ...`);
  execFileSync(
    'gh',
    [
      'release',
      'create',
      tag,
      OUT_UPDATE_ZIP,
      OUT_STANDALONE_ZIP,
      '--title',
      `Clone PC pages.dev ${tag}`,
      '--notes',
      notes
    ],
    { cwd: ROOT, stdio: 'inherit' }
  );

  console.log(`=== Hoan tat phat hanh GitHub Release ${tag}! ===`);
}

main();
