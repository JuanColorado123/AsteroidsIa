'use strict';

const canvas = document.getElementById('canvas');
const ctx = canvas.getContext('2d');
const W = 800;
const H = 600;

// El juego siempre dibuja en 800x600; el lienzo se escala a la ventana con nitidez
function fitCanvas() {
  const scale = Math.min((window.innerWidth - 8) / W, (window.innerHeight - 8) / H);
  const dpr   = window.devicePixelRatio || 1;
  canvas.style.width  = `${W * scale}px`;
  canvas.style.height = `${H * scale}px`;
  canvas.width  = Math.round(W * scale * dpr);
  canvas.height = Math.round(H * scale * dpr);
  ctx.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
}
window.addEventListener('resize', fitCanvas);
fitCanvas();

// ── Input ─────────────────────────────────────────────────────────────────────
const keys = {};         // teclas mantenidas
const justPressed = {};  // pulsaciones pendientes (se consumen con pressed)

window.addEventListener('keydown', e => {
  sound.unlock();   // el navegador solo permite audio tras una acción del usuario
  justPressed[e.code] = !keys[e.code];
  keys[e.code] = true;
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code))
    e.preventDefault();
});
window.addEventListener('keyup', e => { keys[e.code] = false; });

// Al perder el foco no llega el keyup: se sueltan las teclas y se pausa
window.addEventListener('blur', () => {
  for (const code in keys) keys[code] = false;
  if (state === 'playing' || state === 'dead') paused = true;
});

function pressed(code) {
  const val = justPressed[code];
  justPressed[code] = false;
  return val;
}

// ── Utils ─────────────────────────────────────────────────────────────────────
const wrap  = (v, max) => ((v % max) + max) % max;
const dist  = (a, b)   => Math.hypot(a.x - b.x, a.y - b.y);
const rand  = (min, max) => min + Math.random() * (max - min);
const randInt = (min, max) => Math.floor(rand(min, max + 1));

// Guardado local; si el navegador lo bloquea, el juego sigue sin guardar
const store = {
  get(key) { try { return localStorage.getItem(key); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(key, value); } catch { /* sin guardado */ } },
};

// ── Sonido ────────────────────────────────────────────────────────────────────
// Todo se sintetiza con Web Audio, sin archivos. Sin soporte, los métodos no hacen nada.
const VOLUME = 0.5;

const sound = {
  ac: null,
  out: null,
  noiseBuffer: null,
  muted: store.get('asteroids-muted') === '1',

  unlock() {
    if (this.ac) {
      if (this.ac.state === 'suspended') this.ac.resume();
      return;
    }
    if (!window.AudioContext) return;
    this.ac  = new AudioContext();
    this.out = this.ac.createGain();
    this.out.gain.value = this.muted ? 0 : VOLUME;
    this.out.connect(this.ac.destination);

    this.noiseBuffer = this.ac.createBuffer(1, this.ac.sampleRate, this.ac.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = rand(-1, 1);
  },

  toggleMute() {
    this.muted = !this.muted;
    store.set('asteroids-muted', this.muted ? '1' : '0');
    if (this.out) this.out.gain.value = this.muted ? 0 : VOLUME;
  },

  // Conecta source → [filter] → volumen decreciente → salida
  play(source, dur, vol, delay, filter) {
    const t = this.ac.currentTime + delay;
    const gain = this.ac.createGain();
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    if (filter) source.connect(filter).connect(gain);
    else source.connect(gain);
    gain.connect(this.out);
    source.start(t);
    source.stop(t + dur);
  },

  tone(type, from, to, dur, vol, delay = 0) {
    if (!this.ac || this.muted) return;
    const osc = this.ac.createOscillator();
    const t = this.ac.currentTime + delay;
    osc.type = type;
    osc.frequency.setValueAtTime(from, t);
    osc.frequency.exponentialRampToValueAtTime(to, t + dur);
    this.play(osc, dur, vol, delay);
  },

  noise(cutoff, dur, vol) {
    if (!this.ac || this.muted) return;
    const src = this.ac.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop   = true;
    const filter = this.ac.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = cutoff;
    this.play(src, dur, vol, 0, filter);
  },

  shoot()         { this.tone('square', 880, 180, 0.12, 0.12); },
  thrust()        { this.noise(220, 0.14, 0.35); },
  explosion(size) { this.noise(1800 / size, 0.2 + size * 0.15, 0.5); },
  death()         { this.noise(500, 1.1, 0.8); this.tone('sawtooth', 300, 40, 0.9, 0.2); },
  nova()          { this.noise(900, 1.2, 0.9); this.tone('sine', 160, 30, 1.2, 0.7); },
  shieldBreak()   { this.tone('triangle', 900, 200, 0.3, 0.35); },
  siren(small)    { this.tone('triangle', small ? 900 : 480, small ? 1200 : 640, 0.16, 0.08); },
  ufoShoot()      { this.tone('sawtooth', 500, 120, 0.18, 0.1); },
  beat(high)      { this.tone('sine', high ? 72 : 58, 45, 0.12, 0.6); },
  pickup()        { [440, 660, 880].forEach((f, i) => this.tone('square', f, f, 0.08, 0.1, i * 0.07)); },
  extraLife()     { [523, 659, 784, 1047].forEach((f, i) => this.tone('square', f, f, 0.12, 0.12, i * 0.1)); },
};

// ── Bullet ────────────────────────────────────────────────────────────────────
class Bullet {
  constructor(x, y, angle, { speed = 520, ttl = 1.1, color = '#fff' } = {}) {
    this.x = x;
    this.y = y;
    this.vx = Math.cos(angle) * speed;
    this.vy = Math.sin(angle) * speed;
    this.ttl   = ttl;
    this.color = color;
    this.radius = 2;
    this.dead = false;
  }

  update(dt) {
    this.x = wrap(this.x + this.vx * dt, W);
    this.y = wrap(this.y + this.vy * dt, H);
    this.ttl -= dt;
    if (this.ttl <= 0) this.dead = true;
  }

  draw() {
    ctx.fillStyle = this.color;
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2);
    ctx.fill();
  }
}

