(() => {
  const { ARENA, createInitialState, stepGame } = window.RallyEngine;

  const COURT_THEMES = {
    emerald: {
      surface: '#14453d',
      surfaceAlt: '#113b34',
      line: 'rgba(245, 240, 230, 0.42)',
      lineSoft: 'rgba(245, 240, 230, 0.14)',
      p1: '#d95d39',
      p2: '#3b82f6',
      ball: '#fcfaf5',
      ballTurbo: '#f59e0b',
      ballTrapped: '#a3a3a3',
      ballShadow: 'rgba(6, 20, 17, 0.45)',
      trail: 'rgba(252, 250, 245, ',
      booster: '#eab308',
      trap: '#b91c1c',
      flip: '#7c3aed',
      bumper: '#e7dfd1',
      callout: '#fef3c7',
    },
    clay: {
      surface: '#9a3e28',
      surfaceAlt: '#853320',
      line: 'rgba(253, 246, 238, 0.48)',
      lineSoft: 'rgba(253, 246, 238, 0.16)',
      p1: '#f59e0b',
      p2: '#0f766e',
      ball: '#fffbeb',
      ballTurbo: '#fbbf24',
      ballTrapped: '#cbd5e1',
      ballShadow: 'rgba(38, 15, 10, 0.42)',
      trail: 'rgba(255, 251, 235, ',
      booster: '#facc15',
      trap: '#334155',
      flip: '#0d9488',
      bumper: '#fef3c7',
      callout: '#fef3c7',
    },
    paper: {
      surface: '#f5f1e8',
      surfaceAlt: '#ece6d9',
      line: 'rgba(30, 36, 43, 0.28)',
      lineSoft: 'rgba(30, 36, 43, 0.1)',
      p1: '#dc2626',
      p2: '#1d4ed8',
      ball: '#18181b',
      ballTurbo: '#d97706',
      ballTrapped: '#71717a',
      ballShadow: 'rgba(24, 24, 27, 0.22)',
      trail: 'rgba(24, 24, 27, ',
      booster: '#d97706',
      trap: '#991b1b',
      flip: '#4338ca',
      bumper: '#3f3f46',
      callout: '#18181b',
    },
  };

  let activeThemeName = 'emerald';
  let theme = COURT_THEMES.emerald;

  const canvas = document.getElementById('arena');
  const ctx = canvas.getContext('2d');

  const overlay = document.getElementById('overlay');
  const lobbyView = document.getElementById('lobbyView');
  const waitingView = document.getElementById('waitingView');
  const endView = document.getElementById('endView');

  const lobbyStatus = document.getElementById('lobbyStatus');
  const waitingCode = document.getElementById('waitingCode');
  const roomPill = document.getElementById('roomPill');
  const roomCodeLabel = document.getElementById('roomCodeLabel');
  const pingPill = document.getElementById('pingPill');
  const pingLabel = document.getElementById('pingLabel');
  const leaveBtn = document.getElementById('leaveBtn');
  const soundBtn = document.getElementById('soundBtn');
  const controlsText = document.getElementById('controlsText');

  const scoreLeftEl = document.getElementById('scoreLeft');
  const scoreRightEl = document.getElementById('scoreRight');
  const pipsLeftEl = document.getElementById('pipsLeft');
  const pipsRightEl = document.getElementById('pipsRight');
  const levelLabel = document.getElementById('levelLabel');
  const rallyLabel = document.getElementById('rallyLabel');
  const speedLabel = document.getElementById('speedLabel');
  const p1Tag = document.getElementById('p1Tag');
  const p2Tag = document.getElementById('p2Tag');
  const winnerTitle = document.getElementById('winnerTitle');
  const finalScoreText = document.getElementById('finalScoreText');
  const rematchStatus = document.getElementById('rematchStatus');

  let mode = 'idle'; // idle | online | local | ai
  let ws = null;
  let myIndex = 0;
  let currentRoomCode = null;
  let pingTimer = null;
  let soundEnabled = true;
  let audioCtx = null;

  const keys = new Set();
  let pointerTargetY = null;
  let pointerActive = false;
  let localPointerTargets = [null, null];

  const trail = [];
  const particles = [];
  const rings = [];
  const callouts = [];
  let activeBanner = null; // { text, color, life, maxLife }
  let shakeTime = 0;
  let clock = 0;

  let state = createInitialState();

  function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
  }

  function setTheme(name) {
    if (!COURT_THEMES[name]) return;
    activeThemeName = name;
    theme = COURT_THEMES[name];
    document.body.setAttribute('data-theme', name);
    document.querySelectorAll('.theme-chip').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.setTheme === name);
    });
  }

  function buildPips() {
    pipsLeftEl.innerHTML = '';
    pipsRightEl.innerHTML = '';
    for (let i = 0; i < ARENA.winScore; i += 1) {
      const pipL = document.createElement('span');
      pipL.className = 'pip';
      pipsLeftEl.appendChild(pipL);

      const pipR = document.createElement('span');
      pipR.className = 'pip';
      pipsRightEl.appendChild(pipR);
    }
  }

  function updatePips() {
    const leftPips = pipsLeftEl.children;
    const rightPips = pipsRightEl.children;
    for (let i = 0; i < ARENA.winScore; i += 1) {
      if (leftPips[i]) {
        leftPips[i].className = i < state.scores[0] ? 'pip filled left' : 'pip';
      }
      if (rightPips[i]) {
        const rightThreshold = ARENA.winScore - 1 - i;
        rightPips[i].className = rightThreshold < state.scores[1] ? 'pip filled right' : 'pip';
      }
    }
  }

  function ensureAudio() {
    if (!soundEnabled) return null;
    if (!audioCtx) {
      const AudioCtor = window.AudioContext || window.webkitAudioContext;
      if (AudioCtor) audioCtx = new AudioCtor();
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playTone(freq, duration = 0.06, type = 'triangle', gainVal = 0.06) {
    const ac = ensureAudio();
    if (!ac) return;
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, ac.currentTime);
    gain.gain.setValueAtTime(gainVal, ac.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + duration);
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start();
    osc.stop(ac.currentTime + duration);
  }

  function spawnParticles(x, y, color, count = 12) {
    for (let i = 0; i < count; i += 1) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 70 + Math.random() * 230;
      particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        size: 3 + Math.random() * 3.5,
        rot: Math.random() * Math.PI,
        life: 0.45,
        maxLife: 0.45,
        color,
      });
    }
  }

  function spawnRing(x, y, color, maxRadius = 44) {
    rings.push({ x, y, radius: 6, maxRadius, life: 0.3, maxLife: 0.3, color });
  }

  function spawnCallout(x, y, text) {
    callouts.push({ x, y, text, life: 1.15, maxLife: 1.15 });
  }

  function showBanner(text, color) {
    activeBanner = { text, color, life: 1.5, maxLife: 1.5 };
  }

  function handleEvents(events) {
    if (!events) return;
    for (const ev of events) {
      if (ev.kind === 'paddle') {
        const color = ev.side === 'left' ? theme.p1 : theme.p2;
        spawnParticles(ev.x, ev.y, color, ev.smash ? 18 : 11);
        spawnRing(ev.x, ev.y, color, ev.smash ? 56 : 40);
        playTone(ev.smash ? 680 : ev.side === 'left' ? 480 : 560, 0.06, 'triangle', 0.08);
        if (ev.smash) {
          spawnCallout(ev.x, Math.max(55, ev.y - 26), 'SMASH!');
          showBanner('SMASH RETURN!', color);
        } else if (ev.rally && ev.rally % 5 === 0) {
          spawnCallout(ARENA.width / 2, 74, `RALLY ×${ev.rally}`);
        }
      } else if (ev.kind === 'wall') {
        spawnParticles(ev.x, ev.y, theme.ball, 6);
        playTone(290, 0.04, 'sine', 0.045);
      } else if (ev.kind === 'booster') {
        spawnParticles(ev.x, ev.y, theme.booster, 18);
        spawnRing(ev.x, ev.y, theme.booster, 58);
        spawnCallout(ev.x, ev.y - 26, 'TURBO BOOST!');
        showBanner('BALL HIT BOOSTER · SPEED +28%', theme.booster);
        playTone(760, 0.09, 'sine', 0.07);
      } else if (ev.kind === 'trap') {
        spawnParticles(ev.x, ev.y, theme.trap, 16);
        spawnRing(ev.x, ev.y, theme.trap, 52);
        spawnCallout(ev.x, ev.y - 26, 'SLOW TRAP!');
        showBanner('BALL HIT SLOW TRAP · SPEED REDUCED', theme.trap);
        playTone(170, 0.11, 'triangle', 0.07);
      } else if (ev.kind === 'flip_trap') {
        spawnParticles(ev.x, ev.y, theme.flip, 16);
        spawnRing(ev.x, ev.y, theme.flip, 56);
        spawnCallout(ev.x, ev.y - 26, 'WARP TRAP!');
        showBanner('BALL HIT WARP TRAP · TRAJECTORY FLIPPED', theme.flip);
        playTone(390, 0.09, 'sawtooth', 0.05);
      } else if (ev.kind === 'bumper') {
        spawnParticles(ev.x, ev.y, theme.bumper, 10);
        spawnRing(ev.x, ev.y, theme.bumper, 42);
        playTone(340, 0.05, 'square', 0.04);
      } else if (ev.kind === 'powerup') {
        const label = ev.powerupKind === 'wide_paddle' ? 'WIDE PADDLE!' : 'GOAL SHIELD!';
        spawnParticles(ev.x, ev.y, theme.booster, 18);
        spawnCallout(ev.x, ev.y - 26, label);
        showBanner(`ADVANTAGE: P${ev.owner + 1} GOT ${label}`, theme.booster);
        playTone(640, 0.1, 'sine', 0.07);
      } else if (ev.kind === 'shield_save') {
        spawnParticles(ev.x, ev.y, theme.p1, 16);
        spawnRing(ev.x, ev.y, theme.ball, 54);
        spawnCallout(ev.x, ev.y - 20, 'SHIELD SAVE!');
        showBanner('GOAL SHIELD BLOCKED THE SHOT!', theme.p1);
        playTone(540, 0.12, 'triangle', 0.08);
      } else if (ev.kind === 'level_up') {
        spawnCallout(ARENA.width / 2, ARENA.height * 0.32, `LEVEL ${ev.level} · ${ev.levelName.toUpperCase()}`);
        showBanner(`LEVEL ${ev.level}: ${ev.levelName.toUpperCase()} · FASTER BALL`, theme.booster);
        playTone(587, 0.14, 'sine', 0.08);
      } else if (ev.kind === 'score') {
        shakeTime = 0.2;
        const pointX = ev.scorer === 0 ? ARENA.width * 0.25 : ARENA.width * 0.75;
        spawnCallout(pointX, ARENA.height / 2 - 20, 'POINT!');
        playTone(220, 0.16, 'triangle', 0.08);
      } else if (ev.kind === 'serve') {
        playTone(420, 0.07, 'sine', 0.05);
      }
    }
  }

  function showView(viewName) {
    lobbyView.classList.toggle('hidden', viewName !== 'lobby');
    waitingView.classList.toggle('hidden', viewName !== 'waiting');
    endView.classList.toggle('hidden', viewName !== 'end');
    overlay.classList.toggle('hidden', viewName === 'none');
  }

  function updateHud() {
    scoreLeftEl.textContent = String(state.scores[0]);
    scoreRightEl.textContent = String(state.scores[1]);
    levelLabel.textContent = String(state.level || 1);
    rallyLabel.textContent = String(state.rally || 0);
    const pace = (state.ball?.speed || ARENA.ballBaseSpeed) / ARENA.ballBaseSpeed;
    speedLabel.textContent = `${pace.toFixed(1)}×`;
    updatePips();

    const isOnline = mode === 'online';
    roomPill.classList.toggle('hidden', !isOnline || !currentRoomCode);
    pingPill.classList.toggle('hidden', !isOnline);
    leaveBtn.classList.toggle('hidden', mode === 'idle');

    if (currentRoomCode) {
      roomCodeLabel.textContent = currentRoomCode;
      waitingCode.textContent = currentRoomCode;
    }

    if (mode === 'online') {
      p1Tag.textContent = myIndex === 0 ? 'You (Left)' : 'Challenger';
      p2Tag.textContent = myIndex === 1 ? 'You (Right)' : 'Challenger';
      controlsText.innerHTML = 'Online Controls: <strong>W / S</strong>, <strong>↑ / ↓</strong>, or drag inside the court';
    } else if (mode === 'local') {
      p1Tag.textContent = 'P1 (W/S)';
      p2Tag.textContent = 'P2 (↑/↓)';
      controlsText.innerHTML = 'Local 2-Player: Left uses <strong>W / S</strong> · Right uses <strong>↑ / ↓</strong>';
    } else if (mode === 'ai') {
      p1Tag.textContent = 'You';
      p2Tag.textContent = 'CPU';
      controlsText.innerHTML = 'Solo Practice: <strong>W / S</strong>, <strong>↑ / ↓</strong>, or drag inside the court';
    } else {
      p1Tag.textContent = 'Player 1';
      p2Tag.textContent = 'Player 2';
    }
  }

  function connectSocket(onReady) {
    if (ws && ws.readyState === WebSocket.OPEN) {
      onReady();
      return;
    }
    if (ws) {
      ws.close();
    }

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}`;
    ws = new WebSocket(url);
    lobbyStatus.textContent = 'Connecting to server...';

    ws.addEventListener('open', () => {
      lobbyStatus.textContent = '';
      if (pingTimer) clearInterval(pingTimer);
      pingTimer = setInterval(() => {
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'ping', t: performance.now() }));
        }
      }, 2000);
      ws.send(JSON.stringify({ type: 'ping', t: performance.now() }));
      onReady();
    });

    ws.addEventListener('message', (event) => {
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }

      if (msg.type === 'pong') {
        const rtt = Math.max(1, Math.round(performance.now() - msg.t));
        pingLabel.textContent = String(rtt);
        return;
      }

      if (msg.type === 'error') {
        lobbyStatus.textContent = msg.message;
        return;
      }

      if (msg.type === 'room_joined') {
        mode = 'online';
        currentRoomCode = msg.roomCode;
        myIndex = msg.playerIndex;
        state = msg.state;
        trail.length = 0;
        updateHud();
        showView(state.status === 'waiting' ? 'waiting' : 'none');
        return;
      }

      if (msg.type === 'match_start') {
        state = msg.state;
        trail.length = 0;
        rematchStatus.textContent = '';
        updateHud();
        showView('none');
        return;
      }

      if (msg.type === 'state') {
        state = msg.state;
        handleEvents(msg.events);
        updateHud();
        if (state.status === 'finished') {
          showEndScreen();
        }
        return;
      }

      if (msg.type === 'rematch_status') {
        const oppVote = msg.votes[myIndex === 0 ? 1 : 0];
        const myVote = msg.votes[myIndex];
        if (oppVote && !myVote) {
          rematchStatus.textContent = 'Challenger requested a rematch!';
        } else if (myVote && !oppVote) {
          rematchStatus.textContent = 'Waiting for challenger to accept rematch...';
        }
        return;
      }

      if (msg.type === 'opponent_left') {
        state = createInitialState();
        updateHud();
        lobbyStatus.textContent = msg.message;
        showView('waiting');
      }
    });

    ws.addEventListener('close', () => {
      if (pingTimer) {
        clearInterval(pingTimer);
        pingTimer = null;
      }
      if (mode === 'online') {
        lobbyStatus.textContent = 'Disconnected from server.';
        returnToLobby(false);
      }
    });
  }

  function showEndScreen() {
    const leftWon = state.winner === 0;
    if (mode === 'online') {
      winnerTitle.textContent = state.winner === myIndex ? 'Victory on the Court!' : 'Challenger Takes the Match!';
    } else if (mode === 'ai') {
      winnerTitle.textContent = leftWon ? 'You Beat the CPU!' : 'CPU Takes the Match!';
    } else {
      winnerTitle.textContent = leftWon ? 'Player 1 Wins!' : 'Player 2 Wins!';
    }
    finalScoreText.textContent = `Final Score: ${state.scores[0]} – ${state.scores[1]} · Level ${state.level}`;
    rematchStatus.textContent = '';
    showView('end');
  }

  function returnToLobby(notifyServer = true) {
    if (notifyServer && ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'leave_room' }));
    }
    mode = 'idle';
    currentRoomCode = null;
    state = createInitialState();
    trail.length = 0;
    updateHud();
    showView('lobby');
  }

  function startOffline(selectedMode) {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'leave_room' }));
    }
    mode = selectedMode;
    currentRoomCode = null;
    state = createInitialState();
    state.status = 'countdown';
    state.countdown = 1.6;
    state.serveTo = Math.random() < 0.5 ? 0 : 1;
    trail.length = 0;
    lobbyStatus.textContent = '';
    updateHud();
    showView('none');
  }

  function stepOffline(dt) {
    const p1Input = {
      up: keys.has('KeyW') || keys.has('KeyQ') || (mode === 'ai' && keys.has('ArrowUp')),
      down: keys.has('KeyS') || keys.has('KeyA') || (mode === 'ai' && keys.has('ArrowDown')),
      targetY: mode === 'ai' && pointerActive
        ? pointerTargetY
        : mode === 'local'
          ? localPointerTargets[0]
          : null,
    };

    let p2Input = { up: false, down: false, targetY: null };
    if (mode === 'local') {
      p2Input = {
        up: keys.has('ArrowUp') || keys.has('KeyI'),
        down: keys.has('ArrowDown') || keys.has('KeyK'),
        targetY: localPointerTargets[1],
      };
    } else if (mode === 'ai') {
      const targetCenter = state.ball.vx > 0 ? state.ball.y : ARENA.height / 2;
      const paddleCenter = state.paddles[1].y + state.paddles[1].height / 2;
      const diff = targetCenter - paddleCenter;
      p2Input = {
        up: diff < -12,
        down: diff > 12,
        targetY: null,
      };
    }

    const events = stepGame(state, [p1Input, p2Input], dt, (matchFinished) => {
      if (matchFinished) {
        showEndScreen();
      }
    });

    handleEvents(events);
    updateHud();
  }

  function sendOnlineInput() {
    if (mode !== 'online' || !ws || ws.readyState !== WebSocket.OPEN) return;
    const up = keys.has('KeyW') || keys.has('ArrowUp');
    const down = keys.has('KeyS') || keys.has('ArrowDown');
    ws.send(
      JSON.stringify({
        type: 'input',
        up,
        down,
        targetY: pointerActive ? pointerTargetY : null,
      })
    );
  }

  function drawCourt() {
    ctx.fillStyle = theme.surface;
    ctx.fillRect(0, 0, ARENA.width / 2, ARENA.height);
    ctx.fillStyle = theme.surfaceAlt;
    ctx.fillRect(ARENA.width / 2, 0, ARENA.width / 2, ARENA.height);

    const pad = 16;
    ctx.strokeStyle = theme.line;
    ctx.lineWidth = 2.5;
    ctx.strokeRect(pad, pad, ARENA.width - pad * 2, ARENA.height - pad * 2);

    ctx.strokeStyle = theme.lineSoft;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(pad, ARENA.height / 2);
    ctx.lineTo(ARENA.width - pad, ARENA.height / 2);
    ctx.moveTo(ARENA.width * 0.25, pad);
    ctx.lineTo(ARENA.width * 0.25, ARENA.height - pad);
    ctx.moveTo(ARENA.width * 0.75, pad);
    ctx.lineTo(ARENA.width * 0.75, ARENA.height - pad);
    ctx.stroke();

    ctx.strokeStyle = theme.line;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(ARENA.width / 2, ARENA.height / 2, 64, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = theme.line;
    ctx.lineWidth = 4;
    ctx.setLineDash([10, 8]);
    ctx.beginPath();
    ctx.moveTo(ARENA.width / 2, pad);
    ctx.lineTo(ARENA.width / 2, ARENA.height - pad);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = theme.line;
    ctx.beginPath();
    ctx.arc(ARENA.width / 2, pad, 5, 0, Math.PI * 2);
    ctx.arc(ARENA.width / 2, ARENA.height - pad, 5, 0, Math.PI * 2);
    ctx.fill();

    // Subtle level watermark in court corner
    ctx.fillStyle = theme.lineSoft;
    ctx.font = '800 13px "Plus Jakarta Sans", Inter, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`LVL ${state.level} · ${(state.levelName || '').toUpperCase()}`, 28, 38);
  }

  function drawHazards() {
    const pulse = 1 + Math.sin(clock * 4) * 0.06;

    for (const h of state.hazards || []) {
      ctx.save();
      ctx.translate(h.x, h.y);
      ctx.globalAlpha = h.cooldown > 0 ? 0.45 : 0.96;

      if (h.kind === 'booster') {
        ctx.scale(pulse, pulse);
        ctx.fillStyle = 'rgba(234, 179, 8, 0.28)';
        ctx.strokeStyle = theme.booster;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(0, 0, h.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Double chevron speed icon
        ctx.strokeStyle = theme.booster;
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        ctx.moveTo(-9, -9);
        ctx.lineTo(-1, -2);
        ctx.lineTo(-9, 5);
        ctx.moveTo(1, -9);
        ctx.lineTo(9, -2);
        ctx.lineTo(1, 5);
        ctx.stroke();

        ctx.fillStyle = theme.booster;
        ctx.font = '900 10px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('BOOST', 0, h.radius + 14);
      } else if (h.kind === 'slow_trap') {
        ctx.fillStyle = 'rgba(185, 28, 28, 0.26)';
        ctx.strokeStyle = theme.trap;
        ctx.lineWidth = 2.8;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.arc(0, 0, h.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = activeThemeName === 'paper' ? '#991b1b' : '#fecaca';
        ctx.font = '900 11px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('TRAP', 0, 0);

        ctx.fillStyle = activeThemeName === 'paper' ? '#991b1b' : '#fca5a5';
        ctx.font = '900 10px Inter, sans-serif';
        ctx.fillText('SLOW', 0, h.radius + 14);
      } else if (h.kind === 'flip_trap') {
        ctx.save();
        ctx.rotate(clock * 1.8);
        ctx.fillStyle = 'rgba(124, 58, 237, 0.25)';
        ctx.strokeStyle = theme.flip;
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        ctx.arc(0, 0, h.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(-9, -4);
        ctx.lineTo(9, 4);
        ctx.moveTo(-4, 9);
        ctx.lineTo(4, -9);
        ctx.stroke();
        ctx.restore();

        ctx.fillStyle = activeThemeName === 'paper' ? '#4338ca' : '#ddd6fe';
        ctx.font = '900 10px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('WARP TRAP', 0, h.radius + 14);
      } else if (h.kind === 'bumper') {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.24)';
        ctx.beginPath();
        ctx.arc(2, 3, h.radius, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = theme.bumper;
        ctx.beginPath();
        ctx.arc(0, 0, h.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = theme.p1;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(0, 0, h.radius - 5, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.restore();
    }

    if (state.powerup) {
      const pu = state.powerup;
      ctx.save();
      ctx.translate(pu.x, pu.y + Math.sin(clock * 5) * 4);
      ctx.fillStyle = theme.booster;
      ctx.beginPath();
      ctx.arc(0, 0, pu.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      ctx.fillStyle = '#18181b';
      ctx.font = '900 12px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(pu.kind === 'wide_paddle' ? 'W+' : 'S', 0, 1);

      ctx.fillStyle = theme.callout;
      ctx.font = '800 10px Inter, sans-serif';
      ctx.fillText(pu.kind === 'wide_paddle' ? 'WIDE' : 'SHIELD', 0, pu.radius + 13);
      ctx.restore();
    }
  }

  function drawShields() {
    if (state.paddles[0].shield) {
      ctx.strokeStyle = theme.p1;
      ctx.lineWidth = 4;
      ctx.setLineDash([12, 6]);
      ctx.beginPath();
      ctx.moveTo(14, 24);
      ctx.lineTo(14, ARENA.height - 24);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (state.paddles[1].shield) {
      ctx.strokeStyle = theme.p2;
      ctx.lineWidth = 4;
      ctx.setLineDash([12, 6]);
      ctx.beginPath();
      ctx.moveTo(ARENA.width - 14, 24);
      ctx.lineTo(ARENA.width - 14, ARENA.height - 24);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  function drawPaddle(x, paddle, color) {
    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.24)';
    ctx.beginPath();
    ctx.roundRect(x + 3, paddle.y + 4, ARENA.paddleWidth, paddle.height, 8);
    ctx.fill();

    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(x, paddle.y, ARENA.paddleWidth, paddle.height, 8);
    ctx.fill();

    if (paddle.wideTimer > 0) {
      ctx.strokeStyle = theme.booster;
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }

    ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.beginPath();
    ctx.roundRect(x + 3, paddle.y + 8, 3, paddle.height - 16, 2);
    ctx.fill();
    ctx.restore();
  }

  function render(dt) {
    clock += dt;
    if (shakeTime > 0) {
      shakeTime = Math.max(0, shakeTime - dt);
    }

    if (state.status === 'playing') {
      trail.push({ x: state.ball.x, y: state.ball.y });
      if (trail.length > 10) trail.shift();
    } else {
      trail.length = 0;
    }

    for (let i = particles.length - 1; i >= 0; i -= 1) {
      const p = particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.96;
      p.vy *= 0.96;
      p.life -= dt;
      if (p.life <= 0) particles.splice(i, 1);
    }

    for (let i = rings.length - 1; i >= 0; i -= 1) {
      const r = rings[i];
      r.life -= dt;
      const progress = 1 - Math.max(0, r.life / r.maxLife);
      r.radius = 6 + progress * (r.maxRadius - 6);
      if (r.life <= 0) rings.splice(i, 1);
    }

    for (let i = callouts.length - 1; i >= 0; i -= 1) {
      const c = callouts[i];
      c.y -= 28 * dt;
      c.life -= dt;
      if (c.life <= 0) callouts.splice(i, 1);
    }

    ctx.save();
    if (shakeTime > 0) {
      const mag = (shakeTime / 0.2) * 5;
      ctx.translate((Math.random() - 0.5) * mag * 2, (Math.random() - 0.5) * mag * 2);
    }

    drawCourt();
    drawHazards();
    drawShields();

    for (const r of rings) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, r.life / r.maxLife) * 0.55;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    drawPaddle(ARENA.paddleMargin, state.paddles[0], theme.p1);
    drawPaddle(ARENA.width - ARENA.paddleMargin - ARENA.paddleWidth, state.paddles[1], theme.p2);

    for (let i = 0; i < trail.length; i += 1) {
      const t = trail[i];
      const frac = (i + 1) / trail.length;
      const alpha = frac * 0.24;
      const radius = ARENA.ballRadius * (0.4 + frac * 0.55);
      ctx.fillStyle = `${theme.trail}${alpha})`;
      ctx.beginPath();
      ctx.arc(t.x, t.y, radius, 0, Math.PI * 2);
      ctx.fill();
    }

    if (state.status === 'playing' || state.status === 'countdown') {
      ctx.fillStyle = theme.ballShadow;
      ctx.beginPath();
      ctx.arc(state.ball.x + 3, state.ball.y + 4, ARENA.ballRadius, 0, Math.PI * 2);
      ctx.fill();

      const ballColor = state.ball.effect === 'turbo' || state.ball.effect === 'smash'
        ? theme.ballTurbo
        : state.ball.effect === 'trapped'
          ? theme.ballTrapped
          : theme.ball;

      ctx.fillStyle = ballColor;
      ctx.beginPath();
      ctx.arc(state.ball.x, state.ball.y, ARENA.ballRadius, 0, Math.PI * 2);
      ctx.fill();
    }

    for (const p of particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size);
      ctx.restore();
    }

    for (const c of callouts) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, c.life / c.maxLife);
      ctx.fillStyle = theme.callout;
      ctx.font = '800 18px "Plus Jakarta Sans", Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(c.text, c.x, c.y);
      ctx.restore();
    }

    if (activeBanner) {
      activeBanner.life -= dt;
      if (activeBanner.life <= 0) {
        activeBanner = null;
      } else {
        ctx.save();
        ctx.globalAlpha = Math.min(1, activeBanner.life * 2);
        const text = activeBanner.text;
        ctx.font = '800 13px "Plus Jakarta Sans", Inter, sans-serif';
        const pillW = ctx.measureText(text).width + 32;
        const pillX = ARENA.width / 2 - pillW / 2;
        const pillY = 24;
        ctx.fillStyle = 'rgba(18, 22, 28, 0.85)';
        ctx.beginPath();
        ctx.roundRect(pillX, pillY, pillW, 28, 14);
        ctx.fill();
        ctx.strokeStyle = activeBanner.color;
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.fillStyle = '#fcfaf5';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, ARENA.width / 2, pillY + 14);
        ctx.restore();
      }
    }

    if (state.status === 'countdown' && state.countdown > 0) {
      const num = Math.ceil(state.countdown);
      ctx.fillStyle = theme.surfaceAlt;
      ctx.beginPath();
      ctx.arc(ARENA.width / 2, ARENA.height / 2, 34, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = theme.line;
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = activeThemeName === 'paper' ? '#18181b' : '#fcfaf5';
      ctx.font = '800 32px "Plus Jakarta Sans", Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(num), ARENA.width / 2, ARENA.height / 2 + 1);
    }

    ctx.restore();
  }

  let lastFrame = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - lastFrame) / 1000);
    lastFrame = now;

    if (mode === 'local' || mode === 'ai') {
      stepOffline(dt);
    } else if (mode === 'online') {
      sendOnlineInput();
    }

    render(dt);
    requestAnimationFrame(frame);
  }

  window.addEventListener('keydown', (e) => {
    if (['ArrowUp', 'ArrowDown', 'KeyW', 'KeyS', 'KeyQ', 'KeyA', 'KeyI', 'KeyK'].includes(e.code)) {
      if (document.activeElement && document.activeElement.tagName === 'INPUT') return;
      e.preventDefault();
      keys.add(e.code);
      pointerActive = false;
      localPointerTargets = [null, null];
    }
  });

  window.addEventListener('keyup', (e) => {
    keys.delete(e.code);
  });

  function updatePointer(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const scaleX = ARENA.width / rect.width;
    const scaleY = ARENA.height / rect.height;
    const x = clamp((clientX - rect.left) * scaleX, 0, ARENA.width);
    const y = clamp((clientY - rect.top) * scaleY, 0, ARENA.height);
    if (mode === 'local') {
      const sideIdx = x < ARENA.width / 2 ? 0 : 1;
      localPointerTargets[sideIdx] = y;
    } else {
      pointerTargetY = y;
      pointerActive = true;
    }
  }

  canvas.addEventListener('pointerdown', (e) => {
    ensureAudio();
    updatePointer(e.clientX, e.clientY);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.buttons > 0 || e.pointerType === 'touch') {
      updatePointer(e.clientX, e.clientY);
    }
  });
  window.addEventListener('pointerup', () => {
    pointerActive = false;
    localPointerTargets = [null, null];
  });

  document.querySelectorAll('.theme-chip').forEach((btn) => {
    btn.addEventListener('click', () => setTheme(btn.dataset.setTheme));
  });

  document.getElementById('createRoomBtn').addEventListener('click', () => {
    ensureAudio();
    connectSocket(() => ws.send(JSON.stringify({ type: 'create_room', isPublic: false })));
  });

  document.getElementById('quickMatchBtn').addEventListener('click', () => {
    ensureAudio();
    connectSocket(() => ws.send(JSON.stringify({ type: 'quick_match' })));
  });

  document.getElementById('joinForm').addEventListener('submit', (e) => {
    e.preventDefault();
    ensureAudio();
    const code = document.getElementById('joinInput').value.trim().toUpperCase();
    if (!code) {
      lobbyStatus.textContent = 'Enter a 4-letter room code.';
      return;
    }
    connectSocket(() => ws.send(JSON.stringify({ type: 'join_room', roomCode: code })));
  });

  document.getElementById('localBtn').addEventListener('click', () => {
    ensureAudio();
    startOffline('local');
  });

  document.getElementById('aiBtn').addEventListener('click', () => {
    ensureAudio();
    startOffline('ai');
  });

  document.getElementById('rematchBtn').addEventListener('click', () => {
    if (mode === 'online' && ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'rematch' }));
      rematchStatus.textContent = 'Rematch requested...';
    } else if (mode === 'local' || mode === 'ai') {
      startOffline(mode);
    }
  });

  document.getElementById('backLobbyBtn').addEventListener('click', () => returnToLobby(true));
  document.getElementById('cancelWaitBtn').addEventListener('click', () => returnToLobby(true));
  leaveBtn.addEventListener('click', () => returnToLobby(true));

  soundBtn.addEventListener('click', () => {
    soundEnabled = !soundEnabled;
    soundBtn.textContent = soundEnabled ? 'Sound: On' : 'Sound: Off';
  });

  function copyInviteLink(btn) {
    if (!currentRoomCode) return;
    const link = `${window.location.origin}/?room=${currentRoomCode}`;
    navigator.clipboard?.writeText(link).then(() => {
      const orig = btn.textContent;
      btn.textContent = 'Copied!';
      setTimeout(() => {
        btn.textContent = orig;
      }, 1400);
    }).catch(() => {});
  }

  document.getElementById('copyLinkBtn').addEventListener('click', (e) => copyInviteLink(e.target));
  document.getElementById('copyWaitingBtn').addEventListener('click', (e) => copyInviteLink(e.target));

  const params = new URLSearchParams(window.location.search);
  const urlRoom = params.get('room');
  if (urlRoom) {
    const clean = urlRoom.trim().toUpperCase();
    document.getElementById('joinInput').value = clean;
    connectSocket(() => ws.send(JSON.stringify({ type: 'join_room', roomCode: clean })));
  }

  buildPips();
  updateHud();
  requestAnimationFrame(frame);
})();
