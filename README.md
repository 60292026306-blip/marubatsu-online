# まる罰ゲーム ONLINE

2人でブラウザ越しに遊べるまるばつ + 罰ゲーム。GitHub Pages と Pusher Channels（無料枠）で動きます。

## セットアップ（5〜10分）

### 1. Pusher のキーを取得
1. https://pusher.com/ で無料アカウントを作成
2. Channels アプリを作成（リージョン: ap3 = 東京 推奨）
3. "App Keys" タブを開く
4. `key` と `cluster` をメモ

### 2. キーを設定
`config.js` の `YOUR_PUSHER_KEY` を実際のキーに置き換え、`cluster` を確認。

```js
window.PUSHER_CONFIG = {
  key: "abcdef1234567890abcdef",   // ← あなたのkey
  cluster: "ap3"                    // ← あなたが作ったcluster
};
```

### 3. GitHub に push
1. https://github.com/new で新規リポジトリを作成（例: `marubatsu-online`、Public）
2. この `web/` の中身を push:

```bash
cd web
git init
git add .
git commit -m "init"
git branch -M main
git remote add origin https://github.com/<YOUR_USERNAME>/marubatsu-online.git
git push -u origin main
```

> 毎回ユーザー名/パスワードを聞かれます。パスワード欄には **Personal Access Token (classic)** を貼り付けてください。
> トークン作成: https://github.com/settings/tokens/new → `repo` にチェック → 生成 → 表示されたトークンをコピー

### 4. GitHub Pages を有効化
1. リポジトリの **Settings → Pages**
2. Source: `Deploy from a branch` / Branch: `main` / `/ (root)` → Save
3. 数十秒後に `https://<YOUR_USERNAME>.github.io/marubatsu-online/` で公開されます

### 5. 遊ぶ
- ブラウザで公開URLを開く
- 「部屋を作る」→ 招待リンクをコピー → 相手に送る
- 相手が開くと自動で対戦開始
- あなた = まる（○）、招待した相手 = ばつ（×）

## セキュリティ注意
このリポジトリの config.js には Pusher の **key のみ** が含まれています。secret は絶対にコミットしないでください（secret はサーバーサイドでのみ使用するものなので、ブラウザ公開アプリでは不要です）。key が漏れても無料枠内であれば他人が好き勝手に部屋を作れる程度の影響です。secret を使う必要が出てきたらサーバー経由で Pusher を叩く構成にリファクタしてください。

