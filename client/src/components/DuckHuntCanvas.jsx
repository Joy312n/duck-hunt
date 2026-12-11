import React, { useEffect, useRef } from 'react';
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  DIFFICULTY_PRESETS,
  DUCKS_PER_ROUND,
  DUCK_VARIANTS,
  GROUND_Y,
  HUD_Y,
} from '../game/constants';
import {
  drawBackgroundSkyAndTree,
  drawCrosshair,
  drawDog,
  drawDuck,
  drawForegroundGrass,
} from '../game/sprites';
import soundEngine from '../utils/soundEngine';

function pickDuckVariant(round) {
  const roll = Math.random();
  if (round >= 4 && roll > 0.68) return DUCK_VARIANTS[2];
  if (round >= 2 && roll > 0.42) return DUCK_VARIANTS[1];
  if (roll > 0.85) return DUCK_VARIANTS[2];
  if (roll > 0.6) return DUCK_VARIANTS[1];
  return DUCK_VARIANTS[0];
}

function createDuck(round, difficultyPreset, slotIndex) {
  const variant = pickDuckVariant(round);
  const roundBoost = 1 + Math.min(round - 1, 10) * 0.11;
  const baseSpeed = 195 * difficultyPreset.speedMultiplier * variant.speedFactor * roundBoost;

  const spawnX = 110 + Math.random() * (CANVAS_WIDTH - 220);
  const spawnY = GROUND_Y - 12;
  const angle = -Math.PI / 2 + (Math.random() - 0.5) * 1.35; // Upward diagonal cone

  return {
    id: `${Date.now()}_${slotIndex}_${Math.random().toString(36).slice(2, 6)}`,
    slotIndex,
    variant,
    x: spawnX,
    y: spawnY,
    vx: Math.cos(angle) * baseSpeed,
    vy: Math.sin(angle) * baseSpeed,
    speed: baseSpeed,
    radius: 34 * difficultyPreset.hitboxMultiplier,
    state: 'flying', // 'flying' | 'hit' | 'falling' | 'flyaway' | 'done'
    stateTimer: 0,
    dirChangeTimer: 0.7 + Math.random() * 1.4,
    quackTimer: 0.9 + Math.random() * 1.8,
    animOffset: Math.random() * 3,
  };
}

function spawnFeathers(particles, x, y, color) {
  for (let i = 0; i < 14; i += 1) {
    const a = (Math.PI * 2 * i) / 14 + Math.random() * 0.4;
    const spd = 70 + Math.random() * 160;
    particles.push({
      x,
      y,
      vx: Math.cos(a) * spd,
      vy: Math.sin(a) * spd - 40,
      size: 4 + Math.random() * 4,
      color: i % 3 === 0 ? '#ffffff' : color,
      life: 0.65 + Math.random() * 0.35,
      maxLife: 1.0,
    });
  }
}

