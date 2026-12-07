/* Character presentation and 45-second round adapter for the MIT AirHockey engine. */
'use strict';
var $ = function(id) { return document.getElementById(id); };
var selection = 'melody', phase = 'ready', energy = 0, smashArmed = false;
var matchHits = 0, smashCount = 0, hitLock = 0, roundFrames = 0, countFrames = 0;
var celebration = 0, noticeFrames = 0, accumulator = 0, lastFrameTime = 0;
var difficulty = 'medium', previousSecond = -1, serveDirection = 1;
var renderDirty=true,lastDrawAt=0,lastDrawPhase='',rinkCache=null,rinkCacheKey='',glowCache={};
var playerImages = {melody: new Image(), pig: new Image()};
playerImages.melody.src = '../characters/melody.webp';
playerImages.pig.src = '../characters/pig.webp';
Object.values(playerImages).forEach(function(image){image.decoding='async';image.onload=function(){renderDirty=true;};});
var matchOpponent = 'pig';
var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
AI_PRESETS = {
  easy: {speed:4.1, reaction:.045, predict:.4,error:90},
  medium: {speed:6.5, reaction:.075, predict:.7,error:45},
  hard: {speed:8.6, reaction:.10, predict:.92,error:18}
};

function safeGet(key) {try {return localStorage.getItem(key);}catch(e){return null;}}
function safeSet(key,value) {try {localStorage.setItem(key,value);}catch(e){}}
function readRecords() {try {var r=JSON.parse(safeGet('melodyPigBattle.v1')||'{}');return {games:Math.max(0,Number(r.games)||0),wins:Math.max(0,Number(r.wins)||0),streak:Math.max(0,Number(r.streak)||0),best:Math.max(0,Number(r.best)||0)};}catch(e){return {games:0,wins:0,streak:0,best:0};}}
function characterName(character) {return character === 'melody' ? '美乐蒂' : '小猪';}
function syncCharacters() {
  renderDirty=true;
  matchOpponent = selection === 'melody' ? 'pig' : 'melody';
  p1Name = characterName(selection); p2Name = characterName(matchOpponent);
  $('avatar1').src = playerImages[selection].src; $('avatar2').src = playerImages[matchOpponent].src;
  $('nameDisplay1').textContent = p1Name; $('nameDisplay2').textContent = p2Name;
}
document.querySelectorAll('[data-character]').forEach(function(btn){btn.addEventListener('click',function(){selection=btn.dataset.character;document.querySelectorAll('[data-character]').forEach(function(b){b.classList.toggle('chosen',b===btn);b.setAttribute('aria-pressed',b===btn?'true':'false');});syncCharacters();});});
document.querySelectorAll('[data-difficulty]').forEach(function(btn){btn.addEventListener('click',function(){difficulty=btn.dataset.difficulty;$('aiDifficulty').value=difficulty;document.querySelectorAll('[data-difficulty]').forEach(function(b){b.classList.toggle('chosen',b===btn);b.setAttribute('aria-pressed',b===btn?'true':'false');});});});

function syncEnergy() {
  var usable = phase === 'playing' && !paused && !gameOver;
  $('energyFill').style.width = energy+'%';
  $('smashBtn').disabled = !usable || energy<100 || smashArmed;
  $('smashBtn').classList.toggle('ready',energy>=100&&!smashArmed);
  $('smashBtn').classList.toggle('armed',smashArmed);
  $('energyText').textContent = smashArmed?'下一拍，重击！':energy>=100?'点我！下一拍更猛':'回击蓄能 '+energy+'%';
  if(typeof syncLocalEnergy==='function')syncLocalEnergy();
}
function onRallyHit(isP1) {
  if (!isP1) {if(typeof onLocalRallyHit==='function'&&onLocalRallyHit())return;if(typeof onRemoteRallyHit==='function')onRemoteRallyHit();return;}
  if (hitLock>0) return;
  hitLock = 12; matchHits++;
  if (smashArmed) {
    var targetX = W/2+(paddle2.x<W/2 ? 76 : -76);
    var dx=targetX-puck.x,dy=-puck.y, length=Math.hypot(dx,dy)||1;
    puck.vx=dx/length*PUCK_MAX_SPEED;puck.vy=dy/length*PUCK_MAX_SPEED;
    smashArmed=false;smashCount++;
    spawnParticles(puck.x,puck.y,'#ef6ea0',28);showNotice('✦ 甜蜜重击！');
  } else {energy=Math.min(100,energy+25);}
  $('statusHint').textContent = energy>=100?'重击攒满了，找准机会！':matchHits>2?'试试打斜线，反弹偷家！':'接得漂亮！继续追着糖果打';
  syncEnergy();
}
function armSmash() {if(phase!=='playing'||paused||energy<100||smashArmed)return;energy=0;smashArmed=true;syncEnergy();showNotice('重击就绪，下一次回击生效');sfxGo();}
$('smashBtn').addEventListener('click',armSmash);
window.addEventListener('keydown',function(e){if(e.key.toLowerCase()==='x'&&!e.repeat)armSmash();});
function showNotice(text){$('powerNotice').textContent=text;$('powerNotice').classList.add('visible');noticeFrames=100;}
function announcePowerup(pu){var owner=lastToucher===1?'你':'对手';showNotice(pu.type==='grow'?owner+'获得大大拍！':pu.type==='shrink'?'缩小对方，机会来了！':'糖果加速！');}

