/**
 * Is a modal dialog — or a context menu — on screen?
 *
 * Asked of the DOM rather than of a list of open-state flags: every dialog in
 * the app is a Radix `Dialog`, which is what `role="dialog"` means here, and a
 * list would have to be remembered every time a new one is added. A menu owns
 * Escape the same way a dialog does: closing it must not also leave zone mode.
 */
export function hasOpenDialog(): boolean {
  return document.querySelector('[role="dialog"], [role="menu"]') !== null
}
