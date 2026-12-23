/**
 * Arbeidsflaten «Nøkkelbilder» (§ 24.2 J): det som stilles på det som er valgt
 * på scenen, eller på overgangen til nøkkelbildet når ingenting er det.
 *
 * Overgangen inn til selve sliden (`TransitionGroup`) er en annen enn den
 * mellom nøkkelbildene. Den og valget av når sliden starter
 * (`SlideStartGroup`) står ved det første nøkkelbildet, der sliden kommer inn,
 * og er det eneste som kan velges på slides uten nøkkelbilder.
 */

import { useEffect, useRef } from 'react'
import { insertKeyframe, revealOneByOne } from '../../../domain/commands'
import { newKeyframeId } from '../../../domain/ids'
import type { SlideElement } from '../../../domain/keyframes/elements'
import type { ElementId } from '../../../domain/keyframes/types'
import { useEditorStore } from '../../../state/store'
import { Icon } from '../../components/Icon'
import { MenuButton } from '../../components/MenuButton'
import { SlideStartGroup } from '../SlideStartGroup'
import { ThemeGroup } from '../theme/ThemeGroup'
import { useThemeShell } from '../theme/themeWorkspaceContext'
import { useThemeWorkspace } from '../theme/themeWorkspaceStore'
import { TransitionGroup } from '../TransitionGroup'
import { ElementGroups } from './ElementGroups'
import { ElementsGroup } from './ElementsPanel'
import { EntryGroups } from './EntryGroups'
import { childrenOf, pathTo, selectedLevels } from './keyframeEdits'
import { useKeyframeWorkspace, type KeyframePreview } from './keyframeWorkspaceStore'
import { keyframeName } from './labels'
import { useKeyframeEditing, type KeyframeEditing } from './useKeyframeEditing'

export function KeyframesWorkspace({ derivedPage }: { derivedPage: boolean }) {
  const slideId = useEditorStore((state) => state.currentSlideId)
  const editing = useKeyframeEditing()
  const selection = useKeyframeWorkspace((state) => state.selection)

  if (derivedPage || !slideId) {
    return (
      <div className="kf-workspace" data-testid="keyframes-workspace" data-kind="derived">
        <p className="hint kf-workspace__why">
          Denne siden lages automatisk av Slaids. Den har ingen nøkkelbilder og ingen egen overgang; den arver
          overgangen fra inndelingen den hører til og fra presentasjonen, og starter slik presentasjonen sier.
        </p>
      </div>
    )
  }
  if (!editing) {
    return (
      <div className="theme-workspace__groups" data-testid="keyframes-workspace" data-kind="none">
        <TransitionGroup slideId={slideId} />
        <SlideStartGroup slideId={slideId} />
        <ThemeGroup id="keyframes-none" title="Nøkkelbilder">
          <p className="hint kf-workspace__why">
            Miniapper og videoslider styrer selv hva som skjer på dem, så de har ingen nøkkelbilder. Overgangen inn til
            siden kan likevel velges.
          </p>
        </ThemeGroup>
      </div>
    )
  }

  const { keyframe, index, elements, target } = editing
  const levels = selectedLevels(elements, selection)
  return (
    <div className="kf-workspace" data-testid="keyframes-workspace" data-kind="keyframes">
      <PathRow editing={editing} levels={levels.map(([element]) => element)} />
      <div className="theme-workspace__groups">
        {levels.length > 0 ? (
          <ElementGroups editing={editing} levels={levels} />
        ) : keyframe && index > 0 ? (
          <EntryGroups keyframe={keyframe} target={target} />
        ) : (
          <>
            {keyframe ? <FirstKeyframe /> : <EmptyState editing={editing} />}
            <TransitionGroup slideId={slideId} />
            <SlideStartGroup slideId={slideId} />
          </>
        )}
        <ElementsGroup editing={editing} />
      </div>
    </div>
  )
}

function FirstKeyframe() {
  return (
    <ThemeGroup id="keyframe-first" title="Det første nøkkelbildet">
      <p className="hint kf-text">
        Slik står sliden når den kommer inn. Klikk på noe på sliden for å endre det, eller legg til et nøkkelbilde i
        filmstripen for å bestemme hva som skjer videre.
      </p>
    </ThemeGroup>
  )
}

function EmptyState({ editing: { slide, elements } }: { editing: KeyframeEditing }) {
  const run = useEditorStore((state) => state.run)
  const slideId = slide.id
  return (
    <ThemeGroup id="keyframes-empty" title="Sliden har ingen nøkkelbilder ennå" wide>
      <p className="hint kf-text">
        Den vises med alt innhold med en gang. Et nøkkelbilde bestemmer hvordan sliden ser ut på et bestemt tidspunkt.
      </p>
      <div className="kf-choices">
        <button
          type="button"
          className="btn btn--sm btn--primary"
          disabled={elements.every(({ empty }) => empty)}
          data-testid="keyframes-reveal"
          onClick={() => run('Avdekk innholdet, ett og ett', (presentation) => revealOneByOne(presentation, { slideId }))}
        >
          <Icon name="steps" size={15} /> Avdekk innholdet, ett og ett
        </button>
        <button
          type="button"
          className="btn btn--sm"
          data-testid="keyframes-begin"
          onClick={() => run('Første nøkkelbilde', (presentation) => insertKeyframe(presentation, { slideId, id: newKeyframeId() }))}
        >
          Begynn med sliden slik den er
        </button>
      </div>
      <p className="hint kf-text">Eller klikk på noe på sliden og velg hva som skal skje med det.</p>
    </ThemeGroup>
  )
}

