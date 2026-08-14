// 控制面板。只負責讀寫 chrome.storage —— content script 監聽 storage 變更後
// 會自己即時套用，這裡不需要主動通知任何分頁。

import {
  DEFAULTS,
  FILE_SITE_KEY,
  MODES,
  getSettings,
  hostFromUrl,
  invertCanvasForHost,
  modeForHost,
  saveSettings,
} from '../settings.js';

const dom = {
  host: document.getElementById('host'),
  notice: document.getElementById('notice'),
  modes: document.getElementById('modes'),
  useGlobal: document.getElementById('use-global'),
  reset: document.getElementById('reset'),
  globalMode: document.getElementById('global-mode'),
  invertCanvasRow: document.getElementById('invert-canvas-row'),
  invertCanvas: document.getElementById('invert-canvas'),
  sliders: [...document.querySelectorAll('.slider')],
};

let settings = structuredClone(DEFAULTS);
let host = '';
let siteControlsEnabled = true;

init();

async function init() {
  try {
    settings = await getSettings();

    const tab = await activeTab();
    const url = tab?.url || '';
    host = hostFromUrl(url);
    siteControlsEnabled = await isSiteControllable(url);

    dom.host.textContent = displayHost(host);
    if (!siteControlsEnabled) showNotice(await noticeFor(url));

    render();
    wire();
  } catch (error) {
    fail(error);
  }
}

/**
 * 初始化失敗時不能留著「載入中…」的空殼 —— 那看起來像卡住，使用者會一直等。
 * 明講錯誤並停用所有控制項，避免在讀不到設定的狀態下寫入而覆蓋掉既有設定。
 */
function fail(error) {
  console.error('[Dark Mode] popup 初始化失敗', error);
  dom.host.textContent = '（無法載入）';
  showNotice('無法讀取設定，請關閉後重新開啟此視窗。');
  for (const button of dom.modes.querySelectorAll('.mode')) button.disabled = true;
  for (const slider of dom.sliders) slider.querySelector('input').disabled = true;
  dom.globalMode.disabled = true;
  dom.reset.disabled = true;
  dom.useGlobal.hidden = true;
  dom.invertCanvasRow.hidden = true;
}

// --- 繪製 -------------------------------------------------------------------

function render() {
  const effective = modeForHost(settings, host);

  for (const button of dom.modes.querySelectorAll('.mode')) {
    button.setAttribute('aria-checked', String(button.dataset.mode === effective));
    button.disabled = !siteControlsEnabled;
  }

  // canvas 反轉只在柔光模式下有意義，其餘模式根本不會注入那條規則。
  dom.invertCanvasRow.hidden = !siteControlsEnabled || effective !== 'soft';
  dom.invertCanvas.checked = invertCanvasForHost(settings, host);

  dom.useGlobal.hidden = !siteControlsEnabled || !settings.sites[host];
  dom.globalMode.value = settings.globalMode;

  for (const slider of dom.sliders) {
    const key = slider.dataset.key;
    slider.querySelector('input').value = settings.theme[key];
    slider.querySelector('.slider-value').textContent = settings.theme[key];
  }
}

function showNotice(text) {
  dom.notice.textContent = text;
  dom.notice.hidden = false;
}

function displayHost(value) {
  if (value === FILE_SITE_KEY) return '本機檔案';
  return value || '（此頁面）';
}

const BLOCKED_NOTICE = '此頁面不允許擴充功能注入樣式，僅能調整全域設定。';

async function noticeFor(url) {
  if (isFileUrl(url)) {
    return '要為本機檔案套用設定，請先到擴充功能詳細資料開啟「允許存取檔案網址」。';
  }

  // 沒有 tabs 權限時，popup 只能靠 <all_urls> host permission 讀 tab.url —— 而它
  // 匹配不到「尚未授權檔案存取」的 file:// 分頁，那種分頁的 url 是 undefined，
  // 看起來和 chrome:// 完全一樣。無法確認就不該斷言這是本機檔案，但也不能讓
  // 使用者找不到那個開關（這正是最需要提示的情境）。折衷：只在檔案存取確實還沒
  // 開啟時，補一句條件式指引；已經開啟卻仍讀不到 URL，那就真的是瀏覽器保護的
  // 頁面，多提檔案權限只會誤導。
  if (!url && !(await fileAccessAllowed())) {
    return `${BLOCKED_NOTICE}若這是本機檔案，請到擴充功能詳細資料開啟「允許存取檔案網址」。`;
  }

  return BLOCKED_NOTICE;
}

