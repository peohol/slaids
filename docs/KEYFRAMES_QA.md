# Testplan: nøkkelbilder

Arbeidstråd H. Reglene står i `IMPLEMENTATION_PLAN.md` § 24.2. Denne filen sier
**hvordan** de kontrolleres: testdekkene, fasiten, hvilken test som dekker hvert
krav, hva som ses etter for hånd, og ytelsen før endringen. Testkrokene er de i
§ 24.2 N. Ved motstrid gjelder § 24.2.

| Leveranse | Innhold | Når |
| --- | --- | --- |
| **H1, denne planen** | Fasiten, testfordelingen og målingene av dagens nivå | Ferdig |
| **H1, testdekket** | `e2e/keyframesDeck.ts` med forventningene, og `src/domain/keyframesTestDeck.test.ts` som holder domenet mot dem | Ferdig |
| **Nettlesertestene** | Skrives mens B2, C1–C3, D1, E1 og F2 slås sammen, én fil per flate | Underveis |
| **Port før S** | Referansesekvensen bygget og spilt på `main` rett før S, med adressebryteren som S fjernet | Når alt over er slått sammen |
| **H2** | Hele listen i «Sluttkontroll» | Etter S |

## Hvem tester hva

Hver tråd tester sin egen del. H prøver det som går på tvers, og bruker en
fasit som ikke er hentet fra koden.

| Tråd | Trådens egne tester | H i tillegg |
| --- | --- | --- |
| A | Skjema, migrering, avstemming, grenser og kommandoer | Testdekket mot `slidePoseAt` og `resolvePose`; radene i «Strukturendringer» gjennom editoren |
| B | Kurver, `motionPlan` og tilstandsmaskinen | Tidslinjen til referansesekvensen i nettleseren |
| C | Hver effekt for seg, fit og bakgrunnsuskarphet | Målinger midt i bevegelsen, alle kortutforminger |
| D | Trefftesting, akselås og kontrollene | Sekvensen bygget gjennom flaten |
| E | Miniatyrer, operasjoner og piltaster | Mange slides og mange nøkkelbilder |
| F | Hurtigkommandoer og hurtiginnstillinger | Tre kort avdekket med tre valg og tre trykk |
| G | Operasjonene og forhåndsvisningen | Testdekket bygget bare med agentverktøyene blir likt dokumentet fra editoren |

## Testdekket

`e2e/keyframesDeck.ts` bygges med appens egne domenefunksjoner, og kan bygges i
alle tre kortutforminger (sammenhengende, fane, svevende). Slidetitlene er
piller som går ut til kanten. Forventningene (`EXPECTED_KEYFRAMES`) er skrevet
for hånd, aldri med `slidePoseAt`, `resolvePose` eller `motionPlan`: samlet
opasitet og forskyvning, om elementet er skjult, og justering, panel og skriving
for hvert element i hvert nøkkelbilde.

| Side | Innhold | Prøver |
| --- | --- | --- |
| 1 | Forside med animert mesh, tittel og undertittel, tre nøkkelbilder | Tittel og undertittel hver for seg; mesh uten omstart |
| 2 | Referansesekvensen, sju nøkkelbilder | § 24.2 O |
| 3 | Gruppe med to elementer: et kort med tittel og to delfelt, og et vanlig kort. Fem nøkkelbilder: ordinært, 0,5 på fire nivåer med ulik varighet, gruppen 0,5 over kortet 0,35, gruppen x 40 over kortet x 10, og gruppen x 40 over kortet forankret til venstre | Samlet opasitet og «Strukturendringer» |
| 4 | Tre gjennomsiktige kort med uskarphet, lysstyrke, skygge, gradient og mesh, i en delt gruppe | Effektene overlever nøkkelbildene |
| 5 | Slidetittel med pille, sju nøkkelbilder: venstre, midten, høyre, venstre, høyre, midten, venstre. Et kort med tittelpanelet nede og titteltekstens egen opasitet 1 i nøkkelbilde 3 | Alle seks justeringsskifter; teksten følger panelet |
| 6 | Skriving: lang tekst med linjebrudd, aksentformatering, `æøå`, sammensatte tegn og emojier | Skriving begge veier |
| 7 | Forankring til hver av de fire kantene, tall helt ut mot grensen, og et kort i en gruppe som selv er flyttet | Forskyvning |
| 8 | Automatisk serie med ventetid 0, 500 og 1000 ms og egen forsinkelse | Avspilling og tidtaker |
| 9 | Videosone som er skjult i første nøkkelbilde, og en som skjules mens den spiller | Video |
| 10 | Inndeling med nøkkelbilder på tittel og undertittel | Inndelinger |
| 11 | Innholdsslide uten nøkkelbilder | Samme DOM som før |

