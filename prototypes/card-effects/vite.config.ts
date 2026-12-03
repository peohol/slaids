import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath, URL } from 'node:url'

/*
 * Prøvesidens eget bygg, adskilt fra Slaids' app. Den tegner med Slaids' egen
 * slidetegner (`src/ui/slide/`) og mesh-motor (`src/domain/mesh/`,
 * `src/ui/mesh/`), så utviklingsserveren må få lese repoets rot. Ingen egne
 * pakker. `base: './'` gjør at bygget kan legges på hvilken som helst adresse.
 */
const repoRoot = fileURLToPath(new URL('../..', import.meta.url))

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  base: './',
  plugins: [react()],
  build: { outDir: 'dist', emptyOutDir: true, target: 'es2022' },
  server: { port: 5181, strictPort: true, fs: { allow: [repoRoot] } },
  preview: { port: 4181, strictPort: true },
})
