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
  bildefrekvensen fra ~27 til 12–19 bilder/s ved 4–24 kort, og til 7–13 ved
  48 kort. Over en statisk bakgrunn kostet den ingenting (60 bilder/s).
- **Uskarpheten synes lite i Slaids.** Bak et kort ligger bare slidens
  bakgrunn (ensfarget, gradient eller mesh). Over en mesh endrer 40 px
  uskarphet bildet med i snitt under 1 av 255 nivåer; den synes bare over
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
- **Fanestilen:** en gjennomsiktig fane slutter ved brødtekstens overkant i
  stedet for å gå én hjørneradius ned bak den. Lagene går likevel ned i de små
  kilene utenfor brødtekstens avrundede hjørner (CSS-maske), så silhuetten er
  den samme. Fanens skygge faller da på sliden under brødteksten, som den ville
  gjort bak et gjennomsiktig kort.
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

Den har bakgrunnene stripemønster, statisk mesh, animert mesh og ensfarget.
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
transform. Et kontrollmønster i halv størrelse med dobbel radius ble identisk
med originalen i hele flaten, utenom én smal mørk skjøt midt i den transformerte
flaten. Skjøten finnes bare i rå HTML med programvaretegning i hodeløs Chromium
(trolig en flisskjøt). Den ble ikke sett i Slaids-sliden. Målet viser derfor
andelen avvikende piksler, ikke bare største avvik.

### Riktig tegning

- **Likhet med i dag:** ved opasitet 0,999 (lagene på, men så å si
  heldekkende) mot heldekkende, for alle stiler og justeringer:
  - Høyst 350 (Chromium), 472 (WebKit) og 242 (Firefox) av 1,44 millioner
    piksler avviker mer enn 16 nivåer.
  - Alle avvikene ligger i kantutjevningen langs avrundede hjørner.
  - Fanen har flest, fordi skyggen nå faller under brødteksten.
- **Ingen stripe under fanen:** fargen under fanen mot fargen ved siden av,
  under en halvgjennomsiktig brødtekst, avviker med 5–9 nivåer (Chromium) og
  6–14 (WebKit/Firefox).
  - Det er fanens skygge, ikke dobbelt fyll eller dobbelt filter.
- **Tekst og bilder:** skarpe og heldekkende i alle tilfeller (bilde 1–6).
  Uskarphet og opasitet ligger bare i lagene bak innholdet.

### Hvor mye uskarpheten synes

Gjennomsnittlig og største avvik innenfor kortene mot 0 px, med helt
gjennomsiktig fyll:

| Bakgrunn | 8 px | 16 px | 24 px | 40 px | 24 mot 40 px (størst) |
|---|---|---|---|---|---|
| Mesh | 0,4 / 13 | 0,4 / 14 | 0,5 / 16 | 0,8 / 16 | 5 |
| Stripemønster | 35 / 202 | 36 / 204 | 37 / 203 | 38 / 202 | 21 |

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
| 4 | 26,5 | 27,8 | 16,4 | 15,4 | 13,4 |
| 12 | 27,5 | 27,4 | 19,3 | 17,5 | 14,4 |
| 24 | 27,8 | 27,8 | 19,2 | 16,2 | 11,8 |
| 48 | 28,4 | 28,1 | 13,3 | 12,0 | 7,3 |

- **Animerte kortfyll** (12 kort, samme animator og WebGL-kontekst som
  bakgrunnen): 27,6 heldekkende, 13,1 med 16 px uskarphet.
- **Statisk bakgrunn** (24 kort): 60 bilder/s både med og uten uskarphet, og
  0,03–0,04 prosessorkjerner. Uskarpheten beregnes bare når bakgrunnen endres.
- **Prosessor og minne:**
  - Prosessorbruken var 1,2–1,3 kjerner heldekkende og 1,5–1,75 med uskarphet.
  - Minnet var ~975 MB heldekkende og opptil ~1025 MB med 64 filterlag (+5 %).
- **Telefon (emulert, 4× tregere prosessor):** 22–25 bilder/s i alle tilfeller.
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
   nivåer, mens kostnaden fortsetter å stige med radiusen (48 kort: 12 bilder/s
   ved 16 px, 7 ved 40 px). Grensen settes i `SURFACE_BLUR_RANGE`, som alle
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
   trengs ingen delt uskarp kopi av bakgrunnen.
6. **PDF:** behold server-PDF med uskarphet og godta Bilde-PDF uten. Dette
   dokumenteres i `docs/PDF_EXPORT.md` i etappe 2.

## Åpne spørsmål til testing på ekte enheter

- Ytelse på en ekte telefon (iPhone/Safari og Android/Chrome) med animert
  bakgrunn og 12–24 uskarpe kort.
- Ekte Safari og Firefox: at uskarpheten tegnes og at fanens kiler ser riktige
  ut.

Testing på egne enheter gjøres på prøvesiden:
<https://slaids-kort-effekter.vercel.app/>
