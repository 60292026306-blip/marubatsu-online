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

  const WIN_LINES = [
    [0,1,2],[3,4,5],[6,7,8],
    [0,3,6],[1,4,7],[2,5,8],
    [0,4,8],[2,4,6],
  ];

  const STORAGE_KEY = "marubatsu.prompts.v1";
  const MUTE_KEY = "marubatsu.mute.v1";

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

  // 状態
  let state = Array(9).fill("");
  let current = "O";
  let gameOver = false;
  let lastPenaltyFor = null;
  let myRole = null;            // "O" | "X" | null
  let roomId = null;
  let pusher = null;
  let channel = null;
  let presenceMembers = {};     // id -> { role }
  let pendingPrompt = null;
  let promptsReady = false;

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
    if (Object.keys(presenceMembers).length < 2) { setConn("waiting", "相手待ち…"); setStatus("相手が参加するのを待っています…"); return; }
    setConn("online", "接続中");
    setStatus((current === "O" ? "まる（○）" : "ばつ（×）") + " のターン" + (current === myRole ? "  ← あなたの番" : ""));
  }

  function render() {
    cells.forEach((cell, i) => {
      const v = state[i];
      cell.textContent = v === "O" ? "○" : v === "X" ? "×" : "";
      cell.classList.toggle("maruu", v === "O");
      cell.classList.toggle("batsu", v === "X");
      const playable = !gameOver && v === "" && myRole && current === myRole && Object.keys(presenceMembers).length >= 2;
      cell.disabled = !playable;
    });
    resetBtn.disabled = !myRole || Object.keys(presenceMembers).length < 2;
  }

  function checkWinner() {
    for (const [a,b,c] of WIN_LINES) {
      if (state[a] && state[a] === state[b] && state[a] === state[c]) {
        return { winner: state[a], line: [a,b,c] };
      }
    }
    if (state.every(v => v !== "")) return { winner: null, draw: true };
    return null;
  }
  function highlight(line) { line.forEach(i => cells[i].classList.add("win")); }
  function clearHighlight() { cells.forEach(c => c.classList.remove("win")); }

  function pickPrompt() {
    const list = getPrompts();
    return list[Math.floor(Math.random() * list.length)];
  }

  function showPenalty(loser, prompt) {
    lastPenaltyFor = loser;
    penaltyText.textContent = prompt || pickPrompt();
    penaltyLoser.textContent = loser === "O" ? "まる（○）の負け" : "ばつ（×）の負け";
    overlay.classList.add("show");
    overlay.setAttribute("aria-hidden", "false");
  }
  function hidePenalty() {
    overlay.classList.remove("show");
    overlay.setAttribute("aria-hidden", "true");
  }

  // 効果音（前回と同じ）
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
  function genRoomId() {
    const chars = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
    let s = "";
    for (let i = 0; i < 6; i++) s += chars[Math.floor(Math.random()*chars.length)];
    return s;
  }

  function buildInviteUrl(rid) {
    const u = new URL(window.location.href);
    u.search = "";
    u.hash = "";
    u.searchParams.set("room", rid);
    return u.toString();
  }

  function initPusher() {
    const cfg = window.PUSHER_CONFIG || {};
    if (!cfg.key || cfg.key === "YOUR_PUSHER_KEY") {
      setConn("offline", "config未設定");
      setStatus("config.js に Pusher の key と cluster を設定してください");
      return false;
    }
    try {
      pusher = new Pusher(cfg.key, { cluster: cfg.cluster });
      return true;
    } catch (e) {
      setConn("offline", "Pusher 初期化失敗");
      return false;
    }
  }

  function joinRoom(rid, asCreator) {
    if (!initPusher()) return;
    roomId = rid;
    roomCodeEl.textContent = rid;
    setConn("waiting", "接続中…");
    presenceMembers = {};

    // presence チャンネル: 誰が参加しているかを把握し、roleを決定
    const ch = pusher.subscribe("presence-room-" + rid);
    channel = ch;

    ch.bind("pusher:subscription_succeeded", () => {
      const ids = Object.keys(ch.members.members);
      // 役割の決定
      if (asCreator) {
        myRole = "O";
      } else {
        // 2人目の参加者 = X
        myRole = "X";
      }
      myRoleEl.textContent = myRole;
      myRoleEl.classList.remove("O","X");
      myRoleEl.classList.add(myRole);
      // 自分の参加を通知
      ch.trigger("client-role", { role: myRole, id: ch.members.me.id });
      refreshMembers(ch.members.members);
      // 既存メンバーに状態同期を依頼
      if (!asCreator) {
        ch.trigger("client-request-state", { from: ch.members.me.id });
      } else {
        // 新規ゲーム開始
        resetLocalGameState();
        render();
        updateStatus();
      }
    });

    ch.bind("pusher:member_added", (member) => {
      refreshMembers(ch.members.members);
      updateStatus();
      render();
    });
    ch.bind("pusher:member_removed", (member) => {
      refreshMembers(ch.members.members);
      updateStatus();
      render();
    });

    ch.bind("client-role", (data) => {
      presenceMembers[data.id] = { role: data.role };
      // 役割の競合を検出した場合はクレーム
      const roles = Object.values(presenceMembers).map(m => m.role);
      if (roles.filter(r => r === "O").length > 1 || roles.filter(r => r === "X").length > 1) {
        // 単純に、あとから参加した方が X になる
        ch.trigger("client-role", { role: "X", id: ch.members.me.id });
      }
    });

    ch.bind("client-move", (data) => {
      applyRemoteMove(data);
    });
    ch.bind("client-reset", () => {
      resetLocalGameState();
      hidePenalty();
      render();
      updateStatus();
    });
    ch.bind("client-state", (data) => {
      // 新規参加者への状態同期
      applyRemoteMove({ state: data.state, current: data.current, gameOver: data.gameOver, line: data.line });
    });
    ch.bind("client-request-state", (data) => {
      // 既存メンバーが新規メンバーに状態を返す
      ch.trigger("client-state", {
        to: data.from,
        state: state,
        current: current,
        gameOver: gameOver,
        line: (function(){ const r = checkWinner(); return r && r.line ? r.line : null; })()
      });
    });
    ch.bind("client-penalty", (data) => {
      showPenalty(data.loser, data.prompt);
      sfxPenalty();
    });
    ch.bind("client-reroll", (data) => {
      penaltyText.textContent = data.prompt;
      sfxReroll();
    });
  }

  function refreshMembers(members) {
    presenceMembers = {};
    Object.keys(members).forEach(id => {
      presenceMembers[id] = { id };
    });
  }

  function applyRemoteMove(data) {
    if (data.state) state = data.state.slice();
    if (data.current) current = data.current;
    clearHighlight();
    if (data.gameOver) {
      gameOver = true;
      if (data.line) highlight(data.line);
    } else {
      gameOver = false;
    }
    render();
    updateStatus();
  }

  function resetLocalGameState() {
    state = Array(9).fill("");
    current = "O";
    gameOver = false;
    lastPenaltyFor = null;
    clearHighlight();
  }

  function handleCellClick(e) {
    if (gameOver || !myRole) return;
    if (Object.keys(presenceMembers).length < 2) return;
    if (current !== myRole) return;
    const idx = Number(e.currentTarget.dataset.index);
    if (state[idx] !== "") return;
    state[idx] = myRole;
    sfxPlace(myRole === "O");
    render();
    const result = checkWinner();
    let line = null;
    if (result) {
      if (result.winner) {
        highlight(result.line);
        line = result.line;
        gameOver = true;
        setStatus((result.winner === "O" ? "まる（○）" : "ばつ（×）") + " の負け…！");
        sfxWin();
        // 罰ゲーム抽選は負け側に託す（=自分 or 相手）
        const loser = result.winner;
        // 表示は双方で見る。prompt はランダムで送信
        const prompt = pickPrompt();
        pendingPrompt = prompt;
        channel.trigger("client-penalty", { loser, prompt });
        showPenalty(loser, prompt);
      } else {
        gameOver = true;
        setStatus("引き分け！");
        sfxDraw();
      }
      render();
    } else {
      current = current === "O" ? "X" : "O";
      updateStatus();
    }
    // 相手に同期
    channel.trigger("client-move", { state, current, gameOver, line });
  }

  // === UI 結線 ===
  cells.forEach(cell => cell.addEventListener("click", handleCellClick));

  createRoomBtn.addEventListener("click", () => {
    const rid = genRoomId();
    const url = buildInviteUrl(rid);
    history.replaceState(null, "", "?room=" + rid);
    joinRoom(rid, true);
  });

  copyLinkBtn.addEventListener("click", async () => {
    if (!roomId) return;
    const url = buildInviteUrl(roomId);
    try {
      await navigator.clipboard.writeText(url);
      copyLinkBtn.textContent = "コピーしました ✓";
      setTimeout(() => (copyLinkBtn.textContent = "招待リンクをコピー"), 1500);
    } catch (_) {
      prompt("リンクをコピーできませんでした。手動でコピーしてください:", url);
    }
  });

  resetBtn.addEventListener("click", () => {
    if (!channel) return;
    resetLocalGameState();
    hidePenalty();
    render();
    updateStatus();
    channel.trigger("client-reset", {});
  });

  rerollBtn.addEventListener("click", () => {
    if (!lastPenaltyFor) return;
    const p = pickPrompt();
    penaltyText.textContent = p;
    sfxReroll();
    if (channel) channel.trigger("client-reroll", { prompt: p });
  });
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

  // 初期表示：URLに ?room=XXXX があれば参加モードで開始
  const params = new URLSearchParams(window.location.search);
  const initialRoom = params.get("room");
  if (initialRoom) {
    roomCodeEl.textContent = initialRoom;
    joinRoom(initialRoom.toUpperCase(), false);
  } else {
    updateStatus();
  }
})();

