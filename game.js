// ─── 아이템 정의 ────────────────────────────────────────────────────────────
const ITEMS = [
  { level: 0, emoji: '🍅', name: '토마토',   color: '#e74c3c', radius: 22, score: 1,   src: 'assets/tomato_nobg.png' },
  { level: 1, emoji: '🥫', name: '소스',     color: '#c0392b', radius: 28, score: 3,   src: 'assets/sauce_nobg.png'  },
  { level: 2, emoji: '🍝', name: '파스타',   color: '#f39c12', radius: 34, score: 8,   src: 'assets/pasta_nobg.png'  },
  { level: 3, emoji: '🍕', name: '피자',     color: '#e67e22', radius: 42, score: 20,  src: 'assets/pizza_nobg.png'  },
  { level: 4, emoji: '🍱', name: '도시락',   color: '#27ae60', radius: 50, score: 50,  src: 'assets/bento_nobg.png'  },
  { level: 5, emoji: '🎂', name: '케이크',   color: '#9b59b6', radius: 58, score: 120, src: 'assets/cake_nobg.png'   },
  { level: 6, emoji: '👑', name: '왕관요리', color: '#f1c40f', radius: 66, score: 300, src: 'assets/crown_nobg.png'  },
];

// ─── 이미지 프리로드 ─────────────────────────────────────────────────────────
const IMAGES = ITEMS.map(item => {
  const img = new Image();
  img.src = item.src;
  return img;
});

// ─── 오디오 ──────────────────────────────────────────────────────────────────
const SFX = {
  drop:     new Audio('assets/audio/drop.mp3'),
  merge:    new Audio('assets/audio/merge.mp3'),
  levelup:  new Audio('assets/audio/levelup.mp3'),
  gameover: new Audio('assets/audio/gameover.mp3'),
};

function playSound(name) {
  const sfx = SFX[name];
  if (!sfx) return;
  sfx.currentTime = 0;
  sfx.play().catch(() => {});
}

const MAX_SPAWN_LEVEL = 2;

// ─── 물리 상수 ───────────────────────────────────────────────────────────────
const GRAVITY     = 1200;
const DAMPING     = 0.45;
const FRICTION    = 0.985;
const WALL_BOUNCE = 0.25;

// ─── 캔버스 설정 ─────────────────────────────────────────────────────────────
const canvas  = document.getElementById('board');
const ctx     = canvas.getContext('2d');

const BOARD_W = 460;
const BOARD_H = 580;
canvas.width  = BOARD_W;
canvas.height = BOARD_H;

// ─── 게임 상태 ───────────────────────────────────────────────────────────────
let balls        = [];
let particles    = [];
let floatingTexts = [];
let score        = 0;
let bestScore    = 0;
let nextLevel    = randomLevel();
let dropping     = false;
let dropX        = BOARD_W / 2;
let lastTime     = null;
let mergeQueue   = [];
let gameOver     = false;
let maxUnlocked  = 0; // 달성한 최고 레벨 (체인 가이드용)

const DEATH_LINE = 60;

// ─── DOM 참조 ────────────────────────────────────────────────────────────────
const scoreEl      = document.getElementById('score');
const bestEl       = document.getElementById('best-score');
const nextItemEl   = document.getElementById('next-item');
const mergeLogEl   = document.getElementById('merge-log');
const chainItemsEl = document.getElementById('chain-items');

// ─── 합성 체인 가이드 초기화 ─────────────────────────────────────────────────
function buildChainGuide() {
  chainItemsEl.innerHTML = '';
  ITEMS.forEach((item, i) => {
    if (i > 0) {
      const arrow = document.createElement('div');
      arrow.className = 'chain-arrow';
      arrow.textContent = '▶';
      chainItemsEl.appendChild(arrow);
    }
    const cell = document.createElement('div');
    cell.className = 'chain-cell' + (i <= maxUnlocked ? ' unlocked' : '');
    cell.id = `chain-cell-${i}`;
    const size = 20 + i * 5;
    cell.innerHTML = `
      <img src="${item.src}" width="${size}" height="${size}">
      <div class="chain-name">${item.name}</div>
      <div class="chain-score">+${item.score}</div>
    `;
    chainItemsEl.appendChild(cell);
  });
}

