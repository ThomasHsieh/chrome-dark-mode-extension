# Changelog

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
