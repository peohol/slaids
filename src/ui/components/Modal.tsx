/**
 * Radix Dialog wrapper with the app's chrome styling.
 *
 * `width` is a *wish*, not a size. It is published as a custom property and the
 * stylesheet clamps it to what is actually on screen, so a dialog that asks for
 * 720 px gets 720 px on a desktop and the width of a phone on a phone —
 * without every dialog having to know that phones exist. The header and the
 * footer stay put and the body scrolls, so the title and the buttons that
 * finish the job are reachable however short the viewport gets.
 *
 * Closing gives the focus back to the control that opened the dialog. Radix
 * does that only for its own `Dialog.Trigger`, and these dialogs are opened
 * from state — by an inspector button, an icon over a zone, a menu entry, a
 * shortcut — so without this the focus fell to the page and a keyboard user
 * started over from the top. A dialog opened from a menu entry gives it back
 * to the control the menu was opened from, since the entry is gone. Focus that
 * has already moved on by the time the dialog is gone is left where it is.
 *
 * Forhåndsvisningen står fast (IMPLEMENTATION_PLAN.md § 44.6). En dialog som
 * viser resultatet av innstillingene sine, legger bildet i `DialogPreview`,
 * hvor dypt i innholdet det enn står: det tegnes i et eget felt mellom
 * overskriften og innstillingene, og bare innstillingene ruller. Feltet står
 * over innstillingene, eller ved siden av dem (`previewPlacement="side"`) når
 * skjermen er bred nok. Høyden feltet gir, er en andel av den synlige høyden
 * (`--dialog-preview-max-height`), så en telefon får et mindre bilde i stedet
 * for et som skyver innstillingene bort.
 */

import * as Dialog from '@radix-ui/react-dialog'
import {
  createContext,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { focusBeforeClosedMenu } from './contextMenu'

interface PreviewArea {
  /** Feltet bildet tegnes i, når det finnes. */
  slot: HTMLElement | null
  /** Høyden feltet gir bildet, i CSS-piksler (`--dialog-preview-max-height`); 0 før den er målt. */
  height: number
}

/** Dialogens faste felt for forhåndsvisningen; `undefined` utenfor en dialog. */
const PreviewAreaContext = createContext<PreviewArea | undefined>(undefined)

/**
 * Dialogens forhåndsvisning: tegnes i det faste feltet til dialogen den står
 * i, så den blir stående mens innstillingene rulles. React-treet er det samme
 * som før – tilstand, hendelser og kontekst følger komponenten som eier
 * bildet. Utenfor en dialog står den der den står.
 */
export function DialogPreview({ children }: { children: ReactNode }) {
  const area = useContext(PreviewAreaContext)
  if (area === undefined) return <>{children}</>
  return area.slot ? createPortal(children, area.slot) : null
}

/**
 * Høyden dialogens faste felt gir et bilde, for et bilde som regner ut
 * størrelsen sin selv (et lerret) i stedet for å lese
 * `--dialog-preview-max-height` i stilarket. `undefined` utenfor en dialog og
 * før høyden er målt.
 */
export function useDialogPreviewHeight(): number | undefined {
  const height = useContext(PreviewAreaContext)?.height
  return height ? height : undefined
}

/** Høyden et element har, fulgt når den endres. */
export function useMeasuredHeight(element: HTMLElement | null): number {
  const [height, setHeight] = useState(0)
  useLayoutEffect(() => {
    if (!element) return
    const measure = () => setHeight(element.getBoundingClientRect().height)
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [element])
  return height
}

export interface ModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  /** A line under the title; more than one line is given as elements. */
  description?: ReactNode
  children: ReactNode
  footer?: ReactNode
  width?: number
  testId?: string
  /**
   * Whether Escape belongs to something inside the dialog right now — a row
   * being dragged, which Escape puts back — rather than closing the dialog and
   * throwing away what was done in it.
   */
  holdEscape?: boolean
  /**
   * Hvor forhåndsvisningen (`DialogPreview`) står: over innstillingene, eller
   * ved siden av dem når skjermen er bred nok – for brede dialoger der bildet
   * er arbeidsflaten.
   */
  previewPlacement?: 'top' | 'side'
}

export function Modal({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  width,
  testId,
  holdEscape = false,
  previewPlacement = 'top',
}: ModalProps) {
  const opener = useRef<HTMLElement | null>(null)
  const [previewSlot, setPreviewSlot] = useState<HTMLElement | null>(null)
  // Et usynlig mål med stilarkets høyde for bildet: den avhenger av vinduet og
  // av hvor feltet står, og et lerret trenger den som tall.
  const [probe, setProbe] = useState<HTMLElement | null>(null)
  const previewHeight = useMeasuredHeight(probe)
  const previewArea = useMemo(() => ({ slot: previewSlot, height: previewHeight }), [previewSlot, previewHeight])
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content
          className="dialog"
          style={width ? ({ '--dialog-width': `${width}px` } as CSSProperties) : undefined}
          data-testid={testId}
          aria-describedby={description ? undefined : ''}
          onEscapeKeyDown={(event) => {
            if (holdEscape) event.preventDefault()
          }}
          // Still the opener here: the focus moves into the dialog after this.
          onOpenAutoFocus={() => {
            const active = document.activeElement
            const fromMenu =
              !(active instanceof HTMLElement) ||
              active === document.body ||
              active.closest('[role="menu"]') !== null
            opener.current = fromMenu ? focusBeforeClosedMenu() : active
          }}
          // Radix runs this a task after the dialog is gone. Only focus that
          // went with the dialog is given back: when something has taken the
          // focus since (a click, the app, a script), it stays there.
          onCloseAutoFocus={(event) => {
            const back = opener.current
            opener.current = null
            const active = document.activeElement
            const lost = !active || active === document.body || (event.target as Node).contains(active)
            if (!lost || !back?.isConnected || back === document.body) return
            event.preventDefault()
            back.focus({ preventScroll: true })
          }}
        >
          <div className="dialog__header">
            <Dialog.Title className="dialog__title">{title}</Dialog.Title>
            {description && <Dialog.Description className="dialog__description">{description}</Dialog.Description>}
          </div>
          <div className="dialog__main" data-preview-placement={previewPlacement}>
            <div className="dialog__preview-probe" ref={setProbe} aria-hidden="true" />
            <div className="dialog__preview" ref={setPreviewSlot} />
            <div className="dialog__body">
              <PreviewAreaContext.Provider value={previewArea}>{children}</PreviewAreaContext.Provider>
            </div>
          </div>
          {footer && <div className="dialog__footer">{footer}</div>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
