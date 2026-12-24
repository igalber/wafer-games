import './shared.css';
import './panel.css';
import './comic.css';
import './wafer.css';
import './host.css';

/* TEMPORARY: the looks that are being compared, and the button that changes between them. Only one of them stays, without this file. */

const LOOKS = [['panel', 'A'], ['comic', 'B'], ['wafer', 'C'], ['host', 'D'], ['', 'Now']] as const;
const root = document.documentElement, KEY = 'wafer-games.look';
const button = document.createElement('button');
button.id = 'look';
button.type = 'button';
function wear(i: number) {
  const [id, name] = LOOKS[i];
  if (id) root.dataset.ui = id;
  else delete root.dataset.ui;
  button.textContent = `Look ${name}`;
  button.onclick = () => {
    wear((i + 1) % LOOKS.length);
    button.blur();
  };
  try { localStorage.setItem(KEY, name); } catch { /* storage may be blocked */ }
  dispatchEvent(new Event('resize'));
}
let saved: string | null = null;
try { saved = localStorage.getItem(KEY); } catch { /* the same */ }
const asked = (new URLSearchParams(location.search).get('look') ?? saved ?? 'A').toLowerCase();
wear(Math.max(0, LOOKS.findIndex(([id, name]) => asked === id || asked === name.toLowerCase())));
document.getElementById('hud')!.append(button);
