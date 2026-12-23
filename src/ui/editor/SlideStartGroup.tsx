/**
 * Gruppen «Sliden starter» (IMPLEMENTATION_PLAN.md § 24.3): om sliden venter på
 * et trykk eller begynner av seg selv når siden før er ferdig.
 *
 * To rader, som i «Overgang» ved siden av: denne sliden, og hele presentasjonen.
 * Sliden følger presentasjonen til den får sitt eget valg. Skal alt gå av seg
 * selv, må også nøkkelbildene gjøre det, så gruppen sier hvilke slides som
 * fortsatt venter på et trykk.
 */

import { setDeckSlideStart, setSlideStart } from '../../domain/commands'
import type { Result } from '../../domain/result'
import { SLIDE_START_MAX_WAIT_MS, slidesWaitingForClick, slideStartLevels, slideStartWait } from '../../domain/slideStart'
import type { Presentation, SlideStart } from '../../domain/types'
import { useEditorStore, useShownPresentation } from '../../state/store'
import { SecondsField, Segmented } from './keyframes/controls'
import { seconds } from './keyframes/labels'
import { ThemeGroup } from './theme/ThemeGroup'

const START_OPTIONS = [
  { value: 'click', label: 'Ved klikk' },
  { value: 'auto', label: 'Automatisk' },
] as const

/** «ved klikk» eller «automatisk etter 3 s». */
export function describeSlideStart(start: SlideStart): string {
  if (start.kind === 'click') return 'ved klikk'
  const wait = slideStartWait(start)
  return wait > 0 ? `automatisk etter ${seconds(wait)}` : 'automatisk'
}

/** «3», «3 og 5» eller «3, 5 og 8»; er de mange, bare de første. */
function pageList(numbers: readonly number[], most = 8): string {
  if (numbers.length === 1) return String(numbers[0])
  if (numbers.length > most) return `${numbers.slice(0, most).join(', ')} og ${numbers.length - most} til`
  return `${numbers.slice(0, -1).join(', ')} og ${numbers.at(-1)}`
}

export function SlideStartGroup({ slideId }: { slideId: string }) {
  const presentation = useShownPresentation()
  const run = useEditorStore((state) => state.run)
  const levels = presentation ? slideStartLevels(presentation, slideId) : null
  if (!presentation || !levels) return null

  const { own, deck, effective } = levels
  const isFront = presentation.slides[0].id === slideId
  const waiting = deck.kind === 'auto' ? slidesWaitingForClick(presentation) : []
  const set = (command: (current: Presentation) => Result<Presentation>) => void run('Start av sliden', command)
  const setOwn = (start: SlideStart | null) => set((current) => setSlideStart(current, slideId, start))
  const setDeck = (start: SlideStart) => set((current) => setDeckSlideStart(current, start))

  return (
    <ThemeGroup
      id="slide-start"
      title="Sliden starter"
      hint="Automatisk venter til alt på siden før er ferdig, også en video eller miniapp som er i gang. Går du bakover, stopper det til du går videre selv."
    >
      <div className="transition-rows">
        <div className="transition-row" data-governs={!isFront && own ? '' : undefined}>
          <span className="transition-row__label">Denne sliden</span>
          {isFront ? (
            <p className="hint transition-row__source">Forsiden vises først, så den starter når du begynner å presentere.</p>
          ) : (
            <>
              <Segmented
                label="Denne sliden starter"
                value={own?.kind ?? 'inherit'}
                testId="slide-start"
                options={[{ value: 'inherit', label: 'Som presentasjonen' }, ...START_OPTIONS]}
                onChange={(next) => next !== (own?.kind ?? 'inherit') && setOwn(next === 'inherit' ? null : { kind: next })}
              />
              {own?.kind === 'auto' && <WaitField start={own} testId="slide-start-wait" onChange={setOwn} />}
              <p className="hint transition-row__source" data-testid="slide-start-summary">
                Starter {describeSlideStart(effective)}.
              </p>
            </>
          )}
        </div>
        <div className="transition-row" data-governs={!isFront && !own ? '' : undefined}>
          <span className="transition-row__label">Hele presentasjonen</span>
          <Segmented
            label="Slidene i presentasjonen starter"
            value={deck.kind}
            testId="deck-slide-start"
            options={START_OPTIONS}
            onChange={(kind) => kind !== deck.kind && setDeck({ kind })}
          />
          {deck.kind === 'auto' && <WaitField start={deck} testId="deck-slide-start-wait" onChange={setDeck} />}
          {waiting.length > 0 && (
            <p className="hint transition-row__source" data-testid="slide-start-waiting">
              Nøkkelbilder på {waiting.length === 1 ? 'slide' : 'slidene'} {pageList(waiting)} venter fortsatt på klikk.
            </p>
          )}
        </div>
      </div>
    </ThemeGroup>
  )
}

function WaitField({
  start,
  testId,
  onChange,
}: {
  start: SlideStart
  testId: string
  onChange: (start: SlideStart) => void
}) {
  return (
    <SecondsField
      label="Vent etter forrige slide"
      value={slideStartWait(start)}
      max={SLIDE_START_MAX_WAIT_MS}
      testId={testId}
      onCommit={(waitMs) => onChange({ kind: 'auto', waitMs })}
    />
  )
}
