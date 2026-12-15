// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { setSupabaseClient } from '../supabase/client'
import { createPresentation } from '../domain/presentation'
import { ALL_PRESENTATIONS, recallLibrary, rememberLibrary, type LibrarySnapshot } from './libraryMemory'
import { authSessionStorage } from '../supabase/authStorage'
import { stopSessionWatcher, useSessionStore } from './session'
import { useToasts } from './toast'
import { useEditorStore } from './store'
import { useGradientLibrary } from './gradientLibrary'
import { BUILT_IN_GRADIENTS } from '../domain/gradientLibrary'
import { gateView } from '../ui/auth/AuthGate'
import {
  readRecoveryCopies,
  RECOVERY_COPY_MAX_AGE_MS,
  resetRecoveryCopies,
  writeRecoveryCopy,
} from '../persistence/recoveryCopy'

const URL_KEY = 'VITE_SUPABASE_URL'
const KEY_KEY = 'VITE_SUPABASE_PUBLISHABLE_KEY'
const USER = { id: 'user-1', email: 'peder@example.com' }

/** Et bibliotek brukeren har sett på: noe som ikke må overleve en utlogging. */
const SEEN_LIBRARY: LibrarySnapshot = {
  summaries: [],
  folders: [{ id: 'f1', name: 'Privat', createdAt: 'a' }],
  trashed: [],
  scope: ALL_PRESENTATIONS,
  scrollTop: 120,
}

type StubSession = { user: { id: string; email?: string } } | null

interface AuthStub {
  session?: StubSession
  getSessionError?: unknown
  /** What `signInWithOtp` answers. */
  requestError?: unknown
  /** What `verifyOtp` answers; a session on success. */
  verifyResult?: { data: { session: unknown }; error: unknown }
  /**
   * The signed-in user's own row in `slaids_users`, as row level security
   * returns it: `null` when they are not on the list.
   */
  accessRow?: { user_id: string; role: string; active: boolean } | null
  /** `slaids_users` could not be read. */
  accessError?: { message: string }
  signOutError?: unknown
  /**
   * The rare path where auth-js returns early and leaves the stored session in
   * place. From 2.110.2 the ordinary failure keeps *removing* it, which is what
   * the default models.
   */
  signOutKeepsSession?: boolean
  /** Emit SIGNED_OUT before `signOut` resolves, as the real SDK does. */
  signOutEmitsEvent?: boolean
}

/** What the last `signOut` call was given, so the scope can be asserted on. */
const signOutCalls: unknown[] = []
/** What the sign-in calls were given. */
const otpCalls: unknown[] = []
const verifyCalls: unknown[] = []
/** The SDK's listener, to send it an event the way another tab's broadcast does. */
let emitAuthEvent: ((event: string, session: StubSession) => void) | null = null
/** How often the access list was read. */
let accessReads = 0

/**
 * A stand-in for auth-js 2.112.4. The detail that matters: `signOut` drops the
 * stored session even when the remote revoke fails, and announces it before its
 * own promise settles.
 */
function fakeClient(stub: AuthStub = {}): SupabaseClient {
  let session: StubSession = stub.session === undefined ? null : stub.session
  let listener: ((event: string, session: StubSession) => void) | null = null
  return {
    auth: {
      onAuthStateChange: (callback: (event: string, session: StubSession) => void) => {
        listener = callback
        emitAuthEvent = callback
        return { data: { subscription: { unsubscribe: () => (listener = null) } } }
      },
      getSession: () =>
        Promise.resolve({ data: { session }, error: stub.getSessionError ?? null }),
      signInWithOtp: (params: unknown) => {
        otpCalls.push(params)
        return Promise.resolve({ data: {}, error: stub.requestError ?? null })
      },
      verifyOtp: (params: unknown) => {
        verifyCalls.push(params)
        const result = stub.verifyResult ?? { data: { session }, error: null }
        if (!result.error) session = (result.data.session ?? null) as StubSession
        return Promise.resolve(result)
      },
      signOut: (options?: unknown) => {
        signOutCalls.push(options)
        if (!stub.signOutKeepsSession) {
          session = null
          if (stub.signOutEmitsEvent) listener?.('SIGNED_OUT', null)
        }
        return Promise.resolve({ error: stub.signOutError ?? null })
      },
    },
    from: (table: string) => {
      expect(table).toBe('slaids_users')
      const query = {
        select: () => query,
        eq: (_column: string, value: string) => {
          expect(value).toBe(session?.user.id)
          return query
        },
        maybeSingle: () => {
          accessReads += 1
          return Promise.resolve({
            data: stub.accessError
              ? null
              : stub.accessRow === undefined
                ? { user_id: session?.user.id, role: 'admin', active: true }
                : stub.accessRow,
            error: stub.accessError ?? null,
          })
        },
      }
      return query
    },
  } as unknown as SupabaseClient
}

