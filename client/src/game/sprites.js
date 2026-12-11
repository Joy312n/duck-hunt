/**
 * Crisp 8-bit/16-bit pixel-art sprite matrices and Canvas rendering helpers.
 * All sprites use pre-cached offscreen canvases or direct integer pixel blocks
 * for sharp retro visuals at 60 FPS without per-frame allocation overhead.
 */

const DUCK_FLY_FRAMES = [
  // Frame 0: Wings UP
  [
    '.......OOOO.......',
    '......OWWWWO......',
    '.....OWWWWWWO.....',
    '.....OWWWWWWOO....',
    '....OOBBBBBBOHHO..',
    '...OBBBBBBBBOHEPO.',
    '..OOBBBBBBBBONHHKK',
    '.OBBBBBBBBBBBOHHKO',
    '..OOBBBBBBBBBOOO..',
    '...OOOBBBBBBOO....',
    '.....OOOKKOO......',
    '......OK.KO.......',
  ],
  // Frame 1: Wings MID
  [
    '..................',
    '..................',
    '........OOOO......',
    '......OOBBBBOHHO..',
    '....OOBBBWWBOHEPO.',
    '..OOBBWWWWWBONHHKK',
    '.OBBBBWWWWWBBOHHKO',
    '..OOBBBBBBBBBOOO..',
    '...OOOBBBBBBOO....',
    '.....OOOKKOO......',
    '......OK.KO.......',
    '..................',
  ],
  // Frame 2: Wings DOWN
  [
    '..................',
    '..................',
    '........OOOO......',
    '......OOBBBBOHHO..',
    '....OOBBBBBBOHEPO.',
    '..OOBBBBBBBBONHHKK',
    '.OBBBBBBBBBBOHHHKO',
    '..OOBBWWWWWBBOOO..',
    '...OOOWWWWWBOO....',
    '.....OWWWWOKO.....',
    '......OWWO.KO.....',
    '.......OO.........',
  ],
];

const DUCK_HIT_FRAME = [
  '.......OOOO.......',
  '......OHHHHO......',
  '.....OHEEPEHO.....',
  '.....OHEEEHHO.....',
  '...OOONNNNNOOO....',
  '..OBBBBBBBBBBBOK..',
  '.OBBWWWWWWWWBBOKK.',
  '..OBBWWWWWWBBBOO..',
  '...OOBBBBBBBBO....',
  '....OOKK..KKOO....',
  '.....OK....KO.....',
  '..................',
];

const DUCK_FALL_FRAME = [
  '.....OO....OO.....',
  '....OKKO..OKKO....',
  '.....OBBBBBBO.....',
  '....OBBWWWWBBO....',
  '...OBBBWWWWBBBO...',
  '...OBBBBBBBBBBO...',
  '....OOBBBBBBOO....',
  '.....ONNNNNNO.....',
  '.....OHHHEEHO.....',
  '......OHHEPO......',
  '.......OKKO.......',
  '........OO........',
];

// Hunting Dog pixel sprites (22x18)
const DOG_SPRITES = {
  catch: [
    '......OOOO..OOOO......',
    '.....ODDDDOODDDDO.....',
    '....ODDDDDDDDDDDDO....',
    '...ODDDEEWDDDEEWDO....',
    '...ODDDDPDDDDDPDDO....',
    '...ODDDDDNNDDDDDDO....',
    '....ODDDNNNNDDDDO.....',
    '.....OODDDDDDDDO......',
    '....OORRRRRRRRRRO.....',
    '...ODDDDDDDDDDDDDO....',
    '..ODDDDDDDDDDDDDDDO...',
    '..OODDDDDDDDDDDDDOO...',
    '...ODDDDDDDDDDDDDO....',
    '....OOOOOOOOOOOOOO....',
  ],
  laugh1: [
    '......OOOO..OOOO......',
    '.....ODDDDOODDDDO.....',
    '....ODDDDDDDDDDDDO....',
    '...ODDD--DDDD--DDO....',
    '...ODDDDDNNDDDDDDO....',
    '....ODDDRRRRDDDDO.....',
    '....ODDRRRRRRDDDO.....',
    '.....OODDDDDDDDO......',
    '....OORRRRRRRRRRO.....',
    '...ODDDDDDDDDDDDDO....',
    '..ODDDDDDDDDDDDDDDO...',
    '....OOOOOOOOOOOOOO....',
  ],
  laugh2: [
    '......OOOO..OOOO......',
    '.....ODDDDOODDDDO.....',
    '....ODDDDDDDDDDDDO....',
    '...ODDD^^DDDD^^DDO....',
    '...ODDDDDNNDDDDDDO....',
    '....ODDDRRRRDDDDO.....',
    '....ODDRRRRRRDDDO.....',
    '.....OODDDDDDDDO......',
    '....OORRRRRRRRRRO.....',
    '...ODDDDDDDDDDDDDO....',
    '..ODDDDDDDDDDDDDDDO...',
    '....OOOOOOOOOOOOOO....',
  ],
};

