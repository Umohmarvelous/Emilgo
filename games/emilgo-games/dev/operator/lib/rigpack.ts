// Dev only: read a rigged archer mesh written by tools/operator/rigpack.ts.
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";

export interface RigBone { name: string; parent: string | null; kind: string; deform: boolean; rest: number[]; archer: number[] }
export interface RigPack {
  lod: string; head: [number, number, number]; bones: RigBone[]; nv: number; nt: number;
  restBox: number[]; archerBox: number[]; rest: string; archer: string; skin: string; weight: string; extra: string; index: string;
}
export interface RigMesh {
  rest: Float32Array; archer: Float32Array; index: Uint32Array;
  skinIndex: Uint16Array; skinWeight: Float32Array; mat: Float32Array; ao: Float32Array; tone: Float32Array; hair: Uint8Array; cloth: Uint8Array; mark: Uint8Array;
}

const bytes = async (b64: string) => new Uint8Array(await (await fetch(`data:application/octet-stream;base64,${b64}`)).arrayBuffer());

export async function readRig(j: RigPack): Promise<RigMesh> {
  await MeshoptDecoder.ready;
  const n = j.nv;
  const vb = async (b64: string, size: number) => {
    const out = new Uint8Array(n * size);
    MeshoptDecoder.decodeVertexBuffer(out, n, size, await bytes(b64));
    return out;
  };
  const pos = async (b64: string, box: number[]) => {
    const q = new Uint16Array((await vb(b64, 8)).buffer), p = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) p[i * 3 + k] = box[k] + (q[i * 4 + k] / 65535) * (box[k + 3] - box[k]);
    return p;
  };
  const index = new Uint32Array(j.nt * 3);
  MeshoptDecoder.decodeIndexBuffer(new Uint8Array(index.buffer), index.length, 4, await bytes(j.index));
  const skin = await vb(j.skin, 4), wt = await vb(j.weight, 4), ex = await vb(j.extra, 4);
  const mat = new Float32Array(n), ao = new Float32Array(n), tone = new Float32Array(n), hair = new Uint8Array(n), cloth = new Uint8Array(n), mark = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    mat[i] = ex[i * 4]; ao[i] = ex[i * 4 + 1] / 255; tone[i] = ex[i * 4 + 3] / 255;
    hair[i] = ex[i * 4 + 2] & 1; cloth[i] = (ex[i * 4 + 2] >> 1) & 1; mark[i] = (ex[i * 4 + 2] >> 2) & 1;
  }
  return {
    rest: await pos(j.rest, j.restBox), archer: await pos(j.archer, j.archerBox), index,
    skinIndex: Uint16Array.from(skin), skinWeight: Float32Array.from(wt, (x) => x / 255),
    mat, ao, tone, hair, cloth, mark,
  };
}
