import Phaser from "phaser";
import { ref, set, onValue, update, onDisconnect, serverTimestamp } from "firebase/database";
import { auth, db, ready } from "./firebase.js";
import "./style.css";

const $ = (id) => document.getElementById(id);
const costs = {
  house:{wood:50,stone:0}, farm:{wood:40,stone:0},
  barracks:{wood:80,stone:40}, factory:{wood:120,stone:100}, fort:{wood:60,stone:80}
};
const labels = {house:"Дом",farm:"Ферма",barracks:"Казармы",factory:"Завод",fort:"Укрепление"};
let state = {resources:{wood:200,stone:150,food:120,gold:100},buildings:[],units:[],territory:1};
let selectedBuild = "house", selectedUnit = null, playerId = null, roomId = "world-1";
let game, scene, roomRef, unsubscribe = null, lastRemoteUpdate = 0;
const log = (msg) => { const p=document.createElement("p");p.textContent=msg;$("log").prepend(p); };
const updateUI = () => {
  for (const k of ["wood","stone","food","gold"]) $(k).textContent=Math.floor(state.resources[k]||0);
  $("buildingCount").textContent=state.buildings.length;
  $("unitCount").textContent=state.units.length;
  $("population").textContent=state.units.length;
  $("territory").textContent=`${state.territory} сектор`;
  if(scene) scene.renderWorld();
};
function serialize(){return {...state,updatedAt:Date.now(),updatedBy:playerId};}
async function publish(){
  if(!roomRef || !playerId) return;
  await update(roomRef,{game:serialize()});
}
function joinRoom(){
  const next = $("roomInput").value.trim().toLowerCase().replace(/[^a-z0-9_-]/g,"").slice(0,24);
  if(!next) return;
  if(unsubscribe) unsubscribe();
  roomId=next; roomRef=ref(db,`rooms/${roomId}`);
  unsubscribe=onValue(roomRef,snap=>{
    const data=snap.val();
    if(data?.game && data.game.updatedBy!==playerId && (data.game.updatedAt||0)>lastRemoteUpdate){
      lastRemoteUpdate=data.game.updatedAt||0;
      state={...state,...data.game,resources:{...state.resources,...data.game.resources}};
      if(scene) scene.renderWorld(); updateUI();
    }
    const players=data?.players?Object.keys(data.players).length:0;
    $("connection").textContent=`Комната ${roomId} · игроков: ${players}`;
  },err=>{$("connection").textContent="Ошибка Firebase";log(err.message);});
  const playerRef=ref(db,`rooms/${roomId}/players/${playerId}`);
  set(playerRef,{name:"Игрок",joinedAt:serverTimestamp()});
  onDisconnect(playerRef).remove();
  log(`Подключение к комнате ${roomId}`);
}
class WorldScene extends Phaser.Scene{
  constructor(){super("world");this.worldLayer=null;this.dragStart=null;}
  create(){
    scene=this;this.cameras.main.setBounds(0,0,1800,1200);this.physics.world.setBounds(0,0,1800,1200);
    this.worldLayer=this.add.container(0,0);this.drawTerrain();
    this.input.on("pointerdown",p=>{
      if(p.rightButtonDown()){selectedUnit=null;return;}
      const pos=p.positionToCamera(this.cameras.main);
      if(selectedUnit!==null){const u=state.units.find(x=>x.id===selectedUnit);if(u){u.x=pos.x;u.y=pos.y;publish();this.renderWorld();}selectedUnit=null;return;}
      if(selectedBuild){this.placeBuilding(pos.x,pos.y);return;}
      const hit=state.units.find(u=>Math.hypot(u.x-pos.x,u.y-pos.y)<22);if(hit){selectedUnit=hit.id;this.renderWorld();}
    });
    this.input.mouse.disableContextMenu();
    this.input.on("pointermove",p=>{if(p.isDown && p.middleButtonDown()){this.cameras.main.scrollX-=p.velocity.x/this.cameras.main.zoom;this.cameras.main.scrollY-=p.velocity.y/this.cameras.main.zoom;}});
    this.input.on("wheel",(p,objs,dx,dy)=>{this.cameras.main.setZoom(Phaser.Math.Clamp(this.cameras.main.zoom-dy*.001,.55,1.8));});
    this.renderWorld();
  }
  drawTerrain(){
    const g=this.add.graphics();g.fillStyle(0x244d3b);g.fillRect(0,0,1800,1200);
    // checker-like terrain patches
    for(let i=0;i<100;i++){const x=(i*173)%1800,y=(i*97)%1200;g.fillStyle(i%3===0?0x315a3e:0x2a543e,.55);g.fillEllipse(x,y,120+(i%4)*20,65+(i%3)*15);}
    // river
    g.lineStyle(48,0x327b9b,.95);g.beginPath();g.moveTo(0,330);g.lineTo(420,420);g.lineTo(790,370);g.lineTo(1160,510);g.lineTo(1800,440);g.strokePath();
    g.lineStyle(4,0x8bc4ce,.35);g.beginPath();g.moveTo(0,310);g.lineTo(420,400);g.lineTo(790,350);g.lineTo(1160,490);g.lineTo(1800,420);g.strokePath();
    // roads
    g.lineStyle(13,0x927c58,.9);g.beginPath();g.moveTo(130,1000);g.lineTo(500,760);g.lineTo(880,820);g.lineTo(1300,620);g.lineTo(1700,730);g.strokePath();
    g.lineStyle(3,0xc3aa78,.55);g.beginPath();g.moveTo(130,1000);g.lineTo(500,760);g.lineTo(880,820);g.lineTo(1300,620);g.lineTo(1700,730);g.strokePath();
    // mountains
    for(let i=0;i<13;i++){const x=120+(i*137)%1650,y=70+(i*191)%1050;if(y>270&&y<500)continue;g.fillStyle(0x66716c);g.fillTriangle(x,y-38,x-43,y+30,x+43,y+30);g.fillStyle(0xaab3a8);g.fillTriangle(x,y-38,x-8,y+5,x+15,y+5);}
    // forests
    for(let i=0;i<65;i++){const x=35+(i*251)%1720,y=35+(i*149)%1120;if(y>290&&y<480)continue;this.drawTree(x,y);}
    // territory grid
    g.lineStyle(2,0xd1e4c4,.12);for(let x=0;x<=1800;x+=300){g.lineBetween(x,0,x,1200);}for(let y=0;y<=1200;y+=300){g.lineBetween(0,y,1800,y);}
    this.worldLayer.add(g);
  }
  drawTree(x,y){const t=this.add.graphics();t.fillStyle(0x172f25);t.fillCircle(x+4,y+9,17);t.fillStyle(0x2e7043);t.fillCircle(x,y,17);t.fillStyle(0x4d8c50);t.fillCircle(x-4,y-5,10);this.worldLayer.add(t);}
  placeBuilding(x,y){
    const c=costs[selectedBuild];if(state.resources.wood<c.wood||state.resources.stone<c.stone){log("Недостаточно ресурсов.");return;}
    if(state.buildings.some(b=>Math.hypot(b.x-x,b.y-y)<65)){log("Здесь уже есть постройка.");return;}
    state.resources.wood-=c.wood;state.resources.stone-=c.stone;
    state.buildings.push({id:crypto.randomUUID(),type:selectedBuild,x,y,owner:playerId});
    log(`Построено: ${labels[selectedBuild]}`);this.renderWorld();updateUI();publish();
  }
  renderWorld(){
    if(!this.worldLayer)return;
    this.worldLayer.list.slice(1).forEach(o=>o.destroy()); // retain terrain graphics at index 0
    for(const b of state.buildings){
      const color=b.owner===playerId?0xd9b56b:0xc46b5d;
      const g=this.add.graphics();g.fillStyle(0x15251d,.65);g.fillEllipse(b.x,b.y+18,58,18);g.fillStyle(color);g.fillRect(b.x-22,b.y-18,44,36);g.fillStyle(0x573d2c);g.fillTriangle(b.x-28,b.y-18,b.x,b.y-42,b.x+28,b.y-18);g.fillStyle(0xf4e7c2);g.fillRect(b.x-5,b.y+2,10,16);this.worldLayer.add(g);
      const txt=this.add.text(b.x,b.y+28,labels[b.type],{fontSize:"11px",color:"#fff",stroke:"#142016",strokeThickness:3}).setOrigin(.5);this.worldLayer.add(txt);
    }
    for(const u of state.units){
      const g=this.add.graphics();g.fillStyle(u.owner===playerId?0x55c5ff:0xff7466);g.fillCircle(u.x,u.y,12);g.lineStyle(2,selectedUnit===u.id?0xffffff:0x173047);g.strokeCircle(u.x,u.y,selectedUnit===u.id?17:12);this.worldLayer.add(g);
      const t=this.add.text(u.x,u.y+15,"Пехота",{fontSize:"9px",color:"#fff",stroke:"#142016",strokeThickness:3}).setOrigin(.5);this.worldLayer.add(t);
    }
  }
}
function selectBuild(type){
  selectedBuild=type;selectedUnit=null;
  document.querySelectorAll(".build-btn").forEach(b=>b.classList.toggle("active",b.dataset.build===type));
}
document.querySelectorAll(".build-btn").forEach(b=>b.addEventListener("click",()=>selectBuild(b.dataset.build)));
$("trainBtn").addEventListener("click",()=>{
  if(state.resources.food<30||state.resources.gold<20){log("Недостаточно еды или золота.");return;}
  state.resources.food-=30;state.resources.gold-=20;
  state.units.push({id:crypto.randomUUID(),type:"infantry",x:260+Math.random()*90,y:650+Math.random()*90,owner:playerId});
  log("Новый отряд пехоты готов.");updateUI();scene.renderWorld();publish();
});
$("joinBtn").addEventListener("click",joinRoom);
$("saveBtn").addEventListener("click",async()=>{try{localStorage.setItem("gamiestrag-save",JSON.stringify(state));await publish();log("Сохранение отправлено.");}catch(e){log("Не удалось сохранить: "+e.message);}});
async function start(){
  try{
    await ready;playerId=auth.currentUser.uid;$("playerId").textContent=playerId.slice(0,10);
    const saved=localStorage.getItem("gamiestrag-save");if(saved)state={...state,...JSON.parse(saved)};
    game=new Phaser.Game({type:Phaser.AUTO,parent:"game",width:"100%",height:"100%",backgroundColor:"#244d3b",scale:{mode:Phaser.Scale.RESIZE,autoCenter:Phaser.Scale.CENTER_BOTH},scene:[WorldScene],input:{mouse:{capture:true}}});
    joinRoom();updateUI();
    // Basic passive economy tick for local prototype; server-authoritative economy should replace this for competitive play.
    setInterval(()=>{state.resources.wood+=1;state.resources.food+=1;updateUI();publish();},15000);
  }catch(e){$("connection").textContent="Firebase не настроен";log("Ошибка запуска: "+e.message);}
}
start();
п
