/**
 * The palette, grouped by hue, plus a row with black, white and any colour at
 * all from the system's picker.
 *
 * Text colour is never picked here — it is derived from the chosen background
 * by contrast.
 */

import type { CSSProperties } from 'react'
import * as Popover from '@radix-ui/react-popover'
import { PALETTE, PALETTE_COLUMNS, bestTextColor } from '../../domain/color'
import type { Fill } from '../../domain/fill'
import {
  CUSTOM_COLOR_LABEL,
  CUSTOM_COLOR_WHEEL,
  CustomColorMark,
  isCustomColor,
  openSystemColorPicker,
} from './customColor'
import { Icon } from './Icon'

export function ColorSwatchGrid({
  value,
  onSelect,
}: {
  /**
   * What is in force: a colour, or a gradient (which is none of the swatches).
   * `null`: ingen av rutene skal merkes.
   */
  value: Fill | null
  onSelect: (color: string) => void
}) {
  const solid = typeof value === 'string' ? value : null
  const custom = isCustomColor(solid)
  return (
    <div
      className="palette"
      data-testid="palette"
      style={{ '--palette-columns': PALETTE_COLUMNS } as CSSProperties}
    >
      {PALETTE.map((row, rowIndex) => (
        <div className="palette__row" key={rowIndex}>
          {row.map((color) => {
            // One answer for the frame, the check and the state a screen reader hears.
            const selected = color === value
            return (
              <button
                key={color}
                type="button"
                className={selected ? 'palette__swatch palette__swatch--active' : 'palette__swatch'}
                style={{ background: color }}
                onClick={() => onSelect(color)}
                aria-label={color}
                aria-pressed={selected}
                data-color={color}
              >
                {selected && (
                  <span style={{ color: bestTextColor(color), display: 'flex' }}>
                    <Icon name="check" size={14} />
                  </span>
                )}
              </button>
            )
          })}
          {rowIndex === PALETTE.length - 1 && (
            <button
              type="button"
              className={custom ? 'palette__swatch palette__swatch--active' : 'palette__swatch'}
              style={{ background: CUSTOM_COLOR_WHEEL }}
              onClick={(event) =>
                openSystemColorPicker(event.currentTarget.getBoundingClientRect(), solid, onSelect)
              }
              aria-label={CUSTOM_COLOR_LABEL}
              title={CUSTOM_COLOR_LABEL}
              aria-pressed={custom}
              data-testid="palette-custom"
            >
              <CustomColorMark color={custom ? solid : null} />
            </button>
          )}
        </div>
      ))}
    </div>
  )
}

/**
 * The swatch that is both the colour and the way to change it.
 *
 * Where a label would only repeat what the colour already says — a category
 * heading in the ideas window — the chip stands alone and carries the press
 * itself. `className` is the caller's, because the button also has to be
 * nameable by whatever it sits inside: the ideas window excludes it from the
 * drag zone by class, so a press on the colour opens the palette instead of
 * lifting the row it sits in.
 */
export function ColorSwatchButton({
  value,
  onChange,
  label,
  className,
  testId,
}: {
  value: string
  onChange: (color: string) => void
  label: string
  className: string
  testId?: string
}) {
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button
          type="button"
          className={className}
          style={{ background: value }}
          aria-label={label}
          data-testid={testId}
          data-color={value}
        />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="popover" sideOffset={6}>
          <ColorSwatchGrid value={value} onSelect={onChange} />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
