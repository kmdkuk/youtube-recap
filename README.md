# youtube-recap

Google Takeout の YouTube 視聴履歴（`watch-history.json`）をブラウザで可視化する個人用ツール。

- 時間帯 × 曜日のヒートマップ（動画数 / 推定視聴時間）
- 総視聴時間の推定（上限。次の動画を開いた時刻で打ち切り補正）
- チャンネル別・カテゴリ別の視聴時間

履歴ファイルはブラウザ内だけで処理され、外部へは送信されません。

## 使い方

1. [Google Takeout](https://takeout.google.com/) で「YouTube と YouTube Music」→「履歴」を **JSON** 形式で取得し、`data/` に `watch-history.json` を置く（`data/` は git 管理外）。
2. 動画の長さ・カテゴリを取得する（YouTube Data API v3 のキーが必要）。

   ```bash
   cp .env.example .env   # YOUTUBE_API_KEY を記入
   npm install
   npm run fetch-meta -- data/watch-history.json   # data/meta.json を生成（差分取得）
   ```

3. `npm run dev` で起動し、`watch-history.json` と `meta.json` をブラウザにドロップする。

## 開発

```bash
npm test         # vitest
npm run build    # 型チェック + ビルド
```

## 注意

`watch-history.json`、`meta.json`、`.env`（API キー）は絶対にコミットしないこと（`.gitignore` 済み）。