// Fixed-step round clock shares the same 60Hz simulation as physics; pauses consume no time.
function startTimer() {}
function stopTimer() {if(timerInterval){clearInterval(timerInterval);timerInterval=null;}}
function updateTimerDisplay(){var second=Math.ceil(Math.max(0,45-roundFrames/60));timerSeconds=second;if(second!==previousSecond){$('timerDisplay').textContent=String(second).padStart(2,'0');$('timerDisplay').classList.toggle('urgent',second<=10&&phase==='playing');previousSecond=second;}canvas.dataset.seconds=String(second);}
function startCountdown(){phase='countdown';paused=true;countFrames=105;$('countdown').hidden=false;$('countdown').textContent='准备';syncEnergy();}
function resetPuck(scoredOnTop){puck.x=W/2;puck.y=H/2;puck.vx=(Math.random()-.5)*4;puck.vy=scoredOnTop?6:-6;trail.length=0;stuckRefX=puck.x;stuckRefY=puck.y;}
function resetPositions(){paddle1.x=W/2;paddle1.y=H-140;paddle1.vx=0;paddle1.vy=0;paddle1.touch=null;paddle2.x=W/2;paddle2.y=140;paddle2.vx=0;paddle2.vy=0;paddle2.touch=null;stuckFrames=0;paddle2.cornerRetreat=0;resetPuck(serveDirection>0);}
function startNewGame(){
  if(typeof localRoundReset==='function')localRoundReset();
  ensureAudio();syncCharacters();stopTimer();gameOver=false;score1=score2=0;streak1=streak2=lastScorer=0;
  $('score1').textContent=$('score2').textContent='0';$('streak1').style.display=$('streak2').style.display='none';
  energy=0;smashArmed=false;matchHits=smashCount=hitLock=roundFrames=0;previousSecond=-1;serveDirection=1;goalCooldown=0;
  powerups=[];particles=[];trail=[];powerupTimer=180;lastToucher=0;keys={};pointerMap={};
  paddle1.r=paddle2.r=PADDLE_R;paddle1.buff=paddle2.buff=0;userPaused=false;
  $('startScreen').hidden=true;$('resultScreen').hidden=true;$('pauseOverlay').hidden=true;
  $('pauseBtn').textContent='Ⅱ';$('pauseBtn').setAttribute('aria-label','暂停游戏');
  $('statusHint').textContent='拖动下半场，去接第一颗糖果！';
  resetPositions();updateTimerDisplay();startCountdown();canvas.focus({preventScroll:true});
}
function showGoalFlash(who){
  var el=$('goalFlash');el.textContent=typeof localVersus!=='undefined'&&localVersus?(who===1?p1Name:p2Name)+'得分！':who===1?'漂亮！＋1':'被偷家啦！';el.style.color=who===1?P1_COLOR:'#4e9d8c';
  el.classList.remove('show');void el.offsetWidth;el.classList.add('show');celebration=45;
  serveDirection=who===1?1:-1;
}
function togglePause(){
  if(typeof networkPause==='function'&&networkPause())return;
  if(phase==='countdown'){phase='paused-countdown';paused=true;userPaused=true;}
  else if(phase==='paused-countdown'){phase='countdown';paused=true;userPaused=false;}
  else if(phase==='playing'){phase='paused';paused=true;userPaused=true;}
  else if(phase==='paused'){phase='playing';paused=false;userPaused=false;}
  else return;
  var isPaused=phase==='paused'||phase==='paused-countdown';
  $('pauseOverlay').hidden=!isPaused;$('pauseBtn').textContent=isPaused?'▶':'Ⅱ';$('pauseBtn').setAttribute('aria-label',isPaused?'继续游戏':'暂停游戏');
  if(isPaused){keys={};paddle1.touch=paddle2.touch=null;pointerMap={};}
  syncEnergy();
}
function returnToMenu(){paused=true;phase='ready';gameOver=false;$('resultScreen').hidden=true;$('pauseOverlay').hidden=true;$('countdown').hidden=true;$('startScreen').hidden=false;$('pauseBtn').textContent='Ⅱ';$('pauseBtn').setAttribute('aria-label','暂停游戏');keys={};paddle1.touch=paddle2.touch=null;pointerMap={};if(typeof leaveLocalMode==='function')leaveLocalMode();syncEnergy();renderRecord();}
function endGame(winner){
  if(gameOver)return;gameOver=true;paused=true;phase='finished';paddle1.touch=paddle2.touch=null;keys={};pointerMap={};
  $('resultTitle').textContent=winner===1?'漂亮，拿下！':winner===2?'小失误，再来！':'势均力敌！';
  $('resultSubtitle').textContent=winner===1?p1Name+'是这局的糖果王！':winner===2?p2Name+'这次略胜一筹':'糖果也分不出高下啦';
  $('resultScore').textContent=score1+' : '+score2;$('resultBadge').textContent=winner===1?'♛':winner===2?'♡':'✦';
  $('resultDetail').textContent='回击 '+matchHits+' 次 · 重击 '+smashCount+' 次 · '+(difficulty==='hard'?'暴走':difficulty==='easy'?'软萌':'挑战')+'对手';
  if(typeof localVersus!=='undefined'&&localVersus)localRoundFinished(winner);
  else {var records=readRecords();records.games++;if(winner===1){records.wins++;records.streak++;records.best=Math.max(records.best,records.streak);}else records.streak=0;
  safeSet('melodyPigBattle.v1',JSON.stringify(records));$('resultRecord').textContent='累计赢 '+records.wins+' 局 · 最佳连胜 '+records.best;}
  $('resultScreen').hidden=false;$('timerDisplay').classList.remove('urgent');syncEnergy();
  if(typeof networkRoundEnded==='function')networkRoundEnded(winner);
  if(winner===1)sfxWin();else sfxGoal();
  $('rematchBtn').focus({preventScroll:true});
}
function renderRecord(){var r=readRecords();$('recordLine').textContent=r.games?'赢了 '+r.wins+' / '+r.games+' 局 · 最佳连胜 '+r.best:'不用登录，输赢都只记在你的手机里';}
function primaryGameAction(){if(typeof localVersus!=='undefined'&&localVersus){startLocalRound();return;}if(typeof networkPrimaryAction==='function'&&networkPrimaryAction())return;startNewGame();}
function menuGameAction(){if(typeof leaveNetwork==='function')leaveNetwork();returnToMenu();}
$('startBtn').addEventListener('click',primaryGameAction);$('rematchBtn').addEventListener('click',primaryGameAction);$('pauseBtn').addEventListener('click',togglePause);$('resumeBtn').addEventListener('click',togglePause);$('restartBtn').addEventListener('click',menuGameAction);$('chooseBtn').addEventListener('click',menuGameAction);
muted=safeGet('melodyPigBattle.muted')==='1';
function updateMuteUI(){$('muteBtn').textContent=muted?'♩':'♪';$('muteBtn').setAttribute('aria-label',muted?'打开声音':'关闭声音');$('muteBtn').setAttribute('aria-pressed',String(muted));}
$('muteBtn').addEventListener('click',function(){muted=!muted;safeSet('melodyPigBattle.muted',muted?'1':'0');updateMuteUI();if(!muted){ensureAudio();sfxHit();}});
document.addEventListener('visibilitychange',function(){if(document.hidden&&(phase==='playing'||phase==='countdown')){if(typeof networkVisibility==='function'&&networkVisibility()){}else togglePause();}lastFrameTime=0;accumulator=0;});
window.addEventListener('blur',function(){keys={};paddle1.touch=paddle2.touch=null;pointerMap={};});

