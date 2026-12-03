/**
 * WebGL 2-tegner for mesh-gradienter.
 *
 * Trekantnettet regnes ut på CPU-en (det er det samme nettet som
 * gyldighetskontrollen bruker) og lastes opp med rutenettsparametrene (U, V) i
 * hvert hjørne. Fargen beregnes per piksel i skyggeleggeren fra et lite
 * flyttallsbilde med knutepunktenes OKLab-farger. Dermed er fargeforløpet
 * glatt uansett hvor fint nettet er delt opp, og ingen trekantkanter synes.
 */

import { LMS_TO_TARGET, type Mat3, type TargetGamut } from '../../domain/mesh/color'
import type { MeshFrame } from '../../domain/mesh/animation'
import { RENDER_SEGMENTS, tessellate, type Tessellation } from '../../domain/mesh/geometry'
import { buildColorGrid } from '../../domain/mesh/shading'
import type { ImageRegion } from '../../domain/mesh/software'
import { FRAGMENT_SHADER, VERTEX_SHADER } from './shaders'

export interface WebGLRendererOptions {
  /** Ønsket fargerom; brukes bare om nettleseren og skjermen støtter det. */
  gamut?: TargetGamut
  /** Behold bildet etter tegning (trengs for å lese det ut til PNG). */
  preserveDrawingBuffer?: boolean
}

function columnMajor(m: Mat3): Float32Array {
  return new Float32Array([m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]])
}

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type)
  if (!shader) throw new Error('Kunne ikke lage skyggelegger.')
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader)
    gl.deleteShader(shader)
    throw new Error(`Skyggeleggeren kompilerte ikke: ${log ?? ''}`)
  }
  return shader
}

export class WebGLMeshRenderer {
  readonly gamut: TargetGamut
  private readonly gl: WebGL2RenderingContext
  private readonly program: WebGLProgram
  private readonly vao: WebGLVertexArrayObject
  private readonly positionBuffer: WebGLBuffer
  private readonly paramBuffer: WebGLBuffer
  private readonly indexBuffer: WebGLBuffer
  private readonly texture: WebGLTexture
  private readonly uniforms: Record<'colors' | 'grid' | 'smooth' | 'lmsToRgb' | 'dither' | 'view' | 'pixelOffset', WebGLUniformLocation | null>
  private indexCount = 0
  private lastLayout = ''

