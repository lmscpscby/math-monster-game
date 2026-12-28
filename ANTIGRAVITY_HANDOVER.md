# 《無限召喚：數理之王》Antigravity 完整交接與記憶手冊

> **最後更新**：2026-12-28（香港時間 HKT / UTC+8）  
> **基準 Commit**：`ea893b0`（PR #137，`main` 分支）  
> **正式網址**：https://lmscpscby.github.io/math-monster-game/  
> **GitHub 倉庫**：https://github.com/lmscpscby/math-monster-game  

本文件收錄截至 **2026-12-28** 的全部專案架構、設計決策、紅線守則、測試清單、Google Drive 歸檔位置與部署流程，供新接手的主要更新人員及其 Antigravity 直接讀取對接。

---

## 1. 協作角色與基本規則

- **主要更新人員（同事）**：負責日常功能開發、介面調整、素材壓縮整合、開啟與合併 PR、確認 GitHub Pages 部署。
- **Apps Script 擁有者（原擁有者）**：持有 Google OAuth / `CLASPRC_JSON` 權限，負責在 `Deploy Apps Script Bridge` 出現 `invalid_grant (invalid_rapt)` 時更新 GitHub Secret 並重跑部署。
- **語言與時區**：所有回覆使用 **繁體中文（港式親切語氣）**，所有部署與事件時間一律換算為 **香港時間（HKT / UTC+8）**。
- **分支策略**：
  1. 每次開工先 `git fetch origin && git checkout main && git pull --ff-only origin main`。
  2. 從最新 `origin/main` 開新功能分支（例如 `feat/...`、`fix/...`、`docs/...`）。
  3. 通過語法檢查與 **全套 34 支純 Node 測試** 後，推上 GitHub 開 PR → **Squash Merge** 並刪除遠端暫存分支。
- **Google Drive 自動歸檔規則**：
  - 主資料夾：`數理魔法王國`（Folder ID：`1AgPtvcnpJTX7Qp85zzaORERJaN_SHm0J`）
  - 已完成歸檔夾：`已更新`（Folder ID：`1GGdDzcInOrbIRLmf233OnSJptMgrvH1U`）
  - 當某個 Drive 功能資料夾的更新已合併並部署成功後，必須將該資料夾移入 `已更新`。
  - 目前 `已更新` 內已有：`20261227`、`三國`、`排位賽`、`聖誕活動`。

---

## 2. 專案現況與核心架構

目前倉庫總體積（不含 `.git`）：**約 93 MB**（⚠️ 嚴守 GitHub Pages **100 MB** 紅線，盡量控制在 **96 MB** 以下）。

| 路徑 | 用途 | 現況／大小 |
| :--- | :--- | :--- |
| `index.html` | 主站單頁應用（大廳、登入、抽卡、星靈覺醒泉、戰鬥、排位賽、冒險塔、訓練場、知識聖殿、聖誕活動、跨模組 iframe 橋接） | 主體約 17,600+ 行 |
| `main.css` | 主站樣式、大廳地圖座標、響應式與觸控規則 | 已含學校自動完成與 `body.sanguo-open` |
| `hk-primary-schools.js` | 香港教育局官方小學名單（`data.gov.hk` / `SCH_LOC_EDB.json`） | **647 間**小學，零外網依賴 |
| `ranch/` | 《小小休憩區：星靈像素牧場》（iframe：`ranch/index.html?v=4.1`） | **3.2 MB**，174 張 WebP，含 `ranch-bridge.js`（根目錄） |
| `rpg/` | 《黃金荒漠 RPG》（iframe：`rpg/index.html?v=4.5.1`） | **2.7 MB**，全 WebP 資源（怪物維持 Q 版精靈／寶箱怪 Emoji） |
| `sanguo/` | 《三國演武場》＋《雲霄決鬥場》（iframe：`sanguo/index.html?v=2.0&mode=...`） | **3.2 MB**，**嚴格維持 `sanguo/assets/` 共 40 個檔案**（不可隨意增刪） |
| `sheets-bridge-Code.gs` | Google Apps Script 雲端後端（帳號、同步、防刷、排行榜、賽季結算、跨機登入） | 已部署至 **`@29`** |
| `pvp-peer.js` / `pvp-peer.css` | 舊版 1v1 PVP（`#view-pvp`） | **封存保留，切勿刪除** |
| `achievements.js` / `battle-vfx.js` / `study-tools.js` / `honor-roll.js` | 成就、戰鬥特效、教學工具與錯題筆記、榮譽榜 | 獨立模組 |
| `scripts/*-test.js` | 回歸測試腳本（共 35 個，扣除需瀏覽器的 `ipad-usability-test.js` 為 **34 支純 Node 測試**） | 目前 **34/34 通過** |
| `.github/workflows/deploy-apps-script.yml` | 改動 `sheets-bridge-Code.gs` 時自動推送並原地重部署 Web App | 自動觸發 |

