const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const crypto = require("crypto");

const app = express();
const server = http.createServer(app);
const io = new Server(server);
app.use(express.static(__dirname));

const rooms = new Map();
const suits = ["♠", "♥", "♦", "♣"];
const ranks = ["2","3","4","5","6","7","8","9","10","J","Q","K","A"];
const characters = [
  ["Bart Cassidy","When hit, draw a card."],["Black Jack","Reveal your second draw; hearts/diamonds let you draw one more."],
  ["Calamity Janet","May use BANG! as Missed! and vice versa."],["El Gringo","When hit by another player, steal a random card from them."],
  ["Jesse Jones","First card may be taken from a player's hand."],["Jourdonnais","Barrel-like dodge chance."],
  ["Kit Carlson","Look at top three cards and choose two."],["Lucky Duke","Draw two and choose one when checking."],
  ["Paul Regret","Others see him at +1 distance."],["Pedro Ramirez","First card may come from discard pile."],
  ["Rose Doolan","Sees others at -1 distance."],["Sid Ketchum","Discard two cards to heal one."],
  ["Slab the Killer","BANG! needs two Missed! cards to dodge."],["Suzy Lafayette","If hand empty, draw a card."],
  ["Vulture Sam","When someone is eliminated, take their cards."],["Willy the Kid","May play any number of BANG! cards."]
];
const roleCounts = {4:["Sheriff","Outlaw","Outlaw","Renegade"],5:["Sheriff","Deputy","Outlaw","Outlaw","Renegade"],6:["Sheriff","Deputy","Outlaw","Outlaw","Outlaw","Renegade"],7:["Sheriff","Deputy","Deputy","Outlaw","Outlaw","Outlaw","Renegade"]};

