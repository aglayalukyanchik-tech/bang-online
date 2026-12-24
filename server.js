const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const crypto = require('crypto');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);
app.use(express.static(path.join(__dirname, 'public')));

const rooms = new Map();
const suits = ['♠', '♥', '♦', '♣'];
const ranks = ['2','3','4','5','6','7','8','9','10','J','Q','K','A'];
const characters = [
  'Барт Кэссиди','Блэк Джек','Каламити Джанет','Эль Гринго','Джесси Джонс',
  'Журдонне','Кит Карлсон','Лаки Дюк','Пол Регрет',
  'Роуз Дулан','Сид Кетчум','Слэб Киллер','Сьюзи Лафайет','Вэлчер Сэм','Вилли Кид'
];
const roleCounts = {
  4: ['Sheriff','Outlaw','Outlaw','Renegade'],
  5: ['Sheriff','Deputy','Outlaw','Outlaw','Renegade'],
  6: ['Sheriff','Deputy','Outlaw','Outlaw','Outlaw','Renegade'],
  7: ['Sheriff','Deputy','Deputy','Outlaw','Outlaw','Outlaw','Renegade']
};
const cardLabelsRu = {'BANG!':'БЭНГ!','Missed!':'Промах!','Beer':'Пиво','Saloon':'Салун','Duel':'Дуэль','Gatling':'Гатлинг','Indians!':'Индейцы!','Panic!':'Паника!','Cat Balou':'Кот Балу','Stagecoach':'Дилижанс','Wells Fargo':'Уэллс Фарго','Barrel':'Бочка','Mustang':'Мустанг','Scope':'Прицел','Dynamite':'Динамит','Jail':'Тюрьма'};
function cardLabel(name) { return cardLabelsRu[name] || name; }
const roleLabelsRu = { Sheriff: 'Шерифом', Deputy: 'помощником Шерифа', Outlaw: 'бандитом', Renegade: 'Ренегатом' };
function roleLabel(role) { return roleLabelsRu[role] || 'неизвестная роль'; }
const weapons = ['Schofield','Remington','Rev. Carabine','Winchester','Volcanic'];
const weaponRanges = {Schofield:2, Remington:3, 'Rev. Carabine':4, Winchester:5, Volcanic:1};

