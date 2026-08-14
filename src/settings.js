// 設定的單一事實來源。ES module，僅供 background service worker 與 popup 使用。
// content script 無法 import module，因此它直接讀 chrome.storage，並在檔內
// 自帶一份極簡的解析邏輯（見 src/content.js 的 resolveConfig 與 normalize）。
// 兩邊共用的約定有四個：STORAGE_KEY、模式字串、host 正規化規則、theme 正規化規則。

export const STORAGE_KEY = 'settings';

export const MODES = ['normal', 'filtered', 'dark', 'soft'];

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
 * 柔光模式的低眩光基準。
 *
 * 針對飛蚊症：飄浮物是玻璃體混濁投影在視網膜上，背景越亮、越均勻，投影的對比
 * 就越明顯。所以要壓的不只是「白底」，還有整體亮度與大面積均勻亮面。
 *
 * 刻意不用純黑配純白。Dark Reader 的預設色盤是背景 #181a1b 配文字 #e8e6e3，
 * 對比接近 15:1；暗環境下瞳孔放大，這種高對比的細亮字會產生光暈，飛蚊飄過
 * 文字區時反而更干擾。這裡把背景推暖、文字壓成柔米灰，對比降到約 10:1。
 *
 * 背景要同時比預設「更暖」且「更暗」，兩個條件缺一不可。第一版只顧著推暖而選了
 * #1f1d1b，亮度 29.3 反而高過預設的 25.6 —— 實際量測 Gmail 的截圖，背景亮度上升
 * 7.4%，把文字變暗的效果整個抵銷掉，全頁平均亮度紋風不動。背景佔畫面四成以上的
 * 像素，權重最大，正是最不該讓步的地方。現在的 #1c1712 亮度 23.7（預設的 0.92 倍）
 * 而暖度 +10（預設是 -3）。
 *
 * 亮度與藍光過濾是「疊在使用者滑桿值之上的偏移」而非取代 —— 滑桿仍可在這個
 * 基準上繼續微調，只是同樣的數值在柔光模式下會比暗色模式暗一些、暖一些。
 */
export const SOFT_PROFILE = {
  background: '#1c1712',
  text: '#c9c2b6',
  brightnessScale: 0.9,
  sepiaFloor: 20,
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
    sites: normalizeSites(s.sites),
  };
}

/**
 * 逐站設定同樣只保留已知欄位。順手丟掉沒有任何有效欄位的空殼 —— 那會讓 popup 的
 * 「改用全域預設」按鈕在實際上沒有站台設定時仍然出現。
 *
 * content.js 不需要等價實作：它只讀 mode 與 invertCanvas 兩個欄位，讀的時候各自
 * 防衛即可，不必為此再多維護一份鏡像。
 */
function normalizeSites(stored) {
  const sites = {};
  if (!stored || typeof stored !== 'object') return sites;

  for (const [host, value] of Object.entries(stored)) {
    if (!value || typeof value !== 'object') continue;
    const entry = {};
    if (MODES.includes(value.mode)) entry.mode = value.mode;
    if (value.invertCanvas === true) entry.invertCanvas = true;
    if (Object.keys(entry).length > 0) sites[host] = entry;
  }
  return sites;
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
 * 走 Dark Reader 引擎的模式。dark 與 soft 共用同一套注入流程（主世界 proxy、
 * 跨域資源代理、快速更新路徑），只差在色盤與媒體處理。
 * src/content.js 有一份等價實作，兩者需一致。
 */
export function usesDarkReader(mode) {
  return mode === 'dark' || mode === 'soft';
}

/**
 * 該站台的 canvas 是否要改成反轉，而不是柔光預設的壓暗。
 *
 * 只有逐站設定，沒有全域開關：需要它的是把整個編輯區畫在 canvas 上的應用
 * （Google 試算表這類），對其餘網站的 canvas（圖表、地圖、遊戲、繪圖工具）
 * 反轉只會很怪。
 *
 * 壓暗改不了顏色，只能把白底降成淺灰（試算表實測平均亮度 161.4）；反轉才會
 * 真正變暗（34.1）。代價是明度階層會顛倒，帶語意的色塊會失去原本的深淺關係
 * —— 這個取捨交給使用者逐站決定。
 */
export function invertCanvasForHost(settings, host) {
  return host ? settings.sites[host]?.invertCanvas === true : false;
}

/**
 * 本擴充的參數語彙 → Dark Reader 的 theme 物件。
 * 注意 saturation 是反過來對應 grayscale：Dark Reader 只能降飽和、無法增豔，
 * 所以 saturation 的範圍定為 0–100 而非 0–150，避免 slider 拉到 100 以上卻沒反應。
 *
 * 柔光模式在使用者的滑桿值之上再套 SOFT_PROFILE 的偏移與色盤。偏移後仍走一次
 * normalizeThemeValue 夾取，例如亮度拉到最低 50 時 50×0.9 不會掉出合法範圍。
 */
export function toDarkReaderTheme(theme, mode = 'dark') {
  const brightness = normalizeThemeValue(theme.brightness, 'brightness');
  const sepia = normalizeThemeValue(theme.sepia, 'sepia');
  const base = {
    mode: 1,
    brightness,
    contrast: normalizeThemeValue(theme.contrast, 'contrast'),
    grayscale: 100 - normalizeThemeValue(theme.saturation, 'saturation'),
    sepia,
  };

  if (mode !== 'soft') return base;

  return {
    ...base,
    brightness: normalizeThemeValue(
      Math.round(brightness * SOFT_PROFILE.brightnessScale),
      'brightness'
    ),
    sepia: Math.max(sepia, SOFT_PROFILE.sepiaFloor),
    // 這兩個鍵值在 vendor 的 colorAffectingKeys 清單裡，因此純粹換色盤仍然
    // 有資格走快速更新路徑，不會逼出整頁重建。
    darkSchemeBackgroundColor: SOFT_PROFILE.background,
    darkSchemeTextColor: SOFT_PROFILE.text,
  };
}
