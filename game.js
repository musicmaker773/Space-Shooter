const canvas = document.getElementById("gameCanvas");
const ctx = canvas.getContext("2d");

const hud = {
  timeLeft: document.getElementById("timeLeft"),
  cells: document.getElementById("cells"),
  score: document.getElementById("score"),
  wave: document.getElementById("wave"),
  scoreCard: document.querySelector(".score-card"),
};

const startOverlay = document.getElementById("startOverlay");
const endOverlay = document.getElementById("endOverlay");
const endEyebrow = document.getElementById("endEyebrow");
const endTitle = document.getElementById("endTitle");
const endStats = document.getElementById("endStats");
const startButton = document.getElementById("startButton");
const restartButton = document.getElementById("restartButton");
const playAgainButton = document.getElementById("playAgainButton");

const WIDTH = canvas.width;
const HEIGHT = canvas.height;
const MATCH_SECONDS = 180;
const WARMUP_SECONDS = 20;
const PLAYER_RADIUS = 16;
const keys = new Set();

let state;
let lastFrame = 0;
let animationId = 0;
let audioContext;

function createState() {
  return {
    running: false,
    won: false,
    elapsed: 0,
    score: 0,
    cells: 0,
    wave: 1,
    waveProgress: 0,
    player: {
      x: WIDTH / 2,
      y: HEIGHT / 2,
      hp: 100,
      invincible: 0,
      aimX: WIDTH / 2 + 1,
      aimY: HEIGHT / 2,
      cooldown: 0,
    },
    bullets: [],
    enemies: [],
    pickups: [],
    particles: [],
    floatingTexts: [],
    stars: makeStars(),
    spawnTimer: 1.7,
    cellTimer: 1.2,
    screenFlash: 0,
  };
}

function makeStars() {
  return Array.from({ length: 90 }, () => ({
    x: Math.random() * WIDTH,
    y: Math.random() * HEIGHT,
    size: Math.random() * 1.8 + 0.5,
    alpha: Math.random() * 0.45 + 0.18,
  }));
}

function startGame() {
  ensureAudio();
  state = createState();
  state.running = true;
  startOverlay.classList.add("hidden");
  endOverlay.classList.add("hidden");
  lastFrame = performance.now();
  cancelAnimationFrame(animationId);
  animationId = requestAnimationFrame(loop);
}

function endGame(won) {
  state.running = false;
  state.won = won;
  cancelAnimationFrame(animationId);
  endEyebrow.textContent = won ? "Mission Complete" : "Mission Failed";
  endTitle.textContent = won ? "You survived the full 3 minutes." : "Your shield collapsed.";
  endStats.textContent = `Final score ${state.score} · Energy cells ${state.cells} · Reached wave ${state.wave}`;
  endOverlay.classList.remove("hidden");
  updateHud();
}

function loop(now) {
  const dt = Math.min((now - lastFrame) / 1000, 0.033);
  lastFrame = now;
  update(dt);
  draw();

  if (state.running) {
    animationId = requestAnimationFrame(loop);
  }
}

function update(dt) {
  state.elapsed += dt;
  state.player.cooldown = Math.max(0, state.player.cooldown - dt);
  state.player.invincible = Math.max(0, state.player.invincible - dt);

  movePlayer(dt);
  updateSpawns(dt);
  updateBullets(dt);
  updateEnemies(dt);
  updatePickups(dt);
  updateParticles(dt);
  updateFloatingTexts(dt);
  state.screenFlash = Math.max(0, state.screenFlash - dt);

  const nextWave = Math.floor(Math.max(0, state.elapsed - WARMUP_SECONDS) / 30) + 1;
  if (nextWave !== state.wave) {
    state.wave = nextWave;
    awardPoints(100, WIDTH / 2, HEIGHT / 2, "#55d7ff");
    burst(WIDTH / 2, HEIGHT / 2, "#5dd9ff", 24);
  }

  if (state.elapsed >= MATCH_SECONDS) {
    endGame(true);
  }

  updateHud();
}