// ── Asteroid ──────────────────────────────────────────────────────────────────
const RADII  = [0, 16, 30, 50];   // por tamaño 1, 2, 3
const SPEEDS = [0, 85, 55, 32];   // velocidad base por tamaño
const POINTS = [0, 100, 50, 20];  // puntos por tamaño

// Los asteroides aceleran un 6 % por nivel, hasta un 60 %
const levelSpeed = () => 1 + Math.min(0.6, (level - 1) * 0.06);

// Variante de asteroide grande con muesca; vértices relativos al radio
const NOTCHED_SHAPE = [
  [ 0.50, -0.80], [ 0.39, -0.20], [ 0.96, -0.02], [ 0.80,  0.60], [ 0.30,  0.57],
  [ 0.05,  0.97], [-0.64,  0.63], [-0.96,  0.04], [-0.80, -0.58], [-0.05, -0.97],
];
const NOTCHED_CHANCE = 0.5;       // proporción de asteroides grandes con esta forma

class Asteroid {
  constructor(x, y, size = 3) {
    this.x    = x;
    this.y    = y;
    this.size = size;
    this.radius = RADII[size];
    this.dead = false;

    const angle = rand(0, Math.PI * 2);
    const speed = (SPEEDS[size] + rand(-15, 15)) * levelSpeed();
    this.vx = Math.cos(angle) * speed;
    this.vy = Math.sin(angle) * speed;
    this.rotSpeed = rand(-1.2, 1.2);
    this.rot = rand(0, Math.PI * 2);

    if (size === 3 && Math.random() < NOTCHED_CHANCE) {
      this.verts = NOTCHED_SHAPE.map(([vx, vy]) => [vx * this.radius, vy * this.radius]);
    } else {
      // Polígono irregular
      const n = randInt(8, 13);
      this.verts = [];
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const r = this.radius * rand(0.6, 1.0);
        this.verts.push([Math.cos(a) * r, Math.sin(a) * r]);
      }
    }
  }

  update(dt) {
    this.x   = wrap(this.x + this.vx * dt, W);
    this.y   = wrap(this.y + this.vy * dt, H);
    this.rot += this.rotSpeed * dt;
  }

  split() {
    if (this.size <= 1) return [];
    return [
      new Asteroid(this.x, this.y, this.size - 1),
      new Asteroid(this.x, this.y, this.size - 1),
    ];
  }

  draw() {
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.rotate(this.rot);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth   = 1.5;
    ctx.lineJoin    = 'round';
    ctx.beginPath();
    ctx.moveTo(this.verts[0][0], this.verts[0][1]);
    for (let i = 1; i < this.verts.length; i++)
      ctx.lineTo(this.verts[i][0], this.verts[i][1]);
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
  }
}

// ── Power-ups ─────────────────────────────────────────────────────────────────
const POWERUP_CHANCE = 0.12;      // probabilidad de soltar un ítem por asteroide destruido
const POWERUP_TTL    = 10;        // segundos que el ítem permanece en pantalla
const SLOW_FACTOR    = 0.5;       // velocidad de los asteroides en cámara lenta
const NOVA_WAVE_TIME = 0.6;       // segundos que dura la onda expansiva de la bomba
const HYPER_FACTOR   = 2.2;       // multiplica el empuje y, con él, la velocidad máxima
const TRIPLE_SPREAD  = 0.2;       // separación en radianes entre las balas del abanico

