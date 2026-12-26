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
| `js/render.mjs` | Fra forslag til SVG: symbol, ordmerke, symbol med navn og eksportfil |
| `js/state/store.mjs` | Lagring i nettleseren |
| `js/state/exchange.mjs` | JSON inn og ut, og Markdown til Claude |
| `js/ui/` | Galleri, detaljvisning, sammenligning og omgivelser |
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

## Senere runder

- **Farge og gradienter** settes i `paint` i `js/render.mjs`, som er det eneste stedet farge
  bestemmes. Hver flate er sin egen sti og kan få sin egen fyll.
- **Animasjon** kan drives av de samme parameterne som gliderne, fordi `draw` er en ren funksjon.
- **Flere skrifter til navnet** erstatter eller utvider `js/concepts/neutral-wordmark.mjs`.

## Skrift

Grensesnittet og det nøytrale navnet bruker Inter (SIL Open Font License 1.1, se
`fonts/Inter-LICENSE.txt`). I symbol med navn er bokstavene gjort om til former, så eksporterte
filer ikke trenger skriften. Bokstavene i E-forslagene er tegnet for Slaids.

## Fjerne

Slett mappen `prototypes/logo-workshop`. Ingenting utenfor den viser til den.
