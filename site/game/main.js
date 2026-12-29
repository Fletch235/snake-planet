// The page round the game: keys, swipes, score, cards and sound. The rules are in logic.js, the clay in scene.js.
import { createSounds } from './sound.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const touch = matchMedia('(pointer: coarse)').matches, calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const sound = createSounds();
const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* blocked: it just will not stick */ } } };

let stage;
try {
  const [{ mountStage }, scene] = await Promise.all([import('../clay/stage/stage.js'), import('./scene.js')]);
  stage = await mountStage({ scene, canvas: $('game'), params, overrides: { calm }, maxPixels: touch ? 1.3e6 : 2.2e6 });
} catch (e) {
  $('loading').textContent = /webgl/i.test(e?.message) ? 'This game draws with WebGL, which this browser has turned off. Try another browser, or turn on hardware acceleration.' : 'The game could not load. Reload the page to try again.';
  throw e;
}
const live = stage.live;
$('loading').remove();

let best = Number(store.get('snake-planet-best')) || 0, state = 'title', shown = 0;      // title, play, paused, over
$('best').textContent = best;

const card = (html, middle = false) => { $('card').innerHTML = html; $('card').hidden = !html; $('card').classList.toggle('middle', middle); };
const how = touch ? 'Swipe to steer.' : 'Steer with the arrow keys or W A S D.';
const title = () => {
  state = 'title'; live.title(); $('hud').hidden = true;
  card(`<p>${how} Eat the apples, dodge the trees, don’t bite your tail.</p><button class="go" data-do="play">Play</button>`);
  calm ? stage.pause() : stage.play();
};
const begin = () => {
  sound.unlock(); live.play(params.has('seed') ? Number(params.get('seed')) : undefined);
  state = 'play'; shown = 0; $('score').textContent = 0; $('hud').hidden = false; card(''); document.activeElement?.blur(); stage.play();
};
const pause = () => {
  if (state !== 'play' || live.game.state !== 'playing') return;
  state = 'paused'; stage.pause();
  card(`<h2>Paused</h2><p>${how}</p><button class="go" data-do="resume">Keep going</button><button class="plain" data-do="title">Back to the title</button>`, true);
};
const resume = () => { if (state !== 'paused') return; state = 'play'; card(''); document.activeElement?.blur(); sound.unlock(); stage.play(); };
const crashed = () => {
  state = 'over'; const { score, cause } = live.game, isBest = score > best;
  if (isBest) { best = score; store.set('snake-planet-best', best); $('best').textContent = best; sound.play('best'); }
  setTimeout(() => {
    if (state !== 'over') return;
    const what = { self: 'You bit your tail', obstacle: 'Bonk!', won: 'You filled the planet!' }[cause];
    card(`<h2>${what}</h2><span class="big">${score}</span><p>${isBest ? 'Your best yet.' : `Your best is ${best}.`}</p><button class="go" data-do="play">Play again</button>`, true);
  }, 1300);
};

const act = { play: begin, resume, title };
$('card').addEventListener('click', (e) => act[e.target.closest('[data-do]')?.dataset.do]?.());
$('pause').addEventListener('click', pause);
const ICON = 'M3 9v6h4l6 5V4L7 9z';
const drawMute = () => { $('mute').innerHTML = `<svg viewBox="0 0 24 24"><path d="${ICON}"/><path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" d="${sound.muted ? 'M16.5 9.5l5 5m0-5l-5 5' : 'M16 9a4 4 0 0 1 0 6M18.5 6a8 8 0 0 1 0 12'}"/></svg>`; $('mute').setAttribute('aria-label', sound.muted ? 'Turn sound on' : 'Turn sound off'); };
const mute = () => { sound.toggle(); sound.unlock(); drawMute(); $('mute').blur(); };
$('mute').addEventListener('click', mute); drawMute();

const steer = (cmd) => { if (state === 'play' && live.press(cmd)) sound.play('turn'); };
const KEYS = { ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right' };
addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const cmd = KEYS[e.code], onButton = e.target.closest?.('button');
  if (cmd) { e.preventDefault(); if (!e.repeat) steer(cmd); return; }
  if (e.repeat) return;
  if (e.code === 'KeyM') mute();
  else if (e.code === 'KeyP' || e.code === 'Escape') state === 'paused' ? resume() : pause();
  else if ((e.code === 'Space' || e.code === 'Enter') && !onButton) {
    e.preventDefault();
    if (state === 'play') { if (e.code === 'Space') pause(); } else if (state === 'paused') resume(); else if (!$('card').hidden) begin();
  }
});

// A swipe turns as soon as it is long enough, without waiting for the finger to lift, and can carry on into the next.
let from = null;
const canvas = $('game');
canvas.addEventListener('pointerdown', (e) => { sound.unlock(); if (e.isPrimary) { from = [e.clientX, e.clientY]; try { canvas.setPointerCapture(e.pointerId); } catch { /* already lifted */ } } });
canvas.addEventListener('pointermove', (e) => {
  if (!from || !e.isPrimary) return;
  const dx = e.clientX - from[0], dy = e.clientY - from[1];
  if (Math.hypot(dx, dy) < 22) return;
  from = [e.clientX, e.clientY]; steer(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up');
});
for (const type of ['pointerup', 'pointercancel']) canvas.addEventListener(type, (e) => { if (e.isPrimary) from = null; });

document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
addEventListener('blur', pause);

const watch = () => {
  requestAnimationFrame(watch);
  const g = live.game;
  for (const e of live.heard.splice(0)) if (state === 'play') { sound.play(e, g.eaten); if (e === 'crash' || e === 'won') crashed(); }
  if ((state === 'play' || state === 'over') && g.score !== shown) {
    shown = g.score; const s = $('score'); s.textContent = shown; s.classList.remove('pop'); void s.offsetWidth; s.classList.add('pop');
  }
};
title(); watch();
