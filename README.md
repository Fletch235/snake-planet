# Snake Planet

Classic Snake on a small clay planet, seen from above. Built with three.js and the [claymation](https://github.com/fournarin/claymation) kit.

**Play it at [snake.fletcherstuart.com](https://snake.fletcherstuart.com)**

## Change it

| File | What is in it |
| --- | --- |
| `site/game/logic.js` | The rules: grid size, speed (`stepTime`), points, stars, obstacles |
| `site/game/scene.js` | Everything made of clay: planet, snake, sky, camera |
| `site/game/main.js` | Keys, swipes, score, cards |
| `site/game/sound.js` | Sounds |
| `site/clay/`, `site/vendor/` | The claymation kit and three.js 0.162.0, unmodified. Keep that three.js version |

Add `?seed=7` to the address to play the same planet every time.

The kit and three.js are MIT licensed and the Baloo 2 font is under the SIL Open Font License. Their licence files are included.