Side 12 er referanselisten, avledet av henvisningen på side 6. Gruppen på side 3
må ha to elementer: Med bare ett er gruppen og elementet samme objekt
(`sameAs`), og nivåene kan ikke prøves hver for seg.

Testdekket med eldre trinn (`e2e/stepsDeck.ts`) står ved siden av.
`expectedPositions` der er skrevet for hånd og blir fasiten for omregningen:
`hidden` gir 0, `dimmed` gir faktoren sin, `visible` og `focused` gir 1.

## Fasit

### Referansesekvensen (side 2)

Tallene er **egne verdier**. Tomt felt er den ordinære verdien.
Innholdspanelet er gjennomsiktig i sin ordinære utforming. «Innholdstekst» er
delfeltet (`#field:`), ikke innholdspanelet (`#body`), som er ordinært hele veien.

| Element | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Slidetittel | 0 %, x `left` | | | | | | |
| Slidetittelens tekst | uskrevet | uskrevet | | | | | |
| Bilde | 0 %, y −30 | 0 %, y −30 | 0 %, y −30 | | | | |
| Kort | 0 %, y −30 | 0 %, y −30 | 0 %, y −30 | 0 %, y −30 | | | |
| Tittelpanel | nede | nede | nede | nede | nede | | |
| Titteltekst | 0 % | 0 % | 0 % | 0 % | 0 % | 0 % | |
| Innholdstekst | 0 % | 0 % | 0 % | 0 % | 0 % | 0 % | |

| Overgang inn til | Start | Varighet | Kurve | Spor |
| --- | --- | --- | --- | --- |
| 2 | klikk | 300 ms | `ease-in-out` | tittel: opasitet og x |
| 3 | automatisk, 0 ms | 2000 ms | `ease-out` | titteltekst på sliden: skrevet |
| 4 | klikk | 300 ms | `ease-in-out` | bilde: opasitet og y |
| 5 | klikk | 300 ms | `ease-in-out` | kort: opasitet og y |
| 6 | klikk | 300 ms | `spring` | tittelpanel: panel |
| 7 | klikk | 300 ms | `ease-in-out` | titteltekst og innholdstekst: opasitet |

Det følger av dette:

- Fem trykk går fra nøkkelbilde 1 til 7, fordi 3 kommer av seg selv. Det sjette
  går til neste slide.
- Etter det første trykket går overgangen til 2 fra 0 til 300 ms og
  skrivingen fra 300 til 2300 ms. Så er spilleren i ro.
- Et trykk ved 150 ms fullfører 2, og skrivingen begynner da. Et trykk ved
  1000 ms fullfører 3. Ingen av dem går forbi.
- Forrige fra 3 spiller skrivingen baklengs på høyst 300 ms, og 2 blir stående.

Når bare y på bildet endres i nøkkelbilde 4, er dokumentet ellers uendret, felt
for felt.

### Samlet opasitet (side 3)

Egne verdier i nøkkelbilde 2: gruppen 0,5, kortet 0,5, innholdspanelet 0,8, delfelt 1 0,5.

| Tegnet del | Regnestykke | Samlet |
| --- | --- | --- |
| Tittelpanel og titteltekst | 0,5 × 0,5 | 0,25 |
| Innholdspanel | 0,5 × 0,5 × 0,8 | 0,2 |
| Delfelt 1 | 0,5 × 0,5 × 0,8 × 0,5 | 0,1 |
| Delfelt 2 | 0,5 × 0,5 × 0,8 | 0,2 |