function roundRect(x,y,w,h,r){ctx.beginPath();ctx.roundRect(x,y,w,h,r);}
function drawHeart(x,y,size,color){ctx.save();ctx.translate(x,y);ctx.scale(size/20,size/20);ctx.beginPath();ctx.moveTo(0,6);ctx.bezierCurveTo(-22,-7,-7,-18,0,-8);ctx.bezierCurveTo(7,-18,22,-7,0,6);ctx.fillStyle=color;ctx.fill();ctx.restore();}
function paintRink(){
  var bg=ctx.createLinearGradient(0,0,0,H);bg.addColorStop(0,'#daf0e9');bg.addColorStop(.49,'#f8fbf6');bg.addColorStop(.51,'#fff9fc');bg.addColorStop(1,'#fbddeb');ctx.fillStyle=bg;ctx.fillRect(0,0,W,H);
  ctx.lineWidth=2;ctx.strokeStyle='#ffffffb0';
  for(var x=40;x<W;x+=56){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,H);ctx.stroke();}
  for(var y=20;y<H;y+=56){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(W,y);ctx.stroke();}
  ctx.lineWidth=3;ctx.setLineDash([11,13]);ctx.strokeStyle='#d5b9c9';ctx.beginPath();ctx.moveTo(0,H/2);ctx.lineTo(W,H/2);ctx.stroke();ctx.setLineDash([]);
  ctx.strokeStyle='#dabccc80';ctx.lineWidth=3;ctx.beginPath();ctx.arc(W/2,H/2,90,0,Math.PI*2);ctx.stroke();drawHeart(W/2,H/2+6,24,'#dfbacb');
  [0,H].forEach(function(y,i){ctx.strokeStyle=i?'#eab3cc':'#92caba';ctx.lineWidth=3;ctx.beginPath();ctx.arc(W/2,y,126,i?Math.PI:0,i?Math.PI*2:Math.PI);ctx.stroke();ctx.fillStyle=i?'#ed78a9':'#79bfac';roundRect((W-GOAL_WIDTH)/2,y===0?-12:H-13,GOAL_WIDTH,25,10);ctx.fill();});
  ctx.strokeStyle='#e6b6cd';ctx.lineWidth=9;roundRect(5,5,W-10,H-10,33);ctx.stroke();
  var isLocal=typeof localVersus!=='undefined'&&localVersus;
  ctx.font='800 18px "Microsoft YaHei",sans-serif';ctx.textAlign='center';ctx.fillStyle='#93b8aa80';ctx.fillText(isLocal?'2P 的半场':'对手半场',W/2,H*.22);ctx.fillStyle='#da9fbb80';ctx.fillText(isLocal?'1P 的半场':'你的半场',W/2,H*.78);

}

