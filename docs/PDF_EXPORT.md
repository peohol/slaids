# PDF med søkbar tekst – etappe 1

Status 2026-12-01: **prototype**. Den vanlige PDF-eksporten (bilder av hver
side, lages i nettleseren) er fortsatt standard og reserve. Den nye eksporten
finnes som et prøvevalg i biblioteket når Slaids bruker Supabase. Den normative
beskrivelsen står i `IMPLEMENTATION_PLAN.md` § 33.2. Her står hvordan den er
laget, hvordan den er kontrollert, hva som gjenstår og hva den koster.

## Kort vurdering

- **Tekst, fonter og grafikk:** På alle 229 sidene vi har testet (testdekket
  med 7 sider pluss 11 ekte dekk med 222 sider) er tekst ekte tekst med innebygde fonter og
  `ToUnicode`-tabell, slik at den kan markeres, kopieres og søkes i. Kort,
  linjer, SVG og CSS-grafikk er vektorer. Ingen side er ett stort bilde.
- **Utseende:** Etter rettingene under finnes ingen forskjell i geometri,
  linjebryting, tekststørrelse, plassering eller farge. Det som gjenstår, er
  kantutjevning, bildeskalering, og ett lite reelt avvik: skyggen under
  fargeemoji mangler i PDF-en (se [Gjenværende avvik](#gjenværende-avvik)).
- **Ressurser:** Et vanlig dekk tar 2–20 sekunder på en maskin med 4 kjerner.
  Minnet følger bildene: om lag 200 MB pluss 35 MB per million bildepiksler i
  Chromium. Serveren lager derfor bare én PDF om gangen per instans, og et dekk
  med mer enn 30 millioner bildepiksler (ett av de 11 ekte dekkene) får vanlig
  PDF i stedet.
- **Anbefaling:** Teknisk god nok til å erstatte rastereksporten for dekk som
  lagres i Supabase. Før den blir standard bør den prøves på slaids.no med ekte
  bilder og Vercels egen maskin (tid og minne måles der), og
  [begrensningene](#tekniske-begrensninger) bør være akseptert.

## Slik virker den

```
appen  ──POST /api/agent/v1/export/pdf { presentationId }──▶  serverfunksjonen
                                                               │
   innlogging (Supabase Auth) → aktiv bruker → egen presentasjon
                                                               │
   fonter → filer → dokument (alle sider) → Chromium: vent, tilpass, skriv ut
                                                               │
   ◀──────────────── PDF, strømmet ────────────────────────────┘
```

- **Samme renderer.** Dokumentet er `DeckPageView` under appens egne stilark,
  laget av den samme koden som agentenes rendrede preview
  (`src/render/document.tsx`). Nettleseren venter på de samme fontene, dekoder de
  samme bildene og kjører den samme innholdstilpasningen (`chromium.ts`). Det
  eneste som er annerledes, er at siden skrives ut i stedet for å fotograferes.
- **Én PDF-side per side.** Hver side i `deckPages` er en `section` på
  1600 × 900 CSS-piksler med `@page { size: 1600px 900px; margin: 0 }` og
  sideskift etter. Utskriften bruker skjermens CSS (`screen`), med bakgrunner og
  nøyaktige farger.
- **Nøyaktig sidestørrelse.** Chromium runder papirstørrelsen: 900 px blir
  675,12 pt i stedet for 675 pt, med en hvit stripe nederst. `pdfPageBox.ts`
  setter `MediaBox` til nøyaktig 1200 × 675 pt etter utskriften og regner om
  filens krysshenvisningstabell. Ingenting tegnes om.
- **Fonter som fonter.** Google Fonts sender variable fonter til moderne
  nettlesere, og Chromium bygger dem inn som Type 3-tegninger. Serveren ber
  derfor om de statiske instansene (`inlineFaces.ts`, `staticInstances`), som
  bygges inn som vanlige TrueType-fonter med de samme glyfene og målene.
- **Reservefonter.** Chromium på Vercel har bare Open Sans som systemfont.
  Emoji (🌿 i titler) og matematiske tegn (senket ᵢ) manglet. Ved oppstart
  legges Noto Color Emoji og Noto Sans Math i fontmappen (`serverFonts.ts`).
  Det gjelder også agentenes forhåndsvisninger, som hadde samme mangel.
- **Uskarp bakgrunn.** Chromium kan ikke skrive `backdrop-filter` til PDF og
  dropper den. Bildetekster med frostet glass over et bilde ble da skarpe.
  `flattenBackdropFilters` tegner den uskarpe flaten inn som et lite bilde bak
  elementet; teksten forblir tekst. Det samme gjelder kort og korttitler med
  bakgrunnsuskarphet (§ 14.3): hvert uskarpe filterlag blir et lite bilde av
  bakgrunnen bak kortet, og fyllet og teksten over det er vektor og tekst.
  Over en ensfarget bakgrunn tegnes uskarpheten ikke i det hele tatt, fordi
  den ikke synes der. Bildene tas i flatens egen størrelse og som JPEG – et
  uskarpt bilde har ingen detaljer å miste – og regnes inn i de samme
  grensene som resten av eksporten: bildearealet deres legges til bildene
  dokumentet allerede har, bytene til dokumentets størrelse, og antallet
  uskarpe flater har en egen grense (`backdropSurfaces`, 400). Areal og
  antall avgjøres før noe bilde tas. Lesbarheten går foran: på en flate med
  bakgrunnslysstyrke (§ 14.3) er tekstfargen valgt mot bakgrunnen gjort
  lysere eller mørkere, så uten bildet kunne teksten stått hvit på hvitt.
  Flatene med lysstyrke tegnes derfor først. Går flatene med bare uskarphet
  over grensene, får ingen av dem uskarphet, men PDF-en lages likevel, med
  lysstyrken, samme opasitet og tekst, og svaret har en advarsel – teksten er
  valgt så den også kan leses mot den skarpe bakgrunnen. Får ikke flatene med
  lysstyrke plass, enten før bildene tas eller når bytene går over underveis,
  avvises PDF-en med `PDF_TOO_LARGE` og en melding om lysstyrken, og appen
  lager PDF-en i nettleseren i stedet («Bilde-PDF», der lysstyrken
  etterlignes). En PDF med søkbar tekst og feil tekstfarge lages aldri.
- **Bilder i riktig størrelse.** Chromium legger JPEG uendret inn, men skriver
  PNG og WEBP om til tapsfri komprimering i full størrelse. Et WEBP-fotografi på
  1 MB ble 9 MB. `pdfImages.ts` tegner hvert rasterbilde i høyst to
  enhetspiksler per CSS-piksel av den største visningen, og lagrer opake
  WEBP/JPEG/AVIF som JPEG (kvalitet 0,9). PNG og GIF forblir tapsfrie.
- **Tilgang.** Bare den vanlige innloggingen i appen (som administrasjonen),
  aldri et agenttoken. Kalleren må være aktiv Slaids-bruker, og presentasjonen
  leses fra kallerens egne presentasjoner med det samme depotet som agent-API-et.
- **Grenser** (`SERVER_PDF_LIMITS` i `src/export/deckPdf.ts`). Et dekk over en
  grense får `PDF_TOO_LARGE`, og hver grense sjekkes før det den beskytter mot,
  blir allokert:
  - høyst 200 sider og høyst 30 millioner bildepiksler (rasterbildene, hvert
    regnet én gang), regnet ut fra dekkets egne filoppføringer før noen fil
    hentes;
  - høyst 40 MB filer, talt mens filene leses, så en oppføring som oppgir for
    lite, ikke slipper gjennom;
  - bildearealet på nytt fra hver fil selv (`readRasterImage`, som går gjennom
    hele filen), før nettleseren får den. En oppføring som oppgir for lite,
    slipper ikke gjennom, og en fil som ikke kan leses som et bilde (også AVIF,
    som Slaids ikke kan måle ennå), gir `PDF_ASSET_MISSING`. Rasterbilder som
    er bygd inn i en SVG (`data:image/…;base64`, som SVG-rensingen tillater),
    telles med; en SVG med noe innebygd som ikke kan måles, går til vanlig PDF;
  - høyst 64 MB dokument: markupet pluss hver fil én gang. Filene bakes ikke inn
    i markupet, men får egne korte adresser (`/files/<id>`) som nettleseren
    henter fra minnet til serveren. Et bilde på førti sider sendes og dekodes da
    én gang (målt: 50 bilder og en bakgrunn med samme adresse gir én
    forespørsel), og dokumentet kan ikke vokse med antall gjentakelser;
  - bildearealet en gang til i nettleseren, slik bildene faktisk ble dekodet.

  Én eksport om gangen per serverinstans (`PDF_BUSY` med `Retry-After: 30`).
  Plassen holdes så lenge arbeidet faktisk pågår, uten noen klokke som slipper
  den: til tegningen er ferdig, og deretter til PDF-en er sendt eller
  nedlastingen avbrutt. Tegningen avbrytes etter 240 s eller når mottakeren
  går (også om mottakeren gikk allerede under innloggingen og oppslaget, og
  mellom hver fil som hentes); da lukkes nettleserfanen, og plassen frigjøres
  først når det er gjort.
  En ferdig PDF som ingen leser på 60 s, slippes, og strømmen avsluttes med en
  feil. Svaret strømmes, så Vercels grense på 4,5 MB for bufrede svar gjelder
  ikke.
- **PDF og forhåndsvisninger arbeider aldri samtidig** (`src/render/gate.ts`).
  De bruker samme nettleser. Så lenge eksporten er en prøve, er regelen enkel
  og streng: en PDF arbeider alene, fra første fil hentes til fanen er lukket,
  og starter ikke før pågående previews er ferdige. Previews kan arbeide tre om
  gangen når ingen PDF pågår. Plassen tas før filene hentes og dokumentet
  bygges, så det som venter, holder ingenting stort i minnet. Køen går i
  rekkefølge og har høyst seks plasser; den som ikke får plass i køen, avvises
  straks, og den som ikke slipper inn i tide (PDF 15 s, preview 30 s), får
  «prøv igjen» (`PDF_BUSY`). Den ferdige PDF-filen ligger i minnet mens den
  sendes, også etter at previews igjen kan arbeide.
- **Ingen PDF med hull.** Et bilde som mangler i lageret, som ikke kan dekodes,
  eller som er tomt, gir `PDF_ASSET_MISSING`. Det kontrolleres i nettleseren
  både før og etter at bildene krympes (`requireImages`). Forhåndsvisningen
  tegner fortsatt videre og viser hullet, som før.
- **I appen.** «Eksporter til PDF med søkbar tekst (prøve)» i «Flere
  handlinger». Feiler serveren, lages vanlig PDF i stedet, og brukeren får en
  melding om hvorfor (`LibraryView.tsx`, `serverPdf.ts`).

## Kontroll

`src/render/pdfParity.test.ts` lager PDF-en med den ekte koden, og
sammenligner den med den vanlige renderingen:

1. **Struktur** (`inspectPdf`): antall sider og sidestørrelse, fonter (innebygd,
   `ToUnicode`), tekstobjekter, vektorstier og bilder. Et fargebilde på størrelse
   med hele siden regnes som en rasterisert side og feiler testen.
2. **Tekst** (`pdftotext`): bestemte setninger, med æøå, finnes i teksten.
3. **Utseende**: hver PDF-side rasteriseres med Poppler (`pdftoppm`, bare i
   testen) i 3200 × 1800, og sammenlignes med et skjermbilde av den samme siden
   tatt med `deviceScaleFactor` 2 av forhåndsvisningens renderer
   (`compareBitmaps` i `pdfParity.ts`):
   - en piksel som avviker mer enn støygrensen, regnes som **forklart** hvis
     fargen finnes i den andre bitmapen innen en halv CSS-piksel (kantutjevning
     og plassering under en halv piksel);
   - uforklarte piksler teller bare når de ligger i en tett klynge (alle åtte
     naboer uforklart), så en tynn kant rundt en glyf ikke blir et funn;
   - klyngene slås sammen til **områder** i slidens koordinater;
   - hvert område sjekkes også med én CSS-piksels slingringsmonn
     (`beyondOnePixel`). Testdekket krever null slike områder på hver side.
   - Områder inne i bilder telles for seg (`inPictures`): PDF-leseren skalerer
     bilder annerledes enn nettleseren.
4. **Sammenligningen virker**: side 2 av skjermbildet mot side 3 av PDF-en skal
   gi områder, og `pdfCompare.test.ts` viser at ulik kantutjevning og en
   forskyvning under én piksel godtas, mens en flytting på 2 px, en flate i
   litt annen farge (255 → 235) og en større tekst blir funnet på riktig sted.

Testdekket bygges gjennom Agent Core og har to temafonter i flere vekter, tekst
fylt til grensen, nøstede soner, kort med tittel, uthevet, kursiv, sitat,
punkt- og nummerlister, tabell, hevet og senket skrift med matematiske tegn,
SVG, JPEG og PNG, skygger og avrundede hjørner, referanser med
forfatter-år-henvisninger, referanseside, inndelingssider, en miniapp (som
forside) og video. Testen krever at alle disse sidetypene er med.

### Kjøre kontrollen

```sh
# Testdekket (krever Chromium og Poppler; kjører i den vanlige testpakken)
npx vitest run src/render/pdfParity.test.ts

# Med Vercels fontoppsett: bare Open Sans pluss reservefontene
FONTCONFIG_FILE=/sti/til/fonts.conf SLAIDS_FALLBACK_FONT_DIR=/sti/til/fontmappe \
  npx vitest run src/render/pdfParity.test.ts

# Ekte dekk fra en lokal JSON-fil, med rapport og forskjellsbilder
SLAIDS_PDF_PARITY_DECKS=dekk.json SLAIDS_PDF_PARITY_ASSETS=filer.json \
SLAIDS_PDF_PARITY_OUT=ut/ npx vitest run src/render/pdfParity.test.ts -t "ekte dekk"
```

`dekk.json` er en liste med `{ id, title, document }`, og `filer.json` en liste
med `{ ref }` slik de ligger i Supabase. Filene byttes ut med generert støy i
samme størrelse og format, så private bilder aldri trengs. Rapporten
(`sammendrag.json` og én JSON per dekk) har tid, størrelse, fonter og
områdene per side, og forskjellsbildene viser skjermbilde, PDF og forskjell
side om side (rødt er uforklart, oransje er tynne kanter).

## Resultater

Kjørt 2026-12-01 med Vercels fontoppsett (bare Open Sans pluss
reservefontene), på en maskin med 4 kjerner og 15 GB minne. De ekte dekkene er
anonymisert her; filene i dem er byttet ut med støybilder i samme størrelse og
format.

**Testdekket** (7 sider, alle sidetyper, også miniapp og video): 1,7 MB, 1,9 s. Null områder utover én
CSS-piksel på alle sider, både med maskinens fonter og med Vercels. Med Vercels
fonter gir sitattegnet (Georgia, som serveren ikke har) tre bittesmå områder
innenfor én piksel. Alle tekstfonter er innebygd som TrueType med
`ToUnicode`, og `pdftotext` finner teksten med æøå.

**Ekte dekk** (11 dekk, 222 sider, kjørt uten ressursgrensene, så også dekk A er med):

| Dekk | Sider | Tid | PDF* | Tekstobjekter | Vektorstier | Områder | i bilder | utover 1 px |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| A | 48 | 30,8 s | 43,0 MB | 917 | 467 | 2764 | 2757 | 2 |
| B | 34 | 15,3 s | 11,8 MB | 829 | 943 | 67 | 53 | 5 |
| C | 42 | 18,8 s | 16,3 MB | 621 | 1985 | 82 | 14 | 50 |
| D | 27 | 15,4 s | 17,5 MB | 917 | 778 | 2 | 1 | 0 |
| E | 23 | 9,0 s | 16,7 MB | 52 | 204 | 1 | 0 | 0 |
| F | 14 | 4,0 s | 2,1 MB | 249 | 192 | 0 | 0 | 0 |
| G | 13 | 9,5 s | 16,9 MB | 358 | 318 | 20 | 0 | 0 |
| H | 10 | 7,5 s | 11,4 MB | 137 | 245 | 12 | 0 | 0 |
| I | 7 | 2,2 s | 1,0 MB | 102 | 106 | 0 | 0 | 0 |
| J | 2 | 0,1 s | 36 kB | 3 | 10 | 0 | 0 | 0 |
| K | 2 | 0,1 s | 36 kB | 3 | 15 | 0 | 0 | 0 |

\* Med støybilder, som ikke lar seg komprimere. Det er verste tilfelle: ekte
bilder blir mindre (se under).

- *Områder* er klynger av uforklarte piksler etter at kantutjevning er trukket
  fra. Nesten alle ligger inne i bilder, der PDF-leseren og nettleseren
  skalerer støybildene ulikt.
- *Utover 1 px* er områdene som består også med én CSS-piksels slingringsmonn,
  utenfor bilder. Alle 57 er sett på: 52 er skyggen under fargeemoji (dekk B og
  C, se under), 3 er nederste kant av en frostet bildetekst (dekk B), og 2 er
  kanten av et bilde med avrundede hjørner (dekk A).
- Alle tekstfonter er innebygd som TrueType. Bare fargeemoji er Type 3.
- Ingen side er ett stort bilde. Testens grove regel slår ut på ett bilde i
  dekk A, som er et ekte bilde i 1920 × 1080 i dekket.

**Fotografier.** Tre ekte fotografier (2400 × 1600) vist i halv sidebredde, PDF
for ett bilde:

| Fil | Filstørrelse | PDF før | PDF nå |
| --- | ---: | ---: | ---: |
| JPEG | 0,18–1,04 MB | 0,19–1,04 MB | 0,18–0,78 MB |
| WEBP | 0,11–1,16 MB | 2,29–8,97 MB | 0,17–0,77 MB |
| PNG | 1,91–7,65 MB | 2,94–9,28 MB | 1,66–4,21 MB |

## Gjenværende avvik

Alle funn er sett på i forskjellsbildene. Ingen av dem er en feil i geometri,
linjebryting, tekststørrelse eller plassering. Det eneste reelle avviket er
skyggen under fargeemoji.

| Avvik | Hvor | Årsak | Vurdering |
| --- | --- | --- | --- |
| Glyfkanter litt ulikt farget | all tekst | Skia tegner til skjerm med subpikselplassering, Poppler rasteriserer PDF-en med sin egen kantutjevning | Kantutjevning, forklart av sammenligningen |
| Opptil én piksel ulik plassering av enkeltglyfer | lange linjer | Skjermen runder glyfposisjoner, PDF-en lagrer dem eksakt | Under én CSS-piksel; ingen linje brytes annerledes |
| Kanten av uskarpe skygger (`text-shadow`, `box-shadow`) | titler og kort med skygge | Chromium legger skyggen inn som en gråtonemaske i 300 ppi, som skaleres annerledes | Noen få piksler, bare i overgangen |
| Bilder litt ulikt skalert | inne i bilder | PDF-leseren og nettleseren skalerer bilder med ulike filtre; JPEG i kvalitet 0,9 | Telles som `inPictures` |
| Skyggen under fargeemoji mangler | titler og etiketter med `text-shadow` og emoji | Fargeemoji er bilder i fonten (Type 3 i PDF-en), og Chromium tegner ikke tekstskygge for dem; gjennom halvgjennomsiktige deler av emojien (røyk) blir fargen da litt lysere | Reelt, men lite: 1–3 piksler under emojien. Vanlig tekst har skyggen |
| Nederste kant av frostet bildetekst | bildetekster over bilder | Den uskarpe flaten er tegnet inn som et bilde, og overgangen mot bildets nederste kant blir litt annerledes | Én–to piksler i nederste kant |

**Gjennomsiktige og uskarpe kort i de to eksportene (§ 14.3, § 14.4).**
Opasiteten, uskarpheten og bakgrunnslysstyrken bevares i begge. PDF fra
serveren tegner hvert filterlag inn som et lite bilde (omtrent 70 ms per flate
i utprøvingen, `docs/CARD_SURFACE_EFFECTS_TRIAL.md`). «Bilde-PDF» i
nettleseren (html-to-image) kan ikke tegne `backdrop-filter`. Der får hvert
filterlag i stedet en kopi av den nærmeste malte flaten bak kortet (som regel
sidens fyll) i samme størrelse og posisjon, med det samme filteret som vanlig
`filter`, klippet til kortets form (`src/ui/export/backdropEmulation.ts`).
Kopien plasseres i filterlagets egne koordinater og bakgrunnen i den i
flatens egne, så et kort i en sone som er tegnet forminsket, får kopien i
riktig størrelse og posisjon (`e2e/background-effects.spec.ts` sammenligner
fargene med presentasjonen over en gradient). Den filtrerte kopien er bare
lagets flate og det uskarpheten trenger rundt den: en kopi av hele sliden i
en sterkt forminsket sone ble så stor at nettleseren droppet den, med
teksten i flaten. Avviket er at kopien bare viser den flatens egen bakgrunn: andre elementer som
ligger bak kortet, som en logo eller et annet kort, blir ikke uskarpe eller
lysere i «Bilde-PDF». For kort på en side er resultatet det samme som på
skjermen. Tekstfargen er valgt mot bakgrunnen slik filteret gjør den
(`surfaceStackContrast`), så teksten er like lesbar i begge eksportene.
`src/render/pdfParity.test.ts` kontrollerer server-PDF-en med gjennomsiktige og
uskarpe kort, både arvet fra temaet og valgt for enkeltkort, og
`src/render/backdropBudget.test.ts` grensene for uskarpheten og at lysstyrken
går foran (tidlig og sent budsjettbrudd, med avvisning).
`e2e/card-surface-editor.spec.ts` kontrollerer at «Bilde-PDF» beholder
opasiteten, lysstyrken og den lesbare teksten.

**Tittelpiller og aksentpiller (§ 14.4).** Tittelpillene har de samme lagene
som kortene og eksporteres likt. En aksentpille (en overskrift tegnet som
pille) har filteret på `::before`, som ingen av eksportene kan tegne direkte.
Begge gjør det derfor først om til et ekte filterlag i overskriften, og
pseudo-elementet slås av (`data-backdrop-layer` i `src/styles/slide.css`).
Serveren tegner det inn som et bilde i dokumentrekkefølge, så en pille i et
gjennomsiktig kort ser kortet slik det alt er tegnet. Mens bildet tas, er
teksten i flaten skjult, også konturen (`-webkit-text-stroke`) og en egen
bokstavfarge, så bare bakgrunnen kommer med; teksten skrives over som tekst. «Bilde-PDF» legger
lagene til de gjennomsiktige flatene pillen står i, over kopien av
bakgrunnen, så lysstyrkene ganges sammen også der. I forminsket innhold
(for eksempel under en korttittel) er pillen ikke egen stabel i «Bilde-PDF»,
fordi html-to-image ellers mister den; det forminskede innholdet er selv en
stabel inne i kortet, så pillen holder seg over kortet. Avviket er det samme
som for kortene: andre elementer bak pillen filtreres ikke i «Bilde-PDF».
`src/render/backdropBudget.test.ts` kontrollerer serverens filterlag for en
aksentpille, og `e2e/pill-effects.spec.ts` fargene i pillene i «Bilde-PDF»,
også i forminsket innhold under en korttittel over en gradient.

Rettet underveis (var reelle avvik): hvit stripe nederst på hver side
(sidestørrelse), frostet glass bak bildetekster (skarp i PDF), manglende emoji
og matematiske tegn på serveren, og variable fonter innebygd som Type 3.

## Tekniske begrensninger

- **Lokale fonter.** Fontmenyen har fonter som ikke er webfonter (Arial,
  Calibri, Georgia, Segoe UI og flere), og appens stilark bruker noen selv
  (Georgia for sitattegnet, Consolas for kode, `system-ui` i
  videoplassholderen). De finnes ikke på serveren, og PDF-en bruker da en
  reservefont. For et tema med en lokal font sier svaret det
  (`X-Slaids-Pdf-Fonts-Ready: false`), og appen viser en advarsel.
  Rastereksporten i nettleseren bruker brukerens egne fonter.
- **Presentasjoner i delte mapper** som eies av noen andre, leses ikke av
  serveren (depotet er låst til eieren). De får vanlig PDF automatisk.
- **Lokal lagring** (uten Supabase) har ingen server; valget vises ikke.
- **Emoji** bygges inn som Type 3 (bilder av hver glyf). De vises riktig, men
  søk på emoji virker ikke i alle PDF-lesere.
- **PNG-fotografier** forblir tapsfrie og kan gi store PDF-er. Et
  PNG-fotografi på 2400 × 1600 vist i halv bredde er 1,7–4,2 MB i PDF-en.
- **Miniapper og video** vises som forsider og plassholdere, som i dagens
  eksport. Lenker blir klikkbare lenker i PDF-en der dekket har dem.
- **Store dekk.** Hele dekket er ett dokument i én nettleserfane. Et dekk med
  mange store bilder går over grensene og får vanlig PDF (se under).
- **Forhåndsvisningene venter på PDF-eksporten** (se over). Et agentpreview
  kan da vente opptil 30 s mens en stor PDF lages. Grensene er målt lokalt,
  ikke på Vercel, og kan gjøres mindre strenge etter målingene der.

## Ressursbehov og kostnad på Vercel

Serveren er den samme funksjonen som agent-API-et (`api/agent/v1.ts`), med
Chromium fra `@sparticuz/chromium`. `maxDuration` er hevet fra 60 til 300 s i
`vercel.json`, som er høyeste verdi på Hobby (Pro tillater 800 s). Hevingen
gjelder bare hvor lenge en forespørsel *kan* vare.

Målt lokalt (4 kjerner), bare PDF-en, uten grensene, med det høyeste summerte
minnet (PSS) for alle Chromium-prosessene mens eksporten pågikk:

| Dekk | Sider | Bildepiksler | Dokument | Tid | Minne i Chromium |
| --- | ---: | ---: | ---: | ---: | ---: |
| A | 48 | 37 mill. | 56 MB | 31 s | 1 495 MB |
| C | 42 | 27 mill. | 10 MB | 20 s | 940 MB |
| B | 34 | 20 mill. | 8 MB | 17 s | 836 MB |
| D | 27 | 14 mill. | 19 MB | 16 s | 732 MB |
| H | 10 | 6 mill. | 18 MB | 8 s | 566 MB |
| G | 13 | 6 mill. | 17 MB | 10 s | 506 MB |
| E | 23 | 2 mill. | 7 MB | 9 s | 368 MB |
| F | 14 | 0 | 0,6 MB | 4 s | 205 MB |

Minnet følger bildearealet, ikke sidetallet: om lag 200 MB pluss 35 MB per
million bildepiksler. Grensen på 30 millioner holder derfor Chromium på om lag
1,25 GB, med plass til Node og forhåndsvisninger innenfor 2 GB. Med grensene på
plass får dekk A (34 millioner bildepiksler etter dekkets egne oppføringer)
vanlig PDF; de andre ti dekkene får PDF med søkbar tekst.

Vercel-funksjonen har 2 GB og 1 vCPU på Hobby, så et dekk på 30–40 sider tar
trolig 30–60 s der, godt innenfor 300 s. Serveren tegner bare én PDF om gangen
per instans; den neste får `PDF_BUSY`, og appen lager da vanlig PDF i stedet.
Tid og minne må måles på Vercel (i en beskyttet forhåndsvisning) før den nye
eksporten kan bli standard, og grensene justeres etter det.

Fra Vercels dokumentasjon (desember 2026):

| | Hobby | Pro |
| --- | --- | --- |
| Minne / CPU per funksjon | 2 GB / 1 vCPU | opptil 4 GB / 2 vCPU |
| Lengste kjøretid | 300 s | 800 s |
| Inkludert | 4 CPU-timer, 360 GB-timer minne, 1 mill. kall, 100 GB trafikk per måned | Etter forbruk: 0,128 USD per CPU-time, 0,0106 USD per GB-time, 0,60 USD per mill. kall |
| Svarstørrelse | 4,5 MB bufret; strømmede svar har ingen slik grense | samme |

Vercel teller aktiv CPU-tid, ikke ventetid. Med anslagene over koster én
eksport av et dekk på 30–50 sider omtrent 0,002–0,004 USD på Pro (CPU og minne),
og Hobbys 4 CPU-timer dekker et par hundre eksporter av det største dekket, eller
over tusen av et vanlig dekk, i måneden. Trafikken er PDF-ens størrelse.
Kald start koster i tillegg utpakking av Chromium og henting av reservefontene
(om lag 26 MB fra Google Fonts), et par sekunder én gang per serverinstans.

## Neste etappe

1. Prøve valget på slaids.no med ekte dekk og bilder; lese tid og minne fra
   Vercels logger.
2. Bestemme om lokale fonter i temaene (Georgia, Consolas, `system-ui`) skal
   byttes til webfonter i appen, så PDF og skjerm alltid bruker samme font.
3. Gjøre den nye eksporten til standard, med rastereksporten som reserve når
   serveren ikke svarer, og for lokal lagring og delte mapper.