---

## 3. 最近已上線的重要功能（PR #133 – #137）

### A. 島嶼大廳新地圖與三國雙入口（PR #136，Commit `7e2c317`）
- 採用新版 `1600×900` 地圖：`assets/bg/lobby-island-map-blank-nolabels.jpg?v=d0a912c6`（`345,676 bytes`）。
- 12 個地標捲軸牌座標已寫入 `main.css` 並視覺校對置中。
- **方案 8A 雙入口分流**：
  - 左上中式城寨（原「幽暗密林」）解鎖為 **「三國演武場」**（`openSanguoArena('campaign')`，30 關主線闖關）。
  - 右上浮空島 **「雲霄決鬥場」** 改開三國自由對決（`openSanguoArena('duel')`，`vs AI` / `2P`）。
  - **「沉沒古城（未開放）」** 維持鎖定；舊版 `#view-pvp` 完整保留封存。

### B. 取消預設學校＋全港小學 Google 式即時搜尋（PR #136，Commit `7e2c317`）
- 移除登入／註冊頁寫死的「梨木樹天主教小學」。
- 新增 `hk-primary-schools.js`（647 間教育局官方小學），輸入首字即時聯想（排序：前綴 → 包含 → 地區），支援上下鍵、Enter、清除鈕及 iPad `44px` 觸控高度。
- **裝置獨立記憶**：`localStorage` 鍵 `mmg_last_school_v1`；新裝置空白，登入一次後自動帶出上次學校並收起為「更換學校」晶片。
- `#hk-school-presets` 必須保留空 `<datalist id="hk-school-presets"></datalist>` 以通過既有測試。

### C. 第二批三國全面併入主站（PR #137，Commit `ea893b0`）
- **15 張主站三國卡**（直接重用 `sanguo/assets/` 圖片與動態 MP4，零重複檔案）：
  - **6 張 SR**（總數值 `514–518`，可抽）：關羽（蜀・格鬥）、諸葛亮（蜀・念力）、司馬懿（魏・念力）、夏侯惇（魏・岩石）、周瑜（吳・火）、孫尚香（吳・草）。
  - **6 張 R**（總數值 `400`，可抽）：劉備（蜀・聖光）、馬超（蜀・雷）、曹操（魏・雷）、郭嘉（魏・水）、孫權（吳・水）、陸遜（吳・火）。
  - **3 張通關限定動態 SSR**（總數值 `556`，**唔入抽池、唔入碎片兌換**）：神‧劉備（蜀・聖光）、神‧曹操（魏・雷）、神‧孫權（吳・水）；通關對應國家第 10 關後自動發入 `currentUser.ownedMonsters`（前雲端 `reconcileSavedProfileDetailed_` 亦會自動補發）。
  - 其餘 17 位武將保留於《三國演武場》敵軍及《雲霄決鬥場》自由試玩。
