/* PeerJS 1.5.5 (MIT) room adapter. The host alone simulates physics and validates inputs. */
'use strict';
var netRole='solo',netPeer=null,netConn=null,netRoom='',netGeneration=0,netTimeout=null,netPulse=null;
var netLastSeen=0,netSequence=0,netRound=0,guestLastSeq=-1,guestRound=-1,guestTick=0;
var remoteEnergy=0,remoteArmed=false,remoteHits=0,remoteSmashes=0,remoteHitLock=0;
var guestBallTarget=null,guestReady=false,peerBusy=false,lastSnapshotScore='';
var ROOM_PREFIX='melodypig-v1-';
function netText(text){$('netStatus').textContent=text;}
function netSend(message){if(netConn&&netConn.open){try{if(netConn.dataChannel&&netConn.dataChannel.bufferedAmount>131072&&message.kind==='state')return;netConn.send(message);}catch(e){}}}
function clearNetwork(){
  netGeneration++;clearTimeout(netTimeout);clearInterval(netPulse);netTimeout=netPulse=null;
  var conn=netConn,peer=netPeer;netConn=netPeer=null;netRole='solo';netRoom='';peerBusy=false;guestReady=false;guestBallTarget=null;
  if(conn){try{conn.close();}catch(e){}}if(peer){try{peer.destroy();}catch(e){}}
  aiMode=true;$('opponentLabel').textContent='电脑';$('connectionBadge').hidden=true;
}
function leaveNetwork(){clearNetwork();$('onlineScreen').hidden=true;$('roomInfo').hidden=true;$('roomActions').hidden=false;}
function onlineMenu(){leaveNetwork();returnToMenu();phase='lobby';$('startScreen').hidden=true;$('onlineScreen').hidden=false;netText('创建房间，再把房间码发给朋友。');$('launchRoomBtn').disabled=true;$('roomCodeInput').value='';}
function networkFailure(message){clearNetwork();returnToMenu();phase='lobby';$('startScreen').hidden=true;$('onlineScreen').hidden=false;$('roomInfo').hidden=true;$('roomActions').hidden=false;netText(message);}
function newRoomCode(){var a=new Uint8Array(6);crypto.getRandomValues(a);return Array.from(a,function(x){return 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[x%32];}).join('');}
function validCode(value){var text=value.trim();try{if(text.includes('://'))text=new URL(text).searchParams.get('room')||'';}catch(e){return '';}text=text.toUpperCase();return /^[A-HJ-NP-Z2-9]{6}$/.test(text)?text:'';}
function peerOptions(){return {debug:0,config:{iceServers:[{urls:'stun:stun.cloudflare.com:3478'},{urls:'stun:stun.l.google.com:19302'}]}};}
function handlePeerError(error,generation){
  if(generation!==netGeneration)return;
  if(netConn&&netConn.open&&error.type==='network')return;
  var text=error.type==='peer-unavailable'?'没有找到这个房间，请确认房主仍打开页面，房间码没有输错。':error.type==='unavailable-id'?'房间码撞车了，请重新创建一个。':error.type==='webrtc'?'直连没有成功。试着切换 Wi-Fi / 手机网络后重试。':'连接失败，请检查网络后重试。';
  networkFailure(text);
}
function attachConnection(conn,generation){
  netConn=conn;
  conn.on('open',function(){if(generation!==netGeneration)return;netLastSeen=Date.now();if(netRole==='guest')netSend({kind:'hello',version:1});else netSend({kind:'welcome',version:1,character:selection,room:netRoom});});
  conn.on('data',function(message){if(generation!==netGeneration||!message||typeof message!=='object')return;netLastSeen=Date.now();receiveNetwork(message);});
  conn.on('close',function(){if(generation===netGeneration)networkFailure('对手已离开房间。这局已暂停，可以重新创建或加入房间。');});
  conn.on('error',function(){if(generation===netGeneration)networkFailure('对战连接中断了，请重新进入房间。');});
}
function startHeartbeat(generation){
  netPulse=setInterval(function(){if(generation!==netGeneration)return;if(netConn&&netConn.open){netSend({kind:'ping'});if(Date.now()-netLastSeen>12000){networkFailure('对手暂时掉线了，请重新连接房间。');return;}if(netRole==='host'&&guestReady)sendSnapshot();}},100);
}
var peerLibraryLoading=false;
function requirePeerLibrary(action){
  if(typeof Peer==='function')return true;
  if(peerLibraryLoading)return false;
  peerLibraryLoading=true;var generation=netGeneration;
  $('createRoomBtn').disabled=$('joinRoomBtn').disabled=true;netText('正在加载联机组件…');
  var script=document.createElement('script');script.src='vendor/peerjs.min.js';script.async=true;
  script.onload=function(){peerLibraryLoading=false;$('createRoomBtn').disabled=$('joinRoomBtn').disabled=false;if(generation===netGeneration&&phase==='lobby'&&!$('onlineScreen').hidden)action();};
  script.onerror=function(){peerLibraryLoading=false;$('createRoomBtn').disabled=$('joinRoomBtn').disabled=false;netText('联机组件下载失败，请检查网络后重试。');script.remove();};
  document.head.appendChild(script);return false;
}

