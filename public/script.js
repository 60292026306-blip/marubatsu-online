(function () {
  "use strict";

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

  const STORAGE_KEY = "marubatsu.prompts.v1";
  const MUTE_KEY = "marubatsu.mute.v1";
  const TOKEN_KEY = "marubatsu.token";

  const $ = (id) => document.getElementById(id);
  const boardEl = $("board");
  const cells = Array.from(boardEl.querySelectorAll(".cell"));
  const statusEl = $("status");
  const resetBtn = $("reset");
  const promptsEl = $("prompts");
  const overlay = $("overlay");
  const penaltyText = $("penaltyText");
  const penaltyLoser = $("penaltyLoser");
  const rerollBtn = $("reroll");
  const closeBtn = $("close");
  const muteBtn = $("mute");
  const createRoomBtn = $("createRoom");
  const copyLinkBtn = $("copyLink");
  const roomCodeEl = $("roomCode");
  const myRoleEl = $("myRole");
  const connStatusEl = $("connStatus");
  const hintEl = $("hint");

  let state = Array(9).fill("");
  let current = "O";
  let gameOver = false;
  let myRole = null;     // "O" | "X" | null
  let roomId = null;
  let token = null;
  let stream = null;
  let lastSnap = null;
  let lastPenaltyKey = null;

  // 効果音
  let audioCtx = null;
  let muted = false;
  try { muted = localStorage.getItem(MUTE_KEY) === "1"; } catch (_) {}

  function loadPrompts() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved && saved.trim()) return saved;
    } catch (_) {}
    return DEFAULT_PROMPTS.join("\n");
  }
  function savePrompts(text) { try { localStorage.setItem(STORAGE_KEY, text); } catch (_) {} }
  function getPrompts() {
    const raw = (promptsEl.value || "").trim();
    return raw ? raw.split(/\r?\n/).map(s => s.trim()).filter(Boolean) : DEFAULT_PROMPTS;
  }
  function setStatus(text) { statusEl.textContent = text; }
  function setConn(kind, text) {
    connStatusEl.classList.remove("offline", "online", "waiting");
    connStatusEl.classList.add(kind);
    connStatusEl.textContent = text;
  }
  function updateStatus() {
    if (gameOver) return;
    if (!myRole) { setStatus("「部屋を作る」を押すか、招待リンクを開いてね"); return; }
    const cnt = (lastSnap && lastSnap.players) ? lastSnap.players.length : 0;
    if (cnt < 2) { setConn("waiting", "相手待ち…"); setStatus("相手が参加するのを待っています…"); return; }
    setConn("online", "接続中");
    setStatus((current === "O" ? "まる（○）" : "ばつ（×）") + " のターン" + (current === myRole ? "  ← あなたの番" : ""));
  }

  function render() {
    cells.forEach((cell, i) => {
      const v = state[i];
      cell.textContent = v === "O" ? "○" : v === "X" ? "×" : "";
      cell.classList.toggle("maruu", v === "O");
      cell.classList.toggle("batsu", v === "X");
      const cnt = (lastSnap && lastSnap.players) ? lastSnap.players.length : 0;
      const playable = !gameOver && v === "" && myRole && current === myRole && cnt >= 2;
      cell.disabled = !playable;
    });
    const cnt = (lastSnap && lastSnap.players) ? lastSnap.players.length : 0;
    resetBtn.disabled = !myRole || cnt < 2;
  }

  function highlight(line) { line.forEach(i => cells[i].classList.add("win")); }
  function clearHighlight() { cells.forEach(c => c.classList.remove("win")); }

  function pickPrompt() {
    const list = getPrompts();
    return list[Math.floor(Math.random() * list.length)];
  }

  function showPenalty(loser, prompt) {
    penaltyText.textContent = prompt || pickPrompt();
    penaltyLoser.textContent = loser === "O" ? "まる（○）の負け" : "ばつ（×）の負け";
    overlay.classList.add("show");
    overlay.setAttribute("aria-hidden", "false");
  }
  function hidePenalty() {
    overlay.classList.remove("show");
    overlay.setAttribute("aria-hidden", "true");
  }

  // 効果音
  function ensureAudio() {
    if (audioCtx) return audioCtx;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      audioCtx = new AC();
    } catch (_) { audioCtx = null; }
    return audioCtx;
  }
  function unlockAudio() {
    const ctx = ensureAudio();
    if (ctx && ctx.state === "suspended") ctx.resume().catch(() => {});
  }
  function playTone(freq, duration, type, gainPeak, when) {
    if (muted) return;
    const ctx = ensureAudio();
    if (!ctx) return;
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
    const start = ctx.currentTime + (when || 0);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type || "sine";
    osc.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(gainPeak, start + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    osc.connect(gain).connect(ctx.destination);
    osc.start(start);
    osc.stop(start + duration + 0.02);
  }
  function sfxPlace(isO) {
    if (isO) { playTone(660, 0.12, "triangle", 0.18); playTone(880, 0.10, "sine", 0.10, 0.05); }
    else { playTone(440, 0.10, "square", 0.14); playTone(330, 0.12, "square", 0.10, 0.04); }
  }
  function sfxWin() { [523,659,784,1046].forEach((f,i)=>playTone(f,0.18,"triangle",0.18,i*0.09)); playTone(1568,0.30,"sine",0.14,0.36); }
  function sfxDraw() { playTone(392,0.18,"sine",0.16); playTone(330,0.22,"sine",0.14,0.08); }
  function sfxPenalty() { [523,392,311,233].forEach((f,i)=>playTone(f,0.20,"sawtooth",0.16,i*0.12)); playTone(165,0.40,"triangle",0.18,0.48); }
  function sfxReroll() { playTone(700,0.06,"square",0.10); playTone(500,0.08,"square",0.10,0.04); }
  function updateMuteBtn() {
    if (!muteBtn) return;
    muteBtn.textContent = muted ? "🔇 音をオン" : "🔊 音をオフ";
    muteBtn.setAttribute("aria-pressed", muted ? "true" : "false");
  }

  // === ネットワーク ===
  async function api(method, path, body) {
    const opts = { method, headers: { "Content-Type": "application/json" } };
    if (body) opts.body = JSON.stringify(body);
    const r = await fetch(path, opts);
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      const e = new Error(data.error || ("http_" + r.status));
      e.status = r.status;
      throw e;
    }
    return data;
  }

  function applySnapshot(snap) {
    if (!snap) return;
    lastSnap = snap;
    const prevState = state.slice();
    const prevGameOver = gameOver;
    state = snap.state.slice();
    current = snap.current;
    clearHighlight();
    if (snap.gameOver) {
      gameOver = true;
      if (snap.line) highlight(snap.line);
    } else {
      gameOver = false;
    }
    // 効果音
    if (!prevGameOver && gameOver) {
      if (snap.winner) sfxWin();
      else sfxDraw();
    } else {
      // 誰かが置いた音を鳴らす
      for (let i = 0; i < 9; i++) {
        if (state[i] !== prevState[i] && state[i] !== "") {
          sfxPlace(state[i] === "O");
          break;
        }
      }
    }
    // 罰ゲーム表示: 新しいペナルティが発生 or 内容が変わった時だけ表示
    if (snap.lastPenalty) {
      const lp = snap.lastPenalty;
      const key = lp.loser + "|" + lp.prompt;
      if (key !== lastPenaltyKey) {
        lastPenaltyKey = key;
        showPenalty(lp.loser, lp.prompt);
        sfxPenalty();
      }
    } else {
      lastPenaltyKey = null;
      hidePenalty();
    }
    render();
    updateStatus();
  }

  function startStream() {
    if (stream) { try { stream.close(); } catch (_) {} }
    stream = new EventSource("/api/rooms/" + roomId + "/stream");
    stream.onopen = () => { setConn("online", "接続中"); };
    stream.onerror = () => {
      setConn("waiting", "再接続中…");
    };
    stream.onmessage = (e) => {
      try { applySnapshot(JSON.parse(e.data)); } catch (_) {}
    };
  }

  async function createRoom() {
    try {
      const data = await api("POST", "/api/rooms");
      roomId = data.roomId;
      token = data.token;
      myRole = data.role;
      try { localStorage.setItem(TOKEN_KEY + "." + roomId, token); } catch (_) {}
      roomCodeEl.textContent = roomId;
      myRoleEl.textContent = myRole;
      myRoleEl.classList.remove("O","X");
      myRoleEl.classList.add(myRole);
      const u = new URL(window.location.href);
      u.search = "";
      u.hash = "";
      u.searchParams.set("room", roomId);
      history.replaceState(null, "", u.toString());
      setConn("waiting", "相手待ち…");
      startStream();
      updateStatus();
      render();
    } catch (e) {
      setConn("offline", "作成失敗");
      setStatus("部屋作成に失敗しました: " + e.message);
    }
  }

  async function joinRoom(rid) {
    setConn("waiting", "接続中…");
    roomId = rid.toUpperCase();
    roomCodeEl.textContent = roomId;
    try {
      const data = await api("POST", "/api/rooms/" + roomId + "/join");
      if (data.error === "no_room") {
        setConn("offline", "部屋なし");
        setStatus("部屋が見つかりません");
        return;
      }
      if (data.error === "full") {
        // 満員 = スナップショットを取得して観戦モード
        const snap = await api("GET", "/api/rooms/" + roomId);
        myRole = null;
        applySnapshot(snap);
        setConn("online", "観戦中");
        setStatus("部屋は満員です（観戦モード）");
        startStream();
        return;
      }
      token = data.token;
      myRole = data.role;
      try { localStorage.setItem(TOKEN_KEY + "." + roomId, token); } catch (_) {}
      myRoleEl.textContent = myRole;
      myRoleEl.classList.remove("O","X");
      myRoleEl.classList.add(myRole);
      applySnapshot(data.snapshot);
      startStream();
    } catch (e) {
      setConn("offline", "参加失敗");
      setStatus("参加に失敗: " + e.message);
    }
  }

  async function handleCellClick(e) {
    if (gameOver || !myRole || !token) return;
    if (current !== myRole) return;
    const idx = Number(e.currentTarget.dataset.index);
    if (state[idx] !== "") return;
    try {
      await api("POST", "/api/rooms/" + roomId + "/move", { token, index: idx });
      // 状態はSSEで反映される
    } catch (err) {
      // 必要ならエラー表示
    }
  }

  async function handleReset() {
    if (!token) return;
    try { await api("POST", "/api/rooms/" + roomId + "/reset", { token }); } catch (_) {}
  }

  async function handleReroll() {
    if (!token) return;
    try { await api("POST", "/api/rooms/" + roomId + "/reroll", { token }); } catch (_) {}
  }

  // === UI結線 ===
  cells.forEach(cell => cell.addEventListener("click", handleCellClick));
  createRoomBtn.addEventListener("click", createRoom);
  copyLinkBtn.addEventListener("click", async () => {
    if (!roomId) return;
    const u = new URL(window.location.href);
    u.search = "";
    u.hash = "";
    u.searchParams.set("room", roomId);
    try {
      await navigator.clipboard.writeText(u.toString());
      copyLinkBtn.textContent = "コピーしました ✓";
      setTimeout(() => (copyLinkBtn.textContent = "招待リンクをコピー"), 1500);
    } catch (_) {
      prompt("リンクをコピーできませんでした:", u.toString());
    }
  });
  resetBtn.addEventListener("click", handleReset);
  rerollBtn.addEventListener("click", handleReroll);
  closeBtn.addEventListener("click", hidePenalty);
  overlay.addEventListener("click", (e) => { if (e.target === overlay) hidePenalty(); });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && overlay.classList.contains("show")) hidePenalty();
  });

  promptsEl.value = loadPrompts();
  promptsEl.addEventListener("change", () => savePrompts(promptsEl.value));
  promptsEl.addEventListener("blur", () => savePrompts(promptsEl.value));

  if (muteBtn) {
    updateMuteBtn();
    muteBtn.addEventListener("click", () => {
      muted = !muted;
      try { localStorage.setItem(MUTE_KEY, muted ? "1" : "0"); } catch (_) {}
      updateMuteBtn();
      if (!muted) { unlockAudio(); playTone(880, 0.08, "sine", 0.14); }
    });
  }

  const unlockOnce = () => { unlockAudio(); document.removeEventListener("click", unlockOnce); document.removeEventListener("keydown", unlockOnce); };
  document.addEventListener("click", unlockOnce);
  document.addEventListener("keydown", unlockOnce);

  // 初期表示
  const params = new URLSearchParams(window.location.search);
  const initialRoom = params.get("room");
  if (initialRoom) {
    joinRoom(initialRoom);
  } else {
    updateStatus();
  }
})();



