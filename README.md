# Snake Planet

Classic Snake on a small clay planet, seen from above. Built with three.js and the [claymation](https://github.com/fournarin/claymation) kit.

## Run it

Needs Node 22 or newer. There is nothing to install.

    npm start      # http://localhost:5173
    npm test       # the rules

## Put it on your domain

Upload **everything inside `site/`** to your web host. It is plain static files: no build step, no server code, and nothing loaded from other sites. It works at the root of a domain or in a subfolder, and must be served over http(s), not opened as a file.

- **Netlify or Cloudflare Pages:** drag the `site` folder onto a new project, then add your domain in its settings.
- **Vercel or a git-connected host:** no build command, output directory `site`.
- **cPanel or FTP:** copy the contents of `site/` into `public_html/`.

For link previews, change `og:image` in `site/index.html` to the full address, for example `https://your-domain.com/og.jpg`.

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