function drawRink(){
  var key=canvas.width+'x'+canvas.height+(typeof localVersus!=='undefined'&&localVersus?'local':'solo');
  if(!rinkCache||key!==rinkCacheKey){
    rinkCache=document.createElement('canvas');rinkCache.width=canvas.width;rinkCache.height=canvas.height;
    var previous=ctx;ctx=rinkCache.getContext('2d');ctx.setTransform(canvas.width/W,0,0,canvas.height/H,0,0);
    try{paintRink();}finally{ctx=previous;}rinkCacheKey=key;
  }
  ctx.drawImage(rinkCache,0,0,W,H);
  var isLocal=typeof localVersus!=='undefined'&&localVersus;
  if(phase==='playing'&&roundFrames<240){ctx.fillStyle='#b4829b';ctx.font='700 18px "Microsoft YaHei",sans-serif';ctx.fillText(isLocal?'两人分别拖动自己的半场':'在这里拖动角色',W/2,H*.67);}
}
function drawSoftGlow(x,y,r,color){
  var sprite=glowCache[color];
  if(!sprite){sprite=document.createElement('canvas');sprite.width=sprite.height=96;var c=sprite.getContext('2d'),g=c.createRadialGradient(48,48,0,48,48,48);g.addColorStop(0,color+'88');g.addColorStop(.45,color+'35');g.addColorStop(1,color+'00');c.fillStyle=g;c.fillRect(0,0,96,96);glowCache[color]=sprite;}
  var size=r*4;ctx.drawImage(sprite,x-size/2,y-size/2,size,size);
}

