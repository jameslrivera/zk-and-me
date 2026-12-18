// Writes the synthetic sample DNA files served by the app.
//   npm run make-samples
import fs from 'node:fs';
import { formatDnaFile } from '../src/lib/dnaFile';
import { SHARED_WINDOWS, type Haplotypes, syntheticRelatives } from '../src/lib/genome';

const OUT = new URL('../public/sample-dna/', import.meta.url);
const shared = `${SHARED_WINDOWS[0]}-${SHARED_WINDOWS[SHARED_WINDOWS.length - 1]}`;

const [cousinA, cousinB] = syntheticRelatives(1923);
const [stranger] = syntheticRelatives(8871);

fs.mkdirSync(OUT, { recursive: true });
const files: [string, Haplotypes, string][] = [
  ['cousin-a.txt', cousinA, `Cousin A. Shares windows ${shared} with Cousin B.`],
  ['cousin-b.txt', cousinB, `Cousin B. Shares windows ${shared} with Cousin A.`],
  ['stranger.txt', stranger, 'Stranger. Not related to either cousin.'],
];
for (const [name, haplotypes, profile] of files) {
  fs.writeFileSync(new URL(name, OUT), formatDnaFile(haplotypes, profile));
  console.log(`wrote public/sample-dna/${name}`);
}
