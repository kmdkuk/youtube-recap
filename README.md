# youtube-recap

Google Takeout の YouTube 視聴履歴（`watch-history.json`）をブラウザで可視化する個人用ツール。

- 時間帯 × 曜日のヒートマップ（動画数 / 推定視聴時間）
- 総視聴時間の推定（上限。次の動画を開いた時刻で打ち切り補正）
- チャンネル別・カテゴリ別の視聴時間

履歴ファイル（`watch-history.json`）そのものは、ブラウザと手元の開発サーバーの外には出ません。外部へ送るのは、動画の長さ・カテゴリを取得するための**動画 ID だけ**で、送信先は YouTube Data API です（自分の API キーを使います）。

## 使い方

1. [Google Takeout](https://takeout.google.com/) で「YouTube と YouTube Music」→「履歴」を **JSON** 形式で取得する。ブランドアカウントで視聴している場合は、Takeout 右上のアイコンからそのアカウントに切り替えて別途取得する（履歴はアカウントごとに別）。複数ファイルはまとめてドロップすれば合算される。
2. API キー（YouTube Data API v3）を `.env` に設定する。

   ```bash
   cp .env.example .env   # YOUTUBE_API_KEY を記入
   npm install
   ```

3. `npm run dev` で起動し、ブラウザに `watch-history.json` をアップロード（ドロップ）する。
   動画の長さ・カテゴリは、開発サーバーが `.env` のキーでバックグラウンド取得し、進捗に応じてグラフが更新される。
   取得結果は SQLite（`data/meta.sqlite`）に保存され、次回以降は未取得の分だけ取得する。旧形式の `data/meta.json` がある場合は、初回起動時に読み取って取り込む（JSON 自体は変更・削除しない）。API キーはブラウザには渡らない。

> `npm run fetch-meta -- <watch-history.json>` で CLI からも同じ DB に取得できる。`meta.json` をブラウザに手動でドロップしてもよい。Node 22.5 以降（`node:sqlite` を使用）が必要。

## 開発

```bash
npm test         # vitest
npm run build    # 型チェック + ビルド
```

## 注意

- `watch-history.json`、`data/`（取得結果の DB・`meta.json`）、`.env`（API キー）は絶対にコミットしないこと（`.gitignore` 済み）。
- 個人利用を想定したローカルツールです。サービスとして公開する用途は想定していません。
- **開発サーバーを外部ネットワークに公開しないでください**（`vite --host` など）。`/api/meta/*` には認証がなく、公開すると第三者があなたの API クォータを使ったり、取得済みのメタ情報を読んだりできてしまいます。
- 非公式のツールで、YouTube / Google とは関係ありません。YouTube Data API を使うため、[YouTube API サービスの利用規約](https://developers.google.com/youtube/terms/api-services-terms-of-service)と[デベロッパー ポリシー](https://developers.google.com/youtube/terms/developer-policies)に従って、**各自の API キー**で利用してください。API から取得したデータの保存期間などに制限がある場合があります（規約は変更されるため、最新の内容を確認してください）。取得できなかった動画は 30 日経つと再確認します。
- 取得できなかった動画の一覧にある「Wayback」は、リンクを開くまでは外部と通信しません。

## ライセンス

[MIT](LICENSE)
