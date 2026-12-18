import * as snarkjs from 'snarkjs';
import fs from 'node:fs';
import { DnaFileError, formatDnaFile, parseDnaFile, sessionSamples } from '../src/lib/dnaFile.ts';
import { buildGenome, circuitInput, deriveToken, MARKER_COUNT, SEGMENT_COUNT, SHARED_SEGMENTS, SHARED_WINDOWS, WINDOW, type Haplotypes } from '../src/lib/genome.ts';

const WASM = new URL('../../build/segment_js/segment.wasm', import.meta.url).pathname;
const read = (name: string) => fs.readFileSync(new URL(`../public/sample-dna/${name}`, import.meta.url), 'utf8');
const epoch = 2961;
const results: boolean[] = [];
const check = (name: string, ok: boolean) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`); results.push(ok); };

const [a, b, s] = ['cousin-a.txt', 'cousin-b.txt', 'stranger.txt'].map((f) => parseDnaFile(read(f)));
check('all three sample files parse to two phased copies of 2,048 markers', [a, b, s].every((p) => p.haplotypes.length === 2 && p.haplotypes.every((h) => h.length === MARKER_COUNT)));
check('round trip: format then parse gives the same copies', JSON.stringify(parseDnaFile(formatDnaFile(a.haplotypes, 'x')).haplotypes) === JSON.stringify(a.haplotypes));

const [ga, gb, gs] = [await buildGenome(a.haplotypes), await buildGenome(b.haplotypes), await buildGenome(s.haplotypes)];
const tokens = async (g: typeof ga) => Promise.all(Array.from({ length: SEGMENT_COUNT }, (_, i) => deriveToken(i, g.segmentHashes[i], epoch)));
const [ta, tb, ts] = [await tokens(ga), await tokens(gb), await tokens(gs)];
const sharedAB = ta.map((t, i) => (t === tb[i] ? i : -1)).filter((i) => i >= 0);
check(`cousins share exactly segments ${SHARED_SEGMENTS.join(', ')} (one copy of windows ${SHARED_WINDOWS.join(', ')})`, JSON.stringify(sharedAB) === JSON.stringify(SHARED_SEGMENTS));
check('stranger shares no segment with either cousin', ts.every((t, i) => t !== ta[i] && t !== tb[i]));

const { input } = await circuitInput(ga, SHARED_SEGMENTS[0], epoch, new Uint8Array(32).fill(7));
let witnessOk = true;
try { await snarkjs.wtns.calculate(input, WASM, { type: 'mem' }); } catch { witnessOk = false; }
check('circuit accepts a segment from an uploaded file', witnessOk);

// a sequencing error in one copy only loses that one token, not the whole match
const flipped: Haplotypes = [[...b.haplotypes[0]], [...b.haplotypes[1]]];
flipped[0][SHARED_WINDOWS[1] * WINDOW + 3] ^= 1;
const tFlipped = await tokens(await buildGenome(flipped));
const stillShared = ta.map((t, i) => (t === tFlipped[i] ? i : -1)).filter((i) => i >= 0);
check(`a single wrong allele drops 1 of ${SHARED_SEGMENTS.length} shared tokens, leaving ${SHARED_SEGMENTS.length - 1}`, stillShared.length === SHARED_SEGMENTS.length - 1);

const rejects = (text: string) => { try { parseDnaFile(text); return false; } catch (e) { return e instanceof DnaFileError; } };
check('a file with none of the demo markers is rejected', rejects('rs4477212\t1\t82154\tAA\nrs3094315\t1\t752566\tAG\n'));
check('an incomplete file is rejected', rejects(read('cousin-a.txt').split('\n').slice(0, 500).join('\n')));
check('an unphased consumer file is rejected', rejects(read('cousin-a.txt').replace(/\|/g, '')));

const visit1 = await Promise.all(sessionSamples(123456).map(async (f) => tokens(await buildGenome(parseDnaFile(f.text).haplotypes))));
const visit2 = await Promise.all(sessionSamples(987654).map(async (f) => tokens(await buildGenome(parseDnaFile(f.text).haplotypes))));
const shared1 = visit1[0].map((t, i) => (t === visit1[1][i] ? i : -1)).filter((i) => i >= 0);
check(`per-visitor cousins share exactly segments ${SHARED_SEGMENTS.join(', ')}`, JSON.stringify(shared1) === JSON.stringify(SHARED_SEGMENTS));
const all1 = new Set(visit1.flat());
check('two visitors never produce the same token', visit2.flat().every((t) => !all1.has(t)));
check('per-visitor files never collide with the fixed repo samples', [ta, tb, ts].flat().every((t) => !all1.has(t)));

console.log(`\n${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.every(Boolean) ? 0 : 1);
