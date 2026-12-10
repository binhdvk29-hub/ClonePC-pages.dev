import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST_APP_DIR = path.join(ROOT, 'dist', 'ClonePC');

const isLite = process.argv.includes('--lite');
const STAGE_ROOT = path.join(ROOT, 'dist', '_share_stage');
const STAGE_DIR = path.join(STAGE_ROOT, 'ClonePC');
const OUT_ZIP = path.join(ROOT, 'dist', isLite ? 'ClonePC-Standalone-Lite.zip' : 'ClonePC-Standalone.zip');

function assertExists(p, msg) {
  if (!fs.existsSync(p)) {
    throw new Error(msg);
  }
}

function resolveSourceDir() {
  const updDir = path.join(DIST_APP_DIR, '.update');
  const updExe = path.join(updDir, 'ClonePC.exe');
  const updMain = path.join(updDir, 'app', 'src', 'main.js');
  const distMetaPath = path.join(DIST_APP_DIR, 'app', 'build-meta.json');
  const updMetaPath = path.join(updDir, 'build-meta.json');
  if (fs.existsSync(updExe) && fs.existsSync(updMain)) {
    const updAt = fs.existsSync(updMetaPath) ? Date.parse(JSON.parse(fs.readFileSync(updMetaPath, 'utf8')).builtAt || '') || 0 : 1;
    const distAt = fs.existsSync(distMetaPath) ? Date.parse(JSON.parse(fs.readFileSync(distMetaPath, 'utf8')).builtAt || '') || 0 : 0;
    if (updAt >= distAt) return updDir;
  }
  return DIST_APP_DIR;
}

