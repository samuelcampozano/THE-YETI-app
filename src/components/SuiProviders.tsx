import type { ReactNode } from 'react'
import { DAppKitProvider } from '@mysten/dapp-kit-react'
import { registerEnokiWallets } from '@mysten/enoki'
import { suiClients, suiDAppKit } from '../lib/suiClient'

const enokiKey = import.meta.env.VITE_ENOKI_API_KEY?.trim()
const googleClientId = import.meta.env.VITE_GOOGLE_CLIENT_ID?.trim()

if (typeof window !== 'undefined' && enokiKey && googleClientId) {
  registerEnokiWallets({
    apiKey: enokiKey,
    providers: {
      google: {
        clientId: googleClientId,
        redirectUrl: window.location.href,
      },
    },
    clients: Object.values(suiClients),
    getCurrentNetwork: () => suiDAppKit.stores.$currentNetwork.get(),
  })
}

export default function SuiProviders({ children }: { children: ReactNode }) {
  return <DAppKitProvider dAppKit={suiDAppKit}>{children}</DAppKitProvider>
}