Når gruppen går fra 1 til 0,5 på 400 ms og kortet fra 1 til 0,5 på 800 ms, begge
jevnt, er tittelpanelet

| Tid | Gruppe | Kort | Samlet |
| --- | --- | --- | --- |
| 200 ms | 0,75 | 0,875 | 0,656 |
| 400 ms | 0,5 | 0,75 | 0,375 |
| 800 ms | 0,5 | 0,5 | 0,25 |

En ramme rundt produktet ville gitt et annet tall ved 200 ms, så raden der
avslører en forenkling til én animasjon.

### Forskyvning

For rammen x 100, y 200, bredde 400, høyde 300:

| Forskyvning over elementet | Minste x | Største x | Minste y | Største y |
| --- | --- | --- | --- | --- |
| Ingen | −500 | 1500 | −500 | 700 |
| Gruppe flyttet x 200, y −50 | −700 | 1300 | −450 | 750 |

`left` og `right` er −500 og 1500 i første rad. Et kantforankret element skal ha
den tegnede rammen inntil slidekanten med høyst 0,5 px avvik, også etter at
sonen er gjort større, og ingen piksel av det skal synes på sliden.

### Kurver

Den samplede kurven holdes mot nettleseren: en animasjon med CSS-verdien settes
på 0, 10, …, 100 %, og fremdriften nettleseren melder, skal være lik med høyst
0,01 avvik. I tillegg:

- Alle kurver begynner i 0 og slutter i 1.
- `spring` går over 1 nøyaktig én gang, til mellom 1,05 og 1,15.
- Opasitet og skriving er aldri utenfor 0–1 og går aldri bakover, og
  tittelpanelet går aldri forbi endestillingen, også med `spring`.

### Skriving

Antall steg per tekst telles for hånd:

| Tekst | Steg |
| --- | --- |
| `Blåbær` | 6 |
| `é` skrevet som e og løs aksent | 1 |
| 👩‍👩‍👧 (familie, sammensatt) | 1 |
| 🇳🇴 (flagg) | 1 |
| 👍🏽 (med hudfarge) | 1 |
| Et bilde, et punktmerke eller en henvisning i teksten | 1 |

På side 6 har teksten i det midterste kortet 10 steg (6 + 1 + 1 + 1 + 1), og
teksten i det høyre 10: punktene `Én` og `To` med hvert sitt merke (3 + 3),
`Se` med en henvisning (3) og bildet (1).

## Målinger midt i bevegelsen

Tiden stoppes, så målingen ikke avhenger av hvor rask maskinen er: sidens klokke
settes på pause, og hver endelige animasjon stilles på 10, 50 og 90 % av
overgangen, som `frozenTransition` i `e2e/stepsPlayer.ts` gjør i dag. Med ulike
varigheter eller forsinkelser stilles animasjonene på samme **tidspunkt**, ikke
samme andel.

| Bevegelse | Måles |
| --- | --- |
| Tittelpille, alle seks skifter | Pillens og tekstens plass endrer seg i én retning; skriftstørrelse, linjebrytning og høyde er uendret; hjørnene mot kanten går jevnt mellom endene |
| Tittelpanel opp og ned, tre utforminger | Innholdspanelets ramme er uendret. Pikslene i innholdspanelet er de samme som med tittelpanelet tatt bort, i hvert punkt og også ved 25 og 75 % med `spring` |
| Justering av tittelpanel, tre utforminger | Panelets bredde og tekstens linjebrytning er uendret. Fyller panelet kortet, står det stille |
| Skriving | Antall synlige tegn øker i leserekkefølge og aldri midt i et tegn. Beholderen, linjene og DOM-en er uendret |
| Opasitet | Samlet verdi per tegnet del, målt i piksler mot en ensfarget bakgrunn og ikke bare fra stilene |
| Uskarphet, lysstyrke, skygge, gradient og mesh | Ingen forfader til filterlaget har opasitet, filter, beskjæring med `clip-path` eller maske; bakgrunnen er fortsatt uskarp i bildet |

