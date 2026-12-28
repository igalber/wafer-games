import { tellFresh } from './fresh'; // First: the others read what it leaves.
import { achievements, award, countPause } from './achievements';
import { setMuted, unlockAudio } from './audio';
import './shrink'; // For scripts, until the upgrades call it.
import { defense, runText, strollers } from './defense';
import { clock, describe, type ModeName, reportTime, track } from './diagnostics';
import { olympics } from './olympics';
import { applySettings, BUILD, optionsButton, refillOptions, showSettings } from './options';
import { practice } from './practice';
import { progress } from './progress';
import { reportButton } from './report';
import { refreshSettings } from './settings';
import { shareButtons } from './share';
import { $ } from './dom';
import { bays, camera, canvas, isPortrait, type Mode, renderer, scene, shared, tools } from './stage';
import { drop, follow, read, readNumber, SAVED, write } from './storage';
import { RELEASE } from './world';
import { endHint, levelled, startSync, sync, takeOver } from './sync';
import { showTotals } from './totals';
import { tree } from './tree';

/* Shell: the menu, choosing a mode, and passing input and time to it. */

const pause = $('pause'), menu = $('menu'), resume = $('resume'), mute = $('mute');
let mode: Mode = defense;
/** Whether a game has been started since the page was opened. */
let playing = false;
const paused = () => !menu.hidden;
/** Whether what the player has reached may change now. */
const free = () => !playing || !!mode.between?.();
const modeName = (): ModeName => (mode === olympics ? 'olympics' : mode === practice ? 'practice' : 'defense');

/** What has been reached so far, on the menu. */
function showRecords() {
  $('menu-score').textContent = `Best ${readNumber(SAVED.score.name)}`;
  $('menu-far').textContent = `Best ${readNumber(SAVED.metres.name).toFixed(1)} m`;
  $('menu-streak').textContent = `Best streak ${readNumber(SAVED.streak.name)}`;
  achievements.count();
}
function openMenu() {
  mode.cancel();
  showRecords();
  showTotals();
  menu.hidden = false;
  resume.hidden = !playing;
  pause.hidden = true;
  // The shop or the game-over panel may be open underneath.
  mode.hud.hidden = shared.hint.hidden = true;
}
/** A pause that the player asked for, unlike one of the sync. */
function playerPause() {
  if (mode === defense) countPause();
  openMenu();
}
function closeMenu() {
  endHint();
  menu.hidden = true;
  pause.hidden = mode.hud.hidden = shared.hint.hidden = false;
}
function leave(next: Mode) {
  reportTime(modeName());
  mode.stop();
  mode.root.visible = false;
  mode.hud.hidden = true;
  mode = next;
  mode.root.visible = true;
}
/** Ends the game that is paused, as if the page had just been opened. */
function restart() {
  leave(defense);
  playing = false;
  resize();
  defense.start();
  openMenu();
}
function play(next: Mode) {
  leave(next);
  if (takeOver()) applySettings(); // From another device, during the last game.
  playing = true;
  canvas.style.cursor = 'default';
  resize();
  closeMenu(); // Before the start, so that the mode can measure its HUD.
  mode.start();
  track('play', {}, modeName());
}
$('play-defense').addEventListener('click', () => play(defense));
$('play-olympics').addEventListener('click', () => play(olympics));
$('play-practice').addEventListener('click', () => play(practice));
pause.addEventListener('click', playerPause);
resume.addEventListener('click', closeMenu);

shareButtons($('menu-share'), () => 'Zombies in bunny suits have breached the fab, and I am the robot throwing wafers at them. Try it:');

function modeText() {
  if (mode === olympics) return 'Olympics';
  if (mode === practice) return `Practice, ${$('closed').textContent} errors closed`;
  return `Zombie attack, ${runText()}`;
}
reportButton($('open-tfs'), () => [
  `Build: ${BUILD}`,
  `Mode: ${playing ? modeText() : 'not started'}`,
  `Best: ${readNumber(SAVED.score.name)} points, ${readNumber(SAVED.metres.name).toFixed(1)} m, streak ${readNumber(SAVED.streak.name)}`,
  `Progress: ${progress.count} upgrades, ${progress.ram} GB${progress.cheating ? ', cheating' : ''}`,
  `Screen: ${innerWidth}x${innerHeight} at ${devicePixelRatio}`,
  `Browser: ${navigator.userAgent}`,
].join('\n'));

describe(() => ({
  release: RELEASE,
  badges: achievements.earned,
  upgrades: progress.bought,
  score: readNumber(SAVED.score.name), metres: readNumber(SAVED.metres.name), streak: readNumber(SAVED.streak.name),
}));
// The last event that a phone reliably gives before the page is closed.
document.addEventListener('visibilitychange', () => { if (document.hidden) reportTime(modeName()); });

