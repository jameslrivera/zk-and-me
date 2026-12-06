import { Buffer } from 'buffer';

/** A field element (decimal string, bigint or number) as 32 big-endian bytes — the encoding groth16-solana and the program expect. */
export function toBE32(value: bigint | string | number): Uint8Array {
  const hex = BigInt(value).toString(16).padStart(64, '0');
  if (hex.length > 64) throw new Error('Value does not fit in 32 bytes');
  return Uint8Array.from(Buffer.from(hex, 'hex'));
}

/** A 32-byte wallet key as the circuit's ownerHi and ownerLo signals (16 bytes each). */
export function ownerSignals(key: Uint8Array): [string, string] {
  const h = Buffer.from(key).toString('hex');
  return [BigInt('0x' + h.slice(0, 32)).toString(), BigInt('0x' + h.slice(32)).toString()];
}

export const toArr = (bytes: Uint8Array): number[] => Array.from(bytes);

export const hex = (bytes: Uint8Array | number[]): string => '0x' + Buffer.from(Uint8Array.from(bytes)).toString('hex');

export function short(s: string, head = 4, tail = 4): string {
  return s.length <= head + tail + 1 ? s : `${s.slice(0, head)}…${s.slice(-tail)}`;
}

export const shortHex = (bytes: Uint8Array | number[]): string => short(hex(bytes), 6, 4);
