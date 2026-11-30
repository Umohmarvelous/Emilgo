// v10 (row 4): the aim assist, offline. Slowdown on a target, tracking only while engaged and capped, never through
// a wall, never when turned off.
//
//   node server/build-tools.mjs && node server/dist/aimtest.mjs

import { AimAssist } from "../../src/input/aimAssist";

let failures = 0;
function check(ok: boolean, label: string): void {
  console.log(`${ok ? "  ✓" : "  ✗"} ${label}`);
  if (!ok) failures++;
}
const DT = 1 / 60;
const o = { x: 0, y: 1.6, z: 0 };
const open = () => true;
// Yaw 0 looks along −z; the target 12 m ahead at eye height.
const ahead = (x: number) => [{ id: 1, x, y: 1.6, z: -12 }];

console.log("slowdown:");
{
  const a = new AimAssist();
  const r = a.update(DT, o, 0, 0, ahead(0), false, 60, open);
  check(r.scale < 0.6, `on the target's centre: look × ${r.scale.toFixed(2)}`);
  const r2 = a.update(DT, o, 0, 0, ahead(4), false, 60, open);
  check(r2.scale === 1, "4 m to the side at 12 m: outside the cone, no slowdown");
  const r3 = a.update(DT, o, 0, 0, ahead(0), false, 8, open);
  check(r3.scale === 1, "out of the gun's range: nothing");
  const r4 = a.update(DT, o, 0, 0, ahead(0), false, 60, () => false);
  check(r4.scale === 1, "behind a wall: nothing");
  a.enabled = false;
  check(a.update(DT, o, 0, 0, ahead(0), true, 60, open).scale === 1, "turned off: nothing");
}

console.log("tracking:");
{
  const a = new AimAssist();
  let yaw = 0;
  let x = 0;
  let turned = 0;
  let maxStep = 0;
  // The target runs sideways at 6 m/s; the player fires and doesn't touch the look.
  for (let k = 0; k < 30; k++) {
    x += 6 * DT;
    const r = a.update(DT, o, yaw, 0, ahead(x), true, 60, open);
    yaw += r.dYaw;
    turned += r.dYaw;
    maxStep = Math.max(maxStep, Math.abs(r.dYaw));
  }
  const want = Math.atan2(-x, 12);
  check(turned < 0 && Math.abs(turned) > Math.abs(want) * 0.4, `firing: the view follows the runner (${turned.toFixed(3)} of ${want.toFixed(3)} rad)`);
  check(maxStep <= 1.2 * DT + 1e-9, "never faster than 1.2 rad/s (no snap)");
  const b = new AimAssist();
  let moved = 0;
  x = 0;
  for (let k = 0; k < 30; k++) {
    x += 6 * DT;
    moved += Math.abs(b.update(DT, o, 0, 0, ahead(x), false, 60, open).dYaw);
  }
  check(moved === 0, "not aiming or firing: no tracking, only the slowdown");
  const c = new AimAssist();
  c.update(DT, o, 0, 0, ahead(0), true, 60, open);
  const r = c.update(DT, o, 0, 0, ahead(0.05), true, 60, open);
  check(r.steady > 0.5, `tracking: the kick is steadier (${r.steady.toFixed(2)})`);
}

console.log(failures ? `\n${failures} failed` : "\nall passed");
process.exit(failures ? 1 : 0);
