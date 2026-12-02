/**
 * En knapp med fyllet som fargeprøve, som åpner fyllvelgeren i en popover –
 * der det ikke er plass til velgeren i seg selv (temaeditoren,
 * tekstverktøylinjen).
 */

import * as Popover from '@radix-ui/react-popover'
import { fillCss } from '../../../domain/fill'
import { useFieldPopoverFocus } from '../focusKeeping'
import { FillPicker, type FillPickerProps } from './FillPicker'

export function FillPickerButton({
  label,
  testId,
  keepFocus = false,
  className = '',
  ...picker
}: FillPickerProps & {
  label: string
  testId?: string
  /**
   * Leave the focus in the text field the colour is for, through the whole
   * choice — pressing the trigger, picking, closing. See `focusKeeping`.
   */
  keepFocus?: boolean
  className?: string
}) {
  const focus = useFieldPopoverFocus()
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button
          type="button"
          className={`btn color-trigger ${className}`.trim()}
          aria-label={label}
          data-testid={testId}
          {...(keepFocus ? focus.trigger : null)}
        >
          <span className="color-trigger__chip" style={{ background: fillCss(picker.value) }} />
          <span className="color-trigger__label">{label}</span>
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="popover" sideOffset={6} {...(keepFocus ? focus.content : null)}>
          <FillPicker objectLabel={label} {...picker} />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
