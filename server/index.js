const path = require('path');
const fs = require('fs');
const http = require('http');
const https = require('https');
const express = require('express');
const cors = require('cors');
const { Server } = require('socket.io');

const { getLocalNetworkAddresses, getOrCreateSelfSignedCert } = require('./network');
const SessionManager = require('./sessionManager');

const HTTP_PORT = Number(process.env.PORT) || 3000;
const HTTPS_PORT = Number(process.env.HTTPS_PORT) || 3443;
const IS_CLOUD = Boolean(
  process.env.RENDER ||
    process.env.RENDER_EXTERNAL_URL ||
    process.env.DISABLE_LOCAL_HTTPS === 'true'
);
const CORS_ORIGIN = process.env.CORS_ORIGIN || '*';
const CLIENT_DIST_DIR = path.join(__dirname, '..', 'client', 'dist');

const app = express();
app.set('trust proxy', 1);
app.use(cors({ origin: CORS_ORIGIN }));
app.use(express.json());

const sessions = new SessionManager();

// Expose LAN IP addresses & available ports so the PC screen can build accurate QR URLs
app.get('/api/network-info', (_req, res) => {
  const addresses = IS_CLOUD ? [] : getLocalNetworkAddresses();
  const primaryIp = addresses[0]?.address || '127.0.0.1';

  res.json({
    isCloud: IS_CLOUD,
    primaryIp,
    addresses,
    httpPort: HTTP_PORT,
    httpsPort: HTTPS_PORT,
    hasClientBuild: fs.existsSync(path.join(CLIENT_DIST_DIR, 'index.html')),
  });
});

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', activeSessions: sessions.sessions.size });
});

if (fs.existsSync(CLIENT_DIST_DIR)) {
  app.use(express.static(CLIENT_DIST_DIR));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/socket.io')) {
      return next();
    }
    res.sendFile(path.join(CLIENT_DIST_DIR, 'index.html'));
  });
}

const httpServer = http.createServer(app);

let httpsServer = null;
if (!IS_CLOUD) {
  try {
    const addresses = getLocalNetworkAddresses();
    const creds = getOrCreateSelfSignedCert(addresses);
    httpsServer = https.createServer(creds, app);
  } catch (err) {
    console.warn('[HTTPS] Could not initialize self-signed HTTPS server:', err.message);
  }
}

const io = new Server({
  cors: {
    origin: CORS_ORIGIN,
    methods: ['GET', 'POST'],
  },
  pingInterval: 5000,
  pingTimeout: 10000,
});

io.attach(httpServer);
if (httpsServer) {
  io.attach(httpsServer);
}

