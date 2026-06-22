// まる罰ゲーム ONLINE - サーバー
// Express + Server-Sent Events (SSE) で2人対戦の盤面を同期

const express = require("express");
const path = require("path");
const crypto = require("crypto");

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

// ---------- 部屋管理 ----------
// roomId -> {
//   state: ["","","","","","","","",""] | 9 要素
//   current: "O" | "X"
//   gameOver: bool
//   winner: "O" | "X" | null
//   line: [a,b,c] | null
//   players: Map<token, { role: "O" | "X" }>
//   subscribers: Set<res>   // SSE 接続中
//   lastPenalty: { loser, prompt } | null
// }
const rooms = new Map();

const WIN_LINES = [
  [0,1,2],[3,4,5],[6,7,8],
  [0,3,6],[1,4,7],[2,5,8],
  [0,4,8],[2,4,6],
];

function genRoomId() {
  const chars = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  let s = "";
  for (let i = 0; i < 6; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}

function getOrCreateRoom(rid) {
  if (!rooms.has(rid)) {
    rooms.set(rid, {
      state: Array(9).fill(""),
      current: "O",
      gameOver: false,
      winner: null,
      line: null,
      players: new Map(),
      subscribers: new Set(),
      lastPenalty: null,
    });
  }
  return rooms.get(rid);
}

function snapshot(room) {
  return {
    state: room.state.slice(),
    current: room.current,
    gameOver: room.gameOver,
    winner: room.winner,
    line: room.line,
    players: Array.from(room.players.values()).map(p => p.role),
    lastPenalty: room.lastPenalty,
  };
}

function checkWinner(state) {
  for (const [a,b,c] of WIN_LINES) {
    if (state[a] && state[a] === state[b] && state[a] === state[c]) {
      return { winner: state[a], line: [a,b,c] };
    }
  }
  if (state.every(v => v !== "")) return { winner: null, draw: true };
  return null;
}

function broadcast(room) {
  const snap = JSON.stringify(snapshot(room));
  for (const res of room.subscribers) {
    try {
      res.write(`data: ${snap}\n\n`);
    } catch (_) {
      room.subscribers.delete(res);
    }
  }
}

// お題はクライアント側でも持ってるが、サーバー側にも一応用意（何かの拡張用）
const DEFAULT_PROMPTS = [
  "好きな食べ物のモノマネをする",
  "恥ずかしい写真を1枚撮る",
  "1分間ずっと笑ったままでいる",
  "好きな人に好きだと伝える",
  "変なお辞儀を3回する",
  "動物の鳴き真似を当てるまでやる",
  "今日のニュースをラップで即興で",
  "カタコトの英語だけで1分間会話する",
  "壁に向かって10回「ごめんなさい」と叫ぶ",
  "次のターンまで片足立ち",
  "全員に好きなところを言う",
  "スマホの履歴を全員に見せる",
  "即席の俳句を詠む",
  "恥ずかしいエピソードを1つ話す",
  "目を閉じて30秒間その場で足踏み",
];

function pickPrompt() {
  return DEFAULT_PROMPTS[Math.floor(Math.random() * DEFAULT_PROMPTS.length)];
}

// ---------- API ----------

// 部屋作成
app.post("/api/rooms", (req, res) => {
  const rid = genRoomId();
  const room = getOrCreateRoom(rid);
  // 作成者は O
  const token = crypto.randomBytes(16).toString("hex");
  room.players.set(token, { role: "O" });
  res.json({ roomId: rid, token, role: "O" });
});

// 部屋参加
app.post("/api/rooms/:rid/join", (req, res) => {
  const rid = String(req.params.rid || "").toUpperCase();
  const room = rooms.get(rid);
  if (!room) return res.status(404).json({ error: "no_room" });
  if (room.players.size >= 2) return res.status(409).json({ error: "full" });
  // 2人目 = X
  const token = crypto.randomBytes(16).toString("hex");
  const role = "X";
  room.players.set(token, { role });
  broadcast(room);
  res.json({ roomId: rid, token, role, snapshot: snapshot(room) });
});

// 状態取得
app.get("/api/rooms/:rid", (req, res) => {
  const rid = String(req.params.rid || "").toUpperCase();
  const room = rooms.get(rid);
  if (!room) return res.status(404).json({ error: "no_room" });
  res.json(snapshot(room));
});

// 手を置く
app.post("/api/rooms/:rid/move", (req, res) => {
  const rid = String(req.params.rid || "").toUpperCase();
  const room = rooms.get(rid);
  if (!room) return res.status(404).json({ error: "no_room" });
  const { token, index } = req.body || {};
  const player = room.players.get(String(token || ""));
  if (!player) return res.status(403).json({ error: "not_joined" });
  if (room.players.size < 2) return res.status(409).json({ error: "waiting" });
  if (room.gameOver) return res.status(409).json({ error: "gameover" });
  if (typeof index !== "number" || index < 0 || index > 8) return res.status(400).json({ error: "bad_index" });
  if (room.state[index] !== "") return res.status(409).json({ error: "taken" });
  if (room.current !== player.role) return res.status(409).json({ error: "not_your_turn" });

  room.state[index] = player.role;
  const r = checkWinner(room.state);
  if (r) {
    if (r.winner) {
      room.gameOver = true;
      room.winner = r.winner;
      room.line = r.line;
      // 罰ゲーム抽選
      room.lastPenalty = { loser: r.winner, prompt: pickPrompt() };
    } else if (r.draw) {
      room.gameOver = true;
      room.winner = null;
      room.line = null;
    }
  } else {
    room.current = room.current === "O" ? "X" : "O";
  }
  broadcast(room);
  res.json({ ok: true, snapshot: snapshot(room) });
});

// リセット
app.post("/api/rooms/:rid/reset", (req, res) => {
  const rid = String(req.params.rid || "").toUpperCase();
  const room = rooms.get(rid);
  if (!room) return res.status(404).json({ error: "no_room" });
  const { token } = req.body || {};
  if (!room.players.has(String(token || ""))) return res.status(403).json({ error: "not_joined" });
  room.state = Array(9).fill("");
  room.current = "O";
  room.gameOver = false;
  room.winner = null;
  room.line = null;
  room.lastPenalty = null;
  broadcast(room);
  res.json({ ok: true, snapshot: snapshot(room) });
});

// お題引き直し
app.post("/api/rooms/:rid/reroll", (req, res) => {
  const rid = String(req.params.rid || "").toUpperCase();
  const room = rooms.get(rid);
  if (!room) return res.status(404).json({ error: "no_room" });
  const { token } = req.body || {};
  if (!room.players.has(String(token || ""))) return res.status(403).json({ error: "not_joined" });
  if (room.lastPenalty) {
    room.lastPenalty = { ...room.lastPenalty, prompt: pickPrompt() };
  } else {
    room.lastPenalty = { loser: "O", prompt: pickPrompt() };
  }
  broadcast(room);
  res.json({ ok: true, snapshot: snapshot(room) });
});

// SSE 状態ストリーム
app.get("/api/rooms/:rid/stream", (req, res) => {
  const rid = String(req.params.rid || "").toUpperCase();
  const room = rooms.get(rid);
  if (!room) return res.status(404).end();
  res.set({
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    "Connection": "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.flushHeaders && res.flushHeaders();
  // 初回スナップショット送信
  res.write(`data: ${JSON.stringify(snapshot(room))}\n\n`);
  room.subscribers.add(res);
  const heartbeat = setInterval(() => {
    try { res.write(": hb\n\n"); } catch (_) {}
  }, 25000);
  req.on("close", () => {
    clearInterval(heartbeat);
    room.subscribers.delete(res);
  });
});

// 古い部屋を掃除（30分以上更新なし）
setInterval(() => {
  const now = Date.now();
  for (const [rid, room] of rooms) {
    room._t = room._t || now;
    if (room.subscribers.size === 0 && now - room._t > 30 * 60 * 1000) {
      rooms.delete(rid);
    }
  }
}, 5 * 60 * 1000).unref();

// ヘルスチェック（スリープ防止用）
app.get("/healthz", (req, res) => res.json({ ok: true, rooms: rooms.size }));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`marubatsu server listening on :${PORT}`);
});
