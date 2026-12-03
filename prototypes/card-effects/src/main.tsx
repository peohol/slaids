import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { enableMeshFillsTrial } from '../../../src/domain/fill'
import { configureMeshRaster } from '../../../src/domain/meshRaster'
import { shownInDocument, webglRasterBackend } from '../../../src/ui/mesh/rasterBackend'
import { Lab } from './Lab'
import '../../../src/styles/global.css'
import '../../../src/styles/slide.css'
import './lab.css'

// Som appen (`src/main.tsx`): mesh-stillbildene fra én delt WebGL-kontekst.
// Mesh-fyll er ikke sluppet i Slaids ennå; prøvesiden slår dem på for seg selv.
configureMeshRaster({ backend: webglRasterBackend(), url: 'blob', level: 0, retain: shownInDocument })
enableMeshFillsTrial()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Lab />
  </StrictMode>,
)
