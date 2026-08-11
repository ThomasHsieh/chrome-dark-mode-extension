// 準備 vendor 檔案。做三件事：
//
// 1. 從 vendor/darkreader.js 抽出 injectProxy，產生 vendor/darkreader-proxy.js。
// 2. 就地修補 vendor/darkreader.js，移除它原生的 inline <script> proxy 注入。
// 3. 就地修補 recordUndefinedElement 的 undefinedGroups 競態（見第 3 節）。
//
// 為什麼需要：Dark Reader 需要一段跑在頁面主世界的 script 來攔截 CSSStyleSheet 相關
// API，才看得見頁面用 adoptedStyleSheets / insertRule 做的程式化樣式變更。獨立版是把
// 它字串化成 inline <script> 塞進頁面 —— CSP 嚴格的網站（Google 系、GitHub、Notion…）
// 會擋下來，症狀是「先變暗又跳回白」，而且每次都在擴充功能的錯誤清單留一筆。
//
// 抽成獨立檔案後改由 chrome.scripting.executeScript({ world: 'MAIN' }) 注入，那條路徑
// 不受頁面 CSP 管轄。既然主世界注入在所有網站都有效，原生那段就沒有存在價值了，一併
// 移除以免持續產生 CSP 錯誤。
//
// 代價：CSP 寬鬆的網站上，proxy 從「同步插入」變成「非同步注入」，會晚幾毫秒到位。
// Dark Reader 對此本來就有 createRAFSheetWatcher 輪詢備援，最差退回原本的行為。
//
// 升級 vendor/darkreader.js 之後重跑：node tools/prepare-vendor.mjs

import { readFileSync, writeFileSync } from 'node:fs';

const VENDOR = 'vendor/darkreader.js';
const PROXY_OUT = 'vendor/darkreader-proxy.js';
const PATCH_MARKER = '[dark-mode-ext] 原生 inline proxy 注入已移除';
const CE_PATCH_MARKER = '[dark-mode-ext] 加上 elements 的存在檢查';

let source = readFileSync(VENDOR, 'utf8');
const version = source.match(/Dark Reader v([\d.]+)/)?.[1] ?? '（版本不明）';

// 上游發行的 darkreader.js 是 CRLF 行尾。本檔的多行字面值一律寫成 LF，比對與寫回
// 之前都要先過這一層，否則搜尋字串永遠對不上，補進去的程式碼也會混行尾。
const EOL = source.includes('\r\n') ? '\r\n' : '\n';
const eol = (text) => text.replace(/\r?\n/g, EOL);

// --- 1. 抽出 injectProxy ----------------------------------------------------

const start = source.indexOf('function injectProxy(');
if (start === -1) {
  throw new Error(`在 ${VENDOR} 找不到 injectProxy —— vendor 的結構可能變了，需要重新確認。`);
}

// 以大括號配對找出函式結尾。injectProxy 是自足的（只用到 document / window 等全域
// 與自己的內層函式），因為 Dark Reader 本來就要把它字串化，所以能直接搬走。
let depth = 0;
let end = -1;
for (let i = start; i < source.length; i++) {
  const char = source[i];
  if (char === '{') depth++;
  else if (char === '}' && --depth === 0) {
    end = i + 1;
    break;
  }
}
if (end === -1) throw new Error('injectProxy 的大括號沒有配對成功');

const body = source.slice(start, end);

// 兩個參數對應 fixes.disableStyleSheetsProxy / disableCustomElementRegistryProxy。
// 我們沒有傳 site fixes 給 DarkReader.enable()，所以兩者都是預設啟用。
//
// 刻意不在這裡派發 __darkreader__cleanUp：那個事件會被 content.js 的監聽器收到，
// 反而觸發無窮迴圈。呼叫端保證執行到這裡時不會有另一份 proxy 在運作。
const proxyFile = `// 自動產生檔案，請勿手動編輯。
// 由 tools/prepare-vendor.mjs 從 ${VENDOR} 抽出，來源為 Dark Reader v${version} 的
// injectProxy（MIT License）。升級 vendor 後重跑 \`node tools/prepare-vendor.mjs\`。
(() => {
${body
  .split('\n')
  .map((line) => (line ? `  ${line}` : line))
  .join('\n')}

  injectProxy(true, true);

  // 診斷計數器。頁面上若有其他暗色模式擴充功能，它們也會 patch 同一批 CSSOM API，
  // 光看 CSSStyleSheet.prototype.insertRule 是不是原生函式無法分辨是誰做的。
  // 在主世界的 console 執行 window.__darkModeExtProxyInjected 即可確認是本擴充功能。
  //
  // 數值是本 frame 至今的「累計」注入次數（每個 iframe 各有一份，要選頂層 frame）。
  // 它跨模式循環持續累加，所以判斷要看增量：每完整進入一次暗色模式 +2 —— 第一次
  // 完整分析與 proxy 就位後的重新分析，各觸發一次注入。調整滑桿的增量則應為 0，
  // 用來驗證快速路徑確實避開了重新注入，見 src/content.js 的 enableDarkReader。
  window.__darkModeExtProxyInjected = (window.__darkModeExtProxyInjected || 0) + 1;
})();
`;

