# Dark Mode

一個 Manifest V3 的 Chrome 擴充功能，為任何網站套用暗色模式。另有**專為飛蚊症患者設計的柔光模式**，見下。

**無建置流程。** 純 JavaScript，資料夾可直接載入瀏覽器。

## 安裝

尚未上架商店，請以未封裝方式載入。**需要 Chrome 102 以上**（或對應版本的 Chromium 系瀏覽器）——主世界腳本注入用到的 API 自該版起才提供。

1. 下載或 clone 本專案
2. 開啟擴充功能管理頁 —— Chrome / Edge 是 `chrome://extensions`，其他 Chromium 系瀏覽器路徑可能不同（例如 Dia 是 `dia://extensions`）
3. 右上角開啟「開發人員模式」
4. 點「載入未封裝項目」，選擇專案資料夾
5. 建議把擴充功能釘選到工具列

不需要 `npm install`，也沒有建置步驟——`vendor/` 裡的檔案已經備妥。`tools/` 下的腳本只在升級 Dark Reader 或調整圖示時才需要跑。

**要為本機檔案（`file://`）套用設定**，還得到該擴充功能的詳細資料頁開啟「允許存取檔案網址」——這是瀏覽器的預設限制，擴充功能無法自行取得。未開啟時 popup 會偵測到並提示。所有本機檔案共用同一組逐站設定。

## 功能

### 四種模式

| 模式 | 說明 |
| --- | --- |
| **一般** | 不做任何處理，維持網站原始外觀 |
| **濾鏡** | 整頁反轉（`invert` + `hue-rotate`），圖片與影片再反轉回來。相容性最廣，暗色模式破版時的退路 |
| **暗色** | 由 Dark Reader 引擎解析頁面 CSS 並重寫配色，圖片維持原色。品質最好，預設模式 |
| **柔光** | **非常適合飛蚊症患者。** 暗色模式的低眩光版本：暖深灰底配柔米灰字，並把圖片、影片、canvas 壓暗，畫面上不留任何白色或亮面。見下 |

模式可**逐站設定**，並會被記住；未個別設定的網站套用「全域預設」。

### 柔光模式

**非常適合飛蚊症患者，也適合任何長時間盯螢幕的人。**

飛蚊是玻璃體混濁投影在視網膜上，**背景越亮、越均勻，投影的對比就越明顯** —— 這正是白底文件、白底截圖最容易讓飛蚊浮現的原因。因此要壓的不只是白底，還有整體亮度與大面積均勻亮面。一般的暗色模式只做到第一項：它重寫 CSS 顏色，卻完全不碰圖片、影片與 canvas，那些恰好是畫面上最大片的均勻亮面。

實測結果（Gmail 頁面內容區的像素）：柔光模式下亮度超過 220 的像素**佔比為 0.00%**，暗色模式是 0.04%、一般模式是 90.82%。也就是說，柔光模式的畫面上實質不存在白色或亮面。

與暗色模式的三個差異：

- **不用純黑配純白。** Dark Reader 預設色盤是背景 `#181a1b` 配文字 `#e8e6e3`，對比接近 15:1；暗環境下瞳孔放大，這種高對比細亮字會產生光暈，飛蚊飄過文字區時反而更干擾。柔光改成 `#1c1712` 配 `#c9c2b6`，對比約 10:1。背景要同時比預設**更暖且更暗**（亮度 23.7 對 25.6，暖度 +10 對 −3）—— 只推暖不壓暗的話，背景變亮會把文字變暗的效果整個抵銷掉，背景佔畫面四成以上的像素，權重最大。
- **壓暗媒體元素。** Dark Reader 的 dynamic theme 只改寫 CSS 顏色，不碰 `<img>` / `<video>` / `<canvas>` —— 白底截圖、文件插圖、白邊頭像維持原亮度，這是「開了暗色還是刺眼」的主因。柔光模式對這三種元素套 `brightness(0.8) contrast(0.95)`，滑鼠移上去時恢復原亮度以便查看細節。
- **亮度與暖色的基準偏移。** 亮度為滑桿值的 0.9 倍，藍光過濾至少 20。這是疊在滑桿之上的偏移而非取代，所以同樣的滑桿數值在柔光模式下會比暗色模式暗一些、暖一些。

