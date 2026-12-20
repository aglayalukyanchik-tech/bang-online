const socket=io();
let roomCode=null,state=null,selected=null;
const $=id=>document.getElementById(id);
const cardNames={"BANG!":"БЭНГ!","Missed!":"Промах!","Beer":"Пиво","Saloon":"Салун","Duel":"Дуэль","Gatling":"Гатлинг","Indians!":"Индейцы!","Panic!":"Паника!","Cat Balou":"Кот Балу","Stagecoach":"Дилижанс","Wells Fargo":"Уэллс Фарго","Barrel":"Бочка","Mustang":"Мустанг","Scope":"Прицел","Dynamite":"Динамит","Jail":"Тюрьма","Schofield":"Шофилд","Remington":"Ремингтон","Rev. Carabine":"Карабин","Winchester":"Винчестер","Volcanic":"Вулканик"};
const descriptions={
"BANG!":"Выстрелите в одного живого игрока в пределах дальности вашего оружия. Цель может уклониться картой «Промах!». Обычно за ход можно сыграть только один БЭНГ!.",
"Missed!":"Позволяет увернуться от выстрела БЭНГ!. В этой версии карта автоматически используется при защите.",
"Beer":"Восстановите 1 единицу здоровья. Нельзя использовать, если здоровье уже максимальное.",
"Saloon":"Все живые игроки восстанавливают по 1 единице здоровья.",
"Duel":"Вызовите другого живого игрока на дуэль. Он должен ответить картой БЭНГ!, иначе потеряет жизнь.",
"Gatling":"Выстрелите во всех остальных живых игроков. Каждый может защититься картой «Промах!».",
"Indians!":"Все остальные игроки должны сбросить БЭНГ! или потерять 1 жизнь.",
"Panic!":"Возьмите одну случайную карту у другого игрока на расстоянии 1.",
"Cat Balou":"Заставьте другого игрока на расстоянии 1 сбросить одну случайную карту.",
"Stagecoach":"Возьмите 2 карты из колоды.","Wells Fargo":"Возьмите 3 карты из колоды.",
"Barrel":"Снаряжение: помогает уклоняться от выстрелов по правилам полной версии.",
"Mustang":"Снаряжение: увеличивает расстояние, на котором вас видят другие игроки, на 1.",
"Scope":"Снаряжение: уменьшает расстояние до других игроков на 1.",
"Dynamite":"Опасное снаряжение. В текущей версии карта выкладывается перед вами; полный эффект ещё не реализован.",
"Jail":"Посадите другого игрока в тюрьму. В текущей версии карта пока не реализована полностью.",
"Schofield":"Оружие: дальность выстрела 2.","Remington":"Оружие: дальность выстрела 3.","Rev. Carabine":"Оружие: дальность выстрела 4.","Winchester":"Оружие: дальность выстрела 5.","Volcanic":"Оружие: дальность 1; позволяет стрелять несколькими картами БЭНГ! за ход."
};
const roleNames={Sheriff:"Шериф",Deputy:"Помощник шерифа",Outlaw:"Бандит",Renegade:"Ренегат","Sheriff's team":"Команда шерифа",Outlaws:"Бандиты"};
function trCard(n){return cardNames[n]||n;}
function toast(msg){const t=$("toast");t.textContent=msg;t.style.display="block";clearTimeout(toast.timer);toast.timer=setTimeout(()=>t.style.display="none",3200);}
function name(){return $("name").value.trim()||"Ковбой";}
$("create").onclick=()=>socket.emit("createRoom",{name:name()});
$("join").onclick=()=>socket.emit("joinRoom",{name:name(),code:$("roomCode").value.trim().toUpperCase()});
socket.on("joined",({code})=>{roomCode=code;$("lobby").classList.add("hidden");$("game").classList.remove("hidden");$("code").textContent=code;toast("Вы в комнате! Код: "+code);});
socket.on("errorMsg",toast);
socket.on("state",s=>{state=s;if(selected&&!s.you.hand.some(c=>c.id===selected))selected=null;render();});
$("start").onclick=()=>socket.emit("startGame",{code:roomCode});
$("endTurn").onclick=()=>socket.emit("endTurn",{code:roomCode});
$("leave").onclick=()=>{if(!roomCode)return;socket.emit("leaveRoom",{code:roomCode});roomCode=null;state=null;selected=null;$("game").classList.add("hidden");$("lobby").classList.remove("hidden");$("roomCode").value="";};
$("cancel").onclick=()=>{selected=null;render();};
$("confirm").onclick=()=>{
  if(!state||!selected||!state.you.isTurn)return;
  const card=state.you.hand.find(c=>c.id===selected);if(!card)return;
  const needsTarget=["BANG!","Duel","Panic!","Cat Balou"].includes(card.name);
  const targetId=$("target").value;
  if(needsTarget&&!targetId){toast("Сначала выберите цель.");return;}
  socket.emit("playCard",{code:roomCode,cardId:card.id,targetId});selected=null;
};
$("target").onchange=()=>updateConfirm();
function updateConfirm(){
  const c=state?.you.hand.find(x=>x.id===selected);const needs=!!c&&["BANG!","Duel","Panic!","Cat Balou"].includes(c.name);
  $("confirm").disabled=!state?.you.isTurn||!c||!!state?.winner||(needs&&!$("target").value);
  $("cancel").disabled=!selected;
}
function render(){
 if(!state)return;
 const you=state.you;
 $("start").classList.toggle("hidden",state.started||state.host!==you.id);
 const status=state.winner?`ИГРА ОКОНЧЕНА — победа: ${roleNames[state.winner]||state.winner}!`:state.started?(you.isTurn?"ВАШ ХОД":"Ход игрока: "+(state.players[state.turn]?.name||"…")):`Ожидание игроков (${state.players.length}/4 минимум)`;
 $("status").textContent=status;
 const players=$("players");players.innerHTML=state.players.map(p=>{
   const d=state.distances?.[p.id];
   return `<div class="player ${p.id===you.id?"me":""} ${p.alive?"":"dead"} ${state.started&&p.id===state.players[state.turn]?.id?"turn":""}">
    <div class="name">${esc(p.name)} ${p.id===you.id?"(вы)":""}</div><div class="role">${p.role?roleNames[p.role]:"Роль скрыта"}</div>
    <div class="hearts">${"♥".repeat(Math.max(0,p.hp))}${"♡".repeat(Math.max(0,p.maxHp-p.hp))}</div>
    <div class="meta">${esc(p.character||"Ожидание игры")}</div><div class="meta">${p.handCount} карт · ${p.connected?"● в сети":"○ не в сети"}</div>
    <div class="meta">${p.table.map(c=>trCard(c.name)).join(" · ")}</div>${p.id!==you.id&&p.alive&&state.started?`<div class="distance">Расстояние: ${d??"—"}</div>`:""}
   </div>`;
 }).join("");
 const cards=[...players.querySelectorAll(".player")];const n=cards.length;
 players.style.minHeight="0px";
 cards.forEach((el,i)=>{const a=(-Math.PI/2)+(2*Math.PI*i/n);const rx=window.innerWidth<=700?31:(n<=4?39:42),ry=window.innerWidth<=700?42:(n<=4?40:43);el.style.left=`${50+rx*Math.cos(a)}%`;el.style.top=`${50+ry*Math.sin(a)}%`;});
 $("feed").innerHTML=state.log.map(x=>`<div>› ${esc(x)}</div>`).join("");$("feed").scrollTop=$("feed").scrollHeight;
 $("myArea").textContent=state.started?`${you.character} · ${roleNames[you.role]||you.role} · ${you.hp}/${you.maxHp} жизней · дальность оружия: ${you.weaponRange}`:"Ваш отряд собирается…";
 $("handCount").textContent=state.started?`${you.hand.length} карт · ${you.hp} жизней`:"";
 $("hand").innerHTML=you.hand.map(c=>`<button class="card ${["♥","♦"].includes(c.suit)?"red":""} ${selected===c.id?"selected":""}" data-id="${c.id}" title="${esc(descriptions[c.name]||"")}"><span class="rank">${c.rank} ${c.suit}</span><span class="cardname">${esc(trCard(c.name))}</span><span class="suit">${c.suit}</span></button>`).join("");
 document.querySelectorAll(".card").forEach(el=>{el.disabled=!you.isTurn||!!state.winner;el.onclick=()=>{selected=el.dataset.id;render();};});
 const current=you.hand.find(c=>c.id===selected);
 $("cardInfo").textContent=current?`${trCard(current.name)} — ${descriptions[current.name]||"Описание отсутствует."}`:"Выберите карту, чтобы прочитать её описание.";
 const oldTarget=$("target").value;
 const chosen=you.hand.find(c=>c.id===selected);
 const targetRange=chosen?.name==="BANG!"?you.weaponRange:(["Panic!","Cat Balou"].includes(chosen?.name)?1:Infinity);
 $("target").innerHTML='<option value="">Выберите игрока…</option>'+state.players.filter(p=>p.alive&&p.id!==you.id).map(p=>{const d=state.distances?.[p.id];const blocked=(state.started&&d>targetRange);return `<option value="${p.id}" ${blocked?"disabled":""}>${esc(p.name)} — расстояние ${d??"—"}${blocked?" (далеко)":""}</option>`;}).join("");
 if(oldTarget&&state.players.some(p=>p.id===oldTarget&&p.alive))$("target").value=oldTarget;
 $("endTurn").disabled=!you.isTurn||!!state.winner;
 updateConfirm();
}
function esc(s){return String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
