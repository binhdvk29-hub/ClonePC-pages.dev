import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { generateAppIcon } from './generate-icon.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(PROJECT_ROOT, 'dist', 'ClonePC');
const UPDATE_DIR = path.join(DIST_DIR, '.update');
const APP_DIR = path.join(DIST_DIR, 'app');
const DATA_DIR = path.join(DIST_DIR, 'data');
const LOGS_DIR = path.join(DIST_DIR, 'logs');
const BUILD_ASSETS_DIR = path.join(PROJECT_ROOT, 'build', 'assets');
const CS_SOURCE = path.join(PROJECT_ROOT, 'build', 'launcher', 'ClonePCLauncher.cs');
const OUT_EXE = path.join(DIST_DIR, 'ClonePC.exe');

function findCscExecutable() {
  const winDir = process.env.WINDIR || 'C:\\Windows';
  const candidates = [
    path.join(winDir, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe'),
    path.join(winDir, 'Microsoft.NET', 'Framework', 'v4.0.30319', 'csc.exe')
  ];
  for (const cand of candidates) {
    if (fs.existsSync(cand)) return cand;
  }
  return null;
}

function isFileLocked(filePath) {
  if (!fs.existsSync(filePath)) return false;
  let fd = null;
  try {
    fd = fs.openSync(filePath, 'r+');
    return false;
  } catch (err) {
    return ['EBUSY', 'EPERM', 'EACCES'].includes(err.code);
  } finally {
    if (fd !== null) {
      try { fs.closeSync(fd); } catch {}
    }
  }
}

function getGitCommitSha() {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: PROJECT_ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    }).trim();
  } catch {
    return '';
  }
}

function makeBuildMeta({ releaseTag = '' } = {}) {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const buildId = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const pkg = JSON.parse(fs.readFileSync(path.join(PROJECT_ROOT, 'package.json'), 'utf8'));
  const ver = pkg.version || '1.2.2';
  const meta = {
    version: ver,
    buildId,
    builtAt: now.toISOString(),
    sourceDir: PROJECT_ROOT,
    githubRepo: 'binhdvk29-hub/ClonePC-pages.dev',
    githubBranch: 'main',
    commitSha: getGitCommitSha(),
    releaseTag: releaseTag || `v${ver}`
  };
  return meta;
}

function stageAppTree(targetAppDir, buildIco, buildMeta) {
  fs.rmSync(targetAppDir, { recursive: true, force: true });
  fs.mkdirSync(targetAppDir, { recursive: true });
  fs.cpSync(path.join(PROJECT_ROOT, 'src'), path.join(targetAppDir, 'src'), { recursive: true });
  fs.copyFileSync(path.join(PROJECT_ROOT, 'package.json'), path.join(targetAppDir, 'package.json'));
  if (fs.existsSync(path.join(PROJECT_ROOT, 'README.md'))) {
    fs.copyFileSync(path.join(PROJECT_ROOT, 'README.md'), path.join(targetAppDir, 'README.md'));
  }
  fs.copyFileSync(buildIco, path.join(targetAppDir, 'src', 'ui', 'favicon.ico'));
  fs.writeFileSync(path.join(targetAppDir, 'build-meta.json'), JSON.stringify(buildMeta, null, 2), 'utf8');
}

function compileLauncher(cscPath, buildIco, outExePath) {
  try {
    execFileSync(
      cscPath,
      [
        '/nologo',
        '/target:winexe',
        '/optimize+',
        '/codepage:65001',
        '/utf8output',
        `/win32icon:${buildIco}`,
        `/out:${outExePath}`,
        '/r:System.dll',
        '/r:System.Drawing.dll',
        '/r:System.Windows.Forms.dll',
        CS_SOURCE
      ],
      { encoding: 'utf8', stdio: 'pipe' }
    );
  } catch (err) {
    const details = `${err.stdout || ''}\n${err.stderr || ''}`.trim();
    if (details.includes('CS0016') || details.includes('EACCES') || details.includes('EBUSY')) {
      throw new Error('Khong the ghi de file exe vi dang bi khoa. Hay dung --stage hoac nut Cap nhat App.');
    }
    throw new Error(`Bien dich ClonePC.exe that bai:\n${details || err.message}`);
  }
}

function createDesktopShortcut(targetExe, workingDir) {
  const psScript = [
    "$ErrorActionPreference = 'Stop'",
    "$desktop = [Environment]::GetFolderPath('Desktop')",
    "$lnkPath = Join-Path $desktop 'Clone PC pages.dev.lnk'",
    "$ws = New-Object -ComObject WScript.Shell",
    "$sc = $ws.CreateShortcut($lnkPath)",
    `$sc.TargetPath = '${targetExe.replace(/'/g, "''")}'`,
    `$sc.WorkingDirectory = '${workingDir.replace(/'/g, "''")}'`,
    `$sc.IconLocation = '${targetExe.replace(/'/g, "''")},0'`,
    "$sc.Description = 'Clone PC pages.dev - Treo Clone & Don Tai Nguyen 24/7'",
    "$sc.Save()",
    "Write-Output $lnkPath"
  ].join('; ');

  const out = execFileSync(
    'powershell.exe',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', psScript],
    { encoding: 'utf8' }
  );
  return out.trim();
}

