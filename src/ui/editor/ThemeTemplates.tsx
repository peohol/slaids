/**
 * Temamalene i temaeditoren (§ 15.4): Mine maler og Delte maler, med en enkel
 * forhåndsvisning av hver. Et trykk på en mal bruker den; stjernen gjør den til
 * standard for nye presentasjoner; egne maler kan endres og slettes. Gjeldende
 * tema lagres som ny mal med navn og synlighet.
 *
 * Å endre en mal (`useThemeTemplateEdit`) styres av temaarbeidsflaten, som eier
 * knappene for å lagre og avbryte; her står skjemaet for navn og synlighet.
 *
 * Mine maler er brukerens private maler. Delte maler er alle delte, også
 * brukerens egne, som er merket og kan slettes der. Hver mal står ett sted.
 */

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  THEME_TEMPLATE_NAME_MAX,
  type ThemeTemplate,
  type ThemeTemplateVisibility,
} from '../../domain/themeTemplate'
import type { Presentation } from '../../domain/types'
import { fillBaseColor, fillCss } from '../../domain/fill'
import { themeTemplates } from '../../persistence/activeRepository'
import { notify } from '../../state/toast'
import { useUserSettings } from '../../state/userSettings'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { Icon } from '../components/Icon'
import { RadioRow } from './ThemeLogoSettings'
import { ThemeGroup } from './theme/ThemeGroup'
import { useThemeWorkspace } from './theme/themeWorkspaceStore'
import {
  applyThemeTemplateToOpenDeck,
  chooseDefaultThemeTemplate,
  saveThemeAsTemplate,
  type SavedThemeTemplate,
} from './themeTemplates'
import type { ThemeTemplateEdit } from './useThemeTemplateEdit'
import { themeFont } from '../../domain/fonts'

const VISIBILITY_LABELS: Record<ThemeTemplateVisibility, string> = {
  private: 'Bare meg',
  shared: 'Alle i Slaids',
}

const TABS: readonly { visibility: ThemeTemplateVisibility; label: string; empty: string }[] = [
  { visibility: 'private', label: 'Mine maler', empty: 'Du har ingen egne maler ennå.' },
  { visibility: 'shared', label: 'Delte maler', empty: 'Ingen har delt en mal ennå.' },
]

function errorText(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback
}