// duration en segundos; weight es el peso relativo en el sorteo de tipo
const POWERUPS = {
  triple: { label: 'T', name: 'TRIPLE', sides: 3, color: '#ffe600', duration: 10, weight: 3 },
  shield: { label: 'E', name: 'ESCUDO', sides: 6, color: '#50ff78', duration: 5,  weight: 3 },
  slow:   { label: 'L', name: 'LENTO',  sides: 4, color: '#5cf',    duration: 6,  weight: 3 },
  hyper:  { label: 'H', name: 'HIPER',  sides: 5, color: '#ff8a3c', duration: 8,  weight: 3 },
  nova:   { label: 'N', name: 'NOVA',   sides: 8, color: '#f5f',    weight: 1 },  // se guarda, sin duración
};

// Parpadeo de aviso durante los últimos 2 segundos
const expiring = t => t < 2 && Math.floor(t * 6) % 2 === 0;

function randomPowerUpType() {
  const types = Object.keys(POWERUPS);
  let r = rand(0, types.reduce((sum, t) => sum + POWERUPS[t].weight, 0));
  return types.find(t => (r -= POWERUPS[t].weight) < 0) || types[0];
}

class PowerUp {
  constructor(x, y, type = randomPowerUpType()) {
    this.x    = x;
    this.y    = y;
    this.type = type;
    this.radius = 13;
    this.ttl  = POWERUP_TTL;
    this.dead = false;

    const angle = rand(0, Math.PI * 2);
    const speed = rand(20, 45);
    this.vx = Math.cos(angle) * speed;
    this.vy = Math.sin(angle) * speed;
  }

  update(dt) {
    this.x = wrap(this.x + this.vx * dt, W);
    this.y = wrap(this.y + this.vy * dt, H);
    this.ttl -= dt;
    if (this.ttl <= 0) this.dead = true;
  }

  draw() {
    if (expiring(this.ttl)) return;
    const { label, sides, color } = POWERUPS[this.type];

    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.strokeStyle = color;
    ctx.lineWidth   = 1.5;
    ctx.lineJoin    = 'round';
    ctx.beginPath();
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2 - Math.PI / 2;
      ctx.lineTo(Math.cos(a) * this.radius, Math.sin(a) * this.radius);
    }
    ctx.closePath();
    ctx.stroke();

    ctx.fillStyle    = color;
    ctx.font         = 'bold 10px monospace';
    ctx.textAlign    = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 0, 1);
    ctx.restore();
  }
}

// ── OVNI ──────────────────────────────────────────────────────────────────────
const UFO_COLOR = '#ff5a5a';
const UFO_LARGE = { radius: 20, speed: 90,  points: 200,  fireEvery: 1.6 };   // dispara al azar
const UFO_SMALL = { radius: 12, speed: 130, points: 1000, fireEvery: 1.2 };   // apunta a la nave
const UFO_SMALL_LEVEL = 3;        // nivel desde el que aparecen los pequeños
const ufoDelay = () => rand(16, 26);

class Ufo {
  constructor(small) {
    this.small = small;
    Object.assign(this, small ? UFO_SMALL : UFO_LARGE);
    const dir  = Math.random() < 0.5 ? 1 : -1;
    this.x     = dir > 0 ? -this.radius : W + this.radius;
    this.y     = rand(60, H - 60);
    this.vx    = dir * this.speed;
    this.vy    = 0;
    this.turnTimer  = 1;
    this.fireTimer  = this.fireEvery;
    this.sirenTimer = 0;
    this.dead  = false;
  }

  update(dt) {
    this.turnTimer -= dt;
    if (this.turnTimer <= 0) {
      this.vy = randInt(-1, 1) * this.speed * 0.7;
      this.turnTimer = rand(0.7, 1.5);
    }
    this.sirenTimer -= dt;
    if (this.sirenTimer <= 0) { sound.siren(this.small); this.sirenTimer = 0.24; }

    this.x += this.vx * dt;
    this.y  = wrap(this.y + this.vy * dt, H);
    // Cruza la pantalla una sola vez
    if (this.vx > 0 ? this.x > W + this.radius : this.x < -this.radius) this.dead = true;
  }

