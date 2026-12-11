#!/usr/bin/env bash
set -euo pipefail

network="${1:-}"
if [[ "$network" != "testnet" && "$network" != "mainnet" ]]; then
  echo "Usage: scripts/deploy-sui-move.sh <testnet|mainnet>" >&2
  exit 2
fi

if ! command -v sui >/dev/null 2>&1; then
  echo "The Sui CLI is required. Install it from the official Sui documentation first." >&2
  exit 1
fi

active_network="$(sui client active-env 2>/dev/null || true)"
if [[ "$active_network" != "$network" ]]; then
  echo "Active Sui CLI environment is '$active_network'; switch it to '$network' and rerun." >&2
  exit 1
fi

package_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/../move/yetipure" && pwd)"
cd "$package_dir"
sui move build
echo "Publishing Yetipure to the explicitly selected $network environment."
sui client publish --gas-budget 100000000