壓暗清單刻意只有三種元素：`iframe` 內部已由 `all_frames` 注入的 content script 自行壓暗（父層再壓會變成 0.64）、`picture` 是 `img` 的外層容器（兩個都選會疊兩次）、inline `svg` 多用 `currentColor` 已隨文字處理、`embed` / `object` 的 PDF 已被 vendor 的 `tryInvertChromePDF` 反轉成深色、CSS `background-image` 本來就在 Dark Reader 的處理範圍內。

**字級不由本擴充功能處理。** 注入 `font-size` 覆寫會撐破網站排版（固定高度容器會裁字）。要放大請用瀏覽器內建的「設定 → 外觀 → 自訂字型 → 最小字型大小」，或頁面縮放。

#### 搭配使用的建議

- **試算表這類 canvas 應用，在柔光模式下勾選「反轉表格內容」。** 壓暗改不了顏色，只能把白底降成淺灰（實測平均亮度 161.4，仍有 45% 的像素亮度超過 180）；反轉才會真正變暗（34.1）。這是**逐站**開關，只影響你打開它的網站，其餘網站的 canvas 維持壓暗。見下方「反轉表格內容」。
- **帶語意的顏色（條件式格式、分類色塊）在柔光模式下讀得出來，濾鏡模式會把它整個顛倒。** 兩個模式都保留色相（實測色相位移都在 1° 以內），差別在明度。濾鏡是整頁 `invert`，明度高低**完全反轉**——在試算表上取六個點，由亮到暗的排序在一般模式是 `空白格 > A > E > D > C > B`，濾鏡模式變成 `C > B > D > A > E > 空白格`，剛好整個倒過來：原本最淡的標記色成了畫面上最深的色塊，空白格反而最暗，淡色提示讀起來像強調。柔光模式的排序與一般模式**完全一致**，只是整體壓縮（最亮的 83% → 63%，最暗的 28% → 23%）。用顏色做分類或條件式格式的表格，這個差別比背景暗不暗更關鍵。
- **螢幕亮度與環境光不在本擴充功能的範圍內。** 讓螢幕不要比周遭環境亮太多，效果通常比任何軟體調整都直接。

#### 反轉表格內容（canvas）

柔光模式選中時，popup 會多出一個逐站的核取方塊。勾選後該站台的 `<canvas>` 改走**反轉**而不是壓暗：

```css
/* 未勾選 */ canvas { filter: brightness(0.8) contrast(0.95) }
/* 勾選後 */ canvas { filter: invert(1) hue-rotate(180deg) brightness(90%) … sepia(20%) }
```

反轉鏈與濾鏡模式相同（`hue-rotate` 讓色相維持不變，只翻明度），另外疊上柔光的亮度與暖色偏移，讓那塊畫布與頁面其餘部分調性一致。**與整頁套用濾鏡模式的差別**：選單、工具列、分頁標籤仍然由 Dark Reader 做語意化重新配色，而不是被粗暴反轉；`filter` 只落在 `canvas` 上，也不會像濾鏡模式那樣在 `html` 建立 containing block 而讓 `position: fixed` 元素跑位。

代價與濾鏡模式相同：**畫布內的明度階層會顛倒**，帶語意的色塊會失去原本的深淺關係。這正是它做成逐站開關而非全域設定的原因——只在需要「真正變暗」勝過「保留配色」的網站上打開。

只有逐站設定，沒有全域開關：需要它的是把整個編輯區畫在 canvas 上的應用，對其餘網站的 canvas（圖表、地圖、遊戲、繪圖工具）反轉只會很怪。

#### 鍵盤快捷鍵

`Alt+Shift+D`（macOS 是 `⌥⇧D`）在**柔光與濾鏡之間對切目前網站**。這兩個是實務上真正會來回切的一組，刻意不循環四個模式——一般與暗色在這個情境下只是路過。

按鍵可在 `chrome://extensions/shortcuts` 改，也可以在那裡加綁其他指令。`chrome://` 這類注入不了的頁面按了不會有反應（拿不到站台鍵值）。

