# Testplan: overganger og presentasjonstrinn

Arbeidstråd F i prosjektet «Overganger og presentasjonstrinn». Den normative
regelen står i `IMPLEMENTATION_PLAN.md` (paragrafen om overganger og
presentasjonstrinn); denne filen sier bare **hvordan** regelen kontrolleres:
hvilke tester som finnes, hva testpresentasjonen inneholder, og hva som sjekkes
for hånd i nettleseren før arbeidet regnes som ferdig.

Planen følger akseptansekriteriene i oppdraget punkt for punkt. Der en kontroll
er en automatisk test, står filen; der den er en visuell kontroll, står hva som
skal sees på og hvor skjermbildene legges.

## Testpresentasjonen

`e2e/stepsDeck.ts` bygger dekket med de samme domenefunksjonene som appen
(ingen håndskrevet JSON), slik at det alltid følger gjeldende skjema. Det samme
dekket brukes av nettlesertestene (lokal og offentlig visning, PDF), og
`scripts/steps-demo-archive.mjs` skriver det ut som en sikkerhetskopi som kan
importeres i biblioteket for visuell kontroll.

| Side | Innhold | Hva den viser |
| --- | --- | --- |
| 1 | Forside med animert mesh-gradient | Utgangspunkt; overgangen ut av forsiden |
| 2 | Inndeling «Overganger», overstyrt til *crossfade* | Arv fra inndelingen |
| 3 | Innholdsslide uten egen innstilling | Arver crossfade fra inndelingen |
| 4 | Innholdsslide overstyrt til *fade ut – fade inn* 400 ms | Overstyring på slidenivå |
| 5 | Innholdsslide overstyrt til *ingen* | Momentant skifte midt i en arvet sone |
| 6 | Inndeling «Trinn» med animert mesh-bakgrunn | Mesh som ikke skal starte på nytt ved trinnskifte |
| 7 | Nøstet sonetre (2 × (1 + 2)) med kort og bilde; trinn: avdekk venstre gruppe → avdekk to kort samtidig → fremhev ett → fremhev et annet (erstatter) → opphev → skjul ett | Alle fire handlingene, samtidige handlinger, grupper, erstattet fremheving |
| 8 | Gjennomsiktige kort med bakgrunnsuskarphet over animert mesh; trinn: fremhev kort med backdrop-effekt, nedtoning 30 % | Fremheving uten at effektene brytes |
| 9 | Kort som er synlig i utgangstilstanden selv om første handling er avdekking (eksplisitt overstyring), og momentan varighet | Overstyring av utgangstilstand; varighet 0 |
| 10 | Videoslide (autoplay merket) | Ingen doble spillere; momentan overgang der animert ikke er forsvarlig |
| 11 | Miniappslide | Miniappens kontroll over navigasjonen beholdes |
| 12 | Innholdsslide med referanse | Avledet referanseside etter de skrevne |
| – | Referanseside (avledet) og QR-side ved deling | Ingen redigerbare trinn; overgang og navigasjon som før |

## Akseptansekriterier og kontroller

### 1. Fremover- og bakovernavigasjon gir riktig tilstand

- **Enhet (C):** tilstanden for trinn *k* beregnet direkte er lik tilstanden
  man får ved å gå fremover fra 0 til *k* og bakover fra siste trinn til *k*,
  for alle *k* og for genererte trinnlister (tilfeldige, med fast frø).
- **Enhet (C):** navigasjonsreduksjonen: neste/forrige over trinn og sider,
  Home/End, direkte navigasjon, sidebytte bakover lander i siste trinn.
- **E2E `presentation-steps.spec.ts`:** testpresentasjonen spilt gjennom med
  piltaster, mellomrom, PageUp/PageDown, museklikk og knappene; etter hvert
  trykk sammenlignes `data-page`/`data-step` og hvert elements
  `data-step-state` med domenefunksjonen kjørt i testen på det samme dekket.
