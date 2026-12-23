/**
 * Video gjennom Agent Core (IMPLEMENTATION_PLAN.md § 26.1, 1A.4, 1B og 3).
 *
 * Alt går gjennom `runOperation`, som i `interactive.test.ts`: det er der en
 * agent kommer inn, med skjema og konvolutt. Påstandene er reglene, ikke ett
 * eksempel: et utelatt felt beholder verdien, et uttrykkelig tidspunkt vinner
 * over lenkens, en avvisning skriver ingenting, en sone med annet innhold mister
 * aldri innholdet sitt, og det som er skrevet, leses tilbake likt av
 * `get_presentation`, `inspect_slide` og sandkassen.
 */

import { afterEach, describe, expect, it } from 'vitest'
import type { Presentation, VideoMedia } from '../domain/types'
import type {
  ContentSlideInspection,
  InspectedVideo,
  PresentationView,
  VideoSlideInspection,
  ZoneInspection,
} from './operations/deck'
import type { SandboxItemView } from './operations/sandbox'
import type { VideoSlideView, ZoneVideoView } from './operations/video'
import {
  agentOperation,
  agentRefusal,
  closeTestDatabases,
  newAgentDeck,
  storedPresentation,
  testAgentContext,
  type NewDeck,
} from './testDeck'
import type { AgentContext } from './types'

afterEach(closeTestDatabases)

const ID = 'M7lc1UVf-VE'
const OTHER_ID = 'dQw4w9WgXcQ'

function storedVideoSlide(presentation: Presentation, slideId: string): VideoMedia {
  const slide = presentation.slides.find((candidate) => candidate.id === slideId)
  if (slide?.kind !== 'video') throw new Error(`Slide ${slideId} er ikke en videoslide`)
  return slide.video
}

async function deckWithVideo(
  context: AgentContext,
  input: Record<string, unknown> = {},
): Promise<{ deck: NewDeck; view: VideoSlideView }> {
  const deck = await newAgentDeck(context)
  const view = await agentOperation<VideoSlideView>(context, 'add_video_slide', {
    presentationId: deck.presentationId,
    link: `https://youtu.be/${ID}?t=90`,
    ...input,
  })
  return { deck, view }
}

async function zoneOf(context: AgentContext, deck: NewDeck, nodeId = deck.rootNodeId): Promise<ZoneInspection> {
  const inspected = await agentOperation<ContentSlideInspection>(context, 'inspect_slide', {
    presentationId: deck.presentationId,
    slideId: deck.slideId,
  })
  const zone = inspected.zones.find((candidate) => candidate.nodeId === nodeId)
  if (!zone) throw new Error(`Fant ikke sonen ${nodeId}`)
  return zone
}