function writePortableShortcutBatch(distDir) {
  const batContent = [
    '@echo off',
    'chcp 65001 >nul',
    'set "EXE_DIR=%~dp0"',
    'set "EXE_DIR=%EXE_DIR:~0,-1%"',
    'powershell -NoProfile -ExecutionPolicy Bypass -Command "$d=[Environment]::GetFolderPath(\'Desktop\'); $ws=New-Object -ComObject WScript.Shell; $s=$ws.CreateShortcut((Join-Path $d \'Clone PC pages.dev.lnk\')); $s.TargetPath=\'%EXE_DIR%\\ClonePC.exe\'; $s.WorkingDirectory=\'%EXE_DIR%\'; $s.IconLocation=\'%EXE_DIR%\\ClonePC.exe,0\'; $s.Description=\'Clone PC pages.dev - Treo Clone & Don Tai Nguyen 24/7\'; $s.Save()"',
    'echo Da tao shortcut "Clone PC pages.dev" ngoai Desktop!',
    'pause'
  ].join('\r\n');
  fs.writeFileSync(path.join(distDir, 'Tao-Shortcut-Desktop.bat'), batContent, 'utf8');
}

function main() {
  const rawArgs = process.argv.slice(2);
  const args = new Set(rawArgs);
  const noShortcut = args.has('--no-shortcut');
  const forceStage = args.has('--stage');
  const tagArg = rawArgs.find((a) => a.startsWith('--tag=')) || '';
  const releaseTag = tagArg ? tagArg.slice(6).trim() : '';

  console.log('=== Build Clone PC pages.dev (Windows Desktop Portable) ===');

  const cscPath = findCscExecutable();
  if (!cscPath) {
    throw new Error('Khong tim thay .NET Framework csc.exe (v4.0.30319) tren Windows.');
  }

  // 1. Generate multi-res icon
  const buildIco = path.join(BUILD_ASSETS_DIR, 'app.ico');
  const uiFavicon = path.join(PROJECT_ROOT, 'src', 'ui', 'favicon.ico');
  generateAppIcon(buildIco);
  fs.mkdirSync(path.dirname(uiFavicon), { recursive: true });
  fs.copyFileSync(buildIco, uiFavicon);
  console.log(`[1/4] Da tao icon ung dung: ${buildIco}`);

  // 2. Ensure base portable directories (preserve existing data/ and logs/)
  fs.mkdirSync(DIST_DIR, { recursive: true });
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(LOGS_DIR, { recursive: true });

  const rootDb = path.join(PROJECT_ROOT, 'data', 'db.json');
  const distDb = path.join(DATA_DIR, 'db.json');
  if (fs.existsSync(rootDb) && !fs.existsSync(distDb)) {
    fs.copyFileSync(rootDb, distDb);
    console.log('[2/4] Da sao chep du lieu ban dau sang dist/ClonePC/data/db.json');
  }

  const buildMeta = makeBuildMeta({ releaseTag });
  const stageMode = forceStage || isFileLocked(OUT_EXE);

  if (stageMode) {
    console.log('[2/4] ClonePC.exe dang chay -> Tu dong dong goi ban cap nhat vao .update/ ...');
    fs.rmSync(UPDATE_DIR, { recursive: true, force: true });
    fs.mkdirSync(UPDATE_DIR, { recursive: true });
    const stagedAppDir = path.join(UPDATE_DIR, 'app');
    const stagedExe = path.join(UPDATE_DIR, 'ClonePC.exe');

    stageAppTree(stagedAppDir, buildIco, buildMeta);
    fs.copyFileSync(buildIco, path.join(UPDATE_DIR, 'app.ico'));
    fs.writeFileSync(path.join(UPDATE_DIR, 'build-meta.json'), JSON.stringify(buildMeta, null, 2), 'utf8');

    compileLauncher(cscPath, buildIco, stagedExe);
    const exeSizeKb = (fs.statSync(stagedExe).size / 1024).toFixed(1);
    console.log(`[3/4] Da dong goi ban cap nhat (${buildMeta.buildId}): ${stagedExe} (${exeSizeKb} KB)`);
    console.log('[4/4] Hay bam nut "Cap nhat App" ngay trong giao dien hoac khay he thong de ap dung!');
    console.log('=== Stage ban cap nhat hoan tat! ===');
    return;
  }

  // Normal full build
  stageAppTree(APP_DIR, buildIco, buildMeta);
  fs.copyFileSync(buildIco, path.join(DIST_DIR, 'app.ico'));
  fs.rmSync(UPDATE_DIR, { recursive: true, force: true });
  console.log(`[2/4] Da dong bo ma nguon (${buildMeta.buildId}) vao ${APP_DIR} (giu nguyen data/)`);

  compileLauncher(cscPath, buildIco, OUT_EXE);
  const exeSizeKb = (fs.statSync(OUT_EXE).size / 1024).toFixed(1);
  console.log(`[3/4] Da bien dich thanh cong: ${OUT_EXE} (${exeSizeKb} KB)`);

  writePortableShortcutBatch(DIST_DIR);
  let shortcutPath = '(Bo qua theo --no-shortcut)';
  if (!noShortcut) {
    shortcutPath = createDesktopShortcut(OUT_EXE, DIST_DIR);
  }
  console.log(`[4/4] Desktop Shortcut: ${shortcutPath}`);
  console.log('=== Build hoan tat! ===');
}

main();