function drawPaddle(p,isPlayer){
  var color=isPlayer?P1_COLOR:P2_COLOR,img=playerImages[isPlayer?selection:matchOpponent];
  ctx.save();ctx.fillStyle=isPlayer?'#f3a2c55c':'#93d3b966';ctx.beginPath();ctx.ellipse(p.x,p.y+8,p.r*1.05,p.r*.6,0,0,Math.PI*2);ctx.fill();
  var charged=isPlayer?smashArmed:(typeof localVersus!=='undefined'&&localVersus&&localP2Armed);
  ctx.lineWidth=charged?6:3;ctx.strokeStyle=charged?'#e9ae2c':color;ctx.fillStyle='#ffffff90';ctx.beginPath();ctx.arc(p.x,p.y,p.r,0,Math.PI*2);ctx.fill();ctx.stroke();
  if(charged){drawSoftGlow(p.x,p.y,p.r,'#eea53f');ctx.shadowBlur=0;ctx.strokeStyle='#ffdf74';ctx.beginPath();ctx.arc(p.x,p.y,p.r+7,0,Math.PI*2);ctx.stroke();ctx.shadowBlur=0;}
  var ratio=img.naturalWidth/Math.max(1,img.naturalHeight),h=p.r*(ratio>.9?1.7:2.5),w=h*ratio;
  if(img.complete&&img.naturalWidth){if(!isPlayer&&typeof localVersus!=='undefined'&&localVersus){ctx.translate(p.x,p.y);ctx.rotate(Math.PI);ctx.drawImage(img,-w/2,-h*.68,w,h);}else ctx.drawImage(img,p.x-w/2,p.y-h*.68,w,h);}
  ctx.restore();
}
function draw(){drawRink();drawPowerups();drawPuck();drawPaddle(paddle2,false);drawPaddle(paddle1,true);drawParticles();}
var upstreamUpdate=update;
function step(){
  if(typeof networkStep==='function'&&networkStep())return;
  if(noticeFrames>0&&--noticeFrames===0)$('powerNotice').classList.remove('visible');
  if(phase==='countdown'){
    countFrames--;var label=countFrames>60?'准备':countFrames>20?'3 · 2 · 1':'开战！';if($('countdown').textContent!==label)$('countdown').textContent=label;
    if(countFrames<=0){phase='playing';paused=false;$('countdown').hidden=true;syncEnergy();sfxGo();}return;
  }
  if(phase!=='playing'||paused||gameOver)return;
  roundFrames++;if(hitLock>0)hitLock--;if(celebration>0)celebration--;
  if(typeof localModeStep==='function')localModeStep();
  upstreamUpdate();updateTimerDisplay();
  if(!gameOver&&roundFrames>=45*60)endGame(score1>score2?1:score2>score1?2:0);
  canvas.dataset.phase=phase;canvas.dataset.hits=String(matchHits);canvas.dataset.energy=String(energy);
}
function gameLoop(timestamp){
  if(document.hidden){lastFrameTime=0;accumulator=0;requestAnimationFrame(gameLoop);return;}
  if(!lastFrameTime)lastFrameTime=timestamp;
  accumulator+=Math.min(.1,Math.max(0,(timestamp-lastFrameTime)/1000));lastFrameTime=timestamp;
  while(accumulator>=1/60){step();accumulator-=1/60;}
  if(lastDrawPhase!==phase){renderDirty=true;lastDrawPhase=phase;}
  if(renderDirty||(phase==='playing'&&timestamp-lastDrawAt>=1000/60-.2)){draw();renderDirty=false;lastDrawAt=timestamp;}
  requestAnimationFrame(gameLoop);
}
// Improve canvas rendering on phones without changing logical physics coordinates.
function resizeCanvas(){var app=document.querySelector('.app'),style=getComputedStyle(app),rows=style.gridTemplateRows.split(' '),availableHeight=parseFloat(rows[2]),availableWidth=app.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight);if(availableHeight>0){var width=Math.min(availableWidth,(availableHeight-8)*W/H+8);$('gameContainer').style.width=width+'px';$('gameContainer').style.height=((width-8)*H/W+8)+'px';}var bounds=canvas.getBoundingClientRect(),mobile=window.matchMedia('(max-width:900px), (pointer:coarse)').matches,dpr=Math.min(window.devicePixelRatio||1,mobile?1.5:2,Math.sqrt(900000/Math.max(1,bounds.width*bounds.height)));renderDirty=true;canvas.width=Math.round(bounds.width*dpr);canvas.height=Math.round(bounds.height*dpr);ctx.setTransform(canvas.width/W,0,0,canvas.height/H,0,0);}
window.addEventListener('resize',resizeCanvas);
syncCharacters();updateMuteUI();renderRecord();resetPositions();syncEnergy();resizeCanvas();requestAnimationFrame(gameLoop);
if('serviceWorker' in navigator && location.protocol==='https:')navigator.serviceWorker.register('sw.js').catch(function(){});
