import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  Crosshair,
  Gamepad2,
  Maximize2,
  Minimize2,
  QrCode,
  RotateCcw,
  Settings,
  Smartphone,
  Target,
  Trophy,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  Copy,
  Check,
} from 'lucide-react';
import DuckHuntCanvas from '../components/DuckHuntCanvas';
import {
  CROSSHAIR_STYLES,
  DEFAULT_SETTINGS,
  DIFFICULTY_PRESETS,
  DUCKS_PER_ROUND,
  HIGH_SCORE_KEY,
  SETTINGS_KEY,
} from '../game/constants';
import { getSocket } from '../services/socket';
import soundEngine from '../utils/soundEngine';

function loadSavedSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function loadHighScore() {
  try {
    return Number(localStorage.getItem(HIGH_SCORE_KEY)) || 0;
  } catch {
    return 0;
  }
}

export default function PCGame({ onSwitchToMobile }) {
  const [settings, setSettings] = useState(loadSavedSettings);
  const [highScore, setHighScore] = useState(loadHighScore);

  const [sessionId, setSessionId] = useState('');
  const [socketConnected, setSocketConnected] = useState(false);
  const [controllerConnected, setControllerConnected] = useState(false);
  const [calibrationPing, setCalibrationPing] = useState(0);

  const [networkInfo, setNetworkInfo] = useState({
    isCloud: false,
    primaryIp: window.location.hostname,
    addresses: [],
    httpPort: 3000,
    httpsPort: 3443,
    hasClientBuild: false,
  });
  const [selectedIp, setSelectedIp] = useState('');
  const [useHttps, setUseHttps] = useState(true);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const isLocalHostname = useMemo(() => {
    const host = window.location.hostname;
    if (host === 'localhost' || host === '127.0.0.1' || host === '::1') return true;
    if (host.startsWith('192.168.') || host.startsWith('10.')) return true;
    const parts = host.split('.').map(Number);
    if (parts.length === 4 && parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    return false;
  }, []);

  const isPublicHost = Boolean(networkInfo.isCloud) || !isLocalHostname;

  // 'start' | 'calibrating' | 'playing' | 'roundClear' | 'gameover'
  const [screen, setScreen] = useState('start');
  const [round, setRound] = useState(1);
  const [gameRunId, setGameRunId] = useState(1);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const [hud, setHud] = useState({
    score: 0,
    ammo: 3,
    maxAmmo: 3,
    duckResults: Array(DUCKS_PER_ROUND).fill('pending'),
    reloading: false,
  });

  const [roundSummary, setRoundSummary] = useState(null);

  // High-frequency refs so aiming at 60Hz causes ZERO React re-renders
  const crosshairRef = useRef({ x: 0.5, y: 0.5 });
  const viewportCursorRef = useRef({ x: 0.5, y: 0.5 });
  const shootQueueRef = useRef([]);
  const stageContainerRef = useRef(null);
  const settingsDialogRef = useRef(null);
  const globalCursorRef = useRef(null);
  const hoveredElRef = useRef(null);
  const firePulseTimerRef = useRef(null);

  // Sync sound mute state
  useEffect(() => {
    soundEngine.setMuted(!settings.soundEnabled);
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage quota errors
    }
  }, [settings]);

  // Fetch local Wi-Fi IP addresses for QR code URL
  useEffect(() => {
    fetch('/api/network-info')
      .then((res) => res.json())
      .then((data) => {
        setNetworkInfo(data);
        setSelectedIp(data.primaryIp || window.location.hostname);
      })
      .catch(() => {
        setSelectedIp(window.location.hostname);
      });
  }, []);

  // Build controller pairing URL for QR code
  const controllerUrl = useMemo(() => {
    if (isPublicHost) {
      return `${window.location.origin}/controller?session=${encodeURIComponent(sessionId)}`;
    }
    const hostIp = selectedIp || networkInfo.primaryIp || window.location.hostname;
    const protocol = useHttps ? 'https' : 'http';
    // In dev without a client build, HTTP uses Vite's port; otherwise use Express HTTP/HTTPS port
    let port = useHttps ? networkInfo.httpsPort : networkInfo.httpPort;
    if (!useHttps && !networkInfo.hasClientBuild && window.location.port) {
      port = window.location.port;
    }
    const portPart = port ? `:${port}` : '';
    return `${protocol}://${hostIp}${portPart}/controller?session=${encodeURIComponent(sessionId)}`;
  }, [isPublicHost, selectedIp, networkInfo, useHttps, sessionId]);

  const promoteCursorTopLayer = useCallback(() => {
    const el = globalCursorRef.current;
    if (!el || typeof el.showPopover !== 'function') return;
    try {
      if (el.matches(':popover-open')) {
        el.hidePopover();
      }
      el.showPopover();
    } catch {
      // Ignore if element is not in document or popover unsupported
    }
  }, []);

  const clearZapperHover = useCallback(() => {
    if (hoveredElRef.current) {
      hoveredElRef.current.classList.remove('zapper-hover');
      hoveredElRef.current = null;
    }
  }, []);

  const updateGlobalCursor = useCallback((normX, normY) => {
    const cxNorm = Math.max(0, Math.min(1, normX));
    const cyNorm = Math.max(0, Math.min(1, normY));
    viewportCursorRef.current.x = cxNorm;
    viewportCursorRef.current.y = cyNorm;

    const clientX = Math.max(0, Math.min(window.innerWidth - 1, cxNorm * window.innerWidth));
    const clientY = Math.max(0, Math.min(window.innerHeight - 1, cyNorm * window.innerHeight));

    if (globalCursorRef.current) {
      globalCursorRef.current.style.transform = `translate3d(${clientX}px, ${clientY}px, 0)`;
    }

    // Keep canvas-normalized crosshair synchronized for duck hit detection
    const canvasEl = stageContainerRef.current?.querySelector('canvas.duckhunt-canvas');
    if (canvasEl) {
      const rect = canvasEl.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        crosshairRef.current.x = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
        crosshairRef.current.y = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
      }
    } else {
      crosshairRef.current.x = cxNorm;
      crosshairRef.current.y = cyNorm;
    }

    // Update hover highlight across the whole website
    const hitEl = document.elementFromPoint(clientX, clientY);
    const interactive =
      hitEl?.closest?.('button, a, input, select, label, [role="button"]') || null;

    if (interactive !== hoveredElRef.current) {
      if (hoveredElRef.current) {
        hoveredElRef.current.classList.remove('zapper-hover');
        hoveredElRef.current.dispatchEvent(
          new MouseEvent('mouseout', { bubbles: true, clientX, clientY })
        );
      }
      if (interactive) {
        interactive.classList.add('zapper-hover');
        interactive.dispatchEvent(
          new MouseEvent('mouseover', { bubbles: true, clientX, clientY })
        );
      }
      hoveredElRef.current = interactive;
    }
  }, []);

  const triggerVirtualClick = useCallback((target, clientX, clientY) => {
    if (!target) return;
    soundEngine.ensureContext();

    // Backdrop dismiss if clicking outside an open modal <dialog>
    if (target.tagName === 'DIALOG' && target.open) {
      const r = target.getBoundingClientRect();
      if (clientX < r.left || clientX > r.right || clientY < r.top || clientY > r.bottom) {
        target.close();
        return;
      }
    }

    const interactive =
      target.closest?.('button, a, input, select, label, [role="button"]') || target;

    // Clicking a range slider sets its value proportionally at the crosshair X position
    if (interactive.tagName === 'INPUT' && interactive.type === 'range') {
      const rect = interactive.getBoundingClientRect();
      if (rect.width > 0) {
        const min = Number(interactive.min || 0);
        const max = Number(interactive.max || 100);
        const step = Number(interactive.step || 1);
        const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
        const rawVal = min + ratio * (max - min);
        const snapped = Math.max(min, Math.min(max, Math.round(rawVal / step) * step));
        const formatted = String(Number(snapped.toFixed(4)));

        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
        if (setter) setter.call(interactive, formatted);
        else interactive.value = formatted;

        interactive.focus({ preventScroll: true });
        interactive.dispatchEvent(new Event('input', { bubbles: true }));
        interactive.dispatchEvent(new Event('change', { bubbles: true }));
      }
      return;
    }

    // Clicking a <select> cycles through its options cleanly
    if (interactive.tagName === 'SELECT' && interactive.options?.length > 0) {
      const nextIdx = (interactive.selectedIndex + 1) % interactive.options.length;
      const nextVal = interactive.options[nextIdx].value;
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
      if (setter) setter.call(interactive, nextVal);
      else interactive.value = nextVal;

      interactive.focus({ preventScroll: true });
      interactive.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }

    const eventOpts = {
      bubbles: true,
      cancelable: true,
      view: window,
      clientX,
      clientY,
      button: 0,
    };

    try {
      interactive.dispatchEvent(new PointerEvent('pointerdown', eventOpts));
    } catch {
      // Ignore if PointerEvent constructor unavailable
    }
    interactive.dispatchEvent(new MouseEvent('mousedown', eventOpts));
    try {
      interactive.dispatchEvent(new PointerEvent('pointerup', eventOpts));
    } catch {
      // Ignore
    }
    interactive.dispatchEvent(new MouseEvent('mouseup', eventOpts));
    interactive.focus?.({ preventScroll: true });
    interactive.click?.();
  }, []);

  const startNewGame = useCallback(() => {
    soundEngine.ensureContext();
    setRound(1);
    setGameRunId((id) => id + 1);
    setRoundSummary(null);
    setScreen('playing');
  }, []);

  // Socket.IO connection & real-time events
  useEffect(() => {
    const socket = getSocket();

    const registerHost = () => {
      setSocketConnected(true);
      const savedSession = sessionStorage.getItem('duckhunt_host_session') || undefined;
      socket.emit('host:create-session', { sessionId: savedSession }, (res) => {
        if (res?.ok) {
          setSessionId(res.sessionId);
          setControllerConnected(Boolean(res.controllerConnected));
          sessionStorage.setItem('duckhunt_host_session', res.sessionId);
        }
      });
    };

    const onDisconnect = () => {
      setSocketConnected(false);
    };

    const onControllerConnected = () => {
      setControllerConnected(true);
      soundEngine.playCalibrateBeep();
      requestAnimationFrame(() => {
        promoteCursorTopLayer();
        updateGlobalCursor(viewportCursorRef.current.x, viewportCursorRef.current.y);
      });
    };

    const onControllerDisconnected = () => {
      setControllerConnected(false);
      clearZapperHover();
    };

    const onAim = (data) => {
      if (typeof data?.x === 'number' && typeof data?.y === 'number') {
        updateGlobalCursor(data.x, data.y);
      }
    };

    const onShoot = (data) => {
      const normX = typeof data?.x === 'number' ? data.x : viewportCursorRef.current.x;
      const normY = typeof data?.y === 'number' ? data.y : viewportCursorRef.current.y;
      updateGlobalCursor(normX, normY);

      if (globalCursorRef.current) {
        globalCursorRef.current.classList.add('is-firing');
        clearTimeout(firePulseTimerRef.current);
        firePulseTimerRef.current = setTimeout(() => {
          globalCursorRef.current?.classList.remove('is-firing');
        }, 120);
      }

      const clientX = Math.max(0, Math.min(window.innerWidth - 1, normX * window.innerWidth));
      const clientY = Math.max(0, Math.min(window.innerHeight - 1, normY * window.innerHeight));
      const canvasEl = stageContainerRef.current?.querySelector('canvas.duckhunt-canvas');
      const target = document.elementFromPoint(clientX, clientY);

      if (target && target === canvasEl) {
        shootQueueRef.current.push({
          x: crosshairRef.current.x,
          y: crosshairRef.current.y,
          source: 'phone',
        });
      } else if (target) {
        triggerVirtualClick(target, clientX, clientY);
      }
    };

    const onCalibrated = () => {
      updateGlobalCursor(0.5, 0.5);
      setCalibrationPing(Date.now());
      soundEngine.playCalibrateBeep();
    };

    const onControllerCommand = (cmd = {}) => {
      if (cmd.type === 'start-game') {
        startNewGame();
      } else if (cmd.type === 'next-round') {
        setRound((r) => r + 1);
        setRoundSummary(null);
        setScreen('playing');
      } else if (cmd.type === 'open-calibration') {
        setScreen('calibrating');
      } else if (cmd.type === 'update-settings' && cmd.patch) {
        setSettings((prev) => ({ ...prev, ...cmd.patch }));
      }
    };

    socket.on('connect', registerHost);
    socket.on('disconnect', onDisconnect);
    socket.on('host:controller-connected', onControllerConnected);
    socket.on('host:controller-disconnected', onControllerDisconnected);
    socket.on('host:aim', onAim);
    socket.on('host:shoot', onShoot);
    socket.on('host:calibrated', onCalibrated);
    socket.on('host:controller-command', onControllerCommand);

    if (socket.connected) {
      registerHost();
    }

    return () => {
      socket.off('connect', registerHost);
      socket.off('disconnect', onDisconnect);
      socket.off('host:controller-connected', onControllerConnected);
      socket.off('host:controller-disconnected', onControllerDisconnected);
      socket.off('host:aim', onAim);
      socket.off('host:shoot', onShoot);
      socket.off('host:calibrated', onCalibrated);
      socket.off('host:controller-command', onControllerCommand);
      clearTimeout(firePulseTimerRef.current);
      clearZapperHover();
    };
  }, [startNewGame, promoteCursorTopLayer, clearZapperHover, updateGlobalCursor, triggerVirtualClick]);

  // Keep global crosshair cursor promoted above top-layer elements when paired
  useEffect(() => {
    if (controllerConnected) {
      promoteCursorTopLayer();
      updateGlobalCursor(viewportCursorRef.current.x, viewportCursorRef.current.y);
    }
  }, [controllerConnected, promoteCursorTopLayer, updateGlobalCursor]);

  // Sync game state & sensitivity back to connected phone controller
  useEffect(() => {
    const socket = getSocket();
    if (!socket.connected || !controllerConnected) return;
    socket.emit('host:sync-state', {
      screen,
      round,
      score: hud.score,
      ammo: hud.ammo,
      maxAmmo: hud.maxAmmo,
      reloading: hud.reloading,
      settings: {
        sensitivityX: settings.sensitivityX,
        sensitivityY: settings.sensitivityY,
        smoothing: settings.smoothing,
        deadZone: settings.deadZone,
        vibrationEnabled: settings.vibrationEnabled,
      },
    });
  }, [screen, round, hud.score, hud.ammo, hud.maxAmmo, hud.reloading, settings, controllerConnected]);

  // Fullscreen listener
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
      if (controllerConnected) {
        requestAnimationFrame(() => promoteCursorTopLayer());
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, [controllerConnected, promoteCursorTopLayer]);

  // Polyfill fallback for <dialog closedby="any"> on browsers lacking closedBy (e.g. Safari)
  useEffect(() => {
    const dialog = settingsDialogRef.current;
    if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return undefined;

    let pressedOutside = false;
    const isOutside = (e) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    const onPointerDown = (e) => {
      pressedOutside = isOutside(e);
    };
    const onPointerUp = (e) => {
      if (pressedOutside && isOutside(e)) dialog.close();
    };
    dialog.addEventListener('pointerdown', onPointerDown);
    dialog.addEventListener('pointerup', onPointerUp);
    return () => {
      dialog.removeEventListener('pointerdown', onPointerDown);
      dialog.removeEventListener('pointerup', onPointerUp);
    };
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement && stageContainerRef.current) {
        await stageContainerRef.current.requestFullscreen();
      } else if (document.fullscreenElement) {
        await document.exitFullscreen();
      }
    } catch {
      // Fullscreen denied or unsupported
    }
  };

  const handleHudUpdate = useCallback((nextHud) => {
    setHud(nextHud);
    setHighScore((prev) => {
      if (nextHud.score > prev) {
        try {
          localStorage.setItem(HIGH_SCORE_KEY, String(nextHud.score));
        } catch {
          // Ignore storage error
        }
        return nextHud.score;
      }
      return prev;
    });
  }, []);

  const handleShotFeedback = useCallback((feedback) => {
    const socket = getSocket();
    if (socket.connected) {
      socket.emit('host:hit-feedback', feedback);
    }
  }, []);

  const handleRoundComplete = useCallback((summary) => {
    setRoundSummary(summary);
    setHighScore((prev) => {
      if (summary.score > prev) {
        try {
          localStorage.setItem(HIGH_SCORE_KEY, String(summary.score));
        } catch {
          // Ignore
        }
        return summary.score;
      }
      return prev;
    });
    if (summary.passed) {
      setScreen('roundClear');
    } else {
      setScreen('gameover');
    }
  }, []);

  const handleNextRound = () => {
    setRound((r) => r + 1);
    setRoundSummary(null);
    setScreen('playing');
  };

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(controllerUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      // Fallback ignored
    }
  };

  const handleKickController = () => {
    getSocket().emit('host:kick-controller', {}, () => {
      setControllerConnected(false);
    });
  };

  const canvasMode =
    screen === 'playing'
      ? 'playing'
      : screen === 'calibrating'
      ? 'calibrating'
      : screen === 'gameover'
      ? 'gameover'
      : 'idle';

  const ducksHitCount = hud.duckResults.filter((r) => r === 'hit').length;
  const ducksRemaining = hud.duckResults.filter((r) => r === 'pending' || r === 'active').length;

  return (
    <div className="pc-shell" ref={stageContainerRef}>
      {/* Top Arcade Control Bar */}
      <header className="pc-topbar">
        <div className="pc-brand">
          <Crosshair size={20} className="brand-icon" />
          <span className="retro-font brand-title">DUCK HUNT ZAPPER</span>
          <span className="session-pill" title="Active Session ID">
            ID: <strong>{sessionId || '------'}</strong>
          </span>
        </div>

        <div className="pc-status-group">
          <div className={`status-badge ${socketConnected ? 'online' : 'offline'}`}>
            {socketConnected ? <Wifi size={14} /> : <WifiOff size={14} />}
            <span>{socketConnected ? 'Server Ready' : 'Reconnecting'}</span>
          </div>

          <div className={`status-badge ${controllerConnected ? 'paired' : 'waiting'}`}>
            <Smartphone size={14} />
            <span>{controllerConnected ? 'Zapper Paired' : 'No Phone Paired'}</span>
            {controllerConnected && (
              <button
                type="button"
                className="badge-action"
                onClick={handleKickController}
                title="Disconnect paired phone"
              >
                ×
              </button>
            )}
          </div>

          <div className="highscore-pill" title="Best Score">
            <Trophy size={14} />
            <span>HI: {String(highScore).padStart(6, '0')}</span>
          </div>
        </div>

        <div className="pc-actions">
          <button
            type="button"
            className="icon-btn"
            onClick={() => setScreen(screen === 'calibrating' ? 'start' : 'calibrating')}
            title="Calibration & Aim Test"
          >
            <Target size={17} />
            <span className="btn-label">Calibrate</span>
          </button>

          <button
            type="button"
            className="icon-btn"
            onClick={() => setSettings((s) => ({ ...s, soundEnabled: !s.soundEnabled }))}
            aria-label={settings.soundEnabled ? 'Mute sound' : 'Unmute sound'}
            title={settings.soundEnabled ? 'Sound On' : 'Sound Muted'}
          >
            {settings.soundEnabled ? <Volume2 size={17} /> : <VolumeX size={17} />}
          </button>

          <button
            type="button"
            className="icon-btn"
            onClick={() => {
              settingsDialogRef.current?.showModal();
              if (controllerConnected) promoteCursorTopLayer();
            }}
            aria-label="Game Settings"
            title="Settings"
          >
            <Settings size={17} />
          </button>

          <button
            type="button"
            className="icon-btn"
            onClick={toggleFullscreen}
            aria-label={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
            title="Toggle Fullscreen"
          >
            {isFullscreen ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
          </button>
        </div>
      </header>

      {/* Main Game Stage */}
      <main className="pc-stage">
        <div className="canvas-frame">
          <DuckHuntCanvas
            mode={canvasMode}
            round={round}
            gameRunId={gameRunId}
            settings={settings}
            controllerConnected={controllerConnected}
            hideCrosshair={controllerConnected}
            crosshairRef={crosshairRef}
            shootQueueRef={shootQueueRef}
            onHudUpdate={handleHudUpdate}
            onRoundComplete={handleRoundComplete}
            onShotFeedback={handleShotFeedback}
          />

          {/* Compact Live Telemetry Strip inside Stage when playing */}
          {screen === 'playing' && (
            <div className="stage-mini-hud">
              <span>ROUND {round}</span>
              <span>DUCKS LEFT: {ducksRemaining}</span>
              <span>HITS: {ducksHitCount}/{DUCKS_PER_ROUND}</span>
              <span className="difficulty-tag">{DIFFICULTY_PRESETS[settings.difficulty].label}</span>
            </div>
          )}

          {/* START / PAIRING OVERLAY */}
          {screen === 'start' && (
            <div className="stage-overlay">
              <div className="arcade-card start-grid">
                <div className="start-hero">
                  <div className="retro-badge">WIRELESS MOTION EDITION</div>
                  <h1 className="retro-font game-logo">
                    DUCK<span>HUNT</span>
                  </h1>
                  <p className="hero-desc">
                    Turn your Android smartphone into a wireless Zapper gun using its built-in
                    gyroscope—no camera or extra sensors required.
                  </p>

                  <div className="instructions-box">
                    <h3>HOW TO PLAY</h3>
                    <ol>
                      <li>Ensure your phone and laptop share the same Wi-Fi network.</li>
                      <li>Scan the QR code with your phone to open the Zapper Controller.</li>
                      <li>Point your phone at the screen center &amp; tap <strong>Calibrate</strong>.</li>
                      <li>Aim with your wrist and pull the trigger to shoot ducks!</li>
                    </ol>
                  </div>

                  <div className="start-cta-row">
                    <button
                      type="button"
                      className="arcade-btn primary"
                      onClick={() => setScreen('calibrating')}
                    >
                      <Target size={18} />
                      <span>CALIBRATE &amp; TEST</span>
                    </button>

                    <button type="button" className="arcade-btn accent" onClick={startNewGame}>
                      <Gamepad2 size={18} />
                      <span>{controllerConnected ? 'START GAME' : 'PLAY (MOUSE / KEYS)'}</span>
                    </button>
                  </div>

                  <div className="quick-links-row">
                    <button
                      type="button"
                      className="text-link-btn"
                      onClick={() => {
                        settingsDialogRef.current?.showModal();
                        if (controllerConnected) promoteCursorTopLayer();
                      }}
                    >
                      Difficulty: <strong>{DIFFICULTY_PRESETS[settings.difficulty].label}</strong> ·
                      Crosshair: <strong>{settings.crosshairStyle}</strong>
                    </button>
                    <button type="button" className="text-link-btn" onClick={onSwitchToMobile}>
                      Open Mobile Controller UI here →
                    </button>
                  </div>
                </div>

                {/* QR Pairing Panel */}
                <div className="pairing-panel">
                  <div className="pairing-header">
                    <QrCode size={18} />
                    <span>PAIR PHONE ZAPPER</span>
                  </div>

                  <div className="qr-wrapper">
                    {sessionId ? (
                      <QRCodeSVG
                        value={controllerUrl}
                        size={172}
                        bgColor="#ffffff"
                        fgColor="#0f172a"
                        level="M"
                      />
                    ) : (
                      <div className="qr-loading">Generating...</div>
                    )}
                  </div>

                  <div className={`pair-status-pill ${controllerConnected ? 'is-paired' : ''}`}>
                    <span className="dot" />
                    {controllerConnected
                      ? 'Phone Connected! Ready to Calibrate'
                      : 'Waiting for phone scan...'}
                  </div>

                  <div className="url-copy-box">
                    <code>{controllerUrl}</code>
                    <button
                      type="button"
                      className="copy-mini-btn"
                      onClick={handleCopyUrl}
                      title="Copy controller URL"
                    >
                      {copiedUrl ? <Check size={14} /> : <Copy size={14} />}
                    </button>
                  </div>

                  {!isPublicHost && (
                    <div className="network-controls">
                      {networkInfo.addresses.length > 1 && (
                        <label className="mini-select">
                          <span>Wi-Fi IP</span>
                          <select
                            value={selectedIp}
                            onChange={(e) => setSelectedIp(e.target.value)}
                          >
                            {networkInfo.addresses.map((addr) => (
                              <option key={`${addr.name}-${addr.address}`} value={addr.address}>
                                {addr.address} ({addr.name})
                              </option>
                            ))}
                          </select>
                        </label>
                      )}

                      <label className="https-toggle">
                        <input
                          type="checkbox"
                          checked={useHttps}
                          onChange={(e) => setUseHttps(e.target.checked)}
                        />
                        <span>HTTPS (Recommended for Phone Gyro)</span>
                      </label>
                      {useHttps && (
                        <p className="cert-hint">
                          First time on phone: tap <em>Advanced → Proceed</em> if warned about the
                          local self-signed cert.
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* CALIBRATION OVERLAY CONTROLS */}
          {screen === 'calibrating' && (
            <div className="calibration-dock">
              <div className="cal-card">
                <div className="cal-steps">
                  <span className="cal-badge">
                    {controllerConnected ? 'PHONE PAIRED' : 'MOUSE / TEST MODE'}
                  </span>
                  <p>
                    1. Hold phone like a gun aimed at the red bullseye. 2. Tap{' '}
                    <strong>Calibrate</strong> on your phone. 3. Sweep left/right/up/down and tune
                    sensitivity.
                  </p>
                  {calibrationPing > 0 && (
                    <span className="cal-confirmed">Center calibrated!</span>
                  )}
                </div>

                <div className="cal-sliders">
                  <label>
                    <span>Horiz. Sens ({settings.sensitivityX.toFixed(2)}x)</span>
                    <input
                      type="range"
                      min="0.4"
                      max="2.5"
                      step="0.05"
                      value={settings.sensitivityX}
                      onChange={(e) =>
                        setSettings((s) => ({ ...s, sensitivityX: Number(e.target.value) }))
                      }
                    />
                  </label>
                  <label>
                    <span>Vert. Sens ({settings.sensitivityY.toFixed(2)}x)</span>
                    <input
                      type="range"
                      min="0.4"
                      max="2.5"
                      step="0.05"
                      value={settings.sensitivityY}
                      onChange={(e) =>
                        setSettings((s) => ({ ...s, sensitivityY: Number(e.target.value) }))
                      }
                    />
                  </label>
                </div>

                <div className="cal-buttons">
                  <button
                    type="button"
                    className="arcade-btn secondary"
                    onClick={() => setScreen('start')}
                  >
                    Back
                  </button>
                  <button type="button" className="arcade-btn accent" onClick={startNewGame}>
                    Start Hunting!
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* ROUND CLEAR OVERLAY */}
          {screen === 'roundClear' && roundSummary && (
            <div className="stage-overlay">
              <div className="arcade-card compact-modal">
                <h2 className="retro-font modal-title success">ROUND {round} CLEAR!</h2>
                <div className="stats-grid">
                  <div>
                    <span>DUCKS HIT</span>
                    <strong>
                      {roundSummary.hitCount} / {roundSummary.totalDucks}
                    </strong>
                  </div>
                  <div>
                    <span>SCORE</span>
                    <strong>{String(roundSummary.score).padStart(6, '0')}</strong>
                  </div>
                  {roundSummary.perfectBonus > 0 && (
                    <div className="perfect-banner">
                      <span>PERFECT ROUND BONUS!</span>
                      <strong>+{roundSummary.perfectBonus}</strong>
                    </div>
                  )}
                </div>
                <button type="button" className="arcade-btn accent" onClick={handleNextRound}>
                  NEXT ROUND (ROUND {round + 1})
                </button>
              </div>
            </div>
          )}

          {/* GAME OVER OVERLAY */}
          {screen === 'gameover' && roundSummary && (
            <div className="stage-overlay">
              <div className="arcade-card compact-modal">
                <h2 className="retro-font modal-title danger">GAME OVER</h2>
                <p className="gameover-sub">
                  Needed {roundSummary.passTarget} ducks — hit {roundSummary.hitCount} in Round{' '}
                  {round}.
                </p>

                <div className="stats-grid">
                  <div>
                    <span>FINAL SCORE</span>
                    <strong>{String(roundSummary.score).padStart(6, '0')}</strong>
                  </div>
                  <div>
                    <span>HIGH SCORE</span>
                    <strong>{String(highScore).padStart(6, '0')}</strong>
                  </div>
                  <div>
                    <span>ROUND REACHED</span>
                    <strong>{round}</strong>
                  </div>
                  <div>
                    <span>ACCURACY</span>
                    <strong>
                      {roundSummary.shotsFired > 0
                        ? `${Math.round((roundSummary.shotsHit / roundSummary.shotsFired) * 100)}%`
                        : '0%'}
                    </strong>
                  </div>
                </div>

                <div className="start-cta-row">
                  <button type="button" className="arcade-btn accent" onClick={startNewGame}>
                    <RotateCcw size={17} />
                    <span>PLAY AGAIN</span>
                  </button>
                  <button
                    type="button"
                    className="arcade-btn secondary"
                    onClick={() => setScreen('calibrating')}
                  >
                    <Target size={17} />
                    <span>CALIBRATE</span>
                  </button>
                  <button
                    type="button"
                    className="arcade-btn secondary"
                    onClick={() => setScreen('start')}
                  >
                    MENU
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </main>

      {/* Native Accessible Settings Modal (<dialog>) */}
      <dialog
        ref={settingsDialogRef}
        className="settings-dialog"
        aria-labelledby="settings-dialog-title"
        closedby="any"
      >
        <div className="dialog-header">
          <h1 id="settings-dialog-title" className="retro-font dialog-title">
            GAME &amp; ZAPPER SETTINGS
          </h1>
          <form method="dialog">
            <button type="submit" className="dialog-close" aria-label="Close settings">
              ✕
            </button>
          </form>
        </div>

        <div className="dialog-body">
          <div className="setting-row">
            <label htmlFor="difficulty-select">Difficulty</label>
            <select
              id="difficulty-select"
              value={settings.difficulty}
              onChange={(e) => setSettings((s) => ({ ...s, difficulty: e.target.value }))}
            >
              {Object.values(DIFFICULTY_PRESETS).map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.label} ({preset.shellsPerWave} shells, pass {Math.round(preset.passRatio * 10)}/10)
                </option>
              ))}
            </select>
          </div>

          <div className="setting-row">
            <label htmlFor="crosshair-select">Crosshair Style</label>
            <select
              id="crosshair-select"
              value={settings.crosshairStyle}
              onChange={(e) => setSettings((s) => ({ ...s, crosshairStyle: e.target.value }))}
            >
              {CROSSHAIR_STYLES.map((cs) => (
                <option key={cs.id} value={cs.id}>
                  {cs.label}
                </option>
              ))}
            </select>
          </div>

          <div className="setting-row">
            <label htmlFor="sens-x-slider">
              Horizontal Sensitivity ({settings.sensitivityX.toFixed(2)}x)
            </label>
            <input
              id="sens-x-slider"
              type="range"
              min="0.4"
              max="2.5"
              step="0.05"
              value={settings.sensitivityX}
              onChange={(e) =>
                setSettings((s) => ({ ...s, sensitivityX: Number(e.target.value) }))
              }
            />
          </div>

          <div className="setting-row">
            <label htmlFor="sens-y-slider">
              Vertical Sensitivity ({settings.sensitivityY.toFixed(2)}x)
            </label>
            <input
              id="sens-y-slider"
              type="range"
              min="0.4"
              max="2.5"
              step="0.05"
              value={settings.sensitivityY}
              onChange={(e) =>
                setSettings((s) => ({ ...s, sensitivityY: Number(e.target.value) }))
              }
            />
          </div>

          <div className="setting-row">
            <label htmlFor="smoothing-slider">
              Gyro Smoothing ({Math.round(settings.smoothing * 100)}%)
            </label>
            <input
              id="smoothing-slider"
              type="range"
              min="0"
              max="0.8"
              step="0.04"
              value={settings.smoothing}
              onChange={(e) =>
                setSettings((s) => ({ ...s, smoothing: Number(e.target.value) }))
              }
            />
          </div>

          <div className="setting-row switch-row">
            <label htmlFor="sound-toggle">Retro Sound Effects</label>
            <input
              id="sound-toggle"
              type="checkbox"
              switch=""
              checked={settings.soundEnabled}
              onChange={(e) =>
                setSettings((s) => ({ ...s, soundEnabled: e.target.checked }))
              }
            />
          </div>

          <div className="setting-row switch-row">
            <label htmlFor="vib-toggle">Controller Vibration Feedback</label>
            <input
              id="vib-toggle"
              type="checkbox"
              switch=""
              checked={settings.vibrationEnabled}
              onChange={(e) =>
                setSettings((s) => ({ ...s, vibrationEnabled: e.target.checked }))
              }
            />
          </div>
        </div>

        <form method="dialog" className="dialog-footer">
          <button
            type="button"
            className="arcade-btn secondary"
            onClick={() => setSettings(DEFAULT_SETTINGS)}
          >
            Reset Defaults
          </button>
          <button type="submit" className="arcade-btn accent" autoFocus>
            Done
          </button>
        </form>
      </dialog>

      {/* Whole-Website Phone Crosshair Cursor */}
      {controllerConnected && (
        <div
          ref={globalCursorRef}
          popover="manual"
          className={`zapper-global-cursor style-${settings.crosshairStyle}`}
          aria-hidden="true"
        >
          <svg width="56" height="56" viewBox="-28 -28 56 56">
            {settings.crosshairStyle === 'tactical' ? (
              <>
                <circle cx="0" cy="0" r="18" className="z-outline" />
                <circle cx="0" cy="0" r="18" className="z-stroke-tactical" />
                <path d="M-26 0 H-11 M11 0 H26 M0 -26 V-11 M0 11 V26" className="z-stroke-tactical" />
                <circle cx="0" cy="0" r="3.5" fill="#ff3b30" />
              </>
            ) : settings.crosshairStyle === 'arcade' ? (
              <>
                <circle cx="0" cy="0" r="22" className="z-outline" />
                <circle cx="0" cy="0" r="22" className="z-stroke-arcade-outer" />
                <circle cx="0" cy="0" r="11" className="z-stroke-arcade-inner" />
                <circle cx="0" cy="0" r="3" fill="#ffffff" />
              </>
            ) : (
              <>
                <circle cx="0" cy="0" r="20" className="z-outline" />
                <path d="M-27 0 H-8 M8 0 H27 M0 -27 V-8 M0 8 V27" className="z-outline" />
                <circle cx="0" cy="0" r="20" className="z-stroke-zapper" />
                <path d="M-27 0 H-8 M8 0 H27 M0 -27 V-8 M0 8 V27" className="z-stroke-zapper" />
                <rect x="-2" y="-2" width="4" height="4" fill="#ffffff" />
              </>
            )}
          </svg>
        </div>
      )}
    </div>
  );
}
