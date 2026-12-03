# Gjennomsiktige og uskarpe kort – utprøving (§ 14.3, etappe 1)

Utført 3. desember 2026 av Claude Code. Etappe 1 er en teknisk utprøving:
den legger til felles bakgrunnslag i slidetegneren, men ingen innstilling i
temaet, editoren eller lagret dokument. I appen er alt som før; effektene kan
bare slås på fra prøvesiden.

## Kort fortalt

- **Løsningen virker med nettleserens egen uskarphet** (`backdrop-filter`) for
  alle tre korttittelstiler, uavhengig av sonedybde, og tekst og bilder er
  skarpe og heldekkende. Ingen egen gradientmotor eller ny animator trengs.
- **Gjennomsiktighet alene koster ingenting** målbart, heller ikke med 48 kort
  over animert mesh.
- **Uskarphet koster** når bakgrunnen er animert: med programvaretegning falt
  bildefrekvensen fra ~25–28 til 11–18 bilder/s ved 4–24 kort, og til 7–13
  ved 48 kort. Over en statisk bakgrunn kostet den ingenting (60 bilder/s).
- **Uskarpheten synes lite i Slaids.** Bak et kort ligger bare slidens
  bakgrunn (ensfarget, gradient eller mesh). Over en mesh endrer 40 px
  uskarphet kortflaten med i snitt rundt 1 av 255 nivåer; den synes bare over
  skarpe overganger. Over ensfarget bakgrunn er den helt usynlig.
- **PDF fra serveren beholder uskarpheten** (gjenbruk av
  `flattenBackdropFilters`), og teksten forblir tekst. «Bilde-PDF» beholder
  opasiteten, men mister uskarpheten. Det er et akseptabelt, dokumentert avvik.
- **Anbefalt øvre grense: 24 px** (se under). Anbefalte kvalitetstiltak for
  etappe 2: hopp over filteret der det ikke synes (ensfarget bakgrunn) og i
  miniatyrene.
- **Ikke målt:** ekte Safari, ekte Firefox og ekte mobil-GPU. Prøvesiden ligger
  ute for test på egne enheter: <https://slaids-kort-effekter.vercel.app/>.

## Hva som er bygget

Én felles bakgrunnsfunksjon, `surfaceBackground` i
`src/ui/slide/surfaceLayers.tsx`, brukes av `ZoneContentFrame` for kort uten
tittel, tittelplaten og brødtekstflaten i kort med tittel. Domenemodellen og
grensene ligger i `src/domain/surfaceEffect.ts`.

- **Heldekkende flate** (opasitet 1): tegnes nøyaktig som før, med fyllet som
  flatens egen bakgrunn. Ingen nye elementer og ingen filterressurser.
- **Gjennomsiktig flate:** to lag bak innholdet, som flatens egne første barn:
  nederst et filterlag (`backdrop-filter: blur(...)`, bare når uskarpheten er
  over 0), over det fyllet (`fillCss`) med flatens dekkevne (bare når den er
  over 0). Innholdet ligger over begge og påvirkes ikke.
- **Ingen forfader får filter, opasitet eller maske.** Sonene tegnes allerede
  som søsken (`collectLeaves`), så hvert kort ser slidens bakgrunn direkte
  uansett dybde. Dette sjekkes av en nettlesertest
  (`e2e/card-surface-effects.spec.ts`) i editoren, filmstripen,
  temaforhåndsvisningen og presentasjonsmodus. Den fant ingen slike forfedre.
- **Forminskede soner** (`ZoneFitBox`): uskarpheten deles på sonens skala
  (`--slaids-zone-scale`), så radiusen er i slidens koordinater.
