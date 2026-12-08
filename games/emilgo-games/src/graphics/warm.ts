// v11 (the owner: "The game entire freezes when I switch to higher graphics and also when randomly even without
// switching"): something new on screen (a model streamed in as you near it) used to compile its shaders the first
// frame it was drawn, on the main thread: the game stopped for that long (1–5 s on a laptop, more on a phone). Now it
// is compiled first, in the background where the GPU driver allows (three's compileAsync, KHR_parallel_shader_compile),
// and shown once that's done: the frame never waits for a compile.

import type { Camera, InstancedMesh, Line, Material, Object3D, Points, Scene, SkinnedMesh, WebGLRenderer } from "three";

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

/** Milliseconds of compiling between two frames of the loading screen (D9). */
const SLICE_MS = 25;

const nextFrame = () => new Promise<void>((res) => (typeof requestAnimationFrame === "function" ? requestAnimationFrame(() => res()) : setTimeout(res, 16)));

/**
 * Compile everything in the game's scene (hidden things too), then resolve: before a big change is shown.
 *
 * 8 Dec 2026 (D9, the owner: "Fix the freezing on the loading screen when the game is about to start"): an iPhone has
 * no background compiling (KHR_parallel_shader_compile), so the one compile of the whole scene ran every shader of the
 * match on the main thread at once: the loading screen stood still for seconds. Now one object per material, a slice
 * of about SLICE_MS at a time with a frame between: the loading screen keeps moving. Where the GPU compiles in the
 * background, the slices go to it in parallel as before.
 */
export function warmScene(): Promise<void> {
  if (!ctx) return Promise.resolve();
  return compileSliced(ctx.r, ctx.scene, ctx.cam);
}

/** D9: compile what `scene` draws, one object per material, a slice at a time with frames between (see warmScene). */
export async function compileSliced(r: WebGLRenderer, scene: Scene, cam: Camera): Promise<void> {
  // One object for each material set (and kind of mesh: instanced and skinned programs differ).
  const pick: Object3D[] = [];
  const seen = new Set<string>();
  scene.traverse((o) => {
    const mat = (o as Object3D & { material?: Material | Material[] }).material;
    if (!mat) return;
    const ms = Array.isArray(mat) ? mat : [mat];
    const kind = (o as InstancedMesh).isInstancedMesh ? "I" : (o as SkinnedMesh).isSkinnedMesh ? "S" : (o as Points).isPoints ? "P" : (o as Line).isLine ? "L" : "M";
    const key = `${kind}:${ms.map((m) => m.uuid).join(",")}`;
    if (seen.has(key)) return;
    seen.add(key);
    pick.push(o);
  });
  const parallel = !!r.extensions.has("KHR_parallel_shader_compile");
  const shown = (o: Object3D, on: boolean[] | null): boolean[] => {
    const was: boolean[] = [];
    let k = 0;
    o.traverse((c) => {
      if (on) c.visible = on[k++];
      else {
        was.push(c.visible);
        c.visible = true;
      }
    });
    return was;
  };
  let t0 = performance.now();
  const waits: Promise<unknown>[] = [];
  for (const o of pick) {
    const was = shown(o, null);
    try {
      if (parallel) waits.push(r.compileAsync(o, cam, scene).catch(() => {}));
      else r.compile(o, cam, scene);
    } catch {
      /* a failure shows on first use, as before */
    } finally {
      shown(o, was);
    }
    if (performance.now() - t0 > SLICE_MS) {
      await nextFrame();
      t0 = performance.now();
    }
  }
  await Promise.all(waits);
}
