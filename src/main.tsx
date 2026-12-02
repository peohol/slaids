import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Root } from './Root'
import { applyAppearance, useAppearance } from './state/appearance'
import { startGradientTrial } from './state/gradientTrial'
import { WorkspaceProvider } from './ui/workspace/WorkspaceContext'
import { isPlayerOriginPage } from './video/playerOrigin'
import './styles/global.css'
import './styles/slide.css'
import './styles/library.css'
import './styles/editor.css'

const container = document.getElementById('root')
if (!container) throw new Error('Fant ikke #root')

// Before the first render, so a chosen appearance is in force from the start.
applyAppearance(useAppearance.getState().appearance)
// Gradientene før de er sluppet: bare med lokal lagring, før noe dokument leses.
startGradientTrial(window.location.search)

/*
 * Avspillingsvertens origin er bare for `video-player.html` (§ 26.1, 1A.0).
 * Googles kode kjører der, så appen skal aldri logge noen inn eller lagre noe
 * på den origin-en: den sier hva adressen er til, og stopper.
 */
if (isPlayerOriginPage()) {
  container.textContent = 'Denne adressen brukes bare til videoavspilling i Slaids.'
} else {
  renderApp(container)
}

function renderApp(container: HTMLElement): void {
  createRoot(container).render(
    <StrictMode>
      {/*
        How much room there is, and how precisely it can be pointed at, above
        every page: the private workspace and a shared deck both have to work on
        a phone, and neither of them should have to ask the browser itself.
      */}
      <WorkspaceProvider>
        <Root />
      </WorkspaceProvider>
    </StrictMode>,
  )
}