- **第三抽池《三國英傑傳》（方案 P2）**：
  - 橫幅：`assets/bg/ui-gacha-banner-sanguo-1920.jpg?v=cf1d625c`（`1920×1080`，`218 KB`）。
  - 機率：**6 張 SR 各 1.0%（共 6.0%）＋ 6 張純三國 R 共 94.0%**（唔溝基礎 8 屬性怪獸）；十連必出 1 張三國 SR，保底獨立計算。
  - 重複卡補償統一跟主站：重複 SSR `+10` 萬用碎片、重複 SR `+2` 萬用碎片、重複 R `+5` EXP 包（`DUPLICATE_MONSTER_EXP = 5`）。
- **金幣＆等級統一**：
  - 內嵌模式取消獨立「戰功」，過關／對決直接獎**主站金幣**（單次上限 `300`、每日上限 `600` HKT，雲端 `sanguoState.goldDate`/`goldToday` 防刷合併，課堂示範模式隔離）。
  - 武將統一喺「星靈覺醒泉」（新增「三國英傑」分頁）升級，進入三國自動帶入主站等級。
- **同國陣容鎖定＋方案 6A 臨時援軍**：
  - 《三國演武場》主線限派對應國家已招募名將；若未滿 2 名，開戰自動補上內嵌 SVG 臨時援軍（蜀漢／曹魏／東吳援軍），絕不卡關。
  - 附「前往三國抽卡」與「去覺醒泉升級」快捷按鈕。
- 順帶修復了原本 `handleSanguoSyncState` 內呼叫未定義 `saveCurrentUser()` 的 bug（已改為 `saveCurrentUserData()`）。

### D. 排位賽、牧場與節日活動（PR #133 – #135）
- **排位賽**：已擴充 7 隻屬性雙 BOSS（含 `fight`、`rock`、`psy`、`holy` 4 個新背景）；S3 賽季限定角色為 **虎威將軍・趙雲**（雷系，數值 556，動態影片播於圖鑑／放大彈窗／戰鬥圓框，大廳走馬燈維持靜態海報）。
- **小小休憩區（牧場）**：支援跨班與全級探訪（上限 120 人、`#plazaSearchInput` 搜尋）、14 款預設留言貼圖、與黃金荒漠南面木橋雙向互通。
- **2026 聖誕活動**：走馬燈順序為 `0: 聖誕簽到` → `1: S3 趙雲` → `2: 8-SSR 宣傳片` → `3: 小小休憩區`（原訓練場海報暫時收起，活動完結後記得還原）。限定 SSR 為 **艾爾德EX**（`xmas_elden_ex`，累計登入 5 天領取）。

---

## 4. 不可破壞的專案紅線與常見踩坑

1. **倉庫體積 `< 100 MB`**：目前約 **93 MB**。任何新增圖片請先壓縮為 WebP／Progressive JPEG，並盡量直接重用現有檔案＋`?v=<sha8>` cache-bust。
2. **禁止在 `index.html` 加入 `Escape` / `Esc` 鍵盤監聽**：`scripts/step2-home-honor-demo-test.js` 會嚴格檢查並直接 fail。
3. **禁止在 `#view-monsters` 出現「圖鑑」字眼**：頁面標題必須維持「星靈覺醒泉」（`scripts/codex-ownership-test.js` 檢查）。
4. **`#view-home` 內「雲霄決鬥場」字串必須剛好出現 2 次**（捲軸標籤＋`aria-label`）。
5. **保留 `#view-pvp`、`pvp-peer.js`、`pvp-peer.css` 與空 `<datalist id="hk-school-presets"></datalist>`**。
6. **保留 `first-party-room-hide` CSS**：新增可切換 `.hidden` 的房間／彈窗／下拉區塊時，必須加入 `<head>` 內的 `#id.hidden` 清單。
7. **抽卡機率保護**：未經明確拍板，勿改動《山海經》與《星軌命途》的 `GACHA_SSR_PPM = 3000`（0.3%）與 `GACHA_SR_PPM = 5000`（0.5%）。
8. **學生端圖鑑隱藏保護**：非管理員學生絕不可在 DOM / HTML / `data-*` / `<video>` 看到未擁有怪獸的名稱、ID 或影片 URL。
9. **課堂示範模式隔離**：`isClassroomDemoMode === true` 時，不可發獎金幣、不可寫入 `localStorage`、不可發送雲端 sync。
10. **iframe 安全檢查**：所有 `postMessage` 監聽器必須檢查 `ev.origin === location.origin` 及 `ev.source === iframe.contentWindow`，且 `sanguo/` 內必須保留 `if (!sf || !sf.contentWindow) return;` 在白名單 700 字元內（`scripts/sanguo-integration-test.js` 與 `scripts/audit-fixes-test.js` 會檢查）。
11. **`sanguo/assets/` 檔案數固定 40 個**：`scripts/sanguo-integration-test.js` 會檢查檔數與零 `.jpg/.png/.gif`。
12. **iPad Safari 觸控相容**：可點擊按鈕於 `@media (pointer: coarse)` 至少 `44px` 高，避免純 `:hover` 才能看到重要功能。
13. **不要誤動 `knowledge-temple-test.js` 切片**：`STAR_TRAIL_BEASTS` 到 `GACHA_POOLS` 之間不要塞無關大型清單。
14. **絕對不要提交暫存檔**：切勿把 `/tmp/` 檔、預覽截圖、ZIP、手冊草稿、備份 `.bak` 或 `ranch_standalone.html` / `host_demo.html` 放入倉庫。

