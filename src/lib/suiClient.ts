import { createDAppKit } from '@mysten/dapp-kit-react'
import { SuiGrpcClient } from '@mysten/sui/grpc'

export const suiNetworks = ['testnet', 'mainnet'] as const
export type SuiNetwork = (typeof suiNetworks)[number]

const grpcEndpoints: Record<SuiNetwork, string> = {
  testnet: 'https://fullnode.testnet.sui.io:443',
  mainnet: 'https://fullnode.mainnet.sui.io:443',
}

export const suiClients: Record<SuiNetwork, SuiGrpcClient> = {
  testnet: new SuiGrpcClient({ network: 'testnet', baseUrl: grpcEndpoints.testnet }),
  mainnet: new SuiGrpcClient({ network: 'mainnet', baseUrl: grpcEndpoints.mainnet }),
}

export const suiDAppKit = createDAppKit({
  networks: [...suiNetworks],
  defaultNetwork: 'testnet',
  createClient: (network) => suiClients[network],
  // Avoid the embedded Slush metadata fetch; installed Slush wallets remain available through Wallet Standard.
  slushWalletConfig: null,
})

declare module '@mysten/dapp-kit-react' {
  interface Register {
    dAppKit: typeof suiDAppKit
  }
}
