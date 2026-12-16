const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { attachWebSocketServer } = require('./ws-server');
const { ARENA, createInitialState, stepGame } = require('./public/engine');

const PUBLIC_DIR = path.join(__dirname, 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
};

function generateRoomCode(rooms) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 100; attempt += 1) {
    let code = '';
    for (let i = 0; i < 4; i += 1) {
      code += alphabet[Math.floor(Math.random() * alphabet.length)];
    }
    if (!rooms.has(code)) return code;
  }
  return String(Date.now()).slice(-4);
}

function createGameServer() {
  const rooms = new Map();
  const clientMeta = new Map();

  const httpServer = http.createServer((req, res) => {
    const reqPath = (req.url || '/').split('?')[0];
    if (reqPath === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: true, rooms: rooms.size }));
      return;
    }

    const safeRel = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, '');
    const filePath = path.resolve(PUBLIC_DIR, safeRel);
    if (!filePath.startsWith(PUBLIC_DIR)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }

    fs.readFile(filePath, (err, content) => {
      if (err) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      res.end(content);
    });
  });

  function broadcast(room, payload) {
    const msg = JSON.stringify(payload);
    for (const player of room.players) {
      if (player && player.client.isOpen) {
        player.client.send(msg);
      }
    }
  }

  function stopRoomLoop(room) {
    if (room.intervalId) {
      clearInterval(room.intervalId);
      room.intervalId = null;
    }
  }

  function startMatch(room) {
    room.state = createInitialState();
    room.state.status = 'countdown';
    room.state.countdown = 2.2;
    room.state.serveTo = Math.random() < 0.5 ? 0 : 1;
    room.rematchVotes = [false, false];
    for (const p of room.players) {
      if (p) {
        p.input = { up: false, down: false, targetY: null };
      }
    }
    broadcast(room, { type: 'match_start', state: room.state });
    ensureRoomLoop(room);
  }

  function stepRoom(room, dt) {
    const inputs = [
      room.players[0] ? room.players[0].input : {},
      room.players[1] ? room.players[1].input : {},
    ];

    const events = stepGame(room.state, inputs, dt, (matchFinished) => {
      if (matchFinished) {
        stopRoomLoop(room);
      }
    });

    if (room.state.status === 'playing' || room.state.status === 'countdown' || events.length > 0) {
      broadcast(room, { type: 'state', state: room.state, events });
    }
  }

  function ensureRoomLoop(room) {
    if (room.intervalId) return;
    const stepMs = 1000 / ARENA.tickRate;
    room.lastTickAt = Date.now();
    room.intervalId = setInterval(() => {
      const now = Date.now();
      const dt = Math.min(0.05, (now - room.lastTickAt) / 1000);
      room.lastTickAt = now;
      stepRoom(room, dt);
    }, stepMs);
  }

  function leaveCurrentRoom(client) {
    const meta = clientMeta.get(client);
    if (!meta || !meta.roomCode) return;

    const room = rooms.get(meta.roomCode);
    meta.roomCode = null;
    meta.playerIndex = null;
    if (!room) return;

    const idx = room.players.findIndex((p) => p && p.client === client);
    if (idx !== -1) {
      room.players[idx] = null;
    }

    const remaining = room.players.filter(Boolean);
    if (remaining.length === 0) {
      stopRoomLoop(room);
      rooms.delete(room.code);
      return;
    }

    stopRoomLoop(room);
    room.state.status = 'waiting';
    broadcast(room, {
      type: 'opponent_left',
      message: 'Challenger disconnected. Waiting for a player to join.',
    });
  }

  function createRoom(client, isPublic) {
    leaveCurrentRoom(client);
    const code = generateRoomCode(rooms);
    const room = {
      code,
      isPublic: Boolean(isPublic),
      players: [
        { client, input: { up: false, down: false, targetY: null } },
        null,
      ],
      state: createInitialState(),
      rematchVotes: [false, false],
      intervalId: null,
      lastTickAt: Date.now(),
    };
    rooms.set(code, room);
    clientMeta.set(client, { roomCode: code, playerIndex: 0 });
    client.send(
      JSON.stringify({
        type: 'room_joined',
        roomCode: code,
        playerIndex: 0,
        side: 'left',
        arena: ARENA,
        state: room.state,
      })
    );
  }

  function joinRoom(client, rawCode) {
    const code = String(rawCode || '').trim().toUpperCase();
    const room = rooms.get(code);
    if (!room) {
      client.send(JSON.stringify({ type: 'error', message: `Room "${code}" not found.` }));
      return;
    }

    const emptySlot = room.players[0] === null ? 0 : room.players[1] === null ? 1 : -1;
    if (emptySlot === -1) {
      client.send(JSON.stringify({ type: 'error', message: `Room "${code}" is already full.` }));
      return;
    }

    leaveCurrentRoom(client);
    room.players[emptySlot] = { client, input: { up: false, down: false, targetY: null } };
    clientMeta.set(client, { roomCode: code, playerIndex: emptySlot });

    client.send(
      JSON.stringify({
        type: 'room_joined',
        roomCode: code,
        playerIndex: emptySlot,
        side: emptySlot === 0 ? 'left' : 'right',
        arena: ARENA,
        state: room.state,
      })
    );

    if (room.players[0] && room.players[1]) {
      startMatch(room);
    }
  }

  attachWebSocketServer(httpServer, (client) => {
    clientMeta.set(client, { roomCode: null, playerIndex: null });

    client.on('message', (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw);
      } catch {
        return;
      }

      if (msg.type === 'ping') {
        client.send(JSON.stringify({ type: 'pong', t: msg.t }));
        return;
      }

      if (msg.type === 'create_room') {
        createRoom(client, Boolean(msg.isPublic));
        return;
      }

      if (msg.type === 'join_room') {
        joinRoom(client, msg.roomCode);
        return;
      }

      if (msg.type === 'quick_match') {
        const waitingPublic = Array.from(rooms.values()).find(
          (r) => r.isPublic && (!r.players[0] || !r.players[1])
        );
        if (waitingPublic) {
          joinRoom(client, waitingPublic.code);
        } else {
          createRoom(client, true);
        }
        return;
      }

      if (msg.type === 'leave_room') {
        leaveCurrentRoom(client);
        return;
      }

      const meta = clientMeta.get(client);
      if (!meta || !meta.roomCode) return;
      const room = rooms.get(meta.roomCode);
      if (!room) return;
      const player = room.players[meta.playerIndex];
      if (!player) return;

      if (msg.type === 'input') {
        player.input.up = Boolean(msg.up);
        player.input.down = Boolean(msg.down);
        player.input.targetY = typeof msg.targetY === 'number' ? msg.targetY : null;
        return;
      }

      if (msg.type === 'rematch' && room.state.status === 'finished') {
        room.rematchVotes[meta.playerIndex] = true;
        broadcast(room, {
          type: 'rematch_status',
          votes: [...room.rematchVotes],
        });
        if (room.rematchVotes[0] && room.rematchVotes[1]) {
          startMatch(room);
        }
      }
    });

    client.on('close', () => {
      leaveCurrentRoom(client);
      clientMeta.delete(client);
    });
  });

  function closeAll() {
    for (const room of rooms.values()) {
      stopRoomLoop(room);
    }
    rooms.clear();
  }

  return { httpServer, rooms, closeAll, ARENA };
}

function getLanUrls(port) {
  const urls = [];
  const interfaces = os.networkInterfaces();
  for (const entries of Object.values(interfaces)) {
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.family === 'IPv4' && !entry.internal) {
        urls.push(`http://${entry.address}:${port}`);
      }
    }
  }
  return urls;
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  const { httpServer, closeAll } = createGameServer();

  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`Rally Court server listening on:`);
    console.log(`  Localhost: http://localhost:${port}`);
    for (const lanUrl of getLanUrls(port)) {
      console.log(`  LAN Wi-Fi: ${lanUrl}`);
    }
  });

  process.on('SIGINT', () => {
    closeAll();
    httpServer.close(() => process.exit(0));
  });
}

module.exports = { createGameServer, ARENA };
