# Testplan: overganger og presentasjonstrinn

Arbeidstråd F. Regelen står i `IMPLEMENTATION_PLAN.md` § 24.1; denne filen
sier **hvordan** den kontrolleres: testpresentasjonen, hvilke tester som
dekker hvert akseptansekrav (§ 24.1 M), og hva som sjekkes for hånd i
nettleseren før arbeidet regnes som ferdig. Testkrokene er de i § 24.1 K.

## Testpresentasjonen

`e2e/stepsDeck.ts` bygger dekket med appens egne domenefunksjoner, så det
alltid følger gjeldende skjema. Det brukes av nettlesertestene (lokal og
offentlig visning, PDF, telefon). `expectedPositions` skriver ut hver
posisjon (side, trinn, hvert elements tilstand og effektive opasitet) for
hånd fra reglene i § 24.1 C, ikke fra domenefunksjonen, så testene prøver
både domenet og spilleren. `src/domain/stepsTestDeck.test.ts` kontrollerer
at domenet (`stepStateAt`, `resolveSlideTransition`, `duplicateSlide`,
innlasting) gir nøyaktig de samme forventningene, så et avvik fanges i
enhetstestene før det blir en feil i nettleseren.

| Side | Innhold | Overgang inn (forfra) |
| --- | --- | --- |
| 1 | Forside med animert mesh-gradient | – |
| 2 | Inndeling «Overganger» med `sectionTransition` fade ut – fade inn | fade ut – fade inn (inndelingen styrer seg selv) |
| 3 | Innholdsslide uten egen overgang | fade ut – fade inn (arvet fra inndelingen) |
| 4 | Innholdsslide med egen crossfade 800 ms | crossfade (slidenivå) |
| 5 | Innholdsslide med egen `none` | momentant |
| 6 | Inndeling «Presentasjonstrinn» med animert mesh, uten egen overgang | crossfade (presentasjonen) |
| 7 | Nøstet tre 2 × (1 + 2): to grupper, tre kort og et bilde. Trinn: avdekk venstre gruppe → avdekk bilde og kort samtidig → fremhev «Problem» → fremhev «Løsning» og skjul «Betydning» (to samtidige handlinger, fremhevingen erstattes) → opphev | crossfade |
| 8 | Tre gjennomsiktige kort med bakgrunnsuskarphet over mesh. Trinn: fremhev B (30 %) → fremhev A og C (50 %). Slutter med fremhevingen aktiv, så kopien under overgangen videre er nedtonet | crossfade |
| 9 | Eksplisitt utgangstilstand «synlig» på et kort som ellers ville vært skjult (første handling er en avdekking), momentan avdekking (0 ms) | crossfade |
| 10 | Videoslide (autoplay merket) | momentant (video) |
| 11 | Miniappslide | momentant (fra en videoside) |
| 12 | Innholdsslide med referanse | crossfade |
| 13 | Referanseside (avledet) | crossfade (arvet) |
| 14 | QR-side, bare i delt visning | crossfade (arvet) |

## Akseptansekravene og testene

