/**
 * Kontrastmerket på scenen (§ 14.1): et lite, diskret merke når et fyll på
 * sliden er en gradient som verken svart eller hvit tekst kan leses godt på
 * over hele flaten, eller en gjennomsiktig kortflate der det som synes gjennom
 * den gjør det samme (§ 14.3). Et trykk forklarer hva det gjelder.
 *
 * Bare i redigeringen – aldri i presentasjonsmodus, en delt visning eller PDF.
 * Det stopper ingenting, endrer ingen farger og legger ingenting bak teksten.
 */

import { useMemo } from 'react'
import * as Popover from '@radix-ui/react-popover'
import {
  CAPTION_CONTRAST_WARNING,
  FILL_WARNING_LABELS,
  fillWarnings,
  TRANSLUCENT_CONTRAST_WARNING,
  TRANSLUCENT_WARNINGS,
} from '../../domain/fillWarnings'
import { useEditorStore } from '../../state/store'
import { CONTRAST_WARNING } from '../components/fill/ContrastNote'
import { Icon } from '../components/Icon'

export function ContrastBadge({ slideId }: { slideId: string }) {
  const presentation = useEditorStore((state) => state.presentation)
  const warnings = useMemo(
    () => (presentation ? fillWarnings(presentation, slideId) : []),
    [presentation, slideId],
  )
  if (warnings.length === 0) return null
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button
          type="button"
          className="contrast-badge"
          data-testid="contrast-badge"
          // Merket er ikke en del av sliden: et trykk på det velger og fjerner ingenting der.
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => event.stopPropagation()}
        >
          <Icon name="info" size={14} />
          Lav kontrast
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="popover contrast-badge__detail" sideOffset={6} data-testid="contrast-badge-detail">
          {warnings.some((what) => what !== 'caption' && !TRANSLUCENT_WARNINGS.includes(what)) && <p>{CONTRAST_WARNING}</p>}
          {warnings.some((what) => TRANSLUCENT_WARNINGS.includes(what)) && <p>{TRANSLUCENT_CONTRAST_WARNING}</p>}
          {warnings.includes('caption') && <p>{CAPTION_CONTRAST_WARNING}</p>}
          <p className="hint">{`Gjelder: ${warnings.map((what) => FILL_WARNING_LABELS[what].toLowerCase()).join(', ')}.`}</p>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
