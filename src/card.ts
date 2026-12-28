import * as THREE from 'three';
import { NODES } from './balance';
import { renderer, scene, tools } from './stage';
import { plainLot } from './wafer';

/* The picture of a result that players share: a photo of the fab as they left it, with the score over it. */

export type Result = {
  mode: string;
  /** The technology node that was played on; missing where nothing is said of nodes. */
  node?: number;
  /** What the big number is. */
  label: string;
  value: string;
  record: boolean;
  /** Up to three smaller numbers. */
  stats: [label: string, value: string][];
  color: string;
  /** Where the photo is taken from, and toward. */
  eye: THREE.Vector3;
  look: THREE.Vector3;
};

/** Square, which feeds and chats show whole. */
const SIZE = 1080;
const MARGIN = 64;
const INK = '#10161c', YELLOW = '#ffc93a', RED = '#e8262f';
/** Of the technology nodes, as `.node` in style.css. */
const NODE_COLORS = ['#2b77cf', '#7a4fc9'];
/** As in `style.css`: one to shout, and one to be read. */
const SHOUT = "400 1px Bangers, 'Arial Black', sans-serif", READ = '500 1px Rubik, Roboto, sans-serif', BOLD = '700 1px Rubik, Roboto, sans-serif';

/** Draws the scene from another place, with a wafer flying through the picture, and leaves the game's view as it was. */
function photo(g: CanvasRenderingContext2D, eye: THREE.Vector3, look: THREE.Vector3) {
  const lens = new THREE.PerspectiveCamera(55, 1, 0.1, 500);
  lens.position.copy(eye);
  lens.lookAt(look);
  lens.updateMatrixWorld();
  const wafer = plainLot()[0];
  wafer.castShadow = false;
  wafer.position.set(0.95, 0.42, -3.1).applyMatrix4(lens.matrixWorld);
  wafer.rotation.set(0.95, 0.5, -0.35);
  scene.add(wafer);
  const size = renderer.getSize(new THREE.Vector2()), ratio = renderer.getPixelRatio();
  renderer.setPixelRatio(1);
  renderer.setSize(SIZE, SIZE, false);
  tools.focus(lens); // The next frame of the game sets it back.
  renderer.render(scene, lens);
  g.drawImage(renderer.domElement, 0, 0); // At once: the drawing buffer is not kept.
  renderer.setPixelRatio(ratio);
  renderer.setSize(size.x, size.y, false);
  wafer.removeFromParent();
}

type Style = { font?: string; /** Width of the ink around the letters. */ ink?: number; /** Offset of the red shadow. */ shadow?: number; most?: number };

export async function drawCard(r: Result, address: string): Promise<Blob | null> {
  const c = document.createElement('canvas');
  c.width = c.height = SIZE;
  const g = c.getContext('2d')!;
  photo(g, r.eye, r.look); // Before waiting for anything, as the game goes on.
  await Promise.all([SHOUT, READ, BOLD].map((font) => document.fonts.load(font))).catch(() => {}); // Without them it is drawn in others.

  const shade = g.createLinearGradient(0, 0, 0, SIZE);
  for (const [at, alpha] of [[0, 0.5], [0.24, 0], [0.42, 0], [0.62, 0.8], [1, 0.95]]) shade.addColorStop(at, `rgb(16 22 28 / ${alpha})`);
  g.fillStyle = shade;
  g.fillRect(0, 0, SIZE, SIZE);
  g.lineJoin = 'round';

  /** Shrinks the text if it is wider than `most`; returns its width. */
  const write = (text: string, x: number, y: number, px: number, color: string, { font = READ, ink = 0, shadow = 0, most = SIZE - 2 * MARGIN }: Style = {}) => {
    const size = (to: number) => { g.font = font.replace('1px', `${to}px`); };
    size(px);
    const wide = g.measureText(text).width;
    if (wide > most) size((px * most) / wide);
    if (shadow) {
      g.strokeStyle = g.fillStyle = RED;
      g.lineWidth = ink;
      g.strokeText(text, x + shadow, y + shadow * 1.2);
    }
    if (ink) {
      g.strokeStyle = INK;
      g.lineWidth = ink;
      g.strokeText(text, x, y);
    }
    g.fillStyle = color;
    g.fillText(text, x, y);
    return Math.min(wide, most);
  };
  write('Wafer Games', MARGIN, 136, 104, '#fff', { font: SHOUT, ink: 22, shadow: 9 });
  const mode = write(r.mode, MARGIN, 198, 46, YELLOW, { font: SHOUT, ink: 12 });
  if (r.node !== undefined && NODES[r.node]) {
    // In the font to be read, as the other has only capitals.
    const name = NODES[r.node].name, x = MARGIN + mode + 24;
    g.font = BOLD.replace('1px', '34px');
    const w = g.measureText(name).width + 28;
    g.fillStyle = NODE_COLORS[r.node];
    g.strokeStyle = INK;
    g.lineWidth = 6;
    g.beginPath();
    g.roundRect(x, 160, w, 48, 8);
    g.stroke();
    g.fill();
    write(name, x + 14, 196, 34, '#fff', { font: BOLD });
  }

  const wide = write(r.label, MARGIN, 610, 42, '#fff', { font: BOLD, ink: 10 });
  if (r.record) {
    g.save();
    g.translate(MARGIN + wide + 28, 612);
    g.rotate(-0.06);
    g.font = SHOUT.replace('1px', '40px');
    const w = g.measureText('New best').width + 36;
    g.fillStyle = '#fff';
    g.strokeStyle = INK;
    g.lineWidth = 7;
    g.fillRect(0, -46, w, 62);
    g.strokeRect(0, -46, w, 62);
    write('New best', 18, 0, 40, RED, { font: SHOUT });
    g.restore();
  }
  write(r.value, MARGIN, 800, 210, r.color, { font: SHOUT, ink: 34, shadow: 12 });
  const column = (SIZE - 2 * MARGIN) / 3;
  r.stats.forEach(([label, value], i) => {
    write(label, MARGIN + i * column, 868, 30, '#fff', { most: column - 20 });
    write(value, MARGIN + i * column, 928, 58, '#fff', { font: SHOUT, ink: 12, most: column - 20 });
  });
  g.fillStyle = INK;
  g.fillRect(0, 966, SIZE, SIZE - 966);
  g.fillStyle = YELLOW;
  g.fillRect(0, 976, SIZE, SIZE - 976);
  write(`Beat me: ${address}`, MARGIN, 1044, 44, INK, { font: BOLD });
  return new Promise((done) => c.toBlob(done, 'image/png'));
}
