import { setVolume, sfx } from './audio';
import { chooseBoard, joinByName, nameOf, onBoard, renewBoard, setBoard, updateBoard } from './board';
import { EFFECTS, type Effect, effectOf } from './cheats';
import { COUNTRIES, acceptCountry, flagOf } from './countries';
import { NODES } from './balance';
import { chooseStats, eraseStats, forgetAll, statsChoice } from './diagnostics';
import { NAME_LENGTH, nameProblem, tidyName } from './names';
import { write } from './formula';
import { nodesKnown, progress, wipe } from './progress';
import { type CameraId, CAMERAS, change, settings } from './settings';
import { $ } from './dom';
import { eraseLink, startOver, sync } from './sync';

/* The options in the menu: player name, volume, tips, camera, cheat codes, play statistics, starting over, and the build number. The sync has its part in sync.ts. */

/** The day and time (UTC) and the id of the commit that was built; see vite.config.ts. */
declare const __BUILD__: string;
export const BUILD = __BUILD__;

const dialog = $('options') as HTMLDialogElement;
const volume = $('volume') as HTMLInputElement, tips = $('hide-tips') as HTMLInputElement;
const name = $('name') as HTMLInputElement, nameStatus = $('name-status'), country = $('country') as HTMLSelectElement, world = $('on-world') as HTMLInputElement;
const code = $('code') as HTMLInputElement, codeStatus = $('code-status');
const stats = $('send-stats') as HTMLInputElement, statsNote = $('send-stats-note'), STATS_NOTE = statsNote.textContent;
const reset = $('reset'), sure = $('reset-sure');
const cameras = [...dialog.querySelectorAll<HTMLInputElement>('[name=camera]')];

function showVolume() {
  const percent = Math.round(settings.volume * 100);
  volume.value = String(percent);
  volume.style.setProperty('--at', `${percent}%`);
  $('volume-level').textContent = percent ? `${percent}%` : 'Off';
}
/** Puts the settings into effect on this page, but for the camera. */
export function showSettings() {
  setVolume(settings.volume);
  $('hud').classList.toggle('no-tips', settings.hideTips);
  $('menu-name').textContent = settings.name;
  $('menu-name').hidden = !settings.name;
  refillOptions();
}
/** To be called where they were changed: the World board hears of it too. */
export function applySettings() {
  showSettings();
  void updateBoard(); // The name and the flag are on it.
}
function judgeName(problem: string) {
  nameStatus.textContent = problem;
  name.setAttribute('aria-invalid', String(!!problem));
}
function showFlag() {
  country.value = settings.country;
  $('country-flag').className = settings.country ? 'flag' : '';
  $('country-flag').textContent = settings.country ? flagOf(settings.country) : 'Flag';
}
function showStats() {
  const { on, fixed, why } = statsChoice();
  stats.checked = on;
  stats.disabled = fixed;
  statsNote.textContent = why || STATS_NOTE;
}
function fillIn() {
  name.value = settings.name;
  judgeName('');
  fillRest();
}
/** All but the name. */
function fillRest() {
  showFlag();
  world.checked = onBoard();
  showVolume();
  tips.checked = settings.hideTips;
  showStats();
  for (const c of cameras) c.checked = c.value === settings.camera;
}
/** Shows in the open dialog what another tab or device has changed, but leaves alone a name that is being typed or corrected. */
export function refillOptions() {
  if (!dialog.open) return;
  askBack(!$('back-sure').hidden);
  if (document.activeElement === name || nameStatus.textContent) fillRest();
  else fillIn();
}
function showCheat() {
  $('cheat').hidden = !progress.cheating;
  $('cheat-list').textContent = `${progress.cheats.map((c) => EFFECTS[c]).join(', ')}.`;
}
function askErase(asking: boolean) {
  $('erase').hidden = asking;
  $('erase-sure').hidden = !asking;
}
/** Whether a run of Zombie attack is under way, though paused. */
let busy = () => false;
/** Going back to the first node: only for those who know of nodes and have something to leave, and neither in a run nor while cheating. */
function askBack(asking: boolean) {
  const { node, wave, lifetime, cheating } = progress, offered = nodesKnown() && (node > 0 || wave > 0 || lifetime > 0) && !cheating && !busy();
  $('journey').hidden = !offered && !$('back-status').textContent;
  $('reset-note').hidden = !nodesKnown();
  write($('back'), nodesKnown() ? `Back to ${NODES[0].name}` : '');
  $('back').hidden = !offered || asking;
  $('back-sure').hidden = !offered || !asking;
}
function askReset(asking: boolean) {
  reset.hidden = asking;
  sure.hidden = !asking;
}

