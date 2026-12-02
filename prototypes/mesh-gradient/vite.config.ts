import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath, URL } from 'node:url'

/*
 * Prototypens eget bygg, adskilt fra Slaids' app. Den bruker de samme pakkene
 * som hovedappen (installert i repoets rot) og legger ingen nye til.
 * Gradientmotoren og WebGL-tegneren er Slaids' egne (`src/domain/mesh/`,
 * `src/ui/mesh/`, § 14.2), så utviklingsserveren må få lese repoets rot.
 * `base: './'` gjør at det bygde resultatet kan legges på hvilken som helst
 * adresse, også i en undermappe.
 */
const repoRoot = fileURLToPath(new URL('../..', import.meta.url))

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  base: './',
  plugins: [react()],
  build: { outDir: 'dist', emptyOutDir: true, target: 'es2022' },
  server: { port: 5180, strictPort: true, fs: { allow: [repoRoot] } },
  preview: { port: 4180, strictPort: true },
})
