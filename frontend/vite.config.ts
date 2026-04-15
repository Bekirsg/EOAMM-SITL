import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    port: 3000,
    host: '0.0.0.0',
  },
  define: {
    // Expose env variables to the browser bundle
    'import.meta.env.VITE_ROSBRIDGE_URL':    JSON.stringify(process.env.VITE_ROSBRIDGE_URL ?? 'ws://localhost:9090'),
    'import.meta.env.VITE_ANTHROPIC_API_KEY': JSON.stringify(process.env.VITE_ANTHROPIC_API_KEY ?? ''),
  },
})
