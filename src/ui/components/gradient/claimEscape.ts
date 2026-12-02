/**
 * Escape som tilhører noe inne i editoren – et drag som legges tilbake, et
 * tall som forkastes – og ikke dialogen eller sprettoppen editoren står i.
 *
 * Radix lytter etter Escape på dokumentet i fangstfasen, altså før feltet
 * eller håndtaket selv får tastetrykket. Lytteren her ligger på vinduet, som
 * kommer enda før, og stopper tastetrykket når `onEscape` tar det.
 *
 * Gir tilbake en funksjon som fjerner lytteren.
 */
export function claimEscape(onEscape: (event: KeyboardEvent) => boolean): () => void {
  const key = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || !onEscape(event)) return
    event.preventDefault()
    event.stopPropagation()
  }
  window.addEventListener('keydown', key, true)
  return () => window.removeEventListener('keydown', key, true)
}
