import * as THREE from 'three';
import { renderer, scene, tools } from './stage';
import { plainLot } from './wafer';

/* The picture of a result that players share: a photo of the fab as they left it, with the score over it. */

export type Result = {
  mode: string;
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
const FONT = '"Bahnschrift", "DIN Alternate", "Segoe UI", system-ui, sans-serif';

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

export function drawCard(r: Result, address: string): Promise<Blob | null> {
  const c = document.createElement('canvas');
  c.width = c.height = SIZE;
  const g = c.getContext('2d')!;
  photo(g, r.eye, r.look);

  const shade = g.createLinearGradient(0, 0, 0, SIZE);
  for (const [at, alpha] of [[0, 0.9], [0.14, 0.6], [0.24, 0], [0.42, 0], [0.62, 0.82], [1, 0.97]]) shade.addColorStop(at, `rgb(11 17 24 / ${alpha})`);
  g.fillStyle = shade;
  g.fillRect(0, 0, SIZE, SIZE);

  /** Shrinks the text if it is wider than `most`; returns its width. */
  const write = (text: string, x: number, y: number, px: number, color: string, weight = 600, most = SIZE - 2 * MARGIN) => {
    g.font = `${weight} ${px}px ${FONT}`;
    const wide = g.measureText(text).width;
    if (wide > most) g.font = `${weight} ${(px * most) / wide}px ${FONT}`;
    g.fillStyle = color;
    g.fillText(text, x, y);
    return Math.min(wide, most);
  };
  g.shadowColor = '#0b1118';
  g.shadowBlur = 14;
  write('WAFER GAMES', MARGIN, 112, 60, '#fff', 700);
  write(r.mode, MARGIN, 162, 38, r.color);
  g.shadowBlur = 0;

  const wide = write(r.label, MARGIN, 640, 40, '#dfe8ee');
  if (r.record) {
    g.font = `700 32px ${FONT}`;
    const x = MARGIN + wide + 24, w = g.measureText('NEW BEST').width + 36;
    g.fillStyle = r.color;
    g.beginPath();
    g.roundRect(x, 602, w, 50, 25);
    g.fill();
    write('NEW BEST', x + 18, 638, 32, '#14100a', 700);
  }
  write(r.value, MARGIN - 6, 812, 190, r.color, 700);
  const column = (SIZE - 2 * MARGIN) / 3;
  r.stats.forEach(([label, value], i) => {
    write(label, MARGIN + i * column, 876, 30, '#c9d5dd', 400, column - 20);
    write(value, MARGIN + i * column, 928, 48, '#fff', 600, column - 20);
  });
  g.fillStyle = '#ffffff38';
  g.fillRect(MARGIN, 960, SIZE - 2 * MARGIN, 2);
  write(`Beat me: ${address}`, MARGIN, 1018, 40, '#fff');
  return new Promise((done) => c.toBlob(done, 'image/png'));
}
