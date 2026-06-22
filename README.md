# まる罰ゲーム ONLINE

2人でブラウザ越しに遊べる まるばつ + 罰ゲーム。**Render Web Service（Node.js + Express + SSE）** だけで動作し、外部サービス（Pusher等）への依存はゼロです。

## アーキテクチャ
- `server.js` — Node.js + Express。インメモリで部屋状態を管理、`Server-Sent Events` でクライアントに配信
- `public/` — フロントエンド（HTML / CSS / JS）
- 状態同期: SSE (`/api/rooms/:rid/stream`)
- 操作: `POST /api/rooms/:rid/move` など

## 構成
```
web/
  server.js          # Express サーバー
  package.json       # express 依存
  render.yaml        # Render 設定
  public/
    index.html
    styles.css
    script.js
```

## Render へのデプロイ
1. https://dashboard.render.com/ → "+ New" → "Web Service" ではなく **"Static Site" でも YAML 連携可**、ここでは **Web Service** を使います
2. GitHubリポジトリ `marubatsu-online` を連携
3. 自動検出されない場合:
   - Environment: `Node`
   - Build Command: `npm install`
   - Start Command: `npm start`
   - Plan: `Free`
4. "Create Web Service" → 数分で `https://marubatsu-online.onrender.com` で公開

## ローカル開発
```bash
cd web
npm install
npm start
# → http://localhost:3000
```

## 遊び方
1. 公開URLを開く
2. 「部屋を作る」→ 招待リンクをコピー
3. 相手がリンクを開く → 自動で対戦開始
4. あなた=まる（○）、招待した相手=ばつ（×）
5. 3つ揃ったら **負けた側** に罰ゲーム

## Render 無料プランの注意
- 15分間アクセスがないとスリープ → 次のアクセスで10〜30秒の起動待ち
- スリープ回避: [UptimeRobot](https://uptimerobot.com/)（無料）等で `/healthz` を5分おきにPing

## 部屋仕様
- 部屋ID: 6文字（A-Z, 2-9 から紛らわしい文字を除外）
- 1部屋 = 最大2人
- 古い部屋は30分更新なしで自動削除