function main() {
  console.log('=== Dong goi Clone PC pages.dev (Ban Clean Standalone Chay Thang) ===');
  const SRC_APP_DIR = resolveSourceDir();
  assertExists(path.join(SRC_APP_DIR, 'ClonePC.exe'), 'Chua tim thay ClonePC.exe. Hay chay `node build/build-app.mjs` truoc!');
  assertExists(path.join(SRC_APP_DIR, 'app', 'src', 'main.js'), 'Chua tim thay app/src/main.js. Hay chay `node build/build-app.mjs` truoc!');

  try {
    fs.rmSync(STAGE_ROOT, { recursive: true, force: true });
    fs.mkdirSync(STAGE_DIR, { recursive: true });

    // 1. Copy core executable, icon, shortcut helper, and app source
    console.log(`[1/4] Dang sao chep ClonePC.exe & ma nguon app/ (tu ${SRC_APP_DIR === DIST_APP_DIR ? 'dist/ClonePC' : '.update'})...`);
    fs.copyFileSync(path.join(SRC_APP_DIR, 'ClonePC.exe'), path.join(STAGE_DIR, 'ClonePC.exe'));
    const icoSrc = fs.existsSync(path.join(SRC_APP_DIR, 'app.ico'))
      ? path.join(SRC_APP_DIR, 'app.ico')
      : path.join(DIST_APP_DIR, 'app.ico');
    if (fs.existsSync(icoSrc)) {
      fs.copyFileSync(icoSrc, path.join(STAGE_DIR, 'app.ico'));
    }
    if (fs.existsSync(path.join(DIST_APP_DIR, 'Tao-Shortcut-Desktop.bat'))) {
      fs.copyFileSync(
        path.join(DIST_APP_DIR, 'Tao-Shortcut-Desktop.bat'),
        path.join(STAGE_DIR, 'Tao-Shortcut-Desktop.bat')
      );
    }
    fs.cpSync(path.join(SRC_APP_DIR, 'app'), path.join(STAGE_DIR, 'app'), { recursive: true });

    // Sanitize build-meta.json (remove local machine sourceDir path)
    const metaPath = path.join(STAGE_DIR, 'app', 'build-meta.json');
    if (fs.existsSync(metaPath)) {
      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
      delete meta.sourceDir;
      fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2), 'utf8');
    } else if (fs.existsSync(path.join(SRC_APP_DIR, 'build-meta.json'))) {
      const meta = JSON.parse(fs.readFileSync(path.join(SRC_APP_DIR, 'build-meta.json'), 'utf8'));
      delete meta.sourceDir;
      fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2), 'utf8');
    }

    // 2. Bundle Node.js runtime + optional chrome-headless-shell
    console.log('[2/4] Dang dong goi Node.js runtime/node.exe (khong can cai Node tren may nhan)...');
    fs.mkdirSync(path.join(STAGE_DIR, 'runtime'), { recursive: true });
    fs.copyFileSync(process.execPath, path.join(STAGE_DIR, 'runtime', 'node.exe'));

    const shellSrc = path.join(DIST_APP_DIR, 'data', 'runtime', 'chrome-headless-shell');
    let hasShell = false;
    if (!isLite && fs.existsSync(shellSrc)) {
      console.log('[2b/4] Dang dong goi loi trinh duyet sieu nhe data/runtime/chrome-headless-shell/...');
      const shellDst = path.join(STAGE_DIR, 'data', 'runtime', 'chrome-headless-shell');
      fs.mkdirSync(path.dirname(shellDst), { recursive: true });
      fs.cpSync(shellSrc, shellDst, { recursive: true });
      hasShell = true;
    }

    // Write Vietnamese quick-start guide with UTF-8 BOM
    const guideText = [
      'CLONE PC PAGES.DEV - HUONG DAN CHAY NHANH (KHONG CAN CAI DAT)',
      '==============================================================',
      '',
      '1. Giai nen NGUYEN THU MUC "ClonePC" ra o dia (VD: D:\\ClonePC).',
      '   (Luu y: Khong chay truc tiep ben trong file .zip)',
      '2. Mo file ClonePC.exe de khoi dong app (co the chay Tao-Shortcut-Desktop.bat',
      '   de tao bieu tuong ngoai Desktop).',
      '3. Trong giao dien App:',
      '   - Bam "+ Them Tai Khoan" hoac "Nhap Hang Loat" de them Nick Chinh (MAIN) & Clone.',
      '   - Bam "Preset Farm Gon KNB" neu muon chay luong DT + Pho Ban + Mua KNB + Dai Hong Bao + Boss HK + Don Thu.',
      '   - Bam "Chay Tat Ca" de bat dau treo tu dong (toi da 8 acc/IP).',
      '4. Khi khong treo nua, bam nut "Thoat App" mau do tren thanh cong cu',
      '   (hoac chuot phai bieu tuong duoi khay he thong -> Thoat hoan toan)',
      '   de tat sach trinh duyet ao va giai phong 100% RAM.',
      ''
    ].join('\r\n');
    fs.writeFileSync(path.join(STAGE_DIR, 'HUONG-DAN.txt'), `\uFEFF${guideText}`, 'utf8');

    // 3. Strict security check: guarantee zero personal data leaked into share zip
    console.log('[3/4] Kiem tra an toan (bao dam 0 du lieu ca nhan)...');
    const forbiddenPaths = [
      path.join(STAGE_DIR, 'data', 'db.json'),
      path.join(STAGE_DIR, 'data', 'sessions'),
      path.join(STAGE_DIR, 'data', 'profiles'),
      path.join(STAGE_DIR, 'data', 'ui-profile'),
      path.join(STAGE_DIR, 'logs')
    ];
    for (const fp of forbiddenPaths) {
      if (fs.existsSync(fp)) {
        throw new Error(`PHAT HIEN DU LIEU NHAY CAM trong thu muc dong goi: ${fp}`);
      }
    }

    // 4. Create ZIP with ClonePC/ root folder via .NET ZipFile
    console.log(`[4/4] Dang nen file ZIP: ${OUT_ZIP} ...`);
    if (fs.existsSync(OUT_ZIP)) fs.rmSync(OUT_ZIP, { force: true });

    const ps = [
      "$ErrorActionPreference = 'Stop'",
      'Add-Type -AssemblyName System.IO.Compression.FileSystem',
      `$src = '${STAGE_DIR.replace(/'/g, "''")}'`,
      `$dst = '${OUT_ZIP.replace(/'/g, "''")}'`,
      '[System.IO.Compression.ZipFile]::CreateFromDirectory($src, $dst, [System.IO.Compression.CompressionLevel]::Optimal, $true)'
    ].join('; ');
    const encoded = Buffer.from(ps, 'utf16le').toString('base64');
    execFileSync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
      { stdio: 'inherit', windowsHide: true, timeout: 180000 }
    );

    const zipMb = (fs.statSync(OUT_ZIP).size / (1024 * 1024)).toFixed(1);
    console.log('');
    console.log(`=== Dong goi thanh cong! ===`);
    console.log(`File ZIP  : ${OUT_ZIP} (${zipMb} MB)`);
    console.log(`Thanh phan: ClonePC.exe + app/ + runtime/node.exe + HUONG-DAN.txt${hasShell ? ' + data/runtime/chrome-headless-shell/' : ''}`);
    console.log('Da loai bo : data/db.json, data/sessions/, data/profiles/, data/ui-profile/, logs/');
  } finally {
    fs.rmSync(STAGE_ROOT, { recursive: true, force: true });
  }
}

main();