function configure(): void {
  vi.stubEnv(URL_KEY, 'https://example.supabase.co')
  vi.stubEnv(KEY_KEY, 'sb_publishable_test')
}

beforeEach(() => {
  signOutCalls.length = 0
  otpCalls.length = 0
  verifyCalls.length = 0
  accessReads = 0
  stopSessionWatcher()
  authSessionStorage.reset()
  useSessionStore.setState({
    status: 'loading',
    userId: null,
    email: null,
    error: null,
    access: null,
    role: null,
  })
})

afterEach(() => {
  vi.unstubAllEnvs()
  setSupabaseClient(null)
  stopSessionWatcher()
})

describe('auth-gating', () => {
  it('slår seg av helt når Supabase ikke er konfigurert', async () => {
    vi.stubEnv(URL_KEY, '')
    vi.stubEnv(KEY_KEY, '')
    // No client is set: local mode must not even reach for one.
    await useSessionStore.getState().start()

    expect(useSessionStore.getState().status).toBe('disabled')
  })

  it('krever innlogging når Supabase er konfigurert men ingen er logget inn', async () => {
    configure()
    setSupabaseClient(fakeClient({ session: null }))

    await useSessionStore.getState().start()

    expect(useSessionStore.getState().status).toBe('signed-out')
  })

  it('slipper gjennom en lagret sesjon etter reload', async () => {
    configure()
    setSupabaseClient(fakeClient({ session: { user: USER } }))

    await useSessionStore.getState().start()

    const state = useSessionStore.getState()
    expect(state.status).toBe('signed-in')
    expect(state.userId).toBe(USER.id)
    expect(state.email).toBe(USER.email)
  })

  it('lar en reload beholde det biblioteket som ble vist', async () => {
    configure()
    setSupabaseClient(fakeClient({ session: { user: USER } }))
    rememberLibrary(USER.id, SEEN_LIBRARY)

    await useSessionStore.getState().start()

    // Å åpne en sesjon er ikke å forlate en: det finnes ingen forrige bruker å
    // rydde etter.
    expect(recallLibrary(USER.id)).toEqual(SEEN_LIBRARY)
  })

  it('viser en forståelig feil når Supabase er konfigurert men utilgjengelig', async () => {
    configure()
    setSupabaseClient(
      fakeClient({
        session: null,
        getSessionError: { name: 'AuthRetryableFetchError', message: 'Failed to fetch' },
      }),
    )

    await useSessionStore.getState().start()

    const state = useSessionStore.getState()
    expect(state.status).toBe('unavailable')
    expect(state.error).toMatch(/Fikk ikke kontakt med Supabase/)
  })

  it('beholder en gyldig sesjon selv om oppfriskningen feilet', async () => {
    configure()
    setSupabaseClient(
      fakeClient({
        session: { user: USER },
        getSessionError: { name: 'AuthRetryableFetchError', message: 'Failed to fetch' },
      }),
    )

    await useSessionStore.getState().start()

    expect(useSessionStore.getState().status).toBe('signed-in')
  })
})

