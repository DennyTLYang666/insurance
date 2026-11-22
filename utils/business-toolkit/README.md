# Business Toolkit

保險、不動產、金融、貸款與稅務整合工具平台。此版本為可直接部署至 GitHub Pages 的靜態網站。

## 快速部署 GitHub Pages

1. 建立一個 GitHub Repository，例如 `business-toolkit`。
2. 將本資料夾內所有檔案上傳至 Repository 根目錄（不要只上傳 ZIP）。
3. 進入 Repository 的 **Settings → Pages**。
4. 在 **Build and deployment** 選擇 `Deploy from a branch`。
5. Branch 選 `main`，資料夾選 `/ (root)`，按 Save。
6. 等待 GitHub Actions 部署完成，網站網址通常為：`https://你的帳號.github.io/business-toolkit/`。

也可以使用 GitHub Desktop：將檔案放進 Repository 資料夾後 Commit、Push 即可。

## 檔案

- `index.html`：網站入口及頁面結構
- `styles.css`：響應式介面樣式
- `app.js`：工具清單、計算公式、資料保存、匯出功能
- `.nojekyll`：避免 GitHub Pages 對靜態資源套用 Jekyll 處理

## 目前包含的工具

- 金融：單利／複利、定期定額、IRR（簡化年度現金流）、通膨、匯率
- 貸款：房貸本息平均、房貸本金平均、貸款方案比較
- 不動產：坪數換算、單價／公設比、購屋資金、租金投報率
- 保險：家庭保障缺口、保單年度現金流（簡化情境）
- 稅務：交易稅額情境、贈與稅情境（使用者自行輸入稅率）

## 輸出及保存

- PDF：使用瀏覽器列印，選擇「另存為 PDF」。
- PNG：產生摘要圖卡。
- Excel：透過 CDN 載入 SheetJS；若載入失敗可使用 CSV。
- CSV：內建匯出。
- 試算紀錄及輸入草稿：儲存在目前瀏覽器的 localStorage。

## 重要限制

此初版尚未串接雲端帳號、跨裝置同步、即時匯率、實價登錄或官方稅務 API。資料目前只保存在使用者目前的瀏覽器。稅務工具是自行輸入稅率的情境試算，不是正式稅額計算器；IRR／保單現金流目前採簡化年度模型。所有結果僅供一般規劃參考，實際結果應依銀行核貸、保險商品正式文件及適用法規確認。
