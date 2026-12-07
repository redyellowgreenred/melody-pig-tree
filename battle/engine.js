/* Adapted from harishkragarwal/AirHockey, commit 354cf3c7dd8938edf88b45482156b16400bcb699.
 * Copyright (c) 2026 Harish K R Agarwal. MIT; see LICENSE-AirHockey.txt.
 * Original movement, CPU AI, collision response, scoring, powerups, particles and pointer input retained.
 * Changes: balanced quick-round constants, finite overlap guard, bounded swept input,
 * corrected intercept time, returning serve, energy hook and stall recovery.
 */
// ── Audio via Web Audio API ──
const AudioCtx = window.AudioContext || window.webkitAudioContext;
let audioCtx;
var muted = false;
function ensureAudio() { if (!AudioCtx) return; if (!audioCtx) audioCtx = new AudioCtx(); if (audioCtx.state === "suspended") audioCtx.resume().catch(function(){}); }

function playTone(freq, dur, type, vol) {
  if (muted) return;
  ensureAudio();
  if (!audioCtx) return;
  const o = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  o.type = type || 'square';
  o.frequency.value = freq;
  g.gain.setValueAtTime(vol || 0.12, audioCtx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur);
  o.connect(g).connect(audioCtx.destination);
  o.start(); o.stop(audioCtx.currentTime + dur);
}

function sfxHit() { playTone(600, 0.08, 'triangle', 0.1); }
function sfxWall() { playTone(300, 0.06, 'sine', 0.06); }
function sfxGoal() {
  playTone(523, 0.15, 'square', 0.15);
  setTimeout(function(){ playTone(659, 0.15, 'square', 0.15); }, 100);
  setTimeout(function(){ playTone(784, 0.25, 'square', 0.15); }, 200);
}
function sfxWin() {
  [523,659,784,1047].forEach(function(f,i){ setTimeout(function(){ playTone(f, 0.2, 'square', 0.12); }, i*120); });
}
function sfxCountdown() { playTone(440, 0.15, 'sine', 0.1); }
function sfxGo() { playTone(880, 0.3, 'sine', 0.15); }

// ── Particles ──
var particles = [];
function spawnParticles(x, y, color, count) {
  for (var i = 0; i < (count || 12); i++) {
    var angle = Math.random() * Math.PI * 2;
    var speed = 2 + Math.random() * 5;
    particles.push({ x:x, y:y, vx: Math.cos(angle)*speed, vy: Math.sin(angle)*speed, life:1, color:color, r: 2+Math.random()*3 });
  }
}

function updateParticles() {
  for (var i = particles.length - 1; i >= 0; i--) {
    var p = particles[i];
    p.x += p.vx; p.y += p.vy;
    p.life -= 0.03;
    p.vx *= 0.96; p.vy *= 0.96;
    if (p.life <= 0) particles.splice(i, 1);
  }
}