## Akseptansekravene og testene

Filnavnene er forslag til de er skrevet. Skrevet av H til nå:
`keyframes-player.spec.ts`, der radene om hopp, soner, avspilling, foreldede
hendelser og redusert bevegelse er dekket, `keyframes-share-auth.spec.ts`,
og `keyframes-reference.spec.ts`, som bygger referansesekvensen i flaten.

| Krav (§ 24.2) | Kontroll |
| --- | --- |
| Hver tilstand kan leses alene (A, C) | `src/domain/keyframesTestDeck.test.ts`: hver side og hvert nøkkelbilde mot fasiten, i tilfeldig rekkefølge. Endring av ett nøkkelbilde lar de andre være like, felt for felt |
| Direkte hopp gir samme bilde som å spille seg dit (O) | `keyframes-player.spec.ts`: skjermbildet av hvert nøkkelbilde i referansesekvensen er likt etter avspilling, tilbakespoling og med redusert bevegelse, i alle tre kortutforminger. Høyst 12 av 255 i én fargekanal kan skille, for noen få piksler i en bokstav kan tegnes et hakk annerledes |
| Sonene er de samme i alle nøkkelbilder (O) | `keyframes-player.spec.ts`: soneboksene, uten forskyvningen, er like i hvert nøkkelbilde, og ingen elementer monteres på nytt. `keyframes-reference.spec.ts`: de er også de samme som uten nøkkelbilder, på scenen og i presentasjonen (høyst 0,5 px) |
| Skjult innhold (C) | `keyframes-player.spec.ts`: skjulte elementer kan ikke trykkes, få fokus eller leses opp, og det er måltilstanden som avgjør under en overgang |
| Avspillingstabellen (G) | `keyframes-player.spec.ts` med styrt klokke: hele testpresentasjonen, der ventetid og varighet (`EXPECTED_ENTRIES`) holdes på 5 ms nær, og `data-playback` og `data-held` leses etter hver hendelse |
| Ingen foreldede hendelser (G, O) | `keyframes-player.spec.ts`: rask blanding av neste og forrige, bytte av slide og Escape midt i en serie. Klokken spoles så 60 s, og ingenting endrer seg |
| Overgang mellom slides (G) | `keyframes-player.spec.ts`: ventetiden begynner når slideovergangen er ferdig; siden man forlater, står i nøkkelbildet den ble forlatt i |
| Redusert bevegelse (G) | `keyframes-player.spec.ts`: tilstanden er riktig straks, uten bevegelse, og en automatisk serie bruker samme samlede tid |
| Bevegelsen (F, H) | `keyframes-motion.spec.ts`: tabellen «Målinger midt i bevegelsen» |
| Video (H) | `keyframes-video.spec.ts`: en skjult video har ingen aktiv spiller, starter ikke og stopper når den skjules; aldri to aktive |
| Mesh (H) | `keyframes-motion.spec.ts`: samme lag i DOM-en gjennom alle nøkkelbilder, og den beveger seg videre |
| Sekvensen bygges i grensesnittet (O) | `keyframes-reference.spec.ts`: alle sju nøkkelbildene laget med mus og tastatur, og det lagrede dokumentet holdt mot fasiten |
| Avdekk tre kort (K) | `keyframes-shortcuts.spec.ts`: tre valg og tre trykk gir fire nøkkelbilder; antall trykk telles |
| Redigering og avspilling er like (J, O) | `keyframes-reference.spec.ts`: scenen, forhåndsvisningen og presentasjonen har tilstanden i fasiten (synlig, delvis synlig eller skjult) i hvert nøkkelbilde de stopper i |
| Tekst og soner kan ikke endres i flaten (J) | `keyframes-workspace.spec.ts`: skriving, drag og Delete på scenen endrer verken tekst eller soner |
| Et drag er ett angresteg (J) | `keyframes-workspace.spec.ts`: 60 pekerbevegelser gir én ny versjon og én lagring; Escape gir ingen |
| Filmstripen (J) | `keyframes-filmstrip.spec.ts`: utfolding, operasjoner, piltaster til neste slide, og at tallfelt og menyer beholder piltastene |
| Strukturendringer (D) | Tabellen under |
| Eldre presentasjoner (L) | `src/domain/keyframesTestDeck.test.ts`: trinndekket omregnet mot `expectedPositions`. `presentation-steps.spec.ts`: samme sluttbilder før og etter v33; med dekket migrert til v33 bekreftes det i S |
| Eldre faner (L) | A tester hver vei. H prøver to faner: en på gammel versjon får konflikt og overskriver ikke |
| Delt visning (I) | `keyframes-share-auth.spec.ts`: samme avspilling som lokalt. `src/domain/sharing.test.ts`: hurtiginnstillingene finnes ikke i øyeblikksbildet |
| PDF og vanlige miniatyrer (I) | `keyframes-player.spec.ts`: én side per slide i begge PDF-formatene med alt innhold, også det som er skjult eller utenfor i nøkkelbilde 1 |
| Telefon (O) | `keyframes-compact.spec.ts`: avspilling med knapper og sveip, stående og liggende; flaten er brukbar |
| REST, MCP og editoren er like (M) | `src/agent/keyframesTestDeck.test.ts`: testdekket bygget bare med agentverktøyene er lik originalen, og tilstandene er lik fasiten |
| Tilgjengelighet | `accessibility.spec.ts`: flaten og filmstripen med nøkkelbilder i lyst og mørkt utseende |

