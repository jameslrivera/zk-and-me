import { MARKER_COUNT, SHARED_WINDOWS, type Haplotypes, syntheticRelatives } from './genome';

export { MARKER_COUNT };
const BASES = ['A', 'C', 'G', 'T'];

export interface PanelMarker { rsid: string; chromosome: number; position: number; ref: string; alt: string }

function mulberry32(seed: number) {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

// fixed marker panel shared by the app and the sample files
export const PANEL: PanelMarker[] = (() => {
  const rand = mulberry32(20260926);
  const out: PanelMarker[] = [];
  let chromosome = 0;
  let position = 0;
  for (let i = 0; i < MARKER_COUNT; i++) {
    const c = Math.floor((i * 22) / MARKER_COUNT) + 1;
    if (c !== chromosome) { chromosome = c; position = 50_000 + Math.floor(rand() * 50_000); }
    position += 20_000 + Math.floor(rand() * 180_000);
    const ref = BASES[Math.floor(rand() * 4)];
    let alt = BASES[Math.floor(rand() * 4)];
    while (alt === ref) alt = BASES[Math.floor(rand() * 4)];
    out.push({ rsid: `rs${1_000_000 + i * 1000 + Math.floor(rand() * 1000)}`, chromosome, position, ref, alt });
  }
  return out;
})();

const INDEX = new Map(PANEL.map((m, i) => [m.rsid, i]));

export class DnaFileError extends Error {}

export interface ParsedDna { haplotypes: Haplotypes; rowsRead: number; description: string | null }

// read a phased raw-data text file into two copies of 2,048 alleles (0 = ref, 1 = alt)
export function parseDnaFile(text: string): ParsedDna {
  const copies: [(number | undefined)[], (number | undefined)[]] = [new Array(MARKER_COUNT), new Array(MARKER_COUNT)];
  let rowsRead = 0;
  let found = 0;
  let description: string | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#')) {
      const m = /^#\s*Profile:\s*(.+)$/i.exec(line);
      if (m) description = m[1];
      continue;
    }
    rowsRead++;
    const [rsid, , , genotype] = line.split(/[\t,]+|\s+/);
    const i = INDEX.get(rsid);
    if (i === undefined || !genotype) continue;
    const { ref, alt } = PANEL[i];
    const g = genotype.toUpperCase();
    const bases = g.split('|');
    if (!g.includes('|')) {
      throw new DnaFileError(`Marker ${rsid} has genotype "${genotype}". This demo needs phased DNA, written as "${ref}|${alt}".`);
    }
    if (bases.length !== 2 || !bases.every((b) => b === ref || b === alt)) {
      throw new DnaFileError(`Marker ${rsid} has genotype "${genotype}", expected two of ${ref}/${alt} separated by "|".`);
    }
    if (copies[0][i] === undefined) found++;
    copies[0][i] = bases[0] === alt ? 1 : 0;
    copies[1][i] = bases[1] === alt ? 1 : 0;
  }
  if (found === 0) {
    throw new DnaFileError('None of the demo markers were found. This demo only reads the synthetic sample files.');
  }
  if (found < MARKER_COUNT) {
    throw new DnaFileError(`Found ${found.toLocaleString()} of ${MARKER_COUNT.toLocaleString()} demo markers. The file is incomplete.`);
  }
  return { haplotypes: [copies[0] as number[], copies[1] as number[]], rowsRead, description };
}

// write phased genotypes out in a tab-separated raw-data format
export function formatDnaFile(haplotypes: Haplotypes, profile: string): string {
  const head = [
    '# zk and me sample DNA file',
    '# SYNTHETIC DATA. This is not real human DNA.',
    `# Profile: ${profile}`,
    '# Format: rsid, chromosome, position, phased genotype (tab-separated). The two alleles are',
    '# separated by "|": the copy inherited from one parent, then the other.',
    '# rsid\tchromosome\tposition\tgenotype',
  ];
  const rows = PANEL.map((m, i) => {
    const allele = (copy: 0 | 1) => (haplotypes[copy][i] === 1 ? m.alt : m.ref);
    return `${m.rsid}\t${m.chromosome}\t${m.position}\t${allele(0)}|${allele(1)}`;
  });
  return [...head, ...rows, ''].join('\n');
}

export interface SampleFile { file: string; name: string; text: string }

// a cousin pair and a stranger unique to one browser session, so visitors never share tokens
export function sessionSamples(seed: number): SampleFile[] {
  const tag = seed.toString(36).slice(-4);
  const shared = `${SHARED_WINDOWS[0]}-${SHARED_WINDOWS[SHARED_WINDOWS.length - 1]}`;
  const [a, b] = syntheticRelatives((seed ^ 0x9e3779b9) >>> 0);
  const [stranger] = syntheticRelatives((seed ^ 0x85ebca6b) >>> 0);
  return [
    { file: `cousin-a-${tag}.txt`, name: 'Cousin A', text: formatDnaFile(a, `Cousin A (session ${tag}). Shares windows ${shared} with Cousin B.`) },
    { file: `cousin-b-${tag}.txt`, name: 'Cousin B', text: formatDnaFile(b, `Cousin B (session ${tag}). Shares windows ${shared} with Cousin A.`) },
    { file: `stranger-${tag}.txt`, name: 'Stranger', text: formatDnaFile(stranger, `Stranger (session ${tag}). Not related to either cousin.`) },
  ];
}
