import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  Crosshair,
  Maximize2,
  Play,
  RotateCcw,
  Sliders,
  Target,
  Vibrate,
  Wifi,
  WifiOff,
  Zap,
  AlertTriangle,
} from 'lucide-react';
import { getSocket } from '../services/socket';
import {
  AimFilter,
  computeRawAim,
  createCalibrationReference,
  getScreenAngle,
} from '../utils/aimMath';

function getInitialSessionFromUrl() {
  const params = new URLSearchParams(window.location.search);
  return (params.get('session') || '').trim().toUpperCase();
}

function getOrCreateControllerToken() {
  const key = 'duckhunt_controller_token';
  try {
    let token = sessionStorage.getItem(key);
    if (!token) {
      token = `ctrl_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
      sessionStorage.setItem(key, token);
    }
    return token;
  } catch {
    return `ctrl_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  }
}

export default function MobileController({ onSwitchToPC }) {
  const [sessionInput, setSessionInput] = useState(getInitialSessionFromUrl);
  const [activeSession, setActiveSession] = useState(getInitialSessionFromUrl);
  const [connectionState, setConnectionState] = useState('connecting'); // 'connecting' | 'paired' | 'error' | 'host-offline' | 'kicked'
  const [connectionError, setConnectionError] = useState('');
  const [latencyMs, setLatencyMs] = useState(null);

  // Gyroscope & permission states
  // 'unknown' | 'needs-permission' | 'active' | 'denied' | 'unsupported' | 'no-data'
  const [gyroStatus, setGyroStatus] = useState('unknown');
  const [isCalibrated, setIsCalibrated] = useState(false);
  const [showTuningDrawer, setShowTuningDrawer] = useState(false);

  // Synced game telemetry from PC
  const [pcState, setPcState] = useState({
    screen: 'start',
    round: 1,
    score: 0,
    ammo: 3,
    maxAmmo: 3,
    reloading: false,
  });

  // Controller tuning settings
  const [sensX, setSensX] = useState(1.0);
  const [sensY, setSensY] = useState(1.0);
  const [smoothing, setSmoothing] = useState(0.32);
  const [vibrationEnabled, setVibrationEnabled] = useState(true);
  const [shotFlash, setShotFlash] = useState(false);
  const [hitBanner, setHitBanner] = useState(null);

  // High-frequency mutable refs (zero React re-renders during 60Hz gyro updates)
  const latestRawOrientationRef = useRef({ alpha: 0, beta: 0, gamma: 0, valid: false });
  const calibrationRef = useRef(null);
  const aimFilterRef = useRef(new AimFilter());
  const currentAimRef = useRef({ x: 0.5, y: 0.5 });
  const lastSentAimRef = useRef({ x: 0.5, y: 0.5, time: 0 });
  const lastShotAtRef = useRef(0);
  const settingsRef = useRef({ sensitivityX: 1.0, sensitivityY: 1.0, smoothing: 0.32 });
  const vibrationRef = useRef(true);
  const miniDotRef = useRef(null);
  const controllerTokenRef = useRef(getOrCreateControllerToken());

  settingsRef.current = {
    sensitivityX: sensX,
    sensitivityY: sensY,
    smoothing,
    deadZone: 0.0025,
  };
  vibrationRef.current = vibrationEnabled;

  // Join session via Socket.IO
  const joinSession = useCallback((code) => {
    const clean = String(code || '').trim().toUpperCase();
    if (!clean) {
      setConnectionState('error');
      setConnectionError('Enter the 6-character session code shown on the PC screen.');
      return;
    }

    const socket = getSocket();
    setConnectionState('connecting');
    setConnectionError('');

    socket.emit(
      'controller:join',
      {
        sessionId: clean,
        controllerToken: controllerTokenRef.current,
        deviceInfo: {
          userAgent: navigator.userAgent,
          hasGyro: typeof window.DeviceOrientationEvent !== 'undefined',
        },
      },
      (res) => {
        if (res?.ok) {
          setActiveSession(res.sessionId);
          setConnectionState('paired');
          setConnectionError('');
          if (res.controllerToken) {
            controllerTokenRef.current = res.controllerToken;
          }
        } else {
          setConnectionState('error');
          setConnectionError(res?.message || 'Unable to join game session.');
        }
      }
    );
  }, []);

  useEffect(() => {
    const socket = getSocket();

    const onConnect = () => {
      if (activeSession) {
        joinSession(activeSession);
      } else {
        setConnectionState('error');
        setConnectionError('Scan the QR code on the PC or enter a Session ID.');
      }
    };

    const onDisconnect = () => {
      setConnectionState('connecting');
    };

    const onHostStatus = (payload) => {
      if (!payload?.connected) {
        setConnectionState('host-offline');
      } else {
        setConnectionState('paired');
      }
    };

    const onKicked = (payload) => {
      setConnectionState('kicked');
      setConnectionError(payload?.message || 'Disconnected by PC host.');
    };

    const onHostState = (state) => {
      if (!state) return;
      setPcState((prev) => ({
        ...prev,
        screen: state.screen ?? prev.screen,
        round: state.round ?? prev.round,
        score: state.score ?? prev.score,
        ammo: state.ammo ?? prev.ammo,
        maxAmmo: state.maxAmmo ?? prev.maxAmmo,
        reloading: Boolean(state.reloading),
      }));
      if (state.settings) {
        if (typeof state.settings.sensitivityX === 'number') setSensX(state.settings.sensitivityX);
        if (typeof state.settings.sensitivityY === 'number') setSensY(state.settings.sensitivityY);
        if (typeof state.settings.smoothing === 'number') setSmoothing(state.settings.smoothing);
        if (typeof state.settings.vibrationEnabled === 'number' || typeof state.settings.vibrationEnabled === 'boolean') {
          setVibrationEnabled(Boolean(state.settings.vibrationEnabled));
        }
      }
    };

    const onHitFeedback = (fb) => {
      if (fb?.hit) {
        setHitBanner(`+${fb.points} HIT!`);
        setTimeout(() => setHitBanner(null), 700);
        if (vibrationRef.current && navigator.vibrate) {
          navigator.vibrate([25, 35, 55]);
        }
      }
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('session:host-status', onHostStatus);
    socket.on('controller:kicked', onKicked);
    socket.on('controller:host-state', onHostState);
    socket.on('controller:hit-feedback', onHitFeedback);

    if (socket.connected && activeSession) {
      joinSession(activeSession);
    }

    const pingInterval = setInterval(() => {
      if (!socket.connected) return;
      const start = performance.now();
      socket.emit('controller:ping', start, () => {
        setLatencyMs(Math.round(performance.now() - start));
      });
    }, 3000);

    return () => {
      clearInterval(pingInterval);
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('session:host-status', onHostStatus);
      socket.off('controller:kicked', onKicked);
      socket.off('controller:host-state', onHostState);
      socket.off('controller:hit-feedback', onHitFeedback);
    };
  }, [activeSession, joinSession]);

  // Keep screen awake during play (Wake Lock API)
  useEffect(() => {
    let wakeLock = null;
    const requestWakeLock = async () => {
      try {
        if ('wakeLock' in navigator && document.visibilityState === 'visible') {
          wakeLock = await navigator.wakeLock.request('screen');
        }
      } catch {
        // WakeLock optional
      }
    };
    requestWakeLock();
    document.addEventListener('visibilitychange', requestWakeLock);
    return () => {
      document.removeEventListener('visibilitychange', requestWakeLock);
      if (wakeLock) wakeLock.release().catch(() => {});
    };
  }, []);

  // DeviceOrientation listener & 60Hz battery-friendly aim emitter
  const attachOrientationListener = useCallback(() => {
    let gotValidReading = false;
    const noDataTimeout = setTimeout(() => {
      if (!gotValidReading) {
        setGyroStatus('no-data');
      }
    }, 2200);

    const handleOrientation = (event) => {
      if (event.alpha === null || event.beta === null || event.gamma === null) {
        return;
      }

      if (!gotValidReading) {
        gotValidReading = true;
        clearTimeout(noDataTimeout);
        setGyroStatus('active');
      }

      latestRawOrientationRef.current = {
        alpha: event.alpha,
        beta: event.beta,
        gamma: event.gamma,
        valid: true,
      };

      // Auto-calibrate on very first sensor reading if not yet calibrated
      if (!calibrationRef.current) {
        calibrationRef.current = createCalibrationReference(
          event.alpha,
          event.beta,
          event.gamma,
          getScreenAngle()
        );
        aimFilterRef.current.reset(0.5, 0.5);
        setIsCalibrated(true);
      }

      const raw = computeRawAim(
        event.alpha,
        event.beta,
        event.gamma,
        calibrationRef.current,
        settingsRef.current
      );
      const filtered = aimFilterRef.current.update(raw.x, raw.y, settingsRef.current);
      currentAimRef.current = filtered;

      // Update miniature local aim preview dot directly without React re-render
      if (miniDotRef.current) {
        miniDotRef.current.style.left = `${(filtered.x * 100).toFixed(2)}%`;
        miniDotRef.current.style.top = `${(filtered.y * 100).toFixed(2)}%`;
      }

      // Throttle Socket.IO emissions to ~60Hz and skip identical resting frames
      const now = performance.now();
      const last = lastSentAimRef.current;
      const movedEnough =
        Math.abs(filtered.x - last.x) > 0.0008 || Math.abs(filtered.y - last.y) > 0.0008;

      if (now - last.time >= 16 && movedEnough) {
        const socket = getSocket();
        if (socket.connected) {
          socket.emit('controller:aim', {
            x: Number(filtered.x.toFixed(4)),
            y: Number(filtered.y.toFixed(4)),
            t: Date.now(),
          });
          lastSentAimRef.current = { x: filtered.x, y: filtered.y, time: now };
        }
      }
    };

    window.addEventListener('deviceorientation', handleOrientation, true);
    return () => {
      clearTimeout(noDataTimeout);
      window.removeEventListener('deviceorientation', handleOrientation, true);
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.DeviceOrientationEvent === 'undefined') {
      setGyroStatus('unsupported');
      return undefined;
    }

    if (typeof window.DeviceOrientationEvent.requestPermission === 'function') {
      setGyroStatus('needs-permission');
      return undefined;
    }

    return attachOrientationListener();
  }, [attachOrientationListener]);

  // Explicit permission request (iOS 13+) + Calibration trigger
  const handleCalibrate = async () => {
    if (
      typeof window.DeviceOrientationEvent !== 'undefined' &&
      typeof window.DeviceOrientationEvent.requestPermission === 'function' &&
      gyroStatus !== 'active'
    ) {
      try {
        const permission = await window.DeviceOrientationEvent.requestPermission();
        if (permission !== 'granted') {
          setGyroStatus('denied');
          return;
        }
        attachOrientationListener();
      } catch {
        setGyroStatus('denied');
        return;
      }
    }

    const raw = latestRawOrientationRef.current;
    if (raw.valid) {
      calibrationRef.current = createCalibrationReference(
        raw.alpha,
        raw.beta,
        raw.gamma,
        getScreenAngle()
      );
      aimFilterRef.current.reset(0.5, 0.5);
      currentAimRef.current = { x: 0.5, y: 0.5 };
      lastSentAimRef.current = { x: 0.5, y: 0.5, time: performance.now() };
      setIsCalibrated(true);

      if (miniDotRef.current) {
        miniDotRef.current.style.left = '50%';
        miniDotRef.current.style.top = '50%';
      }

      const socket = getSocket();
      if (socket.connected) {
        socket.emit('controller:aim', { x: 0.5, y: 0.5, t: Date.now() });
        socket.emit('controller:calibrate', { screenAngle: getScreenAngle() });
      }
    }

    if (vibrationRef.current && navigator.vibrate) {
      navigator.vibrate(25);
    }
  };

  // Instant trigger pull (with anti-duplicate debounce for touch/pointer)
  const handleTriggerPull = (e) => {
    e.preventDefault();
    const now = performance.now();
    if (now - lastShotAtRef.current < 90) return; // Prevent duplicate touch/pointer events
    lastShotAtRef.current = now;

    if (vibrationRef.current && navigator.vibrate) {
      navigator.vibrate(35);
    }

    setShotFlash(true);
    setTimeout(() => setShotFlash(false), 110);

    const socket = getSocket();
    if (socket.connected) {
      socket.emit('controller:shoot', {
        x: Number(currentAimRef.current.x.toFixed(4)),
        y: Number(currentAimRef.current.y.toFixed(4)),
        t: Date.now(),
      });
    }
  };

  const pushSettingsToHost = (patch) => {
    const socket = getSocket();
    if (socket.connected) {
      socket.emit('controller:command', { type: 'update-settings', patch });
    }
  };

  const requestLandscapeFullscreen = async () => {
    try {
      if (document.documentElement.requestFullscreen && !document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      }
      if (window.screen?.orientation?.lock) {
        await window.screen.orientation.lock('landscape');
      }
    } catch {
      // Orientation lock optional on browsers that disallow it
    }
  };

  const sendCommand = (type) => {
    const socket = getSocket();
    if (socket.connected) {
      socket.emit('controller:command', { type });
    }
  };

  return (
    <div className={`mobile-shell ${shotFlash ? 'is-firing' : ''}`}>
      {/* Top Status Strip */}
      <header className="mobile-topbar">
        <div className="mobile-status-cluster">
          <span
            className={`m-pill ${connectionState === 'paired' ? 'ok' : 'warn'}`}
            title="Connection status"
          >
            {connectionState === 'paired' ? <Wifi size={13} /> : <WifiOff size={13} />}
            <span>
              {connectionState === 'paired'
                ? `PAIRED · ${activeSession}`
                : connectionState === 'host-offline'
                ? 'PC OFFLINE'
                : 'CONNECTING'}
            </span>
          </span>

          <span
            className={`m-pill ${gyroStatus === 'active' ? 'ok' : 'err'}`}
            title="Gyroscope sensor status"
          >
            <Activity size={13} />
            <span>
              {gyroStatus === 'active'
                ? 'GYRO LIVE'
                : gyroStatus === 'needs-permission'
                ? 'TAP ENABLE'
                : gyroStatus === 'denied'
                ? 'DENIED'
                : gyroStatus === 'no-data'
                ? 'NO SENSOR'
                : gyroStatus === 'unsupported'
                ? 'NO GYRO'
                : 'CHECKING'}
            </span>
          </span>

          {latencyMs !== null && (
            <span className="m-pill neutral">{latencyMs} ms</span>
          )}
        </div>

        <div className="mobile-top-actions">
          <button
            type="button"
            className="m-icon-btn"
            onClick={() => setShowTuningDrawer((v) => !v)}
            aria-label="Sensitivity & Settings"
          >
            <Sliders size={17} />
          </button>
          <button
            type="button"
            className="m-icon-btn"
            onClick={requestLandscapeFullscreen}
            aria-label="Fullscreen Landscape"
            title="Lock Landscape / Fullscreen"
          >
            <Maximize2 size={17} />
          </button>
        </div>
      </header>

      {/* Error / Manual Session Code Banner */}
      {(connectionState === 'error' || connectionState === 'kicked') && (
        <div className="mobile-alert-card">
          <AlertTriangle size={18} />
          <div className="alert-body">
            <strong>{connectionError}</strong>
            <form
              className="manual-join-form"
              onSubmit={(e) => {
                e.preventDefault();
                joinSession(sessionInput);
              }}
            >
              <input
                type="text"
                maxLength={8}
                placeholder="Session ID (e.g. A7K9P2)"
                value={sessionInput}
                onChange={(e) => setSessionInput(e.target.value.toUpperCase())}
              />
              <button type="submit">JOIN</button>
            </form>
          </div>
        </div>
      )}

      {/* Gyroscope Permission / HTTPS Diagnostic Fallback */}
      {(gyroStatus === 'denied' || gyroStatus === 'unsupported' || gyroStatus === 'no-data') && (
        <div className="mobile-alert-card warning">
          <AlertTriangle size={18} />
          <div className="alert-body">
            {gyroStatus === 'denied' && (
              <span>
                Motion permission denied. Allow Motion &amp; Orientation access in browser settings
                and reload.
              </span>
            )}
            {gyroStatus === 'unsupported' && (
              <span>
                DeviceOrientation API is unavailable on this browser. Use Android Chrome or iOS
                Safari.
              </span>
            )}
            {gyroStatus === 'no-data' && (
              <span>
                No gyroscope readings received.{' '}
                {!window.isSecureContext
                  ? 'Modern mobile browsers require HTTPS for motion sensors — open the HTTPS QR link from the PC screen.'
                  : 'Check that device motion sensors are enabled.'}
              </span>
            )}
          </div>
        </div>
      )}

      {/* Main Landscape Gun Layout */}
      <main className="mobile-grip-layout">
        {/* Left Grip Column: Calibration, Aim Preview, Game Flow */}
        <section className="grip-left">
          <div className="telemetry-card">
            <div className="tele-row">
              <div>
                <span className="tele-label">ROUND</span>
                <strong className="tele-val">{String(pcState.round).padStart(2, '0')}</strong>
              </div>
              <div>
                <span className="tele-label">SCORE</span>
                <strong className="tele-val">{String(pcState.score).padStart(6, '0')}</strong>
              </div>
              <div>
                <span className="tele-label">AMMO</span>
                <strong className="tele-val">
                  {pcState.ammo}/{pcState.maxAmmo}
                </strong>
              </div>
            </div>

            <div className="mini-reticle-box" aria-label="Live aim preview">
              <div className="mini-crosshair-lines" />
              <div ref={miniDotRef} className="mini-dot" />
              <span className="mini-caption">
                {isCalibrated ? 'AIM TRACKING' : 'TAP CALIBRATE'}
              </span>
            </div>
          </div>

          <div className="grip-controls-stack">
            <button
              type="button"
              className={`m-action-btn calibrate ${
                gyroStatus === 'needs-permission' ? 'pulse-cta' : ''
              }`}
              onClick={handleCalibrate}
            >
              <Target size={20} />
              <span>
                {gyroStatus === 'needs-permission'
                  ? 'ENABLE GYRO & CALIBRATE'
                  : 'RECALIBRATE CENTER'}
              </span>
            </button>

            <div className="m-secondary-row">
              {pcState.screen === 'roundClear' ? (
                <button
                  type="button"
                  className="m-action-btn start"
                  onClick={() => sendCommand('next-round')}
                >
                  <Play size={18} />
                  <span>NEXT ROUND</span>
                </button>
              ) : pcState.screen === 'start' || pcState.screen === 'calibrating' || pcState.screen === 'gameover' ? (
                <button
                  type="button"
                  className="m-action-btn start"
                  onClick={() => sendCommand('start-game')}
                >
                  <Play size={18} />
                  <span>{pcState.screen === 'gameover' ? 'PLAY AGAIN' : 'START HUNT'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="m-action-btn secondary"
                  onClick={() => sendCommand('open-calibration')}
                >
                  <RotateCcw size={17} />
                  <span>TEST SCREEN</span>
                </button>
              )}

              <button
                type="button"
                className={`m-action-btn vib ${vibrationEnabled ? 'on' : ''}`}
                onClick={() => {
                  const next = !vibrationEnabled;
                  setVibrationEnabled(next);
                  pushSettingsToHost({ vibrationEnabled: next });
                }}
                aria-label="Toggle Vibration"
              >
                <Vibrate size={18} />
                <span>{vibrationEnabled ? 'HAPTIC ON' : 'HAPTIC OFF'}</span>
              </button>
            </div>
          </div>
        </section>

        {/* Right Grip Column: Big Ergonomic Trigger */}
        <section className="grip-right">
          {hitBanner && <div className="mobile-hit-toast">{hitBanner}</div>}

          <button
            type="button"
            className={`trigger-button ${pcState.reloading ? 'reloading' : ''} ${
              pcState.ammo === 0 && pcState.screen === 'playing' ? 'empty' : ''
            }`}
            onPointerDown={handleTriggerPull}
            onContextMenu={(e) => e.preventDefault()}
            aria-label="Fire Weapon"
          >
            <div className="trigger-ring">
              <Crosshair size={44} strokeWidth={2.4} />
              <span className="trigger-label">
                {pcState.reloading ? 'RELOADING...' : 'FIRE'}
              </span>
              <span className="trigger-sub">
                {pcState.screen === 'playing'
                  ? `${pcState.ammo} SHELL${pcState.ammo === 1 ? '' : 'S'} LEFT`
                  : 'TAP TO TEST FIRE'}
              </span>
            </div>
          </button>
        </section>
      </main>

      {/* Sensitivity & Tuning Drawer */}
      {showTuningDrawer && (
        <section className="tuning-drawer" aria-label="Aim Sensitivity Tuning">
          <div className="drawer-header">
            <h3>
              <Zap size={15} /> GYRO TUNING
            </h3>
            <button type="button" onClick={() => setShowTuningDrawer(false)}>
              Done
            </button>
          </div>

          <div className="drawer-sliders">
            <label>
              <span>Horizontal Sensitivity ({sensX.toFixed(2)}x)</span>
              <input
                type="range"
                min="0.4"
                max="2.5"
                step="0.05"
                value={sensX}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setSensX(v);
                  pushSettingsToHost({ sensitivityX: v });
                }}
              />
            </label>

            <label>
              <span>Vertical Sensitivity ({sensY.toFixed(2)}x)</span>
              <input
                type="range"
                min="0.4"
                max="2.5"
                step="0.05"
                value={sensY}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setSensY(v);
                  pushSettingsToHost({ sensitivityY: v });
                }}
              />
            </label>

            <label>
              <span>Smoothing ({Math.round(smoothing * 100)}%)</span>
              <input
                type="range"
                min="0"
                max="0.8"
                step="0.04"
                value={smoothing}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setSmoothing(v);
                  pushSettingsToHost({ smoothing: v });
                }}
              />
            </label>
          </div>

          <div className="drawer-footer">
            <button
              type="button"
              className="m-link-btn"
              onClick={() => {
                setSensX(1.0);
                setSensY(1.0);
                setSmoothing(0.32);
                pushSettingsToHost({ sensitivityX: 1.0, sensitivityY: 1.0, smoothing: 0.32 });
              }}
            >
              Reset Sensitivity
            </button>
            <button type="button" className="m-link-btn" onClick={onSwitchToPC}>
              Switch to PC View
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
