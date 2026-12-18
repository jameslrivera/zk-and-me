import { Buffer } from 'buffer';
import { buildEddsa, buildPoseidon } from 'circomlibjs';
import { DEMO_LAB_PRV } from './labKey';
import { ownerSignals } from './field';

export const SEGMENT_COUNT = 128;      // 2^LEVELS — must match SegmentToken(7)
export const WINDOW = 32;              // markers per window
export const COPIES = 2;               // one token per inherited copy of each window
export const WINDOW_COUNT = SEGMENT_COUNT / COPIES;
const HALF_WINDOW = WINDOW / 2;   // Poseidon takes at most 16 inputs
export const MARKER_COUNT = WINDOW_COUNT * WINDOW;
export const LEVELS = 7;
/** Minimum shared tokens before two accounts are called a match. */
export const MIN_SHARED = 2;
/** The windows the synthetic relatives inherit from a common ancestor. */
export const SHARED_WINDOWS = [20, 21, 22];
/** A segment is one copy of one window: segment = window * COPIES + copy. */
export const segmentOf = (window: number, copy: number) => window * COPIES + copy;
export const windowOf = (segment: number) => Math.floor(segment / COPIES);
/** Relatives inherit the same first copy, so those segments carry equal tokens. */
export const SHARED_SEGMENTS = SHARED_WINDOWS.map((w) => segmentOf(w, 0));

/* eslint-disable @typescript-eslint/no-explicit-any */
let poseidonP: Promise<any> | null = null;
let eddsaP: Promise<any> | null = null;
const getPoseidon = () => (poseidonP ??= buildPoseidon());
const getEddsa = () => (eddsaP ??= buildEddsa());

export interface Genome {
  /** Two phased copies, each MARKER_COUNT alleles of 0 or 1. */
  haplotypes: [number[], number[]];
  segmentHashes: string[];   // Poseidon(one copy of one window), decimal field elements
  layers: string[][];        // Merkle layers, leaves first
  root: string;
  signature: { R8x: string; R8y: string; S: string };
  lab: { x: string; y: string };
  signatureValid: boolean;
}

/** Small deterministic PRNG so a session can be rebuilt from a seed without storing markers. */
function mulberry32(seed: number) {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

export type Haplotypes = [number[], number[]];

/**
 * Two SYNTHETIC phased genomes that inherit SHARED_WINDOWS from a common ancestor,
 * the way real relatives share one copy of a stretch rather than both.
 * A chance collision in any other 32-marker copy is about 1 in 36,000.
 */
export function syntheticRelatives(seed: number): [Haplotypes, Haplotypes] {
  const rand = mulberry32(seed);
  const hap = () => Array.from({ length: MARKER_COUNT }, () => (rand() < 0.3 ? 1 : 0));
  const a: Haplotypes = [hap(), hap()];
  const b: Haplotypes = [hap(), hap()];
  for (const w of SHARED_WINDOWS) {
    for (let k = 0; k < WINDOW; k++) b[0][w * WINDOW + k] = a[0][w * WINDOW + k];
  }
  return [a, b];
}

export async function buildGenome(haplotypes: Haplotypes): Promise<Genome> {
  for (const h of haplotypes) {
    if (h.length !== MARKER_COUNT) throw new Error(`Expected ${MARKER_COUNT} markers per copy, got ${h.length}`);
  }
  const poseidon = await getPoseidon();
  const F = poseidon.F;

  // One hash per copy of each window, so relatives collide on the copy they inherited.
  // Poseidon takes at most 16 inputs, so a 32-marker window is hashed in two halves.
  const segmentHashes: string[] = [];
  for (let s = 0; s < SEGMENT_COUNT; s++) {
    const w = windowOf(s);
    const alleles = haplotypes[s % COPIES].slice(w * WINDOW, (w + 1) * WINDOW);
    const half = HALF_WINDOW;
    segmentHashes.push(F.toString(poseidon([poseidon(alleles.slice(0, half)), poseidon(alleles.slice(half))])));
  }

  // leaf = Poseidon(segmentIndex, segmentHash) — binds each segment to its position
  const leaves = segmentHashes.map((h, i) => F.toString(poseidon([i, h])));
  const layers: string[][] = [leaves];
  while (layers[layers.length - 1].length > 1) {
    const prev = layers[layers.length - 1];
    const next: string[] = [];
    for (let i = 0; i < prev.length; i += 2) next.push(F.toString(poseidon([prev[i], prev[i + 1]])));
    layers.push(next);
  }
  const root = layers[layers.length - 1][0];

  const eddsa = await getEddsa();
  const prv = Buffer.from(DEMO_LAB_PRV);
  const msg = eddsa.F.e(BigInt(root));
  const sig = eddsa.signPoseidon(prv, msg);
  const pub = eddsa.prv2pub(prv);

  return {
    haplotypes,
    segmentHashes,
    layers,
    root,
    signature: {
      R8x: eddsa.F.toObject(sig.R8[0]).toString(),
      R8y: eddsa.F.toObject(sig.R8[1]).toString(),
      S: sig.S.toString(),
    },
    lab: { x: eddsa.F.toObject(pub[0]).toString(), y: eddsa.F.toObject(pub[1]).toString() },
    signatureValid: eddsa.verifyPoseidon(msg, sig, pub),
  };
}

export function merkleProof(layers: string[][], index: number) {
  const pathElements: string[] = [];
  const pathIndices: number[] = [];
  let idx = index;
  for (let level = 0; level < layers.length - 1; level++) {
    const sibling = idx % 2 === 0 ? idx + 1 : idx - 1;
    pathElements.push(layers[level][sibling]);
    pathIndices.push(idx % 2);
    idx = Math.floor(idx / 2);
  }
  return { pathElements, pathIndices };
}

/** token = Poseidon(segmentIndex, segmentHash, epoch). Must match the circuit exactly. */
export async function deriveToken(segmentIndex: number, segmentHash: string, epoch: number): Promise<string> {
  const poseidon = await getPoseidon();
  return poseidon.F.toString(poseidon([segmentIndex, segmentHash, epoch]));
}

/** The circuit input for one segment, keyed by the circuit's signal names. `owner` is the posting wallet's 32-byte key. */
export async function circuitInput(g: Genome, segmentIndex: number, epoch: number, owner: Uint8Array) {
  const [ownerHi, ownerLo] = ownerSignals(owner);
  const token = await deriveToken(segmentIndex, g.segmentHashes[segmentIndex], epoch);
  const { pathElements, pathIndices } = merkleProof(g.layers, segmentIndex);
  return {
    token,
    input: {
      // public — declaration order in the template: merkleRoot, labPubX, labPubY, segmentIndex, epoch, token, ownerHi, ownerLo
      merkleRoot: g.root,
      labPubX: g.lab.x,
      labPubY: g.lab.y,
      segmentIndex: String(segmentIndex),
      epoch: String(epoch),
      token,
      ownerHi,
      ownerLo,
      // private
      segmentHash: g.segmentHashes[segmentIndex],
      pathElements,
      pathIndices: pathIndices.map(String),
      sigR8x: g.signature.R8x,
      sigR8y: g.signature.R8y,
      sigS: g.signature.S,
    },
  };
}

/** Which segments the demo publishes: the shared stretch plus the lowest indices, up to `count`. */
export function publishIndices(count: number): number[] {
  const target = Math.min(count, SEGMENT_COUNT);
  const set = new Set<number>(SHARED_SEGMENTS.slice(0, target));
  for (let i = 0; set.size < target; i++) set.add(i);
  return [...set].sort((x, y) => x - y);
}
