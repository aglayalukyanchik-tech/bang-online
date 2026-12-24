# BANG! Online — v10 update notes

This update is based on the user's v9 project archive and retains the existing game files and rules, with the following changes:

- Mobile game table uses a radial seating layout (no grid/flex fallback); player cards remain full-sized for the mobile design and the central table remains visible.
- At game start, each player receives a private two-step intro: role and objective first, then character name and ability. Both are dismissed by tapping the button.
- The player's work area permanently shows their own role above their character ability card and table-card status.
- Black Jack's second drawn card is publicly revealed in the action log; a red second card triggers a private prompt that another card may be drawn.
- Jesse Jones chooses between drawing the first card from the deck or taking a random card from another player's hand. The player list shows hand counts, weapon, and table statuses.
- Pedro Ramirez is removed from the character pool and its obsolete draw path is removed.
- Kit Carlson remains: choose two of three, return the third to the top of the deck.
- Lucky Duke automatically uses a successful card among the two revealed check cards; if neither passes, the player chooses.
- Sid Ketchum's two-card healing ability is available outside their turn, whenever health is missing and no other pending interaction is active.
- Slab the Killer's target is explicitly told that two Missed! cards are required against his BANG!.
- Vulture Sam receives all cards from an eliminated player's hand and table, with a private notification naming the eliminated player.
- Suzy Lafayette now also triggers when her last hand card is discarded or taken from her hand.

## Validation

- `node --check server.js` passed.
- `node --check public/app.js` passed.
- `npm test` passed using the updated smoke test.
- A real browser screenshot test could not be completed in this environment; the mobile CSS and position logic are included, but visual verification on an actual phone remains necessary.