const muted = () => read(SAVED.muted.name) !== null;
function showMuted() {
  setMuted(muted());
  mute.textContent = muted() ? 'Unmute' : 'Mute';
  mute.setAttribute('aria-pressed', String(muted()));
}
function silence(m: boolean) {
  if (m) write(SAVED.muted.name, 'yes');
  else drop(SAVED.muted.name);
  showMuted();
}
showMuted();
mute.addEventListener('click', () => silence(!muted()));
optionsButton($('open-options'), { heard: () => silence(false), reframe: resize, restart });

/* ---------- Input ---------- */
// Browsers only allow sound after a gesture, whatever it lands on.
for (const type of ['pointerdown', 'pointerup', 'keydown']) addEventListener(type, unlockAudio, { capture: true });
canvas.addEventListener('pointerdown', (e) => {
  if (!e.isPrimary || paused()) return;
  canvas.setPointerCapture(e.pointerId);
  mode.down(e);
});
canvas.addEventListener('pointermove', (e) => { if (e.isPrimary && !paused()) mode.move(e); });
canvas.addEventListener('pointerup', (e) => { if (e.isPrimary && !paused()) mode.up(e); });
canvas.addEventListener('pointercancel', () => mode.cancel());
// The tip takes taps and swipes for itself (`dismiss.ts`), but the mouse passing over it still points at what is behind.
shared.hint.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' && !e.buttons && !paused()) mode.move(e); });
// Escape pauses, and goes on. The others are up to the mode; those of the browser, such as Ctrl+R, stay its own.
addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (document.querySelector('dialog[open]')) return; // Escape closes the dialog only, even when the focus has left it.
  if (e.key !== 'Escape') {
    if (!paused() && !e.ctrlKey && !e.altKey && !e.metaKey) mode.key?.(e.code);
    return;
  }
  if (!paused()) playerPause();
  else if (playing) closeMenu();
});

/* ---------- Loop ---------- */
function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  const portrait = isPortrait();
  camera.fov = portrait ? 68 : 50;
  camera.updateProjectionMatrix();
  mode.resize(portrait);
}
addEventListener('resize', resize);

/* ---------- Other tabs ---------- */
/** Another tab has saved something, or may have. It is shown here at once, but upgrades count only from the next run on. */
function catchUp(e?: StorageEvent) {
  if (!follow(e)) return; // It was all erased, so this page is loaded again.
  if (!e || e.key === SAVED.options.name) {
    refreshSettings();
    showSettings();
    resize(); // For another camera.
  }
  showMuted();
  refillOptions();
  if (free()) {
    progress.renew();
    tree.refresh();
  }
  if (paused()) showRecords();
}
addEventListener('storage', catchUp);
// The browser may keep a page aside, and show it again as it was.
addEventListener('pageshow', (e) => { if (e.persisted) catchUp(); });

olympics.root.visible = practice.root.visible = false;
scene.add(defense.root, olympics.root, practice.root);
// Behind the first menu the robot waits for its first FOUP.
resize();
defense.start();
openMenu();

let last = 0;
function frame(now: number) {
  const gap = (now - last) / 1000, dt = Math.min(Math.max(0, gap), 0.05);
  last = now;
  if (!paused() || !playing) {
    if (!playing) strollers.update(dt); // First, as the mode draws them.
    mode.update(dt);
    bays.update(dt);
    tools.tick(dt);
  }
  if (!paused()) clock(gap);
  tools.focus(camera);
  renderer.render(scene, camera);
}

/** Compiles the shaders of both modes and draws the first frames, the slowest ones, while the loading screen still covers them. */
async function prepare() {
  // The limit is for a graphics driver that never reports back; the first frame then compiles whatever is missing.
  await Promise.race([renderer.compileAsync(scene, camera), new Promise((done) => setTimeout(done, 8000))]);
  last = performance.now();
  // The graphics card may only finish the work of the first frame during the next ones.
  await new Promise<void>((done) => {
    let frames = 0;
    renderer.setAnimationLoop((now) => {
      frame(now);
      if (++frames === 4) done();
    });
  });
}
// Opening the privacy page from the menu.
document.querySelector('#privacy a')?.addEventListener('click', () => award('rh'));

/** Resolves when the game can be played; see boot.ts. */
export const ready = prepare();
startSync({
  ready,
  free,
  pause() { if (!paused()) openMenu(); },
  changed() {
    applySettings();
    if (!playing || !mode.between?.()) return restart();
    mode.renew?.();
    resize(); // For another camera.
    showRecords();
  },
});
void Promise.all([ready, levelled]).then(() => tellFresh(() => void sync()));
