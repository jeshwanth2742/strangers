import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
export default defineConfig({
  plugins: [react()],
  server: { proxy: { '/ws': { target: 'ws://localhost:8080', ws: true } } },
  // Vercel builds into dist; local single-app builds go into Spring Boot's static folder
  build: { outDir: process.env.VERCEL ? 'dist' : '../src/main/resources/static', emptyOutDir: true }
})