function updateChainGuide(newLevel) {
  if (newLevel <= maxUnlocked) return;
  maxUnlocked = newLevel;
  for (let i = 0; i <= ITEMS.length - 1; i++) {
    const cell = document.getElementById(`chain-cell-${i}`);
    if (!cell) continue;
    cell.classList.remove('unlocked', 'latest');
    if (i < newLevel) cell.classList.add('unlocked');
    if (i === newLevel) cell.classList.add('unlocked', 'latest');
  }
  // 새 아이템 스크롤
  const latestCell = document.getElementById(`chain-cell-${newLevel}`);
  if (latestCell) latestCell.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
}

// ─── 유틸 ────────────────────────────────────────────────────────────────────
function randomLevel() {
  return Math.floor(Math.random() * (MAX_SPAWN_LEVEL + 1));
}

function updateNextUI() {
  const item = ITEMS[nextLevel];
  nextItemEl.style.background  = item.color + '22';
  nextItemEl.style.borderColor = item.color;
  nextItemEl.innerHTML = `<img src="${item.src}" style="width:80%;height:80%;object-fit:contain;">`;
}

function addScore(pts) {
  score += pts;
  if (score > bestScore) bestScore = score;
  scoreEl.textContent = score;
  bestEl.textContent  = bestScore;
}

function showMergeLog(text) {
  mergeLogEl.textContent = text;
  clearTimeout(mergeLogEl._t);
  mergeLogEl._t = setTimeout(() => { mergeLogEl.textContent = ''; }, 1400);
}

// ─── Ball 클래스 ─────────────────────────────────────────────────────────────
class Ball {
  constructor(x, y, level) {
    this.x        = x;
    this.y        = y;
    this.vx       = 0;
    this.vy       = 0;
    this.level    = level;
    this.merged   = false;
    this.age      = 0;
    this.popScale = 1;    // 팝 애니메이션 스케일
    this.popTime  = 0;    // 팝 지속 타이머 (ms)
  }

  get item()  { return ITEMS[this.level]; }
  get r()     { return this.item.radius; }
  get color() { return this.item.color; }
}

// ─── 파티클 클래스 ───────────────────────────────────────────────────────────
class Particle {
  constructor(x, y, color) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 80 + Math.random() * 180;
    this.x     = x;
    this.y     = y;
    this.vx    = Math.cos(angle) * speed;
    this.vy    = Math.sin(angle) * speed - 60;
    this.r     = 3 + Math.random() * 4;
    this.color = color;
    this.life  = 1.0; // 0 ~ 1
    this.decay = 1.8 + Math.random() * 1.2;
  }

  update(dt) {
    this.x    += this.vx * dt;
    this.y    += this.vy * dt;
    this.vy   += 400 * dt;
    this.life -= this.decay * dt;
  }

  draw(ctx) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, this.life);
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.r * this.life, 0, Math.PI * 2);
    ctx.fillStyle = this.color;
    ctx.fill();
    ctx.restore();
  }
}

// ─── 플로팅 점수 클래스 ──────────────────────────────────────────────────────
class FloatingText {
  constructor(x, y, text, color) {
    this.x     = x;
    this.y     = y;
    this.text  = text;
    this.color = color;
    this.life  = 1.0;
    this.vy    = -80;
  }

  update(dt) {
    this.y    += this.vy * dt;
    this.vy   *= 0.95;
    this.life -= 1.4 * dt;
  }

  draw(ctx) {
    ctx.save();
    ctx.globalAlpha  = Math.max(0, this.life);
    ctx.font         = 'bold 18px Segoe UI';
    ctx.textAlign    = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle    = this.color;
    ctx.shadowColor  = '#000';
    ctx.shadowBlur   = 4;
    ctx.fillText(this.text, this.x, this.y);
    ctx.restore();
  }
}

// ─── 이펙트 스폰 ─────────────────────────────────────────────────────────────
function spawnMergeEffect(x, y, item, pts) {
  // 파티클 버스트
  const count = 10 + item.level * 3;
  for (let i = 0; i < count; i++) {
    particles.push(new Particle(x, y, item.color));
  }
  // 플로팅 점수
  floatingTexts.push(new FloatingText(x, y - item.radius - 10, `+${pts}`, item.color));
}