export function ThemeTemplates({ presentation, edit }: { presentation: Presentation; edit: ThemeTemplateEdit }) {
  const [templates, setTemplates] = useState<ThemeTemplate[] | null>(null)
  const [failed, setFailed] = useState(false)
  const tab = useThemeWorkspace((state) => state.templateList)
  const setTab = useThemeWorkspace((state) => state.setTemplateList)
  const [saving, setSaving] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<ThemeTemplate | null>(null)
  const defaultId = useUserSettings((state) => state.defaultThemeTemplateId)
  const settingsReady = useUserSettings((state) => state.status === 'ready')

  const [reloadToken, setReloadToken] = useState(0)
  const reload = useCallback(() => setReloadToken((token) => token + 1), [])

  useEffect(() => {
    let cancelled = false
    themeTemplates
      .listThemeTemplates()
      .then((list) => {
        if (cancelled) return
        setTemplates(list)
        setFailed(false)
      })
      .catch(() => {
        if (!cancelled) setFailed(true)
      })
    return () => {
      cancelled = true
    }
  }, [reloadToken])

  // En endret mal kan ha endret navn og synlighet; listen henter seg inn igjen.
  // (Hvilken liste som vises, styrer `ThemeWorkspaceScope`.) Justert under
  // rendringen, slik React anbefaler for tilstand som følger en annen.
  const [shownSaved, setShownSaved] = useState(edit.saved)
  if (edit.saved !== shownSaved) {
    setShownSaved(edit.saved)
    if (edit.saved) setReloadToken((token) => token + 1)
  }

  const editingId = edit.editing?.template.id ?? null

  const shown = useMemo(
    () => (templates ?? []).filter((template) => template.visibility === tab),
    [templates, tab],
  )

  const apply = async (template: ThemeTemplate): Promise<void> => {
    setBusy(template.id)
    edit.busyWith('template', true)
    try {
      if ((await applyThemeTemplateToOpenDeck(template)) === 'set') {
        notify.success(`Malen «${template.name}» er brukt.`)
      }
    } finally {
      setBusy(null)
      edit.busyWith('template', false)
    }
  }

  const startEditing = async (template: ThemeTemplate): Promise<void> => {
    setBusy(template.id)
    setSaving(false)
    try {
      await edit.start(template)
    } finally {
      setBusy(null)
    }
  }

  const toggleDefault = async (template: ThemeTemplate): Promise<void> => {
    const next = defaultId === template.id ? null : template.id
    try {
      await chooseDefaultThemeTemplate(next)
      notify.success(
        next
          ? `Nye presentasjoner starter i «${template.name}».`
          : 'Nye presentasjoner starter i standardtemaet.',
      )
    } catch (error) {
      notify.error(errorText(error, 'Valget kunne ikke lagres.'))
    }
  }

  const remove = async (template: ThemeTemplate): Promise<void> => {
    setDeleting(null)
    try {
      await themeTemplates.deleteThemeTemplate(template.id)
      // Databasen tømmer standardvalget selv; her følger visningen etter.
      if (defaultId === template.id) useUserSettings.setState({ defaultThemeTemplateId: null })
      notify.info(`Malen «${template.name}» er slettet.`)
    } catch (error) {
      notify.error(errorText(error, 'Malen kunne ikke slettes.'))
    }
    reload()
  }

  return (
    <ThemeGroup
      id="templates"
      title="Temamaler"
      wide
      actions={
        <button
          type="button"
          className="btn btn--sm"
          data-testid="theme-template-save"
          aria-expanded={saving}
          disabled={editingId !== null}
          onClick={() => setSaving((open) => !open)}
        >
          Lagre som mal …
        </button>
      }
      hint="En mal setter tema, forsidens farger og logo i ett steg, som kan angres. Senere endringer i malen endrer ikke presentasjoner som allerede har brukt den. Stjernen velger malen nye presentasjoner starter i. Blyanten endrer en av dine egne maler."
    >
      <div className="theme-templates" data-testid="theme-templates">

      {edit.editing && <EditTemplateForm edit={edit} />}

      {saving && !edit.editing && (
        <SaveTemplateForm
          presentation={presentation}
          canChooseDefault={settingsReady}
          onCancel={() => setSaving(false)}
          onSaved={(template) => {
            setSaving(false)
            setTab(template.visibility)
            reload()
          }}
        />
      )}

      <div className="segmented theme-templates__tabs" role="group" aria-label="Hvilke maler">
        {TABS.map((entry) => (
          <button
            key={entry.visibility}
            type="button"
            className={entry.visibility === tab ? 'btn btn--sm btn--active' : 'btn btn--sm'}
            aria-pressed={entry.visibility === tab}
            data-testid={`theme-templates-${entry.visibility}`}
            onClick={() => setTab(entry.visibility)}
          >
            {entry.label}
          </button>
        ))}
      </div>

      {failed ? (
        <p className="hint" data-testid="theme-templates-failed">
          Malene kunne ikke hentes.{' '}
          <button type="button" className="btn btn--sm" onClick={reload}>
            Prøv igjen
          </button>
        </p>
      ) : templates === null ? (
        <p className="hint">Henter malene …</p>
      ) : shown.length === 0 ? (
        <p className="hint" data-testid="theme-templates-empty">
          {TABS.find((entry) => entry.visibility === tab)?.empty}
        </p>
      ) : (
        <ul className="theme-templates__list" data-testid="theme-templates-list">
          {shown.map((template) => (
            <TemplateItem
              key={template.id}
              template={template}
              isDefault={template.id === defaultId}
              canChooseDefault={settingsReady}
              busy={busy === template.id}
              disabled={busy !== null}
              editing={template.id === editingId}
              canEdit={editingId === null && !edit.settling}
              onApply={() => void apply(template)}
              onEdit={() => void startEditing(template)}
              onToggleDefault={() => void toggleDefault(template)}
              onDelete={() => setDeleting(template)}
            />
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={deleting !== null}
        title="Slette malen?"
        message={
          deleting
            ? deleting.visibility === 'shared'
              ? `«${deleting.name}» forsvinner for alle i Slaids. Presentasjoner som har brukt den, beholder temaet og logoen.`
              : `«${deleting.name}» slettes. Presentasjoner som har brukt den, beholder temaet og logoen.`
            : ''
        }
        onConfirm={() => deleting && void remove(deleting)}
        onCancel={() => setDeleting(null)}
      />
      </div>
    </ThemeGroup>
  )
}

function TemplateItem({
  template,
  isDefault,
  canChooseDefault,
  busy,
  disabled,
  editing,
  canEdit,
  onApply,
  onEdit,
  onToggleDefault,
  onDelete,
}: {
  template: ThemeTemplate
  isDefault: boolean
  canChooseDefault: boolean
  busy: boolean
  disabled: boolean
  /** Malen er den som endres nå. */
  editing: boolean
  /** Ingen mal endres nå, så en ny endring kan starte. */
  canEdit: boolean
  onApply: () => void
  onEdit: () => void
  onToggleDefault: () => void
  onDelete: () => void
}) {
  return (
    <li
      className="theme-template"
      data-testid="theme-template"
      data-template-id={template.id}
      data-editing={editing || undefined}
    >
      <button
        type="button"
        className="theme-template__apply"
        data-testid="theme-template-apply"
        disabled={disabled}
        aria-busy={busy || undefined}
        title={`Bruk «${template.name}» i denne presentasjonen`}
        onClick={onApply}
      >
        <TemplateSwatch template={template} />
        <span className="theme-template__name">
          {template.name}
          {template.own && template.visibility === 'shared' && (
            <span className="theme-template__badge">Din</span>
          )}
        </span>
      </button>
      <button
        type="button"
        className="btn btn--sm btn--icon theme-template__default"
        data-testid="theme-template-default"
        aria-pressed={isDefault}
        disabled={!canChooseDefault}
        aria-label={
          isDefault
            ? `«${template.name}» er standard for nye presentasjoner. Trykk for å slutte å bruke den.`
            : `Bruk «${template.name}» som standard for nye presentasjoner`
        }
        title={isDefault ? 'Standard for nye presentasjoner' : 'Bruk som standard for nye presentasjoner'}
        onClick={onToggleDefault}
      >
        <Icon name="star" size={16} />
      </button>
      {template.own && (
        <button
          type="button"
          className="btn btn--sm btn--icon"
          data-testid="theme-template-edit"
          aria-label={`Endre malen «${template.name}»`}
          aria-pressed={editing}
          title={editing ? 'Du endrer denne malen' : 'Endre malen'}
          disabled={disabled || !canEdit}
          onClick={onEdit}
        >
          <Icon name="edit" size={16} />
        </button>
      )}
      {template.own && (
        <button
          type="button"
          className="btn btn--sm btn--icon"
          data-testid="theme-template-delete"
          aria-label={`Slett malen «${template.name}»`}
          title="Slett malen"
          disabled={editing}
          onClick={onDelete}
        >
          <Icon name="trash" size={16} />
        </button>
      )}
    </li>
  )
}

/**
 * Et lite bilde av malen: forsidens bakgrunn, en aksentstripe, «Aa» i
 * titlenes font og logoen. Et bilde av ideen, ikke en forminsket slide – den
 * ekte forhåndsvisningen øverst i dialogen viser malen når den er brukt.
 */
function TemplateSwatch({ template }: { template: ThemeTemplate }) {
  const { theme, front } = template.content
  const logoUrl = useTemplateLogoUrl(template)
  return (
    <span className="theme-template__swatch" style={{ background: fillCss(front.backgroundColor) }} aria-hidden="true">
      <span className="theme-template__accent" style={{ background: fillCss(front.accentColor) }} />
      <span
        className="theme-template__sample"
        style={{ fontFamily: themeFont(theme, 'titles'), color: fillBaseColor(front.accentColor) }}
      >
        Aa
      </span>
      {logoUrl && <img className="theme-template__logo" src={logoUrl} alt="" draggable={false} />}
    </span>
  )
}

/**
 * Logoen i en mal som en adresse nettleseren kan vise. Filen hentes én gang
 * per utgave av malen (`updatedAt`) og huskes så lenge siden er åpen, så en
 * endret mal viser sin nye logo.
 */
const logoUrls = new Map<string, Promise<string | null>>()

function useTemplateLogoUrl(template: ThemeTemplate): string | null {
  const [url, setUrl] = useState<string | null>(null)
  const hasLogo = template.content.logo !== null
  const key = `${template.id}@${template.updatedAt}`
  useEffect(() => {
    if (!hasLogo) return
    let cancelled = false
    let pending = logoUrls.get(key)
    if (!pending) {
      pending = themeTemplates
        .getThemeTemplateLogo(template.id)
        .then((blob) => (blob ? URL.createObjectURL(blob) : null))
        .catch(() => {
          logoUrls.delete(key)
          return null
        })
      logoUrls.set(key, pending)
    }
    void pending.then((next) => {
      if (!cancelled) setUrl(next)
    })
    return () => {
      cancelled = true
    }
  }, [template.id, key, hasLogo])
  return hasLogo ? url : null
}

function SaveTemplateForm({
  presentation,
  canChooseDefault,
  onCancel,
  onSaved,
}: {
  presentation: Presentation
  canChooseDefault: boolean
  onCancel: () => void
  onSaved: (template: ThemeTemplate) => void
}) {
  const [name, setName] = useState('')
  const [visibility, setVisibility] = useState<ThemeTemplateVisibility>('private')
  const [asDefault, setAsDefault] = useState(false)
  const [pending, setPending] = useState(false)

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault()
    if (!name.trim() || pending) return
    setPending(true)
    let saved: SavedThemeTemplate
    try {
      saved = await saveThemeAsTemplate(presentation, { name, visibility, asDefault })
    } catch (error) {
      notify.error(errorText(error, 'Malen kunne ikke lagres.'))
      setPending(false)
      return
    }
    const { template, defaultChosen } = saved
    if (!asDefault) notify.success(`Malen «${template.name}» er lagret.`)
    else if (defaultChosen) notify.success(`Malen «${template.name}» er lagret, og nye presentasjoner starter i den.`)
    else {
      notify.warning(
        `Malen «${template.name}» er lagret, men den kunne ikke gjøres til standard. Trykk på stjernen for å prøve igjen.`,
      )
    }
    setPending(false)
    onSaved(template)
  }

  return (
    <form className="theme-templates__save" data-testid="theme-template-form" onSubmit={(event) => void submit(event)}>
      <TemplateFields name={name} visibility={visibility} onName={setName} onVisibility={setVisibility} />
      <label className="user-settings-option">
        <input
          type="checkbox"
          data-testid="theme-template-as-default"
          checked={asDefault}
          disabled={!canChooseDefault}
          onChange={(event) => setAsDefault(event.currentTarget.checked)}
        />
        Bruk som standard for nye presentasjoner
      </label>
      <p className="hint">
        Malen tar med temaet, forsidens farger og logoen – aldri tekst eller slides.
      </p>
      <div className="theme-templates__save-actions">
        <button type="button" className="btn btn--sm" onClick={onCancel}>
          Avbryt
        </button>
        <button
          type="submit"
          className="btn btn--sm btn--primary"
          data-testid="theme-template-submit"
          disabled={!name.trim() || pending}
        >
          {pending ? 'Lagrer …' : 'Lagre mal'}
        </button>
      </div>
    </form>
  )
}

/**
 * Navnet og hvem som kan bruke malen. Det samme skjemaet når en mal lagres og
 * når den endres; bare ett av dem vises om gangen.
 */
function TemplateFields({
  name,
  visibility,
  onName,
  onVisibility,
}: {
  name: string
  visibility: ThemeTemplateVisibility
  onName: (name: string) => void
  onVisibility: (visibility: ThemeTemplateVisibility) => void
}) {
  return (
    <>
      <div className="field">
        <label htmlFor="theme-template-name">Navn på malen</label>
        <input
          id="theme-template-name"
          className="input"
          data-testid="theme-template-name"
          value={name}
          maxLength={THEME_TEMPLATE_NAME_MAX}
          autoFocus
          onChange={(event) => onName(event.target.value)}
        />
      </div>
      <div className="field">
        <label id="theme-template-visibility-label">Hvem kan bruke den</label>
        <RadioRow
          label="Hvem kan bruke malen"
          name="theme-template-visibility"
          options={['private', 'shared'] as const}
          labels={VISIBILITY_LABELS}
          value={visibility}
          testId="theme-template-visibility"
          onChange={onVisibility}
        />
      </div>
    </>
  )
}

/**
 * Skjemaet mens en mal endres. Knappene «Avbryt» og «Lagre i malen» står i
 * temaeditorens bunn, så de er synlige uansett hvor man har bladd.
 */
function EditTemplateForm({ edit }: { edit: ThemeTemplateEdit }) {
  const editing = edit.editing
  if (!editing) return null
  return (
    <form
      className="theme-templates__save theme-templates__edit"
      data-testid="theme-template-edit-form"
      aria-label={`Endre malen «${editing.template.name}»`}
      onSubmit={(event) => {
        event.preventDefault()
        void edit.save()
      }}
    >
      <p className="theme-templates__edit-title">
        Du endrer malen «{editing.template.name}»
      </p>
      <TemplateFields
        name={editing.name}
        visibility={editing.visibility}
        onName={(name) => edit.change({ name })}
        onVisibility={(visibility) => edit.change({ visibility })}
      />
      <p className="hint">
        Malen er tatt i bruk i denne presentasjonen. Endre tema, farger og logo nedenfor, og trykk
        «Lagre i malen» nederst. «Avbryt» setter presentasjonen tilbake slik den var. Presentasjoner
        som har brukt malen før, endres ikke.
      </p>
    </form>
  )
}
