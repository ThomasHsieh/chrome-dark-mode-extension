// 注入引擎。以 document_start 在所有框架執行，排在 vendor/darkreader.js 之後，
// 因此可直接使用同一個 isolated world 裡的全域 DarkReader。
//
// 兩個 Dark Reader 獨立版在擴充功能環境下的陷阱（都已在下方處理，改動前請先看）：
//
// 1. 它會 monkey-patch chrome.runtime.sendMessage，換成一個不回傳 Promise 的
//    包裝函式（vendor/darkreader.js 約 287 行）。vendor 檔比本檔先載入，所以
//    `await chrome.runtime.sendMessage(...)` 只會拿到 undefined。本檔一律走
//    callback 形式再自行包成 Promise，見底部的 sendMessage()。
// 2. 跨域資源要走 DarkReader.Plugins.fetch，而不是 DarkReader.setFetchMethod()。
//    前者在 bgFetch 裡被最先檢查，可完全繞開上述 chrome.runtime shim；後者只有在
//    shim 生效時才會被呼叫，在擴充功能裡是不可靠的路徑。
//
// MV3 的 content script 不支援 ES modules，所以這裡無法 import src/settings.js。
// 底下重複了六小段邏輯（模式常數、柔光基準、host 正規化、theme 正規化、
// theme 換算、引擎判定）—— 修改 settings.js 的對應部分時要一併更新這裡。