// ─── 드롭 ────────────────────────────────────────────────────────────────────
function dropBall(x) {
  if (dropping || gameOver) return;
  dropping = true;

  const b = new Ball(x, ITEMS[nextLevel].radius + 2, nextLevel);
  b.vy = 80;
  balls.push(b);
  playSound('drop');

  nextLevel = randomLevel();
  updateNextUI();

  setTimeout(() => { dropping = false; }, 500);
}

// ─── 충돌 해결 ───────────────────────────────────────────────────────────────
function resolveCollisions() {
  mergeQueue = [];

  for (let i = 0; i < balls.length; i++) {
    const a = balls[i];

    if (a.x - a.r < 0)       { a.x = a.r;           a.vx =  Math.abs(a.vx) * WALL_BOUNCE; }
    if (a.x + a.r > BOARD_W) { a.x = BOARD_W - a.r; a.vx = -Math.abs(a.vx) * WALL_BOUNCE; }
    if (a.y + a.r > BOARD_H) { a.y = BOARD_H - a.r; a.vy = -Math.abs(a.vy) * DAMPING; a.vx *= FRICTION; }

    for (let j = i + 1; j < balls.length; j++) {
      const b = balls[j];
      const dx   = b.x - a.x;
      const dy   = b.y - a.y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      const minD = a.r + b.r;

      if (dist >= minD || dist === 0) continue;

      if (
        a.level === b.level &&
        a.level < ITEMS.length - 1 &&
        !a.merged && !b.merged &&
        a.age > 100 && b.age > 100
      ) {
        a.merged = true;
        b.merged = true;
        mergeQueue.push([i, j]);
        continue;
      }

      const overlap = (minD - dist) / 2;
      const nx = dx / dist;
      const ny = dy / dist;

      a.x -= nx * overlap;
      a.y -= ny * overlap;
      b.x += nx * overlap;
      b.y += ny * overlap;

      const relVx  = b.vx - a.vx;
      const relVy  = b.vy - a.vy;
      const dot    = relVx * nx + relVy * ny;
      if (dot < 0) {
        const impulse = dot * DAMPING;
        a.vx += impulse * nx;
        a.vy += impulse * ny;
        b.vx -= impulse * nx;
        b.vy -= impulse * ny;
      }
    }
  }

  const toRemove = new Set();
  for (const [i, j] of mergeQueue) {
    if (toRemove.has(i) || toRemove.has(j)) continue;
    const a   = balls[i];
    const b   = balls[j];
    const mx  = (a.x + b.x) / 2;
    const my  = (a.y + b.y) / 2;
    const newLevel = a.level + 1;
    const newBall  = new Ball(mx, my, newLevel);
    newBall.vy       = -200;
    newBall.age      = 0;
    newBall.popScale = 1.4;  // 팝 시작 스케일
    newBall.popTime  = 300;  // 300ms 동안 팝 연출
    balls.push(newBall);
    toRemove.add(i);
    toRemove.add(j);

    const pts = ITEMS[newLevel].score;
    addScore(pts);
    spawnMergeEffect(mx, my, ITEMS[newLevel], pts);
    showMergeLog(`${ITEMS[a.level].emoji} + ${ITEMS[a.level].emoji} = ${ITEMS[newLevel].emoji} ${ITEMS[newLevel].name}!`);
    playSound(newLevel >= 3 ? 'levelup' : 'merge');
    updateChainGuide(newLevel);
  }

  if (toRemove.size > 0) {
    balls = balls.filter((_, idx) => !toRemove.has(idx));
  }
}

// ─── 게임오버 ────────────────────────────────────────────────────────────────
function checkGameOver() {
  for (const b of balls) {
    if (b.age > 500 && b.y - b.r < DEATH_LINE) {
      triggerGameOver();
      return;
    }
  }
}

function triggerGameOver() {
  gameOver = true;
  playSound('gameover');
  mergeLogEl.textContent = '💥 게임 오버! 클릭해서 재시작';
  mergeLogEl.style.color = '#ff6b6b';
}

function resetGame() {
  balls         = [];
  particles     = [];
  floatingTexts = [];
  score         = 0;
  dropping      = false;
  gameOver      = false;
  maxUnlocked   = 0;
  nextLevel     = randomLevel();
  scoreEl.textContent = 0;
  mergeLogEl.textContent = '';
  mergeLogEl.style.color = '#ffd700';
  updateNextUI();
  buildChainGuide();
}

