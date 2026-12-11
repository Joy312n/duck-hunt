const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

// Base half-FOV in degrees at sensitivity = 1.0 (center to screen edge)
const BASE_HALF_FOV_X_DEG = 22;
const BASE_HALF_FOV_Y_DEG = 15;

export function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

export function getScreenAngle() {
  if (typeof window === 'undefined') return 0;
  if (window.screen?.orientation && typeof window.screen.orientation.angle === 'number') {
    return window.screen.orientation.angle;
  }
  if (typeof window.orientation === 'number') {
    return window.orientation;
  }
  return 0;
}

/**
 * Returns the "top of screen" unit vector in the device's physical frame,
 * accounting for portrait/landscape screen rotation.
 */
function getScreenTopVector(screenAngle) {
  const normalized = ((screenAngle % 360) + 360) % 360;
  switch (normalized) {
    case 90:
      return [1, 0, 0];
    case 180:
      return [0, -1, 0];
    case 270:
      return [-1, 0, 0];
    default:
      return [0, 1, 0];
  }
}

/**
 * Builds a pointing barrel vector halfway between "top of screen" and "out the back of phone" (-Z).
 * Works uniformly whether the user holds the phone flat like a TV remote, tilted 45°, or upright 90°.
 */
function getDeviceBarrelVector(screenAngle) {
  const [tx, ty, tz] = getScreenTopVector(screenAngle);
  const bx = tx;
  const by = ty;
  const bz = tz - 1;
  const len = Math.hypot(bx, by, bz) || 1;
  return [bx / len, by / len, bz / len];
}

/**
 * Converts W3C DeviceOrientation Euler angles (intrinsic Z-X'-Y'' in degrees)
 * into a world-space vector by multiplying R = Rz(alpha) * Rx(beta) * Ry(gamma) * v.
 */
function rotateDeviceVectorToWorld(alphaDeg, betaDeg, gammaDeg, vec) {
  const a = (alphaDeg || 0) * DEG_TO_RAD;
  const b = (betaDeg || 0) * DEG_TO_RAD;
  const g = (gammaDeg || 0) * DEG_TO_RAD;

  const cz = Math.cos(a);
  const sz = Math.sin(a);
  const cx = Math.cos(b);
  const sx = Math.sin(b);
  const cy = Math.cos(g);
  const sy = Math.sin(g);

  // R = Rz(a) * Rx(b) * Ry(g)
  const r00 = cz * cy - sz * sx * sy;
  const r01 = -cx * sz;
  const r02 = cz * sy + sz * sx * cy;

  const r10 = cy * sz + cz * sx * sy;
  const r11 = cz * cx;
  const r12 = sz * sy - cz * sx * cy;

  const r20 = -cx * sy;
  const r21 = sx;
  const r22 = cx * cy;

  const [vx, vy, vz] = vec;
  return [
    r00 * vx + r01 * vy + r02 * vz,
    r10 * vx + r11 * vy + r12 * vz,
    r20 * vx + r21 * vy + r22 * vz,
  ];
}

/**
 * Captures the user's current orientation as the virtual center of the laptop screen.
 */
export function createCalibrationReference(alpha, beta, gamma, screenAngle = getScreenAngle()) {
  const barrelDevice = getDeviceBarrelVector(screenAngle);
  const worldVec = rotateDeviceVectorToWorld(alpha, beta, gamma, barrelDevice);

  // Horizontal forward projection on world XY plane (ENU)
  let fx = worldVec[0];
  let fy = worldVec[1];
  const horizLen = Math.hypot(fx, fy);

  if (horizLen < 1e-4) {
    // Fallback if pointing straight vertically at calibration
    const topWorld = rotateDeviceVectorToWorld(alpha, beta, gamma, getScreenTopVector(screenAngle));
    fx = topWorld[0];
    fy = topWorld[1];
  }

  const norm = Math.hypot(fx, fy) || 1;
  fx /= norm;
  fy /= norm;

  // World horizontal LEFT unit vector perpendicular to Forward (in ENU: Up = +Z)
  const lx = -fy;
  const ly = fx;

  const elevationRad = Math.asin(clamp(worldVec[2], -1, 1));

  return {
    barrelDevice,
    forward: [fx, fy],
    left: [lx, ly],
    elevationRad,
    screenAngle,
    capturedAt: Date.now(),
  };
}

/**
 * Computes raw normalized crosshair coordinates (0..1) from current DeviceOrientation angles
 * relative to a calibrated reference. Handles 360/-180/+180 wrapping seamlessly via 3D vectors + atan2.
 */
export function computeRawAim(alpha, beta, gamma, calibration, settings) {
  if (!calibration) {
    return { x: 0.5, y: 0.5, yawDeg: 0, pitchDeg: 0 };
  }

  const worldVec = rotateDeviceVectorToWorld(alpha, beta, gamma, calibration.barrelDevice);
  const [fx, fy] = calibration.forward;
  const [lx, ly] = calibration.left;

  const forwardDot = worldVec[0] * fx + worldVec[1] * fy;
  const leftDot = worldVec[0] * lx + worldVec[1] * ly;

  // Positive yawDeg = rotating wrist RIGHT; negative = rotating wrist LEFT
  const yawRad = Math.atan2(-leftDot, forwardDot);
  const yawDeg = yawRad * RAD_TO_DEG;

  // Positive pitchDeg = pointing UPWARDS; negative = pointing DOWNWARDS
  const elevationRad = Math.asin(clamp(worldVec[2], -1, 1));
  const pitchDeg = (elevationRad - calibration.elevationRad) * RAD_TO_DEG;

  const sensX = clamp(settings?.sensitivityX ?? 1.0, 0.25, 3.5);
  const sensY = clamp(settings?.sensitivityY ?? 1.0, 0.25, 3.5);

  const halfFovX = BASE_HALF_FOV_X_DEG / sensX;
  const halfFovY = BASE_HALF_FOV_Y_DEG / sensY;

  const x = clamp(0.5 + (yawDeg / halfFovX) * 0.5, 0, 1);
  const y = clamp(0.5 - (pitchDeg / halfFovY) * 0.5, 0, 1);

  return { x, y, yawDeg, pitchDeg };
}

/**
 * Velocity-adaptive exponential filter with configurable dead zone.
 * Keeps steady aiming rock-solid while preserving crisp low-latency flicks.
 */
export class AimFilter {
  constructor() {
    this.x = 0.5;
    this.y = 0.5;
    this.initialized = false;
  }

  reset(x = 0.5, y = 0.5) {
    this.x = x;
    this.y = y;
    this.initialized = true;
  }

  update(rawX, rawY, { smoothing = 0.35, deadZone = 0.0025 } = {}) {
    if (!this.initialized) {
      this.x = rawX;
      this.y = rawY;
      this.initialized = true;
      return { x: this.x, y: this.y };
    }

    const dx = rawX - this.x;
    const dy = rawY - this.y;
    const dist = Math.hypot(dx, dy);

    // Dead zone ignores tiny hand tremor when holding steady on a target
    if (dist < deadZone) {
      return { x: this.x, y: this.y };
    }

    // Adaptive smoothing: strong filtering for slow micro-aim, near-instant response for fast swings
    const baseSmooth = clamp(smoothing, 0, 0.88);
    const speedBoost = clamp((dist - deadZone) * 14, 0, 0.65);
    const alpha = clamp(1 - baseSmooth + speedBoost, 0.18, 0.96);

    this.x = clamp(this.x + dx * alpha, 0, 1);
    this.y = clamp(this.y + dy * alpha, 0, 1);

    return { x: this.x, y: this.y };
  }
}
