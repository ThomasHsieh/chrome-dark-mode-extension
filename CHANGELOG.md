# Changelog

## 2026.08.14.1

柔光模式的 canvas 處理修正與補強。設定格式向後相容，既有設定不受影響。

### 修正

- **柔光模式的壓暗在 canvas 應用上長期形同無效。** 媒體壓暗帶了一條 `img:hover, video:hover, canvas:hover { filter: none }` 的例外，用意是「需要看圖片細節時不必切模式」——對 `img` 合理，對 `canvas` 是錯的。把整個編輯區畫在 canvas 上的應用（Google 試算表、繪圖工具）在使用時滑鼠幾乎永遠停在那塊畫布上，於是壓暗長期處於被取消的狀態，畫面實際回到原始亮度 213，而不是量測截圖時的 161.4。`canvas` 已從 hover 例外中移除，`img` 與 `video` 維持不變。

### 功能

- **新增逐站的「反轉表格內容（canvas）」開關。** 柔光模式選中時 popup 會多出一個核取方塊。壓暗改不了顏色，只能把白底降成淺灰（試算表實測平均亮度 161.4，仍有 45% 的像素亮度超過 180）；勾選後該站台的 `canvas` 改走反轉，才會真正變暗（34.1）。反轉鏈與濾鏡模式相同（`hue-rotate` 讓色相維持不變，只翻明度），另外疊上柔光的亮度與暖色偏移。

  與整頁套用濾鏡模式的差別有兩點：選單、工具列、分頁標籤仍由 Dark Reader 做語意化重新配色而不是被粗暴反轉；`filter` 只落在 `canvas` 上，不會像濾鏡模式那樣在 `html` 建立 containing block 而讓 `position: fixed` 元素跑位。

  代價與濾鏡相同——畫布內的明度階層會顛倒，帶語意的色塊失去原本的深淺關係。因此做成逐站開關而非全域設定：只在「真正變暗」勝過「保留配色」的網站上打開，其餘網站的 canvas（圖表、地圖、遊戲、繪圖工具）維持壓暗。

- **新增鍵盤快捷鍵 `Alt+Shift+D`，在柔光與濾鏡之間對切目前網站。** 這兩個是實務上真正會來回切的一組，刻意不循環四個模式——一般與暗色在這個情境下只是路過。按鍵可在 `chrome://extensions/shortcuts` 改。

### 其他

- **逐站設定現在會逐欄位正規化**，只保留已知欄位，並丟掉沒有任何有效欄位的空殼——那會讓 popup 的「改用全域預設」按鈕在實際上沒有站台設定時仍然出現。
- **popup 移除了字級的提示文字。** 加入 canvas 開關後版面高度會超過 Chrome popup 的 600px 上限而出現捲軸。該說明在 README 仍然保留。

## 2026.08.14

新增一個模式。設定格式不變，既有的逐站設定與滑桿值都會沿用，升級不需要任何動作。

### 功能

- **新增「柔光」模式，非常適合飛蚊症患者，也適合任何長時間盯螢幕的人。** 飛蚊是玻璃體混濁投影在視網膜上，背景越亮、越均勻，投影的對比就越明顯——所以要壓的不只是白底，還有整體亮度與大面積均勻亮面。實測柔光模式下亮度超過 220 的像素佔比為 0.00%（暗色 0.04%、一般 90.82%），畫面上實質不存在白色或亮面。柔光走的仍是 Dark Reader 引擎（主世界 proxy、跨域資源代理、快速更新路徑全部沿用），與暗色模式差在三處：
  - **色盤不用純黑配純白。** Dark Reader 預設是背景 `#181a1b` 配文字 `#e8e6e3`，對比接近 15:1；暗環境下瞳孔放大，這種高對比的細亮字會產生光暈，飛蚊飄過文字區時反而更干擾。柔光改成 `#1c1712` 配 `#c9c2b6`，對比約 10:1。背景刻意同時比預設**更暖且更暗**（亮度 23.7 對 25.6，暖度 R−B 為 +10 對 −3）：只推暖不壓暗的話，背景變亮會把文字變暗的效果抵銷掉，而背景佔畫面四成以上的像素，權重最大。這兩個鍵值都在 vendor 的 `colorAffectingKeys` 清單裡，所以純換色盤仍有資格走快速更新路徑。
  - **壓暗媒體元素。** Dark Reader 的 dynamic theme 只改寫 CSS 顏色，完全不碰 `<img>` / `<video>` / `<canvas>`——白底截圖、文件插圖、白邊頭像因此維持原亮度，而那些恰好是大面積均勻亮面。這是「開了暗色還是刺眼」的主因。柔光對這三種元素套 `brightness(0.8) contrast(0.95)`，hover 時恢復原亮度以便查看細節。清單只有三種元素是刻意的：`iframe` 內層已由 `all_frames` 的 content script 自行壓暗（父層再壓會變成 0.64）、`picture` 是 `img` 的外層容器（會疊兩次）、inline `svg` 已隨文字一起處理、`embed` / `object` 的 PDF 已被 vendor 的 `tryInvertChromePDF` 反轉成深色、CSS `background-image` 本來就在 Dark Reader 的處理範圍內。
  - **亮度與暖色的基準偏移。** 亮度取滑桿值的 0.9 倍，藍光過濾至少 20。這是疊在滑桿之上的偏移而非取代，滑桿仍可在此基準上微調，但同樣的數值在柔光模式下會比暗色模式暗一些、暖一些。popup 的說明有註記這件事。
