import { expect, open, test } from './game';

/* The tools along the corridors are scenery, so what matters is that they stay cheap and out of the way. */

/** Draws the fab as seen from z, looking down the corridor or back, and counts what it took. */
const view = (z: number, back = false) => async () => {
  const { renderer, scene, camera, tools } = await import(/* @vite-ignore */ String('/src/stage.ts'));
  renderer.setAnimationLoop(null);
  camera.position.set(0, 5, z);
  camera.lookAt(0, 2, z + (back ? 50 : -50));
  camera.updateMatrixWorld();
  tools.focus(camera);
  tools.root.updateMatrixWorld(true);
  const all = scene.children.map((o: any) => [o, o.visible]);
  const count = () => { renderer.render(scene, camera); return { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles }; };
  for (const [o] of all) if (o !== tools.root && !o.isLight) o.visible = false;
  const alone = count();
  for (const [o, visible] of all) o.visible = visible;
  return { ...alone, detailed: tools.stats.detailed as number, all: tools.stats.all as number };
};

test('the tools stay within their budget and get their detail where the camera is', async ({ page }) => {
  await open(page);
  for (const [z, back] of [[10, false], [-215, false], [-215, true], [-430, false]] as const) {
    const source = `(${view.toString()})(${z}, ${back})()`;
    const seen = await page.evaluate<Awaited<ReturnType<ReturnType<typeof view>>>>(source);
    expect(seen.calls, `draw calls at ${z}`).toBeLessThanOrEqual(27); // Three for each of nine kinds.
    expect(seen.triangles, `triangles at ${z}`).toBeLessThan(75_000);
    expect(seen.detailed, `detailed tools at ${z}`).toBeGreaterThan(4);
    expect(seen.detailed, `detailed tools at ${z}`).toBeLessThan(50);
    expect(seen.all).toBeGreaterThan(400);
  }
});

test('no tool sticks out into the corridor that is played in', async ({ page }) => {
  await open(page);
  const reach = await page.evaluate(async () => {
    const { tools } = await import(/* @vite-ignore */ String('/src/stage.ts'));
    return tools.root.children.map((m: any) => {
      m.geometry.computeBoundingBox();
      return m.geometry.boundingBox.max.x as number;
    });
  });
  // A tool's middle is 12.6 from the middle of the corridor, and wafers bounce off at 10.
  expect(Math.max(...reach)).toBeLessThanOrEqual(2.61);
});
