const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const path = require("path");
const fs = require("fs");

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });

const deck = JSON.parse(fs.readFileSync(path.join(__dirname, "deck.json"), "utf8"));

app.use(express.static(path.join(__dirname, "public")));

const rooms = new Map();

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function code() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "";
  for (let i = 0; i < 5; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return rooms.has(out) ? code() : out;
}

function makeRoom(hostSocketId, hostName) {
  const roomCode = code();
  const room = {
    code: roomCode,
    hostId: hostSocketId,
    started: false,
    phase: "lobby",
    players: [],
    judgeIndex: 0,
    currentPrompt: null,
    submissions: [],
    promptDeck: shuffle(deck.prompts.map((p, i) => ({ id: `p${i}`, ...p }))),
    responseDeck: shuffle(deck.responses.map((text, i) => ({ id: `r${i}`, text }))),
    discardPrompts: [],
    discardResponses: [],
    handSize: 10,
    winningScore: 7,
    round: 0
  };
  room.players.push({
    id: hostSocketId,
    name: hostName || "Host",
    hand: [],
    score: 0,
    connected: true
  });
  rooms.set(roomCode, room);
  return room;
}

function drawResponses(room, n) {
  const cards = [];
  for (let i = 0; i < n; i++) {
    if (room.responseDeck.length === 0) {
      room.responseDeck = shuffle(room.discardResponses.splice(0));
    }
    if (room.responseDeck.length === 0) break;
    cards.push(room.responseDeck.pop());
  }
  return cards;
}

function drawPrompt(room) {
  if (room.promptDeck.length === 0) {
    room.promptDeck = shuffle(room.discardPrompts.splice(0));
  }
  return room.promptDeck.pop() || null;
}

function findPlayer(room, socketId) {
  return room.players.find(p => p.id === socketId);
}

function publicState(room, viewerId = null) {
  const judge = room.players[room.judgeIndex] || null;
  return {
    code: room.code,
    started: room.started,
    phase: room.phase,
    round: room.round,
    winningScore: room.winningScore,
    handSize: room.handSize,
    judgeId: judge ? judge.id : null,
    judgeName: judge ? judge.name : null,
    currentPrompt: room.currentPrompt,
    players: room.players.map(p => ({
      id: p.id,
      name: p.name,
      score: p.score,
      connected: p.connected,
      handCount: p.hand.length,
      isHost: p.id === room.hostId
    })),
    submissions: room.phase === "judging"
      ? room.submissions.map((s, idx) => ({
          id: s.id,
          playerId: s.playerId,
          cards: s.cards,
          order: idx + 1
        }))
      : [],
    winner: room.winner || null,
    me: viewerId ? (() => {
      const me = findPlayer(room, viewerId);
      return me ? {
        id: me.id,
        name: me.name,
        hand: me.hand,
        score: me.score
      } : null;
    })() : null
  };
}

function broadcastRoom(room) {
  io.to(room.code).emit("state", publicState(room));
  for (const p of room.players) {
    io.to(p.id).emit("state", publicState(room, p.id));
  }
}

function startGame(room) {
  room.started = true;
  room.phase = "playing";
  room.round = 0;
  room.submissions = [];
  room.winner = null;
  room.players.forEach(p => {
    p.score = 0;
    p.hand = drawResponses(room, room.handSize);
  });
  nextRound(room, true);
}

function nextRound(room, keepJudge=false) {
  if (!keepJudge) {
    room.judgeIndex = (room.judgeIndex + 1) % room.players.length;
  }
  room.round += 1;
  room.phase = "playing";
  room.submissions = [];
  if (room.currentPrompt) room.discardPrompts.push(room.currentPrompt);
  room.currentPrompt = drawPrompt(room);
  room.winner = null;
}

function removePlayer(room, socketId) {
  const idx = room.players.findIndex(p => p.id === socketId);
  if (idx === -1) return;
  const removed = room.players[idx];
  room.discardResponses.push(...removed.hand);
  room.players.splice(idx, 1);
  if (room.players.length === 0) {
    rooms.delete(room.code);
    return;
  }
  if (room.hostId === socketId) room.hostId = room.players[0].id;
  if (idx < room.judgeIndex) room.judgeIndex -= 1;
  if (room.judgeIndex >= room.players.length) room.judgeIndex = 0;
  room.submissions = room.submissions.filter(s => s.playerId !== socketId);
  if (room.phase === "judging" && room.submissions.length === room.players.length - 1) {
    // still okay
  }
}

