import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'react-vendor',
              test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/,
            },
            {
              name: 'motion-vendor',
              test: /node_modules[\\/](framer-motion|motion|motion-dom|motion-utils)[\\/]/,
            },
            {
              name: 'supabase-vendor',
              test: /node_modules[\\/](@supabase|@supabase-js)[\\/]/,
            },
            {
              name: 'sui-vendor',
              test: /node_modules[\\/]@mysten[\\/]sui[\\/]/,
            },
            {
              name: 'wallet-vendor',
              test: /node_modules[\\/]@mysten[\\/](dapp-kit-react|dapp-kit-core|enoki|wallet-standard|window-wallet-core|slush-wallet|webcrypto-signer|utils|bcs)[\\/]/,
            },
            {
              name: 'query-vendor',
              test: /node_modules[\\/]@tanstack[\\/]/,
            },
            {
              name: 'icons-vendor',
              test: /node_modules[\\/]lucide-react[\\/]/,
            },
          ],
        },
      },
    },
  },
})