#### 想再調整的話

兩組常數都在 `src/settings.js`，`src/content.js` 有等價的鏡像（兩處需一併改）：

| 常數 | 目前值 | 作用 |
| --- | --- | --- |
| `SOFT_PROFILE.background` / `.text` | `#1c1712` / `#c9c2b6` | 柔光色盤 |
| `SOFT_PROFILE.brightnessScale` / `.sepiaFloor` | `0.9` / `20` | 疊在滑桿上的偏移 |
| `MEDIA_DIM`（僅 `content.js`） | `brightness 0.8` / `contrast 0.95` | 媒體壓暗強度 |

**尚未決定的一項：canvas 是否要與 `img` / `video` 分開設定更重的壓暗。** 目前三者共用 `MEDIA_DIM`。把 canvas 單獨拉到 `brightness(0.55)` 可以讓試算表的 `#ffffff` 壓到約 `#8a8a8a`，仍是灰底但刺眼感再降一階，代價是照片與影片若沿用同一組會變得太暗（所以必須拆成兩組）。先以現行設定實際使用一段時間再回頭判斷。

### 畫面調整

亮度、對比、飽和度、藍光過濾四項，拖動即時生效，不需重新載入頁面。調整為全域套用，所有網站共用。

飽和度的範圍是 0–100（100 為原色，0 為全灰階）而非 0–150 —— Dark Reader 引擎只能降飽和、無法增豔，若開放到 150 會出現滑桿拉過 100 卻沒有任何反應的情況。

## 架構

```
manifest.json                MV3；<all_urls> + document_start + all_frames
vendor/
  darkreader.js              Dark Reader v4.9.128 UMD 單檔（MIT，已修補，見下）
  darkreader-proxy.js        自動產生：抽出的 injectProxy，注入頁面主世界用
tools/
  prepare-vendor.mjs         產生上面那支並修補 darkreader.js，升級 vendor 後重跑
src/
  settings.js                設定 schema 與讀寫（ES module，background + popup 共用）
  background.js              Service worker：預設值、跨域資源代理、主世界注入、子框架設定查詢
  content.js                 注入引擎：驅動 Dark Reader 或濾鏡樣式
  popup/                     控制面板
icons/                       由 scripts 產生的 PNG（見下方「重新產生圖示」）
```

幾個值得知道的設計取捨：

- **跨域資源必須由 background 代理。** content script 直接 `fetch` 別的網域的樣式表會被 CORS 擋下，Dark Reader 只能轉換同源樣式，頁面會呈現半黑半白。background 有 `<all_urls>` 權限不受此限。
- **接入點是 `DarkReader.Plugins.fetch`，不是 `DarkReader.setFetchMethod()`。** Dark Reader 獨立版原本是設計給一般網頁用的，在擴充功能環境下有兩個陷阱：
  1. 它偵測到 `chrome.runtime` 存在時，會 **monkey-patch `chrome.runtime.sendMessage`**，換成一個不回傳 Promise 的包裝函式（`vendor/darkreader.js` 約 287 行）。由於 vendor 檔比 `content.js` 先載入，`await chrome.runtime.sendMessage(...)` 只會拿到 `undefined`。`content.js` 因此一律使用 callback 形式再自行包成 Promise。
  2. `setFetchMethod()` 設定的函式只有在它自己的 `chrome.runtime` shim 生效時才會被呼叫 —— 而在擴充功能裡 shim 不會安裝，所以那條路徑不可靠。它的 `bgFetch()` 會**最先**檢查 `DarkReader.Plugins.fetch`，那才是穩定的接入點。該介面收 `{ url, responseType, mimeType, origin }`，回傳最終值（`data-url` 時回 data URL 字串，否則回原始文字），而非 `Response` 物件。
