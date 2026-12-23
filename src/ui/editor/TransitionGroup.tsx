/**
 * Gruppen «Overgang» (IMPLEMENTATION_PLAN.md § 24.1 I): overgangen inn til
 * gjeldende slide, og de to nivåene den kan arve fra.
 *
 * Tre rader under hverandre, nærmeste øverst: sliden, inndelingen den hører
 * til, og presentasjonen. Hver rad har typevalg, varighet og «Arv», som fjerner
 * overstyringen på det nivået, og en linje som sier hvor verdien kommer fra.
 * Raden som faktisk bestemmer overgangen, er merket «Gjelder», så arven ses
 * uten å lete. Uten en egen verdi står det arvede i typevalget («Arvet:
 * Krysstoning»); å velge en type der er å overstyre.
 *
 * Inndelingens og presentasjonens rader gjelder også andre slides. Radens navn
 * sier derfor hvilken inndeling det er, og linjen under hva den styrer.
 *
 * Gruppen står i bunnflaten (arbeidsflaten «Nøkkelbilder») for alle
 * forfattede sidetyper. En avledet side har ingen egen innstilling, og da
 * tegnes ingenting; flaten forklarer det selv.
 */

import { useId } from 'react'
import { setDeckTransition, setSectionTransition, setSlideTransition } from '../../domain/commands'
import type { Result } from '../../domain/result'
import { docToPlainText } from '../../domain/richdoc'
import {
  TRANSITION_KINDS,
  TRANSITION_MAX_MS,
  TRANSITION_MIN_MS,
  slideTransitionLevels,
  transitionDuration,
  type ResolvedTransition,
  type TransitionLevel,
} from '../../domain/transitions'
import type { Presentation, SectionSlide, SlideTransition, SlideTransitionKind } from '../../domain/types'
import { useEditorStore, useShownPresentation } from '../../state/store'
import { DurationControl } from './keyframes/controls'
import { seconds } from './keyframes/labels'
import { ThemeGroup } from './theme/ThemeGroup'

export const TRANSITION_KIND_LABELS: Readonly<Record<SlideTransitionKind, string>> = {
  none: 'Ingen',
  crossfade: 'Krysstoning',
  'fade-through': 'Ton via svart',
}

const INHERIT = 'inherit'

type Scope = 'slide' | 'section' | 'deck'

/** «krysstoning, 0,25 s» eller «ingen overgang». */
export function describeTransition({ transition }: Pick<ResolvedTransition, 'transition'>): string {
  const label = TRANSITION_KIND_LABELS[transition.kind].toLowerCase()
  return transition.kind === 'none' ? 'ingen overgang' : `${label}, ${seconds(transition.durationMs)}`
}

function sectionName(section: SectionSlide, front: boolean): string {
  if (front) return 'Første del (forsiden)'
  const title = docToPlainText(section.title).trim()
  return title ? `Inndelingen «${title}»` : 'Inndelingen'
}

/** Hvor en arvet verdi kommer fra, i ord. */
function originText(inherited: ResolvedTransition, sectionLabel: string): string {
  switch (inherited.source) {
    case 'section':
      return `fra ${sectionLabel.charAt(0).toLowerCase()}${sectionLabel.slice(1)}`
    case 'deck':
      return 'fra presentasjonen'
    default:
      return 'som standard'
  }
}

interface RowProps {
  scope: Scope
  label: string
  level: TransitionLevel
  governs: boolean
  /** Linjen som sier hvor verdien kommer fra, eller hva en egen verdi styrer. */
  source: string
  /**
   * Det raden endrer: slidens eller inndelingens id, eller dekket. Et drag med
   * varighetsbryteren er bundet til det, så et drag som pågår mens en annen
   * slide velges, aldri lagres på feil sted.
   */
  subject: string
  /** Raden vises, men kan ikke endres (forsidens egen overgang spilles aldri). */
  inert?: boolean
  set: (presentation: Presentation, transition: SlideTransition | null) => Result<Presentation>
}