export default function DuckHuntCanvas({
  mode, // 'idle' | 'calibrating' | 'playing' | 'gameover'
  round,
  gameRunId,
  settings,
  controllerConnected,
  hideCrosshair = false,
  crosshairRef,
  shootQueueRef,
  onHudUpdate,
  onRoundComplete,
  onShotFeedback,
}) {
  const canvasRef = useRef(null);
  const settingsRef = useRef(settings);
  const modeRef = useRef(mode);
  const roundRef = useRef(round);
  const controllerConnectedRef = useRef(controllerConnected);
  const hideCrosshairRef = useRef(hideCrosshair);
  const onHudUpdateRef = useRef(onHudUpdate);
  const onRoundCompleteRef = useRef(onRoundComplete);
  const onShotFeedbackRef = useRef(onShotFeedback);

  settingsRef.current = settings;
  modeRef.current = mode;
  roundRef.current = round;
  controllerConnectedRef.current = controllerConnected;
  hideCrosshairRef.current = hideCrosshair;
  onHudUpdateRef.current = onHudUpdate;
  onRoundCompleteRef.current = onRoundComplete;
  onShotFeedbackRef.current = onShotFeedback;

  const gameStateRef = useRef({
    ducks: [],
    duckResults: Array(DUCKS_PER_ROUND).fill('pending'), // 'pending' | 'active' | 'hit' | 'missed'
    waveIndex: 0,
    waveTimer: 0,
    waveState: 'spawning', // 'spawning' | 'active' | 'resolving' | 'reloading' | 'roundEnd'
    reloadTimer: 0,
    ammo: 3,
    maxAmmo: 3,
    score: 0,
    shotsFired: 0,
    shotsHit: 0,
    flashFrames: 0,
    recoil: 0,
    bannerText: '',
    bannerSubtext: '',
    bannerTimer: 0,
    popups: [],
    particles: [],
    missMarkers: [],
    calibrationHits: 0,
    dog: {
      visible: false,
      mode: 'catch',
      x: CANVAS_WIDTH / 2,
      y: GROUND_Y + 38,
      targetY: GROUND_Y - 12,
      timer: 0,
      caughtCount: 1,
      duckVariant: DUCK_VARIANTS[0],
    },
    clouds: [
      { x: 90, y: 65, speed: 12, scale: 1.0 },
      { x: 410, y: 42, speed: 8, scale: 1.25 },
      { x: 740, y: 92, speed: 15, scale: 0.85 },
    ],
  });

  const prevRunIdRef = useRef(gameRunId);

  // Reset round state whenever a new round or new game run starts
  useEffect(() => {
    const g = gameStateRef.current;
    const preset = DIFFICULTY_PRESETS[settingsRef.current.difficulty] || DIFFICULTY_PRESETS.normal;
    const isNewRun = prevRunIdRef.current !== gameRunId;
    prevRunIdRef.current = gameRunId;

    if (mode === 'playing') {
      if (isNewRun || (round === 1 && g.waveState === 'roundEnd')) {
        g.score = 0;
        g.shotsFired = 0;
        g.shotsHit = 0;
      }
      g.ducks = [];
      g.duckResults = Array(DUCKS_PER_ROUND).fill('pending');
      g.waveIndex = 0;
      g.waveTimer = 0;
      g.waveState = 'spawning';
      g.reloadTimer = 0.65;
      g.maxAmmo = preset.shellsPerWave;
      g.ammo = preset.shellsPerWave;
      g.bannerText = `ROUND ${round}`;
      g.bannerSubtext = `HIT ${Math.ceil(DUCKS_PER_ROUND * preset.passRatio)}/${DUCKS_PER_ROUND} DUCKS TO ADVANCE`;
      g.bannerTimer = 1.6;
      g.dog.visible = false;
      soundEngine.playRoundStart();

      onHudUpdateRef.current?.({
        score: g.score,
        ammo: g.ammo,
        maxAmmo: g.maxAmmo,
        duckResults: [...g.duckResults],
        reloading: true,
      });
    } else if (mode === 'idle') {
      g.score = 0;
      g.shotsFired = 0;
      g.shotsHit = 0;
      g.ducks = [];
      g.duckResults = Array(DUCKS_PER_ROUND).fill('pending');
      g.dog.visible = false;
      g.bannerTimer = 0;
    } else if (mode === 'calibrating') {
      g.calibrationHits = 0;
      g.popups = [];
      g.missMarkers = [];
      g.particles = [];
    }
  }, [mode, round, gameRunId]);

  // Keyboard & mouse fallback listeners on canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;

    const keysHeld = new Set();

    const toNormCoords = (clientX, clientY) => {
      const rect = canvas.getBoundingClientRect();
      return {
        x: Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)),
        y: Math.max(0, Math.min(1, (clientY - rect.top) / rect.height)),
      };
    };

    const handlePointerMove = (e) => {
      // Allow mouse aim seamlessly when phone is not actively sending aim or user moves mouse
      const norm = toNormCoords(e.clientX, e.clientY);
      crosshairRef.current.x = norm.x;
      crosshairRef.current.y = norm.y;
    };

    const handlePointerDown = (e) => {
      if (e.button !== 0) return;
      soundEngine.ensureContext();
      const norm = toNormCoords(e.clientX, e.clientY);
      crosshairRef.current.x = norm.x;
      crosshairRef.current.y = norm.y;
      if (modeRef.current === 'playing' || modeRef.current === 'calibrating') {
        shootQueueRef.current.push({ x: norm.x, y: norm.y, source: 'mouse' });
      }
    };

    const handleKeyDown = (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', ' '].includes(e.key)) {
        if (modeRef.current === 'playing' || modeRef.current === 'calibrating') {
          e.preventDefault();
        }
      }
      keysHeld.add(e.key.toLowerCase());
      if (e.code === 'Space' && !e.repeat) {
        soundEngine.ensureContext();
        if (modeRef.current === 'playing' || modeRef.current === 'calibrating') {
          shootQueueRef.current.push({
            x: crosshairRef.current.x,
            y: crosshairRef.current.y,
            source: 'keyboard',
          });
        }
      }
    };

    const handleKeyUp = (e) => {
      keysHeld.delete(e.key.toLowerCase());
    };

    const keyInterval = setInterval(() => {
      if (keysHeld.size === 0) return;
      const step = 0.016;
      if (keysHeld.has('arrowleft') || keysHeld.has('a')) {
        crosshairRef.current.x = Math.max(0, crosshairRef.current.x - step);
      }
      if (keysHeld.has('arrowright') || keysHeld.has('d')) {
        crosshairRef.current.x = Math.min(1, crosshairRef.current.x + step);
      }
      if (keysHeld.has('arrowup') || keysHeld.has('w')) {
        crosshairRef.current.y = Math.max(0, crosshairRef.current.y - step);
      }
      if (keysHeld.has('arrowdown') || keysHeld.has('s')) {
        crosshairRef.current.y = Math.min(1, crosshairRef.current.y + step);
      }
    }, 16);

    canvas.addEventListener('pointermove', handlePointerMove);
    canvas.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);

    return () => {
      clearInterval(keyInterval);
      canvas.removeEventListener('pointermove', handlePointerMove);
      canvas.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, [crosshairRef, shootQueueRef]);

  // Main 60 FPS requestAnimationFrame game loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');
    let rafId = 0;
    let lastTime = performance.now();

    const processShot = (shot) => {
      const g = gameStateRef.current;
      const sx = (shot.x ?? crosshairRef.current.x) * CANVAS_WIDTH;
      const sy = (shot.y ?? crosshairRef.current.y) * CANVAS_HEIGHT;

      if (modeRef.current === 'calibrating') {
        soundEngine.playShot();
        g.flashFrames = 2;
        g.recoil = 1;
        const distCenter = Math.hypot(sx - CANVAS_WIDTH / 2, sy - GROUND_Y / 2);
        if (distCenter <= 62) {
          g.calibrationHits += 1;
          soundEngine.playHit(1000);
          spawnFeathers(g.particles, sx, sy, '#38f8b0');
          g.popups.push({
            x: sx,
            y: sy - 20,
            text: 'BULLSEYE!',
            color: '#38f8b0',
            life: 0.9,
          });
        } else {
          g.missMarkers.push({ x: sx, y: sy, life: 0.5 });
        }
        return;
      }

      if (modeRef.current !== 'playing') return;

      // Prevent shooting while reloading or between waves
      if (g.waveState !== 'active' || g.ammo <= 0) {
        return;
      }

      g.ammo -= 1;
      g.shotsFired += 1;
      g.flashFrames = 2;
      g.recoil = 1;
      soundEngine.playShot();

      let hitAny = false;
      let hitPoints = 0;

      // Check hit against flying ducks (closest duck to reticle wins)
      let bestDuck = null;
      let bestDist = Infinity;

      for (const duck of g.ducks) {
        if (duck.state !== 'flying') continue;
        const d = Math.hypot(sx - duck.x, sy - duck.y);
        if (d <= duck.radius && d < bestDist) {
          bestDist = d;
          bestDuck = duck;
        }
      }

      if (bestDuck) {
        hitAny = true;
        bestDuck.state = 'hit';
        bestDuck.stateTimer = 0.28;
        bestDuck.vx = 0;
        bestDuck.vy = 0;

        hitPoints = bestDuck.variant.points + (roundRef.current - 1) * 100;
        g.score += hitPoints;
        g.shotsHit += 1;
        g.duckResults[bestDuck.slotIndex] = 'hit';

        soundEngine.playHit(hitPoints);
        spawnFeathers(g.particles, bestDuck.x, bestDuck.y, bestDuck.variant.palette.W);

        g.popups.push({
          x: bestDuck.x,
          y: bestDuck.y - 24,
          text: `+${hitPoints}`,
          color: '#ffe066',
          life: 1.0,
        });
      } else {
        soundEngine.playMiss();
        g.missMarkers.push({ x: sx, y: sy, life: 0.45 });
      }

      onShotFeedbackRef.current?.({ hit: hitAny, points: hitPoints, ammo: g.ammo });

      onHudUpdateRef.current?.({
        score: g.score,
        ammo: g.ammo,
        maxAmmo: g.maxAmmo,
        duckResults: [...g.duckResults],
        reloading: g.ammo <= 0 && g.ducks.some((d) => d.state === 'flying'),
      });
    };

    const spawnNextWave = (g) => {
      const preset = DIFFICULTY_PRESETS[settingsRef.current.difficulty] || DIFFICULTY_PRESETS.normal;
      const remaining = DUCKS_PER_ROUND - g.waveIndex * preset.ducksPerWave;
      const count = Math.min(preset.ducksPerWave, remaining);

      if (count <= 0) {
        g.waveState = 'roundEnd';
        const hitCount = g.duckResults.filter((r) => r === 'hit').length;
        const passTarget = Math.ceil(DUCKS_PER_ROUND * preset.passRatio);
        const passed = hitCount >= passTarget;
        const perfectBonus = hitCount === DUCKS_PER_ROUND ? 10000 : 0;
        if (perfectBonus > 0) g.score += perfectBonus;

        if (passed) {
          soundEngine.playRoundClear();
        } else {
          soundEngine.playGameOver();
        }

        onHudUpdateRef.current?.({
          score: g.score,
          ammo: g.ammo,
          maxAmmo: g.maxAmmo,
          duckResults: [...g.duckResults],
          reloading: false,
        });

        onRoundCompleteRef.current?.({
          passed,
          hitCount,
          totalDucks: DUCKS_PER_ROUND,
          passTarget,
          perfectBonus,
          score: g.score,
          shotsFired: g.shotsFired,
          shotsHit: g.shotsHit,
        });
        return;
      }

      const startSlot = g.waveIndex * preset.ducksPerWave;
      g.ducks = [];
      for (let i = 0; i < count; i += 1) {
        const slot = startSlot + i;
        g.duckResults[slot] = 'active';
        g.ducks.push(createDuck(roundRef.current, preset, slot));
      }

      g.maxAmmo = preset.shellsPerWave;
      g.ammo = preset.shellsPerWave;
      g.waveTimer = 0;
      g.waveState = 'active';
      soundEngine.playReload();
      soundEngine.playQuack();

      onHudUpdateRef.current?.({
        score: g.score,
        ammo: g.ammo,
        maxAmmo: g.maxAmmo,
        duckResults: [...g.duckResults],
        reloading: false,
      });
    };

    const step = (now) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      const timeSec = now / 1000;
      const g = gameStateRef.current;
      const preset = DIFFICULTY_PRESETS[settingsRef.current.difficulty] || DIFFICULTY_PRESETS.normal;

      // Drain queued shots immediately
      while (shootQueueRef.current.length > 0) {
        const shot = shootQueueRef.current.shift();
        processShot(shot);
      }

      // Clouds drift gently
      for (const cloud of g.clouds) {
        cloud.x += cloud.speed * dt;
        if (cloud.x > CANVAS_WIDTH + 100) cloud.x = -120;
      }

      if (g.flashFrames > 0) g.flashFrames -= 1;
      if (g.recoil > 0) g.recoil = Math.max(0, g.recoil - dt * 6);
      if (g.bannerTimer > 0) g.bannerTimer = Math.max(0, g.bannerTimer - dt);

      // Update particles & popups
      g.particles = g.particles.filter((p) => {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += 320 * dt;
        p.life -= dt;
        return p.life > 0;
      });
      g.popups = g.popups.filter((pop) => {
        pop.y -= 32 * dt;
        pop.life -= dt;
        return pop.life > 0;
      });
      g.missMarkers = g.missMarkers.filter((m) => {
        m.life -= dt;
        return m.life > 0;
      });

      // Playing state machine
      if (modeRef.current === 'playing') {
        if (g.waveState === 'spawning') {
          g.reloadTimer -= dt;
          if (g.reloadTimer <= 0) {
            spawnNextWave(g);
          }
        } else if (g.waveState === 'active') {
          g.waveTimer += dt;
          const outOfAmmo = g.ammo <= 0;
          const timeExpired = g.waveTimer >= preset.flyAwaySeconds;

          let anyFlying = false;
          let allDone = true;

          for (const duck of g.ducks) {
            if (duck.state === 'flying') {
              if (timeExpired || outOfAmmo) {
                duck.state = 'flyaway';
                duck.vx = (duck.vx >= 0 ? 1 : -1) * duck.speed * 0.45;
                duck.vy = -duck.speed * 1.65;
                g.duckResults[duck.slotIndex] = 'missed';
                g.bannerText = 'FLY AWAY!';
                g.bannerSubtext = outOfAmmo ? 'OUT OF AMMO' : 'TOO SLOW!';
                g.bannerTimer = 1.25;
              } else {
                anyFlying = true;
                duck.dirChangeTimer -= dt;
                if (duck.dirChangeTimer <= 0) {
                  duck.dirChangeTimer = 0.65 + Math.random() * 1.4;
                  const newAngle =
                    Math.atan2(duck.vy, duck.vx) + (Math.random() - 0.5) * 1.5;
                  duck.vx = Math.cos(newAngle) * duck.speed;
                  duck.vy = Math.sin(newAngle) * duck.speed;
                  // Keep ducks mostly upward/diagonal rather than diving straight down
                  if (duck.vy > duck.speed * 0.55) duck.vy = -Math.abs(duck.vy);
                }

                duck.quackTimer -= dt;
                if (duck.quackTimer <= 0) {
                  duck.quackTimer = 1.2 + Math.random() * 2.0;
                  soundEngine.playQuack();
                }

                duck.x += duck.vx * dt;
                duck.y += duck.vy * dt;

                // Bounce off sky bounds
                if (duck.x < 48) {
                  duck.x = 48;
                  duck.vx = Math.abs(duck.vx);
                } else if (duck.x > CANVAS_WIDTH - 48) {
                  duck.x = CANVAS_WIDTH - 48;
                  duck.vx = -Math.abs(duck.vx);
                }
                if (duck.y < 46) {
                  duck.y = 46;
                  duck.vy = Math.abs(duck.vy) * 0.7;
                } else if (duck.y > GROUND_Y - 40) {
                  duck.y = GROUND_Y - 40;
                  duck.vy = -Math.abs(duck.vy);
                }
              }
              allDone = false;
            } else if (duck.state === 'hit') {
              allDone = false;
              duck.stateTimer -= dt;
              if (duck.stateTimer <= 0) {
                duck.state = 'falling';
                duck.vy = 290;
                soundEngine.playFall();
              }
            } else if (duck.state === 'falling') {
              allDone = false;
              duck.vy += 420 * dt;
              duck.y += duck.vy * dt;
              if (duck.y >= GROUND_Y + 24) {
                duck.state = 'done';
                soundEngine.playThud();
              }
            } else if (duck.state === 'flyaway') {
              allDone = false;
              duck.x += duck.vx * dt;
              duck.y += duck.vy * dt;
              if (duck.y < -60) {
                duck.state = 'done';
              }
            }
          }

          if (allDone) {
            const caughtDucks = g.ducks.filter((d) => d.state === 'done' && g.duckResults[d.slotIndex] === 'hit');
            g.dog.visible = true;
            g.dog.timer = 1.15;
            g.dog.y = GROUND_Y + 34;
            g.dog.targetY = GROUND_Y - 12;

            if (caughtDucks.length > 0) {
              g.dog.mode = 'catch';
              g.dog.caughtCount = caughtDucks.length;
              g.dog.duckVariant = caughtDucks[0].variant;
              g.dog.x = Math.max(140, Math.min(CANVAS_WIDTH - 140, caughtDucks[0].x));
              soundEngine.playDogCatch();
            } else {
              g.dog.mode = 'laugh';
              g.dog.x = CANVAS_WIDTH / 2;
              soundEngine.playDogLaugh();
            }

            g.waveState = 'resolving';
            onHudUpdateRef.current?.({
              score: g.score,
              ammo: g.ammo,
              maxAmmo: g.maxAmmo,
              duckResults: [...g.duckResults],
              reloading: true,
            });
          } else if (!anyFlying && g.ducks.every((d) => d.state !== 'flying')) {
            // Waiting for falling/flyaway ducks to finish
          }
        } else if (g.waveState === 'resolving') {
          g.dog.timer -= dt;
          if (g.dog.timer > 0.35) {
            g.dog.y += (g.dog.targetY - g.dog.y) * Math.min(1, dt * 10);
          } else {
            g.dog.y += (GROUND_Y + 48 - g.dog.y) * Math.min(1, dt * 10);
          }
          if (g.dog.timer <= 0) {
            g.dog.visible = false;
            g.waveIndex += 1;
            g.waveState = 'spawning';
            g.reloadTimer = 0.25;
          }
        }
      }

      // ================= RENDER =================
      const flyAwayActive = g.ducks.some((d) => d.state === 'flyaway');
      drawBackgroundSkyAndTree(
        ctx,
        CANVAS_WIDTH,
        GROUND_Y,
        g.clouds,
        g.flashFrames,
        flyAwayActive
      );

      if (g.flashFrames === 0) {
        // Draw Calibration target & grid when in calibration mode
        if (modeRef.current === 'calibrating') {
          drawCalibrationOverlay(ctx, g.calibrationHits, timeSec);
        }

        // Draw Ducks behind foreground grass
        for (const duck of g.ducks) {
          if (duck.state !== 'done') {
            drawDuck(ctx, duck, timeSec);
          }
        }

        // Draw Dog behind grass edge (classic NES pop-up!)
        drawDog(ctx, g.dog, timeSec);
      }

      // Foreground grass & earth
      drawForegroundGrass(ctx, CANVAS_WIDTH, GROUND_Y, HUD_Y);

      // Feathers & particles
      for (const p of g.particles) {
        ctx.fillStyle = p.color;
        ctx.globalAlpha = Math.max(0, p.life);
        ctx.fillRect(Math.round(p.x), Math.round(p.y), Math.round(p.size), Math.round(p.size));
      }
      ctx.globalAlpha = 1;

      // Miss markers
      for (const m of g.missMarkers) {
        ctx.save();
        ctx.globalAlpha = Math.min(1, m.life * 2);
        ctx.strokeStyle = '#ff3b30';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(m.x - 10, m.y - 10);
        ctx.lineTo(m.x + 10, m.y + 10);
        ctx.moveTo(m.x + 10, m.y - 10);
        ctx.lineTo(m.x - 10, m.y + 10);
        ctx.stroke();
        ctx.restore();
      }

      // Score / bullseye popups
      for (const pop of g.popups) {
        ctx.save();
        ctx.globalAlpha = Math.min(1, pop.life * 1.4);
        ctx.font = 'bold 20px "Press Start 2P", monospace';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#141414';
        ctx.fillText(pop.text, pop.x + 2, pop.y + 2);
        ctx.fillStyle = pop.color;
        ctx.fillText(pop.text, pop.x, pop.y);
        ctx.restore();
      }

      // In-game banners (ROUND 1 / FLY AWAY)
      if (g.bannerTimer > 0 && g.bannerText) {
        ctx.save();
        ctx.fillStyle = 'rgba(10, 14, 24, 0.84)';
        ctx.strokeStyle = '#ffd60a';
        ctx.lineWidth = 4;
        const bw = 460;
        const bh = 88;
        const bx = (CANVAS_WIDTH - bw) / 2;
        const by = 148;
        ctx.fillRect(bx, by, bw, bh);
        ctx.strokeRect(bx, by, bw, bh);

        ctx.textAlign = 'center';
        ctx.fillStyle = '#ffd60a';
        ctx.font = '24px "Press Start 2P", monospace';
        ctx.fillText(g.bannerText, CANVAS_WIDTH / 2, by + 40);

        if (g.bannerSubtext) {
          ctx.fillStyle = '#ffffff';
          ctx.font = '12px "Press Start 2P", monospace';
          ctx.fillText(g.bannerSubtext, CANVAS_WIDTH / 2, by + 68);
        }
        ctx.restore();
      }

      // Bottom Classic Arcade HUD Strip on Canvas
      drawArcadeHudBar(ctx, g, roundRef.current, preset);

      // Draw Live Crosshair (always on top in playing/calibrating, or subtle preview when paired)
      if (
        !hideCrosshairRef.current &&
        (modeRef.current === 'playing' ||
          modeRef.current === 'calibrating' ||
          controllerConnectedRef.current)
      ) {
        const cx = crosshairRef.current.x * CANVAS_WIDTH;
        const cy = crosshairRef.current.y * CANVAS_HEIGHT;
        drawCrosshair(
          ctx,
          cx,
          cy,
          settingsRef.current.crosshairStyle,
          g.recoil,
          timeSec
        );
      }

      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [crosshairRef, shootQueueRef]);

  return (
    <canvas
      ref={canvasRef}
      width={CANVAS_WIDTH}
      height={CANVAS_HEIGHT}
      className="duckhunt-canvas"
      aria-label="Duck Hunt Game Field"
    />
  );
}