io.on("connection", socket => {
  socket.on("createRoom", ({ name }) => {
    const room = makeRoom(socket.id, name);
    socket.join(room.code);
    socket.emit("roomJoined", { code: room.code });
    broadcastRoom(room);
  });

  socket.on("joinRoom", ({ code, name }) => {
    const room = rooms.get((code || "").toUpperCase());
    if (!room) return socket.emit("errorMessage", "Room not found.");
    if (room.started) return socket.emit("errorMessage", "Game already started for this room.");
    room.players.push({
      id: socket.id,
      name: (name || "Player").slice(0, 24),
      hand: [],
      score: 0,
      connected: true
    });
    socket.join(room.code);
    socket.emit("roomJoined", { code: room.code });
    broadcastRoom(room);
  });

  socket.on("startGame", ({ code, winningScore, handSize }) => {
    const room = rooms.get(code);
    if (!room) return;
    if (socket.id !== room.hostId) return;
    if (room.players.length < 3) {
      return socket.emit("errorMessage", "You need at least 3 players.");
    }
    room.winningScore = Math.max(3, Math.min(20, Number(winningScore) || 7));
    room.handSize = Math.max(5, Math.min(12, Number(handSize) || 10));
    startGame(room);
    broadcastRoom(room);
  });

  socket.on("submitCards", ({ code, cardIds }) => {
    const room = rooms.get(code);
    if (!room || room.phase !== "playing") return;
    const me = findPlayer(room, socket.id);
    if (!me) return;
    const judge = room.players[room.judgeIndex];
    if (judge && judge.id === socket.id) return socket.emit("errorMessage", "Judge does not play cards this round.");
    if (!Array.isArray(cardIds)) return;
    if (room.submissions.some(s => s.playerId === socket.id)) return;
    const pick = room.currentPrompt?.pick || 1;
    if (cardIds.length !== pick) return socket.emit("errorMessage", `This round requires ${pick} card(s).`);
    const selected = [];
    for (const id of cardIds) {
      const idx = me.hand.findIndex(c => c.id === id);
      if (idx === -1) return socket.emit("errorMessage", "One of those cards is not in your hand.");
      selected.push(me.hand[idx]);
    }
    me.hand = me.hand.filter(c => !cardIds.includes(c.id));
    room.submissions.push({
      id: `s_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      playerId: socket.id,
      cards: selected
    });
    if (room.submissions.length === room.players.length - 1) {
      room.phase = "judging";
      room.submissions = shuffle(room.submissions);
    }
    broadcastRoom(room);
  });

  socket.on("pickWinner", ({ code, submissionId }) => {
    const room = rooms.get(code);
    if (!room || room.phase !== "judging") return;
    const judge = room.players[room.judgeIndex];
    if (!judge || judge.id !== socket.id) return;
    const winnerSubmission = room.submissions.find(s => s.id === submissionId);
    if (!winnerSubmission) return;
    const winner = findPlayer(room, winnerSubmission.playerId);
    if (!winner) return;
    winner.score += 1;
    room.winner = {
      playerId: winner.id,
      playerName: winner.name,
      cards: winnerSubmission.cards
    };
    for (const s of room.submissions) {
      room.discardResponses.push(...s.cards);
    }
    for (const p of room.players) {
      const needed = room.handSize - p.hand.length;
      if (needed > 0) p.hand.push(...drawResponses(room, needed));
    }
    if (winner.score >= room.winningScore) {
      room.phase = "gameover";
    } else {
      room.phase = "roundEnd";
    }
    broadcastRoom(room);
  });

  socket.on("nextRound", ({ code }) => {
    const room = rooms.get(code);
    if (!room) return;
    if (socket.id !== room.hostId && socket.id !== room.players[room.judgeIndex]?.id) return;
    if (!["roundEnd", "gameover"].includes(room.phase)) return;
    if (room.phase === "gameover") {
      // restart scores but keep room
      room.promptDeck = shuffle(deck.prompts.map((p, i) => ({ id: `p${i}`, ...p })));
      room.responseDeck = shuffle(deck.responses.map((text, i) => ({ id: `r${i}`, text })));
      room.discardPrompts = [];
      room.discardResponses = [];
      startGame(room);
    } else {
      nextRound(room);
    }
    broadcastRoom(room);
  });

  socket.on("disconnect", () => {
    for (const room of rooms.values()) {
      const player = findPlayer(room, socket.id);
      if (player) {
        removePlayer(room, socket.id);
        if (rooms.has(room.code)) broadcastRoom(room);
        break;
      }
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`CAH online server running on http://localhost:${PORT}`);
});
