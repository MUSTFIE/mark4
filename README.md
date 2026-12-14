# 記帳本（分拆版）

由單一 HTML 分拆為多檔結構，便於維護。

## 目錄

```
ledger/
├── index.html          # 頁面結構
├── css/
│   └── styles.css      # 全部 UI 樣式
└── js/
    ├── config.js       # 常數、分類、預設匯率、Firebase 設定
    ├── core.js         # 狀態、本機儲存、同步、領域邏輯
    ├── pages.js        # 記帳 / 分析 / 戶口列表渲染
    ├── actions.js      # 新增編輯紀錄、戶口、轉帳、日息、資產、強積金
    ├── export.js       # 匯出 / 匯入 / 清空 / 匯率設定
    └── app.js          # 啟動與事件綁定（最後載入）
```

## 使用方式

用本機伺服器開啟（避免 `file://` 下部分瀏覽器限制）：

```bash
cd ledger
python3 -m http.server 8080
# 瀏覽器開啟 http://localhost:8080
```

或直接用 VS Code Live Server 等工具開啟 `index.html`。

## 載入順序

1. Firebase CDN（app / auth / database）
2. `config.js` → `core.js` → `pages.js` → `actions.js` → `export.js` → `app.js`

請維持上述順序，後者會依賴前者宣告的全域變數與函式。

## 修改建議

| 想改什麼 | 編輯哪個檔 |
|---------|-----------|
| 顏色、間距、深色模式 | `css/styles.css` |
| Firebase 專案、預設分類、匯率 | `js/config.js` |
| 儲存 / 同步邏輯 | `js/core.js` |
| 畫面渲染 | `js/pages.js` |
| 記帳、轉帳、日息行為 | `js/actions.js` |
| CSV / 備份匯出 | `js/export.js` |
| 按鈕事件、初始化 | `js/app.js` |
