# Prototype: mesh-gradienter

**Utviklerverktøy for mesh-gradientene i Slaids (§ 14.2).** En selvstendig
editor for ekte, geometriske mesh-gradienter (inspirert av SwiftUI
`MeshGradient`), statiske og animerte. Den begynte som en prototype; nå ligger
motoren og WebGL-tegneren i Slaids selv, og prototypen bruker de samme filene,
så det finnes bare én motor.

## Kjøring

```sh
npm ci                              # i repoets rot (prototypen bruker rotens pakker)
cd prototypes/mesh-gradient
npm run dev                         # http://localhost:5180
npm run build && npm run preview    # bygget utgave på http://localhost:4180
npm test                            # prototypens tester (motorens kjøres av `npm test` i roten)
```

Bygget er en statisk side (`dist/`) uten tjener, og kan legges hvor som helst.

Til utprøving ligger prototypen i et eget Vercel-prosjekt
(`slaids-mesh-prototype`), helt adskilt fra produksjonsappen:
<https://slaids-mesh-prototype.vercel.app/>. `vercel.json` i denne mappen
sørger for at prosjektet alltid bygges og aldri indekseres av søkemotorer.

## Oppbygning

Motoren og tegneren ligger i Slaids, ikke i denne mappen:

```
../../src/domain/mesh/   gradientmotoren – ren TypeScript, ingen DOM, ingen React
  model.ts      definisjonen: rutenett, knutepunkter, animasjonsregler (JSON)
  color.ts      OKLCH/OKLab, fargerom (sRGB, Display P3), kartlegging inn i fargerommet
  geometry.ts   Bézier-flater, automatiske håndtak, trekantnett, gyldighetskontroll
  shading.ts    fargen i et punkt (bikubisk eller bilineært i OKLab)
  noise.ts      deterministisk, glatt støy
  animation.ts  gradientens tilstand i tidspunkt t + geometriske sikkerhetsregler
  edit.ts       redigeringsoperasjoner som aldri gir ugyldig geometri
  serialize.ts  lesing og kontroll av JSON
  software.ts   programvaretegner (reserve, PNG uten GPU, tester)
  pdf.ts        forberedelse til PDF (tensorflater, type 7)
  presets.ts    forhåndsinnstillingene
  png.ts        PNG-koding uten lerret (stillbildet i Slaids)
../../src/ui/mesh/       WebGL 2-tegner, PNG-eksport og rutenettet med punkter og håndtak
                         (`MeshOverlay`, treffregelen og grepene), delt med Slaids' mesh-editor
src/ui/                  prototypens grensesnitt (React + zustand, som Slaids)
```

Skillene kravene ber om, er rene funksjonskall:

| Del | Hvor |
| --- | --- |
| Grunnstruktur og grunnverdier | `MeshGradient` i `model.ts` |
| Animasjonsparametere | `AnimationSettings` i `model.ts` (eget felt, `null` = statisk) |
| Tilstand ved tidspunkt t | `frameAt(definisjon, t)` → `MeshFrame` i `animation.ts` |
| Rendering | `WebGLMeshRenderer.render(frame)`, `renderSoftware(frame, w, h)` |
| Redigering | `src/ui/`, som bare kaller motorens rene funksjoner |

## Vurdering av eksisterende løsninger

