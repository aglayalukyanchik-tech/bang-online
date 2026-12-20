# BANG! Online

A small real-time browser multiplayer implementation inspired by the classic BANG! card game.

## Run locally
1. Install Node.js 18 or newer.
2. In this folder run:
   ```bash
   npm install
   npm start
   ```
3. Open http://localhost:3000 in a browser.
4. For friends on the same Wi-Fi, share your computer's local network address and port 3000.
5. For friends playing from different homes, deploy this Node app to a host that supports persistent WebSocket connections (for example Render, Railway, Fly.io, or a VPS), then share the public URL.

## How to play
- Create a room, share the six-character room code, and have 4–7 people join.
- The room creator starts the game.
- Roles are private; only the Sheriff is publicly revealed.
- Select a card, choose a target where required, and play it. End your turn to discard down to your current life total.
- Each player draws two cards at the start of their turn.

## Important implementation notes
This is a playable starter version, not a certified tournament-rules implementation. It includes rooms, secret roles, turn ownership, core card actions, health, weapons, distance, elimination, and win checks. Some detailed official rules and character powers are simplified; in particular, Jail/Dynamite timing, full Duel response windows, Barrel checks, character-specific exceptions, and some exact card distributions need further implementation/testing before claiming full rules parity. Never expose a player's private hand or role to other players; the server sends each player a separate private state.