describe('add_video_slide', () => {
  it('legger sliden sist og svarer med videoen slik den er lagret', async () => {
    const context = testAgentContext()
    const { deck, view } = await deckWithVideo(context)

    const expected: InspectedVideo = {
      provider: 'youtube',
      videoId: ID,
      link: `https://www.youtube.com/watch?v=${ID}&t=90s`,
      label: null,
      startSeconds: 90,
      endSeconds: null,
      autoplay: false,
      muted: false,
    }
    expect(view).toEqual({
      presentationId: deck.presentationId,
      slideId: view.slideId,
      index: 2,
      slideCount: 3,
      kind: 'video',
      video: expected,
      revision: expect.any(String),
    })
    const stored = await storedPresentation(context, deck.presentationId)
    expect(storedVideoSlide(stored, view.slideId)).toEqual({
      source: { provider: 'youtube', videoId: ID },
      playback: { startSeconds: 90, endSeconds: null, autoplay: false, muted: false },
    })
  })

  it('lar uttrykkelige felt vinne over tider i lenken, og tar posisjon og etikett', async () => {
    const context = testAgentContext()
    const { view } = await deckWithVideo(context, {
      link: `https://www.youtube.com/watch?v=${ID}&t=1m30s&end=200`,
      index: 1,
      label: '  Intervju  ',
      startSeconds: 30,
      autoplay: true,
      muted: true,
    })
    expect(view.index).toBe(1)
    expect(view.video).toMatchObject({
      label: 'Intervju',
      // Eksplisitt start vinner; slutten lenken oppga, står når den ikke er overstyrt.
      startSeconds: 30,
      endSeconds: 200,
      autoplay: true,
      muted: true,
    })
  })

  it('avviser en lenke som ikke er én video hos YouTube eller Vimeo, og skriver ingenting', async () => {
    const context = testAgentContext()
    const deck = await newAgentDeck(context)
    const before = await storedPresentation(context, deck.presentationId)

    for (const link of [
      'https://www.youtube.com/playlist?list=PL123',
      `https://vimeo.com/${ID}`,
      'https://vimeo.com/channels/staffpicks',
      `https://evil-youtube.com/watch?v=${ID}`,
      `<iframe src="https://www.youtube.com/embed/${ID}"></iframe>`,
      `http://youtu.be/${ID}`,
      '',
    ]) {
      const refused = await agentRefusal(context, 'add_video_slide', {
        presentationId: deck.presentationId,
        link,
      })
      expect(refused.code, link).toBe('INVALID_VIDEO')
    }
    // Tider som ikke henger sammen er en ugyldig video, ikke en reparasjon.
    const backwards = await agentRefusal(context, 'add_video_slide', {
      presentationId: deck.presentationId,
      link: `https://youtu.be/${ID}`,
      startSeconds: 60,
      endSeconds: 30,
    })
    expect(backwards.code).toBe('INVALID_VIDEO')

    const after = await storedPresentation(context, deck.presentationId)
    expect(after.slides).toHaveLength(before.slides.length)
    expect(after.updatedAt).toBe(before.updatedAt)
  })

  it('krever en lenke, hele sekunder og aldri forsidens plass', async () => {
    const context = testAgentContext()
    const deck = await newAgentDeck(context)
    const noLink = await agentRefusal(context, 'add_video_slide', { presentationId: deck.presentationId })
    expect(noLink.code).toBe('INVALID_INPUT')

    const fraction = await agentRefusal(context, 'add_video_slide', {
      presentationId: deck.presentationId,
      link: `https://youtu.be/${ID}`,
      startSeconds: 1.5,
    })
    expect(fraction.code).toBe('INVALID_INPUT')

    const first = await agentRefusal(context, 'add_video_slide', {
      presentationId: deck.presentationId,
      link: `https://youtu.be/${ID}`,
      index: 0,
    })
    expect(first.code).toBe('FIRST_SLIDE_MUST_BE_SECTION')
  })

  it('skriver mot en revisjon, som enhver annen skriving', async () => {
    const context = testAgentContext()
    const deck = await newAgentDeck(context)
    const stale = await agentRefusal(context, 'add_video_slide', {
      presentationId: deck.presentationId,
      expectedRevision: 'ikke-denne',
      link: `https://youtu.be/${ID}`,
    })
    expect(stale.code).toBe('CONFLICT')
  })
})

describe('å lese en videoslide', () => {
  it('listes og inspiseres med videoen, uten soner, tekst eller filer', async () => {
    const context = testAgentContext()
    const { deck, view } = await deckWithVideo(context, { label: 'Demo' })

    const presentation = await agentOperation<PresentationView>(context, 'get_presentation', {
      presentationId: deck.presentationId,
    })
    expect(presentation.slides[2]).toEqual({
      slideId: view.slideId,
      index: 2,
      kind: 'video',
      video: view.video,
      transition: { own: null, effective: { kind: 'none', durationMs: 0, source: 'default' } },
      start: { own: null, effective: { kind: 'click' } },
    })

    const inspected = await agentOperation<VideoSlideInspection>(context, 'inspect_slide', {
      presentationId: deck.presentationId,
      slideId: view.slideId,
    })
    expect(inspected).toEqual({
      ...presentation.slides[2],
      presentationId: deck.presentationId,
      revision: presentation.revision,
    })
    expect('zones' in inspected).toBe(false)

    // Sluttkontrollen leser et dekk med video uten å snuble.
    const report = await agentOperation<{ issues: unknown[] }>(context, 'validate_presentation', {
      presentationId: deck.presentationId,
    })
    expect(Array.isArray(report.issues)).toBe(true)
  })

  it('følger med når sliden dupliseres, som enhver annen slide', async () => {
    const context = testAgentContext()
    const { deck, view } = await deckWithVideo(context, { label: 'Demo' })
    await agentOperation(context, 'duplicate_slide', {
      presentationId: deck.presentationId,
      slideId: view.slideId,
    })
    const stored = await storedPresentation(context, deck.presentationId)
    const copy = stored.slides[3]
    expect(copy.kind).toBe('video')
    expect(copy.id).not.toBe(view.slideId)
    expect(storedVideoSlide(stored, copy.id)).toEqual(storedVideoSlide(stored, view.slideId))
  })
})