const DOG_PALETTE = {
  O: '#141414',
  D: '#c97a38', // dog brown
  E: '#ffffff',
  P: '#141414',
  W: '#f4d3a1', // tan muzzle
  N: '#141414', // nose
  R: '#d93829', // red collar / tongue
  '-': '#141414',
  '^': '#141414',
};

const spriteCache = new Map();

function buildPixelSprite(matrix, palette, scale = 4) {
  const rows = matrix.length;
  const cols = matrix[0].length;
  const canvas = document.createElement('canvas');
  canvas.width = cols * scale;
  canvas.height = rows * scale;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  for (let y = 0; y < rows; y += 1) {
    const row = matrix[y];
    for (let x = 0; x < cols; x += 1) {
      const ch = row[x];
      if (ch === '.' || !palette[ch]) continue;
      ctx.fillStyle = palette[ch];
      ctx.fillRect(x * scale, y * scale, scale, scale);
    }
  }
  return canvas;
}

function getDuckSprite(variant, state, frameIdx) {
  const key = `duck:${variant.id}:${state}:${frameIdx}`;
  if (spriteCache.has(key)) return spriteCache.get(key);

  let matrix = DUCK_FLY_FRAMES[frameIdx % DUCK_FLY_FRAMES.length];
  if (state === 'hit') matrix = DUCK_HIT_FRAME;
  if (state === 'falling') matrix = DUCK_FALL_FRAME;

  const sprite = buildPixelSprite(matrix, variant.palette, 4);
  spriteCache.set(key, sprite);
  return sprite;
}

function getDogSprite(pose) {
  const key = `dog:${pose}`;
  if (spriteCache.has(key)) return spriteCache.get(key);
  const matrix = DOG_SPRITES[pose] || DOG_SPRITES.catch;
  const sprite = buildPixelSprite(matrix, DOG_PALETTE, 5);
  spriteCache.set(key, sprite);
  return sprite;
}

export function drawDuck(ctx, duck, timeSec) {
  const sprite = getDuckSprite(
    duck.variant,
    duck.state,
    Math.floor(timeSec * 11 + duck.animOffset) % 3
  );

  ctx.save();
  ctx.translate(duck.x, duck.y);

  // Flip horizontally if flying left
  if (duck.state === 'flying' || duck.state === 'flyaway') {
    if (duck.vx < 0) {
      ctx.scale(-1, 1);
    }
    const tilt = Math.max(-0.32, Math.min(0.32, duck.vy / 480));
    ctx.rotate(tilt);
  } else if (duck.state === 'falling') {
    const spinFlip = Math.floor(timeSec * 14) % 2 === 0 ? 1 : -1;
    ctx.scale(spinFlip, 1);
  }

  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(sprite, -sprite.width / 2, -sprite.height / 2);
  ctx.restore();
}