- **FOUC 遮罩會依模式取色。** 遮罩是在讀到設定之前就先塗上去的，原本一律用 `#181a1b`；模式確定是柔光時改成暖色底，撤掉遮罩的瞬間才不會閃一下色差。只在遮罩還在時換色——設定變更觸發的套用也會走到這條路徑，那時遮罩早就撤掉了，無條件重新注入等於在運作中的頁面上蓋一層純色再撤掉，反而製造出原本要避免的閃爍。

### 驗證

載入後實拍 Gmail 與 Google 試算表，量測同一頁面在暗色與柔光下的像素差異（取頁面內容區，排除瀏覽器介面與 popup）：

- **Gmail。** 背景亮度 27.9 → 25.6（0.918×），全頁平均亮度 35.1 → 31.5（0.897×），最亮像素 253.4 → 199.2。亮度超過 180 的像素由 0.63% 降到 0.02%，超過 220 的由 0.04% 降到 0.00%。背景暖度（R−B）−2 → +8。
- **媒體壓暗。** Gmail 標誌（`<img>`）的最亮像素 209.4 → 165.8，比值 0.792，與設定的 `brightness(0.8)` 一致。
- **Google 試算表——差異最大的案例。** 暗色模式對格線區幾乎無效（平均亮度 216.4 → 211.7，純白像素仍佔 32.9%），因為 Sheets 把整個編輯區畫在 `<canvas>` 上，重寫 CSS 改不到像素。柔光的 canvas 壓暗讓平均亮度降到 161.4（0.762×），**純白與近白像素歸零**，眾數色由 `#ffffff` 變成 `#c1c1c1`。

背景色的選擇正是被這組量測推翻重來的：第一版選 `#1f1d1b`，量出來背景亮度反而上升 7.4%、全頁平均亮度紋風不動（1.003×），文字變暗的效果被背景變亮整個抵銷。改用 `#1c1712` 後才達到上表的結果。

### 修正

- **`documentElement` 尚未存在時，整支 content script 會死在第一行。** `run_at: document_start` 有可能早到根元素都還沒建好，`upsertStyle()` 此時走的是「先排隊、等 `MutationObserver` 看到根元素再補上」那條路徑——但 `pendingStyles` 是宣告在檔案下方的 `const`，而本檔第一個動作 `injectFallback()` 就會用到它，於是踩進 TDZ 拋 `ReferenceError`。更糟的是外層 `try/catch` 的補救動作是 `removeStyle()`，它同樣會碰到 `pendingStyles`，連 `catch` 都再拋一次，錯誤直接逃出整個 IIFE——表現就是「擴充功能像是沒安裝」，而且恰好只發生在 FOUC 防護唯一該生效的那個時刻。宣告移到檔案最上方。此為既有問題，與本次的柔光模式無關。

### 已知限制（新增）

- **柔光模式的壓暗改不了 canvas 的顏色。** `<canvas>` 只是被降亮度，白底變成淺灰底而不是深底。Google 試算表實測：柔光把純白像素清成 0%，但格線區仍有 45% 的像素亮度超過 180，平均亮度 161.4 —— 相較之下濾鏡模式是 34.1。要讓試算表真正變暗，仍須把該站台單獨設成濾鏡模式。
- **字級不由本擴充功能處理。** 注入 `font-size` 覆寫會撐破網站排版（固定高度容器會裁字），改為在 popup 指向瀏覽器內建的「最小字型大小」設定。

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
