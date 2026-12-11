export const CANVAS_WIDTH = 960;
export const CANVAS_HEIGHT = 600;
export const GROUND_Y = 445; // Top of grass line
export const HUD_Y = 505; // Classic bottom arcade HUD bar

export const DUCKS_PER_ROUND = 10;

export const DIFFICULTY_PRESETS = {
  easy: {
    id: 'easy',
    label: 'Easy',
    speedMultiplier: 0.78,
    hitboxMultiplier: 1.25,
    shellsPerWave: 4,
    flyAwaySeconds: 9.5,
    ducksPerWave: 2,
    passRatio: 0.5, // 5/10 ducks to advance
  },
  normal: {
    id: 'normal',
    label: 'Normal',
    speedMultiplier: 1.0,
    hitboxMultiplier: 1.0,
    shellsPerWave: 3,
    flyAwaySeconds: 7.5,
    ducksPerWave: 2,
    passRatio: 0.6, // 6/10 ducks to advance
  },
  pro: {
    id: 'pro',
    label: 'Pro Arcade',
    speedMultiplier: 1.32,
    hitboxMultiplier: 0.85,
    shellsPerWave: 3,
    flyAwaySeconds: 5.8,
    ducksPerWave: 2,
    passRatio: 0.7, // 7/10 ducks to advance
  },
};

export const CROSSHAIR_STYLES = [
  { id: 'zapper', label: 'Classic Zapper' },
  { id: 'tactical', label: 'Tactical Dot' },
  { id: 'arcade', label: 'Arcade Target' },
];

export const DUCK_VARIANTS = [
  {
    id: 'mallard',
    name: 'Mallard',
    points: 500,
    speedFactor: 1.0,
    palette: {
      O: '#141414', // outline
      H: '#187c38', // green head
      N: '#f8f8f8', // white collar
      B: '#7a4b2a', // brown body
      W: '#a66b38', // wing highlight
      K: '#f5a623', // orange beak & feet
      E: '#ffffff', // eye white
      P: '#141414', // pupil
    },
  },
  {
    id: 'teal',
    name: 'Blue Teal',
    points: 1000,
    speedFactor: 1.22,
    palette: {
      O: '#141414',
      H: '#164e87', // deep blue head
      N: '#7be0ff', // light cyan collar
      B: '#2574b8', // blue body
      W: '#58b3f5', // bright wing
      K: '#ffb830', // beak & feet
      E: '#ffffff',
      P: '#141414',
    },
  },
  {
    id: 'crimson',
    name: 'Crimson Ace',
    points: 1500,
    speedFactor: 1.45,
    palette: {
      O: '#141414',
      H: '#8e1b1b', // dark red head
      N: '#ffe066', // gold collar
      B: '#cc2936', // crimson body
      W: '#ff6b57', // bright wing
      K: '#ffbe0b', // gold beak & feet
      E: '#ffffff',
      P: '#141414',
    },
  },
];

export const DEFAULT_SETTINGS = {
  difficulty: 'normal',
  crosshairStyle: 'zapper',
  soundEnabled: true,
  vibrationEnabled: true,
  sensitivityX: 1.0,
  sensitivityY: 1.0,
  smoothing: 0.32,
  deadZone: 0.0025,
};

export const HIGH_SCORE_KEY = 'wireless_duck_hunt_highscore_v1';
export const SETTINGS_KEY = 'wireless_duck_hunt_settings_v1';
