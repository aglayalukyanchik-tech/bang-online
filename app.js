const socket=io();
let roomCode=null,state=null,selected=null;
const $=id=>document.getElementById(id);
function toast(msg){const t=$("toast");t.textContent=msg;t.style.display="block";clearTimeout(toast.timer);toast.timer=setTimeout(()=>t.style.display="none",3000);}
function name(){return $("name").value.trim()||"Cowboy";}
$("create").onclick=()=>socket.emit("createRoom",{name:name()});
$("join").onclick=()=>socket.emit("joinRoom",{name:name(),code:$("roomCode").value.trim().toUpperCase()});
socket.on("joined",({code})=>{roomCode=code;$("lobby").classList.add("hidden");$("game").classList.remove("hidden");$("code").textContent=code;toast("Welcome to the saloon. Share code "+code);});
socket.on("errorMsg",toast);
socket.on("state",s=>{state=s;render();});
$("start").onclick=()=>socket.emit("startGame",{code:roomCode});
$("endTurn").onclick=()=>socket.emit("endTurn",{code:roomCode});
function render(){
  if(!state)return;
  $("start").classList.toggle("hidden",state.started||state.host!==state.you.id);
  $("status").textContent=state.winner?`GAME OVER — ${state.winner} win!`:state.started?(state.you.isTurn?"YOUR TURN":"Waiting for "+(state.players[state.turn]?.name||"player")):`Waiting for players (${state.players.length}/4 minimum)`;
  $("players").innerHTML=state.players.map(p=>`<div class="player ${p.id===state.you.id?"me":""} ${p.alive?"":"dead"} ${state.started&&p.id===state.players[state.turn]?.id?"turn":""}"><div class="name">${esc(p.name)} ${p.id===state.you.id?"(you)":""}</div><div class="role">${p.role||"Unknown role"}</div><div class="hearts">${"♥".repeat(Math.max(0,p.hp))}${"♡".repeat(Math.max(0,p.maxHp-p.hp))}</div><div class="meta">${p.character||"Waiting for game"} · ${p.handCount} cards</div><div class="meta">${p.connected?"● online":"○ disconnected"}</div><div class="meta">${p.table.map(c=>esc(c.name)).join(" · ")}</div></div>`).join("");
  $("feed").innerHTML=state.log.map(x=>`<div>› ${esc(x)}</div>`).join("");$("feed").scrollTop=$("feed").scrollHeight;
  $("myArea").textContent=state.started?`${state.you.character} · ${state.you.role} · ${state.you.hp}/${state.you.maxHp} lives`:"Your posse is gathering…";
  $("handCount").textContent=state.started?`${state.you.hand.length} cards · ${state.you.hp} lives`:"";
  $("hand").innerHTML=state.you.hand.map(c=>`<button class="card ${["♥","♦"].includes(c.suit)?"red":""} ${selected===c.id?"selected":""}" data-id="${c.id}"><span class="rank">${c.rank} ${c.suit}</span><span class="cardname">${esc(c.name)}</span><span class="suit">${c.suit}</span></button>`).join("");
  document.querySelectorAll(".card").forEach(el=>el.onclick=()=>{selected=el.dataset.id;render();});
  $("target").innerHTML='<option value="">Choose player…</option>'+state.players.filter(p=>p.alive&&p.id!==state.you.id).map(p=>`<option value="${p.id}">${esc(p.name)}</option>`).join("");
  $("endTurn").disabled=!state.you.isTurn||!!state.winner;
  document.querySelectorAll(".card").forEach(el=>el.disabled=!state.you.isTurn||!!state.winner);
}
$("hand").onclick=e=>{const b=e.target.closest(".card");if(!b||!state?.you.isTurn)return;const card=state.you.hand.find(c=>c.id===b.dataset.id);if(!card)return;selected=card.id;socket.emit("playCard",{code:roomCode,cardId:card.id,targetId:$("target").value});};
function esc(s){return String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