- **主世界 proxy 改由 `chrome.scripting` 注入，vendor 的原生注入已移除。** Dark Reader 需要一段跑在頁面主世界的 script 來攔截 `CSSStyleSheet` 相關 API，才看得見頁面用 `adoptedStyleSheets` / `insertRule` 做的程式化樣式變更。獨立版原本是把它字串化成 inline `<script>` 塞進頁面，CSP 嚴格的網站（Google 系、GitHub、Notion…）會擋下來——症狀是**先變暗又跳回白**：初始靜態 CSS 改寫成功，之後應用程式裝上自己的樣式時 Dark Reader 完全無感，而且每次都在擴充功能的錯誤清單留一筆。
  `tools/prepare-vendor.mjs` 負責這件事（另外還修一個上游 bug，見下一條）：把 `injectProxy` 抽成 `vendor/darkreader-proxy.js`，並就地移除 `vendor/darkreader.js` 裡那段原生 inline 注入（保留緊鄰其前的 `__darkreader__cleanUp` 派發，那是我們的觸發訊號）。改由 background 用 `chrome.scripting.executeScript({ world: 'MAIN' })` 注入，不受頁面 CSP 管轄。三個細節值得記住：
  1. **`__darkreader__cleanUp` 有兩個來源**：`createStaticStyleOverrides`（準備重建，要補）與 `removeProxy`（正在離開暗色／柔光模式，不能補）。靠 `content.js` 的 `currentMode` 區分，因此該變數必須在呼叫 `disable()` **之前**更新。
  2. **`content.js` 仍保留 `__darkreader__inlineScriptsAllowed` 的偵測**。目前原生注入已移除，該事件只會由我們注入的 proxy 派發；但萬一日後換上未修補的 vendor，原生注入會復活，這個訊號能避免同一頁被 patch 兩次。
  3. **proxy 就位後要重跑一次分析。** 注入是非同步的，必然比 Dark Reader 的第一次分析晚到。頁面若在 `enable()` 之前就已用 `adoptedStyleSheets` 裝好樣式，那次分析會漏掉它們——只改到背景、改不到文字，看起來是一片深底深字。補注入既有分頁時最容易發生（`content.js` 在頁面完全建好之後才跑，Notion 實測如此）。`content.js` 的 `reanalyzeWithProxy` 在 proxy 落地後重跑 `enable()`，每輪暗色模式**只做一次**，否則會變成 `enable → cleanUp → 注入 → enable` 的無窮迴圈。
  4. **代價**：CSP 寬鬆的網站上，proxy 從「同步插入」變成「非同步注入」，會晚幾毫秒到位。Dark Reader 對此本來就有 `createRAFSheetWatcher` 輪詢備援，最差退回原本的行為。

  **要確認補注入有沒有成功**，在頁面 console 執行 `window.__darkModeExtProxyInjected`（要選主世界，而且是**頂層 frame**——每個 iframe 的 `window` 各有一份計數）。有值即為本擴充功能注入的。不要改用「`CSSStyleSheet.prototype.insertRule` 是不是原生函式」來判斷——同類的暗色模式擴充功能會 patch 同一批 API，分辨不出是誰做的。

  這個值是**累計注入次數**，同時也是驗證滑桿沒有觸發重複注入的依據。它跨模式循環持續累加，所以要看增量而不是絕對值：記下當前值 `N`，完整進入一次暗色模式後應為 `N + 2` —— 第一次完整分析與 proxy 就位後的重新分析，各會觸發一次 proxy 注入。拖動滑桿期間**增量應為 0**，離開暗色模式再進入則再 `+2`。

- **vendor 的 `undefinedGroups` 競態也一併修掉。** Dark Reader 的 `recordUndefinedElement()` 會為每個尚未定義的 custom element tag 掛一個 `customElements.whenDefined(tag).then(...)`，回呼裡直接 `Array.from(undefinedGroups.get(tag))`。但關閉時的 `unsubscribeFromDefineCustomElements()` 會 `undefinedGroups.clear()`，那些掛著的 promise 卻沒有任何取消機制——`disable → enable` 一輪之後（換模式，或 `__darkreader__cleanUp` 觸發的重建），舊 promise 才 resolve：守門用的 `elementsDefinitionCallback` 已被重新設好而放行，group 卻早就沒了，於是 `Array.from(undefined)` 拋出 `TypeError: undefined is not iterable`。custom elements 用得多的網站（GitHub 的 `<relative-time>`、`<details-menu>`…）幾乎每次切換都會踩到，錯誤清單一路累積。
  `prepare-vendor.mjs` 把守門條件補成 `elementsDefinitionCallback && elements`。過期的 promise 直接無視即可——重建時 `collectUndefinedElements(document)` 會把頁面上仍未定義的元素重新收一遍，不會漏掉。
