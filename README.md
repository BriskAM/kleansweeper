<img src="assets/icon.svg" width="72" height="72" alt="">

# KleanSweeper

A calm, smooth Minesweeper for phones and browsers. Free, open source, no ads, no account, and it works offline.

**Play:** https://briskam.github.io/kleansweeper/

## What makes it different

- **No guessing by default.** Every board is checked by a solver before you see it, so logic is always enough. Very dense custom boards can fail this check, and the game tells you when that happens. Classic mode gives you fully random boards.
- **Harder means more thinking.** The game makes several fair boards and keeps the one that suits the level: gentle for Easy, the most demanding for Hard and Extreme.
- **Hints that teach.** A hint first shows you where to look, then why, and only then the answer.
- **Learn from a loss.** After a mine, the game shows what could have been worked out, step by step, and lets you play on from there.
- **Practice.** 35 short puzzles that each need one idea, from finished numbers to counting the last mines, and new ones after that.
- **Watch and send.** See a finished game again in a few seconds, with your longest thoughts marked, and send it as a link. The whole game is in the link.
- **Unusual boards.** Hearts, rings and other shapes, hexagons, a board whose opposite edges touch, and a Möbius strip that turns upside down each time you go round. All of them can be solved without guessing.
- **Made for thumbs.** Tap to dig, hold to flag, tap a number to finish its neighbours, drag and pinch to move around.
- **Your progress stays with you.** Games resume where you left them. Everything is kept on your device and fits in one export file.
- **Share a board.** A link holds the whole board, so a friend can race you on the same one.
- **Earn your hints.** Wins pay hints, and harder levels pay more. Pause an Extreme game, win a Medium, and spend what you earned. Unlimited hints is one switch away.
- **Irregular boards.** Hearts, rings, moons, cats, lakes and random islands, still solvable without guessing.
- **Daily board.** One shaped board a day, the same for everyone with the same date, with a streak.
- **Make it yours.** Ten soft themes, each with a light and a dark version, your own colours, optional grid lines, four corner styles, and a choice of mine and flag shapes. The browser tab icon follows your choice.
- **Soft sounds.** Digs play wooden notes that climb as an area opens. Switch them on in Settings.
- **Any screen.** Phone, tablet and PC layouts, with touch, mouse wheel and full keyboard play.

## Install as an app

- **iPhone and iPad:** open the link in Safari, tap Share, then Add to Home Screen.
- **Android:** open the link in Chrome, open the menu, then choose Install or Add to Home screen.

## Development

```sh
npm install
npm run dev      # start the game locally
npm test         # rules, solver and board generator
npm run e2e      # full games in Chromium and WebKit
npm run check    # types
npm run build    # static site in dist/
```

The first browser test run needs `npx playwright install chromium webkit`.

| Folder | What is in it |
|---|---|
| `src/core` | Rules, solver, generator and hints. Plain TypeScript with no browser code, apart from the small worker wrapper |
| `src/render` | Canvas board, camera, springs and touch input |
| `src/state` | Levels, saved progress and the generator worker |
| `src/ui` | Small interface parts |

Planned features and the hint economy are in [docs/IDEAS.md](docs/IDEAS.md).

## Licence

[GPL-3.0-or-later](LICENSE). The Figtree font is under the SIL Open Font License.
