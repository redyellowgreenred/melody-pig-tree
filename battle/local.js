/* Same-device two-player adapter; uses the upstream engine's two-pointer and WASD controls. */
'use strict';
var localVersus=false,localP2Energy=0,localP2Armed=false,localP2Hits=0,localP2Smashes=0,localP2HitLock=0;
function syncLocalEnergy(){
  var button=$('localSmashBtn');button.hidden=!localVersus;
  button.disabled=!localVersus||phase!=='playing'||paused||gameOver||localP2Energy<100||localP2Armed;
  button.classList.toggle('ready',localP2Energy>=100&&!localP2Armed);button.classList.toggle('armed',localP2Armed);
  $('energyFill2').style.width=localP2Energy+'%';$('energyText2').textContent=localP2Armed?'下一拍，重击！':localP2Energy>=100?'点我！下一拍更猛':'回击蓄能 '+localP2Energy+'%';
  canvas.dataset.mode=localVersus?'local':(typeof netRole!=='undefined'&&netRole!=='solo'?'online':'solo');
}
function localRoundReset(){localP2Energy=localP2Hits=localP2Smashes=localP2HitLock=0;localP2Armed=false;syncLocalEnergy();}
function startLocalRound(){
  if(typeof leaveNetwork==='function')leaveNetwork();
  localVersus=true;startNewGame();aiMode=false;
  document.querySelector('.app').classList.add('local-versus');
  $('selfLabel').textContent='1P';$('opponentLabel').textContent='2P';
  document.querySelector('.top-label').textContent='2P 球门';document.querySelector('.bottom-label').textContent='1P 球门';
  $('smashTitle').textContent='1P 重击 · X';$('smashBtn').setAttribute('aria-label','玩家1蓄能重击');
  $('controlHint').textContent='1P 方向键 / X · 2P WASD / F';$('statusHint').textContent='面对面坐好，分别拖动各自半场！';
  canvas.setAttribute('aria-label','双人同屏球场：两人各拖动自己半场的角色；玩家1方向键和X重击，玩家2WASD和F重击');
  $('chooseBtn').textContent='返回选模式';syncLocalEnergy();
}
function leaveLocalMode(){
  localVersus=false;localRoundReset();aiMode=true;
  document.querySelector('.app').classList.remove('local-versus');
  $('selfLabel').textContent='你';$('opponentLabel').textContent='电脑';$('smashTitle').textContent='✦ 重击';$('smashBtn').setAttribute('aria-label','蓄能重击');
  $('controlHint').textContent='拖动移动 · 电脑方向键 · X 重击';$('chooseBtn').textContent='换个角色 / 难度';
  document.querySelector('.top-label').textContent='对方球门';document.querySelector('.bottom-label').textContent='守住这里！';
  canvas.setAttribute('aria-label','在下半场拖动角色，将糖果击入上方球门；电脑用方向键移动，X重击');
}
function onLocalRallyHit(){
  if(!localVersus)return false;if(localP2HitLock>0)return true;
  localP2HitLock=12;localP2Hits++;
  if(localP2Armed){var dx=W/2+(paddle1.x<W/2?76:-76)-puck.x,dy=H-puck.y,len=Math.hypot(dx,dy)||1;puck.vx=dx/len*PUCK_MAX_SPEED;puck.vy=dy/len*PUCK_MAX_SPEED;localP2Armed=false;localP2Smashes++;spawnParticles(puck.x,puck.y,'#78baa4',28);showNotice('2P '+p2Name+'重击！');}
  else localP2Energy=Math.min(100,localP2Energy+25);
  syncLocalEnergy();return true;
}
function armLocalSmash(){if(!localVersus||phase!=='playing'||paused||gameOver||localP2Energy<100||localP2Armed)return;localP2Energy=0;localP2Armed=true;syncLocalEnergy();showNotice('2P 重击就绪！');sfxGo();}
function localModeStep(){if(localVersus&&localP2HitLock>0)localP2HitLock--;}
function localRoundFinished(winner){
  $('resultTitle').textContent=winner===0?'平分糖果，再来！':(winner===1?p1Name:p2Name)+'赢啦！';
  $('resultSubtitle').textContent=winner===0?'这次不分高下，下局再决胜负':(winner===1?'1P 下半场':'2P 上半场')+'拿下本局糖果王';
  $('resultDetail').textContent='1P 回击 '+matchHits+' · 重击 '+smashCount+' 次；2P 回击 '+localP2Hits+' · 重击 '+localP2Smashes+' 次';
  var record;try{record=JSON.parse(safeGet('melodyPigBattle.local.v1')||'{}');}catch(e){record={};}if(!record||typeof record!=='object'||Array.isArray(record))record={};
  record.games=(Number(record.games)||0)+1;record.p1=(Number(record.p1)||0)+(winner===1?1:0);record.p2=(Number(record.p2)||0)+(winner===2?1:0);
  safeSet('melodyPigBattle.local.v1',JSON.stringify(record));$('resultRecord').textContent='同屏累计 '+record.games+' 局 · 1P 赢 '+record.p1+' 局 / 2P 赢 '+record.p2+' 局';
}
$('localBtn').addEventListener('click',startLocalRound);$('localSmashBtn').addEventListener('click',armLocalSmash);
window.addEventListener('keydown',function(e){if(e.key.toLowerCase()==='f'&&!e.repeat)armLocalSmash();});
syncLocalEnergy();