---

## 5. 每次合併前必跑的驗證指令

```bash
# 1. 語法檢查（JS + Apps Script + 三個 HTML 內嵌 script）
node --check hk-primary-schools.js && node -e '
const fs = require("fs"), vm = require("vm");
new vm.Script(fs.readFileSync("sheets-bridge-Code.gs", "utf8"), { filename: "sheets-bridge-Code.gs" });
for (const file of ["index.html", "ranch/index.html", "sanguo/index.html"]) {
  const html = fs.readFileSync(file, "utf8");
  let idx = 0;
  for (const m of html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)) {
    new vm.Script(m[1], { filename: `${file}#script${idx++}` });
  }
  console.log(`syntax ok: ${file} (${idx} inline scripts)`);
}
'

# 2. 全套純 Node 測試（必須 34/34 通過，0 失敗）
pass=0; fail=0
for f in scripts/*-test.js; do
  [ "$f" = "scripts/ipad-usability-test.js" ] && continue
  if out=$(node "$f" 2>&1); then pass=$((pass+1)); else fail=$((fail+1)); echo "FAIL: $f"; echo "$out" | tail -n 30; fi
done
echo "SUMMARY: $pass passed, $fail failed"

# 3. 檢查倉庫體積（必須 < 100 MB）
du -sh --exclude=.git .
```

---

## 6. 部署與 `Apps Script Bridge` 協作方式

- **只改前端（未改 `sheets-bridge-Code.gs`）**：合併 PR 到 `main` 後，只須確認 `pages-build-deployment` 變成 `completed` + `success`，再以 `curl -sfI` 驗證線上檔案 HTTP 200 即可。
- **有改 `sheets-bridge-Code.gs`**：合併 PR 後會同時觸發：
  1. `pages-build-deployment`（GitHub Pages）
  2. `Deploy Apps Script Bridge`（自動推送並原地更新 Web App Deployment）
- **如果 `Deploy Apps Script Bridge` 出現 `invalid_grant (invalid_rapt)`**：
  - 請不要要求同事處理或索取金鑰；直接通知**原擁有者**執行以下 4 步刷新 GitHub Secret `CLASPRC_JSON`：
    1. 終端機執行：Windows PowerShell `npx.cmd --yes @google/clasp@3 login`（或 macOS `clasp login`）。
    2. 瀏覽器用擁有者 Google 帳號授權。
    3. 複製 `~/.clasprc.json`：Windows PowerShell `Get-Content "$env:USERPROFILE\.clasprc.json" -Raw | Set-Clipboard`（或 macOS `pbcopy < ~/.clasprc.json`）。
    4. 去 GitHub Repo → Settings → Secrets and variables → Actions → 更新 `CLASPRC_JSON`，完成後重跑失敗的 workflow。
