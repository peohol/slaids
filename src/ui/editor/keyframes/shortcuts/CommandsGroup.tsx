/**
 * Hurtigkommandoene (§ 24.2 K): Avdekk, Skjul, Fremhev og Opphev fremheving.
 * Hver er ett trykk og ett angresteg, og det nye nøkkelbildet blir valgt, så
 * neste element kan avdekkes med ett valg og ett trykk til.
 */

import {
  clearHighlight,
  hasDimmedContent,
  hideElements,
  highlightElements,
  revealElements,
} from '../../../../domain/commands'
import { newKeyframeId } from '../../../../domain/ids'
import { useEditorStore } from '../../../../state/store'
import { ThemeGroup } from '../../theme/ThemeGroup'
import { Segmented } from '../controls'
import type { Level } from '../keyframeEdits'
import { useKeyframeWorkspace } from '../keyframeWorkspaceStore'
import type { KeyframeEditing } from '../useKeyframeEditing'

const COMMANDS = [
  { id: 'reveal', label: 'Avdekk', title: 'Skjul det fram til nå, og la det komme fram', command: revealElements },
  { id: 'hide', label: 'Skjul', title: 'La det forsvinne, her og videre', command: hideElements },
  { id: 'highlight', label: 'Fremhev', title: 'Ton ned alt annet innhold', command: highlightElements },
  { id: 'clear', label: 'Opphev fremheving', title: 'Vis alt som er tonet ned, som vanlig igjen', command: clearHighlight },
] as const

export function CommandsGroup({ editing, levels }: { editing: KeyframeEditing; levels: readonly Level[] }) {
  const run = useEditorStore((state) => state.run)
  const into = useKeyframeWorkspace((state) => state.shortcutInto)
  const setInto = useKeyframeWorkspace((state) => state.setShortcutInto)
  const selectKeyframe = useKeyframeWorkspace((state) => state.selectKeyframe)
  const { slide, elements, keyframe } = editing
  const dimmed = keyframe !== null && hasDimmedContent(elements, keyframe)

  const press = ({ label, command }: (typeof COMMANDS)[number]): void => {
    const id = newKeyframeId()
    const input = { slideId: slide.id, keyframeId: keyframe?.id, into, id, elementIds: levels.map(([element]) => element.id) }
    if (run(label, (presentation) => command(presentation, input)) && into === 'new') selectKeyframe(id)
  }

  return (
    <ThemeGroup id="keyframe-commands" title="Hurtigkommandoer">
      <div className="kf-choices kf-commands">
        {COMMANDS.map((each) => (
          <button
            key={each.id}
            type="button"
            className="btn btn--sm"
            title={each.title}
            disabled={each.id === 'clear' && !dimmed}
            data-testid={`keyframe-command-${each.id}`}
            onClick={() => press(each)}
          >
            {each.label}
          </button>
        ))}
      </div>
      <Segmented
        label="Hvor kommandoen virker"
        value={into}
        testId="keyframe-command-into"
        options={[
          { value: 'new', label: 'Nytt nøkkelbilde' },
          { value: 'this', label: 'Dette' },
        ]}
        onChange={setInto}
      />
    </ThemeGroup>
  )
}