export function drawDog(ctx, dog, timeSec) {
  if (!dog || !dog.visible) return;
  ctx.save();
  const yOffset = dog.y;
  ctx.translate(dog.x, yOffset);

  if (dog.mode === 'catch') {
    // Draw mini caught duck(s) held in paws
    const count = dog.caughtCount || 1;
    for (let i = 0; i < count; i += 1) {
      const dx = count === 2 ? (i === 0 ? -24 : 24) : 0;
      const mini = getDuckSprite(dog.duckVariant, 'hit', 0);
      ctx.drawImage(mini, dx - mini.width * 0.35, -52, mini.width * 0.7, mini.height * 0.7);
    }
    const dogSprite = getDogSprite('catch');
    ctx.drawImage(dogSprite, -dogSprite.width / 2, -dogSprite.height / 2);
  } else if (dog.mode === 'laugh') {
    const frame = Math.floor(timeSec * 8) % 2 === 0 ? 'laugh1' : 'laugh2';
    const dogSprite = getDogSprite(frame);
    ctx.drawImage(dogSprite, -dogSprite.width / 2, -dogSprite.height / 2);
  }

  ctx.restore();
}

export function drawPixelCloud(ctx, x, y, scale = 1) {
  ctx.save();
  ctx.translate(Math.round(x), Math.round(y));
  ctx.scale(scale, scale);

  ctx.fillStyle = '#d4ecff';
  ctx.fillRect(10, 14, 72, 22);
  ctx.fillRect(22, 4, 44, 14);

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(12, 12, 68, 20);
  ctx.fillRect(24, 2, 40, 14);
  ctx.fillRect(4, 18, 84, 12);
  ctx.restore();
}

export function drawBackgroundSkyAndTree(ctx, width, groundY, clouds, flashFrames, flyAwayWarning) {
  // Classic bright NES blue sky, white flash on trigger pull, warm tint on fly-away
  if (flashFrames > 0) {
    ctx.fillStyle = '#ffffff';
  } else if (flyAwayWarning) {
    ctx.fillStyle = '#ff98b5';
  } else {
    ctx.fillStyle = '#5ca8ff';
  }
  ctx.fillRect(0, 0, width, groundY);

  if (flashFrames > 0) return; // Authentic Zapper white flash frame

  // Distant pixel hills
  ctx.fillStyle = flyAwayWarning ? '#3d7b38' : '#3a9d35';
  for (let i = 0; i < width; i += 16) {
    const h = 14 + Math.round(Math.sin(i * 0.015) * 10 + Math.cos(i * 0.03) * 6);
    ctx.fillRect(i, groundY - h, 16, h);
  }

  // Drifting clouds
  clouds.forEach((c) => {
    drawPixelCloud(ctx, c.x, c.y, c.scale);
  });

  // Classic left-side pixel tree
  drawRetroTree(ctx, 132, groundY);

  // Right-side pixel bush behind grass
  drawRetroBush(ctx, width - 175, groundY - 48, 1.15);
}

function drawRetroTree(ctx, baseX, groundY) {
  ctx.save();
  // Trunk
  ctx.fillStyle = '#6f3e19';
  ctx.fillRect(baseX - 18, groundY - 175, 36, 175);
  ctx.fillStyle = '#8b5124';
  ctx.fillRect(baseX - 12, groundY - 175, 18, 175);
  // Branches
  ctx.fillStyle = '#6f3e19';
  ctx.fillRect(baseX - 46, groundY - 170, 32, 14);
  ctx.fillRect(baseX + 14, groundY - 190, 36, 14);

  // Leaf canopy clusters (pixel blocks)
  const clusters = [
    { x: -66, y: -235, w: 68, h: 52 },
    { x: 0, y: -250, w: 72, h: 58 },
    { x: -34, y: -288, w: 74, h: 56 },
    { x: -72, y: -200, w: 54, h: 42 },
    { x: 16, y: -208, w: 58, h: 44 },
  ];

  // Dark outline / shadow layer
  ctx.fillStyle = '#1b5e20';
  clusters.forEach((c) => {
    ctx.fillRect(baseX + c.x - 4, groundY + c.y - 4, c.w + 8, c.h + 8);
  });
  // Main green foliage
  ctx.fillStyle = '#43b038';
  clusters.forEach((c) => {
    ctx.fillRect(baseX + c.x, groundY + c.y, c.w, c.h);
  });
  // Highlight blocks
  ctx.fillStyle = '#7be043';
  clusters.forEach((c) => {
    ctx.fillRect(baseX + c.x + 8, groundY + c.y + 6, c.w * 0.45, 10);
  });

  ctx.restore();
}