### Strukturendringer

Utgangspunktet er side 3 og 2. Hver rad prøves med handlingen, **angre** (alt er
som før, felt for felt) og **gjør om**, og til slutt lagring og ny innlasting.

| Handling | Forventet |
| --- | --- |
| Flytte et kort til en annen sone på sliden | Kortets tilstand følger med |
| Dele sonen til et kort med tilstand | Kortet beholder sin; den nye sonen er synlig i alle nøkkelbilder |
| Slette søskenet på side 3, så gruppen på 0,5 forsvinner over kortet på 0,35 (nøkkelbilde 3) | Kortet får 0,175. Bildet er likt før og etter |
| Som over, i nøkkelbilde 4 og 5 | Kortet får x 50; der det er forankret til kanten, beholder det kanten |
| Slette et kort, et delfelt, en bildetekst og slidetittelen | Tilstanden er borte, og ingen referanser står igjen |
| Gjøre et kort med tittel om til et uten | Kortets og delfeltets tilstand består. Delene som ikke finnes lenger, mister sin |
| Duplisere sliden | Samme sekvens; ingen id-er felles med originalen |
| Duplisere en sone på sliden | Kopien har originalens tilstand i hvert nøkkelbilde |
| Lime inn på en annen slide, og flytte via sandkassen | Synlig i alle nøkkelbilder |
| Parkere hele sliden i sandkassen og hente den tilbake | Alle nøkkelbilder er med |
| Endre sonestørrelse og tema | Tallene er uendret; kantforankrede elementer er fortsatt akkurat utenfor |
| Eksportere og importere presentasjonen | Samme nøkkelbilder og hurtiginnstillinger |

## Eldre presentasjoner med trinn

`e2e/stepsDeck.ts` har testpresentasjonen fra presentasjonstrinnenes tid.
`stored` er dokumentet slik det lå lagret i skjema v31, og `deck` er det samme
lest i dag. `expectedPositions` er skrevet for hånd fra reglene i
`IMPLEMENTATION_PLAN.md` § 24.1 C og er fasiten for omregningen.