function shuffled(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
function makeDeck() {
  const cards = [];
  // Точные масти и достоинства базовой колоды BANG! по официальному списку dV Games.
  const definitions = {
    'BANG!': [['♠','A'], ...['2','3','4','5','6','7','8','9','10','J','Q','K','A'].map(r=>['♦',r]), ...['2','3','4','5','6','7','8','9'].map(r=>['♣',r]), ...['Q','K','A'].map(r=>['♥',r])],
    'Missed!': [...['10','J','Q','K','A'].map(r=>['♣',r]), ...['2','3','4','5','6','7','8'].map(r=>['♠',r])],
    'Beer': ['6','7','8','9','10','J'].map(r=>['♥',r]),
    'Saloon': [['♥','5']], 'Duel': [['♦','Q'],['♠','J'],['♣','8']],
    'Gatling': [['♥','10']], 'Indians!': [['♦','K'],['♦','A']],
    'Panic!': [['♥','J'],['♥','Q'],['♥','A'],['♦','8']],
    'Cat Balou': [['♥','K'],['♦','9'],['♦','10'],['♦','J']],
    'Stagecoach': [['♠','9'],['♠','9']], 'Wells Fargo': [['♥','3']],
    'Barrel': [['♠','Q'],['♠','K']], 'Mustang': [['♥','8'],['♥','9']],
    'Scope': [['♠','A']], 'Dynamite': [['♥','2'],['♦','2']],
    'Jail': [['♠','J'],['♥','4'],['♠','10']],
    'Schofield': [['♣','J'],['♣','Q'],['♠','K']], 'Remington': [['♣','K']],
    'Rev. Carabine': [['♣','A']], 'Winchester': [['♠','8']],
    'Volcanic': [['♠','10'],['♣','10']]
  };
  for (const [name, faces] of Object.entries(definitions)) {
    for (const [suit, rank] of faces) cards.push({ id: crypto.randomUUID(), name, suit, rank });
  }
  return shuffled(cards);
}
function living(room) { return room.players.filter(p => p.alive && !p.spectator); }
function findPlayer(room, id) { return room.players.find(p => p.id === id); }
function log(room, message) {
  room.log.push(message);
  if (room.log.length > 150) room.log.shift();
}
function draw(room, count = 1) {
  const result = [];
  while (count-- > 0) {
    if (!room.deck.length && room.discard.length) {
      room.deck = shuffled(room.discard);
      room.discard = [];
      log(room, 'Сброшенные карты перемешаны и возвращены в колоду.');
    }
    if (room.deck.length) result.push(room.deck.pop());
  }
  return result;
}
function weaponRange(player) {
  const weapon = player.table.find(c => weapons.includes(c.name));
  return weapon ? weaponRanges[weapon.name] : 1;
}
function distance(room, from, to) {
  const players = living(room);
  const i = players.indexOf(from), j = players.indexOf(to);
  if (i < 0 || j < 0) return Infinity;
  const raw = Math.abs(i - j);
  let d = Math.min(raw, players.length - raw);
  if (from.character === 'Роуз Дулан') d--;
  if (to.character === 'Пол Регрет') d++;
  // Mustang makes its owner farther away; Scope shortens the owner's distance to others.
  if (to.table.some(c => c.name === 'Mustang')) d++;
  if (from.table.some(c => c.name === 'Scope')) d--;
  return Math.max(1, d);
}
function checkWinner(room) {
  if (room.winner) return;
  const sheriff = room.players.find(p => p.role === 'Sheriff');
  const alive = living(room);
  if (!sheriff || !sheriff.alive) {
    const renegade = room.players.find(p => p.role === 'Renegade');
    room.winner = alive.length === 1 && alive[0] === renegade ? 'Renegade' : 'Outlaws';
  } else if (alive.length && alive.every(p => p.role === 'Sheriff' || p.role === 'Deputy')) {
    room.winner = "Sheriff's team";
  }
  if (room.winner) {
    room.winnerNames = alive.filter(p => room.winner === 'Renegade' ? p.role === 'Renegade' : room.winner === 'Outlaws' ? p.role === 'Outlaw' : p.role === 'Sheriff' || p.role === 'Deputy').map(p => p.name);
    const label = room.winner === 'Renegade' ? 'Ренегат' : room.winner === 'Outlaws' ? 'Бандиты' : 'Команда Шерифа';
    log(room, `ПАРТИЯ ОКОНЧЕНА! Победа: ${label}. Игроки: ${room.winnerNames.join(', ') || '—'}.`);
    for (const p of room.players) if (p.connected) io.to(p.id).emit('playerAlert',{title:'ИГРА ОКОНЧЕНА!',message:`Победили: ${label}. Игроки: ${room.winnerNames.join(', ') || '—'}.`,sticky:false,success:true});
  }
}
function eliminate(room, player, killer) {
  if (!player.alive) return;
  player.alive = false;
  const dropped = [...player.hand, ...player.table];
  player.hand = [];
  player.table = [];
  const vulture = living(room).find(p => p.character === 'Вэлчер Сэм');
  if (vulture) {
    vulture.hand.push(...dropped);
    log(room, `${vulture.name} забирает карты выбывшего игрока ${player.name} (способность Вэлчера Сэма).`);
    io.to(vulture.id).emit('playerAlert', { title: 'ВЫ ЗАБИРАЕТЕ КАРТЫ!', message: `Игрок ${player.name} выбыл. Вы забираете все его карты с руки и со стола.`, sticky: false, success: true });
  } else room.discard.push(...dropped);
  log(room, `${player.name} потерял(а) последнюю жизнь и умер(ла).`);
  log(room, `РОЛЬ РАСКРЫТА: ${player.name} оказался(ась) ${roleLabel(player.role)}.`);
  io.to(player.id).emit('playerAlert', { title: 'ВЫ УМЕРЛИ', message: 'Вы выбыли из игры. Ваша роль раскрыта.', sticky: false });
  if (killer?.alive && killer.role === 'Sheriff' && player.role === 'Outlaw') {
    io.to(killer.id).emit('playerAlert', { title: 'БАНДИТ ПОЙМАН!', message: `Поздравляем! Вы убили бандита ${player.name} и раскрыли его роль перед всеми.`, sticky: false, success: true });
  }
  if (player.role === 'Outlaw' && killer && killer.alive) {
    killer.hand.push(...draw(room, 3));
    log(room, `${killer.name} получает 3 карты за устранение бандита.`);
  }
  if (player.role === 'Deputy' && killer?.role === 'Sheriff') {
    room.discard.push(...killer.hand, ...killer.table);
    killer.hand = [];
    killer.table = [];
    log(room, 'Шериф сбрасывает все свои карты за устранение помощника.');
  }
  checkWinner(room);
}
function beginReaction(room, type, attacker, targets, cardName) {
  const activeTargets = targets.filter(p => p.alive && !p.spectator);
  activeTargets.forEach(target => {
    const hasBarrel = type === 'bang' && (target.table.some(c => c.name === 'Barrel') || target.character === 'Журдонне');
    const slabText = type === 'bang' && attacker.character === 'Слэб Киллер' ? ' Способность Слэба Киллера: чтобы увернуться, нужны ДВЕ карты «Промах!».' : '';
    io.to(target.id).emit('playerAlert', { title: 'На вас напали!', message: `${attacker.name} использует карту «${cardLabel(cardName)}».${slabText}${hasBarrel ? ' Но вы можете спастись, пройдя проверку Бочки.' : ''}`, cardName, sticky: true });
  });
  if (type === 'gatling' || type === 'indians') {
    room.pending = { type: 'group', attackType: type, attackerName: attacker.name, sourceId: attacker.id,
      targets: activeTargets, responses: {}, cardName };
    if (!activeTargets.length) { room.pending = null; log(room, `${attacker.name} продолжает свой ход.`); }
    return;
  }
  room.pending = { type, attackerName: attacker.name, sourceId: attacker.id,
    targets: activeTargets, index: 0, cardName };
  advanceReaction(room);
}
function resolveGroupHits(room, group, startIndex = 0) {
  const source = findPlayer(room, group.sourceId);
  for (let i = startIndex; i < group.targets.length; i++) {
    const target = group.targets[i];
    if (!target.alive || group.responses[target.id] !== 'hit') continue;
    if (group.attackType === 'bang') {
      const hasBarrel = target.table.some(c => c.name === 'Barrel') || target.character === 'Журдонне';
      if (hasBarrel) {
        const check = draw(room, 1)[0];
        if (check) {
          room.discard.push(check);
          log(room, `${target.name} проверяет ${target.character === 'Журдонне' ? 'способность Журдонне' : 'Бочку'}: ${check.suit} ${check.rank}.`);
          if (check.suit === '♥') { log(room, `${target.name} успешно уклоняется от атаки.`); continue; }
        }
      }
    }
    room._reactionResume = { type: 'groupHits', group, nextIndex: i + 1 };
    damage(room, target, source);
    delete room._reactionResume;
    if (room.pending?.type === 'save') {
      room.pending.resume = { type: 'groupHits', group, nextIndex: i + 1 };
      return;
    }
  }
  room.pending = null;
  log(room, `${group.attackerName || source?.name || 'Игрок'} продолжает свой ход.`);
}
function advanceReaction(room) {
  const q = room.pending;
  if (!q) return;
  while (q.index < q.targets.length && (!q.targets[q.index].alive || q.targets[q.index].connected === false)) q.index++;
  if (q.index >= q.targets.length) { room.pending = null; return; }
  if (q.type === 'bang') {
    const target = q.targets[q.index];
    const hasBarrel = target.table.some(c => c.name === 'Barrel') || target.character === 'Журдонне';
    if (hasBarrel && !q.barrelChecked) {
      q.originalType = 'bang'; q.type = 'barrelCheck'; q.playerId = target.id; q.barrelChecked = true;
      log(room, `${target.name} должен пройти проверку ${target.character === 'Журдонне' ? 'Журдонне' : 'Бочки'} перед ответом на БЭНГ!.`);
    }
  }
}
function damage(room, target, source, amount = 1) {
  if (!target?.alive) return;
  target.hp -= amount;
  log(room, `${target.name} теряет ${amount} ${amount === 1 ? 'жизнь' : 'жизни'}.`);
  if (target.character === 'Барт Кэссиди') {
    target.hand.push(...draw(room, amount));
    log(room, `${target.name} берёт ${amount} карту за потерю жизни.`);
  }
  if (target.character === 'Эль Гринго' && source?.alive && source !== target) {
    const pool = [...source.hand, ...source.table];
    if (pool.length) {
      const stolen = pool[Math.floor(Math.random() * pool.length)];
      const handIndex = source.hand.findIndex(c => c.id === stolen.id);
      if (handIndex >= 0) source.hand.splice(handIndex, 1);
      else source.table = source.table.filter(c => c.id !== stolen.id);
      target.hand.push(stolen);
      log(room, `${target.name} забирает случайную карту у ${source.name} (способность Эль Гринго).`);
    }
  }
  if (target.hp <= 0) {
    const beer = target.hand.find(c => c.name === 'Beer');
    if (beer) {
      // Do not consume Beer automatically: the player gets an explicit save prompt.
      room.pending = {
        type: 'save', attackerName: source?.name || 'Атака', sourceId: source?.id || null,
        targets: [target], index: 0, cardName: 'Beer',
        resume: room._reactionResume || null
      };
    } else eliminate(room, target, source);
  }
}
function finishCurrentReaction(room, wasDodged) {
  const q = room.pending;
  if (!q) return;
  const target = q.targets[q.index];
  const source = findPlayer(room, q.sourceId);
  const resume = q.resume;
  if (!wasDodged && q.type !== 'save') damage(room, target, source);
  if (room.pending?.type === 'save') {
    room.pending.resume = { type: q.type, targets: q.targets, index: q.index, sourceId: q.sourceId, attackerName: q.attackerName, cardName: q.cardName };
    return;
  }
  if (resume) {
    room.pending = resume;
    room.pending.index++;
    advanceReaction(room);
    return;
  }
  q.index++;
  q.requiredCount = 1; q.collected = 0;
  advanceReaction(room);
}
function startGame(room) {
  const players = room.players.filter(p => !p.spectator);
  if (players.length < 4 || players.length > 7) return false;
  room.deck = makeDeck();
  room.discard = [];
  room.log = [];
  room.started = true;
  room.winner = null;
  room.winnerNames = [];
  room.pending = null;
  room.transferEvent = null;
  const roles = shuffled(roleCounts[players.length]);
  const uniqueCharacters = shuffled(characters);
  players.forEach((p, i) => {
    p.drawPending = 0;
    p.drawStage = 0;
    p.role = roles[i];
    p.character = uniqueCharacters[i];
    p.hp = p.role === 'Sheriff' ? 5 : 4;
    p.maxHp = p.hp;
    p.alive = true;
    p.hand = draw(room, p.hp);
    p.table = [];
    p.bangUsed = false;
  });
  room.turn = room.players.indexOf(players.find(p => p.role === 'Sheriff'));
  const first = room.players[room.turn];
  log(room, 'Шериф прибыл в город. Сохраняйте свою роль в тайне.');
  if (first) beginTurnDraw(room, first);
  return true;
}
function beginTurnDraw(room, player) {
  if (!player?.alive || player.spectator || player.connected === false || room.winner) { nextTurn(room); return; }
  if (player.character === 'Джесси Джонс') {
    room.pending = { type: 'jesse', playerId: player.id };
    log(room, `${player.name} (Джесси Джонс) выбирает игрока, у которого возьмёт первую карту.`);
    return;
  }
  if (player.character === 'Кит Карлсон') {
    const cards = draw(room, 3);
    room.pending = { type: 'kit', playerId: player.id, cards };
    log(room, `${player.name} (Кит Карлсон) смотрит три карты и выбирает две.`);
    return;
  }
  player.drawPending = 2;
  player.drawStage = 0;
  log(room, `${player.name} должен взять 2 карты из колоды.`);
}
function finishTurnStart(room, player) {
  if (!player?.alive || player.spectator || player.connected === false || room.winner) { nextTurn(room); return; }
  const jail = player.table.find(c => c.name === 'Jail');
  if (jail) {
    room.pending = { type: 'jailCheck', playerId: player.id, cardId: jail.id };
    log(room, `${player.name} должен пройти проверку Тюрьмы перед началом хода.`);
    io.to(player.id).emit('playerAlert', { title: 'Проверка Тюрьмы', message: 'Вытяните карту из колоды. Черви — вы выходите из Тюрьмы; любая другая масть — пропускаете ход.', cardName: 'Jail', sticky: true });
    return;
  }
  beginTurnDraw(room, player);
}
function beginTurnStart(room, player) {
  if (!player?.alive || player.spectator || player.connected === false || room.winner) { nextTurn(room); return; }
  const dynamite = player.table.find(c => c.name === 'Dynamite');
  if (dynamite) {
    room.pending = { type: 'dynamiteCheck', playerId: player.id, cardId: dynamite.id };
    log(room, `${player.name} должен пройти проверку Динамита перед началом хода.`);
    io.to(player.id).emit('playerAlert', { title: 'Проверка Динамита', message: 'Вытяните карту из колоды. Пики от 2 до 9 означают взрыв.', cardName: 'Dynamite', sticky: true });
    return;
  }
  finishTurnStart(room, player);
}
function queueTurnCheckResult(room, player, title, message, success = false) {
  room.pending = { type: 'turnResult', playerId: player.id, title, message, success };
  io.to(player.id).emit('playerAlert', { title, message, sticky: false, success });
}
function resolveDynamiteCheck(room, player, check) {
  const dynamiteIndex = player.table.findIndex(c => c.name === 'Dynamite');
  if (dynamiteIndex < 0) { finishTurnStart(room, player); return; }
  const [dynamite] = player.table.splice(dynamiteIndex, 1);
  if (check && check.suit === '♠' && ['2','3','4','5','6','7','8','9'].includes(check.rank)) {
    room.discard.push(dynamite);
    log(room, `${player.name} вытянул ${check.suit} ${check.rank}. УПС! Динамит взорвался — потеряно 3 жизни.`);
    const resultMessage = 'Вы потеряли 3 жизни.';
    damage(room, player, null, 3);
    if (room.pending?.type === 'save') { room.pending.resume = { type: 'dynamiteTurn', playerId: player.id, title: 'УПС! ДИНАМИТ ВЗОРВАЛСЯ!', message: resultMessage }; return; }
    if (!player.alive || room.winner) { if (!room.winner) nextTurn(room); return; }
    queueTurnCheckResult(room, player, 'УПС! ДИНАМИТ ВЗОРВАЛСЯ!', resultMessage, false);
    return;
  } else {
    const alive = living(room), index = alive.indexOf(player), next = alive[(index + 1) % alive.length];
    if (next && next !== player) next.table.push(dynamite); else player.table.push(dynamite);
    log(room, `${player.name} вытянул ${check ? `${check.suit} ${check.rank}` : 'пустую колоду'}. Динамит передан ${next?.name || 'следующему игроку'}.`);
    queueTurnCheckResult(room, player, 'ПРОВЕРКА ДИНАМИТА ПРОЙДЕНА', `Взрыва нет. Динамит передан ${next?.name || 'следующему игроку'}.`, true);
  }
  if (check && check.suit === '♠' && ['2','3','4','5','6','7','8','9'].includes(check.rank)) return;
  // Следующая проверка (например, Тюрьмы) начнётся только после подтверждения результата.

}
function nextTurn(room) {
  if (room.winner) return;
  let attempts = 0;
  do {
    room.turn = (room.turn + 1) % room.players.length;
    attempts++;
  } while (attempts <= room.players.length && (!room.players[room.turn]?.alive || room.players[room.turn]?.spectator || room.players[room.turn]?.connected === false));
  const player = room.players[room.turn];
  if (!player || !player.alive || player.spectator || player.connected === false) return;
  player.bangUsed = false;
  io.to(player.id).emit('playerAlert',{title:'ВАШ ХОД!',message:'Возьмите карты.',success:true,sticky:false});
  beginTurnStart(room, player);
}
function publicState(room) {
  const turnSeats = room.players.filter(p => !p.spectator);
  const sheriffIndex = turnSeats.findIndex(p => p.role === 'Sheriff');
  return {
    code: room.code, host: room.host, started: room.started, turn: room.turn,
    players: room.players.map(p => ({
      id: p.id, name: p.name, role: (p.role === 'Sheriff' || !p.alive) ? p.role : null,
      character: p.character, hp: p.hp, maxHp: p.maxHp, alive: p.alive,
      handCount: p.hand.length, table: p.table, connected: p.connected, spectator: p.spectator,
      turnOrder: p.spectator || sheriffIndex < 0 ? null : ((turnSeats.indexOf(p) - sheriffIndex + turnSeats.length) % turnSeats.length) + 1
    })),
    log: room.log.slice(-60), winner: room.winner, winnerNames: room.winnerNames || [], deckCount: room.deck.length,
    pending: room.pending ? {
      type: room.pending.type,
      attackerName: room.pending.attackerName,
      targetId: room.pending.targets?.[room.pending.index]?.id,
      responseCount: room.pending.type === 'group' ? Object.keys(room.pending.responses || {}).length : undefined,
      responseTotal: room.pending.type === 'group' ? room.pending.targets.length : undefined,
      cardName: room.pending.cardName, requiredCount: room.pending.requiredCount || 1, collected: room.pending.collected || 0,
      playerId: room.pending.playerId || null
    } : null
  };
}
function sendRoom(room) {
  for (const player of room.players) {
    const socket = io.sockets.sockets.get(player.id);
    if (!socket || !player.connected) continue;
    const you = {
      id: player.id, name: player.name, role: player.role, character: player.character,
      hp: player.hp, maxHp: player.maxHp, hand: player.hand, table: player.table,
      alive: player.alive, isTurn: room.started && room.players[room.turn] === player,
      weaponRange: weaponRange(player), spectator: player.spectator, discardLocked: !!player.discardLocked, drawPending: player.drawPending || 0, bangUsed: !!player.bangUsed
    };
    const distances = Object.fromEntries(room.players
      .filter(p => p.alive && !p.spectator && p !== player)
      .map(p => [p.id, distance(room, player, p)]));
    const q = room.pending;
    let reaction = null;
    if (q?.type === 'group' && q.targets.includes(player) && q.responses[player.id] === undefined) reaction = { type: q.attackType, attackerName: q.attackerName, cardName: q.cardName };
    else if (q && ['bang','duel','save'].includes(q.type) && q.targets?.[q.index] === player) reaction = { type: q.type, attackerName: q.attackerName, cardName: q.cardName };
    else if (q && ['jailCheck','dynamiteCheck','barrelCheck'].includes(q.type) && q.playerId === player.id) reaction = { type: q.type, cardName: q.type === 'jailCheck' ? 'Jail' : q.type === 'dynamiteCheck' ? 'Dynamite' : 'Barrel', checkCard:q.checkCard||null, checkOther:q.checkOther||null, checkSuccess:!!q.checkSuccess, checkOptions:q.checkOptions||null, stage:q.stage||'draw' };
    else if (q?.type === 'kit' && q.playerId === player.id) reaction = { type: 'kit', cards: q.cards };
        else if (q?.type === 'turnResult' && q.playerId === player.id) reaction = { type: 'turnResult', title: q.title, message: q.message, success: q.success };
    else if (q?.type === 'jesse' && q.playerId === player.id) reaction = { type: 'jesse', targets: room.players.filter(p => p.alive && p.connected !== false && !p.spectator && p.id !== player.id).map(p => ({id:p.id,name:p.name,handCount:p.hand.length,statuses:p.table.map(c=>cardLabel(c.name)),weapon:p.table.find(c=>weapons.includes(c.name))?.name||'Кольт .45'})) };
    else if (q?.type === 'panicPick' && q.actorId === player.id) reaction = { type: 'panicPick', cardName:q.cardName, targetName: findPlayer(room,q.targetId)?.name || 'Игрок' };
    const transfer = room.transferEvent && (room.transferEvent.fromId === player.id || room.transferEvent.toId === player.id) ? {
      id: room.transferEvent.id, viewer: room.transferEvent.fromId === player.id ? 'from' : 'to',
      handCount: room.transferEvent.handCount, cardName: room.transferEvent.cardName, ownerCards: room.transferEvent.fromId === player.id ? room.transferEvent.ownerCards : null,
      selectedIndex: room.transferEvent.selectedIndex, tableCards: room.transferEvent.fromId === player.id ? null : room.transferEvent.tableCards,
      targetName: room.transferEvent.targetName
    } : null;
    socket.emit('state', { ...publicState(room), you, distances, reaction, transfer });
  }

}
function fail(socket, message) { socket.emit('errorMsg', message); }
function removeFromHand(player, card) {
  const index = player.hand.findIndex(c => c.id === card.id);
  if (index >= 0) player.hand.splice(index, 1);
}
function triggerSuzy(room, player) {
  if (player?.character === 'Сьюзи Лафайет' && player.hand.length === 0) {
    const bonus = draw(room,1);
    if (bonus.length) { player.hand.push(bonus[0]); log(room, `${player.name} (Сьюзи Лафайет) берёт карту, потому что у неё закончились карты на руке.`); }
  }
}
function playCard(room, player, card, target) {
  const remove = () => { removeFromHand(player, card); room.discard.push(card); };
  const others = living(room).filter(p => p !== player);
  if (card.name === 'Beer') {
    if (player.hp >= player.maxHp) return 'Здоровье уже полное.';
    remove(); player.hp++;
    log(room, `${player.name} использует Пиво и восстанавливает 1 жизнь.`);
  } else if (card.name === 'BANG!' || (card.name === 'Missed!' && player.character === 'Каламити Джанет')) {
    if (!target?.alive || target === player || target.spectator || distance(room, player, target) > weaponRange(player)) return 'Цель вне дальности оружия.';
    if (player.bangUsed && player.character !== 'Вилли Кид' && !player.table.some(c => c.name === 'Volcanic')) return 'За ход можно сыграть только один БЭНГ!';
    remove(); player.bangUsed = true;
    log(room, `${player.name} стреляет в ${target.name} картой БЭНГ!.`);
    beginReaction(room, 'bang', player, [target], 'BANG!');
  } else if (card.name === 'Gatling') {
    remove(); log(room, `${player.name} использует Гатлинг.`);
    beginReaction(room, 'gatling', player, others, 'Gatling');
  } else if (card.name === 'Indians!') {
    remove(); log(room, `${player.name} разыгрывает «Индейцы!»`);
    beginReaction(room, 'indians', player, others, 'Indians!');
  } else if (card.name === 'Saloon') {
    remove();
    living(room).forEach(p => { if (p.hp < p.maxHp) { p.hp++; io.to(p.id).emit('playerAlert', { title: 'ВАМ ВОССТАНОВИЛИ ЖИЗНЬ!', message: `${player.name} открыл(а) Салун. Вы восстановили 1 жизнь.`, sticky: false, success: true }); } });
    log(room, `${player.name} открывает Салун: живые игроки восстанавливают по 1 жизни.`);
  } else if (card.name === 'Duel') {
    if (!target?.alive || target === player || target.spectator) return 'Выберите другого живого игрока.';
    remove(); log(room, `${player.name} вызывает ${target.name} на дуэль.`);
    beginReaction(room, 'duel', player, [target, player], 'Duel');
  } else if (card.name === 'Panic!' || card.name === 'Cat Balou') {
    if (!target?.alive || target === player || target.spectator || (card.name === 'Panic!' && distance(room, player, target) > 1)) return card.name === 'Panic!' ? 'Выберите живого игрока на расстоянии 1.' : 'Выберите другого живого игрока.';
    if (!target.hand.length) return 'У этого игрока нет карт на руке. Паника и Кот Балу против него недоступны.';
    remove();
    if (card.name === 'Panic!' || card.name === 'Cat Balou') {
      room.pending = { type: 'panicPick', actorId: player.id, targetId: target.id, cardName: card.name };
      room.transferEvent = { id: crypto.randomUUID(), fromId: target.id, toId: player.id, handCount: target.hand.length,
        ownerCards: target.hand.map(c => ({ id:c.id, name:c.name, suit:c.suit, rank:c.rank })), tableCards: target.table.map(c => ({id:c.id,name:c.name,suit:c.suit,rank:c.rank})), selectedIndex: null, targetName: target.name, cardName:card.name };
      log(room, `${player.name} применяет ${cardLabel(card.name)} против ${target.name}. Выбирает карту.`);
      io.to(target.id).emit('playerAlert', { title: 'У вас забирают карту!', message: `${player.name} использует карту «${cardLabel(card.name)}» против вас.`, cardName: card.name, sticky: true });
    }
  } else if (card.name === 'Jail') {
    if (!target?.alive || target === player || target.spectator) return 'Выберите другого живого игрока для Тюрьмы.';
    if (target.role === 'Sheriff') return 'Нельзя посадить Шерифа в Тюрьму.';
    if (target.table.some(c => c.name === 'Jail')) return 'Этот игрок уже находится в Тюрьме.';
    remove(); target.table.push(card);
    io.to(target.id).emit('playerAlert', { title: 'ВАС ПОСАДИЛИ В ТЮРЬМУ!', message: 'Дождитесь своего хода, чтобы попытаться выбраться.', cardName: 'Jail', sticky: false });
    log(room, `${player.name} помещает ${target.name} в Тюрьму.`);
  } else if (['Barrel','Mustang','Scope','Dynamite', ...weapons].includes(card.name)) {
    if (card.name === 'Dynamite' && room.players.reduce((n,p) => n + p.table.filter(c => c.name === 'Dynamite').length, 0) >= 2) return 'В игре уже находятся обе карты Динамита.';
    if (card.name === 'Dynamite' && player.table.some(c => c.name === 'Dynamite')) return 'У вас уже есть Динамит.';
    if (['Barrel','Mustang','Scope'].includes(card.name) && player.table.some(c => c.name === card.name)) return `У вас уже выложена карта «${cardLabel(card.name)}».`; 
    remove();
    if (weapons.includes(card.name)) {
      const oldWeaponIndex = player.table.findIndex(c => weapons.includes(c.name));
      if (oldWeaponIndex >= 0) { const [oldWeapon] = player.table.splice(oldWeaponIndex, 1); room.discard.push(oldWeapon); log(room, `${player.name} заменяет оружие ${oldWeapon.name} на ${card.name}.`); }
    }
    player.table.push(card);
    log(room, `${player.name} выкладывает карту ${card.name}.`);
  } else if (card.name === 'Stagecoach' || card.name === 'Wells Fargo') {
    remove(); const count = card.name === 'Stagecoach' ? 2 : 3;
    player.drawPending = (player.drawPending || 0) + count;
    log(room, `${player.name} использует ${card.name}. Нажмите на колоду ${count} раза, чтобы взять карты по одной.`);
  } else if (card.name === 'Missed!') {
    return 'Промах! используется для защиты от атаки, а не в свой ход.';
  } else return 'Эту карту пока нельзя сыграть.';
  triggerSuzy(room, player);
  return null;
}
function reconnect(socket, data = {}) {
  const room = rooms.get(String(data.code || '').toUpperCase());
  if (!room) return fail(socket, 'Комната не найдена. Возможно, сервер перезапускался.');
  const player = room.players.find(p => p.token === data.token);
  if (!player) return fail(socket, 'Не удалось восстановить место игрока: токен не совпадает.');
  const oldId = player.id;
  const oldSocket = io.sockets.sockets.get(oldId);
  if (oldSocket && oldId !== socket.id) oldSocket.disconnect(true);
  player.id = socket.id;
  player.connected = true;
  if (room.pending?.type === 'group' && room.pending.responses[oldId] !== undefined) { room.pending.responses[socket.id] = room.pending.responses[oldId]; delete room.pending.responses[oldId]; }
  if (room.host === oldId) room.host = socket.id;
  if (data.name) player.name = String(data.name).slice(0, 18);
  socket.join(room.code);
  socket.emit('joined', { code: room.code, token: player.token });
  log(room, `${player.name} вернулся в игру.`);
  sendRoom(room);
}
io.on('connection', socket => {
  socket.on('reconnectRoom', data => reconnect(socket, data));
  socket.on('createRoom', ({ name } = {}) => {
    const code = crypto.randomBytes(3).toString('hex').toUpperCase();
    const token = crypto.randomUUID();
    const player = { id: socket.id, token, name: String(name || 'Ковбой').slice(0,18), connected: true, alive: true, hand: [], table: [], spectator: false };
    const room = { code, host: socket.id, players: [player], started: false, turn: 0, log: [], deck: [], discard: [], winner: null, pending: null };
    rooms.set(code, room);
    socket.join(code);
    socket.emit('joined', { code, token });
    sendRoom(room);
  });
  socket.on('joinRoom', ({ code, name, spectator } = {}) => {
    const room = rooms.get(String(code || '').toUpperCase());
    if (!room) return fail(socket, 'Комната не найдена.');
    if (room.players.length >= 12) return fail(socket, 'Комната заполнена.');
    if (room.started && !spectator) return fail(socket, 'Игра уже началась. Можно войти зрителем.');
    const token = crypto.randomUUID();
    const player = { id: socket.id, token, name: String(name || 'Ковбой').slice(0,18), connected: true, alive: !!spectator ? false : true, hand: [], table: [], spectator: !!spectator };
    room.players.push(player);
    socket.join(room.code);
    socket.emit('joined', { code: room.code, token });
    log(room, `${player.name} ${spectator ? 'присоединился как зритель.' : 'вошёл в салун.'}`);
    sendRoom(room);
  });
  socket.on('startGame', ({ code } = {}) => {
    const room = rooms.get(code);
    if (!room || room.host !== socket.id) return;
    if (!startGame(room)) return fail(socket, 'Для начала нужно 4–7 игроков.');
    sendRoom(room);
  });
  socket.on('drawCards', ({ code } = {}) => {
    const room = rooms.get(code), player = room && findPlayer(room, socket.id);
    if (!room || !player || !player.alive || player.spectator || room.players[room.turn] !== player || room.pending || room.winner) return fail(socket, 'Сейчас нельзя брать карты.');
    const count = player.drawPending || 0;
    if (!count) return fail(socket, 'Вы уже взяли все положенные карты.');
    const cards = draw(room, 1);
    if (cards.length) player.hand.push(cards[0]);
    player.drawPending = Math.max(0, count - 1);
    if (player.character === 'Блэк Джек') {
      if (player.drawStage === 1 && cards[0]) {
        log(room, `${player.name} (Блэк Джек) открывает всем вторую карту: ${cards[0].name} — ${cards[0].rank} ${cards[0].suit}.`);
        if (['♥','♦'].includes(cards[0].suit)) {
          player.drawPending += 1;
          log(room, `${player.name} (Блэк Джек) открыл красную карту и может взять ещё одну карту.`);
          io.to(player.id).emit('playerAlert', { title: 'КРАСНАЯ КАРТА!', message: `Вторая карта — ${cards[0].rank} ${cards[0].suit}. Вы можете взять ещё одну карту из колоды.`, sticky: false, success: true });
        }
      }
      player.drawStage = (player.drawStage || 0) + 1;
    }
    if (!player.drawPending) player.drawStage = 0;
    log(room, cards.length ? `${player.name} берёт одну карту из колоды. Осталось взять: ${player.drawPending}.` : `${player.name} пытается взять карту, но колода пуста.`);
    sendRoom(room);
  });
  socket.on('kitChoose', ({ code, cardIds } = {}) => {
    const room = rooms.get(code), player = room && findPlayer(room, socket.id), q = room?.pending;
    if (!room || !player || q?.type !== 'kit' || q.playerId !== player.id) return fail(socket, 'Сейчас вы не выбираете карты Кита Карлсона.');
    const unique = [...new Set(Array.isArray(cardIds) ? cardIds : [])];
    if (unique.length !== Math.min(2, q.cards.length) || unique.some(id => !q.cards.some(c => c.id === id))) return fail(socket, 'Выберите ровно две карты.');
    const chosen = q.cards.filter(c => unique.includes(c.id));
    const returned = q.cards.find(c => !unique.includes(c.id));
    player.hand.push(...chosen);
    if (returned) room.deck.push(returned);
    room.pending = null;
    log(room, `${player.name} (Кит Карлсон) выбрал две карты; третья возвращена наверх колоды.`);
    sendRoom(room);
  });
  socket.on('sidHeal', ({ code, cardIds } = {}) => {
    const room = rooms.get(code), player = room && findPlayer(room, socket.id);
    if (!room || !player || !player.alive || player.character !== 'Сид Кетчум' || room.pending || room.winner) return fail(socket, 'Сейчас способность Сида Кетчума недоступна.');
    if (player.hp >= player.maxHp) return fail(socket, 'У вас полное здоровье.');
    const ids = [...new Set(Array.isArray(cardIds) ? cardIds : [])];
    if (ids.length !== 2 || ids.some(id => !player.hand.some(c => c.id === id))) return fail(socket, 'Выберите ровно две карты с руки.');
    const discarded = player.hand.filter(c => ids.includes(c.id));
    player.hand = player.hand.filter(c => !ids.includes(c.id)); room.discard.push(...discarded); player.hp++;
    log(room, `${player.name} (Сид Кетчум) сбрасывает две карты и восстанавливает 1 жизнь.`);
    sendRoom(room);
  });
  socket.on('jesseSteal', ({ code, targetId } = {}) => {
    const room = rooms.get(code), player = room && findPlayer(room, socket.id), target = room && findPlayer(room, targetId), q = room?.pending;
    if (!room || !player || q?.type !== 'jesse' || q.playerId !== player.id) return fail(socket, 'Сейчас способность Джесси Джонса недоступна.');
    if (!targetId) { room.pending = null; player.drawPending = 2; log(room, `${player.name} (Джесси Джонс) не нашёл карт на чужих руках и берёт обе карты из колоды.`); sendRoom(room); return; }
    if (!target || target === player || !target.alive || target.connected === false || !target.hand.length) return fail(socket, 'У выбранного игрока нет доступных карт на руке.');
    const index = Math.floor(Math.random() * target.hand.length), [stolen] = target.hand.splice(index, 1);
    triggerSuzy(room, target);
    player.hand.push(stolen);
    room.pending = null;
    player.drawPending = 1;
    log(room, `${player.name} (Джесси Джонс) берёт первую карту из руки игрока ${target.name}; осталось взять одну карту из колоды.`);
    io.to(target.id).emit('playerAlert', { title: 'У вас забирают карту!', message: `${player.name} (Джесси Джонс) берёт случайную карту из вашей руки.`, cardName: 'Jesse Jones', sticky: false });
    sendRoom(room);
  });
  socket.on('panicHover', ({ code, index } = {}) => {
    const room = rooms.get(code), player = room && findPlayer(room, socket.id), q = room?.pending;
    if (!room || !player || q?.type !== 'panicPick' || q.actorId !== player.id) return;
    if (Number.isInteger(index) && index >= 0 && index < (findPlayer(room,q.targetId)?.hand.length || 0)) room.transferEvent.selectedIndex = index;
    else room.transferEvent.selectedIndex = null;
    sendRoom(room);
  });
  socket.on('panicChoose', ({ code, index, cardId } = {}) => {
    const room = rooms.get(code), player = room && findPlayer(room, socket.id), q = room?.pending;
    if (!room || !player || q?.type !== 'panicPick' || q.actorId !== player.id) return fail(socket, 'Сейчас вы не выбираете карту Паники.');
    const target = findPlayer(room, q.targetId);
    if (!target) return fail(socket, 'Игрок не найден.');
    let chosen = null, chosenFromTable = false;
    if (cardId) {
      const i = target.table.findIndex(c => c.id === cardId);
      if (i >= 0) { chosen = target.table.splice(i,1)[0]; chosenFromTable = true; }
    } else if (Number.isInteger(index) && index >= 0 && index < target.hand.length) chosen = target.hand.splice(index,1)[0];
    if (!chosen) return fail(socket, 'Эта карта уже недоступна. Выберите другую.');
    room.pending = null; room.transferEvent = null;
    const method = q.cardName === 'Cat Balou' ? 'Кота Балу' : 'Паники';
    if (q.cardName === 'Cat Balou') room.discard.push(chosen); else player.hand.push(chosen);
    if (!chosenFromTable) triggerSuzy(room, target);
    log(room, `${player.name} использует ${method}: ${target.name} теряет карту «${cardLabel(chosen.name)}»${chosenFromTable ? ' со стола' : ' с руки'}.`);
    io.to(target.id).emit('playerAlert', { title: 'ВЫ ПОТЕРЯЛИ КАРТУ!', message: q.cardName === 'Cat Balou' ? `У вас забрали карту «${cardLabel(chosen.name)}»${chosenFromTable ? ' со стола' : ' с руки'}.` : `У вас забрали карту «${cardLabel(chosen.name)}» с помощью Паники.`, sticky: false });
    sendRoom(room);
  });
  socket.on('drawCheck', ({ code } = {}) => {
    const room = rooms.get(code), player = room && findPlayer(room, socket.id), q = room?.pending;
    if (!room || !player || !q || q.playerId !== player.id || !['jailCheck','dynamiteCheck','barrelCheck'].includes(q.type)) return fail(socket, 'Сейчас проверка не ожидает вашего действия.');
    if (q.checkCard || q.checkOptions) return fail(socket, 'Сначала завершите выбор открытой карты проверки.');
    if (player.character === 'Лаки Дюк') {
      const options = draw(room,2);
      const valid = options.filter(c => {
        if (q.type === 'jailCheck' || q.type === 'barrelCheck') return c.suit === '♥';
        if (q.type === 'dynamiteCheck') return !(c.suit === '♠' && ['2','3','4','5','6','7','8','9'].includes(c.rank));
        return false;
      });
      if (valid.length) {
        q.checkCard = valid[0];
        q.checkSuccess = true;
        q.checkOther = options.find(c => c.id !== valid[0].id) || null;
        q.stage = 'reveal';
        log(room, `${player.name} (Лаки Дюк) выбирает успешную карту из двух открытых.`);
      } else {
        q.checkOptions = options.length ? options : [{id:crypto.randomUUID(),name:'Пусто',suit:'—',rank:'—'}];
        q.stage = 'choose';
      }
    } else {
      const check = draw(room,1)[0];
      q.checkCard = check || {id:crypto.randomUUID(),name:'Пусто',suit:'—',rank:'—'};
      q.stage = 'reveal';
    }
    sendRoom(room);
  });
  socket.on('chooseCheck', ({ code, cardId } = {}) => {
    const room=rooms.get(code), player=room&&findPlayer(room,socket.id), q=room?.pending;
    if(!room||!player||!q||q.playerId!==player.id||!Array.isArray(q.checkOptions)) return fail(socket,'Сейчас нельзя выбирать карту проверки.');
    const chosen=q.checkOptions.find(c=>c.id===cardId); if(!chosen) return fail(socket,'Выберите одну из открытых карт.');
    q.checkCard=chosen; q.checkOther=q.checkOptions.find(c=>c.id!==cardId)||null; q.checkSuccess=false; q.checkOptions=null; q.stage='reveal'; sendRoom(room);
  });
  socket.on('continueTurnCheck', ({ code } = {}) => {
    const room=rooms.get(code), player=room&&findPlayer(room,socket.id), q=room?.pending;
    if(!room||!player||q?.type!=='turnResult'||q.playerId!==player.id) return fail(socket,'Нет результата проверки для подтверждения.');
    room.pending=null; finishTurnStart(room,player); sendRoom(room);
  });
  socket.on('confirmCheck', ({ code } = {}) => {
    const room=rooms.get(code), player=room&&findPlayer(room,socket.id), q=room?.pending;
    if(!room||!player||!q||q.playerId!==player.id||!['jailCheck','dynamiteCheck','barrelCheck'].includes(q.type)||!q.checkCard) return fail(socket,'Нет открытой карты проверки.');
    const check=q.checkCard; room.discard.push(check); if(q.checkOther) room.discard.push(q.checkOther);
    if (q.type === 'barrelCheck') {
      log(room, `${player.name} проверяет Бочку: ${check.suit} ${check.rank}.`);
      const target=q.targets[q.index]; room.pending.type='bang'; delete room.pending.playerId; delete room.pending.checkCard; delete room.pending.stage;
      if(check.suit==='♥'){ log(room, `${player.name} успешно уклоняется от БЭНГ! благодаря Бочке.`); room.pending.index++; room.pending.barrelChecked=false; advanceReaction(room); } else { log(room, `${player.name} не уклонился от БЭНГ! и должен ответить Промахом! или принять урон.`); }
    } else if (q.type === 'dynamiteCheck') {
      room.pending = null;
      resolveDynamiteCheck(room, player, check);
    } else {
      const jailIndex = player.table.findIndex(c => c.id === q.cardId && c.name === 'Jail');
      if (jailIndex >= 0) { const [jail] = player.table.splice(jailIndex,1); room.discard.push(jail); }
      room.pending = null;
      if (check?.suit === '♥') {
        log(room, `${player.name} вытянул ${check.suit} ${check.rank}. Удалось сбежать из Тюрьмы — ход продолжается.`);
        io.to(player.id).emit('playerAlert', { title: 'УДАЛОСЬ СБЕЖАТЬ!', message: 'Черви! Вы выходите из Тюрьмы и продолжаете ход.', cardName: 'Jail', sticky: false, success: true });
        beginTurnDraw(room, player);
      } else {
        log(room, `${player.name} вытянул ${check ? `${check.suit} ${check.rank}` : 'пустую колоду'}. Сбежать не получилось — ход пропущен.`);
        io.to(player.id).emit('playerAlert', { title: 'УПС! СБЕЖАТЬ НЕ ПОЛУЧИЛОСЬ', message: 'Вы остаетесь в Тюрьме на этот ход. Ваш ход пропущен.', cardName: 'Jail', sticky: false });
        nextTurn(room);
      }
    }
    sendRoom(room);
  });

  socket.on('playCard', ({ code, cardId, targetId } = {}) => {
    const room = rooms.get(code), player = room && findPlayer(room, socket.id);
    const target = room && findPlayer(room, targetId);
    if (!room || !player || !player.alive || player.spectator || room.winner || room.pending) return fail(socket, 'Сейчас нельзя сыграть карту.');
    const card = player.hand.find(c => c.id === cardId);
    if (!card) return fail(socket, 'Карты нет на руке.');
    const isFreeBeer = card.name === 'Beer' && player.hp < player.maxHp;
    if ((player.drawPending || 0) > 0) return fail(socket, 'Сначала возьмите карты из колоды.');
    if (room.players[room.turn] !== player && !isFreeBeer) return fail(socket, 'Сейчас не ваш ход.');
    const error = playCard(room, player, card, target);
    if (error) return fail(socket, error);
    checkWinner(room);
    socket.emit('cardPlayed', { cardId, targetId });
    sendRoom(room);
  });
  socket.on('reaction', ({ code, cardId, accept } = {}) => {
    const room = rooms.get(code), player = room && findPlayer(room, socket.id), q = room?.pending;
    if (!room || !player || !q || (q.type === 'group' ? (!q.targets.includes(player) || q.responses[player.id] !== undefined) : (!q.targets || q.targets[q.index] !== player))) return fail(socket, 'Сейчас от вас не ожидают ответа.');
    if (q.type === 'save') {
      if (accept) {
        const source = findPlayer(room, q.sourceId);
        eliminate(room, player, source);
        log(room, `${player.name} не использует Пиво и выбывает.`);
      } else {
        const beer = player.hand.find(c => c.id === cardId && c.name === 'Beer');
        if (!beer) return fail(socket, 'Выберите Пиво, чтобы остаться в игре, или откажитесь от спасения.');
        removeFromHand(player, beer);
        room.discard.push(beer);
        triggerSuzy(room, player);
        player.hp = 1;
        log(room, `${player.name} использует Пиво и остаётся в игре.`);
      }
      const resume = q.resume;
      room.pending = null;
      if (resume?.type === 'groupHits') resolveGroupHits(room, resume.group, resume.nextIndex);
      else if (resume?.type === 'dynamiteTurn') { const savedPlayer=findPlayer(room,resume.playerId); if(savedPlayer?.alive) queueTurnCheckResult(room,savedPlayer,resume.title||'УПС! ДИНАМИТ ВЗОРВАЛСЯ!',resume.message||'Вы потеряли 3 жизни.',false); }
      else if (resume) {
        room.pending = resume;
        if (room.pending.type === 'duel') room.pending = null;
        else { room.pending.index++; room.pending.requiredCount = 1; room.pending.collected = 0; advanceReaction(room); }
      }
    } else if (q.type === 'group') {
      if (!q.targets.includes(player) || q.responses[player.id] !== undefined) return fail(socket, 'Ответ уже принят или сейчас не ожидается.');
      const required = q.attackType === 'gatling' ? 'Missed!' : 'BANG!';
      let outcome = 'hit';
      if (!accept) {
        const allowed = [required];
        if (player.character === 'Каламити Джанет') allowed.push(required === 'BANG!' ? 'Missed!' : 'BANG!');
        const card = player.hand.find(c => c.id === cardId && allowed.includes(c.name));
        if (!card) return fail(socket, `Для защиты нужна карта ${required === 'BANG!' ? 'БЭНГ!' : 'Промах!'}.`);
        removeFromHand(player, card); room.discard.push(card); triggerSuzy(room, player); outcome = 'dodged';
        log(room, `${player.name} защищается картой ${card.name === 'BANG!' ? 'БЭНГ!' : 'Промах!'}.`);
      } else log(room, `${player.name} принимает последствие атаки.`);
      q.responses[player.id] = outcome;
      if (q.targets.every(t => !t.alive || q.responses[t.id] !== undefined)) {
        const group = q;
        room.pending = null;
        resolveGroupHits(room, group);
      }
    } else if (q.type === 'duel') {
      const source = findPlayer(room, q.sourceId);
      if (accept) {
        room.pending = null;
        log(room, `${player.name} проигрывает дуэль и теряет 1 жизнь.`);
        damage(room, player, source);
        if (room.pending?.type === 'save') room.pending.resume = null;
      } else {
        const duelAllowed = player.character === 'Каламити Джанет' ? ['BANG!','Missed!'] : ['BANG!'];
        const card = player.hand.find(c => c.id === cardId && duelAllowed.includes(c.name));
        if (!card) return fail(socket, 'Для продолжения дуэли нужна карта БЭНГ!' + (player.character === 'Каламити Джанет' ? ' или Промах! по способности персонажа.' : '.'));
        removeFromHand(player, card); room.discard.push(card); triggerSuzy(room, player);
        log(room, `${player.name} отвечает ${card.name === 'Missed!' ? 'Промахом! (способность Каламити Джанет)' : 'БЭНГ!'} в дуэли.`);
        q.index = q.index === 0 ? 1 : 0;
      }
    } else {
      const required = ['bang','gatling'].includes(q.type) ? 'Missed!' : 'BANG!';
      if (accept) finishCurrentReaction(room, false);
      else {
        const allowed = [required];
        if (player.character === 'Каламити Джанет') allowed.push(required === 'BANG!' ? 'Missed!' : 'BANG!');
        const card = player.hand.find(c => c.id === cardId && allowed.includes(c.name));
        if (!card) return fail(socket, `Для защиты нужна карта ${required === 'BANG!' ? 'БЭНГ!' : 'Промах!'}${player.character === 'Каламити Джанет' ? ' (или взаимозаменяемая карта по способности)' : ''}.`);
        removeFromHand(player, card);
        room.discard.push(card);
        log(room, `${player.name} защищается картой ${card.name === 'BANG!' ? 'БЭНГ!' : 'Промах!'}.`);
        const needed = q.type === 'bang' && player.character === 'Слэб Киллер' ? 2 : 1;
        q.requiredCount = needed;
        q.collected = (q.collected || 0) + 1;
        if (q.collected >= needed) finishCurrentReaction(room, true);
        else log(room, `${player.name} должен сбросить ещё одну карту «Промах!» против Слэба Киллера.`);
      }
    }
    checkWinner(room);
    sendRoom(room);
  });
  socket.on('endTurn', ({ code } = {}) => {
    const room = rooms.get(code), player = room && findPlayer(room, socket.id);
    if (!room || !player || room.players[room.turn] !== player || room.pending || room.winner) return fail(socket, 'Сейчас нельзя завершить ход.');
    if ((player.drawPending || 0) > 0) return fail(socket, 'Сначала возьмите карты из колоды.');
    if (player.hand.length > player.hp) return fail(socket, `Сбросьте лишние карты: оставьте не больше ${player.hp}.`);
    player.discardLocked = false;
    log(room, `${player.name} закончил(а) ход.`);
    nextTurn(room);
    sendRoom(room);
  });
  socket.on('discard', ({ code, cardId } = {}) => {
    const room = rooms.get(code), player = room && findPlayer(room, socket.id);
    if (!room || !player || !player.alive || player.spectator || room.winner || room.pending) return fail(socket, 'Сейчас нельзя сбросить карту.');
    const index = player.hand.findIndex(c => c.id === cardId);
    if (index < 0) return fail(socket, 'Выберите карту из руки.');
    const [card] = player.hand.splice(index, 1);
    room.discard.push(card);
    triggerSuzy(room, player);
    player.discardLocked = false;
    log(room, `${player.name} сбрасывает карту ${card.name} и до конца своего хода больше не может играть карты.`);
    sendRoom(room);
  });
  socket.on('removePlayer', ({ code, playerId } = {}) => {
    const room = rooms.get(code);
    if (!room || room.host !== socket.id || room.pending) return;
    const index = room.players.findIndex(p => p.id === playerId);
    if (index < 0 || room.players[index].id === socket.id) return;
    const [removed] = room.players.splice(index, 1);
    const oldSocket = io.sockets.sockets.get(removed.id);
    oldSocket?.emit('removed');
    oldSocket?.leave(code);
    log(room, `${removed.name} удалён хозяином комнаты.`);
    if (room.started) {
      if (index < room.turn) room.turn--;
      else if (index === room.turn) {
        room.turn = (room.turn - 1 + room.players.length) % room.players.length;
        nextTurn(room);
      }
    }
    sendRoom(room);
  });
  socket.on('leaveRoom', ({ code } = {}) => {
    const room = rooms.get(code), player = room && findPlayer(room, socket.id);
    if (!room || !player) return;
    player.connected = false;
    socket.leave(code);
    log(room, `${player.name} вышел из сети. Место игрока сохранено.`);
    if (room.pending?.type === 'group' && room.pending.targets.includes(player) && room.pending.responses[player.id] === undefined) {
      room.pending.responses[player.id] = 'hit';
      if (room.pending.targets.every(t => !t.alive || room.pending.responses[t.id] !== undefined)) { const group = room.pending; room.pending = null; resolveGroupHits(room, group); }
    } else if (room.pending && room.pending.type !== 'group' && room.pending.targets?.[room.pending.index] === player) {
      advanceReaction(room);
    }
    if (room.started && room.players[room.turn] === player && !room.pending && !room.winner) nextTurn(room);
    sendRoom(room);
  });
  socket.on('disconnect', () => {
    for (const room of rooms.values()) {
      const player = findPlayer(room, socket.id);
      if (player && player.connected !== false) {
        player.connected = false;
        log(room, `${player.name} потерял соединение и вышел из сети. Место игрока сохранено.`);
        if (room.pending?.type === 'group' && room.pending.targets.includes(player) && room.pending.responses[player.id] === undefined) {
          room.pending.responses[player.id] = 'hit';
          if (room.pending.targets.every(t => !t.alive || room.pending.responses[t.id] !== undefined)) { const group = room.pending; room.pending = null; resolveGroupHits(room, group); }
        } else if (room.pending && room.pending.type !== 'group' && room.pending.targets?.[room.pending.index] === player) {
          advanceReaction(room);
        }
        if (room.started && room.players[room.turn] === player && !room.pending && !room.winner) nextTurn(room);
        sendRoom(room);
      }
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`BANG! Online running on port ${PORT}`));
