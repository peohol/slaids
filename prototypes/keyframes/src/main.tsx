import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { configureMeshRaster } from '../../../src/domain/meshRaster'
import { appMeshGpu, shownInDocument, webglRasterBackend } from '../../../src/ui/mesh/rasterBackend'
import { App } from './ui/App'
import '../../../src/styles/global.css'
import '../../../src/styles/slide.css'
import '../../../src/styles/editor.css'
import './keyframes.css'
import './prototype.css'

// Som appen (`src/main.tsx`): stillbildene av animerte gradienter kommer fra én delt WebGL-kontekst.
configureMeshRaster({ backend: webglRasterBackend(appMeshGpu), url: 'blob', level: 0, retain: shownInDocument })

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
