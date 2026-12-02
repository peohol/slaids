/**
 * Et fyll som bor i presentasjonen: valget blir ett angresteg (`run`), og
 * utkastet mens en gradient dras, vises på lerretet uten å lagres
 * (`showPreview`). Begge regnes med den samme kommandoen, så det som vises
 * under draget, er nøyaktig det som lagres når det slippes.
 */

import type { Fill } from '../../../domain/fill'
import type { Result } from '../../../domain/result'
import type { Presentation } from '../../../domain/types'
import { useEditorStore } from '../../../state/store'
import type { FillPickerProps } from './FillPicker'

export function presentationFill(
  label: string,
  command: (presentation: Presentation, fill: Fill) => Result<Presentation>,
): Pick<FillPickerProps, 'onSelect' | 'onPreview'> {
  const store = useEditorStore.getState
  return {
    onSelect: (fill) => {
      store().run(label, (current) => command(current, fill))
    },
    onPreview: (fill) => store().showPreview(fill === null ? null : (current) => command(current, fill)),
  }
}