- **安裝／重新載入時會補注入既有分頁。** manifest 宣告的 content script 只套用到「之後才載入」的頁面，所以剛裝完時所有開著的分頁都是死的——開 popup 調整完全沒反應，非得重載頁面。`background.js` 的 `injectIntoExistingTabs` 在 `onInstalled` 補上。注入前必須先探測 `window.__darkModeExtLoaded`：無條件重跑 `vendor/darkreader.js` 會把 `DarkReader` 物件整個換掉（連同掛上去的 `Plugins.fetch`），並二次包裝 `chrome.runtime.sendMessage`。`content.js` 開頭的同名旗標擋不住這件事，因為 vendor 跑在它前面。
- **設定變更不經過 background 廣播。** popup 直接寫 `chrome.storage`，content script 監聽 `chrome.storage.onChanged` 自行套用。
- **主框架直接讀 storage，子框架問 background。** 前者避開 service worker 冷啟動延遲；後者是因為 iframe 讀不到頂層頁面的 hostname，需要 background 從 `sender.tab.url` 告知，這樣 iframe 才會沿用主頁的站台設定。
- **MV3 的 content script 不支援 ES modules**，所以 `content.js` 無法 `import` `settings.js`。六小段邏輯（模式常數、柔光基準、host 正規化、theme 正規化、theme 換算、引擎判定）在兩處重複，修改時需一併更新，檔案內有註記。

## 已知限制

- **孤兒 content script 會把頁面弄成半套樣式（實測 Notion 一片黑，且三種模式都一樣）。** vendor 的 `tryInvertChromePDF` 是 `createDynamicStyleOverrides` 開頭就執行的一步，它直接呼叫 `chrome.dom`；script 一旦變成孤兒，該呼叫拋 `Extension context invalidated`，**整趟樣式改寫當場中斷**，頁面停在半套樣式，而且每次分頁可見度變化就再犯一次。`content.js` 的 `shieldChromeDom()` 把 `openOrClosedShadowRoot` 包一層 try/catch，失效時回 `null` 讓它正常 early return；PDF 檢視器的反轉功能在擴充功能存活期間不受影響。
  搭配的另一半在 `background.js`：`injectIntoExistingTabs` 只在 `details.reason === 'install'` 執行。更新或開發時重新載入的分頁裡還留著孤兒，再塞一份新的進去會讓兩個 Dark Reader 實例互搶（它有 `meta[name="darkreader"]` 多實例偵測），把情況弄得更糟。**遇到這種狀況重載該分頁即可。**
