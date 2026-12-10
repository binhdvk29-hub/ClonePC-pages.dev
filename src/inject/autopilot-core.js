import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TEMPLATE_PATH = path.join(__dirname, 'autopilot-template.js');

export const SCRIPT_VER = 'vlmauto-107';

let cachedTemplate = null;
function getTemplate() {
  if (!cachedTemplate) {
    cachedTemplate = fs.readFileSync(TEMPLATE_PATH, 'utf8');
  }
  return cachedTemplate;
}

export function buildAutoPilotInjectScript({
  tabIndex = 0,
  autoConfig = {},
  touchMs = 0,
  immediate = true,
  deviceOpt = 'mobile_tablet'
}) {
  const cfgJson = JSON.stringify(autoConfig || {});
  return getTemplate()
    .replace(/__TAB__/g, String(Number(tabIndex) | 0))
    .replace(/__CFG__/g, cfgJson)
    .replace(/__TOUCH__/g, String(Number(touchMs) || 0))
    .replace(/__IMMEDIATE__/g, immediate ? 'true' : 'false')
    .replace(/__VER__/g, SCRIPT_VER)
    .replace(/__DEVICE_OPT__/g, String(deviceOpt || 'mobile_tablet'));
}

export function buildPushAutoConfigScript({ autoConfig = {}, touchMs = 0, immediate = false }) {
  const cfgJson = JSON.stringify(autoConfig || {});
  const imm = immediate ? 'if(a.orbitTick)try{a.orbitTick();}catch(_eo){}' : '';
  return `(function(){try{var a=window.__vlmAuto;if(a&&a.ver==='${SCRIPT_VER}'){a.setCfg(${cfgJson},${Number(touchMs) || 0},${Boolean(immediate)});${imm}if(a.tick)a.tick();return 'pushed';}return 'missing';}catch(e){return 'error:'+e.message;}})();`;
}

export function buildResetDayScript() {
  return `(function(){try{var a=window.__vlmAuto;if(a&&a.resetDay){a.resetDay();return 'reset';}return 'missing';}catch(e){return 'error';}})();`;
}
