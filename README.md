# Wireless Motion-Controlled Duck Hunt (Zapper Edition)

A playable Duck Hunt-inspired browser game where an Android (or iOS) smartphone acts as a wireless motion-controlled Zapper gun over local Wi-Fi, and a laptop/PC renders the retro 8-bit game on an HTML5 Canvas.

## Features

- **Zero-Camera Gyroscope Aiming**: Uses `DeviceOrientationEvent` converted into 3D rotation vectors relative to a calibrated screen-center pose—no camera, CV, or external hardware needed. Handles `±180°` angle wrapping, screen orientation changes, configurable H/V sensitivity, adaptive smoothing, and micro dead-zone filtering.
- **QR Code Session Pairing**: PC host generates a unique 6-character session ID and QR code with the local Wi-Fi URL. Prevents unrelated controllers from hijacking an active session and supports automatic reconnection.
- **Built-in HTTPS + HTTP Server**: Generates a self-signed TLS certificate on startup (`https://<LAN_IP>:3443`) so modern Android Chrome and iOS Safari permit `DeviceOrientationEvent` over local Wi-Fi, alongside HTTP on port `3000`.
- **Retro 8-bit Arcade Engine**: 60 FPS HTML5 Canvas rendering (`requestAnimationFrame`), pixel-art ducks (Mallard, Blue Teal, Crimson Ace), animated hunting dog, Zapper muzzle flash, retro Web Audio synthesized sound effects, difficulty modes, crosshair styles, fullscreen mode, and `localStorage` high score tracking.
- **Mouse & Keyboard Fallback**: Aim with mouse or `WASD` / Arrow keys and shoot with left-click or `Space` when testing without a phone.

## Quick Start

1. **Install dependencies** (already done if cloned/installed via `npm run install:all`):
   ```bash
   npm run install:all
   ```

2. **Build & Run (Recommended for Phone + PC over Wi-Fi)**:
   ```bash
   npm run build
   npm start
   ```
   Or run in development mode (Vite on `:5173` + Express/Socket.IO on `:3000` & `:3443`):
   ```bash
   npm run dev
   ```

3. **Open on PC**:
   Open `http://localhost:3000` (or `http://localhost:5173` in dev mode) in your laptop browser.

4. **Pair Your Phone**:
   - Connect your phone to the **same Wi-Fi network** as your laptop.
   - Scan the QR code on the PC screen.
   - If using HTTPS (`:3443`), tap **Advanced → Proceed** once to accept the local self-signed certificate.
   - Point your phone at the center of the laptop screen and tap **CALIBRATE CENTER**.
   - Sweep left/right/up/down to test aiming, tune sensitivity if desired, and tap **START HUNT**!

## Project Structure

- `server/index.js` — Express + HTTP/HTTPS + Socket.IO server
- `server/network.js` — Local Wi-Fi IPv4 detection & self-signed certificate generator
- `server/sessionManager.js` — Session lifecycle, pairing locks, and reconnection logic
- `client/src/pages/PCGame.jsx` — PC game host UI, QR pairing, settings `<dialog>`, and calibration dock
- `client/src/pages/MobileController.jsx` — Landscape-first dark mobile Zapper controller
- `client/src/components/DuckHuntCanvas.jsx` — 60 FPS HTML5 Canvas game loop & duck physics
- `client/src/game/sprites.js` — Crisp procedural 8-bit pixel-art sprites & scenery
- `client/src/utils/aimMath.js` — 3D DeviceOrientation relative aiming math & adaptive filter
- `client/src/utils/soundEngine.js` — Retro 8-bit Web Audio API sound synthesizer