// --- 事件 -------------------------------------------------------------------

function wire() {
  dom.modes.addEventListener('click', (event) => {
    const button = event.target.closest('.mode');
    if (!button || !host) return;
    // 模式按鈕設定的是「這個網站」，全域預設另有下方的選單。
    settings.sites[host] = { mode: button.dataset.mode };
    commit();
  });

  dom.useGlobal.addEventListener('click', () => {
    delete settings.sites[host];
    commit();
  });

  // 只寫 invertCanvas、不寫 mode：站台若還在沿用全域預設就讓它繼續沿用，
  // modeForHost 對沒有 mode 欄位的站台會自動落回全域值。
  dom.invertCanvas.addEventListener('change', () => {
    if (!host) return;
    const site = { ...settings.sites[host] };
    if (dom.invertCanvas.checked) site.invertCanvas = true;
    else delete site.invertCanvas;
    settings.sites[host] = site;
    commit();
  });

  dom.globalMode.addEventListener('change', () => {
    if (MODES.includes(dom.globalMode.value)) {
      settings.globalMode = dom.globalMode.value;
      commit();
    }
  });

  dom.reset.addEventListener('click', () => {
    settings.theme = { ...DEFAULTS.theme };
    commit();
  });

  for (const slider of dom.sliders) {
    const key = slider.dataset.key;
    const input = slider.querySelector('input');
    const output = slider.querySelector('.slider-value');

    // 數值即時更新，寫入延後 —— 拖動滑桿一秒會觸發數十次 input 事件。
    input.addEventListener('input', () => {
      const value = Number(input.value);
      settings.theme[key] = value;
      output.textContent = value;
      commitSoon();
    });
  }
}

/**
 * 模式切換這類「一次性」操作要如實反映結果：寫入失敗就把畫面拉回 storage 的
 * 實際內容，否則選中狀態看起來像已經套用，但重開 popup 又變回去。
 * 滑桿走的是 commitSoon()，維持樂觀更新 —— 拖動途中把數值彈回去更難用。
 */
async function commit() {
  if (!(await persist())) await resync();
  render();
}

const commitSoon = debounce(persist, 120);

/**
 * 寫入失敗要說出來。storage 寫入雖然少見失敗（配額、擴充功能重新載入），
 * 但靜默失敗的表現是「調了設定，頁面沒反應」—— 和功能故障分不出來。
 */
async function persist() {
  try {
    await saveSettings(settings);
    return true;
  } catch (error) {
    console.error('[Dark Mode] 設定寫入失敗', error);
    showNotice('設定儲存失敗，變更可能不會生效。');
    return false;
  }
}

async function resync() {
  try {
    settings = await getSettings();
  } catch {
    // 讀也失敗就維持現狀，notice 已經說明寫入沒有成功。
  }
}

// --- 工具 -------------------------------------------------------------------

async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function isSiteControllable(url) {
  if (!isInjectable(url)) return false;
  // Chrome 預設不讓擴充功能碰 file:// —— 使用者要自行在擴充功能詳細資料裡開啟
  // 「允許存取檔案網址」。沒開的話存了逐站設定也不會生效，不如直接停用並說明。
  if (isFileUrl(url)) return fileAccessAllowed();
  return true;
}

async function fileAccessAllowed() {
  try {
    return await chrome.extension.isAllowedFileSchemeAccess();
  } catch {
    return false;
  }
}

function isFileUrl(url) {
  return /^file:/i.test(url);
}

/** content script 只跑在一般網頁上；chrome:// 與擴充功能商店一律被瀏覽器擋下。 */
function isInjectable(url) {
  if (!/^(https?|file):/i.test(url)) return false;
  return !/^https:\/\/(chromewebstore\.google\.com|chrome\.google\.com\/webstore)/i.test(url);
}

function debounce(fn, wait) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
}
