# Logoverksted for Slaids

Et selvstendig verksted for å utforske, sammenligne, justere og vurdere logoforslag til Slaids.
Det er et eksperiment over flere runder. Ingenting her brukes av Slaids-appen, og appen vet ikke
at verkstedet finnes. Det sender ingenting ut: vurderinger ligger i nettleseren til de eksporteres.

## Kjøre

Ren HTML, CSS og JavaScript uten bygg og uten avhengigheter. Modulene krever en webserver:

```sh
python3 -m http.server 5190 --directory prototypes/logo-workshop
node --test prototypes/logo-workshop/logo-workshop.test.mjs
```

Forhåndsvisningen ligger i et eget Vercel-prosjekt med denne mappen som rot. `vercel.json` her
gjelder bare det prosjektet, og ber søkemotorer om å holde seg unna.

## Oppbygning

| Del | Ansvar |
| --- | --- |
| `js/concepts/` | Forslagene, én fil per konseptfamilie: tekst, kontroller og en `draw`-funksjon |
| `js/geometry/shapes.mjs` | Byggeklosser som gir ferdige stier: flater, sirkler, bånd og snitt |
| `js/geometry/measure.mjs` | Mål, optisk størrelse og optisk sentrering |
| `js/identity/` | Farge og skrift til det valgte symbolet G14: paletter, skrifter som omriss, og hele logoer med farge |
| `js/render.mjs` | Fra forslag til SVG: symbol, ordmerke, symbol med navn og eksportfil |
| `js/state/store.mjs` | Lagring i nettleseren |
| `js/state/profile.mjs` | Valgt farge og skrift, og lagrede kombinasjoner |
| `js/state/exchange.mjs` | JSON inn og ut, og Markdown til Claude |
| `js/ui/` | Galleri, detaljvisning, sammenligning, omgivelser og farge og skrift |
| `tools/lag_bokstaver.py` | Lager `js/identity/glyphs.mjs` fra åpne skrifter |
| `tools/lag_logofiler.mjs` | Lager ferdige logofiler (SVG, PNG, app-ikon og faneikon) av en kombinasjon |
| `css/` | Verkstedet (`workshop.css`) og modellene av nettleser, mobil og Slaids (`surroundings.css`) |

## Regler for forslagene

- **ID-er er permanente.** En ID som er publisert, skifter aldri mening og gis aldri til noe annet.
  Endres et publisert forslag så det ser annerledes ut, får det en ny ID, og det gamle blir stående.
- **Rekkefølgen er ID-en.** Verkstedet rangerer eller fremhever aldri noe forslag på egen hånd.
- **Svart-hvitt først.** `draw` gir bare fylte flater, uten strek, masker eller klippebaner. Hull
  lages ved at konturen går motsatt vei.
- **Tegn i det koordinatsystemet som passer.** Alle symboler skaleres og sentreres optisk til
  256 × 256, så de oppleves like store.

### Legge til et forslag

Legg et nytt objekt sist i listen til familien, med neste ledige nummer:

```js
{
  id: 'A07',
  name: 'Navnet',
  idea: 'Hva man ser, og hvorfor det er Slaids.',
  strengths: '…',
  weaknesses: '…',
  controls: [gap(12), control('r', 'Hjørneradius', 0, 0, 40)],
  draw: ({ g, r }) => [rect(0, 0, 100, 60, r), rect(0, 60 + g, 100, 100 + g, r)],
}
```

Resten av verkstedet leser listen. Et typografisk forslag har i tillegg `wordmark`, som tegner hele
ordet. Kontrollene gir både glidere og tallfelt, og testen prøver alle kombinasjoner av
ytterverdiene.

## Farge og skrift

Formen er valgt og ligger fast som G14. Paletter heter P01, P02 …, skrifter T01, T02 … og lagrede
kombinasjoner K01, K02 …. ID-ene er like permanente som logo-ID-ene.

- **Ny palett:** legg et objekt sist i `js/identity/palettes.mjs`, med farger for hvit flate, mørk
  flate og merkeflate. Testen krever kontrast på minst 3 : 1 for formene og 4,5 : 1 for navnet.
- **Ny skrift:** legg den i `FONTS` i `tools/lag_bokstaver.py`, kjør skriptet slik det står øverst i
  det, og legg et objekt sist i `js/identity/typefaces.mjs`. T11 er ikke en skrift, men bokstaver
  tegnet etter regelen i symbolet (`js/identity/drawn-letters.mjs`).
- Alle avstander måles i ruter av symbolet, som er 5 ruter høyt.

## Senere runder

- **Mesh-gradienter** kan legges til i `paint` i `js/render.mjs`, som er det eneste stedet farge
  settes. Hver flate er sin egen sti.
- **Animasjon** kan drives av de samme parameterne som gliderne, fordi `draw` er en ren funksjon.

## Skrift og lisenser

Grensesnittet og det nøytrale navnet i galleriet bruker Inter (se `fonts/Inter-LICENSE.txt`).
Navnet i Farge og skrift er omriss fra Inter, Plus Jakarta Sans, Schibsted Grotesk, Instrument Sans,
Archivo, Outfit, Sora, Bricolage Grotesque, Unbounded og Fraunces, hentet fra Fontsource. Alle har
SIL Open Font License 1.1, som tillater bruk i logoer. Bokstavene er gjort om til former, så
eksporterte filer ikke trenger skriften. Bokstavene i E-forslagene og T11 er tegnet for Slaids.

## Fjerne

Slett mappen `prototypes/logo-workshop`. Ingenting utenfor den viser til den.
