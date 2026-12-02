import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath, URL } from 'node:url'

/*
 * Prototypens eget bygg, helt adskilt fra Slaids. Den bruker de samme
 * pakkene som hovedappen (installert i repoets rot) og legger ingen nye til.
 * `base: './'` gjør at det bygde resultatet kan legges på hvilken som helst
 * adresse, også i en undermappe.
 */
export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  base: './',
  plugins: [react()],
  build: { outDir: 'dist', emptyOutDir: true, target: 'es2022' },
  server: { port: 5180, strictPort: true },
  preview: { port: 4180, strictPort: true },
})