| Side | Innhold | Overgang inn (forfra) |
| --- | --- | --- |
| 1 | Forside med animert mesh-gradient | – |
| 2–5 | Inndelingen «Overganger» og tre slides: arvet, egen og ingen overgang | fade ut – fade inn, fade ut – fade inn, crossfade 800 ms, momentant |
| 6 | Inndeling med animert mesh, uten egen overgang | crossfade (presentasjonen) |
| 7 | Nøstet tre 2 × (1 + 2) med to grupper: avdekking av gruppe, samtidige avdekkinger, fremheving som erstattes, skjuling og oppheving | crossfade |
| 8 | Tre gjennomsiktige kort med bakgrunnsuskarphet over mesh, slutter nedtonet | crossfade |
| 9 | Eksplisitt utgangstilstand «synlig» og en momentan avdekking | crossfade |
| 10–11 | Video med automatisk start, og miniapp | momentant |
| 12–13 | Innholdsslide med referanse, og referansesiden | crossfade |
| 14 | QR-side, bare i delt visning | crossfade (arvet) |

| Test | Hva den holder mot fasiten |
| --- | --- |
| `src/domain/keyframesTestDeck.test.ts`, `src/domain/transitionsTestDeck.test.ts` | Tilstandene og overgangene domenet gir etter innlasting |
| `src/agent/transitionsTestDeck.test.ts` | Overgangene satt med agentverktøyet |
| `presentation-steps.spec.ts` | Avspilling begge veier, geometri, uskarphet, mesh, overganger midt i bevegelsen (også siden som forlates), video, miniapp, redusert bevegelse, duplisering og PDF |
| `presentation-steps-share-auth.spec.ts` | Et delt øyeblikksbilde publisert før v33 |
| `presentation-steps-compact.spec.ts` | Knapper, trykk og sveip på telefon |
| `keyframes-dimming.spec.ts` | Hver tegnet del får nedtoningen nøyaktig én gang |

## Ytelse

Målingene ligger i `e2e/ytelse/` og kjøres for seg, aldri i CI:

```
npx playwright test -c e2e/ytelse
```

Dekket har 60 sider, og side 30 har 30 tilstander. Det er et v31-dokument med
trinn (`perfDeck.v31.json`), så begge versjonene måles på det samme. Fem runder,
hver i en ny nettleserkontekst. **Tegninger** er slider React tegner på nytt per
handling, talt i det ferdige bygget uten endringer i appen. De var like i alle
rundene, utenom når dekket eller arbeidsflaten åpnes, der React noen ganger slår
sammen en oppdatering. **Tidene** gjelder bare maskinen de er målt på. H2 måler
derfor både versjonen før (`3a901df`) og etter på samme maskin, i samme økt.
`3a901df` er eldre enn målingen: `e2e/ytelse/`, `e2e/deckArchive.ts` og
`e2e/deckParts.ts` kopieres dit først.

### Dagens nivå

Målt 22.12.2026 på `3a901df`, Chromium 159 uten skjerm, fire kjerner (Xeon 2,1 GHz). Median av fem runder, tid med laveste og høyeste runde i parentes.

| Handling | Arbeid på hovedtråden | Tegninger i filmstripen | Tegninger ellers |
| --- | --- | --- | --- |
| Åpne dekket i editoren | 612 ms (464–657) | 180 | 5 |
| Bytte slide i editoren | 549 ms (529–571) | 120 | 5 |
| Skrive ett tegn | 108 ms (96,2–119) | 60 | 1 |
| Dra en sonekant, per bevegelse | 13,1 ms (11,9–14,4) | 0 | 1 |
| Åpne arbeidsflaten | 433 ms (417–505) | 360 | 7 |
| Velge neste tilstand i arbeidsflaten | 55,2 ms (44,5–63,8) | 0 | 1 |
| Starte presentasjonen | 70,7 ms (61,5–83,3) | 0 | 3 |
| Bla til neste slide | 63,4 ms (60,8–66,9) | 0 | 2 |
| Bla til neste tilstand, med animasjon | 45 ms (33,3–47,9) | 0 | 2 |

### Krav etter endringen