// ─── 렌더 ────────────────────────────────────────────────────────────────────
function render() {
  ctx.clearRect(0, 0, BOARD_W, BOARD_H);

  // 게임오버 라인
  ctx.strokeStyle = '#ff4444';
  ctx.setLineDash([6, 4]);
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, DEATH_LINE);
  ctx.lineTo(BOARD_W, DEATH_LINE);
  ctx.stroke();
  ctx.setLineDash([]);

  // 드롭 가이드
  if (!dropping && !gameOver) {
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(dropX, DEATH_LINE);
    ctx.lineTo(dropX, BOARD_H);
    ctx.stroke();

    const preview = ITEMS[nextLevel];
    ctx.globalAlpha = 0.4;
    drawBall(ctx, dropX, DEATH_LINE + preview.radius, preview, 1);
    ctx.globalAlpha = 1;
  }

  // 공들
  for (const b of balls) {
    drawBall(ctx, b.x, b.y, b.item, b.popScale);
  }

  // 파티클
  for (const p of particles) p.draw(ctx);

  // 플로팅 점수
  for (const ft of floatingTexts) ft.draw(ctx);
}

function drawBall(ctx, x, y, item, scale) {
  const img = IMAGES[item.level];
  const r   = item.radius * scale;

  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.clip();

  if (img.complete && img.naturalWidth > 0) {
    ctx.drawImage(img, x - r, y - r, r * 2, r * 2);
  } else {
    ctx.fillStyle = item.color + 'cc';
    ctx.fill();
    ctx.font         = `${r * 1.1}px serif`;
    ctx.textAlign    = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(item.emoji, x, y);
  }

  ctx.restore();

  ctx.shadowColor = item.color + '99';
  ctx.shadowBlur  = 10;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.strokeStyle = item.color;
  ctx.lineWidth   = 2;
  ctx.stroke();
  ctx.shadowBlur  = 0;
}

// ─── 게임 루프 ───────────────────────────────────────────────────────────────
function loop(ts) {
  requestAnimationFrame(loop);

  if (gameOver) { render(); return; }

  const dt = lastTime ? Math.min((ts - lastTime) / 1000, 0.05) : 0.016;
  lastTime = ts;

  // 물리
  for (const b of balls) {
    b.vy  += GRAVITY * dt;
    b.x   += b.vx   * dt;
    b.y   += b.vy   * dt;
    b.age += dt * 1000;

    // 팝 스케일 감쇠 → 1.0으로
    if (b.popScale > 1) {
      b.popTime -= dt * 1000;
      b.popScale = 1 + (b.popScale - 1) * Math.max(0, b.popTime / 300);
      if (b.popTime <= 0) b.popScale = 1;
    }
  }

  // 파티클 업데이트
  for (const p of particles) p.update(dt);
  particles = particles.filter(p => p.life > 0);

  // 플로팅 텍스트 업데이트
  for (const ft of floatingTexts) ft.update(dt);
  floatingTexts = floatingTexts.filter(ft => ft.life > 0);

  resolveCollisions();
  checkGameOver();
  render();
}

// ─── 입력 ────────────────────────────────────────────────────────────────────
function getCanvasX(clientX) {
  const rect  = canvas.getBoundingClientRect();
  const scale = BOARD_W / rect.width;
  return (clientX - rect.left) * scale;
}

canvas.addEventListener('mousemove', e => {
  if (!dropping && !gameOver) dropX = getCanvasX(e.clientX);
});

canvas.addEventListener('click', e => {
  if (gameOver) { resetGame(); return; }
  dropX = getCanvasX(e.clientX);
  dropBall(dropX);
});

canvas.addEventListener('touchstart', e => {
  e.preventDefault();
  if (gameOver) { resetGame(); return; }
  dropX = getCanvasX(e.touches[0].clientX);
  dropBall(dropX);
}, { passive: false });

canvas.addEventListener('touchmove', e => {
  e.preventDefault();
  if (!dropping && !gameOver) dropX = getCanvasX(e.touches[0].clientX);
}, { passive: false });

// ─── 시작 ────────────────────────────────────────────────────────────────────
buildChainGuide();
updateNextUI();
requestAnimationFrame(loop);