describe('set_video_slide', () => {
  it('beholder alt som utelates', async () => {
    const context = testAgentContext()
    const { deck, view } = await deckWithVideo(context, {
      link: `https://youtu.be/${ID}?t=90&end=300`,
      label: 'Demo',
      autoplay: true,
    })

    const relabeled = await agentOperation<VideoSlideView>(context, 'set_video_slide', {
      presentationId: deck.presentationId,
      slideId: view.slideId,
      label: 'Nytt navn',
    })
    expect(relabeled.video).toEqual({ ...view.video, label: 'Nytt navn' })

    const muted = await agentOperation<VideoSlideView>(context, 'set_video_slide', {
      presentationId: deck.presentationId,
      slideId: view.slideId,
      muted: true,
    })
    expect(muted.video).toEqual({ ...view.video, label: 'Nytt navn', muted: true })

    // Samme video uten tider i lenken: tidene som var lagret, står.
    const sameVideo = await agentOperation<VideoSlideView>(context, 'set_video_slide', {
      presentationId: deck.presentationId,
      slideId: view.slideId,
      link: `https://www.youtube.com/watch?v=${ID}`,
    })
    expect(sameVideo.video).toMatchObject({ startSeconds: 90, endSeconds: 300 })

    const cleared = await agentOperation<VideoSlideView>(context, 'set_video_slide', {
      presentationId: deck.presentationId,
      slideId: view.slideId,
      label: null,
      endSeconds: null,
    })
    expect(cleared.video).toMatchObject({ label: null, startSeconds: 90, endSeconds: null })
    const stored = await storedPresentation(context, deck.presentationId)
    expect(storedVideoSlide(stored, view.slideId).label).toBeUndefined()
  })

  it('lar et uttrykkelig tidspunkt vinne over tidspunktet i en ny lenke', async () => {
    const context = testAgentContext()
    const { deck, view } = await deckWithVideo(context, { label: 'Demo', muted: true })

    const changed = await agentOperation<VideoSlideView>(context, 'set_video_slide', {
      presentationId: deck.presentationId,
      slideId: view.slideId,
      link: `https://youtu.be/${OTHER_ID}?t=45&end=120`,
      startSeconds: 10,
    })
    expect(changed.video).toMatchObject({
      videoId: OTHER_ID,
      startSeconds: 10,
      endSeconds: 120,
      // Etikett og avspillingsvalg følger med når videoen byttes.
      label: 'Demo',
      muted: true,
    })

    // En annen video tar ikke med seg tidene til den forrige.
    const back = await agentOperation<VideoSlideView>(context, 'set_video_slide', {
      presentationId: deck.presentationId,
      slideId: view.slideId,
      link: `https://youtu.be/${ID}`,
    })
    expect(back.video).toMatchObject({ videoId: ID, startSeconds: 0, endSeconds: null })
  })

  it('avviser en ugyldig endring i sin helhet og lar videoen stå', async () => {
    const context = testAgentContext()
    const { deck, view } = await deckWithVideo(context, { label: 'Demo' })
    const before = await storedPresentation(context, deck.presentationId)

    for (const input of [
      { link: 'https://www.youtube.com/@kanal', label: 'Skulle ikke lagres' },
      { endSeconds: 30, label: 'Skulle ikke lagres' },
      { label: 'x'.repeat(500) },
      { label: 'to\nlinjer' },
    ]) {
      const refused = await agentRefusal(context, 'set_video_slide', {
        presentationId: deck.presentationId,
        slideId: view.slideId,
        ...input,
      })
      expect(refused.code, JSON.stringify(input)).toBe('INVALID_VIDEO')
    }
    const after = await storedPresentation(context, deck.presentationId)
    expect(after.updatedAt).toBe(before.updatedAt)
    expect(storedVideoSlide(after, view.slideId)).toEqual(storedVideoSlide(before, view.slideId))
  })

  it('krever at noe endres, og svarer en uendret video med samme revisjon', async () => {
    const context = testAgentContext()
    const { deck, view } = await deckWithVideo(context)
    const nothing = await agentRefusal(context, 'set_video_slide', {
      presentationId: deck.presentationId,
      slideId: view.slideId,
    })
    expect(nothing.code).toBe('INVALID_INPUT')

    const same = await agentOperation<VideoSlideView & { revision: string }>(context, 'set_video_slide', {
      presentationId: deck.presentationId,
      slideId: view.slideId,
      muted: false,
    })
    expect(same.revision).toBe((view as VideoSlideView & { revision: string }).revision)
  })

  it('avviser feil slide med sin egen kode, og en ukjent slide som ukjent', async () => {
    const context = testAgentContext()
    const { deck } = await deckWithVideo(context)
    for (const slideId of [deck.slideId, deck.frontSlideId]) {
      const wrongKind = await agentRefusal(context, 'set_video_slide', {
        presentationId: deck.presentationId,
        slideId,
        label: 'Nei',
      })
      expect(wrongKind.code).toBe('NOT_A_VIDEO_SLIDE')
    }
    const unknown = await agentRefusal(context, 'set_video_slide', {
      presentationId: deck.presentationId,
      slideId: 'finnes-ikke',
      label: 'Nei',
    })
    expect(unknown.code).toBe('SLIDE_NOT_FOUND')
  })

  it('skriver mot en revisjon', async () => {
    const context = testAgentContext()
    const { deck, view } = await deckWithVideo(context)
    const stale = await agentRefusal(context, 'set_video_slide', {
      presentationId: deck.presentationId,
      slideId: view.slideId,
      expectedRevision: 'ikke-denne',
      label: 'Nei',
    })
    expect(stale.code).toBe('CONFLICT')
  })
})

