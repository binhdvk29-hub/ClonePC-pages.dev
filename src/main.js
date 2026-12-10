import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ConfigStore } from './config/store.js';
import { Coordinator } from './core/coordinator.js';
import { createDashboardServer } from './server/dashboard-server.js';
import { findBrowserExecutable } from './cdp/browser-pool.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(PROJECT_ROOT, 'data');

async function main() {
  const store = new ConfigStore(DATA_DIR);
  store.load();

  const settings = store.getSettings();
  const browserExe = findBrowserExecutable(settings.browserPath);
  const coordinator = new Coordinator(store);
  const server = createDashboardServer({ store, coordinator });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(settings.port, '127.0.0.1', resolve);
  });

  console.log('============================================================');
  console.log('  Clone PC pages.dev — Multi-Clone Super App (Headless CDP)');
  console.log(`  Dashboard : http://127.0.0.1:${settings.port}`);
  console.log(`  Game URL  : ${settings.gameUrl}`);
  console.log(`  Browser   : ${browserExe || 'CHƯA TÌM THẤY EDGE/CHROME'}`);
  console.log(`  Accounts  : ${store.listAccounts().length} acc | Proxies: ${store.listProxyGroups().length} nhóm`);
  console.log('============================================================');

  const shutdown = async () => {
    console.log('\nĐang dừng tất cả tab & lưu phiên đăng nhập...');
    server.cleanup();
    server.close();
    await coordinator.shutdown();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('Lỗi khởi động:', err);
  process.exit(1);
});