function TransitionRow({ scope, label, level, governs, source, subject, inert = false, set }: RowProps) {
  const id = useId()
  const run = useEditorStore((state) => state.run)
  const { own, inherited } = level
  const history = `transition-${scope}`
  // Presentasjonen har ingenting over seg: uten egen verdi er den «Ingen».
  const value = own?.kind ?? (inherited ? INHERIT : 'none')
  const choose = (transition: SlideTransition | null) => run(history, (presentation) => set(presentation, transition))
  // Kildelinjen og «Gjelder» hører til både typevalget og «Arv»-knappen.
  const describedBy = [`${id}-source`, governs ? `${id}-governs` : null].filter(Boolean).join(' ')

  return (
    <div
      className="transition-row"
      data-scope={scope}
      data-governs={governs ? '' : undefined}
      data-testid="transition-row"
    >
      <div className="transition-row__head">
        <label className="transition-row__label" htmlFor={id}>
          {label}
        </label>
        {governs && (
          <span className="transition-row__governs" id={`${id}-governs`}>
            Gjelder
          </span>
        )}
      </div>
      <div className="transition-row__choice">
        <select
          id={id}
          className="select"
          value={value}
          disabled={inert}
          aria-describedby={describedBy}
          data-testid="transition-kind"
          data-scope={scope}
          onChange={(event) => {
            const chosen = TRANSITION_KINDS.find((kind) => kind === event.currentTarget.value)
            if (chosen) choose({ kind: chosen })
            else if (event.currentTarget.value === INHERIT) choose(null)
          }}
        >
          {inherited && !own && (
            <option value={INHERIT}>Arvet: {TRANSITION_KIND_LABELS[inherited.transition.kind]}</option>
          )}
          {TRANSITION_KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {TRANSITION_KIND_LABELS[kind]}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="btn btn--sm"
          disabled={inert || !own}
          title={own ? undefined : 'Ingen egen overgang å fjerne'}
          aria-label={`${label}: ${scope === 'deck' ? 'ingen overgang' : 'arv overgangen'}`}
          aria-describedby={describedBy}
          data-testid="transition-inherit"
          data-scope={scope}
          onClick={() => choose(null)}
        >
          {scope === 'deck' ? 'Ingen' : 'Arv'}
        </button>
      </div>
      {own && own.kind !== 'none' && !inert && (
        <div data-testid="transition-duration" data-scope={scope}>
          <DurationControl
            value={transitionDuration(own)}
            min={TRANSITION_MIN_MS}
            max={TRANSITION_MAX_MS}
            command={(durationMs) => (presentation) => set(presentation, { kind: own.kind, durationMs })}
            target={`${history}-duration:${subject}`}
            historyLabel={`${history}-duration`}
            testId={`transition-duration-${scope}`}
          />
        </div>
      )}
      <p className="hint transition-row__source" id={`${id}-source`} data-testid="transition-source" data-scope={scope}>
        {source}
      </p>
    </div>
  )
}

export function TransitionGroup({ slideId }: { slideId: string }) {
  // Det som vises: utkastet mens varighetsbryteren dras, ellers dokumentet.
  const presentation = useShownPresentation()
  const levels = presentation ? slideTransitionLevels(presentation, slideId) : null
  if (!presentation || !levels) return null

  const section = presentation.slides.find((slide): slide is SectionSlide => slide.id === levels.section.sectionId)
  if (!section) return null
  const front = presentation.slides[0].id === section.id
  const sectionLabel = sectionName(section, front)
  const isSection = slideId === section.id
  // Forsiden vises først: ingen side kommer før den, så ingen overgang inn til den spilles.
  const isFront = presentation.slides[0].id === slideId
  const effective = levels.slide.effective
  const governs = (...sources: ResolvedTransition['source'][]) => !isFront && sources.includes(effective.source)
  const inheritedText = (level: TransitionLevel) =>
    level.inherited ? `Arver ${describeTransition(level.inherited)} ${originText(level.inherited, sectionLabel)}.` : ''

  return (
    <ThemeGroup
      id="transition"
      title="Overgang"
      hint="Overgangen inn til sliden når du blar fremover. Når du blar bakover, spilles den samme overgangen motsatt vei."
    >
      <p className="transition-summary" data-testid="transition-summary">
        {isFront ? (
          'Forsiden vises først, så ingen overgang spilles inn til den. Inndelingen og presentasjonen under gjelder for de neste slidene.'
        ) : (
          <>
            Inn til denne {isSection ? 'siden' : 'sliden'}: <strong>{describeTransition(effective)}</strong>
          </>
        )}
      </p>
      <div className="transition-rows">
        <TransitionRow
          scope="slide"
          label={isSection ? 'Denne siden' : 'Denne sliden'}
          level={levels.slide}
          governs={governs('slide')}
          subject={slideId}
          inert={isFront}
          source={
            isFront
              ? 'Forsiden vises først, så en overgang inn til den spilles aldri.'
              : levels.slide.own
                ? 'Egen overgang for denne sliden.'
                : inheritedText(levels.slide)
          }
          set={(current, transition) => setSlideTransition(current, slideId, transition)}
        />
        <TransitionRow
          scope="section"
          label={sectionLabel}
          level={levels.section}
          governs={governs('section')}
          subject={section.id}
          source={
            levels.section.own
              ? 'Gjelder inndelingen og slidene i den som ikke har sin egen.'
              : inheritedText(levels.section)
          }
          set={(current, transition) => setSectionTransition(current, section.id, transition)}
        />
        <TransitionRow
          scope="deck"
          label="Presentasjonen"
          level={levels.deck}
          governs={governs('deck', 'default')}
          subject="deck"
          source={
            levels.deck.own
              ? 'Standard for slides som verken har sin egen eller arver fra en inndeling.'
              : 'Ingen overgang er valgt for presentasjonen, så sidene skifter momentant.'
          }
          set={setDeckTransition}
        />
      </div>
    </ThemeGroup>
  )
}
