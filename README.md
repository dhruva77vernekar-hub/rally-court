# Rally Court — 2-Player Table Duel

A real-time 2-player HTML5 Canvas & WebSocket arcade game with progressive match levels, midfield boosters, traps, bumpers, power-ups, and switchable non-neon court themes (**Emerald**, **Clay**, **Ivory**).

## Features

- **Multiplayer Modes:**
  - **Online / LAN Rooms:** 4-letter room codes, Quick Match pairing, shareable invite links (`?room=CODE`), live ping indicator, and rematch voting.
  - **Local 2-Player:** Same-laptop duel (`W/S` or `Q/A` vs `↑/↓` or `I/K`, plus split-court mouse/touch drag).
  - **Solo vs CPU:** Instant practice mode.
- **Dynamic Match Levels (1–6):** Ball base speed and speed cap scale up automatically as points are scored.
- **Midfield Boosters, Traps & Hazards:**
  - **Turbo Boosters (`BOOST`):** Accelerate the ball (+28%) with visual hit banners.
  - **Slow Traps (`SLOW TRAP`):** Dampen ball speed and alter trajectory.
  - **Warp Traps (`WARP TRAP`):** Flip vertical ball velocity.
  - **Deflector Bumpers:** Solid midfield posts starting at Level 2.
  - **Power-Up Orbs & Smash Hits:** Collect `WIDE` (42% wider paddle) or `SHIELD` (one-time goal barrier), or swing fast on contact for a **SMASH** return.

## Run Locally

```bash
npm start
```

Open `http://localhost:3000` in your browser.

## Run Tests

```bash
npm test
```

## Deploy Online

Any Node.js host supporting WebSockets (such as **Render**, **Railway**, or **Fly.io**) can run `npm start` directly with zero external npm dependencies (`PORT` is read from `process.env.PORT`).
