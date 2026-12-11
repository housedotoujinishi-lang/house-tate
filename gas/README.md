# Apps Script ミラー（売り反響・買い追客・DoNET登録キュー）

2026-12-11 に Apps Script API 経由で取得・修正した本番コードのミラー。

| ディレクトリ | プロジェクト | スクリプトID | バインド先 |
|---|---|---|---|
| gas/sell  | 無題のプロジェクト（売り） | 1YKbbbVpZ9a3gKASybzjA6osXydzJfmD8zV9X7Dw5il4s1oxWYsvjtuwF | スプレッドシート「売り反響・追客対応」 |
| gas/buy   | 無題のプロジェクト（買い） | 1o6hEPGIEqIyw_4EoBmNG5L0O90E7Y6aOBz3djoSx722CPh17R3iJi6PI | スプレッドシート「買い顧客・追客管理」 |
| gas/donet | DoNET登録キュー v64 | 1MVhCDz_2xOnm_SiChB37sIXlvTWuvVUj9SXQ58yz4-9Cc87WU0ZIVqjT | スタンドアロン（売りシートの12_DoNET登録キューを操作） |

- `backup_20261211/` は修正前の取得時スナップショット（projects.getContent の生JSON）。
- 2026-12-11 の修正内容:
  - buy/buyer_gmail_api_20260910.js — Gmail差分取込キューの容量デッドロック解消（読込・縮小は物理上限まで許可、解析不能メールは06へ要確認行として退避、保留の処理本数を増加）
  - donet/コード.js — pollDoNetGmailQueue を5分間隔・差分検索化（GmailApp日次クォータ枯渇対策）