writeFileSync(PROXY_OUT, proxyFile);
console.log(`已產生 ${PROXY_OUT}（Dark Reader v${version}）`);

// --- 2. 移除原生的 inline proxy 注入 ----------------------------------------

if (source.includes(PATCH_MARKER)) {
  console.log(`${VENDOR} 已修補過，略過。`);
} else {
  // 只切掉「建立並插入 <script>」的部分。緊接在前面的
  // document.dispatchEvent(new CustomEvent("__darkreader__cleanUp")) 必須保留 ——
  // 那正是 src/content.js 用來得知「該補注入了」的觸發訊號。
  const anchorStart = 'const proxyScript = createOrUpdateScript("darkreader--proxy");';
  const anchorEnd = 'proxyScript.remove();';

  const from = source.indexOf(anchorStart);
  const to = source.indexOf(anchorEnd, from);
  if (from === -1 || to === -1) {
    throw new Error(
      `在 ${VENDOR} 找不到原生 proxy 注入的程式碼 —— vendor 的結構可能變了，` +
        '請重新確認 createStaticStyleOverrides 的內容後再調整本腳本。'
    );
  }

  source =
    source.slice(0, from) +
    eol(
      `/* ${PATCH_MARKER}。\n` +
        '               原本這裡會把 injectProxy 字串化成 inline <script> 插入頁面，\n' +
        '               CSP 嚴格的網站會擋下來並留下錯誤紀錄。改由 src/background.js 的\n' +
        '               chrome.scripting.executeScript({ world: "MAIN" }) 注入，\n' +
        '               見 vendor/darkreader-proxy.js 與 tools/prepare-vendor.mjs。 */'
    ) +
    source.slice(to + anchorEnd.length);

  writeFileSync(VENDOR, source);
  console.log(`已修補 ${VENDOR}：移除原生 inline proxy 注入。`);
}

// --- 3. 修正 recordUndefinedElement 的 undefinedGroups 競態 ------------------
//
// 上游在 tag 首次出現時掛一個 customElements.whenDefined(tag).then(...)，回呼裡直接
// Array.from(undefinedGroups.get(tag))。但 unsubscribeFromDefineCustomElements()
// 會 undefinedGroups.clear()，那些掛著的 promise 卻沒有任何取消機制。
//
// 於是 disable → enable 一輪（切換模式，或 __darkreader__cleanUp 觸發的重建）之後，
// 舊 promise 才 resolve：elementsDefinitionCallback 已被重新設好而通過守門，
// group 卻早在 clear() 時就沒了，Array.from(undefined) 當場拋
// 「TypeError: undefined is not iterable」。custom elements 用得多的網站
// （GitHub 的 <relative-time>、<details-menu>…）幾乎每次切換都會踩到。
//
// 修法是把 elements 一起納入守門條件。過期的 promise 就地無視即可 —— 該 tag 的元素
// 會在重建時由 collectUndefinedElements(document) 重新收集一遍，不會漏掉。

if (source.includes(CE_PATCH_MARKER)) {
  console.log(`${VENDOR} 的 undefinedGroups 競態已修補過，略過。`);
} else {
  const before = eol(`            customElementsWhenDefined(tag).then(() => {
                if (elementsDefinitionCallback) {
                    const elements = undefinedGroups.get(tag);
                    undefinedGroups.delete(tag);
                    elementsDefinitionCallback(Array.from(elements));
                }
            });`);

  if (!source.includes(before)) {
    throw new Error(
      `在 ${VENDOR} 找不到 recordUndefinedElement 裡的 whenDefined 回呼 —— ` +
        '上游可能已經自己修掉了，或結構有變。請確認後再調整本腳本。'
    );
  }

  const after = eol(`            customElementsWhenDefined(tag).then(() => {
                /* ${CE_PATCH_MARKER}。
                   unsubscribeFromDefineCustomElements() 會 clear() 掉 undefinedGroups，
                   但這裡掛著的 promise 不會被取消。disable → enable 一輪之後（換模式、
                   或 cleanUp 觸發的重建），舊 promise 才 resolve 時 callback 已重新設好、
                   group 卻早就被清掉，Array.from(undefined) 當場拋 TypeError。
                   custom elements 多的網站（GitHub…）特別容易踩到。 */
                const elements = undefinedGroups.get(tag);
                if (elementsDefinitionCallback && elements) {
                    undefinedGroups.delete(tag);
                    elementsDefinitionCallback(Array.from(elements));
                }
            });`);

  source = source.replace(before, after);
  writeFileSync(VENDOR, source);
  console.log(`已修補 ${VENDOR}：修正 undefinedGroups 競態。`);
}
