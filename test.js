const assert = require('assert');
const http = require('http');
const { createGameServer } = require('./server');
const { ARENA, computeLevel, getLevelConfig, createInitialState, stepGame } = require('./public/engine');

function httpGet(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => {
      let body = '';
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, body }));
    }).on('error', reject);
  });
}

function waitForMessage(ws, predicate, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.removeEventListener('message', onMsg);
      reject(new Error('Timed out waiting for WebSocket message'));
    }, timeoutMs);

    function onMsg(event) {
      const msg = JSON.parse(event.data);
      if (predicate(msg)) {
        clearTimeout(timer);
        ws.removeEventListener('message', onMsg);
        resolve(msg);
      }
    }
    ws.addEventListener('message', onMsg);
  });
}

function testEngineMechanics() {
  // Level & speed scaling as points increase
  assert.strictEqual(computeLevel([0, 0]), 1);
  assert.strictEqual(computeLevel([1, 1]), 2);
  assert.strictEqual(computeLevel([3, 3]), 4);
  assert(getLevelConfig(4).serveSpeed > getLevelConfig(1).serveSpeed);

  // Booster increases speed & emits booster event
  const boostState = createInitialState();
  boostState.status = 'playing';
  boostState.hazards = [{ id: 'b', kind: 'booster', x: 480, y: 270, radius: 30, cooldown: 0 }];
  boostState.ball = { x: 478, y: 270, vx: 400, vy: 0, speed: 400, effect: 'normal' };
  const boostEvents = stepGame(boostState, [{}, {}], 0.016);
  assert(boostEvents.some((e) => e.kind === 'booster'));
  assert(boostState.ball.speed > 400);
  assert.strictEqual(boostState.ball.effect, 'turbo');

  // Slow trap reduces speed & emits trap event
  const trapState = createInitialState();
  trapState.status = 'playing';
  trapState.hazards = [{ id: 't', kind: 'slow_trap', x: 480, y: 270, radius: 32, cooldown: 0 }];
  trapState.ball = { x: 478, y: 270, vx: 600, vy: 0, speed: 600, effect: 'normal' };
  const trapEvents = stepGame(trapState, [{}, {}], 0.016);
  assert(trapEvents.some((e) => e.kind === 'trap'));
  assert(trapState.ball.speed < 600);
  assert.strictEqual(trapState.ball.effect, 'trapped');

  // Flip trap reverses vy
  const flipState = createInitialState();
  flipState.status = 'playing';
  flipState.hazards = [{ id: 'f', kind: 'flip_trap', x: 480, y: 270, radius: 27, cooldown: 0 }];
  flipState.ball = { x: 478, y: 270, vx: 400, vy: 150, speed: 427, effect: 'normal' };
  const flipEvents = stepGame(flipState, [{}, {}], 0.016);
  assert(flipEvents.some((e) => e.kind === 'flip_trap'));
  assert(flipState.ball.vy < 0);

  // Wide paddle powerup expands hitter's paddle
  const puState = createInitialState();
  puState.status = 'playing';
  puState.hazards = [];
  puState.lastHitter = 0;
  puState.powerup = { kind: 'wide_paddle', x: 480, y: 270, radius: 17 };
  puState.ball = { x: 478, y: 270, vx: 400, vy: 0, speed: 400, effect: 'normal' };
  const puEvents = stepGame(puState, [{}, {}], 0.016);
  assert(puEvents.some((e) => e.kind === 'powerup'));
  assert(puState.paddles[0].wideTimer > 0);
  stepGame(puState, [{}, {}], 0.016);
  assert(puState.paddles[0].height > ARENA.paddleBaseHeight);
}

async function run() {
  testEngineMechanics();

  const { httpServer, rooms, closeAll } = createGameServer();
  await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  const { port } = httpServer.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const wsUrl = `ws://127.0.0.1:${port}`;

  try {
    const health = await httpGet(`${baseUrl}/health`);
    assert.strictEqual(health.status, 200);
    assert.strictEqual(JSON.parse(health.body).ok, true);

    const html = await httpGet(`${baseUrl}/`);
    assert.strictEqual(html.status, 200);
    assert(html.body.includes('<canvas id="arena"'));

    const engineJs = await httpGet(`${baseUrl}/engine.js`);
    assert.strictEqual(engineJs.status, 200);

    const js = await httpGet(`${baseUrl}/game.js`);
    assert.strictEqual(js.status, 200);

    const p1 = new WebSocket(wsUrl);
    await new Promise((resolve) => p1.addEventListener('open', resolve));

    const p1JoinedPromise = waitForMessage(p1, (m) => m.type === 'room_joined');
    p1.send(JSON.stringify({ type: 'create_room', isPublic: false }));
    const p1Joined = await p1JoinedPromise;
    assert.strictEqual(p1Joined.playerIndex, 0);
    assert.strictEqual(p1Joined.roomCode.length, 4);
    assert(Array.isArray(p1Joined.state.hazards) && p1Joined.state.hazards.length >= 2);

    const p2 = new WebSocket(wsUrl);
    await new Promise((resolve) => p2.addEventListener('open', resolve));

    const p1StartPromise = waitForMessage(p1, (m) => m.type === 'match_start');
    const p2JoinedPromise = waitForMessage(p2, (m) => m.type === 'room_joined');
    const p2StartPromise = waitForMessage(p2, (m) => m.type === 'match_start');

    p2.send(JSON.stringify({ type: 'join_room', roomCode: p1Joined.roomCode }));
    const [p2Joined, p1Start, p2Start] = await Promise.all([
      p2JoinedPromise,
      p1StartPromise,
      p2StartPromise,
    ]);

    assert.strictEqual(p2Joined.playerIndex, 1);
    assert.strictEqual(p1Start.state.status, 'countdown');
    assert.strictEqual(p2Start.state.status, 'countdown');

    const initialY = p1Start.state.paddles[0].y;
    p1.send(JSON.stringify({ type: 'input', up: true, down: false }));
    const movedState = await waitForMessage(
      p2,
      (m) => m.type === 'state' && m.state.paddles[0].y < initialY - 5
    );
    assert(movedState.state.paddles[0].y < initialY);

    const pongPromise = waitForMessage(p1, (m) => m.type === 'pong');
    p1.send(JSON.stringify({ type: 'ping', t: 12345 }));
    const pong = await pongPromise;
    assert.strictEqual(pong.t, 12345);

    const oppLeftPromise = waitForMessage(p1, (m) => m.type === 'opponent_left');
    p2.close();
    await oppLeftPromise;

    p1.close();
    await new Promise((r) => setTimeout(r, 80));
    assert.strictEqual(rooms.size, 0);

    const q1 = new WebSocket(wsUrl);
    const q2 = new WebSocket(wsUrl);
    await Promise.all([
      new Promise((r) => q1.addEventListener('open', r)),
      new Promise((r) => q2.addEventListener('open', r)),
    ]);

    const q1RoomP = waitForMessage(q1, (m) => m.type === 'room_joined');
    q1.send(JSON.stringify({ type: 'quick_match' }));
    const q1Room = await q1RoomP;

    const q2StartP = waitForMessage(q2, (m) => m.type === 'match_start');
    q2.send(JSON.stringify({ type: 'quick_match' }));
    const q2Start = await q2StartP;
    assert.strictEqual(q2Start.state.status, 'countdown');
    assert(rooms.has(q1Room.roomCode));

    q1.close();
    q2.close();
    console.log('All Rally Court engine, HTTP & WebSocket tests passed.');
  } finally {
    closeAll();
    httpServer.close();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
