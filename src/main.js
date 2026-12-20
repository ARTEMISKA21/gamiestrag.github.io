import Phaser from 'phaser';
import { auth, db, ref, set, get, update, onValue, push, remove, serverTimestamp, signInAnonymously, onAuthStateChanged } from './firebase.js';
import './style.css';

const $ = s => document.querySelector(s);
const state = {
  user:null, room:null, roomCode:null, isOnline:false, selected:null, mode:'select',
  wood:180, stone:100, food:140, gold:90, territory:1, buildings:[], troops:[],
  events:['Вы основали поселение «Новый Рассвет».','Разведчики обнаружили нейтральные земли на востоке.'],
  tick:0, camera:{x:0,y:0,zoom:1}, mapSeed:23
};
const costs={Дом:{wood:50},Ферма:{wood:40},Казармы:{wood:80,stone:40},Завод:{wood:120,stone:100},Укрепление:{wood:60,stone:80}};
const defs={Дом:'🏠',Ферма:'🌾',Казармы:'⚔️',Завод:'⚙️',Укрепление:'🛡️'};
function log(msg){state.events.unshift(new Date().toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'})+' · '+msg);state.events=state.events.slice(0,8);renderEvents();}
function renderEvents(){const el=$('#events');if(el)el.innerHTML=state.events.map(x=>`<div class="event">${x}</div>`).join('');}
function updateHUD(){
  for(const k of ['wood','stone','food','gold'])$('#'+k).textContent=Math.floor(state[k]).toLocaleString('ru-RU');
  $('#territory').textContent=state.territory;$('#buildingCount').textContent=state.buildings.length;$('#troopCount').textContent=state.troops.length;
}
function saveLocal(){localStorage.setItem('gamiestrag-save',JSON.stringify({wood:state.wood,stone:state.stone,food:state.food,gold:state.gold,territory:state.territory,buildings:state.buildings,troops:state.troops}));log('Игра сохранена на этом устройстве.');}
function loadLocal(){try{const s=JSON.parse(localStorage.getItem('gamiestrag-save'));if(s)Object.assign(state,s);}catch{}}
class World extends Phaser.Scene{
  constructor(){super('world');}
  create(){
    this.g=this.add.graphics();this.drawWorld();
    this.input.on('pointerdown',p=>{if(p.rightButtonDown()){state.selected=null;$('#selection').textContent='Ничего не выбрано';return;}const w=p.positionToCamera(this.cameras.main);if(state.mode==='build'){this.place(Math.round(w.x/64),Math.round(w.y/64));}else this.selectAt(w.x,w.y);});
    this.input.on('pointermove',p=>{if(p.isDown&&p.middleButtonDown()){this.cameras.main.scrollX-=p.velocity.x/this.cameras.main.zoom;this.cameras.main.scrollY-=p.velocity.y/this.cameras.main.zoom;}});
    this.input.on('wheel',(p,go,dx,dy)=>{this.cameras.main.setZoom(Phaser.Math.Clamp(this.cameras.main.zoom-dy*.001,.65,1.8));});
    this.input.keyboard.on('keydown-ESC',()=>{state.mode='select';$('#modeLabel').textContent='Выбор объектов';});
    this.paintEntities();
    this.time.addEvent({delay:5000,loop:true,callback:()=>{state.tick++;state.food=Math.max(0,state.food-1);state.gold+=1;state.buildings.forEach(b=>{if(b.type==='Ферма')state.food+=4;if(b.type==='Дом')state.gold+=1;});updateHUD();if(state.room)publish();}});
  }
  drawWorld(){
    const g=this.g;g.clear();g.fillStyle(0x243b2b,1);g.fillRect(-1800,-1400,3600,2800);
    // terrain tiles
    for(let y=-20;y<24;y++)for(let x=-28;x<30;x++){
      const n=(x*17+y*31+state.mapSeed)%29;
      const col=n<4?0x34563a:n<8?0x526b3c:n<10?0x7c7650:0x304b35;
      g.fillStyle(col,1);g.fillRoundedRect(x*64,y*64,62,62,5);
      if(n<4){g.fillStyle(0x1d3326,1);g.fillCircle(x*64+25,y*64+26,12);g.fillCircle(x*64+38,y*64+36,10);}
      if(n===10||n===11){g.fillStyle(0x718078,1);g.fillTriangle(x*64+10,y*64+50,x*64+31,y*64+8,x*64+54,y*64+50);}
      if(n===15){g.lineStyle(5,0x537b8c,.9);g.beginPath();g.moveTo(x*64,y*64+18);g.lineTo(x*64+64,y*64+48);g.strokePath();}
      g.lineStyle(1,0x9aa57c,.08);g.strokeRect(x*64,y*64,64,64);
    }
    // road
    g.lineStyle(7,0xb49b6a,.8);g.beginPath();g.moveTo(-1200,480);g.lineTo(-600,350);g.lineTo(0,420);g.lineTo(650,120);g.lineTo(1250,180);g.strokePath();
    // lake
    g.fillStyle(0x315e70,.95);g.fillEllipse(680,-520,520,250);g.lineStyle(4,0x7aa3a3,.5);g.strokeEllipse(680,-520,520,250);
    // player border
    g.lineStyle(4,0xd7b66c,.7);g.strokeCircle(0,0,350);
    g.fillStyle(0xd7b66c,.08);g.fillCircle(0,0,350);
  }
  paintEntities(){
    this.entities=this.add.container(0,0);
    const home=this.add.text(-35,-65,'🏰',{fontSize:'54px'}).setOrigin(.5);this.entities.add(home);
    const label=this.add.text(0,-105,'НОВЫЙ РАССВЕТ',{fontSize:'13px',color:'#f5dfaa',fontStyle:'bold'}).setOrigin(.5);this.entities.add(label);
    this.refresh();
  }
  refresh(){if(!this.entities)return;this.entities.removeBetween(2);state.buildings.forEach((b,i)=>{const t=this.add.text(b.x*64,b.y*64,defs[b.type]||'🏚️',{fontSize:'34px'}).setOrigin(.5);this.entities.add(t);});state.troops.forEach(t=>{const a=this.add.text(t.x*64,t.y*64,'⚔️',{fontSize:'30px'}).setOrigin(.5);this.entities.add(a);});}
  place(x,y){
    const type=state.buildType,c=costs[type];if(!c)return;
    if(state.buildings.some(b=>b.x===x&&b.y===y)||Math.abs(x)+Math.abs(y)<2){log('Здесь нельзя строить.');return;}
    if(Object.entries(c).some(([k,v])=>state[k]<v)){log('Недостаточно ресурсов для строительства.');return;}
    Object.entries(c).forEach(([k,v])=>state[k]-=v);
    state.buildings.push({type,x,y,level:1});this.refresh();updateHUD();log(`Построено: ${type}.`);
    if(state.room)publish();
  }
  selectAt(x,y){const b=state.buildings.find(b=>Math.hypot(b.x*64-x,b.y*64-y)<35);if(b){state.selected=b;$('#selection').textContent=`${b.type} · уровень ${b.level}`;return;}if(Math.hypot(x,y)<100){$('#selection').textContent='Главное поселение · ваша столица';return;}$('#selection').textContent='Участок дикой местности';}
}
let game;
function startGame(){if(game)return;game=new Phaser.Game({type:Phaser.AUTO,parent:'game',backgroundColor:'#243b2b',width:1200,height:760,scale:{mode:Phaser.Scale.RESIZE,autoCenter:Phaser.Scale.CENTER_BOTH},scene:[World],input:{mouse:{ preventDefaultWheel:true }}});}
function renderShell(){
$('#app').innerHTML=`
<header class="topbar"><div class="brand"><div class="crest">G</div><div><b>GAMIESTRAG</b><small>ВОЙНА ЗА НОВЫЕ ЗЕМЛИ</small></div></div>
<div class="resources"><div class="res"><span>🪵</span><b id="wood">180</b><small>Дерево</small></div><div class="res"><span>🪨</span><b id="stone">100</b><small>Камень</small></div><div class="res"><span>🌾</span><b id="food">140</b><small>Еда</small></div><div class="res"><span>🪙</span><b id="gold">90</b><small>Золото</small></div></div>
<div class="top-actions"><span class="online-dot"></span><span id="connection">Локальная игра</span><button class="ghost" id="saveBtn">Сохранить</button></div></header>
<main class="layout"><aside class="left panel"><div class="panel-title">КОМАНДОВАНИЕ</div>
<div class="profile"><div class="avatar">👑</div><div><b id="playerName">Командир</b><small>Основатель государства</small></div></div>
<div class="room-box"><label>СЕТЕВАЯ КОМНАТА</label><div class="room-actions"><input id="roomCode" placeholder="Код комнаты" maxlength="8"><button id="joinBtn">Войти</button></div><button class="wide gold-btn" id="createBtn">＋ Создать комнату</button><div id="roomStatus">Можно играть одному или создать комнату.</div><div id="players"></div></div>
<div class="section-head">СТРОИТЕЛЬСТВО <span>⌄</span></div><div class="build-list">${Object.entries(costs).map(([n,c])=>`<button class="build" data-build="${n}"><span class="build-icon">${defs[n]}</span><span><b>${n}</b><small>${Object.entries(c).map(([k,v])=>({wood:'🪵',stone:'🪨'}[k]+' '+v).replace('undefined','')).join(' · ')}</small></span><i>＋</i></button>`).join('')}</div>
<div class="section-head">АРМИЯ</div><button class="wide troop-btn" id="recruit">⚔ Нанять пехоту <small> · 30 🪙 · 20 🌾</small></button><button class="wide troop-btn" id="explore">⌖ Отправить разведчиков</button>
<div class="hint">Подсказка: выберите постройку, затем нажмите на свободную клетку карты. Колесо мыши — масштаб, ПКМ — отмена.</div></aside>
<section class="center"><div class="map-toolbar"><div><b>КАРТА МИРА</b><small id="modeLabel">Выбор объектов</small></div><div class="map-tools"><button id="zoomOut">−</button><button id="zoomIn">＋</button><button id="homeView">◎</button></div></div><div id="game"></div><div class="map-footer"><span>◈ Территория государства</span><span>◉ Нейтральные земли</span><span>⌖ Неизведанная область</span></div></section>
<aside class="right panel"><div class="panel-title">СВОДКА ГОСУДАРСТВА</div><div class="stats"><div><small>ТЕРРИТОРИИ</small><b id="territory">1</b></div><div><small>ПОСТРОЙКИ</small><b id="buildingCount">0</b></div><div><small>ОТРЯДЫ</small><b id="troopCount">0</b></div></div><div class="section-head">ВЫБРАННЫЙ ОБЪЕКТ</div><div class="selection" id="selection">Ничего не выбрано</div><div class="section-head">СОБЫТИЯ</div><div id="events"></div><div class="section-head">ЦЕЛИ КОМАНДИРА</div><div class="goal"><span>01</span><div><b>Развить поселение</b><small>Постройте 3 здания</small></div></div><div class="goal"><span>02</span><div><b>Укрепить границы</b><small>Постройте укрепление</small></div></div><div class="goal"><span>03</span><div><b>Исследовать мир</b><small>Откройте новые земли</small></div></div></aside></main>
<footer>GAMIESTRAG <span>Бета-версия · Экономика работает в реальном времени</span><span>v0.1.0</span></footer>`;
}
renderShell();loadLocal();updateHUD();renderEvents();startGame();
$('#saveBtn').onclick=saveLocal;
document.querySelectorAll('[data-build]').forEach(btn=>btn.onclick=()=>{state.mode='build';state.buildType=btn.dataset.build;$('#modeLabel').textContent='Размещение: '+state.buildType+' · нажмите на карту';log('Выбрано строительство: '+state.buildType);});
$('#recruit').onclick=()=>{if(state.gold<30||state.food<20){log('Не хватает золота или еды.');return;}state.gold-=30;state.food-=20;state.troops.push({x:2+state.troops.length,y:2,type:'Пехота',hp:100});game.scene.scenes[0].refresh();updateHUD();log('Отряд пехоты готов к приказам.');};
$('#explore').onclick=()=>{state.territory++;state.wood+=20;state.stone+=10;updateHUD();log('Разведчики открыли новый сектор! +20 дерева, +10 камня.');if(state.room)publish();};
$('#zoomIn').onclick=()=>{const c=game.scene.scenes[0].cameras.main;c.setZoom(Math.min(1.8,c.zoom+.15));};
$('#zoomOut').onclick=()=>{const c=game.scene.scenes[0].cameras.main;c.setZoom(Math.max(.65,c.zoom-.15));};
$('#homeView').onclick=()=>{const c=game.scene.scenes[0].cameras.main;c.centerOn(0,0);c.setZoom(1);};
async function ensureUser(){if(!auth||!db){$('#connection').textContent='Firebase не подключён';return;}try{if(!auth.currentUser)await signInAnonymously(auth);onAuthStateChanged(auth,u=>{state.user=u;if(u){state.isOnline=true;$('#connection').textContent='Сервер подключён';$('#playerName').textContent='Командир '+u.uid.slice(0,5);}});}catch(e){$('#connection').textContent='Офлайн · '+e.code;console.warn(e);}}
function code(){return Math.random().toString(36).slice(2,8).toUpperCase();}
async function createRoom(){if(!state.user){log('Сначала дождитесь подключения к Firebase.');return;}const c=code();state.roomCode=c;state.room=c;const player={name:'Командир '+state.user.uid.slice(0,5),joined:Date.now()};await set(ref(db,'rooms/'+c),{createdAt:serverTimestamp(),host:state.user.uid,players:{[state.user.uid]:player},game:snapshot()});listenRoom(c);$('#roomStatus').textContent='Код приглашения: '+c;$('#roomStatus').className='room-code';$('#roomCode').value=c;log('Комната '+c+' создана. Пригласите друзей по коду.');}
async function joinRoom(){if(!state.user){log('Нет подключения к серверу.');return;}const c=$('#roomCode').value.trim().toUpperCase();if(!c){log('Введите код комнаты.');return;}const r=ref(db,'rooms/'+c);const s=await get(r);if(!s.exists()){log('Комната не найдена.');return;}state.room=state.roomCode=c;await update(ref(db,`rooms/${c}/players`),{[state.user.uid]:{name:'Командир '+state.user.uid.slice(0,5),joined:Date.now()}});listenRoom(c);$('#roomStatus').textContent='Вы в комнате '+c;log('Вы присоединились к комнате '+c+'.');}
function snapshot(){return {wood:state.wood,stone:state.stone,food:state.food,gold:state.gold,territory:state.territory,buildings:state.buildings,troops:state.troops,updatedAt:Date.now()};}
let publishing=false;
async function publish(){if(!state.room||!state.user||publishing)return;publishing=true;try{await update(ref(db,'rooms/'+state.room+'/game'),snapshot());}catch(e){log('Ошибка синхронизации: '+e.message);}finally{publishing=false;}}
function listenRoom(c){onValue(ref(db,'rooms/'+c),s=>{if(!s.exists())return;const d=s.val();if(d.game&&d.game.updatedAt>(state.lastRemoteUpdate||0)){state.lastRemoteUpdate=d.game.updatedAt;Object.assign(state,d.game);updateHUD();if(game?.scene?.scenes?.[0])game.scene.scenes[0].refresh();}const p=d.players||{};$('#players').innerHTML='<small>В комнате: '+Object.values(p).map(x=>x.name).join(', ')+'</small>';});}
$('#createBtn').onclick=createRoom;$('#joinBtn').onclick=joinRoom;ensureUser();
window.addEventListener('beforeunload',()=>{if(state.room&&state.user)remove(ref(db,`rooms/${state.room}/players/${state.user.uid}`));});
setInterval(()=>{if(state.buildings.length||state.troops.length){state.gold=Math.max(0,state.gold-.2);updateHUD();}},5000);
