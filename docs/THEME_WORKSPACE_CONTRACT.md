# Temaarbeidsflaten – felles kontrakt (§ 15.6)

Dette er avtalen mellom arbeidstrådene som bygger den nye temaarbeidsflaten og
de utvidede temavalgene i `IMPLEMENTATION_PLAN.md` § 15.6 A–G. Den sier hva
grunnlaget (skjema v28) gir, hvem som eier hvilke filer, og hvordan trådene
kobles sammen. Planen sier *hva* som skal bygges; dette dokumentet sier *hvor*
og *gjennom hvilke grensesnitt*.

## 1. Rekkefølge

1. **Grunnlaget** (denne PR-en): temamodell v28, migrering, oppløsning av
   arv, felles kompakte kontroller, agentkontrakt.
2. **A** – arbeidsflaten og fanene (erstatter `ThemeModal.tsx` og fjerner
   `StatusBar.tsx`).
3. **B–F** i vilkårlig rekkefølge oppå A.
4. **G** – integrasjon, regresjon, visuelle kontroller og dokumentasjon,
   løpende og til slutt.

Hver PR holder `main` fungerende alene. Ingen midlertidig arkitektur.

## 2. Skjemaversjoner

Grunnlagstråden eier versjonsrekkefølgen. Ingen andre øker
`CURRENT_SCHEMA_VERSION` uten å avtale det her først.

| Versjon | Eier | Innhold |
| --- | --- | --- |
| 28 | Grunnlaget | `fonts`, `boxShadow`, `cardEffects.shared` + koblede grupper, `progressIndicator`; `headingFontFamily`/`bodyFontFamily` fjernet |
| 29 | E | Slidetittelstilen `'edge-pill'` og `ThemeLogo.slides.titleRow` (påkrevd boolsk, `false` for gamle dekk) |

F fjerner `includeReferencesInProgress` uten ny versjon (ukjente nøkler
strippes ved validering).

Alle lagrede temaer – dekk, delte snapshots, temamaler og det lokale
standardtemaet – leses gjennom **én** funksjon, `themeInCurrentShape`
(`src/domain/migrations.ts`). En ny temaegenskap får standardverdien sin der,
ett sted, og ingen leser trenger egne reserveverdier.

## 3. Temamodellen (v28)

Regelen for arv er den samme overalt: **en egenskap som mangler, arver**.

### Skrifter (B)

```ts
theme.fonts: { base: string; titles?: string; cardTitles?: string; body?: string }
```

- Verdiene er CSS-stabler fra katalogen (`fontStackFor(id)`); en lagret stabel
  utenfor katalogen beholdes.
- `base` er den felles skriften. En rolle uten verdi følger `base`.
- Roller (`THEME_FONT_ROLES`):
  - `titles` er slidetitler, inndelingspiller, QR-/miniappsidenes titler og
    overskrifter i tekst (`--slaids-heading-font-family`);
  - `cardTitles` er titlene på kort;
  - `body` er brødtekst.
- Les **alltid** med `themeFont(theme, role)`. Skal noe lastes, bruk
  `themeFontStacks(theme)`, som gir hver skrift én gang.
- Gamle dekk: `base` = gammel overskriftsskrift, `body` = gammel brødskrift når
  den var en annen. Utseendet er uendret.

### Skygge (C)

```ts
theme.boxShadows: boolean   // av/på, som før
theme.boxShadow: { offsetX, offsetY, blur, spread, color, opacity }
```

- `src/domain/boxShadow.ts`: `DEFAULT_BOX_SHADOW`, `BOX_SHADOW_RANGES`,
  `boxShadowCss`, `themeBoxShadow`, `applyBoxShadowPatch` og
  `boxShadowRefusal`.
- Tegn med `cardShadow(theme)` (`metrics.ts`). Den gir `'none'` når skyggene er
  av, og beholder verdiene.
- `boxShadowCss(DEFAULT_BOX_SHADOW)` er nøyaktig den gamle `CARD_SHADOW`, som
  er fjernet.

### Bakgrunnseffekter (D)

```ts
theme.cardEffects: {
  shared: SurfaceEffect                       // { opacity, blur, brightness }, fullstendig
  card, cardTitle, titlePill, accent: Partial<SurfaceEffect>
}
```

- En egenskap en gruppe mangler, er **koblet** til `shared`. En egenskap
  gruppen har, er **frikoblet**.
- `accent` følger nå `shared`, ikke `titlePill`.
- Effektiv verdi: `themeGroupEffect(effects, group)`. For kortene som helhet:
  `themeCardSurfaceEffects(theme)`. Hvilke egenskaper som følger:
  `linkedSurfaceProperties(effects, group)`.
