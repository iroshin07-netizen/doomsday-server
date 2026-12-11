  const express = require("express");
const http = require("http");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);

const io = new Server(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"]
  }
});

app.get("/", (req, res) => {
  res.send("Avengers Doomsday Server is LIVE!");
});

const CHARACTERS = {
  dr_doom: { id: "dr_doom", name: "Doctor Doom", maxHp: 120, atk: 22, def: 16, skillName: "Latverian Command", skillCost: 2, skillDmg: 24, skillShield: 8 },
  scarlet_witch: { id: "scarlet_witch", name: "Scarlet Witch", maxHp: 100, atk: 28, def: 10, skillName: "Chaos Bolt", skillCost: 2, skillDmg: 30, skillShield: 0 },
  thor: { id: "thor", name: "Thor", maxHp: 130, atk: 26, def: 14, skillName: "Mjolnir Strike", skillCost: 2, skillDmg: 27, skillShield: 0 },
  thanos: { id: "thanos", name: "Thanos", maxHp: 140, atk: 25, def: 18, skillName: "Titan's Grip", skillCost: 2, skillDmg: 22, skillShield: 12 },
  kang: { id: "kang", name: "Kang", maxHp: 110, atk: 21, def: 12, skillName: "Chrono Shift", skillCost: 1, skillDmg: 16, skillShield: 10 }
};

const ACTION_CARDS = [
  { id: "repulsor", name: "Repulsor Blast", cost: 1, type: "ATTACK", value: 18 },
  { id: "pierce", name: "Vibranium Pierce", cost: 2, type: "TRUE_DAMAGE", value: 24 },
  { id: "shield", name: "Aegis Shield", cost: 1, type: "SHIELD", value: 20 },
  { id: "heal", name: "Nano Repair", cost: 2, type: "HEAL", value: 22 }
];

const rooms = {};

function drawCards(count = 4) {
  const hand = [];
  for (let i = 0; i < count; i++) {
    const card = ACTION_CARDS[Math.floor(Math.random() * ACTION_CARDS.length)];
    hand.push({ ...card, uid: Math.random().toString(36).slice(2, 9) });
  }
  return hand;
}

function getNextAliveIndex(players, currentIndex) {
  const total = players.length;
  for (let i = 1; i <= total; i++) {
    const idx = (currentIndex + i) % total;
    if (players[idx].hp > 0) return idx;
  }
  return -1;
}

function broadcastRoom(roomCode) {
  const room = rooms[roomCode];
  if (!room) return;
  io.to(roomCode).emit("gameState", room);
}