function drawParticles() {
  for (var i = 0; i < particles.length; i++) {
    var p = particles[i];
    ctx.globalAlpha = p.life;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r * p.life, 0, Math.PI * 2);
    ctx.fillStyle = p.color;
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

// ── Canvas & Constants ──
var canvas = document.getElementById('rink');
var ctx = canvas.getContext('2d');
var W = canvas.width;
var H = canvas.height;
var WINNING_SCORE = 5;
var PADDLE_R = 41;
var PUCK_R = 17;
var GOAL_WIDTH = 224;
var GOAL_DEPTH = 8;
var PADDLE_SPEED = 7;
var PUCK_MAX_SPEED = 18;
var FRICTION = 0.9993;

var P1_COLOR = '#ed548c';
var P1_GLOW = '#ff6eaa';
var P2_COLOR = '#64b4a5';
var P2_GLOW = '#8fd8b8';
var PUCK_COLOR = '#f59e0b';
var PUCK_GLOW = '#fbbf24';
var RINK_COLOR_TOP = '#1a3a5c';
var RINK_COLOR_BOT = '#5c1a3a';

var AI_PRESETS = {
  easy:   { speed: 3.5, reaction: 0.05, predict: 0.5 },
  medium: { speed: 5.5, reaction: 0.08, predict: 0.8 },
  hard:   { speed: 7.5, reaction: 0.12, predict: 1.0 }
};

// ── State ──
var score1 = 0, score2 = 0;
var gameOver = false;
var goalCooldown = 0;
var aiMode = true;
var gameMode = 'quick-45';
var winningScore = 5;
var timerSeconds = 0;
var timerInterval = null;
var paused = true;
var userPaused = false;
var stuckFrames = 0;
var stuckRefX = W / 2, stuckRefY = H / 2;
var streak1 = 0, streak2 = 0;
var lastScorer = 0;
var p1Name = 'Player 1', p2Name = 'CPU';
var countdownTimer = null;

function isScoreMode() { return true; }

// ── Power-ups ──
var powerups = [];
var powerupsEnabled = true;
var powerupTimer = 0;
var lastToucher = 0;
var POWERUP_R = 22;
var POWERUP_TYPES = [
  { type: 'grow',   color: '#4ecd82', label: '+' },
  { type: 'shrink', color: '#f87171', label: '\u2013' },
  { type: 'fast',   color: '#fbbf24', label: 'ϟ' }
];

var keys = {};
window.addEventListener('keydown', function(e) {
  keys[e.key] = true;
  if (['ArrowUp','ArrowDown','ArrowLeft','ArrowRight',' '].indexOf(e.key) >= 0) e.preventDefault();
  if (e.key === ' ' && !e.repeat) togglePause();
});
window.addEventListener('keyup', function(e) { keys[e.key] = false; });

var paddle1 = { x: W / 2, y: H - 80, vx: 0, vy: 0, r: PADDLE_R, buff: 0, touch: null };
var paddle2 = { x: W / 2, y: 80, vx: 0, vy: 0, r: PADDLE_R, buff: 0, touch: null };
var puck = { x: W / 2, y: H / 2, vx: 0, vy: 0 };

var trail = [];
var MAX_TRAIL = 12;

// ── Screen shake ──
function triggerShake() {
  var el = document.getElementById('gameContainer');
  el.classList.remove('shake');
  void el.offsetWidth;
  el.classList.add('shake');
  setTimeout(function(){ el.classList.remove('shake'); }, 300);
}

// ── Countdown ──
function startCountdown(cb) {
  paused = true;
  if (countdownTimer) clearInterval(countdownTimer);
  var el = document.getElementById('countdown');
  el.style.display = 'flex';
  var count = 3;
  el.textContent = count;
  sfxCountdown();
  countdownTimer = setInterval(function() {
    count--;
    if (count > 0) {
      el.textContent = count;
      sfxCountdown();
    } else if (count === 0) {
      el.textContent = 'GO!';
      sfxGo();
    } else {
      clearInterval(countdownTimer);
      countdownTimer = null;
      el.style.display = 'none';
      paused = false;
      if (cb) cb();
    }
  }, 700);
}

// ── Timer ──
function startTimer(seconds) {
  timerSeconds = seconds;
  updateTimerDisplay();
  document.getElementById('timerDisplay').style.display = 'block';
  if (timerInterval) clearInterval(timerInterval);
  timerInterval = setInterval(function() {
    if (paused || gameOver) return;
    timerSeconds--;
    updateTimerDisplay();
    if (timerSeconds <= 0) {
      clearInterval(timerInterval);
      timerInterval = null;
      var winner = score1 > score2 ? 1 : score2 > score1 ? 2 : 0;
      endGame(winner);
    }
  }, 1000);
}

function updateTimerDisplay() {
  var el = document.getElementById('timerDisplay');
  var secs = Math.max(0, timerSeconds);
  var m = Math.floor(secs / 60);
  var s = secs % 60;
  el.textContent = m + ':' + (s < 10 ? '0' : '') + s;
  if (timerSeconds <= 30 && timerSeconds > 0) el.classList.add('urgent');
  else el.classList.remove('urgent');
}

function stopTimer() {
  if (timerInterval) { clearInterval(timerInterval); timerInterval = null; }
}

// ── Reset ──
function resetPuck(scoredOnTop) {
  puck.x = W / 2;
  puck.y = H / 2;
  puck.vx = (Math.random() - 0.5) * 4;
  puck.vy = scoredOnTop ? 6 : -6;
  trail.length = 0;
  stuckRefX = puck.x; stuckRefY = puck.y;
}

function resetPositions() {
  paddle1.x = W / 2; paddle1.y = H - 80; paddle1.vx = 0; paddle1.vy = 0;
  paddle2.x = W / 2; paddle2.y = 80; paddle2.vx = 0; paddle2.vy = 0;
  stuckFrames = 0;
  resetPuck(Math.random() > 0.5);
}

// ── Pause ──
function togglePause() {
  if (gameOver || countdownTimer) return;
  userPaused = !userPaused;
  paused = userPaused;
  var overlay = document.getElementById('pauseOverlay');
  var btn = document.getElementById('pauseBtn');
  if (userPaused) { overlay.style.display = 'flex'; btn.textContent = '▶ Resume'; }
  else { overlay.style.display = 'none'; btn.textContent = '⏸ Pause'; }
}

// ── Goal Flash ──
function showGoalFlash(playerNum) {
  var flash = document.getElementById('goalFlash');
  flash.textContent = 'GOAL!';
  flash.style.color = playerNum === 1 ? P1_COLOR : P2_COLOR;
  flash.classList.remove('show');
  void flash.offsetWidth;
  flash.classList.add('show');
}

// ── Streaks ──
function updateStreaks(scorer) {
  if (scorer === lastScorer) {
    if (scorer === 1) streak1++; else streak2++;
  } else {
    streak1 = scorer === 1 ? 1 : 0;
    streak2 = scorer === 2 ? 1 : 0;
  }
  lastScorer = scorer;

  var s1el = document.getElementById('streak1');
  var s2el = document.getElementById('streak2');
  if (streak1 >= 2) { s1el.textContent = '\uD83D\uDD25 ' + streak1 + 'x'; s1el.style.display = 'inline-block'; }
  else s1el.style.display = 'none';
  if (streak2 >= 2) { s2el.textContent = '\uD83D\uDD25 ' + streak2 + 'x'; s2el.style.display = 'inline-block'; }
  else s2el.style.display = 'none';
}

function clamp(val, min, max) { return Math.max(min, Math.min(max, val)); }

// ── Movement ──
function applyTouch(p, yMin, yMax) {
  var tx = clamp(p.touch.x, p.r, W - p.r);
  var ty = clamp(p.touch.y, yMin, yMax);
  p.vx = clamp(tx - p.x, -PADDLE_SPEED * 3, PADDLE_SPEED * 3);
  p.vy = clamp(ty - p.y, -PADDLE_SPEED * 3, PADDLE_SPEED * 3);
  p.x += p.vx;
  p.y += p.vy;
}

function movePaddle(p, up, down, left, right, yMin, yMax) {
  var ax = 0, ay = 0;
  if (keys[left]) ax = -PADDLE_SPEED;
  if (keys[right]) ax = PADDLE_SPEED;
  if (keys[up]) ay = -PADDLE_SPEED;
  if (keys[down]) ay = PADDLE_SPEED;
  p.vx = p.vx * 0.7 + ax * 0.3;
  p.vy = p.vy * 0.7 + ay * 0.3;
  p.x = clamp(p.x + p.vx, p.r, W - p.r);
  p.y = clamp(p.y + p.vy, yMin, yMax);
}

function moveAI(p, yMin, yMax) {
  var diffSel = document.getElementById('aiDifficulty');
  var diff = AI_PRESETS[diffSel ? diffSel.value : 'medium'] || AI_PRESETS.medium;
  var targetX = W / 2;
  var targetY = yMin + (yMax - yMin) * 0.4;

  if (puck.vy < 0) {
    var timeToReach = Math.max(0, (p.y - puck.y) / puck.vy);
    targetX = puck.x + puck.vx * timeToReach * diff.predict;
    targetX = clamp(targetX, PADDLE_R, W - PADDLE_R);
    targetY = clamp(puck.y + puck.vy * 8, yMin, yMax);
  } else if (puck.y < H / 2) {
    targetX = puck.x;
    targetY = puck.y + PUCK_R + PADDLE_R + 2;
  }

  targetX += Math.sin((typeof roundFrames === "number" ? roundFrames : 0) * .035) * (diff.error || 25);
  // Back away from cornered candy instead of pinning it against the rails.
  var cornerMargin = p.r + PUCK_R + 30;
  if ((p.cornerRetreat || 0) > 0 || (puck.y < cornerMargin && (puck.x < cornerMargin || puck.x > W-cornerMargin))) {
    if(p.cornerRetreat > 0)p.cornerRetreat--;
    targetX=W/2;targetY=Math.min(yMax,yMin+130);
  }
  var dx = targetX - p.x;
  var dy = targetY - p.y;
  p.vx += dx * diff.reaction;
  p.vy += dy * diff.reaction;
  p.vx *= 0.85;
  p.vy *= 0.85;

  var speed = Math.sqrt(p.vx * p.vx + p.vy * p.vy);
  if (speed > diff.speed) {
    p.vx = (p.vx / speed) * diff.speed;
    p.vy = (p.vy / speed) * diff.speed;
  }
  p.x = clamp(p.x + p.vx, p.r, W - p.r);
  p.y = clamp(p.y + p.vy, yMin, yMax);
}

// ── Collision ──
function circleCollision(a, ar, b, br) {
  var dx = b.x - a.x;
  var dy = b.y - a.y;
  var dist = Math.sqrt(dx * dx + dy * dy);
  return dist < ar + br ? { dx:dx, dy:dy, dist:dist } : null;
}

function resolvePaddlePuckCollision(paddle, paddleR, isP1) {
  var col = circleCollision(paddle, paddleR, puck, PUCK_R);
  if (!col) return;
  lastToucher = isP1 ? 1 : 2;
  var safeDist = Math.max(col.dist, 0.0001);
  var nx = col.dist > 0.0001 ? col.dx / safeDist : 0;
  var ny = col.dist > 0.0001 ? col.dy / safeDist : (isP1 ? -1 : 1);
  var overlap = (paddleR + PUCK_R) - col.dist;
  puck.x += nx * overlap;
  puck.y += ny * overlap;

  var relVx = puck.vx - paddle.vx;
  var relVy = puck.vy - paddle.vy;
  var relDot = relVx * nx + relVy * ny;

  if (relDot < 0) {
    puck.vx -= 2.0 * relDot * nx;
    puck.vy -= 2.0 * relDot * ny;
    puck.vx += paddle.vx * 0.5;
    puck.vy += paddle.vy * 0.5;
  }

  var speed = Math.sqrt(puck.vx * puck.vx + puck.vy * puck.vy);
  if (speed > PUCK_MAX_SPEED) {
    puck.vx = (puck.vx / speed) * PUCK_MAX_SPEED;
    puck.vy = (puck.vy / speed) * PUCK_MAX_SPEED;
  }

  if (relDot < 0) { var impactSpeed = Math.hypot(puck.vx, puck.vy); if (impactSpeed > .01 && impactSpeed < 9) { puck.vx *= 9/impactSpeed; puck.vy *= 9/impactSpeed; } sfxHit(); if (typeof onRallyHit === "function") onRallyHit(isP1); }
  spawnParticles(puck.x, puck.y, isP1 ? P1_COLOR : P2_COLOR, 8);
}

// ── Goals ──
function checkGoals() {
  var goalLeft = (W - GOAL_WIDTH) / 2;
  var goalRight = (W + GOAL_WIDTH) / 2;

  // Top goal — P1 scores
  if (puck.y - PUCK_R <= GOAL_DEPTH && puck.x > goalLeft && puck.x < goalRight) {
    score1++;
    document.getElementById('score1').textContent = score1;
    showGoalFlash(1);
    updateStreaks(1);
    sfxGoal();
    triggerShake();
    spawnParticles(puck.x, puck.y, P1_COLOR, 25);
    goalCooldown = 42;
    if (isScoreMode() && score1 >= winningScore) { endGame(1); }
    else { resetPositions(); }
    return true;
  }

  // Bottom goal — P2 scores
  if (puck.y + PUCK_R >= H - GOAL_DEPTH && puck.x > goalLeft && puck.x < goalRight) {
    score2++;
    document.getElementById('score2').textContent = score2;
    showGoalFlash(2);
    updateStreaks(2);
    sfxGoal();
    triggerShake();
    spawnParticles(puck.x, puck.y, P2_COLOR, 25);
    goalCooldown = 42;
    if (isScoreMode() && score2 >= winningScore) { endGame(2); }
    else { resetPositions(); }
    return true;
  }
  return false;
}

function endGame(winner) {
  gameOver = true;
  paused = true;
  stopTimer();
  if (winner > 0) sfxWin();
  saveMatch(score1, score2, winner);
  renderHistory();
  renderStats();
  document.getElementById('rematchBtn').style.display = 'inline-block';
}

// ── Power-ups ──
function spawnPowerup() {
  var t = POWERUP_TYPES[Math.floor(Math.random() * POWERUP_TYPES.length)];
  // Spawn in the central band, clear of the goals and side walls.
  var margin = POWERUP_R + 20;
  powerups.push({
    x: margin + Math.random() * (W - 2 * margin),
    y: H * 0.3 + Math.random() * (H * 0.4),
    type: t.type, color: t.color, label: t.label, pulse: 0, life: 600
  });
}

function applyPowerup(pu) {
  var mine = lastToucher === 1 ? paddle1 : lastToucher === 2 ? paddle2 : null;
  var opp = lastToucher === 1 ? paddle2 : lastToucher === 2 ? paddle1 : null;
  if (pu.type === 'grow' && mine) { mine.r = PADDLE_R * 1.5; mine.buff = 360; }
  else if (pu.type === 'shrink' && opp) { opp.r = PADDLE_R * 0.6; opp.buff = 360; }
  else if (pu.type === 'fast') {
    var sp = Math.sqrt(puck.vx * puck.vx + puck.vy * puck.vy) || 1;
    var boost = Math.min(sp * 1.5, PUCK_MAX_SPEED);
    puck.vx = (puck.vx / sp) * boost;
    puck.vy = (puck.vy / sp) * boost;
  }
  if (typeof announcePowerup === "function") announcePowerup(pu);
  spawnParticles(pu.x, pu.y, pu.color, 20);
  sfxGo();
}

function decayBuff(p) {
  if (p.buff > 0) { p.buff--; if (p.buff === 0) p.r = PADDLE_R; }
}

function updatePowerups() {
  if (powerupsEnabled) {
    powerupTimer++;
    if (powerupTimer > 300 && powerups.length < 2) {
      powerupTimer = 0;
      spawnPowerup();
    }
  }
  for (var i = powerups.length - 1; i >= 0; i--) {
    var pu = powerups[i];
    pu.pulse += 0.1;
    pu.life--;
    var dx = puck.x - pu.x, dy = puck.y - pu.y;
    if (dx * dx + dy * dy < (POWERUP_R + PUCK_R) * (POWERUP_R + PUCK_R)) {
      applyPowerup(pu);
      powerups.splice(i, 1);
    } else if (pu.life <= 0) {
      powerups.splice(i, 1);
    }
  }
}

// ── Update ──
function update() {
  if (gameOver || paused) return;
  if (goalCooldown > 0) { goalCooldown--; return; }

  if (paddle1.touch) applyTouch(paddle1, H / 2 + paddle1.r + PUCK_R * 1.5, H - paddle1.r);
  else movePaddle(paddle1, 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', H / 2 + paddle1.r + PUCK_R * 1.5, H - paddle1.r);
  if (aiMode) {
    moveAI(paddle2, paddle2.r, H / 2 - paddle2.r - PUCK_R * 1.5);
  } else if (paddle2.touch) {
    applyTouch(paddle2, paddle2.r, H / 2 - paddle2.r - PUCK_R * 1.5);
  } else {
    movePaddle(paddle2, 'w', 's', 'a', 'd', paddle2.r, H / 2 - paddle2.r - PUCK_R * 1.5);
  }

  decayBuff(paddle1);
  decayBuff(paddle2);

  puck.vx *= FRICTION;
  puck.vy *= FRICTION;
  puck.x += puck.vx;
  puck.y += puck.vy;

  var goalLeft = (W - GOAL_WIDTH) / 2;
  var goalRight = (W + GOAL_WIDTH) / 2;

  if (puck.x - PUCK_R < 0) { puck.x = PUCK_R; puck.vx = Math.abs(puck.vx); sfxWall(); }
  if (puck.x + PUCK_R > W) { puck.x = W - PUCK_R; puck.vx = -Math.abs(puck.vx); sfxWall(); }

  if (puck.y - PUCK_R < 0 && (puck.x < goalLeft || puck.x > goalRight)) {
    puck.y = PUCK_R; puck.vy = Math.abs(puck.vy); sfxWall();
  }
  if (puck.y + PUCK_R > H && (puck.x < goalLeft || puck.x > goalRight)) {
    puck.y = H - PUCK_R; puck.vy = -Math.abs(puck.vy); sfxWall();
  }

  resolvePaddlePuckCollision(paddle1, paddle1.r, true);
  resolvePaddlePuckCollision(paddle2, paddle2.r, false);

  // Resolve prolonged pinches geometrically, not only by reversing velocity.
  var movedDx=puck.x-stuckRefX,movedDy=puck.y-stuckRefY;
  var margin=PADDLE_R+PUCK_R+8;
  var wallPinned=puck.x<margin||puck.x>W-margin||puck.y<margin||puck.y>H-margin;
  if(movedDx*movedDx+movedDy*movedDy<48*48){stuckFrames++;}
  else {stuckFrames=0;stuckRefX=puck.x;stuckRefY=puck.y;}
  var insideGoal=puck.x>goalLeft&&puck.x<goalRight&&(puck.y-PUCK_R<=GOAL_DEPTH||puck.y+PUCK_R>=H-GOAL_DEPTH);
  if(!insideGoal&&stuckFrames>(wallPinned?36:72)){
    var safe=2*Math.max(paddle1.r,paddle2.r)+PUCK_R+18;
    if(puck.x<margin)puck.x=safe;else if(puck.x>W-margin)puck.x=W-safe;
    if(puck.y<margin)puck.y=safe;else if(puck.y>H-margin)puck.y=H-safe;
    if(!wallPinned){puck.y=clamp(puck.y+(lastToucher===1?-90:90),safe,H-safe);}
    var ex=W/2-puck.x,ey=H/2-puck.y,ed=Math.hypot(ex,ey)||1;
    puck.vx=ex/ed*9;puck.vy=ey/ed*9;
    if(ed<30){puck.vx=6;puck.vy=lastToucher===1?-7:7;}
    paddle2.cornerRetreat=45;stuckFrames=0;stuckRefX=puck.x;stuckRefY=puck.y;trail.length=0;
    spawnParticles(puck.x,puck.y,'#fbbf24',8);
  }

  var puckSpeed = Math.hypot(puck.vx, puck.vy);
  if (puckSpeed < 3.8) {
    var s = Math.max(puckSpeed, .01);
    if (puckSpeed < .01) { puck.vx = 1; puck.vy = 4; }
    else { puck.vx *= 3.8/s; puck.vy *= 3.8/s; }
  }
  trail.push({ x: puck.x, y: puck.y });
  if (trail.length > MAX_TRAIL) trail.shift();

  updatePowerups();
  updateParticles();
  checkGoals();
}

function drawPowerups() {
  for (var i = 0; i < powerups.length; i++) {
    var pu = powerups[i];
    var scale = 1 + Math.sin(pu.pulse) * 0.12;
    var fade = pu.life < 90 ? (pu.life / 90) : 1;
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.shadowColor = pu.color;
    ctx.shadowBlur=0;if(typeof drawSoftGlow==='function')drawSoftGlow(pu.x,pu.y,POWERUP_R,pu.color);
    ctx.beginPath();
    ctx.arc(pu.x, pu.y, POWERUP_R * scale, 0, Math.PI * 2);
    ctx.fillStyle = pu.color;
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.beginPath();
    ctx.arc(pu.x, pu.y, POWERUP_R * scale, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 24px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(pu.label, pu.x, pu.y + 1);
    ctx.restore();
  }
  ctx.textBaseline = 'alphabetic';
  ctx.globalAlpha = 1;
}

function drawPuck() {
  for (var i = 0; i < trail.length; i++) {
    var alpha = (i / trail.length) * 0.35;
    var r = PUCK_R * (0.4 + 0.6 * (i / trail.length));
    ctx.beginPath();
    ctx.arc(trail[i].x, trail[i].y, r, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(245,158,11,' + alpha + ')';
    ctx.fill();
  }
  ctx.save();
  ctx.shadowColor = PUCK_GLOW;
  ctx.shadowBlur=0;if(typeof drawSoftGlow==='function')drawSoftGlow(puck.x,puck.y,PUCK_R,PUCK_GLOW);
  ctx.beginPath();
  ctx.arc(puck.x, puck.y, PUCK_R, 0, Math.PI * 2);
  ctx.fillStyle = PUCK_COLOR;
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = 'rgba(255,255,255,0.4)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(puck.x - 8, puck.y); ctx.lineTo(puck.x + 8, puck.y);
  ctx.moveTo(puck.x, puck.y - 8); ctx.lineTo(puck.x, puck.y + 8);
  ctx.stroke();
  ctx.restore();
}

// ── Touch / pointer controls ──
function canvasPos(e) {
  var rect = canvas.getBoundingClientRect();
  return {
    x: (e.clientX - rect.left) * (W / rect.width),
    y: (e.clientY - rect.top) * (H / rect.height)
  };
}
var pointerMap = {};
canvas.addEventListener('pointerdown', function(e) {
  ensureAudio();
  var pos = canvasPos(e);
  var target = pos.y > H / 2 ? paddle1 : (aiMode ? null : paddle2);
  if (!target || Object.values(pointerMap).indexOf(target) >= 0) return;
  pointerMap[e.pointerId] = target;
  target.touch = pos;
  if (canvas.setPointerCapture) { try { canvas.setPointerCapture(e.pointerId); } catch (err) {} }
  e.preventDefault();
});
canvas.addEventListener('pointermove', function(e) {
  var target = pointerMap[e.pointerId];
  if (!target) return;
  target.touch = canvasPos(e);
  e.preventDefault();
});
function endPointer(e) {
  var target = pointerMap[e.pointerId];
  if (target) { target.touch = null; delete pointerMap[e.pointerId]; }
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('lostpointercapture', endPointer);