- **Fanestilen:** en fane slutter ved brødtekstens overkant i stedet for å gå
  én hjørneradius ned bak den, når fanen eller brødteksten er gjennomsiktig.
  - Det gjelder også en heldekkende fane over gjennomsiktig brødtekst. Den
    tegnes da med et fullt fyllag og uten filter, ellers ville fanens farge
    synes gjennom brødteksten.
  - Lagene gikk i utprøvingen likevel ned i de små kilene utenfor
    brødtekstens avrundede hjørner (CSS-maske), så silhuetten var den samme.
    *Senere endret:* fanen holder nå minst én hjørneradius fra brødtekstens
    kanter og står aldri inn over hjørnene (§ 13.3). Kilene og masken er
    derfor fjernet; lagene dekker bare fanens egen boks.
  - Fanens skygge faller da på sliden under brødteksten, som den ville gjort
    bak et gjennomsiktig kort.
  - Bildet i et bildekort er alltid heldekkende, så fanen over det er som før.
- **Server-PDF:** `flattenBackdropFilters` i `src/render/chromium.ts` er
  utvidet til de nye lagene. Hvert filterlag tegnes inn som et bilde av den
  uskarpe bakgrunnen; resten av siden forblir vektor og tekst.
- **Tilstanden i etappe 1:** effektene sendes inn gjennom
  `SlideRenderContext.surfaceEffects`, som bare prøvesiden setter. Etappe 2
  erstatter den med tema og overstyring per kort.

## Prøvesiden

`prototypes/card-effects` er en egen liten app som tegner sliden med Slaids'
egen slidetegner. Den ligger ute på
<https://slaids-kort-effekter.vercel.app/> og er ikke koblet til appen eller
databasen.

Den har bakgrunnene stripemønster, statisk mesh, animert mesh og ensfarget
(oransje, en annen farge enn titlene, så en fane som synes gjennom, avsløres).
Den har alle tre kortstiler, 1–64 kort i rutenett eller dyp kjede, og blanding
av kort med og uten tittel og bildekort. Den har alle justeringer, lang tekst
(forminsking) og animerte kortfyll. Glidebrytere og tallfelt styrer opasitet og
uskarphet, og en teller viser bilder per sekund.

Målingene gjentas med `npm run measure` (Chromium, WebKit og Firefox via
Playwright) og PDF-delen med `vitest.trial.config.ts`. Begge kjøres bare for
hånd og aldri av `npm test`.

## Resultater

Målt med Playwright 1.62: Chromium 158, WebKit 26.5 og Firefox 153 på Linux,
uten skjermkort (programvaretegning). Slide 1600 × 900.
Synligheten og ytelsen ble målt på nytt etter kodegjennomgangen. Nå telles
bare kortflatene, og de animerte kortfyllene har en riktig referanse. De andre
tallene er fra første kjøring.

### Nettleserstøtte

| | Chromium | WebKit (Linux) | Firefox (Linux) |
|---|---|---|---|
| Tegner `backdrop-filter` | ja | nei | nei |
| Henter piksler utenfor flaten | nei | – | – |
| Forfedre som skjuler bakgrunnen | ingen | ingen | ingen |
| Fanemasken (kilene) | riktig | riktig | riktig |
| Uskarphet ganges opp i forminsket sone | ja (20 → 23,44 px ved skala 0,853) | ja | ja |

WebKit og Firefox i Playwright på Linux tegner ikke `backdrop-filter` i det
hele tatt. Der viser kortene derfor reservevisningen: fyllet med riktig
opasitet uten uskarphet. Planen krever nettopp det. Ekte Safari og Firefox på
Mac og Windows støtter egenskapen, men er ikke målt her.

**Uskarphet under en transform.** Sliden skaleres på skjermen med en
transform. Et kontrollmønster i halv størrelse med dobbel radius ble
piksel for piksel identisk med originalen fram til en smal mørk skjøt (~20 px)
midt i den transformerte flaten. Til høyre for skjøten er mønsteret likt, men
forskjøvet et par piksler (avvik opptil 19 nivåer). Radiusen følger altså
transformen. Skjøten og forskyvningen ser ut som en flisskjøt i Chromiums
programvaretegning:
- Medianavviket er 3 nivåer, største avvik 91, og 45 % av pikslene avviker mer
  enn 8 nivåer.
- Skjøten ble ikke sett i skjermbilder av Slaids-sliden (bilde 1–6).
- Den bør likevel ses etter på en maskin med ekte skjermkort.

### Riktig tegning

