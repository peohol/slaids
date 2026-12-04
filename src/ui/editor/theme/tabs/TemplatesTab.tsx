/** Fanen Maler: velg, lagre, endre og administrer temamaler, og velg standard (§ 15.4). */

import { ThemeTemplates } from '../../ThemeTemplates'
import { useThemeEdit } from '../themeWorkspaceContext'
import type { ThemeTabProps } from '../themeTabs'

export function TemplatesTab({ presentation }: ThemeTabProps) {
  return <ThemeTemplates presentation={presentation} edit={useThemeEdit()} />
}
