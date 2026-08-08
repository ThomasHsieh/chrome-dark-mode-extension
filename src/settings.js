// 設定的單一事實來源。ES module，僅供 background service worker 與 popup 使用。
// content script 無法 import module，因此它直接讀 chrome.storage，並在檔內
// 自帶一份極簡的模式解析邏輯（見 src/content.js 的 resolveMode）。
// 兩邊共用的約定只有三個：STORAGE_KEY、模式字串、host 正規化規則。

export const STORAGE_KEY = 'settings';

export const MODES = ['normal', 'filtered', 'dark'];

export const DEFAULTS = {
  globalMode: 'dark',
  theme: {
    brightness: 100, // 50–150
    contrast: 100, // 50–150
    saturation: 100, // 0–100，0 為全灰階
    sepia: 0, // 0–100，藍光過濾
  },
  sites: {}, // { 'example.com': { mode: 'normal' } }
};

export const RANGES = {
  brightness: { min: 50, max: 150 },
  contrast: { min: 50, max: 150 },
  saturation: { min: 0, max: 100 },
  sepia: { min: 0, max: 100 },
};

const clamp = (n, min, max) => Math.min(max, Math.max(min, Number(n) || 0));

/** 把來自 storage 的任意值補齊成完整且合法的設定物件。 */
export function withDefaults(stored) {
  const s = stored && typeof stored === 'object' ? stored : {};
  const theme = { ...DEFAULTS.theme, ...(s.theme || {}) };
  for (const key of Object.keys(DEFAULTS.theme)) {
    theme[key] = clamp(theme[key], RANGES[key].min, RANGES[key].max);
  }
  return {
    globalMode: MODES.includes(s.globalMode) ? s.globalMode : DEFAULTS.globalMode,
    theme,
    sites: s.sites && typeof s.sites === 'object' ? s.sites : {},
  };
}

export async function getSettings() {
  const data = await chrome.storage.local.get(STORAGE_KEY);
  return withDefaults(data[STORAGE_KEY]);
}

export async function saveSettings(settings) {
  await chrome.storage.local.set({ [STORAGE_KEY]: withDefaults(settings) });
}

/** 由 URL 取出正規化的站台鍵值。content.js 有一份等價實作，兩者需一致。 */
export function hostFromUrl(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

/** per-site 設定優先於全域設定。 */
export function modeForHost(settings, host) {
  const site = host ? settings.sites[host] : null;
  return site && MODES.includes(site.mode) ? site.mode : settings.globalMode;
}

/**
 * 本擴充的參數語彙 → Dark Reader 的 theme 物件。
 * 注意 saturation 是反過來對應 grayscale：Dark Reader 只能降飽和、無法增豔，
 * 所以 saturation 的範圍定為 0–100 而非 0–150，避免 slider 拉到 100 以上卻沒反應。
 */
export function toDarkReaderTheme(theme) {
  return {
    mode: 1,
    brightness: clamp(theme.brightness, RANGES.brightness.min, RANGES.brightness.max),
    contrast: clamp(theme.contrast, RANGES.contrast.min, RANGES.contrast.max),
    grayscale: 100 - clamp(theme.saturation, RANGES.saturation.min, RANGES.saturation.max),
    sepia: clamp(theme.sepia, RANGES.sepia.min, RANGES.sepia.max),
  };
}
