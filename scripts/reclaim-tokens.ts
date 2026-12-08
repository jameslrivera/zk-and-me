// Closes expired token accounts and returns each deposit to the wallet that paid it.
// Anyone can run it; your Solana CLI wallet (~/.config/solana/id.json) only pays the fees.
//   npx tsx scripts/reclaim-tokens.ts     (devnet by default; set RPC_URL to override)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AnchorProvider, Program, Wallet, utils, type Idl } from '@coral-xyz/anchor';
import { Connection, Keypair } from '@solana/web3.js';

const EPOCH_SECONDS = 7 * 24 * 60 * 60;

async function main() {
  const idl = JSON.parse(fs.readFileSync(new URL('../app/src/idl/zk_genome.json', import.meta.url), 'utf8')) as Idl;
  const secret = JSON.parse(fs.readFileSync(path.join(os.homedir(), '.config/solana/id.json'), 'utf8'));
  const connection = new Connection(process.env.RPC_URL ?? 'https://api.devnet.solana.com', 'confirmed');
  const program = new Program(idl, new AnchorProvider(connection, new Wallet(Keypair.fromSecretKey(Uint8Array.from(secret))), { commitment: 'confirmed' }));

  const now = Math.floor((await connection.getBlockTime(await connection.getSlot()))! / EPOCH_SECONDS);
  const disc = idl.accounts!.find((a) => a.name === 'TokenEntry')!.discriminator;
  const accounts = await connection.getProgramAccounts(program.programId, {
    filters: [{ memcmp: { offset: 0, bytes: utils.bytes.bs58.encode(Uint8Array.from(disc)) } }],
  });

  let closed = 0, lamports = 0;
  for (const { pubkey, account } of accounts) {
    const entry = program.coder.accounts.decode('tokenEntry', account.data);
    if (Number(entry.epoch) >= now - 1 || !entry.holders.length) continue;
    try {
      await (program.methods as any).closeToken().accountsStrict({ tokenEntry: pubkey, rentReceiver: entry.holders[0] }).rpc();
      closed++;
      lamports += account.lamports;
    } catch (e) {
      console.warn(`Could not close ${pubkey.toBase58()}: ${(e as Error).message.split('\n')[0]}`);
    }
  }
  console.log(`Closed ${closed} of ${accounts.length} token accounts, returning ${(lamports / 1e9).toFixed(4)} SOL to their payers.`);
}

main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