| Krav | Grense |
| --- | --- |
| Dra et element i nøkkelbildeflaten, per pekerbevegelse | 0 tegninger av slider og 0 dokumentversjoner |
| Animasjonen mellom to nøkkelbilder | Like mange tegninger ved 300 ms og 3000 ms, og ikke flere enn i dag (2) |
| En slide uten nøkkelbilder, alle radene over | Ikke flere tegninger enn i tabellen. Median tid innenfor spredningen fra før-målingen, ellers høyst 10 % over |
| Utfoldet slide med 30 nøkkelbilder i et dekk med 60 sider | Bare miniatyrene i og nær synsfeltet er tegnet |
| Endre ett nøkkelbilde | Mål, ikke krav i § 24.2: bare miniatyren til det nøkkelbildet tegnes på nytt |
| Skrive ett tegn eller bytte slide med flaten lukket | Som før |

**Funn i dagens løsning:** Filmstripen tegner alle miniatyrene på nytt for hvert
tegn som skrives, og to ganger når man bytter slide. Med 60 sider er det 60
tegninger per tastetrykk. Det er ikke en følge av nøkkelbildene, men opptil 60
innrykkede miniatyrer i tillegg gjør det merkbart dyrere. E1 bør derfor sørge for
at miniatyrer som ikke er endret, ikke tegnes på nytt.

**Rettet i E1.** Målt i ett dekk med 60 sider og én runde: å skrive ett tegn
tegner 1 miniatyr (før 60), å bytte slide 2 (120), å åpne dekket 23 (180) og å
åpne arbeidsflaten 0 (360).

H legger til målinger for dra av element, utfolding og endring av ett
nøkkelbilde når flaten finnes.

## Kontroll for hånd

Gjøres i Chromium på 1600 × 1000 og på telefon (412 × 892) før S og i H2.
Bilder og en kort rapport legges i prosjektmappen `nokkelbilder/`.

- Referansesekvensen i full fart i alle tre kortutforminger, på lys og mørk
  bakgrunn: ingen hopp, blink eller striper langs slidekanten.
- Lange tekster som skrives, med rask start og rolig slutt.
- Tittelpillen fra kant til midten og tilbake: én sammenhengende bevegelse.
- Tittelpanelet gjennom et tydelig gjennomsiktig innholdspanel med uskarphet.
- Førstegangsbruk uten forkunnskap: avdekk tre kort, og endre så y i
  nøkkelbilde 4 uten at noe annet endrer seg.
- Nettbrett og fysisk fjernkontroll kan ikke prøves her. Fjernkontrollen
  sender de samme tastene som testene bruker.

## Kontroll av hver PR

H leser hver PR fra A–G mot sin del av § 24.2 og kjører testene over som hører
til den. Avvik meldes til tråden som eier PR-en, med hva som er galt,
konsekvensen og hva som må rettes. Kontrollen erstatter ikke den uavhengige
kontrollen etter `REVIEW.md`.

## Port før S

S slås ikke sammen før H har bekreftet dette i PR-en til S:

1. Referansesekvensen er bygget gjennom flaten og lik fasiten.
2. Den spilles riktig i flaten, i forhåndsvisningen, i presentasjonsmodus og delt.
3. Bare y i nøkkelbilde 4 er endret, og alt annet er uendret.
4. Trinndekket omregnet med `stepsToKeyframes` har samme sluttbilder som før.

Punkt 1–3 dekkes av `keyframes-reference.spec.ts` og `keyframes-share-auth.spec.ts`.
Punkt 4 dekkes av `presentation-steps*.spec.ts`, og med dekket migrert til v33
bekreftes det i S.

## Sluttkontroll (H2)

1. Hele enhetstest- og nettlesersuiten på `main` etter S.
2. Alle tabellene i denne filen, med avvik ført her.
3. Ytelsen før og etter på samme maskin.
4. Kontrollen for hånd, med rapport.
5. Søk etter rester av trinnsystemet: `presentationSteps` utenom migreringen,
   `data-step-state`, `?nokkelbilder` og tekst som sier «presentasjonstrinn».
6. Verktøylisten for agenter er slik § 24.2 M sier, og sluttrapporten sier om
   Slaids Dev i ChatGPT må oppdateres.