describe('set_zone_video', () => {
  it('gjør en tom sone til en videosone, som inspiseres uten tekstfelt eller filer', async () => {
    const context = testAgentContext()
    const deck = await newAgentDeck(context)
    const written = await agentOperation<ZoneVideoView>(context, 'set_zone_video', {
      presentationId: deck.presentationId,
      expectedRevision: deck.revision,
      slideId: deck.slideId,
      nodeId: deck.rootNodeId,
      link: `https://www.youtube.com/shorts/${ID}`,
      label: 'Klipp',
    })
    expect(written).toMatchObject({
      slideId: deck.slideId,
      nodeId: deck.rootNodeId,
      video: { videoId: ID, label: 'Klipp', startSeconds: 0 },
    })

    const zone = await zoneOf(context, deck)
    expect(zone).toMatchObject({
      empty: false,
      contentKind: 'video',
      video: written.video,
      subfields: [],
      assetIds: [],
      referenceIds: [],
      fits: true,
    })
    expect(zone.cardTitle).toBeUndefined()
    expect(zone.image).toBeUndefined()
    expect(zone.subfieldAxis).toBeUndefined()
  })

  it('endrer en videosone felt for felt, og remove gjør den til en ufylt plass', async () => {
    const context = testAgentContext()
    const deck = await newAgentDeck(context)
    const target = { presentationId: deck.presentationId, slideId: deck.slideId, nodeId: deck.rootNodeId }
    const first = await agentOperation<ZoneVideoView>(context, 'set_zone_video', {
      ...target,
      link: `https://youtu.be/${ID}?t=20`,
      autoplay: true,
    })

    const relabeled = await agentOperation<ZoneVideoView>(context, 'set_zone_video', {
      ...target,
      label: 'Med etikett',
    })
    expect(relabeled.video).toEqual({ ...first.video, label: 'Med etikett' })

    const explicit = await agentOperation<ZoneVideoView>(context, 'set_zone_video', {
      ...target,
      link: `https://youtu.be/${ID}?t=50`,
      startSeconds: 5,
    })
    expect(explicit.video).toMatchObject({ startSeconds: 5, autoplay: true, label: 'Med etikett' })

    const removed = await agentOperation<ZoneVideoView>(context, 'set_zone_video', { ...target, remove: true })
    expect(removed.video).toBeNull()
    expect(await zoneOf(context, deck)).toMatchObject({ contentKind: 'video', empty: false, video: null })

    // En ufylt plass trenger en lenke før noe annet kan settes.
    const noLink = await agentRefusal(context, 'set_zone_video', { ...target, label: 'Uten video' })
    expect(noLink.code).toBe('INVALID_VIDEO')

    const refilled = await agentOperation<ZoneVideoView>(context, 'set_zone_video', {
      ...target,
      link: `https://youtu.be/${OTHER_ID}`,
    })
    expect(refilled.video).toMatchObject({ videoId: OTHER_ID, label: null })
  })

  it('kaster aldri annet innhold: en fylt sone avvises, og teksten står', async () => {
    const context = testAgentContext()
    const deck = await newAgentDeck(context)
    const target = { presentationId: deck.presentationId, slideId: deck.slideId, nodeId: deck.rootNodeId }
    await agentOperation(context, 'set_zone_text', {
      ...target,
      blocks: [{ type: 'paragraph', spans: [{ text: 'Viktig tekst' }] }],
    })
    const before = await storedPresentation(context, deck.presentationId)

    for (const input of [
      { link: `https://youtu.be/${ID}` },
      // Også uten lenke: det er målet som er galt, ikke videoen.
      { label: 'Nei' },
      { remove: true },
    ]) {
      const refused = await agentRefusal(context, 'set_zone_video', { ...target, ...input })
      expect(refused.code, JSON.stringify(input)).toBe('TARGET_OCCUPIED')
    }
    const after = await storedPresentation(context, deck.presentationId)
    expect(after.updatedAt).toBe(before.updatedAt)
    expect(JSON.stringify(after.slides)).toContain('Viktig tekst')

    // Veien videre er uttrykkelig: tøm sonen, så havner teksten i sandkassen.
    await agentOperation(context, 'clear_zone', target)
    const placed = await agentOperation<ZoneVideoView>(context, 'set_zone_video', {
      ...target,
      link: `https://youtu.be/${ID}`,
    })
    expect(placed.video?.videoId).toBe(ID)
    const sandbox = await agentOperation<{ items: SandboxItemView[] }>(context, 'list_sandbox_items', {
      presentationId: deck.presentationId,
    })
    expect(JSON.stringify(sandbox.items)).toContain('Viktig tekst')
  })

  it('sier det samme i inspect_slide som set_zone_video gjør: bare en tom sone kan bli video', async () => {
    // Samme regel som editorens velger: et tomt kort, en tom bildesone og
    // negativt rom er valg forfatteren har gjort, så de tømmes uttrykkelig først.
    for (const kind of ['titled-card', 'image', 'negative-space'] as const) {
      const context = testAgentContext()
      const deck = await newAgentDeck(context)
      const target = { presentationId: deck.presentationId, slideId: deck.slideId, nodeId: deck.rootNodeId }
      expect((await zoneOf(context, deck)).availableContentKinds, kind).toContain('video')

      await agentOperation(context, 'set_zone_card', { ...target, kind })
      expect((await zoneOf(context, deck)).availableContentKinds, kind).not.toContain('video')
      const before = await storedPresentation(context, deck.presentationId)
      const refused = await agentRefusal(context, 'set_zone_video', { ...target, link: `https://youtu.be/${ID}` })
      expect(refused.code, kind).toBe('TARGET_OCCUPIED')
      expect((await storedPresentation(context, deck.presentationId)).updatedAt).toBe(before.updatedAt)

      await agentOperation(context, 'clear_zone', target)
      expect((await zoneOf(context, deck)).availableContentKinds, kind).toContain('video')
    }
  })

  it('har én skrivevei: set_zone_card lager aldri en videosone', async () => {
    // § 26.1, 1A.4: kort-operasjonen utvides ikke med video, så det finnes
    // ingen skjult konvertering ved siden av set_zone_video.
    const context = testAgentContext()
    const deck = await newAgentDeck(context)
    const target = { presentationId: deck.presentationId, slideId: deck.slideId, nodeId: deck.rootNodeId }
    const before = await storedPresentation(context, deck.presentationId)

    const refused = await agentRefusal(context, 'set_zone_card', { ...target, kind: 'video' })
    expect(refused.code).toBe('INVALID_INPUT')
    const after = await storedPresentation(context, deck.presentationId)
    expect(after.updatedAt).toBe(before.updatedAt)
    expect((await zoneOf(context, deck)).empty).toBe(true)
  })

  it('holder den harde minstegrensen for video', async () => {
    const context = testAgentContext()
    const deck = await newAgentDeck(context)
    const split = await agentOperation<{ childNodeIds: string[] }>(context, 'split_zone', {
      presentationId: deck.presentationId,
      slideId: deck.slideId,
      nodeId: deck.rootNodeId,
      axis: 'x',
      weights: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    })
    const narrow = split.childNodeIds[0]
    expect((await zoneOf(context, deck, narrow)).rect.width).toBeLessThan(200)
    const before = await storedPresentation(context, deck.presentationId)

    const refused = await agentRefusal(context, 'set_zone_video', {
      presentationId: deck.presentationId,
      slideId: deck.slideId,
      nodeId: narrow,
      link: `https://youtu.be/${ID}`,
    })
    expect(['ZONE_TOO_SMALL', 'CONTENT_DOES_NOT_FIT']).toContain(refused.code)
    expect((await storedPresentation(context, deck.presentationId)).updatedAt).toBe(before.updatedAt)
  })

  it('bærer videoen gjennom sandkassen og lister den der som video', async () => {
    const context = testAgentContext()
    const deck = await newAgentDeck(context)
    const target = { presentationId: deck.presentationId, slideId: deck.slideId, nodeId: deck.rootNodeId }
    const written = await agentOperation<ZoneVideoView>(context, 'set_zone_video', {
      ...target,
      link: `https://youtu.be/${ID}?t=12`,
    })
    await agentOperation(context, 'clear_zone', target)
    const sandbox = await agentOperation<{ items: SandboxItemView[] }>(context, 'list_sandbox_items', {
      presentationId: deck.presentationId,
    })
    expect(sandbox.items).toHaveLength(1)
    expect(sandbox.items[0]).toMatchObject({ contentKind: 'video', video: written.video, subfields: [] })
  })

  it('avviser feil mål med adresseringens egne koder', async () => {
    const context = testAgentContext()
    const { deck, view } = await deckWithVideo(context)
    const link = `https://youtu.be/${ID}`
    const cases: [Record<string, unknown>, string][] = [
      [{ slideId: deck.slideId, nodeId: 'finnes-ikke' }, 'NODE_NOT_FOUND'],
      [{ slideId: 'finnes-ikke', nodeId: deck.rootNodeId }, 'SLIDE_NOT_FOUND'],
      [{ slideId: view.slideId, nodeId: deck.rootNodeId }, 'NOT_A_CONTENT_SLIDE'],
      [{ slideId: deck.frontSlideId, nodeId: deck.rootNodeId }, 'NOT_A_CONTENT_SLIDE'],
    ]
    for (const [target, code] of cases) {
      const refused = await agentRefusal(context, 'set_zone_video', {
        presentationId: deck.presentationId,
        ...target,
        link,
      })
      expect(refused.code, JSON.stringify(target)).toBe(code)
    }
  })

  it('avviser remove sammen med andre felt, og et kall uten noe å gjøre', async () => {
    const context = testAgentContext()
    const deck = await newAgentDeck(context)
    const target = { presentationId: deck.presentationId, slideId: deck.slideId, nodeId: deck.rootNodeId }
    for (const input of [{ remove: true, link: `https://youtu.be/${ID}` }, { remove: true, muted: true }, {}]) {
      const refused = await agentRefusal(context, 'set_zone_video', { ...target, ...input })
      expect(refused.code, JSON.stringify(input)).toBe('INVALID_INPUT')
    }
  })

  it('skriver mot en revisjon', async () => {
    const context = testAgentContext()
    const deck = await newAgentDeck(context)
    const stale = await agentRefusal(context, 'set_zone_video', {
      presentationId: deck.presentationId,
      expectedRevision: 'ikke-denne',
      slideId: deck.slideId,
      nodeId: deck.rootNodeId,
      link: `https://youtu.be/${ID}`,
    })
    expect(stale.code).toBe('CONFLICT')
  })
})