| Krav (§ 24.1 M) | Automatisk kontroll |
| --- | --- |
| Fremover og bakover gir riktig tilstand og side, også ved raske trykk | `presentation-steps.spec.ts`: hele dekket fremover (piltast, mellomrom, PageDown, klikk) og bakover, hver posisjon sammenlignet med `expectedPositions`; 20+ trykk uten å vente, frem og tilbake om hverandre; Home, End og Escape midt i en animasjon. Enhetstester for `navigate` og `stepStateAt` (C) |
| Sonenes geometri er identisk i alle trinn | `presentation-steps.spec.ts`: rektanglene på side 7 i hvert trinn er like utgangstilstanden og editorens (±0,5 logisk piksel); et skjult kort tar plass, er `inert` og `aria-hidden` og treffes ikke av et klikk |
| Eldre presentasjoner oppfører seg som før | `presentation-steps.spec.ts`: et dekk uten de nye feltene blar momentant, `data-step-count="0"`, ingen `data-step-state`; hele `present.spec.ts` uendret. Migreringstest (A) |
| Lokal og offentlig visning er like | `presentation-steps-share-auth.spec.ts`: samme posisjoner og overganger fra et øyeblikksbilde laget med `buildSharedSnapshot` |
| PDF inneholder alt faglig innhold | `presentation-steps.spec.ts`: én PDF-side per side (ikke per trinn), og kortene og bildet som er skjult i utgangstilstanden, er tegnet i PDF-en |
| Duplisering, sletting, flytting, deling, konvertering, sandkasse, angre/gjør om | Enhetstester for `reconcileSlideSteps` og kommandoene (A); `presentation-steps.spec.ts`: en duplisert slide spiller samme sekvens, element for element (kopiens soner paret med originalens i lesefølge) |
| Den utgående siden står i trinnet den ble forlatt i | `presentation-steps.spec.ts`: under hver overgang, begge veier, har den utgående siden nøyaktig tilstanden og den effektive opasiteten per sone (regnet opp til kopien, uten overgangens egen toning) ved avreise, og de endrer seg ikke før overgangen er over (lest både ved hver endring i DOM-en og i hvert bilde). I tillegg fryses overgangen fra side 8 til 9 og tilbake på 10–90 % av varigheten, og kopien måles på hvert punkt, så også en endring som bare skjer i CSS fanges hver gang. Side 8 forlates fremover med aktiv fremheving, så en nedtonet tilstand prøves. Bakover forlates en side alltid i utgangstilstanden, og den har aldri nedtoning; der prøves skjult og synlig. Filmstripen viser aldri trinntilstand, verken i vanlig redigering eller under forhåndsvisningen i arbeidsflaten |
| Videoer og miniapper virker; aldri to aktive spillere | `presentation-steps.spec.ts`: momentant til og fra videosiden, høyst én spiller og én miniapp under alle skifter, den utgående siden er `inert`; en kjørende miniapp eier tastaturet. Hele `video*.spec.ts` og `interactive*.spec.ts` uendret |
| Redusert bevegelse | `presentation-steps.spec.ts`: med `prefers-reduced-motion` er hver posisjon riktig straks etter trykket, uten `data-animating` eller `data-transition` |
| Bakgrunnsuskarpheten bevares | `presentation-steps.spec.ts`: i hvert trinn på side 8 har ingen forfader til et filterlag opasitet, filter, maske eller blandingsmodus, og den effektive opasiteten er nøyaktig 1 eller nedtoningen (aldri ganget to ganger) |
| Mesh starter ikke på nytt | `presentation-steps.spec.ts`: samme mesh-lag (DOM-element) gjennom alle trinn på side 7, bildet hopper ikke og beveger seg videre |
| Desktop og mobil | `presentation-steps-compact.spec.ts` (telefon stående og liggende, smalt vindu med mus): knappene går gjennom trinnene, et trykk med finger viser kontrollene og blar ikke, sveip går til neste og forrige trinn, ingen sidelengs rulling. Arbeidsflaten på telefon prøves i Ds `steps-workspace.spec.ts` |
| REST, MCP og editoren gir samme resultat | Enhetstester i E: hver operasjon går gjennom de samme kommandoene, samme avvisninger, og `render_slide_preview` med `step` bruker `stepStateAt`. `src/agent/stepsTestDeck.test.ts`: testpresentasjonen bygget opp igjen bare med `set_transition` og `set_presentation_steps` lagres identisk, og `inspect_slide` med `step` gir nøyaktig `expectedPositions` og riktig kilde for overgangen |
| Forhåndsvisningen i editoren = presentasjonen | `presentation-steps.spec.ts`: på side 7–9 viser hver rad i arbeidsflaten «Presentasjonstrinn» nøyaktig de tilstandene og den effektive opasiteten som `expectedPositions` gir for det trinnet (`data-step-preview` = raden), sonene står der de står i vanlig redigering, og sammenfoldet er det ingen trinntilstand igjen |

Selve arbeidsflaten – valg av mål på sliden, legg til / dupliser / slett /
flytt, utgangstilstand, varighet og nedtoning som ett angresteg, «Spill av»
og telefon – prøves i Ds `steps-workspace.spec.ts`.

## Visuell kontroll i nettleseren

Når A–E er flettet, spilles testpresentasjonen i Chromium på 1600 × 1000 og
på telefon (412 × 892), lokalt og delt. Skjermbilder av hver overgangstype
midtveis, hvert trinn på side 7–9 og arbeidsflaten med forhåndsvisning legges
i prosjektmappen `presentasjonstrinn/` med en kort rapport. Det sees særlig
etter: lysglimt i fade ut – fade inn (testen måler også at intet midtbilde er
lysere enn sidene på hver side), at nedtonede kort med uskarphet fortsatt ser
riktige ut, og at forhåndsvisningen i editoren ikke kan forveksles med vanlig
redigering.

## Kontroll av hver PR (A–E)

Hver PR leses mot § 24.1, og testene over som hører til arbeidstråden kjøres
lokalt på PR-grenen. Avvik meldes til tråden som eier PR-en: hva som er galt,
konsekvensen og hva som må rettes.
