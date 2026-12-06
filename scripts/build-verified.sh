#!/usr/bin/env bash
# Reproducible SBPF v3 build of the program, matching the verified build on devnet.
# Devnet no longer accepts v0-v2 programs, so deploy this output, not plain `anchor build`.
# Needs Docker and solana-verify (cargo install solana-verify). Run from the repo root.
#   ./scripts/build-verified.sh
#   solana program deploy target/deploy/zk_genome.so --program-id 9q6kP67QT8gwSwszckPaU1b9wvV1qMjzLJg3C1NwRDtP -u devnet
set -euo pipefail
IMAGE="${IMAGE:-solanafoundation/solana-verifiable-build:4.3.0}"

command -v solana-verify >/dev/null || { echo "Install solana-verify: cargo install solana-verify"; exit 1; }
docker info >/dev/null 2>&1 || { echo "Start Docker first"; exit 1; }

solana-verify build --library-name zk_genome --arch v3 --base-image "$IMAGE"
echo
echo "Executable hash:"
solana-verify get-executable-hash target/deploy/zk_genome.so
