// Service worker：寫入預設值、提供跨域資源代理、回答子框架的設定查詢。
//
// 設定變更本身不需要經過這裡 —— popup 直接寫 chrome.storage，content script 監聽
// chrome.storage.onChanged 即時套用，省掉一輪 tabs.sendMessage 廣播。

import {
  getSettings,
  saveSettings,
  hostFromUrl,
  modeForHost,
  invertCanvasForHost,
} from './settings.js';

chrome.runtime.onInstalled.addListener(async (details) => {
  // getSettings 會補齊缺漏欄位，因此這等同「合併預設值而不覆蓋既有設定」。
  await saveSettings(await getSettings());

  // 只在全新安裝時補注入既有分頁。更新或開發時重新載入的情況下，那些分頁裡還留著
  // 失效的舊 content script（孤兒），再塞一份新的進去會讓兩個 Dark Reader 實例互搶
  // ——它有 meta[name="darkreader"] 的多實例偵測 —— 實測會把頁面弄成半套樣式。
  // 那些分頁重載一次即可，全新安裝時則不存在孤兒，可以安全補注入。
  if (details.reason === 'install') await injectIntoExistingTabs();
});

/**
 * 補注入已經開著的分頁。
 *
 * manifest 宣告的 content script 只會套用到「之後才載入」的頁面，所以剛安裝完
 * （或開發時重新載入擴充功能）時，既有分頁裡沒有任何東西在監聽 storage 變更 ——
 * 症狀是開 popup 調整完全沒反應，非得重載頁面才行。
 *
 * content.js 自帶重複注入的防護，因此這裡不必擔心與宣告式注入撞在一起。
 */
async function injectIntoExistingTabs() {
  const tabs = await chrome.tabs.query({ url: ['http://*/*', 'https://*/*', 'file://*/*'] });
  await Promise.all(tabs.map(injectIntoTab));
}

async function injectIntoTab(tab) {
  try {
    // 先問這個分頁是否已經初始化過，不能無條件注入：重新執行 vendor/darkreader.js
    // 會把 DarkReader 物件整個換掉（連同我們掛上去的 Plugins.fetch），並且二次包裝
    // chrome.runtime.sendMessage。content.js 自己的旗標擋不住這個，因為 vendor 跑在
    // 它前面。func 注入預設就在 content script 的 isolated world，看得到那個旗標。
    const [probe] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => window.__darkModeExtLoaded === true,
    });
    if (probe?.result) return;

    await chrome.scripting.executeScript({
      target: { tabId: tab.id, allFrames: true },
      files: ['vendor/darkreader.js', 'src/content.js'],
    });
  } catch {
    // 分頁可能尚未載入完成、已被捨棄，或是瀏覽器保護的頁面。跳過即可。
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  handleMessage(message, sender)
    .then(sendResponse)
    .catch((error) => sendResponse({ ok: false, error: String(error) }));
  return true; // 保持訊息通道開啟以便非同步回應
});

async function handleMessage(message, sender) {
  switch (message?.type) {
    case 'get-config':
      return getConfigForSender(sender);
    case 'fetch-resource':
      return fetchResource(message);
    case 'inject-proxy':
      return injectProxy(sender);
    default:
      return { ok: false, error: `unknown message type: ${message?.type}` };
  }
}

/**
 * 子框架用。iframe 讀不到頂層頁面的 hostname（跨域），但 background 從
 * sender.tab.url 知道整個分頁的網址，因此 iframe 會沿用主頁的站台設定。
 */
async function getConfigForSender(sender) {
  const settings = await getSettings();
  const host = hostFromUrl(sender.tab?.url || sender.url || '');
  return {
    ok: true,
    mode: modeForHost(settings, host),
    theme: settings.theme,
    invertCanvas: invertCanvasForHost(settings, host),
    host,
  };
}

/**
 * 鍵盤快捷鍵：在柔光與濾鏡之間對切目前分頁的站台設定。
 *
 * 這兩個是實務上真正會來回切的一組 —— 柔光保留顏色的明度階層，濾鏡才能讓
 * 把編輯區畫在 canvas 上的應用真正變暗。刻意不循環四個模式：一般與暗色在
 * 這個情境下只是路過，多按幾次反而礙事。
 *
 * 寫入 storage 之後 content script 會自己從 onChanged 套用，不必主動通知分頁。
 * 沒有 tabs 權限也讀得到 tab.url —— <all_urls> 的 host permission 已經涵蓋。
 */
chrome.commands.onCommand.addListener((command) => {
  if (command !== 'toggle-soft-filtered') return;
  toggleSoftFiltered().catch((error) => {
    console.error('[Dark Mode] 快捷鍵切換失敗', error);
  });
});

async function toggleSoftFiltered() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const host = hostFromUrl(tab?.url || '');
  // chrome:// 與擴充功能商店這類頁面拿不到 host，切了也不會生效。
  if (!host) return;

  const settings = await getSettings();
  const next = modeForHost(settings, host) === 'filtered' ? 'soft' : 'filtered';
  // 保留該站台既有的其他欄位（例如 invertCanvas），只換 mode。
  settings.sites[host] = { ...settings.sites[host], mode: next };
  await saveSettings(settings);
}

/**
 * 把 Dark Reader 的 CSSOM proxy 注入頁面的主世界（MAIN world）。
 *
 * Dark Reader 獨立版原本是把那段程式碼字串化成 inline <script> 塞進頁面，CSP 嚴格的
 * 網站會擋下來，於是它看不到頁面透過 adoptedStyleSheets / insertRule 做的程式化樣式
 * 變更 —— 表現為「先變暗又跳回白」，而且每次都在擴充功能的錯誤清單留一筆 CSP 訊息。
 * 那段原生注入已由 tools/prepare-vendor.mjs 移除；透過 chrome.scripting 注入的腳本
 * 不受頁面 CSP 管轄，所以改走這裡。
 *
 * 由 src/content.js 的 ensureProxy 在 Dark Reader 每次重建靜態樣式時呼叫。
 */
async function injectProxy(sender) {
  if (!sender.tab) return { ok: false, error: '訊息不是來自分頁' };
  await chrome.scripting.executeScript({
    target: { tabId: sender.tab.id, frameIds: [sender.frameId ?? 0] },
    files: ['vendor/darkreader-proxy.js'],
    world: 'MAIN',
    injectImmediately: true,
  });
  return { ok: true };
}

/**
 * 跨域 CSS/圖片代理。content script 直接 fetch 別的網域會被 CORS 擋掉，
 * 導致 Dark Reader 只能轉換同源樣式表 —— 頁面會半黑半白。background 有
 * <all_urls> 權限，不受 CORS 限制。
 *
 * 回傳格式配合 DarkReader.Plugins.fetch 的約定：樣式表回原始文字，
 * 背景圖回 data URL（Dark Reader 會把圖片內聯進產生的 CSS）。
 */
async function fetchResource({ url, responseType, mimeType }) {
  const response = await fetch(url, { credentials: 'omit' });
  if (!response.ok) {
    return { ok: false, error: `HTTP ${response.status} ${response.statusText}` };
  }
  if (responseType === 'data-url') {
    const type = response.headers.get('content-type') || mimeType || 'application/octet-stream';
    const buffer = await response.arrayBuffer();
    return { ok: true, data: `data:${type};base64,${toBase64(buffer)}` };
  }
  return { ok: true, data: await response.text() };
}

function toBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  const CHUNK = 0x8000; // 一次丟太多會爆 call stack
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}