io.on('connection', (socket) => {
  // PC Host creates or resumes a game session
  socket.on('host:create-session', (payload = {}, ack) => {
    const session = sessions.createOrResumeHostSession(socket.id, payload.sessionId);
    socket.join(`session:${session.sessionId}`);

    const response = {
      ok: true,
      sessionId: session.sessionId,
      controllerConnected: session.controllerConnected,
      controllerInfo: session.controllerInfo,
    };

    if (typeof ack === 'function') ack(response);

    if (session.controllerConnected && session.controllerSocketId) {
      io.to(session.controllerSocketId).emit('session:host-status', { connected: true });
    }
  });

  // PC Host manually disconnects current paired phone
  socket.on('host:kick-controller', (_payload, ack) => {
    const result = sessions.kickController(socket.id);
    if (result?.kickedSocketId) {
      io.to(result.kickedSocketId).emit('controller:kicked', {
        message: 'Disconnected by PC host.',
      });
    }
    if (typeof ack === 'function') ack({ ok: Boolean(result) });
  });

  // PC Host syncs high-level state/settings back to phone (mode, round, ammo, calibration)
  socket.on('host:sync-state', (payload = {}) => {
    const entry = sessions.getBySocket(socket.id);
    if (!entry || entry.role !== 'host') return;
    if (entry.session.controllerConnected && entry.session.controllerSocketId) {
      io.to(entry.session.controllerSocketId).emit('controller:host-state', payload);
    }
  });

  // PC Host triggers haptic/hit feedback on phone
  socket.on('host:hit-feedback', (payload = {}) => {
    const entry = sessions.getBySocket(socket.id);
    if (!entry || entry.role !== 'host') return;
    if (entry.session.controllerConnected && entry.session.controllerSocketId) {
      io.to(entry.session.controllerSocketId).emit('controller:hit-feedback', payload);
    }
  });

  // Mobile Controller joins an existing PC game session
  socket.on('controller:join', (payload = {}, ack) => {
    const result = sessions.joinController(
      payload.sessionId,
      socket.id,
      payload.controllerToken,
      payload.deviceInfo
    );

    if (!result.ok) {
      if (typeof ack === 'function') ack(result);
      return;
    }

    const { session, controllerToken } = result;
    socket.join(`session:${session.sessionId}`);

    io.to(session.hostSocketId).emit('host:controller-connected', {
      sessionId: session.sessionId,
      controllerInfo: session.controllerInfo,
    });

    if (typeof ack === 'function') {
      ack({
        ok: true,
        sessionId: session.sessionId,
        controllerToken,
        hostConnected: session.hostConnected,
      });
    }
  });

  // Real-time normalized crosshair coordinates (0..1) from phone gyroscope
  socket.on('controller:aim', (payload) => {
    const entry = sessions.getBySocket(socket.id);
    if (!entry || entry.role !== 'controller') return;
    const { session } = entry;
    if (!session.hostConnected || !session.hostSocketId) return;

    io.to(session.hostSocketId).emit('host:aim', {
      x: payload.x,
      y: payload.y,
      t: payload.t,
    });
  });

  // Instant trigger pull from phone
  socket.on('controller:shoot', (payload = {}) => {
    const entry = sessions.getBySocket(socket.id);
    if (!entry || entry.role !== 'controller') return;
    const { session } = entry;
    if (!session.hostConnected || !session.hostSocketId) return;

    io.to(session.hostSocketId).emit('host:shoot', {
      x: payload.x,
      y: payload.y,
      t: payload.t || Date.now(),
    });
  });

  // Phone calibration event -> PC shows center calibration reticle / feedback
  socket.on('controller:calibrate', (payload = {}) => {
    const entry = sessions.getBySocket(socket.id);
    if (!entry || entry.role !== 'controller') return;
    const { session } = entry;
    if (!session.hostConnected || !session.hostSocketId) return;

    io.to(session.hostSocketId).emit('host:calibrated', {
      t: Date.now(),
      ...payload,
    });
  });

  // Phone UI commands (e.g., "start-game", "pause", "toggle-calibration", "sensitivity-update")
  socket.on('controller:command', (payload = {}) => {
    const entry = sessions.getBySocket(socket.id);
    if (!entry || entry.role !== 'controller') return;
    const { session } = entry;
    if (!session.hostConnected || !session.hostSocketId) return;

    io.to(session.hostSocketId).emit('host:controller-command', payload);
  });

  // Latency ping check
  socket.on('controller:ping', (sentAt, ack) => {
    if (typeof ack === 'function') ack(sentAt);
  });

  socket.on('disconnect', () => {
    const disconnected = sessions.handleDisconnect(socket.id);
    if (!disconnected) return;

    const { role, session } = disconnected;
    if (role === 'controller' && session.hostConnected && session.hostSocketId) {
      io.to(session.hostSocketId).emit('host:controller-disconnected', {
        sessionId: session.sessionId,
      });
    } else if (role === 'host' && session.controllerConnected && session.controllerSocketId) {
      io.to(session.controllerSocketId).emit('session:host-status', {
        connected: false,
      });
    }
  });
});

setInterval(() => sessions.pruneExpired(), 60 * 1000);

httpServer.listen(HTTP_PORT, '0.0.0.0', () => {
  if (IS_CLOUD) {
    const externalUrl = process.env.RENDER_EXTERNAL_URL || `port ${HTTP_PORT}`;
    console.log(`\n[Duck Hunt] Cloud server listening on 0.0.0.0:${HTTP_PORT} (${externalUrl})`);
  } else {
    const addrs = getLocalNetworkAddresses();
    const primary = addrs[0]?.address || 'localhost';
    console.log(`\n[Duck Hunt] HTTP  server listening on http://localhost:${HTTP_PORT} (LAN: http://${primary}:${HTTP_PORT})`);
  }
});

if (httpsServer) {
  httpsServer.listen(HTTPS_PORT, '0.0.0.0', () => {
    const addrs = getLocalNetworkAddresses();
    const primary = addrs[0]?.address || 'localhost';
    console.log(`[Duck Hunt] HTTPS server listening on https://localhost:${HTTPS_PORT} (LAN: https://${primary}:${HTTPS_PORT})`);
  });
}
