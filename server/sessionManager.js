const SESSION_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ORPHAN_TTL_MS = 1000 * 60 * 15; // 15 minutes

function generateSessionId(length = 6) {
  let id = '';
  for (let i = 0; i < length; i += 1) {
    id += SESSION_CODE_CHARS[Math.floor(Math.random() * SESSION_CODE_CHARS.length)];
  }
  return id;
}

class SessionManager {
  constructor() {
    this.sessions = new Map();
    this.socketToSession = new Map();
  }

  createOrResumeHostSession(hostSocketId, requestedSessionId) {
    const cleanRequested =
      typeof requestedSessionId === 'string'
        ? requestedSessionId.trim().toUpperCase().replace(/[^A-Z0-9]/g, '')
        : '';

    if (cleanRequested && this.sessions.has(cleanRequested)) {
      const existing = this.sessions.get(cleanRequested);
      // Only resume if previous host is gone or matches
      if (!existing.hostConnected || existing.hostSocketId === hostSocketId) {
        existing.hostSocketId = hostSocketId;
        existing.hostConnected = true;
        existing.hostDisconnectedAt = null;
        existing.updatedAt = Date.now();
        this.socketToSession.set(hostSocketId, {
          sessionId: cleanRequested,
          role: 'host',
        });
        return existing;
      }
    }

    let sessionId = cleanRequested && cleanRequested.length >= 4 && !this.sessions.has(cleanRequested)
      ? cleanRequested
      : generateSessionId(6);

    while (this.sessions.has(sessionId)) {
      sessionId = generateSessionId(6);
    }

    const session = {
      sessionId,
      hostSocketId,
      hostConnected: true,
      hostDisconnectedAt: null,
      controllerSocketId: null,
      controllerConnected: false,
      controllerToken: null,
      controllerInfo: null,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    this.sessions.set(sessionId, session);
    this.socketToSession.set(hostSocketId, { sessionId, role: 'host' });
    return session;
  }

  joinController(sessionId, controllerSocketId, controllerToken, deviceInfo = {}) {
    const normalized = String(sessionId || '')
      .trim()
      .toUpperCase();
    const session = this.sessions.get(normalized);

    if (!session) {
      return {
        ok: false,
        code: 'SESSION_NOT_FOUND',
        message: 'Game session not found. Check the code or rescan the QR code on the PC screen.',
      };
    }

    if (!session.hostConnected) {
      return {
        ok: false,
        code: 'HOST_OFFLINE',
        message: 'The PC game window is currently disconnected.',
      };
    }

    // Prevent unrelated controllers from hijacking an active session
    const hasActiveDifferentController =
      session.controllerConnected &&
      session.controllerSocketId &&
      session.controllerSocketId !== controllerSocketId &&
      session.controllerToken !== controllerToken;

    if (hasActiveDifferentController) {
      return {
        ok: false,
        code: 'SESSION_LOCKED',
        message: 'Another phone controller is already paired to this game session.',
      };
    }

    const assignedToken =
      controllerToken ||
      session.controllerToken ||
      `ctrl_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;

    // Clean up old socket mapping if same controller reconnected with a new socket
    if (session.controllerSocketId && session.controllerSocketId !== controllerSocketId) {
      this.socketToSession.delete(session.controllerSocketId);
    }

    session.controllerSocketId = controllerSocketId;
    session.controllerConnected = true;
    session.controllerToken = assignedToken;
    session.controllerInfo = {
      userAgent: deviceInfo.userAgent || '',
      hasGyro: Boolean(deviceInfo.hasGyro),
      connectedAt: Date.now(),
    };
    session.updatedAt = Date.now();

    this.socketToSession.set(controllerSocketId, {
      sessionId: normalized,
      role: 'controller',
    });

    return { ok: true, session, controllerToken: assignedToken };
  }

  kickController(hostSocketId) {
    const mapping = this.socketToSession.get(hostSocketId);
    if (!mapping || mapping.role !== 'host') return null;

    const session = this.sessions.get(mapping.sessionId);
    if (!session) return null;

    const oldControllerId = session.controllerSocketId;
    if (oldControllerId) {
      this.socketToSession.delete(oldControllerId);
    }

    session.controllerSocketId = null;
    session.controllerConnected = false;
    session.controllerToken = null;
    session.controllerInfo = null;
    session.updatedAt = Date.now();

    return { session, kickedSocketId: oldControllerId };
  }

  getBySocket(socketId) {
    const mapping = this.socketToSession.get(socketId);
    if (!mapping) return null;
    const session = this.sessions.get(mapping.sessionId);
    if (!session) return null;
    return { session, role: mapping.role };
  }

  handleDisconnect(socketId) {
    const mapping = this.socketToSession.get(socketId);
    if (!mapping) return null;
    this.socketToSession.delete(socketId);

    const session = this.sessions.get(mapping.sessionId);
    if (!session) return null;

    session.updatedAt = Date.now();

    if (mapping.role === 'host' && session.hostSocketId === socketId) {
      session.hostConnected = false;
      session.hostDisconnectedAt = Date.now();
      return { role: 'host', session };
    }

    if (mapping.role === 'controller' && session.controllerSocketId === socketId) {
      session.controllerConnected = false;
      return { role: 'controller', session };
    }

    return null;
  }

  pruneExpired() {
    const now = Date.now();
    for (const [id, session] of this.sessions.entries()) {
      if (!session.hostConnected && now - session.updatedAt > ORPHAN_TTL_MS) {
        this.sessions.delete(id);
      }
    }
  }
}

module.exports = SessionManager;