  tryShoot(dt) {
    this.fireTimer -= dt;
    if (this.fireTimer > 0) return [];
    this.fireTimer = this.fireEvery;
    sound.ufoShoot();
    const angle = this.small
      ? Math.atan2(ship.y - this.y, ship.x - this.x) + rand(-0.2, 0.2)
      : rand(0, Math.PI * 2);
    return [new Bullet(this.x, this.y, angle, { speed: 260, ttl: 2, color: UFO_COLOR })];
  }

  draw() {
    const r = this.radius;
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.strokeStyle = UFO_COLOR;
    ctx.lineWidth   = 1.5;
    ctx.lineJoin    = 'round';
    ctx.beginPath();
    // Casco y línea central
    ctx.moveTo(-r, 0);
    ctx.lineTo(-r * 0.45, -r * 0.4);
    ctx.lineTo( r * 0.45, -r * 0.4);
    ctx.lineTo( r, 0);
    ctx.lineTo( r * 0.45,  r * 0.4);
    ctx.lineTo(-r * 0.45,  r * 0.4);
    ctx.closePath();
    ctx.lineTo(r, 0);
    // Cúpula
    ctx.moveTo(-r * 0.45, -r * 0.4);
    ctx.lineTo(-r * 0.25, -r * 0.8);
    ctx.lineTo( r * 0.25, -r * 0.8);
    ctx.lineTo( r * 0.45, -r * 0.4);
    ctx.stroke();
    ctx.restore();
  }
}

// ── Ship ──────────────────────────────────────────────────────────────────────
class Ship {
  constructor() {
    this.effects = {};   // segundos restantes por tipo; se conservan al pasar de nivel
    this.bombs   = 0;    // bombas nova guardadas; se conservan también al morir
    this.reset();
  }

  has(type) { return this.effects[type] > 0; }

  reset() {
    this.x      = W / 2;
    this.y      = H / 2;
    this.angle  = -Math.PI / 2;
    this.vx     = 0;
    this.vy     = 0;
    this.radius = 12;
    this.thrusting     = false;
    this.thrustSound   = 0;   // segundos hasta el siguiente soplido del propulsor
    this.invincible    = 3;
    this.shootCooldown = 0;
    this.dead          = false;
  }

  update(dt) {
    if (this.dead) return;
    if (this.invincible    > 0) this.invincible    -= dt;
    if (this.shootCooldown > 0) this.shootCooldown -= dt;
    for (const type in this.effects)
      this.effects[type] = Math.max(0, this.effects[type] - dt);

    const ROT   = 3.5;   // rad/s
    const THRUST = 260 * (this.has('hyper') ? HYPER_FACTOR : 1);  // px/s²
    const DRAG   = Math.pow(0.987, dt * 60);  // rozamiento equivalente a 60 fps en cualquier pantalla

    if (keys['ArrowLeft'])  this.angle -= ROT * dt;
    if (keys['ArrowRight']) this.angle += ROT * dt;

    this.thrusting = !!keys['ArrowUp'];
    this.thrustSound -= dt;
    if (this.thrusting) {
      if (this.thrustSound <= 0) { sound.thrust(); this.thrustSound = 0.08; }
      this.vx += Math.cos(this.angle) * THRUST * dt;
      this.vy += Math.sin(this.angle) * THRUST * dt;
    }

    this.vx *= DRAG;
    this.vy *= DRAG;
    this.x = wrap(this.x + this.vx * dt, W);
    this.y = wrap(this.y + this.vy * dt, H);
  }

  tryShoot() {
    if (this.shootCooldown > 0 || this.dead) return [];
    this.shootCooldown = 0.2;
    sound.shoot();
    const NOSE = 21;
    const ox = this.x + Math.cos(this.angle) * NOSE;
    const oy = this.y + Math.sin(this.angle) * NOSE;
    const offsets = this.has('triple') ? [-TRIPLE_SPREAD, 0, TRIPLE_SPREAD] : [0];
    return offsets.map(offset => new Bullet(ox, oy, this.angle + offset));
  }