- Endre gjennom `withThemeSurfaceValue(effects, group, prop, tall | null)`
  (`null` kobler) og `withSharedSurfaceValue`.
- **Aktive valg tar trinnene.** `setTheme` (temaet) og `setSurfaceEffect`
  (hvert kort) godtar et endret tall bare når det er et av trinnene, eller
  verdien feltet viste før endringen (`themeSurfaceChoiceRefusal`,
  `patchSurfaceOverride`). Uendrede verdier og kobling er alltid lov. En
  temamal tas i bruk med `applyThemeTemplate` og beholder verdiene sine.
- Lagret område:
  - opasitet 0–1;
  - uskarphet 0–32 px;
  - lysstyrke 0–3.
- Aktive trinn (`SURFACE_STEPS`):
  - opasitet i steg på 0,1;
  - uskarphet 0, 1, 2, 4, 8, 16 og 32;
  - lysstyrke 1–2 i steg på 0,1.
- En eldre verdi utenfor trinnene beholdes til brukeren endrer den
  (`isActiveSurfaceValue`, merket «Eldre verdi» i kontrollen).
- Migreringen er tapsfri. `shared` blir den vanligste effektive verdien blant
  gruppene. Ved likt antall vinner den nøytrale verdien hvis den er blant de
  like, ellers den første i gruppeordenen. Gruppene beholder bare det som
  avviker, med ett unntak: aksentens egne valg fra v27 blir stående
  frikoblet også når tallet er likt fellesverdien.

### Fremdriftsindikator (F)

```ts
theme.progressIndicator: boolean   // standard true, også for gamle dekk
```

Grunnlaget lagrer og validerer verdien i domenet. Den har ingen virkning
ennå og er derfor **ikke** i agentkontrakten. F kobler den til tegningen og
legger den i `set_theme` og temavisningen i samme PR.

## 4. Felles kompakte kontroller

Alle ligger i `src/ui/components/controls/`.

- **`RangeControl`** er glidebryter og tallfelt for ett tall i dekket.
  - Props:
    - `label`, `value` (i visningens enhet), `unit`, `disabled`;
    - `command(presentation, value) → Result<Presentation>`;
    - `target`, `historyLabel`, `testId`, `adornment`, `valueNote`;
    - enten `steps` (fast liste) eller `min`/`max`/`step`.
  - Et drag er ett angresteg, Escape avbryter, og tallfeltet lagrer når man
    forlater det. Et tall mellom to trinn lagres som det nærmeste.
- **`LinkToggle`** er koblingsknappen ved en verdi som kan følge en felles
  verdi.
  - Props: `linked`, `onToggle`, `source` («fellesverdien»), `subject`,
    `disabled` og `testId`.
  - Tilstanden er `aria-pressed`, og etiketten sier hva knappen gjør.
- **`rangeScale.ts`**: `ladderScale(steps)` og `linearScale(min, max, step)`.
  Dette er rene funksjoner, som kontrollene og testene deler.
- `NumberField` har fått `stepper` for egendefinerte trinn.
- Gruppen (`ThemeGroup`, felt-/fieldset-rammen i fanene) eies av **A** og
  ligger på A sin gren.

## 5. Agentkontrakten (REST og MCP)

Begge transportene genereres fra den samme operasjonen
(`src/agent/operations/theme.ts`).

**Inn (`set_theme`):**

- `fonts: { base?, titles?, cardTitles?, body? }`. Verdien er en font-id fra
  katalogen. `null` på en rolle betyr «følg `base`».
- `headingFont` og `bodyFont` er **utgått, men virker fortsatt** for eldre
  klienter, med sin gamle betydning: `headingFont` setter skriften for
  slidetitler og korttitler (den felles skriften, uten egne valg for de to
  rollene) og holder brødteksten fast; `bodyFont` setter brødteksten. Sendt
  sammen med `fonts` avvises kallet (`INVALID_ARGUMENT`).
- `boxShadow: { offsetX?, offsetY?, blur?, spread?, color?, opacity? }`, med
  delvis oppdatering: utelatte verdier beholdes, også mens skyggene er av.
  `boxShadows` er fortsatt av/på.
- `cardEffects: { shared?, card?, cardTitle?, titlePill?, accent? }`. På en
  gruppe frikobler et tall egenskapen, og `null` kobler den til `shared` igjen.
  Nye tall må være trinn (se § 3).

**Ut (temavisningen i `get_presentation` / `set_theme`):**