function movePlayer(dt) {
  const player = state.player;
  let dx = 0;
  let dy = 0;

  if (keys.has("ArrowLeft")) dx -= 1;
  if (keys.has("ArrowRight")) dx += 1;
  if (keys.has("ArrowUp")) dy -= 1;
  if (keys.has("ArrowDown")) dy += 1;

  if (dx || dy) {
    const length = Math.hypot(dx, dy);
    const speed = 245;
    player.x += (dx / length) * speed * dt;
    player.y += (dy / length) * speed * dt;
  }

  player.x = clamp(player.x, PLAYER_RADIUS, WIDTH - PLAYER_RADIUS);
  player.y = clamp(player.y, PLAYER_RADIUS, HEIGHT - PLAYER_RADIUS);
}

function updateSpawns(dt) {
  state.spawnTimer -= dt;
  state.cellTimer -= dt;

  if (state.spawnTimer <= 0) {
    const pressure = difficultyPressure();
    const count = Math.min(1 + Math.floor(pressure * 5), 5);
    for (let i = 0; i < count; i += 1) {
      spawnEnemy();
    }
    state.spawnTimer = Math.max(0.9, 3.15 - pressure * 1.9);
  }

  if (state.cellTimer <= 0) {
    spawnCell();
    state.cellTimer = Math.max(4.2, 8.5 - difficultyPressure() * 2.2);
  }
}

function spawnEnemy() {
  const edge = Math.floor(Math.random() * 4);
  const margin = 28;
  const position = [
    { x: -margin, y: Math.random() * HEIGHT },
    { x: WIDTH + margin, y: Math.random() * HEIGHT },
    { x: Math.random() * WIDTH, y: -margin },
    { x: Math.random() * WIDTH, y: HEIGHT + margin },
  ][edge];

  const pressure = difficultyPressure();
  const tough = state.elapsed > WARMUP_SECONDS && Math.random() < Math.min(0.07 + pressure * 0.28, 0.32);
  state.enemies.push({
    x: position.x,
    y: position.y,
    radius: tough ? 18 : 13,
    hp: tough ? 3 : 1,
    maxHp: tough ? 3 : 1,
    speed: (tough ? 62 : 74) + pressure * 44,
    damage: tough ? 19 : 10,
    color: tough ? "#ffd15c" : "#ff4f73",
  });
}

function spawnCell() {
  state.pickups.push({
    x: 42 + Math.random() * (WIDTH - 84),
    y: 42 + Math.random() * (HEIGHT - 84),
    radius: 10,
    pulse: Math.random() * Math.PI * 2,
  });
}

function shoot(targetX, targetY) {
  if (!state.running || state.player.cooldown > 0) return;

  const player = state.player;
  const angle = Math.atan2(targetY - player.y, targetX - player.x);
  state.bullets.push({
    x: player.x + Math.cos(angle) * 22,
    y: player.y + Math.sin(angle) * 22,
    vx: Math.cos(angle) * 560,
    vy: Math.sin(angle) * 560,
    radius: 5,
    life: 0.9,
  });
  player.cooldown = 0.14;
}

function updateBullets(dt) {
  for (const bullet of state.bullets) {
    bullet.x += bullet.vx * dt;
    bullet.y += bullet.vy * dt;
    bullet.life -= dt;
  }

  for (const bullet of state.bullets) {
    for (const enemy of state.enemies) {
      if (enemy.hp <= 0 || bullet.life <= 0) continue;
      if (distance(bullet, enemy) < bullet.radius + enemy.radius) {
        enemy.hp -= 1;
        bullet.life = 0;
        burst(bullet.x, bullet.y, enemy.color, 6);
        if (enemy.hp <= 0) {
          awardPoints(enemy.maxHp === 1 ? 20 : 45, enemy.x, enemy.y, "#ffd15c");
          state.waveProgress += 1;
          burst(enemy.x, enemy.y, enemy.color, 14);
          if (Math.random() < 0.14) spawnCell();
        }
      }
    }
  }

  state.bullets = state.bullets.filter(
    (bullet) =>
      bullet.life > 0 &&
      bullet.x > -30 &&
      bullet.x < WIDTH + 30 &&
      bullet.y > -30 &&
      bullet.y < HEIGHT + 30,
  );
  state.enemies = state.enemies.filter((enemy) => enemy.hp > 0);
}

