# ソースの由来

- 対象: asobe 在庫管理
- 元のローカルディレクトリ: `silk-screen-inventory-site`
- 元のコミット: `1233391aa4f69c8fcc5e0767b723d8cf35a40d56`
- 登録方式: 上記コミットの追跡ファイルをスナップショットとして登録
- 公開範囲: Public（2026年11月26日の依頼で、計画書中の Private 案を変更）
- 本番データ、画像原本、クラウド設定は含めない。現行配備との差分は下記参照
- 現行 Sites の認証ヘッダーと D1/R2 設定に依存する部分は Cloudflare 移行時に再確認

## 現行Sitesソースとの照合（2026年11月27日）

- Sites URL: https://silk-screen-inventory.hherocl278.chatgpt.site/
- 現行公開版: v37、Sitesソースコミット `de14b69979ff395fb776a5b5dc5d882b1a9e976e`
- 比較対象のGitHub `main`: `b9d320e764ebbd2643150f70c6710ebcb593da63`
- 結果: 現行Siteの追跡ファイルとGitHubの追跡ファイルは、生成物`tsconfig.tsbuildinfo`を除いて同一。GitHub側に移行計画の写しと由来文書がある。
- 照合方法: Sitesソースリポジトリの公開版と同一コミットを取得し、両リポジトリの追跡ファイル一覧と各ファイルのSHA-256を比較。
- 出力機能のソースは現行公開版と一致する。Siteのビルド成果物や本番DB・R2の内容をGitHubへ複製したことは意味しない。