  /** Kaster hvis WebGL 2 mangler; se {@link createRenderer} for reserveløsningen. */
  constructor(readonly canvas: HTMLCanvasElement | OffscreenCanvas, options: WebGLRendererOptions = {}) {
    const gl = canvas.getContext('webgl2', {
      antialias: false,
      alpha: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: options.preserveDrawingBuffer ?? false,
    }) as WebGL2RenderingContext | null
    if (!gl) throw new Error('WebGL 2 er ikke tilgjengelig.')
    this.gl = gl
    const wanted = options.gamut ?? 'srgb'
    if (wanted === 'display-p3' && 'drawingBufferColorSpace' in gl) {
      gl.drawingBufferColorSpace = 'display-p3'
      this.gamut = gl.drawingBufferColorSpace === 'display-p3' ? 'display-p3' : 'srgb'
    } else {
      this.gamut = 'srgb'
    }

    const program = gl.createProgram()
    gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERTEX_SHADER))
    gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER))
    gl.bindAttribLocation(program, 0, 'aPosition')
    gl.bindAttribLocation(program, 1, 'aParam')
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(`Programmet lenket ikke: ${gl.getProgramInfoLog(program) ?? ''}`)
    this.program = program
    this.uniforms = {
      colors: gl.getUniformLocation(program, 'uColors'),
      grid: gl.getUniformLocation(program, 'uGrid'),
      smooth: gl.getUniformLocation(program, 'uSmooth'),
      lmsToRgb: gl.getUniformLocation(program, 'uLmsToRgb'),
      dither: gl.getUniformLocation(program, 'uDither'),
      view: gl.getUniformLocation(program, 'uView'),
      pixelOffset: gl.getUniformLocation(program, 'uPixelOffset'),
    }

    this.vao = gl.createVertexArray()
    gl.bindVertexArray(this.vao)
    this.positionBuffer = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, this.positionBuffer)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    this.paramBuffer = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, this.paramBuffer)
    gl.enableVertexAttribArray(1)
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 0, 0)
    this.indexBuffer = gl.createBuffer()
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.indexBuffer)
    gl.bindVertexArray(null)

    this.texture = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, this.texture)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  }

  /** Tegnebufferen nettleseren faktisk ga lerretet; den kan være mindre enn lerretets størrelse. */
  get drawingBufferSize(): { width: number; height: number } {
    return { width: this.gl.drawingBufferWidth, height: this.gl.drawingBufferHeight }
  }

  /** Største bildestørrelse GPU-en kan tegne i én omgang. */
  get maxSize(): number {
    const dims = this.gl.getParameter(this.gl.MAX_VIEWPORT_DIMS) as Int32Array
    return Math.min(dims[0], dims[1], this.gl.getParameter(this.gl.MAX_RENDERBUFFER_SIZE) as number)
  }

  get isContextLost(): boolean {
    return this.gl.isContextLost()
  }

  private upload(tess: Tessellation): void {
    const gl = this.gl
    gl.bindVertexArray(this.vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.positionBuffer)
    gl.bufferData(gl.ARRAY_BUFFER, tess.positions, gl.DYNAMIC_DRAW)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.paramBuffer)
    gl.bufferData(gl.ARRAY_BUFFER, tess.params, gl.DYNAMIC_DRAW)
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.indexBuffer)
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, tess.indices, gl.DYNAMIC_DRAW)
    gl.bindVertexArray(null)
    this.indexCount = tess.indices.length
  }

  /**
   * Tegner bildet i hele lerretet (lerretets egen pikselstørrelse). Med
   * `region` tegnes bare det utsnittet av et større bilde, slik at store
   * bilder kan lages flis for flis; lerretet har da utsnittets størrelse.
   */
  render(
    frame: MeshFrame,
    options: { dither?: boolean; tessellation?: Tessellation; region?: { image: { width: number; height: number }; area: ImageRegion } } = {},
  ): void {
    const gl = this.gl
    if (gl.isContextLost()) return
    const tess = options.tessellation ?? tessellate(frame, frame.positions, frame.handles, RENDER_SEGMENTS)
    this.upload(tess)
    const grid = buildColorGrid(frame.rows, frame.cols, frame.colors)
    const width = grid.stride
    const height = frame.rows + 2
    const rgba = new Float32Array(width * height * 4)
    for (let k = 0; k < width * height; k++) {
      rgba[k * 4] = grid.data[k * 3]
      rgba[k * 4 + 1] = grid.data[k * 3 + 1]
      rgba[k * 4 + 2] = grid.data[k * 3 + 2]
      rgba[k * 4 + 3] = 1
    }
    gl.bindTexture(gl.TEXTURE_2D, this.texture)
    const layout = `${width}x${height}`
    if (layout !== this.lastLayout) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, width, height, 0, gl.RGBA, gl.FLOAT, rgba)
      this.lastLayout = layout
    } else {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, width, height, gl.RGBA, gl.FLOAT, rgba)
    }

    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight)
    gl.useProgram(this.program)
    gl.activeTexture(gl.TEXTURE0)
    gl.uniform1i(this.uniforms.colors, 0)
    gl.uniform2i(this.uniforms.grid, frame.cols, frame.rows)
    gl.uniform1i(this.uniforms.smooth, frame.interpolation === 'smooth' ? 1 : 0)
    gl.uniformMatrix3fv(this.uniforms.lmsToRgb, false, columnMajor(LMS_TO_TARGET[this.gamut]))
    gl.uniform1f(this.uniforms.dither, options.dither === false ? 0 : 1)
    const region = options.region
    if (region) {
      const { image, area } = region
      gl.uniform4f(this.uniforms.view, area.x / image.width, area.y / image.height, area.width / image.width, area.height / image.height)
      // gl_FragCoord teller nedenfra.
      gl.uniform2f(this.uniforms.pixelOffset, area.x, image.height - area.y - area.height)
    } else {
      gl.uniform4f(this.uniforms.view, 0, 0, 1, 1)
      gl.uniform2f(this.uniforms.pixelOffset, 0, 0)
    }
    gl.bindVertexArray(this.vao)
    gl.drawElements(gl.TRIANGLES, this.indexCount, gl.UNSIGNED_INT, 0)
    gl.bindVertexArray(null)
  }

  /**
   * Bildet som RGBA-piksler, radvis ovenfra (WebGL leser nedenfra). Kalles
   * rett etter `render`, før nettleseren rekker å vise eller tømme bildet.
   */
  /**
   * WebGL-feilene siden sist (og nullstill dem). En feil som ikke mister
   * konteksten, kan gi en buffer med riktig lengde, men feil piksler.
   */
  takeErrors(): number[] {
    const gl = this.gl
    const errors: number[] = []
    // getError gir én feil om gangen; noen få er nok til å tømme den.
    for (let error = gl.getError(); error !== gl.NO_ERROR && errors.length < 8; error = gl.getError()) errors.push(error)
    return errors
  }

  readPixels(): Uint8Array {
    const gl = this.gl
    const width = gl.drawingBufferWidth
    const height = gl.drawingBufferHeight
    const bottomUp = new Uint8Array(width * height * 4)
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, bottomUp)
    const rows = new Uint8Array(bottomUp.length)
    const stride = width * 4
    for (let y = 0; y < height; y++) rows.set(bottomUp.subarray((height - 1 - y) * stride, (height - y) * stride), y * stride)
    return rows
  }

  /**
   * Frigjør GPU-ressursene. `releaseContext` gir også fra seg konteksten; det
   * skal ikke skje når en tapt kontekst nettopp er gjenopprettet og lerretet
   * skal tegnes på nytt.
   */
  dispose(releaseContext = true): void {
    const gl = this.gl
    gl.deleteBuffer(this.positionBuffer)
    gl.deleteBuffer(this.paramBuffer)
    gl.deleteBuffer(this.indexBuffer)
    gl.deleteTexture(this.texture)
    gl.deleteVertexArray(this.vao)
    gl.deleteProgram(this.program)
    if (releaseContext) gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
}