/** Hvor man er: nøkkelbildet, og stien ned til det valgte. Hvert nivå kan trykkes. */
function PathRow({ editing, levels }: { editing: KeyframeEditing; levels: readonly SlideElement[] }) {
  const { elements, keyframes, index } = editing
  const select = useKeyframeWorkspace((state) => state.select)
  const point = useKeyframeWorkspace((state) => state.point)
  useEffect(() => () => point(null), [point])
  const single = levels.length === 1 ? levels[0] : null
  // Er stien for lang for flaten, ruller den dit man er.
  const pathRef = useRef<HTMLElement>(null)
  useEffect(() => {
    pathRef.current?.querySelector('[aria-current]')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [single?.id])
  const inner = single ? childrenOf(elements, single.id) : []
  const choose = (ids: readonly ElementId[]): void => {
    point(null)
    select(ids)
  }
  const step = ({ id, name }: SlideElement, className?: string) => (
    <button
      key={id}
      type="button"
      className={className}
      aria-current={id === single?.id ? 'true' : undefined}
      data-target={id}
      onPointerEnter={() => point(id)}
      onPointerLeave={() => point(null)}
      onClick={() => choose([id])}
    >
      {name}
    </button>
  )
  return (
    <nav ref={pathRef} className="kf-path" aria-label="Det som er valgt" data-testid="keyframe-path">
      <button
        type="button"
        aria-current={levels.length === 0 ? 'true' : undefined}
        title="Vis overgangen til nøkkelbildet"
        data-testid="keyframe-path-keyframe"
        onClick={() => choose([])}
      >
        <Icon name="steps" size={13} />
        {keyframes.length === 0 ? 'Ingen nøkkelbilder' : `${keyframeName(index)} av ${keyframes.length}`}
      </button>
      {single &&
        pathTo(elements, single.id).map((element) => (
          <span key={element.id} className="kf-path__step">
            <Icon name="chevron-right" size={12} />
            {step(element)}
          </span>
        ))}
      {inner.length > 0 && (
        <span className="kf-path__step">
          <Icon name="chevron-right" size={12} />
          {inner.map((element) => step(element, 'kf-path__child'))}
        </span>
      )}
      {levels.length > 1 && (
        <span className="kf-path__step">
          <Icon name="chevron-right" size={12} />
          <span className="kf-path__many">{levels.length} valgt</span>
          <button type="button" className="kf-path__child" onClick={() => choose([])}>
            Opphev valget
          </button>
        </span>
      )}
    </nav>
  )
}

/** Måtene å forhåndsvise på, i rekkefølgen knappene står. */
const PREVIEWS: readonly {
  id: KeyframePreview
  label: string
  title: string
  enabled: (index: number, count: number) => boolean
}[] = [
  { id: 'transition', label: 'Vis overgang', title: 'Spill overgangen inn til dette nøkkelbildet', enabled: (index) => index > 0 },
  {
    id: 'from-start',
    label: 'Spill fra start',
    title: 'Spill som i en presentasjon. Mellomrom eller piltastene går videre.',
    enabled: (_, count) => count > 1,
  },
  { id: 'from-here', label: 'Spill herfra', title: 'Spill som i en presentasjon, fra dette nøkkelbildet', enabled: (index, count) => index < count - 1 },
  { id: 'unattended', label: 'Spill alt uten klikk', title: 'Spill hele sekvensen av seg selv', enabled: (_, count) => count > 1 },
]

/** Verktøyene i flatens hode: publikumsvisningen og forhåndsvisningene. */
export function KeyframesWorkspaceTools({ derivedPage }: { derivedPage: boolean }) {
  const editing = useKeyframeEditing()
  const compact = useThemeShell() === 'compact'
  const audience = useKeyframeWorkspace((state) => state.audience)
  const setAudience = useKeyframeWorkspace((state) => state.setAudience)
  const play = useKeyframeWorkspace((state) => state.play)
  const expand = useThemeWorkspace((state) => state.expand)
  if (derivedPage || !editing) return null

  const { index, keyframes } = editing
  const previews = PREVIEWS.map((preview) => ({
    ...preview,
    disabled: !preview.enabled(index, keyframes.length),
    start: () => {
      // Scenen vises bare når flaten er foldet ut.
      expand()
      play(preview.id)
    },
  }))
  return (
    <>
      <button
        type="button"
        className={audience ? 'btn btn--sm btn--active theme-workspace__tool' : 'btn btn--sm btn--ghost theme-workspace__tool'}
        aria-pressed={audience}
        aria-label="Som publikum"
        title="Skjul alle markeringer og vis nøyaktig det publikum ser"
        data-testid="keyframe-audience"
        onClick={() => {
          expand()
          setAudience(!audience)
        }}
      >
        <Icon name="eye" size={14} />
        <span className="theme-workspace__tool-label">Som publikum</span>
      </button>
      {compact ? (
        <MenuButton
          id="keyframe-play"
          label="Spill av"
          title="Spill av"
          tooltip="Spill av nøkkelbildene"
          icon="play"
          disabled={keyframes.length < 2}
          entries={() => previews.map(({ id, label, disabled, start }) => ({ kind: 'action', id, label, disabled, onSelect: start }))}
        />
      ) : (
        previews.map(({ id, label, title, disabled, start }) => (
          <button
            key={id}
            type="button"
            className={id === 'transition' ? 'btn btn--sm btn--primary theme-workspace__tool' : 'btn btn--sm'}
            title={title}
            disabled={disabled}
            data-testid={`keyframe-play-${id}`}
            onClick={start}
          >
            {id === 'transition' && <Icon name="play" size={13} />}
            {label}
          </button>
        ))
      )}
      <span className="kf-divider" />
    </>
  )
}
