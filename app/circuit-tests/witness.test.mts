import * as snarkjs from 'snarkjs';
import { buildEddsa } from 'circomlibjs';
import { Buffer } from 'buffer';
import { buildGenome, syntheticRelatives, circuitInput, SHARED_SEGMENTS } from '../src/lib/genome.ts';

const WASM = new URL('../../build/segment_js/segment.wasm', import.meta.url).pathname;
const epoch = 2961;
const owner = new Uint8Array(32).fill(7);
const SHARED = SHARED_SEGMENTS[0];
const [ma, mb] = syntheticRelatives(777);
const [ga, gb] = [await buildGenome(ma), await buildGenome(mb)];

async function tryWitness(name: string, input: any, expectOk: boolean) {
  let ok = true, why = '';
  try { await snarkjs.wtns.calculate(input, WASM, { type: 'mem' }); }
  catch (e: any) { ok = false; why = String(e.message).split('\n')[0].slice(0, 90); }
  const pass = ok === expectOk;
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}  → ${ok ? 'witness built' : 'rejected: ' + why}`);
  return pass;
}

const results: boolean[] = [];
const ASH = (await circuitInput(ga, SHARED, epoch, owner)).input as any;
const BSH = (await circuitInput(gb, SHARED, epoch, owner)).input as any;
results.push(await tryWitness(`cousin A, shared segment ${SHARED}`, ASH, true));
results.push(await tryWitness(`cousin B, shared segment ${SHARED}`, BSH, true));
console.log(`      tokens equal for shared segment: ${ASH.token === BSH.token}`);
const A7 = (await circuitInput(ga, 7, epoch, owner)).input as any;
const B7 = (await circuitInput(gb, 7, epoch, owner)).input as any;
console.log(`      tokens differ for unshared segment 7: ${A7.token !== B7.token}`);
results.push(await tryWitness('first leaf (index 0)', (await circuitInput(ga, 0, epoch, owner)).input, true));
results.push(await tryWitness('last leaf (index 127)', (await circuitInput(ga, 127, epoch, owner)).input, true));

// attacks
results.push(await tryWitness('forged token', { ...ASH, token: A7.token }, false));
results.push(await tryWitness('wrong epoch for token', { ...ASH, epoch: String(epoch + 1) }, false));
results.push(await tryWitness('segment moved to another position', { ...ASH, segmentIndex: '5' }, false));
results.push(await tryWitness('segment hash swapped in', { ...ASH, segmentHash: ga.segmentHashes[7] }, false));
results.push(await tryWitness("other person's root", { ...ASH, merkleRoot: gb.root }, false));
const bad = [...ASH.pathIndices]; bad[0] = '2';
results.push(await tryWitness('non-boolean path index', { ...ASH, pathIndices: bad }, false));

// self-signed genome: attacker signs their own root with their own key
const eddsa = await buildEddsa();
const evil = Buffer.alloc(32, 9);
const sig = eddsa.signPoseidon(evil, eddsa.F.e(BigInt(ga.root)));
const pub = eddsa.prv2pub(evil);
const selfSigned = { ...ASH, labPubX: eddsa.F.toObject(pub[0]).toString(), labPubY: eddsa.F.toObject(pub[1]).toString(),
  sigR8x: eddsa.F.toObject(sig.R8[0]).toString(), sigR8y: eddsa.F.toObject(sig.R8[1]).toString(), sigS: sig.S.toString() };
results.push(await tryWitness('self-signed genome (circuit accepts; program must reject key)', selfSigned, true));
results.push(await tryWitness("real lab key with attacker's signature", { ...selfSigned, labPubX: ASH.labPubX, labPubY: ASH.labPubY }, false));

console.log(`\n${results.filter(Boolean).length}/${results.length} behaved as expected`);
process.exit(0);