(() => {
  'use strict';

  // 本檔有兩條注入途徑：manifest 宣告式（新載入的頁面）與 background 的
  // injectIntoExistingTabs（擴充功能剛安裝／重新載入時補既有分頁）。兩者可能撞在
  // 同一個分頁上，重複執行會裝出兩套監聽器。這個旗標掛在 isolated world 的 window
  // 上，頁面看不到。
  if (window.__darkModeExtLoaded) return;
  window.__darkModeExtLoaded = true;

  const STORAGE_KEY = 'settings'; // 需與 settings.js 的 STORAGE_KEY 一致
  const MODES = ['normal', 'filtered', 'dark', 'soft'];
  const FILE_SITE_KEY = 'file://'; // 需與 settings.js 的 FILE_SITE_KEY 一致
  const FALLBACK_STYLE_ID = 'dark-mode-ext-fallback';
  const FILTER_STYLE_ID = 'dark-mode-ext-filter';
  const MEDIA_STYLE_ID = 'dark-mode-ext-media';
  const FALLBACK_BG = '#181a1b';

  /** 需與 settings.js 的 SOFT_PROFILE 一致。 */
  const SOFT_PROFILE = {
    background: '#1c1712',
    text: '#c9c2b6',
    brightnessScale: 0.9,
    sepiaFloor: 20,
  };

  /** 柔光模式壓暗媒體元素的強度。 */
  const MEDIA_DIM = { brightness: 0.8, contrast: 0.95 };

  const FALLBACK_SETTINGS = {
    globalMode: 'dark',
    theme: { brightness: 100, contrast: 100, saturation: 100, sepia: 0 },
    sites: {},
  };

  // 需與 settings.js 的 RANGES 一致。
  const RANGES = {
    brightness: { min: 50, max: 150 },
    contrast: { min: 50, max: 150 },
    saturation: { min: 0, max: 100 },
    sepia: { min: 0, max: 100 },
  };

  const isTopFrame = window === window.top;

  /**
   * 傳給 DarkReader.enable() 的 site fixes。我們沒有任何 fix 要下，內容永遠是空的
   * —— 它存在的唯一理由是解鎖 vendor 的快速更新路徑，見 enableDarkReader()。
   *
   * 空物件與 null 在 vendor 裡的行為完全相同：七個 fixes 使用點不是
   * `fixes && fixes.x` 就是 `Array.isArray(fixes.x) ? … : []`，undefined 一律
   * 落到與 null 相同的分支。升級 vendor 後要重新確認這點。
   */
  const FAST_PATH_FIXES = {};

  let currentMode = null; // 目前實際套用的模式
  let currentTheme = null; // 目前套用的參數，proxy 就位後要用它重跑分析
  let proxyRunning = false; // Dark Reader 的 CSSOM proxy 是否確實在主世界執行中
  let proxyReanalyzed = false; // 本輪暗色模式是否已經重跑過分析（見 ensureProxy）
  let fastThemeUpdatesReady = false; // 純色彩參數變更是否可以走 vendor 的快速路徑
  let orphaned = false; // 擴充功能已被重新載入／停用，本 script 的 chrome.* 已失效

  // 樣式注入的狀態。宣告刻意放在檔案最上方，不能跟著 upsertStyle 一起擺在下面 ——
  // 本檔第一個動作就是 injectFallback()，它在根元素還不存在時會走到 pendingStyles。
  // 那時若宣告還在後面，const 的 TDZ 會讓這行拋 ReferenceError；外層 try/catch 的
  // 補救動作是 removeStyle()，而它同樣會碰到 pendingStyles，於是連 catch 都再拋一次，
  // 錯誤直接逃出整個 IIFE。表現就是「擴充功能像是沒安裝」—— 而且恰好只發生在
  // FOUC 防護唯一該生效的那個時刻。
  const pendingStyles = new Map();
  let rootObserver = null;

  // Dark Reader 獨立版是寫給一般網頁的，在擴充功能環境下它會去 monkey-patch
  // chrome.runtime 的 API（見檔頭）。萬一那段在嚴格模式下拋錯，整個 UMD 會中止，
  // DarkReader 會是一個沒有 enable 的空物件 —— 所以檢查方法而不是只檢查物件存在。
  const darkReaderUsable =
    typeof DarkReader === 'object' &&
    typeof DarkReader?.enable === 'function' &&
    typeof DarkReader?.disable === 'function' &&
    typeof DarkReader?.isEnabled === 'function';

  if (!darkReaderUsable) {
    console.error(
      '[Dark Mode] vendor/darkreader.js 未正確載入，暗色模式將退回濾鏡模式',
      { DarkReader: typeof DarkReader }
    );
  }

  shieldChromeDom();

  // 任何一步爆掉都不能悄悄地什麼都不做 —— 那會表現成「擴充功能像是沒安裝」，
  // 極難診斷。
  try {
    // 先塗黑再說。設定要等一輪非同步才回來，這段期間若不遮住就會白屏閃一下；
    // 判定為 normal 時再撤掉，晚一格畫面遠比白閃可接受。
    injectFallback();

    if (darkReaderUsable) {
      DarkReader.Plugins = { fetch: fetchResource };
      watchProxyLifecycle();
    }

    applyFromStorage();

    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName === 'local' && changes[STORAGE_KEY]) applyFromStorage();
    });
  } catch (error) {
    console.error('[Dark Mode] content script 初始化失敗', error);
    removeStyle(FALLBACK_STYLE_ID);
  }

  async function applyFromStorage() {
    try {
      apply(await resolveConfig());
    } catch (error) {
      // 不確定該套什麼就別擋著頁面。
      removeStyle(FALLBACK_STYLE_ID);
      if (isOrphaned()) return; // 擴充功能剛被重新載入，不是真的故障
      console.warn('[Dark Mode] 無法取得設定', error);
    }
  }

  /**
   * 主框架直接讀 storage（快，不必等 service worker 冷啟動）。
   * 子框架讀不到頂層頁面的 hostname，只能問 background —— 它從 sender.tab.url
   * 知道整個分頁屬於哪個站台，iframe 因此會沿用主頁的設定。
   */
  async function resolveConfig() {
    if (!isTopFrame) {
      const response = await sendMessage({ type: 'get-config' });
      if (!response?.ok) throw new Error(response?.error || '沒有回應');
      return {
        mode: response.mode,
        theme: response.theme,
        invertCanvas: response.invertCanvas === true,
      };
    }
    const data = await chrome.storage.local.get(STORAGE_KEY);
    const settings = normalize(data[STORAGE_KEY]);
    const site = settings.sites[hostFromLocation()];
    const mode = site && MODES.includes(site.mode) ? site.mode : settings.globalMode;
    // 逐站的 canvas 反轉開關。settings.js 的 normalizeSites 會把它正規化成布林，
    // 這裡仍然嚴格比對 true —— storage 有可能是舊格式或被外部寫入過。
    return { mode, theme: settings.theme, invertCanvas: site?.invertCanvas === true };
  }

  /** 需與 settings.js 的 hostFromUrl 一致。 */
  function hostFromLocation() {
    // file: URL 的 hostname 一律是空字串，全部歸在同一個站台鍵值底下。
    if (location.protocol === 'file:') return FILE_SITE_KEY;
    return location.hostname.replace(/^www\./, '');
  }

  /**
   * 需與 settings.js 的 withDefaults 一致。
   *
   * theme 一定要逐欄位正規化，不能只是 spread 預設值：storage 裡若有非法值
   * （非數字、null、超出範圍），濾鏡模式會產生像 brightness(NaN%) 這種無效的
   * filter declaration，瀏覽器會整條丟掉 —— 表現成「開了濾鏡卻完全沒變化」，
   * 而且不會有任何錯誤訊息。Dark Reader 模式同樣不該收到未驗證的值。
   */
  function normalize(stored) {
    const s = stored && typeof stored === 'object' ? stored : {};
    const storedTheme = s.theme && typeof s.theme === 'object' ? s.theme : {};
    const theme = {};
    for (const key of Object.keys(FALLBACK_SETTINGS.theme)) {
      theme[key] = normalizeThemeValue(storedTheme[key], key);
    }
    return {
      globalMode: MODES.includes(s.globalMode) ? s.globalMode : FALLBACK_SETTINGS.globalMode,
      theme,
      sites: s.sites && typeof s.sites === 'object' ? s.sites : {},
    };
  }

  /** 需與 settings.js 的 normalizeThemeValue 一致。 */
  function normalizeThemeValue(value, key) {
    const { min, max } = RANGES[key];
    const raw = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
    const safe =
      typeof raw === 'number' && Number.isFinite(raw) ? raw : FALLBACK_SETTINGS.theme[key];
    return Math.min(max, Math.max(min, safe));
  }

  // --- 套用 -----------------------------------------------------------------

  /** 需與 settings.js 的 usesDarkReader 一致。 */
  function usesDarkReader(mode) {
    return mode === 'dark' || mode === 'soft';
  }

  function apply({ mode, theme, invertCanvas }) {
    // Dark Reader 掛掉時降級成濾鏡，總比整頁維持亮色好。
    const effective = usesDarkReader(mode) && !darkReaderUsable ? 'filtered' : mode;

    // 換模式就重新武裝「proxy 就位後重跑分析」那一次機會。快速路徑的資格也一併
    // 作廢，下一輪必須從完整分析重新走一遍才能再次取得：離開 Dark Reader 的模式會
    // 呼叫 disable()，vendor 的 prevTheme／prevFixes 隨之歸零；暗色與柔光互切雖然
    // 不會呼叫 disable()，但資格作廢後 enableDarkReader() 會改傳 null fixes，
    // vendor 的捷徑守門同樣不成立 —— 換色盤之外還要重掛媒體壓暗，重建比較保險。
    if (effective !== currentMode) {
      proxyReanalyzed = false;
      fastThemeUpdatesReady = false;
    }

    // 必須在呼叫 disable() 之前更新 —— disable 會派發 __darkreader__cleanUp，
    // 底下的監聽器要靠這個值判斷那是「重建」還是「關閉」。
    currentMode = effective;
    currentTheme = theme;

    // 切換模式時務必先拆掉另一套，否則 filter 會疊在 Dark Reader 的改寫之上。
    if (usesDarkReader(effective)) {
      removeStyle(FILTER_STYLE_ID);
      retintFallback(effective);
      enableDarkReader(theme, effective);
      if (effective === 'soft') injectMediaDimStyle(theme, invertCanvas === true);
      else removeStyle(MEDIA_STYLE_ID);
    } else if (effective === 'filtered') {
      disableDarkReader();
      removeStyle(MEDIA_STYLE_ID);
      injectFilterStyle(theme);
    } else {
      disableDarkReader();
      removeStyle(FILTER_STYLE_ID);
      removeStyle(MEDIA_STYLE_ID);
      removeStyle(FALLBACK_STYLE_ID);
      return;
    }
    // 等一個 frame 讓新樣式先落地，再撤掉遮罩，避免中間露出原始白底。
    // 隱藏的分頁不會觸發 rAF（補注入既有分頁時很常見），所以另外掛一個逾時保底 ——
    // 否則遮罩會一直蓋著，等使用者切回該分頁時看到的就是一片黑。
    requestAnimationFrame(() => removeStyle(FALLBACK_STYLE_ID));
    setTimeout(() => removeStyle(FALLBACK_STYLE_ID), 1000);
  }

  /**
   * 純色彩參數變更（四個滑桿）走 vendor 的快速路徑，其餘情況走完整重建。
   *
   * vendor 的 createOrUpdateDynamicThemeInternal 有一條「只換色盤」的捷徑，但它的
   * 守門是 `prevTheme && prevFixes`。我們原本一律不傳 fixes，prevFixes 因此永遠是
   * null，那條捷徑一次都走不到 —— 每次滑桿寫入都會重建靜態樣式、派發
   * __darkreader__cleanUp，於是 proxy 自我卸載、content.js 再請 background 注入
   * 一次。一趟滑桿調整換來反覆的跨行程注入。
   *
   * 傳一個空的 fixes 物件就能解鎖那條捷徑，但**不能一開始就傳**：
   * reanalyzeWithProxy() 用的是「同樣的 theme 再 enable 一次」來強制重新分析 DOM，
   * 若那次也符合捷徑條件就會提早 return，Notion 那類 adoptedStyleSheets 的修正
   * 當場失效。所以資格必須等到重新分析真的跑完才給（fastThemeUpdatesReady）。
   *
   * 暗色與柔光互切雖然也只換色盤，卻不會走捷徑：apply() 一偵測到模式變更就把
   * fastThemeUpdatesReady 歸零，這裡傳 null，vendor 的守門因此不成立 —— 換色盤
   * 之外還要重掛媒體壓暗，走一次完整重建比較保險。
   */
  function enableDarkReader(theme, mode) {
    DarkReader.enable(
      toDarkReaderTheme(theme, mode),
      fastThemeUpdatesReady ? FAST_PATH_FIXES : null
    );
  }

  function disableDarkReader() {
    if (darkReaderUsable && DarkReader.isEnabled()) DarkReader.disable();
  }

  // --- MAIN world proxy 注入 --------------------------------------------------
  //
  // Dark Reader 需要一段跑在頁面主世界的 proxy，用來攔截 CSSStyleSheet 相關 API，
  // 才看得見頁面用 adoptedStyleSheets / insertRule 做的程式化樣式變更。獨立版原本是把
  // 它字串化成 inline <script> 塞進頁面，CSP 嚴格的網站（Google 系、GitHub、Notion…）
  // 會擋下來 —— 症狀就是「先變暗又跳回白」：初始靜態 CSS 改寫成功，之後應用程式裝上
  // 自己的樣式時 Dark Reader 完全無感。
  //
  // tools/prepare-vendor.mjs 已經把 vendor 裡那段原生注入移除，改由 background 用
  // chrome.scripting.executeScript({ world: 'MAIN' }) 注入，該路徑不受頁面 CSP 管轄。
  //
  // 底下仍保留 __darkreader__inlineScriptsAllowed 的偵測：萬一日後換上未修補的 vendor，
  // 原生注入會復活，這個訊號能避免同一頁被 patch 兩次。

  function watchProxyLifecycle() {
    // proxy 一旦真的執行，第一件事就是派發這個事件。它是唯一可靠的「跑起來了沒」訊號。
    document.addEventListener('__darkreader__inlineScriptsAllowed', () => {
      proxyRunning = true;
    });

    document.addEventListener('__darkreader__cleanUp', () => {
      // cleanUp 有兩個來源：createStaticStyleOverrides（準備重建，要補）與
      // removeProxy（正在離開 Dark Reader 的模式，不能補）。用 currentMode 區分。
      if (!usesDarkReader(currentMode)) return;
      proxyRunning = false;
      // 排到下一個 task 再檢查：未修補的 vendor 會在派發 cleanUp 之後「同步」插入
      // 自己的 inline proxy，讓那條路徑有機會先表態，我們才不會重複注入。
      setTimeout(ensureProxy, 0);
    });
  }

  function ensureProxy() {
    if (!usesDarkReader(currentMode) || proxyRunning || isOrphaned()) return;
    sendMessage({ type: 'inject-proxy' })
      .then(reanalyzeWithProxy)
      .catch((error) => {
        // 擴充功能剛被重新載入不算故障，安靜退場即可 —— 見 isOrphaned()。
        if (isOrphaned()) return;
        console.warn('[Dark Mode] 無法注入 MAIN world proxy', error);
      });
  }

  /**
   * 擴充功能被重新載入或停用後，已經注入頁面的 content script 會變成孤兒：它還在跑，
   * 但持有的 chrome.* API 全部失效，任何呼叫都拋 "Extension context invalidated"。
   *
   * 孤兒注定失敗，不該每次都往擴充功能的錯誤清單丟一筆 —— 那看起來像故障，實際上
   * background 會補注入一份新的 content script 接手（見 injectIntoExistingTabs）。
   *
   * 刻意不拆掉已經套用的樣式：硬拆會讓頁面突然閃回亮色，比留著更糟。
   */
  function isOrphaned() {
    if (!orphaned && !chrome.runtime?.id) orphaned = true;
    return orphaned;
  }

  /**
   * 讓 chrome.dom.openOrClosedShadowRoot 在擴充功能失效後回 null 而不是拋例外。
   *
   * vendor 的 tryInvertChromePDF 直接呼叫它，而那是 createDynamicStyleOverrides
   * 開頭就執行的一步。一旦本 script 變成孤兒（擴充功能被重新載入／更新），這個呼叫
   * 會拋 "Extension context invalidated"，整趟樣式改寫當場中斷，頁面就停在半套樣式
   * —— 實測 Notion 會變成一片黑，而且每次分頁可見度變化就再犯一次，錯誤清單瞬間灌爆。
   *
   * 回 null 時 tryInvertChromePDF 會正常 early return，後續流程照走。這個 shim 不影響
   * 擴充功能存活期間的行為，Chrome 內建 PDF 檢視器的反轉功能維持正常。
   */
  function shieldChromeDom() {
    const dom = chrome.dom;
    if (typeof dom?.openOrClosedShadowRoot !== 'function') return;
    const original = dom.openOrClosedShadowRoot;
    dom.openOrClosedShadowRoot = (...args) => {
      try {
        return original.apply(dom, args);
      } catch {
        return null; // 擴充功能已失效
      }
    };
  }

  /**
   * proxy 必然比 Dark Reader 的第一次分析晚到位（注入是非同步的）。頁面若在
   * enable() 之前就已經用 adoptedStyleSheets 裝好樣式，那次分析會漏掉它們 ——
   * 只改到背景、改不到文字，看起來就是一片深底深字。補注入既有分頁時特別容易發生，
   * 因為 content.js 是在頁面完全建好之後才跑的（Notion 實測如此）。
   *
   * 這裡在 proxy 就位後重跑一次分析。每輪暗色模式只做一次，否則會變成
   * enable → cleanUp → 注入 → enable 的無窮迴圈。
   *
   * 這次刻意傳 FAST_PATH_FIXES：前一次 enable() 傳的是 null，vendor 的 prevFixes
   * 因此還是 null，捷徑的守門不會成立，所以這次仍然是完整分析 —— 傳空物件的作用
   * 是把 prevFixes 初始化好，讓「之後」的純色彩參數變更才有資格走捷徑。
   * 見 enableDarkReader() 的說明。
   */
  function reanalyzeWithProxy() {
    if (proxyReanalyzed || !usesDarkReader(currentMode) || !currentTheme) return;
    proxyReanalyzed = true;
    try {
      DarkReader.enable(toDarkReaderTheme(currentTheme, currentMode), FAST_PATH_FIXES);
    } catch (error) {
      // 重新分析沒跑成，vendor 的 prevFixes 狀態不可信 —— 不給快速路徑資格，
      // 後續滑桿更新照舊走完整重建（也就是這項最佳化之前的行為）。
      console.warn('[Dark Mode] proxy 就位後的重新分析失敗', error);
      return;
    }
    fastThemeUpdatesReady = true;
    nudgeRepaint();
  }

  /**
   * 補注入既有分頁時，頁面早已完成排版。Dark Reader 換掉整批樣式後，會虛擬化內容的
   * 應用（Notion 實測）不見得會重新計算可視範圍，畫面就停在一片空白 —— 顏色其實都
   * 算對了，只是沒畫出來。開 DevTools 會恢復，因為那改變了視窗尺寸逼出 reflow。
   *
   * 這裡補上同樣的推力：先讀取 offsetHeight 強制 reflow，再送一個 resize 事件讓
   * 那類應用重新計算。resize 是應用本來就會處理的事件，風險低。
   */
  function nudgeRepaint() {
    void document.documentElement.offsetHeight;
    window.dispatchEvent(new Event('resize'));
  }

  /** 本擴充的參數語彙 → Dark Reader theme。需與 settings.js 的同名函式一致。 */
  function toDarkReaderTheme(theme, mode = 'dark') {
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
      darkSchemeBackgroundColor: SOFT_PROFILE.background,
      darkSchemeTextColor: SOFT_PROFILE.text,
    };
  }

  // --- 柔光模式的媒體壓暗 -----------------------------------------------------

  /**
   * Dark Reader 的 dynamic theme 只改寫 CSS 顏色，完全不碰 <img> / <video> /
   * <canvas> —— 白底截圖、文件插圖、白邊頭像因此維持原亮度。這是「開了暗色還是
   * 刺眼」的主因，而那些恰好是大面積均勻亮面，飛蚊在這種背景上最明顯。
   *
   * 選擇器刻意只有這三種。其餘看似該收進來的元素都有各自的理由排除：
   * - iframe：content script 以 all_frames 注入，內層已自行壓暗一次，父層再壓
   *   一次會變成 0.64。與濾鏡模式排除 iframe 同理。
   * - picture：它是 img 的外層容器，兩個都選會對同一張圖疊兩次 filter。
   * - svg：inline SVG 多半用 currentColor 上色，Dark Reader 已連同文字一起處理，
   *   再壓一次只會讓圖示變糊。
   * - embed / object：vendor 的 tryInvertChromePDF 已經對 [type="application/pdf"]
   *   下了 invert(1) contrast(0.9)，PDF 這時本來就是深色的，再壓會過暗。
   * - CSS background-image：Dark Reader 本來就會抓下來改寫（跨域資源代理存在的
   *   理由），重複處理同樣會過暗。
   *
   * hover 時恢復原亮度，需要看圖片細節時不必特地切模式 —— 但**只給 img 與 video**。
   * canvas 刻意排除在這條例外之外：把編輯區畫在 canvas 上的應用（Google 試算表、
   * 繪圖工具）在使用時滑鼠幾乎永遠停在那塊畫布上，給了 hover 例外等於壓暗長期
   * 處於被取消的狀態，畫面實際上回到原始亮度。那正是這個模式最該壓住的大面積亮面。
   *
   * invertCanvas 為真時，canvas 改走反轉而不是壓暗（逐站設定，見 settings.js 的
   * invertCanvasForHost）。壓暗改不了顏色，只能把白底降成淺灰；反轉才會真正變暗。
   * 反轉沿用濾鏡模式的 invert + hue-rotate（後者讓色相維持不變，只翻明度），
   * 並疊上柔光的亮度與暖色偏移，讓那塊畫布與頁面其餘部分的調性一致。
   */
  function injectMediaDimStyle(theme, invertCanvas) {
    const dim = `brightness(${MEDIA_DIM.brightness}) contrast(${MEDIA_DIM.contrast})`;
    const canvasRule = invertCanvas
      ? `canvas {\n  filter: ${softInvertFilter(theme)} !important;\n}`
      : '';
    const css = `
img, video${invertCanvas ? '' : ', canvas'} {
  filter: ${dim} !important;
}
img:hover, video:hover {
  filter: none !important;
}
${canvasRule}
`;
    upsertStyle(MEDIA_STYLE_ID, css);
  }

  /** 濾鏡模式的反轉鏈，但套用柔光的亮度與藍光過濾偏移。 */
  function softInvertFilter(theme) {
    const brightness = normalizeThemeValue(
      Math.round(normalizeThemeValue(theme.brightness, 'brightness') * SOFT_PROFILE.brightnessScale),
      'brightness'
    );
    const sepia = Math.max(normalizeThemeValue(theme.sepia, 'sepia'), SOFT_PROFILE.sepiaFloor);
    return [
      'invert(1)',
      'hue-rotate(180deg)',
      `brightness(${brightness}%)`,
      `contrast(${normalizeThemeValue(theme.contrast, 'contrast')}%)`,
      `saturate(${normalizeThemeValue(theme.saturation, 'saturation')}%)`,
      `sepia(${sepia}%)`,
    ].join(' ');
  }

  // --- Filtered 模式 --------------------------------------------------------

  /**
   * 整頁反轉，再把圖片與影片反轉回原色。
   * 已知限制：html 上的 filter 會建立新的 containing block，position: fixed 的
   * 元素會改以 html 為定位基準，部分網站的浮動 header 會跑位。這是本模式的本質
   * 限制，無法在不放棄整頁反轉的前提下修掉。
   *
   * 「反轉回去」的清單刻意排除三種元素：
   * - svg：inline SVG 多半用 currentColor 上色，應該跟著文字一起反轉。
   * - canvas：Google 試算表、Docs 這類應用把整個編輯區畫在 canvas 上，反轉回去
   *   會讓主要內容區維持亮色，等於白做。代價是 canvas 繪製的圖表顏色會被反轉，
   *   但濾鏡模式本來就是「整頁強制反轉」的粗暴手段，讓應用介面可讀優先。
   * - iframe：content script 以 all_frames 注入，iframe 內部自己已經反轉過一次，
   *   父層再反轉一次會抵銷成原色。
   */
  function injectFilterStyle({ brightness, contrast, saturation, sepia }) {
    const chain = [
      'invert(1)',
      'hue-rotate(180deg)',
      `brightness(${brightness}%)`,
      `contrast(${contrast}%)`,
      `saturate(${saturation}%)`,
      `sepia(${sepia}%)`,
    ].join(' ');

    const css = `
html {
  filter: ${chain} !important;
  background-color: #ffffff !important;
}
img, picture, video, embed, object,
[style*="background-image"] {
  filter: invert(1) hue-rotate(180deg) !important;
}
`;
    upsertStyle(FILTER_STYLE_ID, css);
  }

  // --- FOUC 遮罩 ------------------------------------------------------------

  function injectFallback(mode) {
    const background = mode === 'soft' ? SOFT_PROFILE.background : FALLBACK_BG;
    upsertStyle(
      FALLBACK_STYLE_ID,
      `html, body { background-color: ${background} !important; }`
    );
  }

  /**
   * 遮罩是在知道模式之前就先塗上去的，用的是中性深灰。等模式確定是柔光時把它換成
   * 暖色底，撤掉遮罩的瞬間才不會閃一下色差。
   *
   * 只在遮罩「還在」時才換色。設定變更（拖滑桿、切模式）觸發的 apply() 也會走到
   * 這裡，那時遮罩早就撤掉了 —— 無條件重新注入等於在運作中的頁面上蓋一層純色再
   * 撤掉，反而製造出原本要避免的閃爍。
   */
  function retintFallback(mode) {
    if (!document.getElementById(FALLBACK_STYLE_ID)) return;
    injectFallback(mode);
  }

  // --- 樣式注入 -------------------------------------------------------------
  //
  // run_at: document_start 有可能早到連 document.documentElement 都還不存在，
  // 此時 appendChild 會拋 TypeError。這支 script 的第一個動作就是注入遮罩，
  // 一旦在這裡爆掉，後面全部不會執行，表現出來就是「擴充功能像是沒安裝」。
  // 因此先把樣式排隊，等根元素出現再補上。用到的 pendingStyles / rootObserver
  // 宣告在檔案最上方，理由見該處註解。

  function upsertStyle(id, css) {
    const root = document.head || document.documentElement;
    if (!root) {
      pendingStyles.set(id, css);
      watchForRoot();
      return;
    }
    let element = document.getElementById(id);
    if (!element) {
      element = document.createElement('style');
      element.id = id;
      root.appendChild(element);
    }
    if (element.textContent !== css) element.textContent = css;
  }

  function removeStyle(id) {
    pendingStyles.delete(id);
    document.getElementById(id)?.remove();
  }

  function watchForRoot() {
    if (rootObserver) return;
    rootObserver = new MutationObserver(() => {
      if (!document.documentElement) return;
      rootObserver.disconnect();
      rootObserver = null;
      const queued = [...pendingStyles];
      pendingStyles.clear();
      for (const [id, css] of queued) upsertStyle(id, css);
    });
    rootObserver.observe(document, { childList: true });
  }

  // --- 跨域資源代理 ---------------------------------------------------------

  /**
   * Dark Reader 需要讀取其他網域的樣式表與背景圖，但 content script 受 CORS 限制，
   * 直接 fetch 會失敗（頁面會只黑一半）。改由 background 代取。
   *
   * 這是 DarkReader.Plugins.fetch 的介面：收到 { url, responseType, mimeType,
   * origin }，回傳「最終值」—— responseType 為 'data-url' 時回 data URL 字串，
   * 否則回原始文字。不是回傳 Response 物件。
   */
  async function fetchResource(request) {
    // data: 與 blob: 只在本頁的 context 有效（blob: 在 service worker 取不到），
    // 直接原地處理。
    if (/^(data|blob):/i.test(request.url)) {
      const response = await fetch(request.url);
      return request.responseType === 'data-url'
        ? blobToDataURL(await response.blob())
        : response.text();
    }

    const response = await sendMessage({ type: 'fetch-resource', ...request });
    if (!response?.ok) {
      throw new Error(`無法取得 ${request.url}：${response?.error || '未知錯誤'}`);
    }
    return response.data;
  }

  function blobToDataURL(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }

  /**
   * Dark Reader 把 chrome.runtime.sendMessage 換成了不回傳 Promise 的包裝函式
   * （見檔頭第 1 點），但它會原樣轉傳所有參數，所以 callback 形式仍然可用。
   */
  function sendMessage(message) {
    // 先擋下來，讓所有呼叫端拿到一致且看得懂的錯誤，而不是 chrome 拋出的
    // "Extension context invalidated"。
    if (isOrphaned()) {
      return Promise.reject(new Error('擴充功能已重新載入，此頁的舊 content script 已失效'));
    }
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage(message, (response) => {
        const error = chrome.runtime.lastError;
        if (error) reject(new Error(error.message));
        else resolve(response);
      });
    });
  }
})();