describe('Vimeo gjennom de samme operasjonene', () => {
  const VIMEO_ID = '76979871'
  const HASH = '8272103f6e'

  it('add_video_slide finner Vimeo ut fra lenken og beholder delingsnøkkelen', async () => {
    const context = testAgentContext()
    const deck = await newAgentDeck(context)
    const view = await agentOperation<VideoSlideView>(context, 'add_video_slide', {
      presentationId: deck.presentationId,
      link: `https://vimeo.com/${VIMEO_ID}/${HASH}#t=1m`,
      endSeconds: 90,
      muted: true,
    })
    const expected: InspectedVideo = {
      provider: 'vimeo',
      videoId: VIMEO_ID,
      link: `https://vimeo.com/${VIMEO_ID}/${HASH}#t=60s`,
      label: null,
      startSeconds: 60,
      endSeconds: 90,
      autoplay: false,
      muted: true,
    }
    expect(view.video).toEqual(expected)
    const stored = storedVideoSlide(await storedPresentation(context, deck.presentationId), view.slideId)
    expect(stored.source).toEqual({ provider: 'vimeo', videoId: VIMEO_ID, hash: HASH })

    const inspected = await agentOperation<VideoSlideInspection>(context, 'inspect_slide', {
      presentationId: deck.presentationId,
      slideId: view.slideId,
    })
    expect(inspected.video).toEqual(expected)
  })

  it('set_video_slide bytter fra YouTube til Vimeo og beholder valgene', async () => {
    const context = testAgentContext()
    const { deck, view } = await deckWithVideo(context, { label: 'Klipp', autoplay: true })
    const changed = await agentOperation<VideoSlideView>(context, 'set_video_slide', {
      presentationId: deck.presentationId,
      slideId: view.slideId,
      link: `https://player.vimeo.com/video/${VIMEO_ID}?h=${HASH}`,
    })
    expect(changed.video).toMatchObject({
      provider: 'vimeo',
      videoId: VIMEO_ID,
      label: 'Klipp',
      autoplay: true,
      // Tidene fra YouTube-videoen følger ikke med til en annen video.
      startSeconds: 0,
    })
  })

  it('set_zone_video setter en Vimeo-video i en tom sone, og leses likt tilbake', async () => {
    const context = testAgentContext()
    const deck = await newAgentDeck(context)
    const written = await agentOperation<ZoneVideoView>(context, 'set_zone_video', {
      presentationId: deck.presentationId,
      expectedRevision: deck.revision,
      slideId: deck.slideId,
      nodeId: deck.rootNodeId,
      link: `https://vimeo.com/${VIMEO_ID}`,
    })
    expect(written.video).toMatchObject({ provider: 'vimeo', videoId: VIMEO_ID, link: `https://vimeo.com/${VIMEO_ID}` })
    const zone = await zoneOf(context, deck)
    expect(zone).toMatchObject({ contentKind: 'video', video: written.video })
  })

  it('add_video_slide leser start og slutt fra en delt Vimeo-utsnittslenke, og avviser motstridende tider', async () => {
    const context = testAgentContext()
    const deck = await newAgentDeck(context)
    const view = await agentOperation<VideoSlideView>(context, 'add_video_slide', {
      presentationId: deck.presentationId,
      link: `https://vimeo.com/${VIMEO_ID}#t=1m30s&end=3m10s&share=copy`,
    })
    expect(view.video).toMatchObject({ provider: 'vimeo', startSeconds: 90, endSeconds: 190 })
    for (const link of [
      `https://vimeo.com/${VIMEO_ID}#t=3m&end=1m&share=copy`,
      `https://vimeo.com/${VIMEO_ID}?t=10#t=20&share=copy`,
    ]) {
      const refused = await agentRefusal(context, 'add_video_slide', { presentationId: deck.presentationId, link })
      expect(refused.code, link).toBe('INVALID_VIDEO')
    }
  })

  it('avviser Vimeo-lenker som ikke er én video, uten å skrive noe', async () => {
    const context = testAgentContext()
    const deck = await newAgentDeck(context)
    for (const link of [
      'https://vimeo.com/event/12345',
      `https://vimeo.com/${VIMEO_ID}/ikke-en-nokkel`,
      `https://vimeo.com.evil.example/${VIMEO_ID}`,
    ]) {
      const refused = await agentRefusal(context, 'add_video_slide', { presentationId: deck.presentationId, link })
      expect(refused.code, link).toBe('INVALID_VIDEO')
    }
    const after = await storedPresentation(context, deck.presentationId)
    expect(after.slides).toHaveLength(2)
  })
})

