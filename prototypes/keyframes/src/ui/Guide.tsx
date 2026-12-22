/** Det første man ser: hva prototypen er, og fire ting som er verdt å prøve. */

import { Modal } from '../../../../src/ui/components/Modal'
import { usePrototype } from '../store'

export function Guide() {
  const open = usePrototype((state) => state.guide)
  const places = usePrototype((state) => state.places)
  const set = usePrototype((state) => state.set)
  const selectSlide = usePrototype((state) => state.selectSlide)
  const go = (slideId: string) => () => {
    selectSlide(slideId)
    set({ guide: false, open: true })
  }
  return (
    <Modal
      open={open}
      onOpenChange={(next) => set({ guide: next })}
      title="Prøv nøkkelbilder"
      description="En prototype av hvordan nøkkelbilder kan lages. Du kan ikke ødelegge noe: ingenting lagres, og alt begynner på nytt når du laster siden."
      width={620}
      testId="guide"
    >
      <ol className="kf-guide">
        <li>
          <div>
            <strong>Avdekk ett kort om gangen</strong>
            <p>Trykk «Avdekk innholdet, ett og ett» nederst, og deretter «Spill fra start». Eller klikk på ett kort og trykk «Avdekk».</p>
          </div>
          <button type="button" className="btn btn--sm btn--primary" data-testid="guide-reveal" onClick={go(places.reveal)}>
            Prøv
          </button>
        </li>
        <li>
          <div>
            <strong>Se en ferdig sekvens</strong>
            <p>Sju nøkkelbilder: tittelen glir inn og skrives, bildet og kortet lander, og tittelpanelet spretter opp. Trykk «Spill fra start».</p>
          </div>
          <button type="button" className="btn btn--sm" data-testid="guide-reference" onClick={go(places.reference)}>
            Prøv
          </button>
        </li>
        <li>
          <div>
            <strong>Bygg den samme selv</strong>
            <p>Klikk på noe for å velge det, og klikk igjen for å komme til delene inni. Dra det dit du vil, og hold Shift for å låse retningen.</p>
          </div>
          <button type="button" className="btn btn--sm" data-testid="guide-build" onClick={go(places.build)}>
            Prøv
          </button>
        </li>
        <li>
          <div>
            <strong>Grupper, gjennomsiktige kort og lang tekst</strong>
            <p>Velg flere med Shift-klikk, flytt en hel gruppe, eller finn alt i listen til høyre.</p>
          </div>
          <button type="button" className="btn btn--sm" data-testid="guide-mixed" onClick={go(places.mixed)}>
            Prøv
          </button>
        </li>
      </ol>
    </Modal>
  )
}
