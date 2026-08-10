// 設定的單一事實來源。ES module，僅供 background service worker 與 popup 使用。
// content script 無法 import module，因此它直接讀 chrome.storage，並在檔內
// 自帶一份極簡的解析邏輯（見 src/content.js 的 resolveConfig 與 normalize）。
// 兩邊共用的約定有四個：STORAGE_KEY、模式字串、host 正規化規則、theme 正規化規則。

export const STORAGE_KEY = 'settings';

export const MODES = ['normal', 'filtered', 'dark'];

// file: URL 沒有 hostname，全部歸在同一個站台鍵值底下。
// 注意：Chrome 預設不允許擴充功能存取本機檔案，使用者必須在擴充功能詳細資料裡
// 開啟「允許存取檔案網址」，這個站台設定才會真的生效（popup 會偵測並提示）。
export const FILE_SITE_KEY = 'file://';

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

/**
 * 把單一 theme 欄位正規化成合法數字。
 *
 * 非有限數字（undefined、null、空字串、NaN、布林、物件…）一律落回該欄位的
 * 預設值，而不是 0 —— 落回 0 之後會被夾成 min，例如 brightness 變成 50（最暗）。
 * 使用者只會看到畫面莫名其妙變暗，比直接用預設值難診斷得多。
 *
 * src/content.js 有一份等價實作，兩者需一致。
 */
export function normalizeThemeValue(value, key) {
  const { min, max } = RANGES[key];
  const raw = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  const safe = typeof raw === 'number' && Number.isFinite(raw) ? raw : DEFAULTS.theme[key];
  return Math.min(max, Math.max(min, safe));
}

/** 把來自 storage 的任意值補齊成完整且合法的設定物件。 */
export function withDefaults(stored) {
  const s = stored && typeof stored === 'object' ? stored : {};
  const storedTheme = s.theme && typeof s.theme === 'object' ? s.theme : {};

  // 逐欄位重建而不是 spread：只保留已知欄位，順便擋掉 storage 裡的殘留舊鍵值。
  const theme = {};
  for (const key of Object.keys(DEFAULTS.theme)) {
    theme[key] = normalizeThemeValue(storedTheme[key], key);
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
    const parsed = new URL(url);
    // file: URL 的 hostname 一律是空字串，沒有東西可以拿來區分站台。
    if (parsed.protocol === 'file:') return FILE_SITE_KEY;
    return parsed.hostname.replace(/^www\./, '');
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
    brightness: normalizeThemeValue(theme.brightness, 'brightness'),
    contrast: normalizeThemeValue(theme.contrast, 'contrast'),
    grayscale: 100 - normalizeThemeValue(theme.saturation, 'saturation'),
    sepia: normalizeThemeValue(theme.sepia, 'sepia'),
  };
}
