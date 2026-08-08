// 控制面板。只負責讀寫 chrome.storage —— content script 監聽 storage 變更後
// 會自己即時套用，這裡不需要主動通知任何分頁。

import {
  DEFAULTS,
  MODES,
  getSettings,
  hostFromUrl,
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
  sliders: [...document.querySelectorAll('.slider')],
};

let settings = structuredClone(DEFAULTS);
let host = '';
let siteControlsEnabled = true;

init();

async function init() {
  settings = await getSettings();

  const tab = await activeTab();
  const url = tab?.url || '';
  host = hostFromUrl(url);
  siteControlsEnabled = isInjectable(url);

  dom.host.textContent = host || '（此頁面）';
  if (!siteControlsEnabled) {
    dom.notice.textContent = '此頁面不允許擴充功能注入樣式，僅能調整全域設定。';
    dom.notice.hidden = false;
  }

  render();
  wire();
}

// --- 繪製 -------------------------------------------------------------------

function render() {
  const effective = modeForHost(settings, host);

  for (const button of dom.modes.querySelectorAll('.mode')) {
    button.setAttribute('aria-checked', String(button.dataset.mode === effective));
    button.disabled = !siteControlsEnabled;
  }

  dom.useGlobal.hidden = !siteControlsEnabled || !settings.sites[host];
  dom.globalMode.value = settings.globalMode;

  for (const slider of dom.sliders) {
    const key = slider.dataset.key;
    slider.querySelector('input').value = settings.theme[key];
    slider.querySelector('.slider-value').textContent = settings.theme[key];
  }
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

async function commit() {
  await saveSettings(settings);
  render();
}

const commitSoon = debounce(() => saveSettings(settings), 120);

// --- 工具 -------------------------------------------------------------------

async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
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
