# CLAUDE.md

## 改完之後做到哪為止

**預設只做到 commit & push，外加更新相關文件。不要自己去發版本。**

也就是：改完程式碼 → 同步更新 `README.md`（行為或使用方式有變時）與 `CHANGELOG.md` → commit → push。到此為止。

打 tag 與發 GitHub Release **只在使用者明講要發布時才做**。日常的修正與小功能不需要各自對應一個版本——同一天連續改好幾輪是常態，每輪都發一版只會把 Releases 頁面灌滿。

## 發布流程（僅在被要求發布時）

**「發布」不等於 `git push`。** 這個 repo 用 tag + GitHub Release 標示版本，只推 commit 的話 Releases 頁面看不到新版本。被要求發布時，五個步驟一次做完：

1. **更新 `manifest.json` 的 `version`** —— 格式 `YYYY.M.D`，**不補零**（`2026.8.14`）。Chrome 不接受版號含前導零的擴充功能，補零會直接裝不起來。同一天要再發一次就往後接第四段（`2026.8.14.1`）。
2. **在 `CHANGELOG.md` 最前面加一節** —— 標題 `## YYYY.MM.DD`（這裡**要補零**），首行一句話交代「這一版是什麼性質、設定格式有無變動、升級要不要做什麼」，底下用 `### 功能 / 修正 / 效能 / 工具 / 驗證 / 權限與相容性 / 已知限制（新增）` 分節。
3. **commit 並 push 到 `main`** —— commit 標題用 `發布 YYYY.MM.DD：一句話重點`。
4. **打 tag 並推上去** —— `git tag YYYY.MM.DD <commit> && git push origin YYYY.MM.DD`。tag 是 lightweight（不加 `-a`），名稱**要補零**，與 manifest 的版號寫法不同。
5. **發 GitHub Release** —— `gh release create <tag> --title "YYYY.MM.DD — 一句話重點" --notes-file <檔案>`。內文直接取當版的 CHANGELOG 段落，把 `###` 降成 `##`，結尾補一行指向 CHANGELOG 與 README。

未發布的累積變更，等到下次發布時一起寫進同一節 CHANGELOG 即可。

補發舊版時：`gh release create --target <短 SHA>` 會噴 422，要先 `git tag` 再 push 再建 Release。另外 GitHub 依「建立時間」決定 Latest，補發舊版會把 Latest 搶走，記得 `gh release edit <最新版 tag> --latest` 拉回來。

## 改 `src/` 時最容易踩的一件事

`src/content.js` 與 `src/settings.js` 有**六段重複的邏輯**（模式常數、柔光基準、host 正規化、theme 正規化、theme 換算、引擎判定）。MV3 的 content script 不支援 ES modules，無法 `import`，所以只能兩邊各放一份。

**動到其中任何一段，兩個檔案都要改。** 兩邊不一致不會有任何錯誤訊息——頂層框架直接讀 storage（走 `content.js` 那份），子框架經由 background 查詢（走 `settings.js` 那份），症狀是「iframe 裡的顏色跟主頁不一樣」，極難聯想到成因。兩個檔案內都有註記。

## 其他

- **沒有建置步驟。** 純 JavaScript，`vendor/` 已備妥，不要跑 `npm install`。`tools/` 下的腳本只在升級 Dark Reader 或重做圖示時才需要。
- **升級 `vendor/darkreader.js` 後必須重跑 `tools/prepare-vendor.mjs`。** 它會抽出主世界 proxy 並移除上游的 inline script 注入，那段在 CSP 嚴格的網站會被擋下。細節見 `NOTICE.md`。
