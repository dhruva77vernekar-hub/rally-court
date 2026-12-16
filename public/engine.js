(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.RallyEngine = factory();
  }
}(typeof self !== 'undefined' ? self : this, () => {
  const ARENA = {
    width: 960,
    height: 540,
    paddleWidth: 15,
    paddleBaseHeight: 96,
    paddleMargin: 30,
    paddleSpeed: 575,
    ballRadius: 9,
    ballBaseSpeed: 460,
    ballSpeedPerLevel: 58,
    ballSpeedIncrement: 30,
    ballMaxSpeedBase: 960,
    ballMaxSpeedPerLevel: 45,
    winScore: 7,
    tickRate: 60,
  };

  const LEVEL_NAMES = [
    'Warmup',
    'Momentum',
    'Hazard Grid',
    'Rivalry',
    'Championship',
    'Sudden Pace',
  ];

  function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
  }

  function computeLevel(scores) {
    const totalPoints = (scores[0] || 0) + (scores[1] || 0);
    return Math.min(6, 1 + Math.floor(totalPoints / 2));
  }

  function getLevelConfig(level) {
    const idx = Math.max(0, level - 1);
    return {
      level,
      name: LEVEL_NAMES[idx] || `Overdrive ${level}`,
      serveSpeed: ARENA.ballBaseSpeed + idx * ARENA.ballSpeedPerLevel,
      maxSpeed: ARENA.ballMaxSpeedBase + idx * ARENA.ballMaxSpeedPerLevel,
      paceMultiplier: Number(((ARENA.ballBaseSpeed + idx * ARENA.ballSpeedPerLevel) / ARENA.ballBaseSpeed).toFixed(2)),
    };
  }

  function createHazardsForLevel(level) {
    const hazards = [];
    // Always have at least 1 booster and 1 trap in midfield so gameplay is lively from point 1
    hazards.push({
      id: 'b1',
      kind: 'booster', // turbo speed boost
      x: ARENA.width * 0.5,
      y: level % 2 === 1 ? 150 : 390,
      radius: 30,
      cooldown: 0,
    });

    hazards.push({
      id: 't1',
      kind: 'slow_trap', // sand/mud trap that dampens and nudges ball
      x: ARENA.width * 0.5,
      y: level % 2 === 1 ? 390 : 150,
      radius: 32,
      cooldown: 0,
    });

    if (level >= 2) {
      hazards.push({
        id: 'bmp1',
        kind: 'bumper', // solid deflection post
        x: ARENA.width * 0.37,
        y: 175 + ((level * 53) % 190),
        radius: 20,
        cooldown: 0,
      });
      hazards.push({
        id: 'bmp2',
        kind: 'bumper',
        x: ARENA.width * 0.63,
        y: 365 - ((level * 53) % 190),
        radius: 20,
        cooldown: 0,
      });
    }

    if (level >= 3) {
      hazards.push({
        id: 'warp1',
        kind: 'flip_trap', // reverses vertical trajectory!
        x: ARENA.width * 0.5,
        y: ARENA.height * 0.5,
        radius: 27,
        cooldown: 0,
      });
    }

    if (level >= 4) {
      hazards.push({
        id: 'b2',
        kind: 'booster',
        x: ARENA.width * 0.43,
        y: 110,
        radius: 25,
        cooldown: 0,
      });
      hazards.push({
        id: 'b3',
        kind: 'booster',
        x: ARENA.width * 0.57,
        y: ARENA.height - 110,
        radius: 25,
        cooldown: 0,
      });
    }

    return hazards;
  }

  function spawnPowerup(state) {
    const types = ['wide_paddle', 'shield'];
    const kind = types[Math.floor(Math.random() * types.length)];
    state.powerup = {
      kind,
      x: ARENA.width * (0.38 + Math.random() * 0.24),
      y: 95 + Math.random() * (ARENA.height - 190),
      radius: 17,
    };
  }

  function createInitialState() {
    const level = 1;
    return {
      status: 'waiting', // waiting | countdown | playing | finished
      countdown: 0,
      scores: [0, 0],
      winner: null,
      rally: 0,
      level,
      levelName: getLevelConfig(level).name,
      lastHitter: null, // 0 or 1
      hazardTimer: 0,
      powerupTimer: 4.5,
      powerup: null,
      hazards: createHazardsForLevel(level),
      paddles: [
        {
          y: (ARENA.height - ARENA.paddleBaseHeight) / 2,
          vy: 0,
          height: ARENA.paddleBaseHeight,
          wideTimer: 0,
          shield: false,
        },
        {
          y: (ARENA.height - ARENA.paddleBaseHeight) / 2,
          vy: 0,
          height: ARENA.paddleBaseHeight,
          wideTimer: 0,
          shield: false,
        },
      ],
      ball: {
        x: ARENA.width / 2,
        y: ARENA.height / 2,
        vx: 0,
        vy: 0,
        speed: ARENA.ballBaseSpeed,
        effect: 'normal', // normal | turbo | trapped | smash
      },
    };
  }

  function serveBall(state, towardIndex) {
    const cfg = getLevelConfig(state.level);
    const dir = towardIndex === 0 ? -1 : 1;
    const angle = Math.random() * 0.65 - 0.325;
    state.ball.x = ARENA.width / 2;
    state.ball.y = ARENA.height / 2;
    state.ball.speed = cfg.serveSpeed;
    state.ball.vx = Math.cos(angle) * cfg.serveSpeed * dir;
    state.ball.vy = Math.sin(angle) * cfg.serveSpeed;
    state.ball.effect = 'normal';
    state.rally = 0;
    state.lastHitter = null;
  }

  function stepGame(state, inputs, dt, onPointScored) {
    const events = [];
    const cfg = getLevelConfig(state.level);

    // Update paddle timers & movement
    for (let i = 0; i < 2; i += 1) {
      const paddle = state.paddles[i];
      if (paddle.wideTimer > 0) {
        paddle.wideTimer = Math.max(0, paddle.wideTimer - dt);
      }
      const targetHeight = paddle.wideTimer > 0
        ? Math.round(ARENA.paddleBaseHeight * 1.42)
        : ARENA.paddleBaseHeight;
      if (paddle.height !== targetHeight) {
        const center = paddle.y + paddle.height / 2;
        paddle.height = targetHeight;
        paddle.y = clamp(center - paddle.height / 2, 0, ARENA.height - paddle.height);
      }

      const prevY = paddle.y;
      const inp = inputs[i] || {};
      if (typeof inp.targetY === 'number' && Number.isFinite(inp.targetY)) {
        const desired = clamp(inp.targetY - paddle.height / 2, 0, ARENA.height - paddle.height);
        const maxStep = ARENA.paddleSpeed * 1.45 * dt;
        paddle.y += clamp(desired - paddle.y, -maxStep, maxStep);
      } else {
        const moveDir = (inp.down ? 1 : 0) - (inp.up ? 1 : 0);
        paddle.y = clamp(
          paddle.y + moveDir * ARENA.paddleSpeed * dt,
          0,
          ARENA.height - paddle.height
        );
      }
      paddle.vy = dt > 0 ? (paddle.y - prevY) / dt : 0;
    }

    if (state.status === 'countdown') {
      state.countdown -= dt;
      if (state.countdown <= 0) {
        state.countdown = 0;
        state.status = 'playing';
        serveBall(state, state.serveTo ?? 0);
        events.push({ kind: 'serve' });
      }
      return events;
    }

    if (state.status !== 'playing') {
      return events;
    }

    // Cooldowns & periodic hazard drift / powerup spawns
    for (const h of state.hazards) {
      if (h.cooldown > 0) h.cooldown = Math.max(0, h.cooldown - dt);
    }

    state.hazardTimer += dt;
    if (state.hazardTimer >= 10) {
      state.hazardTimer = 0;
      for (const h of state.hazards) {
        if (h.kind === 'bumper' || h.kind === 'booster' || h.kind === 'slow_trap') {
          const shift = (Math.random() - 0.5) * 90;
          h.y = clamp(h.y + shift, 85, ARENA.height - 85);
        }
      }
    }

    if (!state.powerup) {
      state.powerupTimer -= dt;
      if (state.powerupTimer <= 0) {
        spawnPowerup(state);
        state.powerupTimer = 7 + Math.random() * 4;
      }
    }

    const ball = state.ball;
    ball.x += ball.vx * dt;
    ball.y += ball.vy * dt;

    // Top & bottom wall bounce
    if (ball.y - ARENA.ballRadius <= 0) {
      ball.y = ARENA.ballRadius;
      ball.vy = Math.abs(ball.vy);
      events.push({ kind: 'wall', x: ball.x, y: ball.y });
    } else if (ball.y + ARENA.ballRadius >= ARENA.height) {
      ball.y = ARENA.height - ARENA.ballRadius;
      ball.vy = -Math.abs(ball.vy);
      events.push({ kind: 'wall', x: ball.x, y: ball.y });
    }

    // Check Shield Goal-Line Barrier before paddle/goal miss
    const shieldMargin = 14;
    if (ball.vx < 0 && state.paddles[0].shield && ball.x - ARENA.ballRadius <= shieldMargin) {
      state.paddles[0].shield = false;
      ball.x = shieldMargin + ARENA.ballRadius;
      ball.vx = Math.abs(ball.vx);
      events.push({ kind: 'shield_save', side: 'left', x: ball.x, y: ball.y });
    } else if (
      ball.vx > 0 &&
      state.paddles[1].shield &&
      ball.x + ARENA.ballRadius >= ARENA.width - shieldMargin
    ) {
      state.paddles[1].shield = false;
      ball.x = ARENA.width - shieldMargin - ARENA.ballRadius;
      ball.vx = -Math.abs(ball.vx);
      events.push({ kind: 'shield_save', side: 'right', x: ball.x, y: ball.y });
    }

    // Left paddle collision
    const leftX = ARENA.paddleMargin + ARENA.paddleWidth;
    const p1 = state.paddles[0];
    if (
      ball.vx < 0 &&
      ball.x - ARENA.ballRadius <= leftX &&
      ball.x >= ARENA.paddleMargin - 8 &&
      ball.y + ARENA.ballRadius >= p1.y &&
      ball.y - ARENA.ballRadius <= p1.y + p1.height
    ) {
      ball.x = leftX + ARENA.ballRadius;
      const rel = clamp((ball.y - (p1.y + p1.height / 2)) / (p1.height / 2), -1, 1);
      const angle = rel * (Math.PI / 3.2);
      const isSmash = Math.abs(p1.vy) > 290;
      const bonus = isSmash ? 85 : ARENA.ballSpeedIncrement;
      ball.speed = Math.min(cfg.maxSpeed, Math.max(cfg.serveSpeed, ball.speed + bonus));
      ball.vx = Math.cos(angle) * ball.speed;
      ball.vy = Math.sin(angle) * ball.speed + p1.vy * 0.16;
      ball.effect = isSmash ? 'smash' : 'normal';
      state.rally += 1;
      state.lastHitter = 0;
      events.push({
        kind: 'paddle',
        side: 'left',
        x: ball.x,
        y: ball.y,
        rally: state.rally,
        smash: isSmash,
      });
    }

    // Right paddle collision
    const rightX = ARENA.width - ARENA.paddleMargin - ARENA.paddleWidth;
    const p2 = state.paddles[1];
    if (
      ball.vx > 0 &&
      ball.x + ARENA.ballRadius >= rightX &&
      ball.x <= ARENA.width - ARENA.paddleMargin + 8 &&
      ball.y + ARENA.ballRadius >= p2.y &&
      ball.y - ARENA.ballRadius <= p2.y + p2.height
    ) {
      ball.x = rightX - ARENA.ballRadius;
      const rel = clamp((ball.y - (p2.y + p2.height / 2)) / (p2.height / 2), -1, 1);
      const angle = rel * (Math.PI / 3.2);
      const isSmash = Math.abs(p2.vy) > 290;
      const bonus = isSmash ? 85 : ARENA.ballSpeedIncrement;
      ball.speed = Math.min(cfg.maxSpeed, Math.max(cfg.serveSpeed, ball.speed + bonus));
      ball.vx = -Math.cos(angle) * ball.speed;
      ball.vy = Math.sin(angle) * ball.speed + p2.vy * 0.16;
      ball.effect = isSmash ? 'smash' : 'normal';
      state.rally += 1;
      state.lastHitter = 1;
      events.push({
        kind: 'paddle',
        side: 'right',
        x: ball.x,
        y: ball.y,
        rally: state.rally,
        smash: isSmash,
      });
    }

    // Midfield Boosters, Traps & Bumpers
    for (const h of state.hazards) {
      if (h.cooldown > 0) continue;
      const dx = ball.x - h.x;
      const dy = ball.y - h.y;
      const dist = Math.hypot(dx, dy);

      if (h.kind === 'bumper' && dist <= h.radius + ARENA.ballRadius) {
        const nx = dist > 0.001 ? dx / dist : 1;
        const ny = dist > 0.001 ? dy / dist : 0;
        const dot = ball.vx * nx + ball.vy * ny;
        ball.vx -= 2 * dot * nx;
        ball.vy -= 2 * dot * ny;
        // Keep horizontal momentum healthy so ball doesn't bounce vertically forever
        if (Math.abs(ball.vx) < 180) {
          ball.vx = (ball.vx >= 0 ? 1 : -1) * 240;
        }
        ball.x = h.x + nx * (h.radius + ARENA.ballRadius + 2);
        ball.y = h.y + ny * (h.radius + ARENA.ballRadius + 2);
        h.cooldown = 0.25;
        events.push({ kind: 'bumper', x: h.x, y: h.y });
      } else if (h.kind === 'booster' && dist <= h.radius + ARENA.ballRadius) {
        const mag = Math.hypot(ball.vx, ball.vy) || cfg.serveSpeed;
        const boosted = Math.min(cfg.maxSpeed * 1.12, mag * 1.28);
        const scale = boosted / mag;
        ball.vx *= scale;
        ball.vy *= scale;
        ball.speed = boosted;
        ball.effect = 'turbo';
        h.cooldown = 0.9;
        events.push({ kind: 'booster', x: h.x, y: h.y });
      } else if (h.kind === 'slow_trap' && dist <= h.radius + ARENA.ballRadius) {
        const mag = Math.hypot(ball.vx, ball.vy) || cfg.serveSpeed;
        const slowed = Math.max(300, mag * 0.66);
        const scale = slowed / mag;
        ball.vx *= scale;
        ball.vy = ball.vy * scale + (Math.random() - 0.5) * 140;
        ball.speed = slowed;
        ball.effect = 'trapped';
        h.cooldown = 1.1;
        events.push({ kind: 'trap', x: h.x, y: h.y });
      } else if (h.kind === 'flip_trap' && dist <= h.radius + ARENA.ballRadius) {
        ball.vy = -ball.vy * 1.08;
        ball.effect = 'trapped';
        h.cooldown = 0.9;
        events.push({ kind: 'flip_trap', x: h.x, y: h.y });
      }
    }

    // Power-up orb pickup
    if (state.powerup && state.lastHitter !== null) {
      const pu = state.powerup;
      if (Math.hypot(ball.x - pu.x, ball.y - pu.y) <= pu.radius + ARENA.ballRadius) {
        const owner = state.paddles[state.lastHitter];
        if (pu.kind === 'wide_paddle') {
          owner.wideTimer = 7.0;
        } else if (pu.kind === 'shield') {
          owner.shield = true;
        }
        events.push({
          kind: 'powerup',
          powerupKind: pu.kind,
          owner: state.lastHitter,
          x: pu.x,
          y: pu.y,
        });
        state.powerup = null;
      }
    }

    // Scoring
    if (ball.x + ARENA.ballRadius < 0) {
      state.scores[1] += 1;
      events.push({ kind: 'score', scorer: 1, scores: [...state.scores] });
      handleScore(state, 0, events, onPointScored);
    } else if (ball.x - ARENA.ballRadius > ARENA.width) {
      state.scores[0] += 1;
      events.push({ kind: 'score', scorer: 0, scores: [...state.scores] });
      handleScore(state, 1, events, onPointScored);
    }

    return events;
  }

  function handleScore(state, serveToIndex, events, onPointScored) {
    if (state.scores[0] >= ARENA.winScore || state.scores[1] >= ARENA.winScore) {
      state.status = 'finished';
      state.winner = state.scores[0] >= ARENA.winScore ? 0 : 1;
      state.ball.vx = 0;
      state.ball.vy = 0;
      state.ball.x = ARENA.width / 2;
      state.ball.y = ARENA.height / 2;
      if (onPointScored) onPointScored(true);
      return;
    }

    const nextLevel = computeLevel(state.scores);
    if (nextLevel > state.level) {
      state.level = nextLevel;
      state.levelName = getLevelConfig(nextLevel).name;
      state.hazards = createHazardsForLevel(nextLevel);
      events.push({ kind: 'level_up', level: nextLevel, levelName: state.levelName });
    } else {
      // Refresh hazard positions softly between points
      state.hazards = createHazardsForLevel(state.level);
    }

    state.status = 'countdown';
    state.countdown = 1.15;
    state.serveTo = serveToIndex;
    state.ball.x = ARENA.width / 2;
    state.ball.y = ARENA.height / 2;
    state.ball.vx = 0;
    state.ball.vy = 0;
    state.ball.effect = 'normal';
    if (onPointScored) onPointScored(false);
  }

  return {
    ARENA,
    getLevelConfig,
    computeLevel,
    createInitialState,
    serveBall,
    stepGame,
  };
}));
