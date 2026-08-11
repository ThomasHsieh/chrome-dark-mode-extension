# Changelog

## 2026.08.11

單一修正。無新功能，設定格式不變，升級不需要任何動作。

### 修正

- **切換模式會在 custom elements 多的網站累積 `TypeError: undefined is not iterable`。** 這是 Dark Reader 上游的競態，本次就地修補 vendor。`recordUndefinedElement()` 為每個尚未定義的 custom element tag 掛一個 `customElements.whenDefined(tag).then(...)`，回呼裡直接 `Array.from(undefinedGroups.get(tag))`；但關閉時的 `unsubscribeFromDefineCustomElements()` 會 `undefinedGroups.clear()`，那些掛著的 promise 卻沒有任何取消機制。於是 `disable → enable` 走一輪之後（切換模式，或 `__darkreader__cleanUp` 觸發的重建），舊 promise 才 resolve：守門用的 `elementsDefinitionCallback` 已被重新設好而放行，group 卻早就沒了，`Array.from(undefined)` 當場拋錯。GitHub 這類 custom elements 密集的網站幾乎每次切換都會踩到，錯誤清單一路累積。守門條件現在補成 `elementsDefinitionCallback && elements`——過期的 promise 直接無視即可，重建時 `collectUndefinedElements(document)` 會把頁面上仍未定義的元素重新收一遍。

### 工具

- **`tools/prepare-vendor.mjs` 統一了行尾處理。** 上游發行的 `darkreader.js` 是 CRLF，腳本裡的多行字面值是 LF，直接比對永遠對不上；補進去的程式碼也會混行尾。新增一層轉換，套用於全部的搜尋與插入字串。上一版的修補未受影響（錨點是單行字串），但下次升級 vendor 時會踩到。

## 2026.08.10

修正與效能。無新功能，設定格式不變，升級不需要任何動作。

### 修正

- **本機檔案（`file://`）的逐站設定完全無法使用。** `file:` URL 沒有 hostname，站台鍵值因此是空字串——popup 的模式按鈕看起來可用，點下去卻靜默失效。改用固定鍵值 `file://`，所有本機檔案共用一組設定。popup 另外會偵測「允許存取檔案網址」是否開啟：沒開的話停用逐站控制並指出該去哪裡開，而不是讓使用者存了設定卻不生效。
- **儲存的設定值未經驗證就被套用。** 頂層框架直接讀 `chrome.storage` 的那條路徑只補預設值、不驗證範圍與型別（子框架經由 background 反而有驗證，兩條路徑行為不一致）。storage 裡若有非法值，濾鏡模式會產生 `brightness(NaN%)` 這類無效的 filter declaration，瀏覽器整條丟掉——表現成「開了濾鏡完全沒變化」，而且不會有任何錯誤訊息。兩處現在共用同一套逐欄位正規化規則。
- **非法數值會落回 0 而不是預設值。** 經過範圍夾取後，亮度會變成 50（最暗）。使用者只會看到畫面莫名變暗，比直接用預設值難診斷得多。現在各欄位分別落回自己的預設值。
- **popup 讀取設定失敗時停在「載入中…」。** 看起來像卡住。現在會明講錯誤並停用所有控制項——關鍵是避免在讀不到設定的狀態下寫入而覆蓋既有設定。寫入失敗也會提示；模式切換這類一次性操作失敗後會把畫面拉回 storage 的實際內容，不會停在「看起來已套用」。
- **`DarkReader` 可用性檢查漏了 `isEnabled`。** 該方法在關閉暗色模式的主路徑上被呼叫。

### 效能

- **調整滑桿不再反覆重新注入主世界 proxy。** Dark Reader 有一條「只換色盤」的快速路徑，但它要求前一次呼叫帶過 site fixes；本擴充一直不傳，那條路徑於是一次都走不到——每次滑桿寫入都會重建靜態樣式並派發 `__darkreader__cleanUp`，導致 proxy 自我卸載、再請 background 注入一次。現在改成分階段解鎖：首次啟用與 proxy 就位後的重新分析維持完整流程，之後的純色彩參數變更才走快速路徑。若 proxy 注入或重新分析失敗，自動退回原本的完整重建。

### 權限與相容性

