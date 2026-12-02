/**
 * Inngangen `meshBrowser.test.ts` bygger og laster i en ekte Chromium: den
 * delte WebGL-tegneren, hurtiglageret for stillbildene og programvaretegneren,
 * slik appen bruker dem. Ikke en del av appen.
 */

export {
  configureMeshRaster,
  meshImageUrl,
  meshRasterCacheStats,
  softwareRasterBackend,
  sweepMeshImages,
} from '../../domain/meshRaster'
export { meshStillFrame } from '../../domain/meshFill'
export { renderSoftware } from '../../domain/mesh/software'
export { shownInDocument, webglRasterBackend } from './rasterBackend'
export { toCanvas } from 'html-to-image'