/** `heard` is called when the volume is changed, `reframe` for another camera, and `restart` when a cheat is turned on or off, which ends the game that is paused, as going back to the first node does; `busy` tells whether that is a run of Zombie attack. */
export function optionsButton(button: HTMLElement, shell: { heard(): void; reframe(): void; restart(): void; busy(): boolean }) {
  busy = shell.busy;
  button.addEventListener('click', () => {
    fillIn();
    $('world-told').textContent = '';
    codeStatus.textContent = '';
    code.value = '';
    showCheat();
    $('back-status').textContent = '';
    askBack(false);
    askReset(false);
    askErase(false);
    $('erase-status').textContent = '';
    dialog.showModal();
    dialog.scrollTop = 0;
  });
  volume.addEventListener('input', () => {
    change('volume', Number(volume.value) / 100);
    setVolume(settings.volume);
    showVolume();
    shell.heard();
  });
  volume.addEventListener('change', () => sfx.clunk()); // To hear how loud it is now.
  for (const c of cameras) c.addEventListener('change', () => {
    if (!CAMERAS.includes(c.value as CameraId)) return;
    change('camera', c.value as CameraId);
    shell.reframe();
  });
  const cheat = (effect: Effect | null) => {
    progress.cheat(effect);
    shell.restart();
    showCheat();
    askBack(false);
  };
  $('back-yes').addEventListener('click', () => {
    progress.restart();
    void sync();
    shell.restart();
    $('back-status').textContent = `You are back on ${NODES[0].name}.`;
    askBack(false);
    $('options-close').focus({ preventScroll: true });
  });
  $('code-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const typed = code.value.trim(), effect = typed ? await effectOf(typed) : null;
    if (code.value.trim() !== typed) return; // Changed meanwhile.
    if (!effect) {
      codeStatus.textContent = typed ? 'Error: code not exists.' : '';
      code.select();
      return;
    }
    code.value = codeStatus.textContent = '';
    cheat(effect);
    sfx.award();
    $('cheat-off').focus();
  });
  $('cheat-off').addEventListener('click', () => cheat(null));
}

name.maxLength = NAME_LENGTH;
name.addEventListener('change', () => {
  const typed = tidyName(name.value), problem = nameProblem(typed);
  judgeName(problem);
  if (problem) return; // What was typed stays there to be corrected, and the name stays as it was.
  change('name', typed);
  name.value = typed;
  joinByName();
  world.checked = onBoard();
  applySettings();
});
name.addEventListener('keydown', (e) => { if (e.key === 'Enter') name.blur(); }); // Which also puts the keyboard of a phone away.
country.append(...COUNTRIES.map((code) => new Option(nameOf(code), code)).sort((a, b) => a.text.localeCompare(b.text, 'en')));
country.addEventListener('change', () => {
  change('country', acceptCountry(country.value));
  showFlag();
  applySettings();
});
world.addEventListener('change', async () => {
  const on = world.checked, told = $('world-told'), was = !!settings.board;
  told.textContent = '';
  const fine = await chooseBoard(on);
  if (on !== world.checked) return; // Changed again meanwhile.
  if (!on && was) told.textContent = fine ? 'Your results are erased from the board.' : 'Your results could not be erased yet. The game tries again the next time it is opened.';
});
tips.addEventListener('change', () => {
  change('hideTips', tips.checked);
  applySettings();
});
stats.addEventListener('change', () => {
  chooseStats(stats.checked);
  showStats();
});
$('back').addEventListener('click', () => {
  askBack(true);
  $('back-sure').scrollIntoView({ block: 'nearest' });
  $('back-no').focus();
});
$('back-no').addEventListener('click', () => askBack(false));
reset.addEventListener('click', () => {
  askReset(true);
  sure.scrollIntoView({ block: 'nearest' });
  $('reset-no').focus();
});
$('reset-no').addEventListener('click', () => askReset(false));
$('reset-yes').addEventListener('click', () => {
  wipe();
  renewBoard();
  startOver();
  location.reload(); // Everything reads its part again, as for a new player.
});
$('erase').addEventListener('click', () => {
  askErase(true);
  $('erase-sure').scrollIntoView({ block: 'nearest' });
  $('erase-no').focus();
});
$('erase-no').addEventListener('click', () => askErase(false));
$('erase-yes').addEventListener('click', async () => {
  const told = $('erase-status'), yes = $('erase-yes') as HTMLButtonElement;
  yes.disabled = true;
  told.textContent = 'Deleting…';
  // The server first: what is needed to find the data there is saved here. Each part can be asked for again.
  const done = await Promise.all([setBoard(false), eraseLink(), eraseStats()]);
  if (done.every(Boolean)) {
    forgetAll();
    location.reload();
    return;
  }
  world.checked = onBoard();
  yes.disabled = false;
  told.textContent = 'Not everything could be deleted. Your progress is still here. Check the connection and try again, or try tomorrow.';
});
$('options-close').addEventListener('click', () => dialog.close());
dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); }); // The backdrop.

$('build').textContent = `Build ${BUILD}`;
applySettings();