- **移除 `tabs` 權限。** 在已有 `<all_urls>` host permission 的情況下它是多餘的，移除後安裝時少一條「讀取瀏覽記錄」警告。
- **加入 `minimum_chrome_version: 102`。** 本擴充使用的 `chrome.scripting.executeScript({ injectImmediately })` 自 Chrome 102 起才提供，舊版瀏覽器原本會裝得起來但靜默半殘。

### 已知限制（新增）

- **在主世界 proxy 注入之前就被 `adoptedStyleSheets` 採用的樣式表，之後的執行期變更收不到。** 初始顏色會正常轉換，但該樣式表後續的 `replaceSync` 不會反映。成因是 proxy 只登記「注入後才被採用」的樣式表擁有者。此為既有問題，與本次的快速路徑最佳化無關。

## 2026.08.08

首次發布。

### 功能

- **三種模式**：一般（不處理）、濾鏡（整頁 `invert` + `hue-rotate`）、暗色（Dark Reader 引擎重寫配色）
- **逐站記憶**：每個網站可各自設定模式，未設定者套用全域預設
- **畫面調整**：亮度、對比、飽和度、藍光過濾，拖動即時生效，不需重載頁面
- 純 JavaScript，無建置步驟，資料夾可直接載入瀏覽器

### 實作重點

擴充功能環境與 Dark Reader 獨立版的假設有數處衝突，以下是為此做的處理：

- **跨域樣式表由 background 代理**。content script 直接 `fetch` 會被 CORS 擋下，Dark Reader 只能轉換同源樣式，頁面呈現半黑半白。接入點是 `DarkReader.Plugins.fetch` 而非 `setFetchMethod()`——後者只在 Dark Reader 自己的 `chrome.runtime` shim 生效時才會被呼叫，在擴充功能裡不會安裝。
- **主世界 proxy 改由 `chrome.scripting.executeScript({ world: 'MAIN' })` 注入**。Dark Reader 原生的 inline `<script>` 注入會被 CSP 嚴格的網站（Google 系、GitHub、Notion）擋下，導致它看不到 `adoptedStyleSheets` / `insertRule` 造成的樣式變更——症狀是頁面先變暗再跳回白色。`tools/prepare-vendor.mjs` 抽出該段並移除原生注入，詳見 [NOTICE.md](NOTICE.md)。
- **`chrome.runtime.sendMessage` 一律使用 callback 形式**。Dark Reader 會 monkey-patch 它，換成不回傳 Promise 的包裝函式，而 vendor 檔比 content script 先載入。
- **`document_start` 時 `documentElement` 可能尚未存在**。樣式先排隊，由 `MutationObserver` 等根元素出現再注入；否則第一個動作就拋錯，整支 script 靜默死亡。
- **孤兒 content script 會讓樣式改寫中斷**。擴充功能重新載入後，舊 script 的 `chrome.*` 全部失效，而 vendor 的 `tryInvertChromePDF` 在 `createDynamicStyleOverrides` 開頭就呼叫 `chrome.dom`——一拋例外整趟改寫中斷，頁面停在半套樣式。`shieldChromeDom()` 讓該呼叫在失效時回 `null` 而非拋錯。
- **濾鏡模式的「反轉回原色」清單不含 `canvas` 與 `iframe`**。前者是為了讓 Google 試算表這類把編輯區畫在 canvas 上的應用能真正變暗；後者是因為 content script 以 `all_frames` 注入，iframe 內部已自行反轉過一次。

### 已知限制

- Google 試算表的儲存格區域是 `<canvas>`，暗色模式碰不到像素，該站請用濾鏡模式
- 濾鏡模式會讓 `position: fixed` 元素跑位（`html` 上的 `filter` 建立新的 containing block），為整頁反轉的本質限制
- Notion 的 DOM lock 會撤銷 Dark Reader 的屬性異動，目前不影響整體配色
- 已有原生暗色主題的網站仍會被再處理一次，尚未加入自動偵測

完整說明見 [README.md](README.md)。

### 尚未實作

排程（跟隨系統主題／日出日落／自訂時段）、黑白名單管理頁、鍵盤快捷鍵、右鍵選單、設定匯入匯出、原生暗色模式偵測、多語系。