function updateEnemies(dt) {
  const player = state.player;

  for (const enemy of state.enemies) {
    const angle = Math.atan2(player.y - enemy.y, player.x - enemy.x);
    enemy.x += Math.cos(angle) * enemy.speed * dt;
    enemy.y += Math.sin(angle) * enemy.speed * dt;

    if (distance(player, enemy) < PLAYER_RADIUS + enemy.radius) {
      if (player.invincible <= 0) {
        player.hp -= enemy.damage;
        player.invincible = 0.75;
        state.screenFlash = 0.38;
        addFloatingText(`-${enemy.damage}`, player.x, player.y - 20, "#ff4f73");
        burst(player.x, player.y, "#ffffff", 12);
        if (player.hp <= 0) {
          player.hp = 0;
          endGame(false);
        }
      }
    }
  }
}

function updatePickups(dt) {
  const player = state.player;

  for (const pickup of state.pickups) {
    pickup.pulse += dt * 5;
    if (distance(player, pickup) < PLAYER_RADIUS + pickup.radius + 4) {
      pickup.collected = true;
      state.cells += 1;
      awardPoints(35, pickup.x, pickup.y, "#4dff9b");
      player.hp = Math.min(100, player.hp + 18);
      addFloatingText("+shield", pickup.x, pickup.y - 18, "#4dff9b");
      burst(pickup.x, pickup.y, "#58f29b", 16);
    }
  }

  state.pickups = state.pickups.filter((pickup) => !pickup.collected);
}

function updateParticles(dt) {
  for (const particle of state.particles) {
    particle.x += particle.vx * dt;
    particle.y += particle.vy * dt;
    particle.life -= dt;
  }

  state.particles = state.particles.filter((particle) => particle.life > 0);
}

function updateFloatingTexts(dt) {
  for (const text of state.floatingTexts) {
    text.y -= text.speed * dt;
    text.life -= dt;
  }

  state.floatingTexts = state.floatingTexts.filter((text) => text.life > 0);
}

function awardPoints(points, x, y, color) {
  state.score += points;
  addFloatingText(`+${points}`, x, y - 18, color);
  playPointSound(points);
  pulseScoreCard();
}

function addFloatingText(text, x, y, color) {
  state.floatingTexts.push({
    text,
    x,
    y,
    color,
    life: 0.85,
    speed: 42,
  });
}

function pulseScoreCard() {
  hud.scoreCard.classList.remove("pulse");
  void hud.scoreCard.offsetWidth;
  hud.scoreCard.classList.add("pulse");
}

function burst(x, y, color, count) {
  for (let i = 0; i < count; i += 1) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 55 + Math.random() * 150;
    state.particles.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      size: 2 + Math.random() * 3,
      life: 0.25 + Math.random() * 0.45,
      color,
    });
  }
}

function updateHud() {
  const remaining = Math.max(0, Math.ceil(MATCH_SECONDS - state.elapsed));
  const minutes = Math.floor(remaining / 60);
  const seconds = String(remaining % 60).padStart(2, "0");
  hud.timeLeft.textContent = `${minutes}:${seconds}`;
  hud.cells.textContent = state.cells;
  hud.score.textContent = state.score;
  hud.wave.textContent = state.wave;
}

function draw() {
  ctx.clearRect(0, 0, WIDTH, HEIGHT);
  drawBackground();
  drawPickups();
  drawBullets();
  drawEnemies();
  drawPlayer();
  drawParticles();
  drawFloatingTexts();
  drawShield();
  drawScreenFlash();
}

