# DONET買い顧客 自動吸い上げエージェント（店舗PC用）

DONETの買い顧客（顧客一覧・追客履歴・反響物件）を毎日自動で
「買い顧客・追客管理」スプレッドシートへ差分取込する仕組みの店舗PC側です。

- **パスワードはどこにも保存しません。** 初回に開く専用ブラウザへ人がログインするだけで、
  以後はそのログインセッション（`profile/` フォルダ）を再利用します。
- 初回に人がCSVをダウンロードした操作からエクスポートURLを自動学習し、
  2回目以降は画面を開かず自動取得します。セッションが切れたときだけ
  ブラウザが開いて再ログインを求めます。

## 手動アップロード（店舗PC設定前でもすぐ使えます）

ブラウザで次のURLを開くと、CSVを選んで取込む画面が出ます（要・合言葉）:

https://script.google.com/macros/s/AKfycbxC6WW0YCICEf0fnxxesmbEk0syrva0fkLrjWQXNxOloufdnohpCBIKlvT9kmFD21Xagw/exec

## セットアップ（店舗PC・1回だけ）

1. [Node.js LTS](https://nodejs.org/ja) をインストール
2. このフォルダ（scripts/donet-pull-agent）を店舗PCの任意の場所にコピー
3. コマンドプロンプトでそのフォルダへ移動して:
   ```
   npm install
   npx playwright install chromium
   ```
4. `.env.example` を `.env` にコピーし、GAS側の値を記入
   - `UPLOAD_URL`: 下記（デプロイ済み・.env.example にも記入済み）
     https://script.google.com/macros/s/AKfycbxC6WW0YCICEf0fnxxesmbEk0syrva0fkLrjWQXNxOloufdnohpCBIKlvT9kmFD21Xagw/exec
   - `UPLOAD_TOKEN`: 同プロジェクトで `setupDonetUpload` を実行すると
     実行ログに表示されるトークン
5. 初回実行:
   ```
   npm run setup
   ```
   ブラウザが開くので DONET にログインし、顧客一覧・追客履歴・反響物件のCSVを
   1回ずつダウンロードしてブラウザを閉じる → 自動で取込まで実行されます。

## 毎日の自動実行（タスクスケジューラ）

管理者権限のコマンドプロンプトで（パスは実際の場所に置き換え）:
```
schtasks /Create /SC DAILY /ST 07:30 /TN "DONET買い顧客取込" /TR "cmd /c cd /d C:\donet-pull-agent && node pull.js >> log.txt 2>&1"
```

## 動作の流れ

```
pull.js ──(学習済URL+保存セッションでCSV自動取得)──► GASウェブアプリ doPost
   │ 失敗時: ブラウザを開いて手動ダウンロード（自動検知）      │
   └──────────────────────────────────────────────────────────┘
                 GAS側: 差分取込（新規顧客追加・履歴追加・既存は無上書き）
                 結果は 99_買い取込実行ログ に記録
```