- `fonts` med `base` og hver rolle (`fontId`, `stack`, `guaranteed`,
  `followsBase`);
- `headingFont` og `bodyFont` (utgått): skriften titlene og brødteksten
  tegnes i;
- `boxShadow`;
- `cardEffects` i lagret form pluss `effective` per gruppe.

Etter at endringer i verktøyene er ute i produksjon, må Peder trykke
**Oppdater** på Slaids Dev-koblingen i ChatGPT, fordi verktøylisten ikke varsler
om endringer selv.

E og F legger til sine felt i den samme operasjonen og i
`docs/AGENT_PRESENTATION_DESIGN.md`.

### Utsatt til de neste PR-ene

Grunnlaget lover ikke mer enn det som virker. Dette kommer senere:

- **A:** den nye arbeidsflaten med faner. Til da er dagens temadialog
  tilpasset modellen: én velger for titler (korttitlene følger med når de
  følger den felles skriften) og én for brødtekst, og en «Felles»-rad for
  bakgrunnseffektene.
- **B:** skriftvelgeren per rolle og Google Fonts.
- **C:** skyggekontrollene i arbeidsflaten.
- **D:** koblingsknappene for effektene i arbeidsflaten og egenskapspanelet.
- **E:** `'edge-pill'` og logoens tittelrad (v29).
- **F:** at `progressIndicator` virker, og feltet i agentkontrakten.

## 6. Filer og eierskap

En tråd endrer filer utenfor sitt område bare etter avtale med eieren. Små,
nødvendige tilpasninger i lesere (for eksempel at et kall bytter navn) er
greit, men skal nevnes i PR-en.

| Område | Eier | Filer |
| --- | --- | --- |
| Temamodell, migrering, skjema | Grunnlaget / G | `domain/types.ts` (temadelen), `domain/schema.ts` (temadelen), `domain/migrations.ts`, `domain/presentation.ts` (`defaultTheme`), `domain/themeTemplate.ts`, `state/defaultTheme.ts` |
| Felles kontroller | Grunnlaget | `ui/components/controls/*` |
| Arbeidsflaten og fanene | A | `ui/editor/theme/**` (skall, faner, `ThemeGroup`), sletting av `ThemeModal.tsx` og `StatusBar.tsx` |
| Skrifter | B | `domain/fonts.ts` (katalog og Google Fonts), `render/fonts.ts`, `ui/editor/theme/groups/FontGroups.tsx` |
| Skygger | C | `domain/boxShadow.ts`, `ui/editor/theme/groups/ShadowGroup.tsx` |
| Bakgrunnseffekter | D | `domain/surfaceEffect.ts` (temadelen), `ui/editor/theme/groups/SurfaceEffectsGroup.tsx` |
| Tittelpiller og logo | E | `domain/geometry.ts`: `computeTitleRect`, `computeMainRect`, `titleLineRectIn`, `LogoReservation`; hele `domain/logo.ts`; `ui/editor/theme/groups/SlideTitleGroup.tsx`, `ui/editor/ThemeLogoSettings.tsx` |
| Fremdriftsindikator | F | `domain/geometry.ts`: bare `progressHeight`-linjene i `geometryForTheme`; `deckProgress`, sidevisningene, `referenceSlides`, fjerning av `includeReferencesInProgress`; `ui/editor/theme/groups/ProgressGroup.tsx` + én linje i `tabs/LayoutTab.tsx` |
| Agent-API | Grunnlaget / G | `agent/operations/theme.ts`, `agent/design.ts`, `docs/AGENT_PRESENTATION_DESIGN.md`; E og F legger til egne felt |

### Geometri mellom tittel, logo og fremdrift

- Hva tittelen, logoen og fremdriftsindikatoren tar av plass, regnes i
  `domain/geometry.ts`. Alle lesere (editor, presentasjon, begge PDF-veier,
  forhåndsvisninger og agentens målinger) bruker det samme resultatet.
- E eier tittel- og logodelen. F eier bare høyden fremdriftsindikatoren
  reserverer.
- Når indikatoren er av, reserverer den ingen høyde. Hovedområdet blir
  tilsvarende større.

## 7. Kontroll

- Enhetstester for migrering, arv og kontrakt:
  - `domain/themeV28.test.ts`;
  - `domain/surfaceEffect.test.ts`;
  - `ui/components/controls/rangeScale.test.ts`;
  - agent- og MCP-testene.
- G gjør visuelle kontroller i ekte nettleser:
  - stor skjerm, lavt/smalt vindu og mobil;
  - gamle dekk, maler og delte dekk;
  - presentasjonsmodus;
  - begge PDF-veiene.