function drawCalibrationOverlay(ctx, hits, timeSec) {
  const cx = CANVAS_WIDTH / 2;
  const cy = GROUND_Y / 2;

  ctx.save();
  // Subtle tactical grid
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.lineWidth = 1;
  for (let x = 80; x < CANVAS_WIDTH; x += 80) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, GROUND_Y);
    ctx.stroke();
  }
  for (let y = 60; y < GROUND_Y; y += 60) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(CANVAS_WIDTH, y);
    ctx.stroke();
  }

  // Center calibration bullseye
  const pulse = 1 + Math.sin(timeSec * 4) * 0.06;
  const rings = [
    { r: 64 * pulse, color: 'rgba(15, 23, 42, 0.72)' },
    { r: 52 * pulse, color: '#ff3b30' },
    { r: 36 * pulse, color: '#ffffff' },
    { r: 20 * pulse, color: '#ff3b30' },
    { r: 8 * pulse, color: '#ffd60a' },
  ];
  for (const ring of rings) {
    ctx.fillStyle = ring.color;
    ctx.beginPath();
    ctx.arc(cx, cy, ring.r, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = 'rgba(12, 18, 30, 0.85)';
  ctx.fillRect(cx - 260, 22, 520, 58);
  ctx.strokeStyle = '#38f8b0';
  ctx.lineWidth = 2;
  ctx.strokeRect(cx - 260, 22, 520, 58);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#38f8b0';
  ctx.font = '14px "Press Start 2P", monospace';
  ctx.fillText('AIM TEST & CALIBRATION', cx, 46);
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '10px "Press Start 2P", monospace';
  ctx.fillText(`SHOOT THE CENTER TARGET TO TEST (${hits} HITS)`, cx, 68);
  ctx.restore();
}

function drawArcadeHudBar(ctx, g, round, preset) {
  ctx.save();
  ctx.fillStyle = '#111318';
  ctx.fillRect(0, HUD_Y, CANVAS_WIDTH, CANVAS_HEIGHT - HUD_Y);
  ctx.fillStyle = '#3c4352';
  ctx.fillRect(0, HUD_Y, CANVAS_WIDTH, 4);

  // Box 1: SHOT (Ammo)
  drawHudBox(ctx, 24, HUD_Y + 14, 152, 68, '#4be03b');
  ctx.fillStyle = '#4be03b';
  ctx.font = '12px "Press Start 2P", monospace';
  ctx.textAlign = 'center';
  ctx.fillText('SHOT', 100, HUD_Y + 72);

  for (let i = 0; i < g.maxAmmo; i += 1) {
    const bx = 52 + i * 28;
    const by = HUD_Y + 24;
    if (i < g.ammo) {
      // Brass cap + red shell
      ctx.fillStyle = '#ffd60a';
      ctx.fillRect(bx, by, 14, 8);
      ctx.fillStyle = '#ff3b30';
      ctx.fillRect(bx, by + 8, 14, 18);
    } else {
      ctx.strokeStyle = '#384152';
      ctx.lineWidth = 2;
      ctx.strokeRect(bx + 1, by + 1, 12, 24);
    }
  }

  // Box 2: HIT (10 Ducks tracker + pass bar)
  drawHudBox(ctx, 198, HUD_Y + 14, 490, 68, '#4be03b');
  ctx.fillStyle = '#4be03b';
  ctx.font = '12px "Press Start 2P", monospace';
  ctx.textAlign = 'left';
  ctx.fillText('HIT', 216, HUD_Y + 42);

  const passCount = Math.ceil(DUCKS_PER_ROUND * preset.passRatio);
  for (let i = 0; i < DUCKS_PER_ROUND; i += 1) {
    const dx = 282 + i * 38;
    const dy = HUD_Y + 28;
    const status = g.duckResults[i];
    if (status === 'hit') {
      ctx.fillStyle = '#ff3b30';
    } else if (status === 'active') {
      ctx.fillStyle = Math.floor(performance.now() / 160) % 2 === 0 ? '#ffffff' : '#ffd60a';
    } else if (status === 'missed') {
      ctx.fillStyle = '#475569';
    } else {
      ctx.fillStyle = '#e2e8f0';
    }
    // Mini pixel duck icon
    ctx.fillRect(dx + 4, dy + 4, 14, 10);
    ctx.fillRect(dx + 14, dy, 8, 6);
    ctx.fillRect(dx + 22, dy + 2, 4, 3);
    ctx.fillRect(dx, dy + 7, 6, 5);
  }

  // Pass quota indicator bar below duck icons
  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(282, HUD_Y + 56, passCount * 38 - 10, 6);
  ctx.fillStyle = '#94a3b8';
  ctx.font = '9px "Press Start 2P", monospace';
  ctx.fillText(`PASS ${passCount}/${DUCKS_PER_ROUND}   R=${String(round).padStart(2, '0')}`, 282, HUD_Y + 76);

  // Box 3: SCORE
  drawHudBox(ctx, 710, HUD_Y + 14, 226, 68, '#ffffff');
  ctx.fillStyle = '#ffffff';
  ctx.font = '16px "Press Start 2P", monospace';
  ctx.textAlign = 'right';
  ctx.fillText(String(g.score).padStart(6, '0'), 918, HUD_Y + 48);
  ctx.fillStyle = '#94a3b8';
  ctx.font = '10px "Press Start 2P", monospace';
  ctx.fillText('SCORE', 918, HUD_Y + 72);

  ctx.restore();
}

function drawHudBox(ctx, x, y, w, h, borderColor) {
  ctx.fillStyle = '#07090d';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 3;
  ctx.strokeRect(x, y, w, h);
}
