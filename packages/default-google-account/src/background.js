import { STORAGE_KEY, buildRules, normalizeSettings } from './rules.js';

const ext = globalThis.browser ?? globalThis.chrome;

let queue = Promise.resolve();

function sync() {
  queue = queue.then(applyRules).catch((err) => {
    console.error('[default-google-account] rule sync failed:', err);
  });
  return queue;
}

async function applyRules() {
  const stored = await ext.storage.local.get(STORAGE_KEY);
  const settings = normalizeSettings(stored[STORAGE_KEY]);
  const addRules = buildRules(settings);
  const existing = await ext.declarativeNetRequest.getDynamicRules();
  await ext.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: existing.map((r) => r.id),
    addRules
  });
  await updateBadge(settings.enabled);
}

async function updateBadge(enabled) {
  try {
    await ext.action.setBadgeBackgroundColor({ color: '#27272A' });
    await ext.action.setBadgeText({ text: enabled ? '' : 'OFF' });
  } catch {
    /* badge is cosmetic */
  }
}

ext.runtime.onInstalled.addListener(() => {
  sync();
});

ext.runtime.onStartup.addListener(() => {
  sync();
});

ext.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && Object.prototype.hasOwnProperty.call(changes, STORAGE_KEY)) {
    sync();
  }
});

if (ext.permissions?.onAdded) {
  ext.permissions.onAdded.addListener(() => {
    sync();
  });
}