- **Likhet med i dag:** ved opasitet 0,999 (lagene på, men så å si
  heldekkende) mot heldekkende, for alle stiler og justeringer:
  - Høyst 350 (Chromium), 472 (WebKit) og 242 (Firefox) av 1,44 millioner
    piksler avviker mer enn 16 nivåer.
  - Alle avvikene ligger i kantutjevningen langs avrundede hjørner.
  - Fanen har flest, fordi skyggen nå faller under brødteksten.
- **Ingen stripe under fanen:** fargen under fanen ble sammenlignet med fargen
  ved siden av, under gjennomsiktig brødtekst (0 og 0,5) på ensfarget bakgrunn.
  Tittelen var gjennomsiktig eller heldekkende.
  - Avviket var 7–14 nivåer i Chromium og 10–22 i WebKit og Firefox. Det er
    fanens skygge, ikke dobbelt fyll eller dobbelt filter.
  - Med en heldekkende fane som går ned bak brødteksten, slik den gjorde før
    rettingen, er avviket 70–77.
  - Nettlesertesten `e2e/card-surface-lab.spec.ts` (@pr) prøver dette på
    prøvesiden ved skala 0,73. Den dekker:
    - alle justeringer
    - kort og fullbredde tittel
    - brødtekst 0 og 0,5 med og uten uskarphet
  - Testen viser også at fanens kant, topp, tittelens plass og silhuett er de
    samme som før. Den feiler uten rettingen.
- **Tekst og bilder:** skarpe og heldekkende i alle tilfeller (bilde 1–6).
  Uskarphet og opasitet ligger bare i lagene bak innholdet.

### Hvor mye uskarpheten synes

Gjennomsnittlig og største avvik mot 0 px, med helt gjennomsiktig fyll og
teksten skjult. Bare pikslene innenfor kortene telles (fire kort, 2 px inn fra
kanten, ~0,9 millioner piksler):

| Bakgrunn | 8 px | 16 px | 24 px | 40 px | 24 mot 40 px (størst) |
|---|---|---|---|---|---|
| Mesh | 0,6 / 13 | 0,6 / 11 | 0,7 / 12 | 1,2 / 13 | 5 |
| Stripemønster | 54 / 198 | 57 / 204 | 58 / 203 | 59 / 202 | 21 |

Over en mesh er uskarpheten nesten usynlig. Fra 24 til 40 px endres nesten
ingenting. Den synes bare der bakgrunnen har skarpe overganger, som i en
gradient med harde fargestopp. Stripemønsteret er bare et kontrollmønster for
å avsløre feil og er ikke en bakgrunn Slaids har.

### Ytelse

Bilder per sekund i Chromium uten skjermkort (alt tegnes av prosessoren), med
animert mesh som bakgrunn. Et ekte skjermkort er langt raskere; tallene viser
forholdet mellom tilfellene, ikke det en bruker vil se.

| Kort | Heldekkende | Gjennomsiktig | Uskarp 8 px | 16 px | 40 px |
|---|---|---|---|---|---|
| 4 | 28,1 | 26,6 | 15,1 | 15,3 | 14,0 |
| 12 | 26,9 | 27,0 | 18,3 | 16,9 | 12,5 |
| 24 | 24,6 | 27,8 | 18,3 | 15,4 | 10,9 |
| 48 | 24,3 | 27,1 | 12,8 | 11,6 | 6,8 |

Variasjonen mellom heldekkende og gjennomsiktig (24–28) er støy mellom
kjøringene, ikke en forskjell.

- **Animerte kortfyll** (12 kort, samme animator og WebGL-kontekst som
  bakgrunnen):
  - Heldekkende: 21,1 bilder/s.
  - Gjennomsiktig (0,6) uten uskarphet: 19,9.
  - Samme dekkevne med 16 px uskarphet: 13,3.
  - Alle tre har 12 animerte fyll. Det animerte fyllet virker også på
    heldekkende kort; et usynlig fyll (0 %) animeres ikke.
  - Uskarpheten alene koster altså ~6,6 bilder/s (en tredjedel) med samme fyll
    og dekkevne.
- **Statisk bakgrunn** (24 kort): 60 bilder/s både med og uten uskarphet, og
  0,05–0,06 prosessorkjerner. Uskarpheten beregnes bare når bakgrunnen endres.