io.on("connection", (socket) => {
  socket.on("createRoom", ({ playerName, maxPlayers, characterId }) => {
    if (![2, 4, 6, 8].includes(maxPlayers)) return;
    const roomCode = Math.random().toString(36).substring(2, 6).toUpperCase();
    const char = CHARACTERS[characterId] || CHARACTERS.dr_doom;

    rooms[roomCode] = {
      roomCode,
      maxPlayers,
      status: "WAITING",
      turnIndex: 0,
      round: 1,
      winner: null,
      logs: [`Room ${roomCode} created for ${maxPlayers} players.`],
      players: [
        {
          id: socket.id,
          name: playerName || "Player 1",
          character: char,
          hp: char.maxHp,
          maxHp: char.maxHp,
          atk: char.atk,
          def: char.def,
          shield: 0,
          ap: 3,
          charges: 0,
          hand: drawCards(4)
        }
      ]
    };

    socket.join(roomCode);
    socket.emit("roomJoined", { roomCode, playerId: socket.id });
    broadcastRoom(roomCode);
  });

  socket.on("joinRoom", ({ roomCode, playerName, characterId }) => {
    const room = rooms[roomCode?.toUpperCase()];
    if (!room) return socket.emit("errorMsg", "Room nahi mila!");
    if (room.status !== "WAITING") return socket.emit("errorMsg", "Match already start ho chuka hai!");
    if (room.players.length >= room.maxPlayers) return socket.emit("errorMsg", "Room full hai!");

    const char = CHARACTERS[characterId] || CHARACTERS.thor;
    room.players.push({
      id: socket.id,
      name: playerName || `Player ${room.players.length + 1}`,
      character: char,
      hp: char.maxHp,
      maxHp: char.maxHp,
      atk: char.atk,
      def: char.def,
      shield: 0,
      ap: 3,
      charges: 0,
      hand: drawCards(4)
    });

    room.logs.push(`${playerName} (${char.name}) joined the lobby!`);
    socket.join(room.roomCode);
    socket.emit("roomJoined", { roomCode: room.roomCode, playerId: socket.id });

    if (room.players.length === room.maxPlayers) {
      room.status = "PLAYING";
      room.logs.push(`All ${room.maxPlayers} players ready! Round 1 starts.`);
    }
    broadcastRoom(room.roomCode);
  });

  socket.on("playCard", ({ roomCode, cardUid, targetId }) => {
    const room = rooms[roomCode];
    if (!room || room.status !== "PLAYING") return;

    const currentPlayer = room.players[room.turnIndex];
    if (currentPlayer.id !== socket.id) return;

    const cardIdx = currentPlayer.hand.findIndex((c) => c.uid === cardUid);
    if (cardIdx === -1) return;

    const card = currentPlayer.hand[cardIdx];
    if (currentPlayer.ap < card.cost) return socket.emit("errorMsg", "Not enough AP!");

    const target = room.players.find((p) => p.id === targetId && p.hp > 0);
    if ((card.type === "ATTACK" || card.type === "TRUE_DAMAGE") && (!target || target.id === currentPlayer.id)) {
      return socket.emit("errorMsg", "Valid opponent target select karo!");
    }

    currentPlayer.ap -= card.cost;
    currentPlayer.charges += 1;
    currentPlayer.hand.splice(cardIdx, 1);

    if (card.type === "ATTACK") {
      const raw = card.value + Math.floor(currentPlayer.atk * 0.3);
      let dmg = Math.max(5, raw - Math.floor(target.def * 0.5));
      if (target.shield > 0) {
        const absorbed = Math.min(target.shield, dmg);
        target.shield -= absorbed;
        dmg -= absorbed;
      }
      target.hp = Math.max(0, target.hp - dmg);
      room.logs.push(`${currentPlayer.name} used ${card.name} on ${target.name} for ${dmg} DMG!`);
    } else if (card.type === "TRUE_DAMAGE") {
      target.hp = Math.max(0, target.hp - card.value);
      room.logs.push(`${currentPlayer.name} pierced ${target.name} for ${card.value} True DMG!`);
    } else if (card.type === "SHIELD") {
      currentPlayer.shield += card.value;
      room.logs.push(`${currentPlayer.name} gained +${card.value} Shield!`);
    } else if (card.type === "HEAL") {
      currentPlayer.hp = Math.min(currentPlayer.maxHp, currentPlayer.hp + card.value);
      room.logs.push(`${currentPlayer.name} healed +${card.value} HP!`);
    }

    currentPlayer.hand.push(...drawCards(1));

    const alive = room.players.filter((p) => p.hp > 0);
    if (alive.length === 1) {
      room.status = "FINISHED";
      room.winner = alive[0].name;
      room.logs.push(`🏆 ${alive[0].name} wins Avengers: Doomsday Edition!`);
    }

    broadcastRoom(roomCode);
  });

  socket.on("useSkill", ({ roomCode, targetId }) => {
    const room = rooms[roomCode];
    if (!room || room.status !== "PLAYING") return;

    const currentPlayer = room.players[room.turnIndex];
    if (currentPlayer.id !== socket.id) return;

    const char = currentPlayer.character;
    if (currentPlayer.ap < char.skillCost) return socket.emit("errorMsg", "Not enough AP for Skill!");

    const target = room.players.find((p) => p.id === targetId && p.hp > 0 && p.id !== currentPlayer.id);
    if (!target) return socket.emit("errorMsg", "Select an opponent target first!");

    currentPlayer.ap -= char.skillCost;
    currentPlayer.charges += 1;

    const dmg = Math.max(5, char.skillDmg - Math.floor(target.def * 0.5));
    target.hp = Math.max(0, target.hp - dmg);
    currentPlayer.shield += char.skillShield;

    room.logs.push(`⚡ ${currentPlayer.name} used ${char.skillName} on ${target.name} (${dmg} DMG)!`);

    const alive = room.players.filter((p) => p.hp > 0);
    if (alive.length === 1) {
      room.status = "FINISHED";
      room.winner = alive[0].name;
      room.logs.push(`🏆 ${alive[0].name} wins Avengers: Doomsday Edition!`);
    }

    broadcastRoom(roomCode);
  });

  socket.on("endTurn", ({ roomCode }) => {
    const room = rooms[roomCode];
    if (!room || room.status !== "PLAYING") return;

    const currentPlayer = room.players[room.turnIndex];
    if (currentPlayer.id !== socket.id) return;

    const nextIdx = getNextAliveIndex(room.players, room.turnIndex);
    if (nextIdx <= room.turnIndex) room.round += 1;

    room.turnIndex = nextIdx;
    room.players[nextIdx].ap = 3;
    room.logs.push(`➡️ Round ${room.round}: ${room.players[nextIdx].name}'s turn!`);
    broadcastRoom(roomCode);
  });

  socket.on("disconnect", () => {
    for (const code in rooms) {
      const room = rooms[code];
      const idx = room.players.findIndex((p) => p.id === socket.id);
      if (idx !== -1) {
        room.logs.push(`${room.players[idx].name} disconnected.`);
        room.players.splice(idx, 1);
        if (room.players.length === 0) delete rooms[code];
        else broadcastRoom(code);
      }
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
