import { PublicKey, type Transaction, type VersionedTransaction } from '@solana/web3.js';
import type { Wallet } from './chain';

/* eslint-disable @typescript-eslint/no-explicit-any */
interface PhantomProvider {
  isPhantom?: boolean;
  publicKey: { toBytes(): Uint8Array } | null;
  connect(opts?: { onlyIfTrusted?: boolean }): Promise<{ publicKey: { toBytes(): Uint8Array } }>;
  disconnect(): Promise<void>;
  signTransaction<T extends Transaction | VersionedTransaction>(tx: T): Promise<T>;
  signAllTransactions<T extends Transaction | VersionedTransaction>(txs: T[]): Promise<T[]>;
  on(event: 'accountChanged' | 'disconnect', fn: (pk?: unknown) => void): void;
  off?(event: string, fn: (...a: unknown[]) => void): void;
}

export const PHANTOM_DOWNLOAD = 'https://phantom.com/download';

export function phantomProvider(): PhantomProvider | null {
  const w = window as any;
  const p = w.phantom?.solana ?? w.solana;
  return p?.isPhantom ? p : null;
}

function asWallet(p: PhantomProvider, key: { toBytes(): Uint8Array }): Wallet {
  return {
    publicKey: new PublicKey(key.toBytes()),
    signTransaction: (tx) => p.signTransaction(tx),
    signAllTransactions: (txs) => p.signAllTransactions(txs),
  };
}

/** Opens the Phantom approval, or reconnects silently when the site is already trusted. */
export async function connectPhantom(silent = false): Promise<Wallet | null> {
  const p = phantomProvider();
  if (!p) return null;
  const { publicKey } = await p.connect(silent ? { onlyIfTrusted: true } : undefined);
  return asWallet(p, publicKey);
}

export async function disconnectPhantom() {
  await phantomProvider()?.disconnect();
}

/** Calls back when the user switches account or disconnects inside Phantom. */
export function onPhantomChange(fn: () => void) {
  const p = phantomProvider();
  if (!p) return () => {};
  p.on('accountChanged', fn);
  p.on('disconnect', fn);
  return () => { p.off?.('accountChanged', fn); p.off?.('disconnect', fn); };
}