- **E2E:** raske gjentatte trykk (20 × høyre uten å vente, så 20 × venstre)
  lander på riktig side og trinn, og ingen animasjon står igjen (attributtet for
  pågående animasjon forsvinner).
- **E2E:** Home, End og Escape midt i en animasjon.

### 2. Sonenes geometri er identisk gjennom alle trinn

- **Enhet (A/C):** trinn og tilstand tas ikke inn i `geometry.ts`; geometrien for
  sliden er den samme funksjonen av sliden uansett trinn.
- **E2E:** for hvert trinn på side 7 og 8 måles alle `.slide-zone`-bokser og
  tekstens målte forminskning; de skal være identiske med utgangstilstanden og
  med editoren (toleranse 0,5 logisk piksel).
- **E2E:** et skjult kort har `visibility`/opasitet slik at det ikke kan klikkes
  eller fokuseres (ingen treff ved `elementFromPoint`, ikke i tabulatorrekkefølgen),
  men har fortsatt sin boks.

### 3. Eldre presentasjoner oppfører seg som før

- **Enhet (A):** migreringen fra forrige skjemaversjon gir «ingen overgang» og
  ingen trinn; et dekk uten de nye feltene valideres og tegnes uendret.
- **E2E:** hele den eksisterende `present.spec.ts` består uendret; et importert
  dekk fra forrige skjemaversjon har momentane skift (ingen side nr. 2 i DOM
  under et skifte) og `data-step-count="0"` på hver side.

### 4. Offentlig og lokal presentasjonsmodus fungerer likt

- **E2E `presentation-steps-share-auth.spec.ts`** (kjører i Supabase-prosjektet,
  som `video-share-auth.spec.ts`): testpresentasjonen publiseres som snapshot
  med `buildSharedSnapshot` og spilles gjennom; rekkefølgen av (side, trinn,
  elementtilstand) er nøyaktig den samme som i lokal visning.
- **Enhet:** delingssnapshotet beholder overganger og trinn (de er en del av
  det publiserbare innholdet), og rensingen fjerner ingenting av dem.

### 5. PDF-eksporten inneholder alt faglig innhold

- **E2E (utvidelse av `pdf-export.spec.ts`-mønsteret):** PDF av
  testpresentasjonen har én side per side (ikke per trinn), og teksten i hvert
  kort som er skjult i utgangstilstanden finnes i PDF-en (søkbar tekst) og er
  synlig i bilde-PDF-en.
- **Enhet:** statisk tegning (`isStatic`, miniatyrer, `render/document`) tar
  ikke trinntilstanden inn: et kort skjult i utgangstilstanden har ingen
  `data-step-state` eller opasitet der.

### 6. Duplisering og redigering av slides bevarer gyldige referanser

- **Enhet (A):** for hver kommando som endrer sonetreet (slette, flytte, dele,
  konvertere innhold, til/fra sandkassen, duplisere slide, duplisere sone):
  etter kommandoen refererer hvert trinn bare til elementer som finnes på
  sliden, og regelen for ugyldige referanser er deterministisk (samme inndata gir
  samme resultat). Duplisert slide har trinn som peker på de nye id-ene, og
  originalen er uendret.
- **Enhet (A/E):** den samme kommandoen gjennom Agent Core gir det samme
  dokumentet som gjennom editoren.
- **E2E:** dupliser side 7 i filmstripen; presenter kopien; samme sekvens.
  Slett et kort som er mål for et trinn; trinnlisten viser regelen (f.eks.
  trinnet uten mål merket eller fjernet); angre gir alt tilbake.

### 7. Videoer og miniapper fungerer fortsatt

- **E2E:** hele `video.spec.ts`, `video-share-auth.spec.ts` og
  `interactive*.spec.ts` består uendret.
