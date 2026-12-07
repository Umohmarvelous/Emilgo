// v11 (the owner: "The game entire freezes when I switch to higher graphics and also when randomly even without
// switching"): something new on screen (a model streamed in as you near it) used to compile its shaders the first
// frame it was drawn, on the main thread: the game stopped for that long (1–5 s on a laptop, more on a phone). Now it
// is compiled first, in the background where the GPU driver allows (three's compileAsync, KHR_parallel_shader_compile),
// and shown once that's done: the frame never waits for a compile.

import type { Camera, Object3D, Scene, WebGLRenderer } from "three";

let ctx: { r: WebGLRenderer; scene: Scene; cam: Camera } | null = null;

/** The renderer and the scene the game draws (session.ts sets it once). */
export function setWarmTarget(r: WebGLRenderer, scene: Scene, cam: Camera): void {
  ctx = { r, scene, cam };
}

/** The renderer, scene and camera the game draws (a second view, the portal's far end, renders with them). */
export function warmTarget(): { r: WebGLRenderer; scene: Scene; cam: Camera } | null {
  return ctx;
}

/** Compile what these objects draw with (lit as the game's scene is), then resolve. Never rejects. */
export function warmUp(objs: readonly Object3D[]): Promise<void> {
  if (!ctx || !objs.length) return Promise.resolve();
  const { r, scene, cam } = ctx;
  const waits: Promise<unknown>[] = [];
  for (const o of objs) {
    const was = o.visible;
    o.visible = true;
    try {
      waits.push(r.compileAsync(o, cam, scene).catch(() => {}));
    } catch {
      /* a failure shows on first use, as before */
    } finally {
      o.visible = was;
    }
  }
  return Promise.all(waits).then(() => {});
}

/** Compile everything in the game's scene (hidden things too), then resolve: before a big change is shown. */
export function warmScene(): Promise<void> {
  if (!ctx) return Promise.resolve();
  const { r, scene, cam } = ctx;
  const hidden: Object3D[] = [];
  scene.traverse((o) => {
    if (!o.visible) {
      hidden.push(o);
      o.visible = true;
    }
  });
  let p: Promise<unknown>;
  try {
    p = r.compileAsync(scene, cam).catch(() => {});
  } catch {
    p = Promise.resolve();
  } finally {
    for (const o of hidden) o.visible = false;
  }
  return p.then(() => {});
}