describe('Google Drive gjennom de samme operasjonene', () => {
  const FILE_ID = '1ecsvqBpKI-YoILtv2bd0MmzQLj7ulyqu'
  const KEY = '0-AbCdEfGhIjKlMnOpQrStUv'
  const VIEW = `https://drive.google.com/file/d/${FILE_ID}/view?resourcekey=${KEY}`
  const DEFAULTS = { startSeconds: 0, endSeconds: null, autoplay: false, muted: false }

  it('add_video_slide finner Drive ut fra lenken, beholder nøkkelen og leses likt tilbake', async () => {
    const context = testAgentContext()
    const deck = await newAgentDeck(context)
    const view = await agentOperation<VideoSlideView>(context, 'add_video_slide', {
      presentationId: deck.presentationId,
      link: `https://drive.google.com/open?id=${FILE_ID}&resourcekey=${KEY}`,
      label: 'Fra Drive',
    })
    const expected: InspectedVideo = { provider: 'google-drive', videoId: FILE_ID, link: VIEW, label: 'Fra Drive', ...DEFAULTS }
    expect(view.video).toEqual(expected)
    const stored = storedVideoSlide(await storedPresentation(context, deck.presentationId), view.slideId)
    expect(stored.source).toEqual({ provider: 'google-drive', fileId: FILE_ID, resourceKey: KEY })
    const inspected = await agentOperation<VideoSlideInspection>(context, 'inspect_slide', {
      presentationId: deck.presentationId,
      slideId: view.slideId,
    })
    expect(inspected.video).toEqual(expected)
  })

  it('set_video_slide bytter fra YouTube med valg til Drive: valgene blir standard, etiketten står', async () => {
    const context = testAgentContext()
    const { deck, view } = await deckWithVideo(context, { label: 'Klipp', autoplay: true, muted: true, endSeconds: 120 })
    const changed = await agentOperation<VideoSlideView>(context, 'set_video_slide', {
      presentationId: deck.presentationId,
      slideId: view.slideId,
      link: VIEW,
    })
    expect(changed.video).toEqual({ provider: 'google-drive', videoId: FILE_ID, link: VIEW, label: 'Klipp', ...DEFAULTS })
  })

  it('avviser avspillingsvalg for Drive uten å skrive noe, også i en sone', async () => {
    const context = testAgentContext()
    const deck = await newAgentDeck(context)
    const view = await agentOperation<VideoSlideView>(context, 'add_video_slide', {
      presentationId: deck.presentationId,
      link: VIEW,
    })
    const before = await storedPresentation(context, deck.presentationId)
    for (const input of [{ startSeconds: 5 }, { endSeconds: 30 }, { autoplay: true }, { muted: true }]) {
      const refused = await agentRefusal(context, 'set_video_slide', {
        presentationId: deck.presentationId,
        slideId: view.slideId,
        ...input,
      })
      expect(refused.code, JSON.stringify(input)).toBe('INVALID_VIDEO')
      const added = await agentRefusal(context, 'add_video_slide', { presentationId: deck.presentationId, link: VIEW, ...input })
      expect(added.code, JSON.stringify(input)).toBe('INVALID_VIDEO')
      const zone = await agentRefusal(context, 'set_zone_video', {
        presentationId: deck.presentationId,
        slideId: deck.slideId,
        nodeId: deck.rootNodeId,
        link: VIEW,
        ...input,
      })
      expect(zone.code, JSON.stringify(input)).toBe('INVALID_VIDEO')
    }
    const after = await storedPresentation(context, deck.presentationId)
    expect(after.updatedAt).toBe(before.updatedAt)
    expect(after.slides).toEqual(before.slides)
  })

  it('set_zone_video setter en Drive-video i en tom sone, endrer etiketten og leses likt tilbake', async () => {
    const context = testAgentContext()
    const deck = await newAgentDeck(context)
    const written = await agentOperation<ZoneVideoView>(context, 'set_zone_video', {
      presentationId: deck.presentationId,
      expectedRevision: deck.revision,
      slideId: deck.slideId,
      nodeId: deck.rootNodeId,
      link: `https://drive.google.com/file/d/${FILE_ID}/preview`,
    })
    expect(written.video).toMatchObject({
      provider: 'google-drive',
      videoId: FILE_ID,
      link: `https://drive.google.com/file/d/${FILE_ID}/view`,
      ...DEFAULTS,
    })
    const relabelled = await agentOperation<ZoneVideoView>(context, 'set_zone_video', {
      presentationId: deck.presentationId,
      slideId: deck.slideId,
      nodeId: deck.rootNodeId,
      label: 'Ny etikett',
    })
    expect(relabelled.video).toMatchObject({ provider: 'google-drive', label: 'Ny etikett' })
    const zone = await zoneOf(context, deck)
    expect(zone).toMatchObject({ contentKind: 'video', video: relabelled.video })
  })

  it('avviser Drive-lenker som ikke er én fil, uten å skrive noe', async () => {
    const context = testAgentContext()
    const deck = await newAgentDeck(context)
    for (const link of [
      `https://drive.google.com/drive/folders/${FILE_ID}`,
      `https://docs.google.com/document/d/${FILE_ID}/edit`,
      `https://drive.google.com.evil.example/file/d/${FILE_ID}/view`,
    ]) {
      const refused = await agentRefusal(context, 'add_video_slide', { presentationId: deck.presentationId, link })
      expect(refused.code, link).toBe('INVALID_VIDEO')
    }
    const after = await storedPresentation(context, deck.presentationId)
    expect(after.slides).toHaveLength(2)
  })
})