describe('innlogging med engangskode', () => {
  it('ber om en kode uten å kunne opprette en konto', async () => {
    configure()
    setSupabaseClient(fakeClient())

    const outcome = await useSessionStore.getState().requestCode(' Peder@Example.com ')

    expect(outcome).toEqual({ ok: true })
    expect(otpCalls).toEqual([
      { email: 'peder@example.com', options: { shouldCreateUser: false } },
    ])
    // Å be om en kode logger ingen inn.
    expect(useSessionStore.getState().userId).toBeNull()
  })

  it('sier forståelig fra om en adresse uten konto', async () => {
    configure()
    setSupabaseClient(
      fakeClient({
        requestError: {
          name: 'AuthApiError',
          status: 422,
          code: 'otp_disabled',
          message: 'Signups not allowed for otp',
        },
      }),
    )

    const outcome = await useSessionStore.getState().requestCode('ukjent@example.com')

    expect(outcome.ok).toBe(false)
    if (!outcome.ok) {
      expect(outcome.failure.kind).toBe('unknown-email')
      expect(outcome.failure.message).toMatch(/administrator/)
    }
  })

  it('logger inn med koden og slipper inn et aktivt medlem', async () => {
    configure()
    setSupabaseClient(fakeClient({ verifyResult: { data: { session: { user: USER } }, error: null } }))

    const outcome = await useSessionStore.getState().verifyCode(' peder@example.com ', '123456', false)

    expect(outcome).toEqual({ ok: true })
    expect(verifyCalls).toEqual([{ email: 'peder@example.com', token: '123456', type: 'email' }])
    const state = useSessionStore.getState()
    expect(state.status).toBe('signed-in')
    expect(state.access).toBe('member')
    expect(state.role).toBe('admin')
  })

  it('velger lagring før økten lagres: enheten når brukeren vil huskes, ellers fanen', async () => {
    configure()
    setSupabaseClient(fakeClient({ verifyResult: { data: { session: { user: USER } }, error: null } }))

    await useSessionStore.getState().verifyCode('peder@example.com', '123456', true)
    expect(authSessionStorage.persistence()).toBe('device')

    await useSessionStore.getState().signOut()
    // Utlogging glemmer valget, så neste innlogging velger på nytt.
    expect(authSessionStorage.persistence()).toBeNull()

    await useSessionStore.getState().verifyCode('peder@example.com', '123456', false)
    expect(authSessionStorage.persistence()).toBe('tab')
  })

  it('slipper ikke inn på feil eller utløpt kode', async () => {
    configure()
    setSupabaseClient(
      fakeClient({
        verifyResult: {
          data: { session: null },
          error: {
            name: 'AuthApiError',
            status: 403,
            code: 'otp_expired',
            message: 'Token has expired or is invalid',
          },
        },
      }),
    )

    const outcome = await useSessionStore.getState().verifyCode('peder@example.com', '000000', false)

    expect(outcome.ok).toBe(false)
    if (!outcome.ok) expect(outcome.failure.kind).toBe('invalid-code')
    expect(useSessionStore.getState().status).not.toBe('signed-in')
  })
})

