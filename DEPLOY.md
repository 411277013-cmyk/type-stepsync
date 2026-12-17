# 部署上線（讓手機用 4G 也能連）

部署之後會有一個 `https://...` 網址：
- 團員不用和電腦連同一個 Wi-Fi，用自己的網路就能加入排練房
- 手機的「螢幕保持開啟」、鏡子跟跳的相機都需要 https，部署後才會正常

下面兩種方法擇一。**建議報告前一兩天先部署、用手機實際試過一次。**

---

## 方法 A：Google Cloud Run（你做專題用過的）

### 1. 安裝 Google Cloud CLI（只要做一次）
到 https://cloud.google.com/sdk/docs/install 下載 Windows 版安裝程式，一路按「下一步」裝完。
裝好後**重新打開**一個「命令提示字元」。

### 2. 登入、選專案
```
gcloud auth login
```
瀏覽器會跳出 Google 登入頁，用你自己的帳號登入。

接著選要放在哪個專案（`你的專案ID` 換成實際的，在 GCP 主控台左上角可以看到）：
```
gcloud config set project 你的專案ID
```
> 注意：Cloud Run 需要專案有綁定帳單（有免費額度，這個網站的流量基本上不會收費）。
> 如果用的是老師的專題專案，因為額度有限，建議先問過老師；或改用方法 B。

### 3. 進到資料夾、部署
```
cd "C:\Users\irene\Downloads\StepSync (3)\stepsync"
gcloud run deploy stepsync --source . --region asia-east1 --allow-unauthenticated --max-instances 1 --session-affinity --timeout 3600
```
（資料夾名稱以你實際解壓縮的為準）

第一次會問要不要啟用一些 API，都輸入 `y`。等 3～5 分鐘，最後會出現：
```
Service URL: https://stepsync-xxxxx-de.a.run.app
```
這就是你的網址，用手機打開試試看。

### 之後改了程式要更新
在同一個資料夾再執行一次第 3 步的 `gcloud run deploy ...` 那行就好。

---

## 方法 B：Render.com（免費、不用信用卡）

1. 把 stepsync 資料夾上傳到你的 GitHub（新增一個 repository，把檔案拖進去，`node_modules` 和 `data` 不用傳）。
2. 到 https://render.com 用 GitHub 帳號登入。
3. 按 **New → Blueprint**，選剛剛的 repository，它會讀到 `render.yaml`，按 **Apply**。
4. 等幾分鐘，畫面上會出現 `https://stepsync-xxxx.onrender.com`。

> 免費版 15 分鐘沒人用會休眠，下次打開要等 30～60 秒才醒來。
> **報告前 5 分鐘先打開一次網址**，demo 時就不會卡。

---

## 參數說明（報告可以用）
| 參數 | 為什麼 |
|---|---|
| `--max-instances 1` | 排練房存在伺服器記憶體裡，只能開一台，否則隊長和團員可能被分到不同機器 |
| `--session-affinity` | 同一個人盡量連到同一台 |
| `--timeout 3600` | WebSocket 連線最長維持 60 分鐘；斷線時程式會自動重連 |
| `--region asia-east1` | 彰化機房，台灣連線延遲最低 |