function createRoom(){
  if(!requirePeerLibrary(createRoom))return;
  clearNetwork();netRole='host';netRoom=newRoomCode();phase='lobby';paused=true;var generation=netGeneration;
  $('roomActions').hidden=true;$('roomInfo').hidden=false;$('roomCodeDisplay').textContent='连接中';$('roomPlayers').textContent='正在创建房间…';$('launchRoomBtn').disabled=true;
  netText('正在连接，请稍等…');
  netPeer=new Peer(ROOM_PREFIX+netRoom,peerOptions());
  netTimeout=setTimeout(function(){if(generation===netGeneration)networkFailure('房间服务连接超时，请检查网络后重试。');},18000);
  netPeer.on('open',function(){if(generation!==netGeneration)return;clearTimeout(netTimeout);$('roomCodeDisplay').textContent=netRoom;netText('把房间码或邀请链接发给朋友。');$('roomPlayers').textContent='你是'+characterName(selection)+'，等待'+characterName(selection==='melody'?'pig':'melody')+'加入…';startHeartbeat(generation);});
  netPeer.on('connection',function(conn){
    if(generation!==netGeneration){conn.close();return;}
    if(peerBusy){conn.on('open',function(){conn.send({kind:'busy'});setTimeout(function(){conn.close();},300);});return;}
    peerBusy=true;attachConnection(conn,generation);
  });
  netPeer.on('error',function(error){handlePeerError(error,generation);});
}
function joinRoom(){
  var code=validCode($('roomCodeInput').value);if(!code){netText('请输入正确的 6 位房间码，也可以粘贴朋友的邀请链接。');return;}
  if(!requirePeerLibrary(joinRoom))return;
  clearNetwork();netRole='guest';netRoom=code;phase='lobby';paused=true;var generation=netGeneration;
  netText('正在加入房间 '+code+'…');$('roomActions').hidden=true;$('roomInfo').hidden=false;$('roomCodeDisplay').textContent=code;$('roomPlayers').textContent='正在寻找朋友…';$('launchRoomBtn').disabled=true;$('launchRoomBtn').textContent='等待房主开战';
  netPeer=new Peer(peerOptions());
  netTimeout=setTimeout(function(){if(generation===netGeneration)networkFailure('直连超时。确认房主仍在等待，或换一个网络重试。');},22000);
  netPeer.on('open',function(){if(generation!==netGeneration)return;attachConnection(netPeer.connect(ROOM_PREFIX+code,{reliable:true,serialization:'json',metadata:{game:'melodypig',version:1}}),generation);startHeartbeat(generation);});
  netPeer.on('error',function(error){handlePeerError(error,generation);});
}
function receiveNetwork(message){
  if(message.kind==='ping')return;
  if(message.kind==='busy'){networkFailure('房间里已经有两个人啦，请让朋友新开一个房间。');return;}
  if(netRole==='host'){
    if(message.kind==='hello'&&message.version===1){guestReady=true;netText('朋友到齐，可以开战啦！');$('roomPlayers').textContent=characterName(selection)+' 对战 '+characterName(selection==='melody'?'pig':'melody');$('launchRoomBtn').disabled=false;$('launchRoomBtn').textContent='双方已连接，开始对战';netSend({kind:'welcome',version:1,character:selection,room:netRoom});}
    if(message.kind==='input'&&phase==='playing'&&!paused&&Number.isFinite(message.x)&&Number.isFinite(message.y))paddle2.touch={x:clamp(W-message.x,PADDLE_R,W-PADDLE_R),y:clamp(H-message.y,PADDLE_R,H/2-PADDLE_R)};
    if(message.kind==='smash'&&phase==='playing'&&!paused&&remoteEnergy>=100&&!remoteArmed){remoteEnergy=0;remoteArmed=true;}
    if(message.kind==='pause'&&(phase==='playing'||phase==='paused'||phase==='countdown'||phase==='paused-countdown')){togglePause();sendSnapshot();}
    if(message.kind==='away'&&(phase==='playing'||phase==='countdown')){togglePause();showNotice('朋友暂时离开，已暂停');sendSnapshot();}
    if(message.kind==='rematch'&&phase==='finished')showNotice('朋友想再战一局，点「再战一局」开始');
    return;
  }
  if(netRole==='guest'&&message.kind==='welcome'&&message.version===1){
    clearTimeout(netTimeout);guestReady=true;selection=message.character==='melody'?'pig':'melody';syncCharacters();$('opponentLabel').textContent='好友';netText('已连接！你是'+p1Name+'，等待房主开始。');$('roomPlayers').textContent=p1Name+' 对战 '+p2Name;$('launchRoomBtn').disabled=true;$('launchRoomBtn').textContent='等待房主开战';
  }
  if(netRole==='guest'&&message.kind==='state'&&guestReady)applySnapshot(message);
}
function onlineStart(){if(netRole!=='host'||!guestReady||!netConn||!netConn.open)return;remoteEnergy=remoteHits=remoteSmashes=remoteHitLock=0;remoteArmed=false;netRound++;startNewGame();aiMode=false;$('onlineScreen').hidden=true;$('opponentLabel').textContent='好友';$('connectionBadge').hidden=false;$('connectionBadge').textContent='好友联机 · '+netRoom;sendSnapshot();}
function networkPrimaryAction(){if(netRole==='host'&&guestReady){onlineStart();return true;}if(netRole==='guest'){netSend({kind:'rematch'});showNotice('已邀请再来一局，等房主开始');return true;}return false;}
function networkPause(){if(netRole==='guest'&&guestReady){netSend({kind:'pause'});return true;}return false;}
function networkVisibility(){if(netRole==='guest'&&guestReady){netSend({kind:'away'});return true;}return false;}
function networkRoundEnded(){if(netRole==='host')sendSnapshot();}
function onRemoteRallyHit(){
  if(netRole!=='host'||!guestReady||remoteHitLock>0)return;remoteHitLock=12;remoteHits++;
  if(remoteArmed){var dx=W/2+(paddle1.x<W/2?76:-76)-puck.x,dy=H-puck.y,len=Math.hypot(dx,dy)||1;puck.vx=dx/len*PUCK_MAX_SPEED;puck.vy=dy/len*PUCK_MAX_SPEED;remoteArmed=false;remoteSmashes++;spawnParticles(puck.x,puck.y,'#78baa4',28);showNotice('对手使出了重击！');}else remoteEnergy=Math.min(100,remoteEnergy+25);
}
function paddleData(p){return {x:p.x,y:p.y,r:p.r,vx:p.vx,vy:p.vy,buff:p.buff};}
function sendSnapshot(){if(netRole!=='host'||!guestReady)return;netSend({kind:'state',seq:++netSequence,round:netRound,phase:phase,seconds:timerSeconds,frames:roundFrames,count:$('countdown').textContent,p1:paddleData(paddle1),p2:paddleData(paddle2),puck:{x:puck.x,y:puck.y,vx:puck.vx,vy:puck.vy},scores:[score1,score2],energy:remoteEnergy,armed:remoteArmed,hits:remoteHits,smashes:remoteSmashes,powerups:powerups.map(function(p){return {x:p.x,y:p.y,type:p.type,color:p.color,label:p.label,pulse:p.pulse,life:p.life};}),trail:trail.slice(-8)});}
function mirrorPaddle(target,source){target.x=W-source.x;target.y=H-source.y;target.r=source.r;target.vx=-source.vx;target.vy=-source.vy;target.buff=source.buff;}
function validSnapshot(s){return Number.isFinite(s.seq)&&s.p1&&s.p2&&s.puck&&[s.p1.x,s.p1.y,s.p1.r,s.p2.x,s.p2.y,s.p2.r,s.puck.x,s.puck.y,s.frames,s.energy].every(Number.isFinite)&&Array.isArray(s.scores)&&s.scores.length===2&&s.scores.every(Number.isFinite)&&s.frames>=0&&s.frames<=4000;}
function applySnapshot(s){
  if(!validSnapshot(s)||s.seq<=guestLastSeq)return;guestLastSeq=s.seq;if(s.phase==='lobby'||s.phase==='ready')return;
  var fresh=s.round!==guestRound;if(fresh){guestRound=s.round;gameOver=false;matchHits=smashCount=0;keys={};paddle1.touch=null;pointerMap={};$('onlineScreen').hidden=true;$('startScreen').hidden=true;$('resultScreen').hidden=true;guestBallTarget=null;}
  var scoreKey=s.scores.join(':');var scored=scoreKey!==lastSnapshotScore;
  mirrorPaddle(paddle2,s.p1);if(!paddle1.touch||scored||fresh)mirrorPaddle(paddle1,s.p2);else paddle1.r=s.p2.r;
  guestBallTarget={x:W-s.puck.x,y:H-s.puck.y};if(fresh||scored||s.phase!=='playing'){puck.x=guestBallTarget.x;puck.y=guestBallTarget.y;}
  puck.vx=-s.puck.vx;puck.vy=-s.puck.vy;trail=Array.isArray(s.trail)?s.trail.slice(0,12).map(function(p){return {x:W-p.x,y:H-p.y};}):[];
  powerups=Array.isArray(s.powerups)?s.powerups.slice(0,2).map(function(p){return Object.assign({},p,{x:W-p.x,y:H-p.y});}):[];
  if(scored&&!fresh){if(s.scores[1]>score1)showGoalFlash(1);else if(s.scores[0]>score2)showGoalFlash(2);}lastSnapshotScore=scoreKey;
  score1=s.scores[1];score2=s.scores[0];$('score1').textContent=score1;$('score2').textContent=score2;
  roundFrames=s.frames;previousSecond=-1;timerSeconds=s.seconds;energy=clamp(s.energy,0,100);smashArmed=!!s.armed;matchHits=s.hits;smashCount=s.smashes;
  if(s.phase==='finished'){if(!gameOver)endGame(score1>score2?1:score2>score1?2:0);}
  else {phase=s.phase;gameOver=false;paused=phase!=='playing';$('countdown').hidden=phase!=='countdown';$('countdown').textContent=String(s.count).slice(0,20);$('pauseOverlay').hidden=phase!=='paused'&&phase!=='paused-countdown';}
  var isPaused=phase==='paused'||phase==='paused-countdown';$('pauseBtn').textContent=isPaused?'▶':'Ⅱ';$('pauseBtn').setAttribute('aria-label',isPaused?'继续游戏':'暂停游戏');
  if(phase==='playing')$('statusHint').textContent=energy>=100?'重击就绪，找机会给朋友一拍！':'拖动下半场，和朋友抢糖果！';
  $('connectionBadge').hidden=false;$('connectionBadge').textContent='好友联机 · '+netRoom;$('opponentLabel').textContent='好友';updateTimerDisplay();syncEnergy();
  canvas.dataset.phase=phase;canvas.dataset.hits=String(matchHits);canvas.dataset.energy=String(energy);
}
function networkStep(){
  if(netRole==='host'){if(remoteHitLock>0)remoteHitLock--;return false;}
  if(netRole!=='guest')return false;
  if(phase==='playing'&&!paused){
    if(paddle1.touch)applyTouch(paddle1,H/2+paddle1.r,H-paddle1.r);else movePaddle(paddle1,'ArrowUp','ArrowDown','ArrowLeft','ArrowRight',H/2+paddle1.r,H-paddle1.r);
    if(guestBallTarget){puck.x+=(guestBallTarget.x-puck.x)*.55;puck.y+=(guestBallTarget.y-puck.y)*.55;}
    if(++guestTick%3===0)netSend({kind:'input',x:paddle1.x,y:paddle1.y});
  }
  return true;
}
// Guest-side smash queues the host action; all authoritative energy checks occur there.
var soloArmSmash=armSmash;
armSmash=function(){if(netRole==='guest'){if(phase==='playing'&&!paused&&energy>=100&&!smashArmed){netSend({kind:'smash'});showNotice('重击已送出，下一拍发力！');}return;}soloArmSmash();};
// The original button listener captured the old function: replace it with a network-aware call.
$('smashBtn').removeEventListener('click',soloArmSmash);$('smashBtn').addEventListener('click',function(){armSmash();});
$('onlineBtn').addEventListener('click',onlineMenu);$('createRoomBtn').addEventListener('click',createRoom);$('joinRoomBtn').addEventListener('click',joinRoom);$('launchRoomBtn').addEventListener('click',onlineStart);$('leaveRoomBtn').addEventListener('click',function(){leaveNetwork();returnToMenu();});
$('roomCodeInput').addEventListener('keydown',function(e){if(e.key==='Enter')joinRoom();e.stopPropagation();});
$('copyRoomBtn').addEventListener('click',async function(){var invite=new URL(location.href);invite.search='';invite.searchParams.set('room',netRoom);try{await navigator.clipboard.writeText(invite.href);netText('邀请链接已复制，发给朋友吧。');}catch(e){netText('房间码是 '+netRoom+'，把它发给朋友即可。');}});
var invitedRoom=validCode(new URL(location.href).searchParams.get('room')||'');if(invitedRoom){onlineMenu();$('roomCodeInput').value=invitedRoom;netText('朋友邀请你加入房间 '+invitedRoom+'，点击「加入」就好。');}