- **E2E:** overgang inn til og ut av videosiden (autoplay) med crossfade satt
  i arv: aldri mer enn én `video-player-frame` i DOM, og spilleren rives ned
  ved sidebytte som før.
- **E2E:** mens en miniapp kjører, gjør piltaster og klikk ingenting med trinn
  eller sider; etter «Avslutt miniapp» virker navigasjonen igjen.

### 8. Desktop- og mobilgrensesnittene er tilfredsstillende

- **E2E `presentation-steps-compact.spec.ts`** (kjører i telefon stående,
  liggende og smalt vindu med mus): arbeidsflaten «Presentasjonstrinn» kan
  åpnes, et trinn legges til med mål valgt på sliden, og forhåndsvisningen
  merkes tydelig; ingen sidelengs rulling; trykkmål ≥ 44 px.
- **E2E (telefon):** i presentasjonsmodus viser et vanlig trykk fortsatt
  kontrollene (ikke neste trinn); sveip og «Neste» går til neste trinn.
- **Visuell kontroll:** skjermbilder av arbeidsflaten og forhåndsvisningen på
  desktop og telefon, lyst og mørkt utseende.

### 9. Redusert bevegelse fungerer korrekt

- **E2E:** med `reducedMotion: 'reduce'` skjer hvert trinn og hvert sideskifte
  uten mellomtilstand (attributtet for animasjon settes aldri, og beregnet
  `transition-duration`/animasjon er 0), mens antall trinn og rekkefølgen er
  den samme.

### 10. REST/MCP og editoren bruker samme domeneregler

- **Enhet (E):** hver agentoperasjon for overganger og trinn kaller de samme
  kommandoene som editoren; feil og avvisninger har samme koder.
- **Enhet (E):** verktøyskjemaet genereres fra Agent Core og inneholder de nye
  operasjonene (tester i `src/server/mcp`).
- **Enhet (E):** statisk forhåndsvisning av et bestemt trinn, hvis den bygges,
  bruker den samme tilstandsfunksjonen som spilleren.

## Kontroller som går på tvers

- **Mesh-gradienter starter ikke på nytt:** under trinnskifte på side 6–8 er
  mesh-lerretet det samme DOM-elementet (merket i testen), og de synlige
  pikslene fortsetter å endre seg (`e2e/meshMotion.ts`).
- **Bakgrunnsuskarphet:** `card-surface-effects.spec.ts`-regelen (ingen
  forfader til et kort har opasitet, filter eller maske) gjelder også i hvert
  trinn; nedtoningen ligger på elementets eget lag.
- **Ingen multiplisert nedtoning:** i en fremheving der målet er et kort inni en
  nedtonet gruppe, er hvert synlig kort sin effektive opasitet nøyaktig enten
  1 eller nedtoningsgraden (produktet av opasitet opp gjennom treet).
- **Angre/gjør om og persistens:** hvert trinnredigeringsgrep er ett angresteg;
  trinnene står etter omlasting.

## Visuell kontroll i nettleseren

Etter at A–E er flettet: testpresentasjonen importeres og spilles gjennom i
Chromium på 1600 × 1000 og på telefon (412 × 892), lokalt og i delt visning.
Skjermbilder av hver overgangstype midtveis, hvert trinn på side 7–9, og
arbeidsflaten med forhåndsvisning legges i prosjektmappen
`presentasjonstrinn/` med en kort rapport. Det kontrolleres særlig at
fade ut – fade inn ikke gir lysglimt (mellombildet har presentasjonsflatens
nøytrale bakgrunn), at nedtonede kort med uskarphet fortsatt ser riktige ut,
og at forhåndsvisningen i editoren ikke kan forveksles med vanlig redigering.

## Kontroll av hver PR (A–E)

For hver PR leses diffen mot kontrakten, og testene over som hører til
arbeidstråden kjøres lokalt på PR-grenen. Avvik meldes til tråden som eier PR-en
med hva som er galt, konsekvensen og hva som må rettes.