- **會虛擬化內容的應用在樣式整批替換後可能不重繪。** `content.js` 的 `nudgeRepaint()` 在重跑分析後補一次 reflow 加 `resize` 事件。
- **Notion 會主動還原 Dark Reader 的屬性變更。** console 會出現 `NOTION WARNING Reverting mutation of attribute data-darkreader-inline-color`——Notion 對 contenteditable 區域有 DOM lock，會撤銷它不認得的屬性異動。目前觀察不影響整體配色，但若某些元素固執地維持亮色，這是第一嫌疑犯。根治要靠 Dark Reader 的 site fixes（`enable()` 的第二個參數），本專案尚未接。
- **canvas 繪製的內容只有濾鏡模式改得了顏色。** Google 試算表把整個編輯區畫在 `<canvas>` 上，重寫 CSS 的暗色引擎改不到像素——實測暗色模式下格線區的平均亮度只從 216.4 降到 211.7，仍有 32.9% 的純白像素。柔光模式的 canvas 壓暗有幫助（平均亮度降到 161.4，純白像素歸零），但那只是降亮度，白底變成淺灰底而不是深底，仍有 45% 的像素亮度超過 180；濾鏡模式則是 34.1。**要在柔光模式下讓 canvas 真正變暗，用上面的「反轉表格內容」逐站開關**——那是同一條反轉鏈，只是範圍收斂到 `canvas`。因此濾鏡模式的「反轉回原色」清單刻意**不含 `canvas`**——代價是 canvas 繪製的圖表顏色會被反轉（例如黃色扇形變橘褐色），但換得應用介面可讀。若某個網站你寧可保留圖表原色，把 `canvas` 加回 `src/content.js` 的 `injectFilterStyle` 選擇器即可。
- **濾鏡模式的「反轉回原色」清單不含 `iframe`。** content script 以 `all_frames: true` 注入，iframe 內部自己已經反轉過一次，父層再反轉一次會抵銷成原色。
- **濾鏡模式會讓 `position: fixed` 元素跑位。** `html` 上的 `filter` 會建立新的 containing block，固定定位元素改以 `html` 為基準，部分網站的浮動 header 會偏移。這是整頁反轉的本質限制，無法在保留整頁反轉的前提下修掉。
- **重新載入擴充功能後，舊分頁裡的 content script 會變成孤兒**：它還在跑，但持有的 `chrome.*` API 全部失效，任何呼叫都拋 `Extension context invalidated`。`content.js` 的 `isOrphaned()`（判斷依據是 `chrome.runtime?.id` 消失）會讓它安靜退場，不再往錯誤清單丟訊息——`injectIntoExistingTabs` 會補一份新的接手。刻意**不拆掉已套用的樣式**，硬拆會讓頁面突然閃回亮色。
  仍有一則擋不掉：`vendor/darkreader.js` 的 `tryInvertChromePDF` 會直接呼叫 `chrome.dom`，那在 vendor 內部，我們攔不到。重載該分頁即可，且只在開發期反覆 reload 時出現。
- **在主世界 proxy 注入之前就被 `adoptedStyleSheets` 採用的樣式表，之後的執行期變更收不到。** 初始顏色會正常轉換（`reanalyzeWithProxy` 會重走一遍），但該樣式表後續的 `replaceSync` 不會反映。成因在 `vendor/darkreader-proxy.js`：`replaceSync` 的攔截靠 `reportSheetChange()` 通報，而構造出來的 adopted sheet 沒有 `ownerNode`，只能走 `adoptedSheetOwners` 那條——那份登記表只在 `adoptedStyleSheets` 的 setter 被攔截時填入，因此注入前就採用的樣式表永遠不在其中。可能的解法是注入後主動重設一次 `document.adoptedStyleSheets` 觸發登記，尚未驗證副作用。
- **`chrome://`、擴充功能商店等頁面無法注入**，這是瀏覽器層級的限制。popup 在這些頁面會提示並停用站台模式按鈕。移除 `tabs` 權限後，popup 對這類頁面讀不到 URL，因此無法分辨「受保護的頁面」與「未授權存取的本機檔案」——此時的提示會同時涵蓋兩種可能，措辭上不會斷言是哪一種。
- 已有原生暗色主題的網站目前仍會被再處理一次，尚未加入自動偵測。

## 尚未實作

排程（跟隨系統主題／日出日落／自訂時段）、黑白名單管理頁、鍵盤快捷鍵、右鍵選單、設定匯入匯出、原生暗色模式自動偵測、多語系。

## 重新產生圖示

```bash
python3 tools/make-icons.py icons
```

深色圓角方塊加淺色月牙，8× 超取樣做抗鋸齒，無外部相依（只用 `zlib` 手寫 PNG）。一次產出 16/32/48/128 四種尺寸。

## 授權與致謝

本專案採 [MIT License](LICENSE)。

暗色模式的核心轉換引擎為 [Dark Reader](https://github.com/darkreader/darkreader) v4.9.128（MIT License），以 UMD 單檔形式收錄於 `vendor/`。

**`vendor/darkreader.js` 經過兩處修改** —— 移除了它原生的 inline `<script>` proxy 注入（改由本擴充功能透過 `chrome.scripting` 注入主世界），並修正 `recordUndefinedElement()` 中一個會在停用後拋 `TypeError` 的競態。改動的內容、理由與還原方式記於 [NOTICE.md](NOTICE.md)，Dark Reader 的授權原文見 [`vendor/LICENSE-darkreader`](vendor/LICENSE-darkreader)。