| Kandidat | Hva det er | Vurdering |
| --- | --- | --- |
| [zoxilsi/studio](https://github.com/zoxilsi/studio) (MIT) | Next.js-app med bikubiske Hermite-flater i WebGL via Three.js; blanding i bl.a. OKLab | God idé, men en hel app (Next.js, Three.js, Tailwind, ~400 kB gz). Motoren er ikke et frittstående bibliotek, og animasjonen er ikke seedet/deterministisk. |
| [zectorio/mesh-gradient-js](https://github.com/zectorio/mesh-gradient-js) (MIT) | Port av Cairos mesh-algoritme til canvas, som polyfill for SVG-mesh | Liten, men laget for SVG, uten dokumentert API, blander i sRGB og har lite aktivitet. |
| Skia CanvasKit (BSD-3) | Skia som WebAssembly; `drawPatch` tegner Coons-flater med hjørnefarger | Flere megabyte WebAssembly for én funksjon. Fargene blandes bilineært per flate i sRGB, så overgangene blir synlige og fargeromskravene kan ikke oppfylles. |

**Valg:** en egen, liten motor (om lag 2 000 linjer inkludert kommentarer) uten
nye avhengigheter. Den bruker bare pakker Slaids allerede har (React, zustand,
zod, Vite, Vitest). Hele prototypen er om lag 100 kB gz, det meste React.

## Rendering

- **Geometri:** hver rute er en bikubisk Bézier-flate (tensorproduktflate,
  samme matematikk som PDF-skyggelegging type 7). Kantene er kubiske kurver
  gitt av håndtakene i knutepunktene; de indre kontrollpunktene er «hjørne +
  begge håndtak» (null twist). Med speilede håndtak er flaten da kontinuerlig
  deriverbar over rutegrensene – ingen knekker.
- **Automatiske håndtak:** uniform Catmull–Rom gjennom naboene, med en myk
  lengdegrense mot løkker. Langs kanten ligger håndtakene langs kanten.
- **Tegning:** flatene deles i 32 × 32 trekanter per rute på CPU-en og tegnes
  med **WebGL 2** (støttes av alle moderne nettlesere). Hvert hjørne bærer
  rutenettsparametrene (U, V); fargen regnes **per piksel** i
  skyggeleggeren, så det aldri synes trekantkanter. Triangulær dithering
  fjerner trappetrinn i lange overganger. Uten WebGL 2, eller hvis WebGL
  feiler underveis i oppstarten, brukes programvaretegneren på et nytt lerret
  (lavere oppløsning, skalert opp, men samme kontrollerte trekantnett).
- **Hvorfor ikke WebGPU:** gir ingen synlig gevinst for så små nett, og har
  fortsatt smalere støtte.
- **Ytelse:** et animert bilde (støy, sikkerhetskontroll, trekantnett) tar
  under 1 ms på CPU-en; resten er GPU. Løkken går bare under avspilling og når
  siden er synlig; ellers tegnes det bare ved endringer.

## Farger

- Brukeren arbeider i **OKLCH**; tonen behandles sirkulært.
- **Romlig blanding skjer i OKLab.** I OKLCH må blandingen velge vei rundt
  fargesirkelen; blått → gult går da via grønt eller rødt, og resultatet
  avhenger av hvordan tonen tilfeldigvis er lagret. I OKLab går blandingen
  rett gjennom fargerommet (blått → gult via en nøytral tone), uten nye
  toner og uten hopp. Testen «midt mellom to komplementærfarger er nøytralt»
  holder dette fast.
- **Myk blanding** (standard) er bikubisk Catmull–Rom over hele rutenettet,
  som Apples `smoothsColors`. **Lineær** er bilineær per rute, som PDF og SVG.
- **Utenfor fargerommet:** fargestyrken reduseres med lyshet og tone uendret
  (halvering til største fargestyrke som kan vises), i stedet for at R, G og B
  klippes hver for seg (som forskyver tonen). Dette skjer per piksel, så også
  blandinger mellom to gyldige farger håndteres. Fargevelgeren merker farger
  utenfor og tilbyr å bruke den nærmeste som kan vises.
- **Display P3:** når skjerm og nettleser støtter det, tegnes det i P3 (større
  fargerom); ellers sRGB. PNG-eksport er alltid sRGB.

## Animasjon: matematisk modell

- Hver egenskap (x, y, L, C, H) i hvert punkt får verdien
  `grunnverdi + A · tanh(0,75 · S(t))`, der `A` er brukerens **største
  avvik** og `S` er en sum av fire sinusbølger med seedede, usammenlignbare
  frekvenser, faser og amplituder (tilfeldige Fourier-trekk), normalisert til
  varians 1.
- **Hvorfor dette:** tilstanden i tidspunkt t er en lukket formel av
  definisjonen, t og seedet – ingen avhengighet av tidligere bilder eller
  bildefrekvens, ingen tilfeldige trekninger per bilde. Den er uendelig glatt,
  billig, og gjentar seg ikke synlig. `tanh` gjør at avviket aldri passerer `A`,
  uten harde kutt. Perlin/simplex-støy ville gitt like glatte forløp, men en
  sømløs løkke krever da et ekstra dimensjonsknep, og spennet er vanskeligere
  å styre presist.
- **Parametrene som største avvik, ikke varians:** «±12°» betyr at tonen aldri
  avviker mer enn 12°. Det er lettere å forstå og forutsi enn en statistisk
  spredning. Typisk avvik er om lag halvparten. ±180° tillater alle toner.
  Avvik i lyshet og fargestyrke bremses mykt ved yttergrensene (0–1 og 0).
- **Korrelasjon («samspill»):** blanding av et felles, romlig glatt felt og en
  egen del per punkt. Variansen er den samme uansett blanding.
- **Hastigheter:** bevegelse og farge har hver sin klokke, så de kan ha helt
  ulike hastigheter (eller stå stille hver for seg).
- **Sømløs løkke:** hver frekvens rundes til et helt antall omløp per løkke.
  Forløpet er da nøyaktig periodisk, med samme verdi *og* hastighet i
  overgangen.
- **Seed** lagres i definisjonen. «Nytt seed» endrer bare seedet.
- **Punktregler** (låst farge, egen variasjon) følger punktet når rutenettet
  endres og punktet finnes også etterpå (f.eks. hjørner, og midten ved 3 → 5).
  Ellers fjernes de med beskjed. «Animer denne …» beholder innstillingene for
  hele gradienten, men ikke punktreglene, fordi rutenettet er nytt.
- **Under avspilling** integrerer forhåndsvisningen klokkene med gjeldende
  hastighet, så en hastighetsendring underveis ikke gir et hopp. Med
  uendrede hastigheter er bildet nøyaktig `frameAt(definisjon, t)`. I løkke
  er frekvensene avledet av hastigheten, så der følger fasen den faktiske
  tiden (`playbackClock`). Den hopper da bare når antallet hele omløp per
  løkke for en bølge endres, det vil si ved noen få bestemte hastigheter.

## Geometriske sikkerhetsmekanismer

Gyldig geometri betyr her: alle trekantene som tegnes, har samme
omløpsretning og et areal over en minstegrense, og randen følger flatens fire
kanter. Da dekkes hele flaten nøyaktig én gang – ingen hull, folder eller
kryssende flater. Kontrollen gjelder de samme trekantene som tegnes.

1. Hjørnene står fast; kantpunktene glir bare langs sin kant, og håndtak langs
   kanten holdes langs kanten og korte nok til at kantkurven aldri snur.
2. **Målt bevegelsesområde:** for hvert punkt måles (én gang per
   grunnrutenett) hvor langt det alene kan flyttes i åtte retninger før en
   flate blir ugyldig. Punktet får bruke 32 % av dette (naboene kan bevege
   seg mot hverandre samtidig). Området interpoleres glatt mellom
   retningene, så et punkt i et trangt hjørne fortsatt kan bevege seg den veien
   det er plass. «100 %» i grensesnittet betyr hele dette området.
3. Avviket er mykt mettet (tanh og en myk grense), så punkter bremses glatt
   inn mot grensen i stedet for å stoppe brått.
4. **Romlig korrelasjon** og **myk frastøtning** mellom naboer (kraft som
   vokser glatt fra null når avstanden blir under 75 % av grunnavstanden).
   Frastøtningen virker bare i retninger punktet får bevege seg i: en akse
   med variasjon 0 står helt i ro.
5. **Nødbrems:** hvert bilde kontrolleres. Er det likevel ugyldig, skaleres
   alle forskyvninger ned med samme faktor til det er gyldig.

**Begrensninger:** Nødbremsen (5) er kontinuerlig i verdi, men ikke
nødvendigvis i hastighet, og kan i prinsippet gi et lite rykk. I testene slo
den aldri inn for regulære grunnrutenett, og i under 1 % av bildene for et
sterkt deformert grunnrutenett med største bevegelse (86 av 9 440 bilder). Gyldigheten kontrolleres
på trekantnettet, ikke analytisk på flaten; det er nettopp det som tegnes, men
en fold mindre enn én trekant ville ikke blitt oppdaget (finnes ikke i
praksis med 32 × 32 trekanter per rute). Ved redigering for hånd stopper et
punkt litt før en flate klemmes helt flat, så animasjonen har rom.

## Redigering i forhåndsvisningen

- **Håndtaksgrep:** et kort håndtak får grepet sitt minst 24 px ut fra
  punktet (med en stiplet forlengelse), så det ikke dekker punktet – eller
  litt nærmere (ned til 16 px) når et nabopunkt ellers ligger i veien. Rundt
  flaten er det en fast arbeidsmarg (`GRIP_MARGIN`, 39 px), og grepet holdes
  innenfor den. Et grep kan derfor ligge litt utenfor selve flaten, men alltid
  innenfor marg og vindu, også i et tett 6 × 6-rutenett på mobil.
- **Hva et trykk treffer** avgjøres samlet for alle punkter og håndtak
  (`pickTarget`), ikke etter tegnerekkefølge: et trykk innenfor den synlige
  midten av et punkt treffer alltid punktet, ellers treffer det nærmeste mål
  som har trykket innenfor treffsonen sin. Håndtaksgrep som havner oppå et
  annet punkt, flyttes langs håndtaket til et ledig sted. Ligger punkter
  likevel oppå hverandre, kan de velges i panelet («Punkt»).
- **Punktets egen fargevariasjon:** egenskaper punktet ikke overstyrer, viser
  gradientens verdi merket «felles» – det er verdien motoren bruker
  (`nodeVariation`). Flyttes skyvefeltet, overstyres bare den egenskapen.
- **Valgt punkt** følger samme punkt når rutenettet endres og punktet finnes
  også etterpå (samme regel som for punktregler, `mapNode`). Ellers fjernes
  valget, så redigering aldri treffer et annet punkt enn det som var valgt.

## Lagring og eksport

- JSON-formatet (`format: "slaids-mesh-gradient"`, `version: 1`) er hele
  definisjonen. Lesingen kontrollerer form, verdier og geometri, fyller inn
  standardverdier og avviser vrengte flater med en forståelig melding.
- Lokal lagring i nettleseren (localStorage), import/eksport som fil,
  kopiering og innliming via utklippstavlen, PNG i valgfri oppløsning (opp
  til 16 384 px per side og 67 millioner piksler i alt). Bildet tegnes i
  fliser på 2 048 px, med GPU-en når den finnes, ellers programvaretegneren,
  så minnebruken under tegningen er liten uansett størrelse.
- En lagret gradient identifiseres av navn og type, så en statisk og en
  animert variant med samme navn kan finnes samtidig; lagring med samme navn
  og type erstatter den forrige, med beskjed. Alt kontrolleres med de samme
  reglene som ved åpning før det lagres, og navn holdes innenfor 200 tegn
  (også med « (fryst)»).

## Integrasjon i Slaids

Planen og etappene står i `IMPLEMENTATION_PLAN.md`, § 14.2. Kort:

- Motoren er flyttet uendret til `src/domain/mesh/`, tegneren til
  `src/ui/mesh/`. Endringer i matematikken gjøres der, og gjelder både Slaids
  og denne editoren.
- Rutenettet med punkter og håndtak, og hva et trykk treffer, tegnes og
  avgjøres av den samme koden i begge (`src/ui/mesh/MeshOverlay.tsx`);
  prototypen legger bare sin egen draglogikk rundt (`src/ui/Overlay.tsx`).
- I Slaids er en mesh-gradient en fjerde fylltype (`MeshFill` i
  `src/domain/meshFill.ts`) som lagres som definisjonen, aldri som bilde.
- Fyllet tegnes som ett stillbilde per definisjon (`src/domain/meshRaster.ts`):
  i nettleseren med én delt WebGL-kontekst, ellers med programvaretegneren.
- JSON fra denne editoren kan leses av Slaids (`meshFillFromDocument`).

## Tester

`src/domain/mesh/*.test.ts` i Slaids (kjøres med `npm test` i roten): fargekonvertering og
fargerom, flategeometri (identitet, kontinuerlig deriverbarhet, ingen
sprekker, kantregler), at redigering aldri gir ugyldig geometri, at
programvaretegneren dekker hver piksel (også flis for flis), determinisme og
bildefrekvensuavhengighet, at hver parameter styrer bare sin egenskap,
grenser for avvik, korrelasjon, sømløs løkke (verdi og hastighet), ingen
hopp ved hastighetsendring under avspilling, frysing,
gyldig geometri over 1 500 bilder med tilfeldige seed, parametre og
grunnrutenett, JSON fram og tilbake, og PDF-delflater.