- **Prosessor og minne:**
  - Prosessorbruken var 1,3–1,35 kjerner heldekkende og 1,25–1,8 med
    uskarphet. Den synker ved 40 px fordi færre bilder blir tegnet.
  - Minnet var ~940–955 MB heldekkende og opptil ~985 MB med 64 filterlag
    (+4 %).
- **Telefon (emulert, 4× tregere prosessor):** 21–24 bilder/s i alle tilfeller.
  - Emuleringen bremser ikke komposisjonen, så den skiller ikke tilfellene.
  - Ekte telefon må prøves.

### PDF

| Tilfelle | Filterlag | Innbrenning | PDF | Tekst | Avvik PDF mot skjerm | Avvik Bilde-PDF mot skjerm |
|---|---|---|---|---|---|---|
| Fane, stripemønster | 8 | 0,9 s | 551 kB | tekst | 2,6 | 6,7 |
| Sammenhengende, mesh | 11 | 1,1 s | 2,0 MB | tekst | 2,8 | 0,9 |
| Flytende, 24 kort | 32 | 2,4 s | 935 kB | tekst | 3,4 | 7,4 |

- **Server-PDF:** beholder uskarpheten. Tekst og former er fortsatt vektor;
  bare flaten bak hvert gjennomsiktige kort blir et bilde.
  - Tiden vokser med antall filterlag, med omtrent 70 ms per lag.
  - Det er små avvik på 1–2 px langs kortkantene på prøvesiden.
- **Bilde-PDF** (i nettleseren): mister uskarpheten, men beholder opasiteten
  (bilde 7c). Over mesh synes forskjellen knapt.
  - Kontrastvurderingen i etappe 2 må regne med denne visningen som verste
    tilfelle.

## Anbefalinger for etappe 2

1. **Øvre grense 24 px.** Over mesh er forskjellen fra 24 til 40 px høyst 5
   nivåer, mens kostnaden fortsetter å stige med radiusen (48 kort: 11,6
   bilder/s ved 16 px, 6,8 ved 40 px). Grensen settes i `SURFACE_BLUR_RANGE`, som alle
   innganger deler.
2. **Ingen filter der det ikke synes.** Over ensfarget slidebakgrunn er
   uskarpheten en ren kostnad uten synlig virkning. Lagret verdi beholdes; bare
   filterlaget utelates. Det samme gjelder allerede opasitet 1 og 0 px.
3. **Miniatyrer uten uskarphet.** Filmstripen og andre miniatyrer viser mange
   slider samtidig. Der bør bare opasiteten tegnes; uskarpheten er uansett
   ikke synlig i den størrelsen.
4. **Presentasjon og deling** bruker full uskarphet. På svake enheter kan den
   samme utelatelsen brukes dersom testing på ekte telefoner viser behov.
5. **Fanestilen** beholdes som her. Masken virket i alle tre motorer, så det
   trengs ingen delt uskarp kopi av bakgrunnen. (Masken er senere fjernet,
   se over.)
6. **PDF:** behold server-PDF med uskarphet og godta Bilde-PDF uten. Dette
   dokumenteres i `docs/PDF_EXPORT.md` i etappe 2.

## Kjente begrensninger

- Prøvesiden har sin egen animator (én WebGL-kontekst, kopier til kortene).
  Den bruker ikke den faktiske sceneanimatoren fra mesh-etappe 3 (PR #192).
  Samspillet med den må verifiseres før produksjonsaktivering.
- PDF-prøven måler tid og filstørrelse for én slide. Ressursbruken for store
  dekk (mange slider med mange gjennomsiktige kort) er ikke målt.

## Åpne spørsmål til testing på ekte enheter

- Ytelse på en ekte telefon (iPhone/Safari og Android/Chrome) med animert
  bakgrunn og 12–24 uskarpe kort.
- Ekte Safari og Firefox: at uskarpheten tegnes og at fanen ser riktig ut.

Testing på egne enheter gjøres på prøvesiden:
<https://slaids-kort-effekter.vercel.app/>
