import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ConfigStore } from './config/store.js';
import { Coordinator } from './core/coordinator.js';
import { createDashboardServer } from './server/dashboard-server.js';
import { createAppUpdater } from './core/updater.js';
import { findBrowserExecutable } from './cdp/browser-pool.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');
const DATA_DIR = process.env.CLONEPC_DATA_DIR
  ? path.resolve(process.env.CLONEPC_DATA_DIR)
  : path.join(PROJECT_ROOT, 'data');

async function main() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const store = new ConfigStore(DATA_DIR);
  store.load();

  const settings = store.getSettings();
  const envPort = Number.parseInt(process.env.CLONEPC_PORT || '', 10);
  const listenPort = Number.isInteger(envPort) && envPort > 0 && envPort <= 65535 ? envPort : settings.port;
  const shutdownToken = process.env.CLONEPC_SHUTDOWN_TOKEN || '';

  const browserExe = findBrowserExecutable(settings.browserPath, {
    dataDir: DATA_DIR,
    preferHeadlessShell: settings.preferHeadlessShell !== false
  });
  const coordinator = new Coordinator(store);

  let shuttingDown = false;
  let server = null;
  const shutdown = async (exitCode = 0) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log('\nĐang dừng tất cả tab & lưu phiên đăng nhập...');
    if (server) {
      server.cleanup();
      server.close();
    }
    await coordinator.shutdown();
    process.exit(typeof exitCode === 'number' ? exitCode : 0);
  };

  const updater = createAppUpdater({ projectRoot: PROJECT_ROOT, onShutdown: shutdown });
  server = createDashboardServer({ store, coordinator, shutdownToken, onShutdown: shutdown, updater });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(listenPort, '127.0.0.1', resolve);
  });

  console.log('============================================================');
  console.log('  Clone PC pages.dev — Multi-Clone Super App (Headless CDP)');
  console.log(`  Dashboard : http://127.0.0.1:${listenPort}`);
  console.log(`  Data Dir  : ${DATA_DIR}`);
  console.log(`  Game URL  : ${settings.gameUrl}`);
  console.log(`  Browser   : ${browserExe || 'CHƯA TÌM THẤY EDGE/CHROME'}`);
  console.log(`  Accounts  : ${store.listAccounts().length} acc | Proxies: ${store.listProxyGroups().length} nhóm`);
  console.log('============================================================');

  process.on('SIGINT', () => shutdown(0));
  process.on('SIGTERM', () => shutdown(0));
  process.on('SIGHUP', () => shutdown(0));
  process.on('uncaughtException', (err) => {
    console.error('Lỗi nghiêm trọng chưa xử lý:', err);
    try { coordinator.pool.cleanupOrphanBrowsers({ forceAll: true }); } catch {}
    try { coordinator.autoWarp.cleanupOrphanProcesses(); } catch {}
    process.exit(1);
  });
}

main().catch((err) => {
  console.error('Lỗi khởi động:', err);
  process.exit(1);
});