  draw() {
    if (this.dead) return;

    // Anillo del escudo
    if (this.has('shield') && !expiring(this.effects.shield)) {
      ctx.strokeStyle = POWERUPS.shield.color;
      ctx.lineWidth   = 1.5;
      ctx.beginPath();
      ctx.arc(this.x, this.y, 25, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Parpadeo durante invencibilidad de reaparición
    if (this.invincible > 0 && Math.floor(this.invincible * 8) % 2 === 0) return;

    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.rotate(this.angle);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth   = 1.5;
    ctx.lineJoin    = 'round';

    // Silueta clásica: triángulo con muesca trasera
    ctx.beginPath();
    ctx.moveTo( 20,  0);   // nariz
    ctx.lineTo(-12, -9);   // ala izquierda
    ctx.lineTo( -7,  0);   // muesca trasera
    ctx.lineTo(-12,  9);   // ala derecha
    ctx.closePath();
    ctx.stroke();

    // Llama del propulsor
    if (this.thrusting && Math.random() > 0.35) {
      const hyper = this.has('hyper');
      ctx.beginPath();
      ctx.moveTo(-8, -4);
      ctx.lineTo(-8 - (hyper ? rand(16, 30) : rand(6, 14)), 0);
      ctx.lineTo(-8,  4);
      ctx.strokeStyle = hyper ? 'rgba(90, 200, 255, 0.95)' : 'rgba(255, 130, 0, 0.85)';
      ctx.stroke();
    }

    ctx.restore();
  }
}

// ── Partículas (explosión) ────────────────────────────────────────────────────
class Particle {
  constructor(x, y) {
    this.x  = x;
    this.y  = y;
    const angle = rand(0, Math.PI * 2);
    const speed = rand(30, 130);
    this.vx   = Math.cos(angle) * speed;
    this.vy   = Math.sin(angle) * speed;
    this.life = rand(0.4, 1.1);
    this.ttl  = this.life;
    this.dead = false;
  }

  update(dt) {
    this.x  += this.vx * dt;
    this.y  += this.vy * dt;
    this.ttl -= dt;
    if (this.ttl <= 0) this.dead = true;
  }

  draw() {
    const alpha = this.ttl / this.life;
    ctx.strokeStyle = `rgba(255,255,255,${alpha.toFixed(2)})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(this.x, this.y);
    ctx.lineTo(this.x - this.vx * 0.05, this.y - this.vy * 0.05);
    ctx.stroke();
  }
}

// ── Puntos flotantes ──────────────────────────────────────────────────────────
class FloatingText {
  constructor(x, y, text, color = '#fff') {
    this.x     = x;
    this.y     = y;
    this.text  = text;
    this.color = color;
    this.life  = 0.9;
    this.ttl   = this.life;
    this.dead  = false;
  }

  update(dt) {
    this.y   -= 30 * dt;
    this.ttl -= dt;
    if (this.ttl <= 0) this.dead = true;
  }

  draw() {
    ctx.save();
    ctx.globalAlpha = Math.max(0, this.ttl / this.life);
    ctx.fillStyle   = this.color;
    ctx.font        = '12px monospace';
    ctx.textAlign   = 'center';
    ctx.fillText(this.text, this.x, this.y);
    ctx.restore();
  }
}

// ── Estado del juego ──────────────────────────────────────────────────────────
const EXTRA_LIFE_EVERY = 10000;   // puntos por cada vida extra
const MAX_ASTEROIDS    = 10;      // asteroides grandes como máximo al empezar un nivel
const BANNER_TIME      = 1.8;     // segundos que se anuncia el nivel
const SHAKE_TIME       = 0.4;     // segundos de sacudida de pantalla
const reducedMotion = !!window.matchMedia
  && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

let ship, bullets, asteroids, particles, powerUps, texts;
let ufo, ufoTimer, ufoBullets;   // ufo es null cuando no hay ninguno
let bannerTimer, shakeTimer;
let beatTimer, beatHigh;   // latido grave de fondo
let score, lives, level;
let state;      // 'title' | 'playing' | 'dead' | 'gameover'
let paused = false;
let best = Number(store.get('asteroids-best')) || 0;
let newRecord;  // la partida actual ha superado el récord
let deadTimer;
let gameOverTimer;  // segundos hasta que se permite reiniciar
let novaWave;   // onda expansiva en curso: { x, y, ttl } o null

function spawnAsteroids(count) {
  const SAFE_DIST = 150;   // distancia mínima a la nave
  for (let i = 0; i < count; i++) {
    let x, y;
    do {
      x = rand(0, W);
      y = rand(0, H);
    } while (dist({ x, y }, ship) < SAFE_DIST);
    asteroids.push(new Asteroid(x, y, 3));
  }
}

function initGame() {
  ship          = new Ship();
  bullets   = [];
  asteroids = [];
  particles = [];
  powerUps  = [];
  texts     = [];
  ufo        = null;
  ufoTimer   = ufoDelay();
  ufoBullets = [];
  novaWave  = null;
  bannerTimer = BANNER_TIME;
  shakeTimer  = 0;
  beatTimer   = 1;
  beatHigh    = false;
  score  = 0;
  lives  = 3;
  level  = 1;
  newRecord = false;
  state  = 'playing';
  spawnAsteroids(4);
}

function nextLevel() {
  level++;
  bannerTimer = BANNER_TIME;
  // La nave sigue donde estaba, con un margen para apartarse
  ship.invincible = Math.max(ship.invincible, 2);
  spawnAsteroids(Math.min(3 + level, MAX_ASTEROIDS));
}

function addScore(points, x, y) {
  const before = Math.floor(score / EXTRA_LIFE_EVERY);
  score += points;
  if (score > best) { best = score; newRecord = true; }
  texts.push(new FloatingText(x, y, `+${points}`));
  if (Math.floor(score / EXTRA_LIFE_EVERY) > before) {
    lives++;
    sound.extraLife();
    texts.push(new FloatingText(ship.x, ship.y - 28, 'VIDA EXTRA', '#50ff78'));
  }
}

function explode(x, y, count = 8) {
  for (let i = 0; i < count; i++) particles.push(new Particle(x, y));
}

function collectPowerUp(type) {
  sound.pickup();
  if (type === 'nova') ship.bombs++;
  else ship.effects[type] = POWERUPS[type].duration;
}

// Destruye el OVNI; suelta siempre un power-up salvo con la bomba
function killUfo(drop) {
  addScore(ufo.points, ufo.x, ufo.y);
  explode(ufo.x, ufo.y, 16);
  sound.explosion(2);
  if (drop) powerUps.push(new PowerUp(ufo.x, ufo.y));
  ufo = null;
}

// Movimiento del OVNI y sus balas; solo aparece y dispara mientras se juega
function updateUfo(dt) {
  ufoBullets.forEach(b => b.update(dt));
  ufoBullets = ufoBullets.filter(b => !b.dead);

  if (ufo) {
    ufo.update(dt);
    if (state === 'playing') ufoBullets.push(...ufo.tryShoot(dt));
    if (ufo.dead) ufo = null;
  } else if (state === 'playing') {
    ufoTimer -= dt;
    if (ufoTimer <= 0) {
      ufo = new Ufo(level >= UFO_SMALL_LEVEL && Math.random() < 0.5);
      ufoTimer = ufoDelay();
    }
  }
}

// Destruye el OVNI y todos los asteroides sin dejar fragmentos
function detonateNova() {
  ship.bombs--;
  sound.nova();
  novaWave = { x: ship.x, y: ship.y, ttl: NOVA_WAVE_TIME };
  shakeTimer = SHAKE_TIME;
  for (const a of asteroids) {
    addScore(POINTS[a.size], a.x, a.y);
    explode(a.x, a.y, a.size * 5);
  }
  asteroids = [];
  ufoBullets = [];
  if (ufo) killUfo(false);
}

// Golpe a la nave: lo absorbe el escudo o la destruye
function hitShip() {
  if (ship.has('shield')) {
    sound.shieldBreak();
    ship.effects.shield = 0;
    ship.invincible     = 1;   // margen breve para apartarse
  } else {
    killShip();
  }
}

function killShip() {
  explode(ship.x, ship.y, 24);
  sound.death();
  shakeTimer = SHAKE_TIME;
  ship.dead = true;
  ship.effects = {};
  lives--;
  if (lives <= 0) {
    state = 'gameover';
    gameOverTimer = 0.8;
    if (newRecord) store.set('asteroids-best', best);
  } else {
    state     = 'dead';
    deadTimer = 2;
  }
}

// Latido que se acelera cuanto menos masa de asteroides queda
function updateBeat(dt) {
  beatTimer -= dt;
  if (beatTimer > 0) return;
  const mass = asteroids.reduce((sum, a) => sum + a.size, 0);
  beatTimer = 0.3 + 0.7 * Math.min(1, mass / 12);
  beatHigh  = !beatHigh;
  sound.beat(beatHigh);
}

// ── Update ────────────────────────────────────────────────────────────────────
function update(dt) {
  // Se lee en todos los estados para que la pulsación no quede pendiente al reaparecer
  const bombPressed = pressed('KeyB');
  const pPressed    = pressed('KeyP');
  const escPressed  = pressed('Escape');

  if (pressed('KeyM')) sound.toggleMute();
  if ((pPressed || escPressed) && (state === 'playing' || state === 'dead')) paused = !paused;
  if (paused) {
    pressed('Space');   // descarta la pulsación para no disparar al reanudar
    return;
  }

  // Efectos visuales: avanzan en todos los estados
  if (bannerTimer > 0) bannerTimer -= dt;
  if (shakeTimer  > 0) shakeTimer  -= dt;
  texts.forEach(t => t.update(dt));
  texts = texts.filter(t => !t.dead);
  if (novaWave) {
    novaWave.ttl -= dt;
    if (novaWave.ttl <= 0) novaWave = null;
  }

  if (state === 'title') {
    asteroids.forEach(a => a.update(dt));
    if (pressed('Space')) initGame();
    return;
  }

  if (state === 'gameover') {
    // La espera inicial evita reiniciar sin querer al morir disparando
    gameOverTimer -= dt;
    if (pressed('Space') && gameOverTimer <= 0) { initGame(); return; }
    particles.forEach(p => p.update(dt));
    particles = particles.filter(p => !p.dead);
    return;
  }

  if (state === 'dead') {
    deadTimer -= dt;
    pressed('Space');   // descarta la pulsación para no disparar al reaparecer
    particles.forEach(p => p.update(dt));
    particles = particles.filter(p => !p.dead);
    asteroids.forEach(a => a.update(dt));
    powerUps.forEach(p => p.update(dt));
    powerUps = powerUps.filter(p => !p.dead);
    updateUfo(dt);
    if (deadTimer <= 0) { state = 'playing'; ship.reset(); }
    return;
  }

  // Disparar (mantener pulsado dispara en ráfaga)
  if (pressed('Space') || keys['Space']) {
    bullets.push(...ship.tryShoot());
  }

  if (bombPressed && ship.bombs > 0) detonateNova();

  updateBeat(dt);
  ship.update(dt);
  bullets.forEach(b => b.update(dt));
  const asteroidDt = ship.has('slow') ? dt * SLOW_FACTOR : dt;
  asteroids.forEach(a => a.update(asteroidDt));
  particles.forEach(p => p.update(dt));
  powerUps.forEach(p => p.update(dt));
  updateUfo(dt);

  // Nave vs power-up
  for (const p of powerUps) {
    if (!p.dead && dist(ship, p) < ship.radius + p.radius) {
      p.dead = true;
      collectPowerUp(p.type);
    }
  }

  bullets   = bullets.filter(b => !b.dead);
  particles = particles.filter(p => !p.dead);
  powerUps  = powerUps.filter(p => !p.dead);

  // Bala vs asteroide
  const newAsteroids = [];
  for (const b of bullets) {
    for (const a of asteroids) {
      if (!a.dead && !b.dead && dist(b, a) < a.radius) {
        b.dead = true;
        a.dead = true;
        addScore(POINTS[a.size], a.x, a.y);
        explode(a.x, a.y, a.size * 5);
        sound.explosion(a.size);
        newAsteroids.push(...a.split());
        if (Math.random() < POWERUP_CHANCE) powerUps.push(new PowerUp(a.x, a.y));
      }
    }
  }
  asteroids = asteroids.filter(a => !a.dead).concat(newAsteroids);

  // Bala vs OVNI
  for (const b of bullets) {
    if (ufo && !b.dead && dist(b, ufo) < ufo.radius) {
      b.dead = true;
      killUfo(true);
    }
  }
  bullets   = bullets.filter(b => !b.dead);

  // Nave vs bala enemiga, OVNI o asteroide: como mucho un golpe por fotograma
  if (ship.invincible <= 0) {
    const touches = e => dist(ship, e) < ship.radius + e.radius * 0.82;
    const shot = ufoBullets.find(touches);
    if (shot) shot.dead = true;
    if (shot || (ufo && touches(ufo)) || asteroids.some(touches)) hitShip();
  }

  // Nivel completado
  if (asteroids.length === 0) nextLevel();
}

// ── Draw ──────────────────────────────────────────────────────────────────────
function drawLifeIcon(x, y) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-Math.PI / 2);
  ctx.strokeStyle = '#fff';
  ctx.lineWidth   = 1.2;
  ctx.lineJoin    = 'round';
  ctx.beginPath();
  ctx.moveTo( 9,  0);
  ctx.lineTo(-6, -5);
  ctx.lineTo(-3,  0);
  ctx.lineTo(-6,  5);
  ctx.closePath();
  ctx.stroke();
  ctx.restore();
}

function drawHUD() {
  if (sound.muted) {
    ctx.textAlign = 'right';
    ctx.font      = '12px monospace';
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.fillText('[M] SIN SONIDO', W - 14, H - 14);
  }

  ctx.fillStyle = '#fff';
  ctx.font = '15px monospace';

  ctx.textAlign = 'left';
  ctx.fillText(`SCORE  ${score}`, 14, 26);

  ctx.textAlign = 'center';
  ctx.fillText(`NIVEL ${level}`, W / 2, 26);
  ctx.font = '12px monospace';
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  ctx.fillText(`RÉCORD ${best}`, W / 2, 44);

  for (let i = 0; i < lives; i++)
    drawLifeIcon(W - 16 - i * 22, 18);

  // Bombas guardadas, bajo las vidas
  if (ship.bombs > 0) {
    ctx.textAlign = 'right';
    ctx.font = '13px monospace';
    ctx.fillStyle = POWERUPS.nova.color;
    ctx.fillText(`[B] NOVA x${ship.bombs}`, W - 14, 48);
  }

  // Efectos activos, bajo el puntaje
  ctx.textAlign = 'left';
  ctx.font = '13px monospace';
  Object.keys(POWERUPS).filter(type => ship.has(type)).forEach((type, i) => {
    const t = ship.effects[type];
    if (expiring(t)) return;
    ctx.fillStyle = POWERUPS[type].color;
    ctx.fillText(`${POWERUPS[type].name} ${Math.ceil(t)}s`, 14, 48 + i * 18);
  });
}

function drawNovaWave() {
  const t = novaWave.ttl / NOVA_WAVE_TIME;   // 1 → 0
  ctx.save();
  ctx.globalAlpha = t;
  ctx.strokeStyle = POWERUPS.nova.color;
  ctx.lineWidth   = 3;
  ctx.beginPath();
  ctx.arc(novaWave.x, novaWave.y, (1 - t) * Math.hypot(W, H), 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function drawOverlay(title, sub) {
  ctx.textAlign   = 'center';
  ctx.fillStyle   = '#fff';
  ctx.font        = 'bold 46px monospace';
  ctx.fillText(title, W / 2, H / 2 - 18);
  ctx.font        = '18px monospace';
  ctx.fillStyle   = 'rgba(255,255,255,0.65)';
  ctx.fillText(sub, W / 2, H / 2 + 22);
}

const CONTROLS = [
  ['← →', 'ROTAR'],
  ['↑', 'PROPULSAR'],
  ['ESPACIO', 'DISPARAR'],
  ['B', 'BOMBA NOVA'],
  ['P', 'PAUSA'],
  ['M', 'SILENCIAR'],
];

function drawTitle() {
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fff';
  ctx.font      = 'bold 64px monospace';
  ctx.fillText('ASTEROIDS', W / 2, 190);

  ctx.font = '18px monospace';
  if (Math.floor(performance.now() / 500) % 2 === 0)
    ctx.fillText('ESPACIO PARA EMPEZAR', W / 2, 250);

  ctx.font = '14px monospace';
  CONTROLS.forEach(([key, action], i) => {
    const y = 330 + i * 24;
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'right';
    ctx.fillText(key, W / 2 - 14, y);
    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    ctx.textAlign = 'left';
    ctx.fillText(action, W / 2 + 14, y);
  });

  if (best > 0) {
    ctx.textAlign = 'center';
    ctx.fillStyle = POWERUPS.triple.color;
    ctx.fillText(`RÉCORD ${best}`, W / 2, 520);
  }
}

function draw() {
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);

  if (state === 'title') {
    ctx.save();
    ctx.globalAlpha = 0.35;   // fondo atenuado para leer el texto
    asteroids.forEach(a => a.draw());
    ctx.restore();
    drawTitle();
    return;
  }

  ctx.save();
  if (shakeTimer > 0 && !reducedMotion) {
    const power = 7 * shakeTimer / SHAKE_TIME;
    ctx.translate(rand(-power, power), rand(-power, power));
  }
  particles.forEach(p => p.draw());
  asteroids.forEach(a => a.draw());
  powerUps.forEach(p => p.draw());
  bullets.forEach(b => b.draw());
  ufoBullets.forEach(b => b.draw());
  if (ufo) ufo.draw();
  ship.draw();
  texts.forEach(t => t.draw());
  if (novaWave) drawNovaWave();
  ctx.restore();

  drawHUD();

  if (bannerTimer > 0 && state === 'playing') {
    ctx.textAlign = 'center';
    ctx.font      = 'bold 30px monospace';
    ctx.fillStyle = `rgba(255,255,255,${Math.min(1, bannerTimer).toFixed(2)})`;
    ctx.fillText(`NIVEL ${level}`, W / 2, H / 3);
  }

  if (state === 'gameover')
    drawOverlay('GAME OVER', `${newRecord ? '¡NUEVO RÉCORD!' : 'PUNTAJE'}: ${score}   —   ESPACIO PARA REINICIAR`);
  else if (paused)
    drawOverlay('PAUSA', 'P PARA CONTINUAR');
}

// ── Loop principal ────────────────────────────────────────────────────────────
let lastTime = null;

function loop(ts) {
  const dt = lastTime === null ? 0 : Math.min((ts - lastTime) / 1000, 0.05);
  lastTime = ts;
  update(dt);
  draw();
  requestAnimationFrame(loop);
}

initGame();        // crea los asteroides que se ven detrás del título
state = 'title';
requestAnimationFrame(loop);