function drawRetroBush(ctx, x, y, scale = 1) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  ctx.fillStyle = '#1b5e20';
  ctx.fillRect(6, 18, 92, 34);
  ctx.fillRect(20, 4, 62, 24);

  ctx.fillStyle = '#3eb034';
  ctx.fillRect(10, 20, 84, 30);
  ctx.fillRect(24, 8, 54, 22);

  ctx.fillStyle = '#7ae044';
  ctx.fillRect(28, 12, 22, 8);
  ctx.fillRect(54, 24, 24, 8);

  ctx.restore();
}

export function drawForegroundGrass(ctx, width, groundY, hudY) {
  // Tall jagged retro grass tops overlapping falling ducks & dog
  ctx.fillStyle = '#65cc2e';
  ctx.fillRect(0, groundY, width, hudY - groundY);

  // Bright grass blade fringe along top edge
  for (let x = 0; x < width; x += 12) {
    const bladeH = 10 + ((x * 7) % 14);
    ctx.fillStyle = x % 24 === 0 ? '#8ae844' : '#4fb324';
    ctx.fillRect(x, groundY - bladeH, 8, bladeH + 4);
  }

  // Earth / soil stripe below grass
  ctx.fillStyle = '#b86f28';
  ctx.fillRect(0, groundY + 26, width, hudY - (groundY + 26));
  ctx.fillStyle = '#8f4f18';
  for (let x = 0; x < width; x += 32) {
    ctx.fillRect(x + 6, groundY + 34, 10, 6);
    ctx.fillRect(x + 20, groundY + 46, 8, 5);
  }
}

export function drawCrosshair(ctx, x, y, style, recoil, timeSec) {
  ctx.save();
  ctx.translate(x, y);
  const scale = 1 + recoil * 0.35;
  ctx.scale(scale, scale);

  const pulse = 1 + Math.sin(timeSec * 8) * 0.04;

  if (style === 'tactical') {
    ctx.strokeStyle = 'rgba(0,0,0,0.65)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(0, 0, 18, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = '#38f8b0';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, 0, 18, 0, Math.PI * 2);
    ctx.stroke();

    // Corner ticks
    const tick = 26;
    const inner = 11;
    ctx.beginPath();
    ctx.moveTo(-tick, 0);
    ctx.lineTo(-inner, 0);
    ctx.moveTo(inner, 0);
    ctx.lineTo(tick, 0);
    ctx.moveTo(0, -tick);
    ctx.lineTo(0, -inner);
    ctx.moveTo(0, inner);
    ctx.lineTo(0, tick);
    ctx.stroke();

    ctx.fillStyle = '#ff3b30';
    ctx.beginPath();
    ctx.arc(0, 0, 3.5, 0, Math.PI * 2);
    ctx.fill();
  } else if (style === 'arcade') {
    ctx.scale(pulse, pulse);
    ctx.strokeStyle = '#141414';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(0, 0, 22, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = '#ffd60a';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, 22, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = '#ff453a';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, 0, 11, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, 0, 3, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Classic Zapper reticle
    ctx.strokeStyle = '#141414';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(0, 0, 20, 0, Math.PI * 2);
    ctx.moveTo(-28, 0);
    ctx.lineTo(-8, 0);
    ctx.moveTo(8, 0);
    ctx.lineTo(28, 0);
    ctx.moveTo(0, -28);
    ctx.lineTo(0, -8);
    ctx.moveTo(0, 8);
    ctx.lineTo(0, 28);
    ctx.stroke();

    ctx.strokeStyle = recoil > 0.1 ? '#ffd60a' : '#ff3b30';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, 0, 20, 0, Math.PI * 2);
    ctx.moveTo(-27, 0);
    ctx.lineTo(-8, 0);
    ctx.moveTo(8, 0);
    ctx.lineTo(27, 0);
    ctx.moveTo(0, -27);
    ctx.lineTo(0, -8);
    ctx.moveTo(0, 8);
    ctx.lineTo(0, 27);
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(-2, -2, 4, 4);
  }

  ctx.restore();
}
