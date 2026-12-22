/** Overgangen inn til det valgte nøkkelbildet: starten og bevegelsen (§ 24.2 F og J). */

import { KEYFRAME_MAX_MS, KEYFRAME_MAX_WAIT_MS } from '../../../domain/keyframes/model'
import type { Keyframe } from '../../../domain/keyframes/types'
import { useEditorStore } from '../../../state/store'
import { ThemeGroup } from '../theme/ThemeGroup'
import { DurationControl, EasingPicker, SecondsField, Segmented } from './controls'
import { entryCommand, entryValues, type KeyframeTarget } from './keyframeEdits'

export function EntryGroups({ keyframe, target }: { keyframe: Keyframe; target: KeyframeTarget }) {
  const run = useEditorStore((state) => state.run)
  const { start, waitMs, durationMs, easing } = entryValues(keyframe.entry)
  return (
    <>
      <ThemeGroup id="keyframe-start" title="Overgangen starter">
        <Segmented
          label="Overgangen starter"
          value={start}
          testId="keyframe-start"
          options={[
            { value: 'click', label: 'Ved klikk' },
            { value: 'auto', label: 'Automatisk' },
          ]}
          onChange={(next) => run('Start av nøkkelbildet', entryCommand(target, { start: next }))}
        />
        {start === 'auto' ? (
          <SecondsField
            label="Vent etter forrige"
            value={waitMs}
            max={KEYFRAME_MAX_WAIT_MS}
            testId="keyframe-wait"
            onCommit={(next) => run('Ventetid', entryCommand(target, { waitMs: next }))}
          />
        ) : (
          <p className="hint kf-text kf-text--narrow">Venter til du går videre.</p>
        )}
      </ThemeGroup>
      <ThemeGroup id="keyframe-entry" title="Bevegelse">
        <DurationControl
          value={durationMs}
          max={KEYFRAME_MAX_MS}
          historyLabel="Varighet av overgangen"
          target={`entry:${keyframe.id}`}
          command={(next) => entryCommand(target, { durationMs: next })}
          choices
        />
        <EasingPicker value={easing} onChange={(next) => run('Forløp', entryCommand(target, { easing: next }))} />
      </ThemeGroup>
      <ThemeGroup id="keyframe-tip" title="Det som endrer seg">
        <p className="hint kf-text">
          Klikk på noe på sliden for å bestemme hvordan det skal se ut i dette nøkkelbildet. Slaids beveger det dit fra nøkkelbildet før.
        </p>
      </ThemeGroup>
    </>
  )
}