function drawBackground() {
  const gradient = ctx.createLinearGradient(0, 0, WIDTH, HEIGHT);
  gradient.addColorStop(0, "#06121f");
  gradient.addColorStop(0.5, "#0a2335");
  gradient.addColorStop(1, "#07151c");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  ctx.strokeStyle = "rgba(85,215,255,0.07)";
  ctx.lineWidth = 1;
  for (let x = 0; x < WIDTH; x += 48) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, HEIGHT);
    ctx.stroke();
  }
  for (let y = 0; y < HEIGHT; y += 48) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(WIDTH, y);
    ctx.stroke();
  }

  for (const star of state.stars) {
    ctx.fillStyle = `rgba(181, 246, 255, ${star.alpha})`;
    ctx.beginPath();
    ctx.arc(star.x, star.y, star.size, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawPlayer() {
  const player = state.player;
  const aim = Math.atan2(player.aimY - player.y, player.aimX - player.x);

  ctx.save();
  ctx.translate(player.x, player.y);
  ctx.rotate(aim);

  ctx.shadowColor = "rgba(85, 215, 255, 0.85)";
  ctx.shadowBlur = 14;
  ctx.fillStyle = player.invincible > 0 ? "#ffffff" : "#55d7ff";
  ctx.beginPath();
  ctx.moveTo(22, 0);
  ctx.lineTo(-14, -13);
  ctx.lineTo(-8, 0);
  ctx.lineTo(-14, 13);
  ctx.closePath();
  ctx.fill();

  ctx.shadowColor = "rgba(77, 255, 155, 0.95)";
  ctx.shadowBlur = 10;
  ctx.fillStyle = "#4dff9b";
  ctx.beginPath();
  ctx.arc(-2, 0, 7, 0, Math.PI * 2);
  ctx.fill();

  ctx.shadowBlur = 0;
  ctx.strokeStyle = "rgba(244, 251, 255, 0.75)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(27, 0);
  ctx.lineTo(35, 0);
  ctx.stroke();

  ctx.restore();
}

function drawEnemies() {
  for (const enemy of state.enemies) {
    ctx.shadowColor = enemy.color;
    ctx.shadowBlur = 8;
    ctx.fillStyle = enemy.color;
    ctx.beginPath();
    ctx.arc(enemy.x, enemy.y, enemy.radius, 0, Math.PI * 2);
    ctx.fill();

    ctx.shadowBlur = 0;
    ctx.fillStyle = "#07120f";
    ctx.beginPath();
    ctx.arc(enemy.x - enemy.radius * 0.3, enemy.y - 2, 3, 0, Math.PI * 2);
    ctx.arc(enemy.x + enemy.radius * 0.3, enemy.y - 2, 3, 0, Math.PI * 2);
    ctx.fill();

    if (enemy.maxHp > 1) {
      ctx.fillStyle = "rgba(0,0,0,0.35)";
      ctx.fillRect(enemy.x - 15, enemy.y - enemy.radius - 9, 30, 4);
      ctx.fillStyle = "#58f29b";
      ctx.fillRect(enemy.x - 15, enemy.y - enemy.radius - 9, 30 * (enemy.hp / enemy.maxHp), 4);
    }
  }
}

function drawBullets() {
  ctx.shadowColor = "rgba(255, 241, 124, 0.9)";
  ctx.shadowBlur = 8;
  ctx.fillStyle = "#fff17c";
  for (const bullet of state.bullets) {
    ctx.beginPath();
    ctx.arc(bullet.x, bullet.y, bullet.radius, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.shadowBlur = 0;
}

function drawPickups() {
  for (const pickup of state.pickups) {
    const radius = pickup.radius + Math.sin(pickup.pulse) * 2;
    ctx.shadowColor = "rgba(77, 255, 155, 0.95)";
    ctx.shadowBlur = 14;
    ctx.fillStyle = "#4dff9b";
    ctx.beginPath();
    ctx.roundRect(pickup.x - radius, pickup.y - radius, radius * 2, radius * 2, 4);
    ctx.fill();

    ctx.shadowBlur = 0;
    ctx.strokeStyle = "rgba(88, 242, 155, 0.45)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(pickup.x, pickup.y, radius + 8, 0, Math.PI * 2);
    ctx.stroke();
  }
}

function drawParticles() {
  for (const particle of state.particles) {
    ctx.globalAlpha = Math.max(0, particle.life * 2);
    ctx.fillStyle = particle.color;
    ctx.beginPath();
    ctx.arc(particle.x, particle.y, particle.size, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawFloatingTexts() {
  ctx.save();
  ctx.textAlign = "center";
  ctx.font = "800 18px system-ui, sans-serif";
  for (const floatingText of state.floatingTexts) {
    ctx.globalAlpha = Math.max(0, Math.min(1, floatingText.life * 1.5));
    ctx.fillStyle = floatingText.color;
    ctx.strokeStyle = "rgba(0, 0, 0, 0.55)";
    ctx.lineWidth = 4;
    ctx.strokeText(floatingText.text, floatingText.x, floatingText.y);
    ctx.fillText(floatingText.text, floatingText.x, floatingText.y);
  }
  ctx.restore();
}

function drawShield() {
  const x = 18;
  const y = HEIGHT - 26;
  const width = 170;
  const height = 12;

  ctx.fillStyle = "rgba(255,255,255,0.12)";
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, 5);
  ctx.fill();
  ctx.fillStyle = state.player.hp > 35 ? "#4dff9b" : "#ff4f73";
  ctx.beginPath();
  ctx.roundRect(x, y, width * (state.player.hp / 100), height, 5);
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.28)";
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, 5);
  ctx.stroke();
  ctx.fillStyle = "#effcf7";
  ctx.font = "700 12px system-ui, sans-serif";
  ctx.fillText("Shield", x, y - 7);
}

function drawScreenFlash() {
  if (state.screenFlash <= 0) return;

  ctx.globalAlpha = Math.min(0.32, state.screenFlash);
  ctx.fillStyle = "#ff4f73";
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  ctx.globalAlpha = 1;
}

function difficultyPressure() {
  return clamp((state.elapsed - WARMUP_SECONDS) / (MATCH_SECONDS - WARMUP_SECONDS), 0, 1);
}

function ensureAudio() {
  if (!audioContext) {
    audioContext = new AudioContext();
  }
}

function playPointSound(points) {
  if (!audioContext) return;

  const now = audioContext.currentTime;
  const oscillator = audioContext.createOscillator();
  const gain = audioContext.createGain();
  oscillator.type = "sine";
  oscillator.frequency.setValueAtTime(points >= 100 ? 720 : 520, now);
  oscillator.frequency.exponentialRampToValueAtTime(points >= 100 ? 1080 : 760, now + 0.08);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(0.08, now + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);
  oscillator.connect(gain);
  gain.connect(audioContext.destination);
  oscillator.start(now);
  oscillator.stop(now + 0.14);
}

function canvasPoint(event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: ((event.clientX - rect.left) / rect.width) * WIDTH,
    y: ((event.clientY - rect.top) / rect.height) * HEIGHT,
  };
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

window.addEventListener("keydown", (event) => {
  if (event.key.startsWith("Arrow")) {
    event.preventDefault();
    keys.add(event.key);
  }
});

window.addEventListener("keyup", (event) => {
  keys.delete(event.key);
});

canvas.addEventListener("mousemove", (event) => {
  if (!state) return;
  const point = canvasPoint(event);
  state.player.aimX = point.x;
  state.player.aimY = point.y;
});

canvas.addEventListener("click", (event) => {
  const point = canvasPoint(event);
  state.player.aimX = point.x;
  state.player.aimY = point.y;
  shoot(point.x, point.y);
});

startButton.addEventListener("click", startGame);
restartButton.addEventListener("click", startGame);
playAgainButton.addEventListener("click", startGame);

state = createState();
updateHud();
draw();
