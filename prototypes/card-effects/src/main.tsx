import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { configureMeshRaster } from '../../../src/domain/meshRaster'
import { shownInDocument, webglRasterBackend } from '../../../src/ui/mesh/rasterBackend'
import { Lab } from './Lab'
import '../../../src/styles/global.css'
import '../../../src/styles/slide.css'
import './lab.css'

// Som appen (`src/main.tsx`): mesh-stillbildene fra én delt WebGL-kontekst.
configureMeshRaster({ backend: webglRasterBackend(), url: 'blob', level: 0, retain: shownInDocument })

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Lab />
  </StrictMode>,
)
