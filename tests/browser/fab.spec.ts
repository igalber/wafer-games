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

test('the robot, its port, the carriers and the people stay cheap, and leave nothing behind', async ({ page }) => {
  await open(page, { ram: 0, owned: ['servo1', 'port1', 'toss1', 'arm1'] });
  await page.locator('#play-olympics').click();
  const seen = await page.evaluate(async () => {
    const { renderer, scene, camera, tools } = await import(/* @vite-ignore */ String('/src/stage.ts'));
    const g = (window as any).olympics;
    renderer.setAnimationLoop(null);
    const count = () => {
      camera.updateMatrixWorld();
      tools.focus(camera);
      renderer.render(scene, camera);
      return { calls: renderer.info.render.calls as number, triangles: renderer.info.render.triangles as number, geometries: renderer.info.memory.geometries as number };
    };
    const pass = async (seconds: number) => {
      for (let t = 0; t < seconds; t += 1 / 30) {
        g.update(1 / 30);
        for (let k = 0; k < 8; k++) await null;
      }
    };
    await pass(4);
    const first = count();
    // Two FOUPs come and go.
    const s = g.stations[0];
    for (let i = 0; i < 2; i++) {
      void s.load();
      await pass(3);
      void s.open();
      await pass(2);
      void s.swap();
      await pass(6);
    }
    const later = count();
    // Halfway down the corridor, where the most people and tools are around.
    camera.position.set(3, 5, -215);
    camera.lookAt(-1, 2, -260);
    g.crew.update(0, camera.position);
    return { first, later, midway: count() };
  });
  expect(seen.first.calls).toBeLessThan(260);
  expect(seen.first.triangles).toBeLessThan(200_000);
  expect(seen.midway.triangles).toBeLessThan(200_000);
  expect(seen.later.geometries).toBeLessThanOrEqual(seen.first.geometries + 12); // Broken wafers and the like, but no new FOUPs.
});

test('the weapons and the safety devices stay cheap', async ({ page }) => {
  await open(page);
  await page.locator('#play-defense').click();
  const cost = await page.evaluate(async () => {
    const { renderer, scene, camera } = await import(/* @vite-ignore */ String('/src/stage.ts'));
    const g = (window as any).game;
    renderer.setAnimationLoop(null);
    g.weapons.reset(() => 1, () => 1);
    g.guards.reset(() => true);
    camera.position.set(0, 8.2, 9);
    camera.lookAt(0, 2, -14);
    const count = () => { renderer.render(scene, camera); return { calls: renderer.info.render.calls as number, triangles: renderer.info.render.triangles as number }; };
    const all = count();
    g.weapons.root.visible = g.guards.root.visible = false;
    const without = count();
    return { calls: all.calls - without.calls, triangles: all.triangles - without.triangles };
  });
  expect(cost.calls).toBeGreaterThan(10); // They are there.
  expect(cost.calls).toBeLessThan(45);
  expect(cost.triangles).toBeLessThan(25_000);
});