function shuffled(a){ a=[...a]; for(let i=a.length-1;i>0;i--){let j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]];} return a; }
function makeDeck(){
  const cards=[];
  const add=(name,n)=>{for(let i=0;i<n;i++) cards.push({id:crypto.randomUUID(),name,suit:suits[Math.floor(Math.random()*4)],rank:ranks[Math.floor(Math.random()*13)]});};
  add("BANG!",25); add("Missed!",12); add("Beer",6); add("Saloon",1); add("Duel",3); add("Gatling",1); add("Indians!",2); add("Panic!",4); add("Cat Balou",4); add("Stagecoach",2); add("Wells Fargo",1);
  add("Barrel",2); add("Mustang",2); add("Scope",1); add("Dynamite",1); add("Jail",3);
  [["Schofield",3],["Remington",1],["Rev. Carabine",1],["Winchester",1],["Volcanic",2]].forEach(([n,c])=>add(n,c));
  return shuffled(cards);
}
function dist(room,a,b){
  const alive=room.players.filter(p=>p.alive), i=alive.indexOf(a), j=alive.indexOf(b);
  let d=Math.abs(i-j); d=Math.min(d,alive.length-d);
  if(a.character==="Rose Doolan") d--; if(b.character==="Paul Regret") d++;
  if(a.table.some(c=>c.name==="Mustang")) d++;
  if(b.table.some(c=>c.name==="Scope")) d--;
  return Math.max(1,d);
}
function range(p){ const w=p.table.find(c=>["Schofield","Remington","Rev. Carabine","Winchester","Volcanic"].includes(c.name)); return w ? ({Schofield:2,Remington:3,"Rev. Carabine":4,Winchester:5,Volcanic:1}[w.name]) : 1; }
function publicState(room){
  return {code:room.code,host:room.host,started:room.started,turn:room.turn,players:room.players.map(p=>({id:p.id,name:p.name,role:p.role==="Sheriff"?"Sheriff":null,character:p.character,hp:p.hp,maxHp:p.maxHp,alive:p.alive,handCount:p.hand.length,table:p.table,connected:p.connected})),log:room.log.slice(-35),winner:room.winner};
}
function sendRoom(room){
  for(const p of room.players){
    const sock=io.sockets.sockets.get(p.id); if(!sock) continue;
    sock.emit("state",{...publicState(room),you:{id:p.id,name:p.name,role:p.role,character:p.character,hp:p.hp,maxHp:p.maxHp,hand:p.hand,table:p.table,alive:p.alive,isTurn:room.players[room.turn]?.id===p.id}});
  }
}
function log(room,msg){room.log.push(msg);}
function draw(room,n=1){const out=[];for(let i=0;i<n;i++){if(!room.deck.length){room.deck=shuffled(room.discard);room.discard=[];} if(room.deck.length)out.push(room.deck.pop());}return out;}
function start(room){
  const n=room.players.length; if(n<4||n>7) return false;
  room.deck=makeDeck(); room.discard=[]; room.log=[]; room.started=true; room.winner=null;
  const roles=shuffled(roleCounts[n]); room.players.forEach((p,i)=>{
    p.role=roles[i]; p.character=characters[Math.floor(Math.random()*characters.length)][0]; p.hp= p.role==="Sheriff"?5:4; p.maxHp=p.hp; p.alive=true;p.hand=[];p.table=[];p.bangUsed=false;p.connected=true;
    p.hand=draw(room,p.hp);
  });
  room.turn=room.players.findIndex(p=>p.role==="Sheriff");
  log(room,"The Sheriff has entered the town. Keep your role secret.");
  return true;
}
function nextTurn(room){
  if(room.winner)return;
  let tries=0; do{room.turn=(room.turn+1)%room.players.length;tries++;}while(!room.players[room.turn].alive&&tries<room.players.length);
  const p=room.players[room.turn]; p.bangUsed=false;
  if(p.character==="Suzy Lafayette"&&p.hand.length===0)p.hand.push(...draw(room,1));
  p.hand.push(...draw(room,2));
}
function checkWin(room){
  const sheriff=room.players.find(p=>p.role==="Sheriff");
  const alive=room.players.filter(p=>p.alive);
  if(!sheriff?.alive){
    const renegade=room.players.find(p=>p.role==="Renegade");
    room.winner=alive.length===1&&alive[0]===renegade?"Renegade":"Outlaws";
  } else if(alive.every(p=>p.role==="Sheriff"||p.role==="Deputy")) room.winner="Sheriff's team";
}
function eliminate(room,p,killer){
  p.alive=false; room.discard.push(...p.hand,...p.table);p.hand=[];p.table=[];
  log(room,`${p.name} has been eliminated (${p.role}).`);
  if(p.role==="Outlaw"&&killer){killer.hand.push(...draw(room,3));log(room,`${killer.name} draws 3 cards for eliminating an Outlaw.`);}
  if(p.role==="Deputy"&&killer?.role==="Sheriff"){killer.hand=[];log(room,"The Sheriff eliminated a Deputy and loses all cards.");}
  checkWin(room);
}
function hurt(room,target,source){
  target.hp--;log(room,`${target.name} loses 1 life.`);
  if(target.character==="Bart Cassidy"&&target.alive)target.hand.push(...draw(room,1));
  if(target.hp<=0){
    const beer=target.hand.findIndex(c=>c.name==="Beer");
    if(beer>=0){target.hand.splice(beer,1);target.hp=1;log(room,`${target.name} uses Beer to stay alive.`);}
    else eliminate(room,target,source);
  }
}
function findPlayer(room,id){return room.players.find(p=>p.id===id);}
function fail(s,msg){s.emit("errorMsg",msg);}
io.on("connection",socket=>{
  socket.on("createRoom",({name})=>{
    const code=crypto.randomBytes(3).toString("hex").toUpperCase();
    const room={code,host:socket.id,players:[{id:socket.id,name:String(name||"Cowboy").slice(0,18),connected:true,alive:true,hand:[],table:[]}],started:false,turn:0,log:[],deck:[],discard:[],winner:null};
    rooms.set(code,room);socket.join(code);socket.emit("joined",{code});sendRoom(room);
  });
  socket.on("joinRoom",({code,name})=>{
    const room=rooms.get(String(code||"").toUpperCase());
    if(!room)return fail(socket,"Room not found.");
    if(room.started)return fail(socket,"The game has already started.");
    if(room.players.length>=7)return fail(socket,"Room is full.");
    if(room.players.some(p=>p.id===socket.id))return;
    room.players.push({id:socket.id,name:String(name||"Cowboy").slice(0,18),connected:true,alive:true,hand:[],table:[]});
    socket.join(room.code);socket.emit("joined",{code:room.code});sendRoom(room);
  });
  socket.on("startGame",({code})=>{
    const r=rooms.get(code);if(!r||r.host!==socket.id)return;
    if(!start(r)){fail(socket,"You need 4–7 players to start.");return;}sendRoom(r);
  });
  socket.on("playCard",({code,cardId,targetId})=>{
    const r=rooms.get(code),p=r&&findPlayer(r,socket.id),t=r&&findPlayer(r,targetId);
    if(!r||!p||!p.alive||r.winner||r.players[r.turn]!==p)return fail(socket,"It's not your turn.");
    const ix=p.hand.findIndex(c=>c.id===cardId);if(ix<0)return fail(socket,"Card not in your hand.");
    const c=p.hand[ix];const others=r.players.filter(x=>x.alive&&x!==p);
    const remove=()=>{p.hand.splice(ix,1);r.discard.push(c);};
    if(c.name==="BANG!"){
      if(!t||!t.alive||t===p||dist(r,p,t)>range(p))return fail(socket,"Target is out of range.");
      if(p.bangUsed&&p.character!=="Willy the Kid"&&!p.table.some(x=>x.name==="Volcanic"))return fail(socket,"Only one BANG! per turn.");
      remove();p.bangUsed=true;
      const miss=t.hand.findIndex(x=>x.name==="Missed!");
      if(miss>=0){t.hand.splice(miss,1);r.discard.push({name:"Missed!"});log(r,`${t.name} dodges the shot.`);}
      else hurt(r,t,p);
    } else if(c.name==="Beer"){
      if(p.hp>=p.maxHp)return fail(socket,"You're already at full health.");remove();p.hp++;log(r,`${p.name} drinks a Beer.`);
    } else if(c.name==="Saloon"){
      remove();r.players.filter(x=>x.alive).forEach(x=>x.hp=Math.min(x.maxHp,x.hp+1));log(r,"Everyone drinks at the Saloon.");
    } else if(c.name==="Gatling"){
      remove();others.forEach(x=>{const m=x.hand.findIndex(y=>y.name==="Missed!");if(m>=0){x.hand.splice(m,1);r.discard.push({name:"Missed!"});}else hurt(r,x,p);});log(r,`${p.name} fires the Gatling.`);
    } else if(c.name==="Indians!"){
      remove();others.forEach(x=>{const b=x.hand.findIndex(y=>y.name==="BANG!");if(b>=0){x.hand.splice(b,1);r.discard.push({name:"BANG!"});}else hurt(r,x,p);});log(r,"The Indians attack!");
    } else if(c.name==="Duel"){
      if(!t||!t.alive||t===p)return fail(socket,"Choose another living player.");remove();t.duelBy=p.id;log(r,`${p.name} challenges ${t.name} to a Duel.`);
      const b=t.hand.findIndex(x=>x.name==="BANG!");if(b>=0){t.hand.splice(b,1);r.discard.push({name:"BANG!"});log(r,`${t.name} answers the Duel.`);}else hurt(r,t,p);
    } else if(c.name==="Panic!"||c.name==="Cat Balou"){
      if(!t||!t.alive||t===p||dist(r,p,t)>1)return fail(socket,"Choose a player at distance 1.");
      const pool=[...t.hand,...t.table];if(!pool.length)return fail(socket,"That player has no cards.");
      remove();const stolen=pool[Math.floor(Math.random()*pool.length)];const hi=t.hand.findIndex(x=>x.id===stolen.id);
      if(hi>=0){t.hand.splice(hi,1);if(c.name==="Panic!")p.hand.push(stolen);else r.discard.push(stolen);}
      else {const ti=t.table.findIndex(x=>x.id===stolen.id);t.table.splice(ti,1);if(c.name==="Panic!")p.hand.push(stolen);else r.discard.push(stolen);}
    } else if(["Barrel","Mustang","Scope","Dynamite","Jail","Schofield","Remington","Rev. Carabine","Winchester","Volcanic"].includes(c.name)){
      if(c.name==="Dynamite"&&p.table.some(x=>x.name==="Dynamite"))return fail(socket,"You already have Dynamite.");
      if(["Schofield","Remington","Rev. Carabine","Winchester","Volcanic"].includes(c.name)&&p.table.some(x=>["Schofield","Remington","Rev. Carabine","Winchester","Volcanic"].includes(x.name)))return fail(socket,"You already have a weapon.");
      remove();p.table.push(c);
    } else if(c.name==="Stagecoach"||c.name==="Wells Fargo"){remove();p.hand.push(...draw(r,c.name==="Stagecoach"?2:3));}
    else if(c.name==="Missed!"){return fail(socket,"Missed! is played when defending, not on your turn.");}
    else return fail(socket,"This card cannot be played here.");
    checkWin(r);sendRoom(r);
  });
  socket.on("endTurn",({code})=>{
    const r=rooms.get(code),p=r&&findPlayer(r,socket.id);if(!r||!p||r.players[r.turn]!==p||r.winner)return fail(socket,"It's not your turn.");
    while(p.hand.length>p.hp){const c=p.hand.pop();r.discard.push(c);}
    nextTurn(r);sendRoom(r);
  });
  socket.on("disconnect",()=>{
    for(const r of rooms.values()){const p=findPlayer(r,socket.id);if(p){p.connected=false;log(r,`${p.name} disconnected.`);sendRoom(r);}}
  });
});
const PORT=process.env.PORT||3000;
server.listen(PORT,()=>console.log(`BANG! Online running on http://localhost:${PORT}`));