describe('flere faner', () => {
  it('tar ikke over en annen fanes innlogging som ikke ligger i egen lagring', async () => {
    vi.useFakeTimers()
    try {
      configure()
      // Denne fanen har ingen økt lagret – den andre fanen logget inn uten å
      // bli husket, altså i sin egen sessionStorage.
      setSupabaseClient(fakeClient({ session: null }))
      await useSessionStore.getState().start()

      emitAuthEvent?.('SIGNED_IN', { user: USER })
      await vi.runAllTimersAsync()

      expect(useSessionStore.getState().status).toBe('signed-out')
      expect(useSessionStore.getState().userId).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('følger en hendelse når økten faktisk ligger i lagringen', async () => {
    vi.useFakeTimers()
    try {
      configure()
      const stub: AuthStub = { session: null }
      setSupabaseClient(fakeClient(stub))
      await useSessionStore.getState().start()

      // Husket innlogging i en annen fane: økten ligger i den felles lagringen.
      setSupabaseClient(fakeClient({ session: { user: USER } }))
      emitAuthEvent?.('SIGNED_IN', { user: USER })
      await vi.runAllTimersAsync()

      expect(useSessionStore.getState().status).toBe('signed-in')
      expect(useSessionStore.getState().access).toBe('member')
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('tilgangslisten', () => {
  it('slipper ikke inn en Auth-bruker som ikke står på listen', async () => {
    configure()
    setSupabaseClient(fakeClient({ session: { user: USER }, accessRow: null }))

    await useSessionStore.getState().start()

    const state = useSessionStore.getState()
    expect(state.status).toBe('signed-in')
    expect(state.access).toBe('no-access')
    expect(state.role).toBeNull()
  })

  it('skiller en deaktivert konto fra en som aldri hadde tilgang', async () => {
    configure()
    setSupabaseClient(
      fakeClient({
        session: { user: USER },
        accessRow: { user_id: USER.id, role: 'admin', active: false },
      }),
    )

    await useSessionStore.getState().start()

    const state = useSessionStore.getState()
    expect(state.access).toBe('deactivated')
    // En deaktivert administrator er ikke administrator.
    expect(state.role).toBeNull()
  })

  it('oppdager deaktivering i en økt som allerede er åpen', async () => {
    configure()
    const row = { user_id: USER.id, role: 'user', active: true }
    setSupabaseClient(fakeClient({ session: { user: USER }, accessRow: row }))
    await useSessionStore.getState().start()
    expect(useSessionStore.getState().access).toBe('member')

    row.active = false
    await useSessionStore.getState().refreshAccess()

    expect(useSessionStore.getState().access).toBe('deactivated')
  })

  it('stopper appen hvis den første tilgangssjekken ikke får svar', async () => {
    configure()
    setSupabaseClient(fakeClient({ session: { user: USER }, accessError: { message: 'nede' } }))

    await useSessionStore.getState().start()

    const state = useSessionStore.getState()
    expect(state.status).toBe('unavailable')
    expect(state.error).toMatch(/tilgang/)
  })

  it('kaster ikke et medlem ut fordi en ny sjekk ikke fikk svar', async () => {
    configure()
    const stub: AuthStub = { session: { user: USER } }
    setSupabaseClient(fakeClient(stub))
    await useSessionStore.getState().start()

    stub.accessError = { message: 'nettverksbrudd' }
    await useSessionStore.getState().refreshAccess()

    const state = useSessionStore.getState()
    expect(state.status).toBe('signed-in')
    expect(state.access).toBe('member')
  })

  it('deler én forespørsel når flere ber om sjekk samtidig', async () => {
    configure()
    setSupabaseClient(fakeClient({ session: { user: USER } }))
    await useSessionStore.getState().start()
    accessReads = 0

    await Promise.all([
      useSessionStore.getState().refreshAccess(),
      useSessionStore.getState().refreshAccess(),
    ])

    expect(accessReads).toBe(1)
  })
})

describe('konfigurasjonsfeil', () => {
  it('stopper appen når bare halve Supabase-oppsettet finnes', async () => {
    vi.stubEnv(URL_KEY, 'https://example.supabase.co')
    vi.stubEnv(KEY_KEY, '')

    await useSessionStore.getState().start()

    const state = useSessionStore.getState()
    // Not `disabled`: local mode here would mean production writing to
    // IndexedDB because a deploy variable went missing.
    expect(state.status).toBe('misconfigured')
    expect(state.error).toMatch(/VITE_SUPABASE_PUBLISHABLE_KEY/)
  })
})

describe('utlogging', () => {
  it('logger bare ut i denne nettleseren, ikke på andre enheter', async () => {
    configure()
    setSupabaseClient(fakeClient({ session: { user: USER } }))
    await useSessionStore.getState().start()

    await useSessionStore.getState().signOut()

    // The default global scope would revoke every refresh token the user has.
    expect(signOutCalls).toEqual([{ scope: 'local' }])
    expect(useSessionStore.getState().status).toBe('signed-out')
  })

  it('følger SDK-en når serveren ikke bekreftet utloggingen', async () => {
    configure()
    setSupabaseClient(
      fakeClient({
        session: { user: USER },
        signOutError: { name: 'AuthRetryableFetchError', message: 'Failed to fetch' },
      }),
    )
    await useSessionStore.getState().start()
    useEditorStore.getState().setPresentation(createPresentation({ title: 'Hemmelig' }))
    rememberLibrary(USER.id, SEEN_LIBRARY)
    // Biblioteket hører til den innloggede brukeren, fra innloggingen av.
    expect(useGradientLibrary.getState().owner).toBe(USER.id)
    useGradientLibrary.setState({
      status: 'ready',
      saved: [{ id: 'g1', name: 'Privat', gradient: BUILT_IN_GRADIENTS[0].gradient, createdAt: 'a', updatedAt: 'a' }],
    })

    await useSessionStore.getState().signOut()
    expect(useGradientLibrary.getState()).toMatchObject({ owner: null, status: 'idle', saved: [] })

    // auth-js fjerner den lagrede sesjonen også når revoke-kallet feiler. Å bli
    // stående som innlogget ville satt storen i strid med SDK-en, og reloaden
    // ville avgjort den striden mot oss.
    const state = useSessionStore.getState()
    expect(state.status).toBe('signed-out')
    expect(state.userId).toBeNull()
    // Og da må brukerens data være borte fra skjermen, akkurat som ellers.
    expect(useEditorStore.getState().presentation).toBeNull()
    expect(recallLibrary(USER.id)).toBeNull()
  })

  it('tåler at SIGNED_OUT kommer før signOut-løftet er ferdig', async () => {
    configure()
    setSupabaseClient(
      fakeClient({
        session: { user: USER },
        signOutError: { name: 'AuthRetryableFetchError', message: 'Failed to fetch' },
        signOutEmitsEvent: true,
      }),
    )
    await useSessionStore.getState().start()
    useEditorStore.getState().setPresentation(createPresentation({ title: 'Hemmelig' }))

    await useSessionStore.getState().signOut()

    expect(useSessionStore.getState().status).toBe('signed-out')
    expect(useEditorStore.getState().presentation).toBeNull()
  })

  it('blir stående innlogget bare hvis SDK-en faktisk beholdt sesjonen', async () => {
    configure()
    setSupabaseClient(
      fakeClient({
        session: { user: USER },
        signOutError: { name: 'AuthApiError', status: 500, message: 'boom' },
        signOutKeepsSession: true,
      }),
    )
    await useSessionStore.getState().start()

    await useSessionStore.getState().signOut()

    // Samme regel, motsatt utfall: storen speiler SDK-en, ikke feilen.
    expect(useSessionStore.getState().status).toBe('signed-in')
    expect(useToasts.getState().toasts.at(-1)?.message).toMatch(/fortsatt innlogget/)
  })

  it('lar ingenting fra forrige bruker bli liggende', async () => {
    configure()
    setSupabaseClient(fakeClient({ session: { user: USER } }))
    await useSessionStore.getState().start()

    useEditorStore.getState().setPresentation(createPresentation({ title: 'Hemmelig' }))
    rememberLibrary(USER.id, SEEN_LIBRARY)

    await useSessionStore.getState().signOut()

    const state = useSessionStore.getState()
    expect(state.status).toBe('signed-out')
    expect(state.userId).toBeNull()
    expect(state.email).toBeNull()
    expect(useEditorStore.getState().presentation).toBeNull()
    expect(recallLibrary(USER.id)).toBeNull()
  })
})

describe('økt som går tapt mens arbeidet er åpent', () => {
  const OTHER = { id: 'user-2', email: 'annen@example.com' }

  /** Logget inn med et dekk åpent, og så forsvinner økten uten utlogging her. */
  async function loseSession(): Promise<void> {
    configure()
    setSupabaseClient(fakeClient({ session: { user: USER } }))
    await useSessionStore.getState().start()
    useEditorStore.getState().setPresentation(createPresentation({ title: 'Uferdig' }))
    // Oppfriskingen ble avvist, eller brukeren logget ut i en annen fane: SDK-en
    // har fjernet økten og sier fra.
    setSupabaseClient(fakeClient({ session: null }))
    emitAuthEvent?.('SIGNED_OUT', null)
    await vi.runAllTimersAsync()
  }

  beforeEach(async () => {
    await resetRecoveryCopies()
    // Bare `setTimeout`: IndexedDB-erstatningen bruker `setImmediate` og skal gå som vanlig.
    vi.useFakeTimers({ toFake: ['setTimeout'] })
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('beholder brukeren og det som er åpent, og ber om ny innlogging over det', async () => {
    await loseSession()

    const state = useSessionStore.getState()
    expect(state.status).toBe('expired')
    expect(state.userId).toBe(USER.id)
    expect(state.email).toBe(USER.email)
    expect(state.access).toBe('member')
    expect(useEditorStore.getState().presentation?.title).toBe('Uferdig')
    expect(gateView(state.status, state.access)).toBe('resume')
  })

  it('lar samme bruker fortsette der hen var etter ny innlogging', async () => {
    await loseSession()
    const open = useEditorStore.getState().presentation
    expect(open?.title).toBe('Uferdig')
    setSupabaseClient(fakeClient({ session: null, verifyResult: { data: { session: { user: USER } }, error: null } }))

    const outcome = await useSessionStore.getState().verifyCode(USER.email, '123456', false)

    expect(outcome.ok).toBe(true)
    const state = useSessionStore.getState()
    expect(state.status).toBe('signed-in')
    expect(state.access).toBe('member')
    expect(gateView(state.status, state.access)).toBe('app')
    // Det samme dokumentet, ikke et nytt: editoren ble aldri avmontert.
    expect(useEditorStore.getState().presentation).toBe(open)
  })

  it('tømmer alt fra forrige bruker når en annen logger inn', async () => {
    await loseSession()
    setSupabaseClient(fakeClient({ session: { user: OTHER } }))
    emitAuthEvent?.('SIGNED_IN', { user: OTHER })
    await vi.runAllTimersAsync()

    const state = useSessionStore.getState()
    expect(state.status).toBe('signed-in')
    expect(state.userId).toBe(OTHER.id)
    expect(useEditorStore.getState().presentation).toBeNull()
  })

  it('logger helt ut når brukeren velger en annen konto', async () => {
    await loseSession()

    await useSessionStore.getState().signOut()

    const state = useSessionStore.getState()
    expect(state.status).toBe('signed-out')
    expect(state.userId).toBeNull()
    expect(useEditorStore.getState().presentation).toBeNull()
    expect(gateView(state.status, state.access)).toBe('sign-in')
  })

  it('ber ikke om ny innlogging over noe som aldri slapp inn', () => {
    expect(gateView('expired', 'checking')).toBe('sign-in')
    expect(gateView('expired', 'deactivated')).toBe('sign-in')
    expect(gateView('expired', null)).toBe('sign-in')
  })

  const recoveryCopy = (owner: string, writtenAt = new Date().toISOString()) => ({
    owner,
    presentationId: 'p1',
    writer: `w-${owner}`,
    document: createPresentation({ title: owner }),
    baseRevision: 'r',
    writtenAt,
  })

  it('rydder nødkopiene når en bruker logger inn: andres og de som er for gamle', async () => {
    vi.useRealTimers()
    await writeRecoveryCopy(recoveryCopy(USER.id))
    await writeRecoveryCopy(recoveryCopy(OTHER.id))
    const old = new Date(Date.now() - RECOVERY_COPY_MAX_AGE_MS - 60_000).toISOString()
    await writeRecoveryCopy({ ...recoveryCopy(USER.id, old), presentationId: 'gammel' })
    configure()
    setSupabaseClient(fakeClient({ session: { user: USER } }))

    await useSessionStore.getState().start()

    await vi.waitFor(async () => expect(await readRecoveryCopies(OTHER.id, 'p1')).toEqual([]))
    await vi.waitFor(async () => expect(await readRecoveryCopies(USER.id, 'gammel')).toEqual([]))
    expect(await readRecoveryCopies(USER.id, 'p1')).toHaveLength(1)
  })

  it('sletter brukerens nødkopier når brukeren selv logger ut', async () => {
    vi.useRealTimers()
    configure()
    setSupabaseClient(fakeClient({ session: { user: USER } }))
    await useSessionStore.getState().start()
    await writeRecoveryCopy(recoveryCopy(USER.id))
    expect(await readRecoveryCopies(USER.id, 'p1')).toHaveLength(1)

    await useSessionStore.getState().signOut()

    await vi.waitFor(async () => expect(await readRecoveryCopies(USER.id, 'p1')).toEqual([]))
    // En editor som er på vei ned, legger ikke kopien tilbake etterpå.
    expect(await writeRecoveryCopy(recoveryCopy(USER.id))).toBe(false)
    expect(await readRecoveryCopies(USER.id, 'p1')).toEqual([])
  })

  it('tar vare på nye nødkopier igjen når brukeren logger inn etter å ha logget ut', async () => {
    vi.useRealTimers()
    configure()
    setSupabaseClient(fakeClient({ session: { user: USER } }))
    await useSessionStore.getState().start()
    await useSessionStore.getState().signOut()
    expect(await writeRecoveryCopy(recoveryCopy(USER.id))).toBe(false)
    setSupabaseClient(fakeClient({ session: null, verifyResult: { data: { session: { user: USER } }, error: null } }))

    const outcome = await useSessionStore.getState().verifyCode(USER.email, '123456', false)

    expect(outcome.ok).toBe(true)
    expect(useSessionStore.getState().userId).toBe(USER.id)
    expect(await writeRecoveryCopy(recoveryCopy(USER.id))).toBe(true)
    expect(await readRecoveryCopies(USER.id, 'p1')).toHaveLength(1)
  })

  it('sletter nødkopiene også når brukeren velger en annen konto over arbeidet', async () => {
    await writeRecoveryCopy(recoveryCopy(USER.id))
    await loseSession()
    vi.useRealTimers()
    expect(await readRecoveryCopies(USER.id, 'p1')).toHaveLength(1)

    await useSessionStore.getState().signOut()

    await vi.waitFor(async () => expect(await readRecoveryCopies(USER.id, 'p1')).toEqual([]))
  })

  it('tar vare på nødkopiene når økten bare går tapt', async () => {
    await writeRecoveryCopy(recoveryCopy(USER.id))
    await loseSession()
    vi.useRealTimers()
    // Ble den slettet ved en feil, ville det ha skjedd nå.
    await new Promise((resolve) => setTimeout(resolve, 20))

    expect(await readRecoveryCopies(USER.id, 'p1')).toHaveLength(1)
  })

})
