# Bilder fra Google Drive – teknisk avklaring (etappe 2)

> **Status:** Foreløpig avklaring med prototype, ikke produksjonskode. Gjelder
> `IMPLEMENTATION_PLAN.md` § 26.1, «Etappe 2: avklar Google Drive-video og
> -bilder», **bare bilder**. Video avklares for seg. Testet 1.12.2026.
> **Produksjonsvalget er ikke tatt**; se «Beslutningsporter».

Spørsmålet var om Slaids kan vise et bilde rett fra en vanlig delbar
Drive-lenke («Alle med linken») uten å kopiere bildet inn i Slaids' lager, og
om det virker med beskjæring, miniatyrer, delte presentasjoner og PDF-eksport –
uten Google-innlogging og innenfor Googles vilkår.

Prototypen ligger i [`prototypes/google-drive/images/`](../prototypes/google-drive/images/README.md).
Rå måledata ligger der i `results/http.json` og `results/browser.json`
(delingsnøkler er skjult).

## Kort konklusjon

1. **Ingen dokumentert, nøkkelfri vei.** Den dokumenterte veien er Drive API
   (`files.get`). Uten nøkkel avviser den forespørselen (målt:
   `403 The request is missing a valid API key.`).
2. **lh3 virker i de testede tilfellene.** Adressen
   `https://lh3.googleusercontent.com/d/<fil-id>=w<bredde>` vises i `<img>`,
   kan hentes med anonym CORS (`Access-Control-Allow-Origin: *`) og gir et
   lesbart lerret. I en tro gjenskaping av appens PDF-vei kom **riktig
   innhold** med i det rasteriserte resultatet, kontrollert piksel for piksel
   mot fasit. Negative kontroller ble avvist. Det gjelder uten innlogging, med
   tredjeparts informasjonskapsler blokkert og med `no-referrer`.

   Adressen er likevel **udokumentert**. Mye er ikke verifisert: ekte
   delingsnøkler, begrenset og fjernet tilgang, «Hindre nedlasting», ekte
   gjennomsiktighet, EXIF-orientering, store bilder, Safari og ratebegrensning.
3. **Drive API med en begrenset API-nøkkel er en reell kandidat, men utestet.**
   Googles egen side om nøkler sier at de er for offentlig delte filer. Om
   `files.get` med `alt=media` virker fra nettleseren med nøkkel,
   delingsnøkkel-hode, CORS og `no-referrer`, må prøves i en avgrenset test.
4. **`uc?export=view` og `drive.usercontent.google.com/download` virker ikke**
   fra en annen nettside. Google svarer `403` med HTML når forespørselen har
   `Sec-Fetch-Site: cross-site`, og det hodet sender nettleseren alltid. Dette
   er et vern, og Slaids skal ikke prøve å komme rundt det, heller ikke via
   egen server.
5. **`drive.google.com/thumbnail` passer ikke.** Omdirigeringen mangler
   CORS-hode, så lerretet blir «tainted», og html-to-image feiler for hele
   siden.
6. **Hva kan avgjøres nå:** Drive-bilder skal lagres som referanse (id +
   eventuell nøkkel) med lagrede mål, aldri som adresse. Bredden skal regnes
   med bildeoptimaliseringens geometri. Bildene hentes uten
   informasjonskapsler og uten referrer. Feil skal vises ærlig, der «ukjent»
   aldri blir til «mangler». Serverens forhåndsvisning viser plassholder.

   **Hva må verifiseres før produksjon:** se «Beslutningsporter».

Sammenligning:

| Alternativ | Virker i nettleser (målt) | PDF/lerret | Dokumentert | Nøkkel/server | Status |
| --- | --- | --- | --- | --- | --- |
| a. lh3 `…/d/<id>=w<N>` | Ja, i testede tilfeller | Ja, riktig innhold (kontrollert) | Nei | Nei | Kandidat; mange punkter uverifisert |
| a2. `drive.google.com/thumbnail` | Bare som vanlig `<img>` | Nei | Nei | Nei | Forkastes |
| b. `uc?export=view` / `drive.usercontent…/download` | Nei (403) | Nei | Nei | Nei | Forkastes; ikke omgå vernet |
| c. Drive API `files.get` med begrenset API-nøkkel | Ikke testet | Ikke testet | Ja | API-nøkkel i nettleseren | Kandidat; trenger avgrenset test |
| d. Slaids-server henter bildene | Ikke bygget | – | – | Server | Ikke foreslått; krever egen beslutning |

## Testoppsett

- **Dato:** 1.12.2026.
- **Nettleser:** Chromium 158.0.8127.36 (Playwright), hodeløs, ny og tom profil
  for hver kjøring. Det tilsvarer en annen bruker uten Google-innlogging.
- **Tredjeparts informasjonskapsler blokkert:** egen kjøring med
  Chromium-profilinnstillingen `profile.cookie_controls_mode = 1`, som er det
  samme som «Blokker tredjeparts informasjonskapsler». Kontrollert ved at en
  innebygd Drive-ramme ikke fikk skrive en informasjonskapsel
  (`document.hasStorageAccess()` = `false`).
- **Side:** lokal prøveside på `http://127.0.0.1:<port>`, altså en annen
  opprinnelse enn Google, som Slaids. Den bruker `html-to-image` 1.11.13 og
  `jsPDF` 4.2.1 fra `node_modules`, de samme versjonene som appen.
- **Nett:** skymiljø med utgående trafikk via en egress-proxy (datasenter-IP).
  Google kan svare annerledes til en hjemmeforbindelse eller et mobilnett.
- **HTTP-sonde:** Node 22 `fetch`, uten informasjonskapsler og uten nøkkel.
  Sonden er avgrenset:
  - bare vertene `drive.google.com`, `drive.usercontent.google.com`,
    `lh3.googleusercontent.com` og `www.googleapis.com`, bare https, uten
    brukerinfo og port;
  - omdirigeringer følges for hånd, høyst 3, og hver ny adresse kontrolleres;
  - 20 s tidsavbrudd og høyst 5 MiB per svar;
  - bare de kontrollerte testfilene nedenfor.
- **Standard i nettleseren:** anonym CORS (`crossorigin="anonymous"`,
  `credentials: 'omit'`) og `referrerpolicy="no-referrer"`, også for hentingen
  til PDF. Varianter som sender informasjonskapsler, er merket med det.
- **Testfiler:** offentlige filer andre har delt med «Alle med linken» og omtalt
  på nettet. Slaids eier dem ikke. Ingen har ekte delingsnøkkel, og alle er
  små.

| Fil | Id | Original | Kilde |
| --- | --- | --- | --- |
| JPEG (foto) | `19Fx6pTBdS-ZkoucTCId2QZ0zVgmvOCom` | 600×600, 56 177 byte, progressiv, uten EXIF | [justin.poehnelt.com](https://justin.poehnelt.com/posts/google-drive-embed-images-403/) |
| PNG (grafikk) | `18onwpszLRsc62P92f7biat6ORbXtL7u4` | 600×400, 11 211 byte, RGBA, men helt dekkende | [dev.to](https://dev.to/googleworkspace/embed-images-from-google-drive-in-your-website-11k6) |
| Video (ikke bilde) | `1ecsvqBpKI-YoILtv2bd0MmzQLj7ulyqu` | MP4, 3,3 MB | Testfil fra videoavklaringen |
| Finnes ikke | `1AbCdEfGhIjKlMnOpQrStUvWxYz012345` | – | Oppdiktet id i Drives format |

En falsk delingsnøkkel (`resourcekey=0-…`) er lagt på JPEG-lenken for å prøve
«med og uten nøkkel». Nøkler skjules (`<skjult>`) i alle resultatfiler.

### Slik kontrolleres PDF-rasteriseringen

Første runde godtok PDF-en hvis lerretet «hadde piksler». Det var en falsk
positiv: også en tom ramme eller en plassholder har piksler. Nå gjøres dette:

1. **Hente.** Bildet hentes slik appen ville gjort: `fetch` med anonym CORS,
   `no-referrer`, tidsavbrudd og maksimal størrelse. Bytene sjekkes som
   rasterbilde, ikke etter `Content-Type`. Utfallet havner i én av disse
   kategoriene: `ok`, `not-found`, `denied`, `not-image`, `http-error`,
   `network-unknown`, `timeout`, `too-large`. Et svar nettleseren ikke får
   lese, blir `network-unknown`, aldri «finnes ikke».
2. **Dekode.** Bildet regnes som vist bare når `img.decode()` lykkes og
   `naturalWidth > 0`. Mulige tilstander er `decoded`, `load-error`,
   `decode-error` og `timeout`.
3. **Rasterisere.** Siden rasteriseres med html-to-image `toCanvas` og
   `pixelRatio: 2`, gjøres om til PNG og legges i jsPDF. PNG-en dekodes på
   nytt, og det kontrolleres at lerretet kan leses.
4. **Lage fasit.** Fasiten er de samme hentede bytene, tegnet med samme
   `object-fit: cover`-utsnitt og samme pikselstørrelse.
5. **Sammenligne.** 24 × 24 punkter i hver sone (12 % marg) sammenlignes med
   fasiten. Middelavvik per kanal ≤ 10 betyr `match`, over betyr `mismatch`.
   Ligner fasiten den tomme rammen (avvik < 30), blir svaret `inconclusive`.
   En tom liste gir aldri «godkjent».
6. **Sjekke PDF-en.** PDF-en må inneholde et bildeobjekt med samme bredde og
   høyde som lerretet.
7. **Negative kontroller** skal gi `mismatch`: tom ramme, ukjent fil-id (gir
   appens plassholder), feil bilde (PNG der JPEG ventes) og feil utsnitt.

## Resultater

Nivåene betyr:

- **Reelt verifisert:** målt i Chromium i skymiljøet, ikke innlogget, eventuelt
  sammen med HTTP-sonden.
- **Simulert:** etterlignet, for eksempel mobil-brukeragent i Chromium, eller en
  prøveside med samme CSS, hoder og PDF-vei som Slaids, ikke selve Slaids.
- **Antakelse / ikke verifisert:** ikke testet; begrunnet antakelse.

| # | Hva | Resultat | Nivå |
| --- | --- | --- | --- |
| 1 | lh3 `=w<N>` som `<img>`, fire varianter (anonym CORS ± `no-referrer`, vanlig `<img>` ± `no-referrer`) | Dekodet i alle fire for JPEG og PNG, med riktige `naturalWidth/Height`. | Reelt verifisert |
| 2 | lh3 via `fetch` (anonym CORS) | `200`, `Access-Control-Allow-Origin: *`, ingen omdirigering. Bytene er gyldig JPEG/PNG. | Reelt verifisert |
| 3 | Lerret med lh3 | Med anonym CORS kan lerretet leses. Vanlig `<img>` gir «tainted», som ventet. | Reelt verifisert |
| 4 | **PDF-vei med fasit**, positive tilfeller | Appens vei (`fetch` → `data:` → html-to-image → jsPDF) og direkte `src` ga begge `match` for JPEG og PNG: avvik 0,0, skille 91,5 og 88,6. PDF-en har et bildeobjekt i lerretets størrelse. | Simulert (tro gjenskaping av `presentationPdf.tsx`, målt i Chromium) |
| 5 | **PDF-vei, negative kontroller** | Alle ga `mismatch`: tom ramme (avvik 91,5), ukjent id med plassholder (127,7; henting `network-unknown`), feil bilde (107,5) og feil utsnitt (117,6). Kontrollen skiller altså riktig innhold fra plassholder og feil bilde. | Simulert, som 4 |
| 6 | PDF-vei med adresser som skal feile | usercontent i appens vei: henting `network-unknown`, så plassholder og `mismatch`. `thumbnail` og `uc` som direkte `src`: html-to-image feiler for hele siden. | Simulert, som 4 |
| 7 | `uc?export=view`, `drive.usercontent.google.com/download` | Feiler som `<img>` (`ERR_BLOCKED_BY_ORB`) og som `fetch`. HTTP-sonden viser at `Sec-Fetch-Site: cross-site` utløser `403 text/html`; uten dette hodet gir de `200`. Det er et vern mot innbygging, ikke et spørsmål om informasjonskapsler. | Reelt verifisert |
| 8 | `drive.google.com/thumbnail?id=…&sz=w1600` | Vises bare som vanlig `<img>` (302 til lh3 uten CORS-hode). Med anonym CORS: `load-error`. | Reelt verifisert |
| 9 | Delingslenken (`/file/d/<id>/view`) som bilde | HTML-side. `<img>` gir `load-error`; `fetch` gir `not-image(200)`, eller `not-found(404)` for ukjent id. Lenken må alltid gjøres om til en id. | Reelt verifisert |
| 10 | Tredjeparts informasjonskapsler blokkert | Samme som 1–3 og 7–9. PDF-veien ga `match` for positive og `mismatch` for negativ kontroll. | Reelt verifisert |
| 11 | Side med `Referrer-Policy: no-referrer` (som Slaids' `/s/`) | Samme som 1–3. | Simulert (prøveside med samme hode) |
| 12 | Mobil | iPhone 13-emulering i Chromium ga samme resultat. Ekte Safari/WebKit var ikke tilgjengelig. | Simulert |
| 13 | Safari, iPhone og Firefox | Forventes likt for lh3 (vanlig CORS-bilde uten informasjonskapsler). | Antakelse / ikke verifisert |
| 14 | Fil som ikke finnes | lh3 svarer `500 text/html` **uten CORS-hode**, så nettleseren får ikke lese svaret. Hentingen blir `network-unknown`, og `<img>` gir `load-error`. Fra nettleseren kan Slaids altså ikke skille «finnes ikke», «ingen tilgang» og nettfeil for lh3. Det må vises som «ukjent», ikke «mangler». | Reelt verifisert |
| 15 | Delingsnøkkel, med og uten | En **falsk** nøkkel ble ignorert: lh3 med og uten nøkkel ga samme bilde (`200`), i HTTP-sonden og på kontrollsiden. Om lh3 bruker en **ekte** `?resourcekey=`, er ukjent; ingen offentlig fil med nøkkel ble funnet. | Delvis verifisert; det viktige er ikke verifisert |
| 16 | Informasjonskapsler | Standardvariantene sender ingen (anonym CORS, `credentials: 'omit'`). Kontrollsiden har en tydelig merket valgfri variant som sender dem, bare for sammenligning. Om en innlogget eier ser noe annet uten informasjonskapsler, er ikke testet. | Reelt verifisert (hva som sendes); antakelse (innlogget eier) |
| 17 | Oppløsning og bytes | Google skalerer aldri opp. Når bestilt bredde ≥ originalen, er bytene identiske med originalen (SHA-256). `=w400` ble omkodet (JPEG 400×400, PNG 400×267). | Reelt verifisert (bare små filer) |
| 18 | Dimensjoner uten API-nøkkel | `naturalWidth/Height` stemmer med originalen når bildet ikke er nedskalert. Ved nedskalering følger aspektet med (±1 px). | Reelt verifisert (små filer) |
| 19 | Store bilder (20+ MP), EXIF-orientering | Ikke testet: ingen offentlig testfil. Ukjent om lh3 har en øvre grense, hvor lang tid omkodingen tar, og om bildet snus etter EXIF. | Antakelse / ikke verifisert |
| 20 | PNG-transparens | Originalen er RGBA uten gjennomsiktige piksler. `=w400` ble omkodet til RGB **uten alfakanal**. Om ekte gjennomsiktighet bevares, er ukjent. Logoer kan risikere hvit eller svart bakgrunn. | Observasjon reelt verifisert; konsekvens antakelse |
| 21 | Beskjæring | Appens regel (`object-fit: cover` + `object-position` fra `focus`) virker uendret på lh3-bildet (skjermbilde 1). | Simulert (prøveside med samme CSS) |
| 22 | Hurtigbuffer, miniatyrer | Ti `<img>` med samme adresse ga én forespørsel. lh3 svarer `Cache-Control: private, max-age=86400`. Om det hentes fra diskbuffer ved ny navigering, varierte mellom kjøringene. | Reelt verifisert |
| 23 | Mange forespørsler | 48 forespørsler mot lh3, fire samtidig: 48 × `200` på ca. 1,2 s. Grensene er ukjente. | Reelt verifisert (lite omfang) |
| 24 | CSP | Appen har **ingen CSP i dag**. Med en CSP-prøveside holder `https://lh3.googleusercontent.com` i `img-src` og `connect-src`. | Reelt verifisert (prøveside) |
| 25 | Videofil | lh3 gir et **stillbilde** (JPEG 1280×720) som består alle kontroller, også PDF-kontrollen. Uten API-et kan Slaids ikke se at filen er en video. | Reelt verifisert |
| 26 | Drive API uten nøkkel | `alt=media`: `403 The request is missing a valid API key.` Metadata: `403 Permission denied on the service.` | Reelt verifisert |
| 27 | Drive API med nøkkel | Ikke testet. Det fantes ingen nøkkel eller Google Cloud-prosjekt, og det skulle heller ikke lages. | Ikke verifisert |
| 28 | Fjernet tilgang, slettet eller byttet fil, «Hindre nedlasting» | Ikke testbart uten egne filer. Bufring i inntil 24 timer er sannsynlig (`max-age=86400`). | Antakelse / ikke verifisert |
| 29 | Kontrollsiden `kontroll.html` | JPEG med falsk nøkkel: begge varianter dekodet 600×600, lerretet lesbart, PDF-lik kontroll `match` (0,0) og negativ kontroll avvist (99,7). PNG: tilsvarende. Video: stillbilde, alt grønt (jf. rad 25). Ukjent id: «Lastet ikke», henting «ukjent årsak», PDF-kontrollen ble ikke kjørt (skjermbilde 5). | Reelt verifisert (Chromium) |
| 30 | Egen fil uten å endre kode | `probeBrowser.mjs --link <lenke>` (eller `DRIVE_TEST_LINK`) kjører kontrollsiden mot en vilkårlig lenke og skriver et resultat der nøkkelen er skjult. Prøvd med den offentlige PNG-en og en falsk nøkkel. | Reelt verifisert |

Skjermbilder (ikke i repoet), i `/mnt/project-files/google-drive/bilder/`:

- `1-bildeutsnitt-fra-drive.png`: samme Drive-bilde i soner med ulikt format og
  utsnitt.
- `2-pdf-rasterisering.png` og `2-pdf-eksport-test.pdf`: det rasteriserte
  lerretet og PDF-en fra appens vei med JPEG og PNG (positivt tilfelle).
- `3-feilsituasjoner.png`: ukjent fil, video via usercontent, video via lh3
  (stillbilde) og delingslenke som bilde.
- `4-prototypeside.png`: prøvesiden etter en kjøring med JPEG-lenken.
- `5-kontrollside.png`: kontrollsiden med JPEG-lenken og falsk nøkkel, med og
  uten nøkkel.

## Breddevalg

`driveRequestFor(natural, occurrences)` i `driveImage.ts` bruker
`requiredSize` fra `src/domain/imageOptimization.ts`. Den bygger på
`displayScale` og `coverScale`, altså samme regel som bildeoptimaliseringen.
Geometrien er gjenbrukt, ikke kopiert. Et panel dekker rammen, så det er den
største av bredde- og høydeforholdet som avgjør, ganget med
`OPTIMIZATION_PIXEL_DENSITY` (2) og aldri over originalen. Bestillingen rundes
opp til et fast trinn (400, 800, 1600, 2400, 3200) slik at like behov treffer
samme adresse og hurtigbuffer.

- **Bredt foto i en smal, høy sone:** 3000×1000 i en 200×600-sone krever hele
  originalen (3000) og gir trinnet 3200. En regel som bare så på sonens
  bredde, ville bestilt 400 – omtrent en sjudel så skarpt.
- **PDF:** en hel slide er 1600 logiske piksler med `pixelRatio: 2`, samme
  tetthet som regelen. Den trenger 3200.
- **Øvre grense 3200:** et panorama på 8000×2000 som dekker en hel slide,
  krever 7200, men bestillingen kappes til 3200 (`capped: true`). Det blir
  mindre skarpt enn regelen krever: effektiv tetthet ca. 0,9 i stedet for 2.
  Hvor høyt lh3 faktisk går, og hvor lang tid det tar, er ikke målt.
- **Ulike bruk kan trenge ulike adresser:** scenen og presentasjonsmodus
  (rammen i logiske piksler), filmstripen (rammen ganget med miniatyrskalaen)
  og PDF-en kan lande i ulike trinn. Én felles adresse holder bare når alle
  bruk lander i samme trinn. Den største visningen av samme fil avgjør når den
  brukes flere steder i samme visning.

Alt dette er dekket av `driveImage.test.ts`, inkludert en generell løkke over
sone- og bildeformater mot `coverScale`.

## Når Drive-filen byttes ut

Eieren kan laste opp en ny versjon av samme fil i Drive, og den kan ha et annet
format. lh3 gir da det nye bildet under samme id. Regelen bør være:

- **Lagrede mål er autoritative.** Bredde, høyde og aspekt måles og lagres i
  referansen når eieren setter inn bildet. Utsnitt (`focus`), tekstflyt og
  aspekt i tekst bruker alltid de lagrede målene, aldri det som kommer fra
  Google ved visning. Layouten flytter seg derfor aldri fordi noen andre har
  endret en fil.
- **Avvik vises, men endrer ingenting.** Viser det dekodede bildet et annet
  aspekt enn det lagrede (utover ±1 px avrunding), tegnes det likevel inn i den
  lagrede rammen med `object-fit: cover`. I editoren får eieren en advarsel
  («Bildet i Drive er endret»). Er svaret ikke et rasterbilde, vises
  plassholder.
- **Bare eieren bekrefter.** Eieren kan godta det nye bildet, og da måles og
  lagres nye mål, eventuelt med nytt utsnitt. Det er en vanlig, angrebar
  redigering.
- **Ingen automatisk skriving.** Dokumentets metadata skrives aldri fordi en
  seer, en delt visning, presentasjonsmodus, PDF-eksport eller agentens
  forhåndsvisning har åpnet dekket.
- **Grense:** et bytte med *samme* aspekt kan ikke oppdages uten API-et.
  Drive API har felt som `version`, `modifiedTime` og `md5Checksum`, men om de
  er tilgjengelige med en API-nøkkel er ikke testet.

## Sikkerhet, personvern, kvoter, kostnader og vilkår

Kilder kontrollert 1.12.2026.

**Sikkerhet.** I lh3-varianten gjør Slaids ingen serverforespørsler mot Google.
Det gir ingen proxy, ingen SSRF-flate og ingen nøkkel å lekke.

- **Adressen** bygges bare av en validert referanse (`assertDriveReference`
  kaster for ugyldig id eller nøkkel) og en fast vert, aldri av brukerens
  tekst.
- **Svaret** vises som bilde. Bytes som skal i PDF-en, sjekkes som
  rasterbilde, med tidsavbrudd og maksimal størrelse. HTML fra Google tolkes
  aldri. SVG godtas ikke på denne veien.
- **Kontrollsiden** bruker en kopi av den delte lenketolkeren
  (`shared/driveLink.ts`) i ren nettleser-JS. Kopien testes for likhet med
  originalen på et korpus av lenker og 300 tilfeldige varianter.

**Personvern.** Seerens nettleser kontakter Google for hvert bilde, med sin
IP-adresse og brukeragent.

- Med `no-referrer` får Google ikke vite hvilken Slaids-side bildet vises på.
- Med anonym CORS og `credentials: 'omit'` sendes ingen
  Google-informasjonskapsler.
- Fil-id-en og eventuell delingsnøkkel står i den delte presentasjonen. Alle
  som får presentasjonen, kan derfor åpne filen i Drive, og det må brukeren få
  vite. Nøkler skal aldri logges eller sjekkes inn; prototypen skjuler dem
  (`redactUrl`).
- Fjernet tilgang slår ikke nødvendigvis igjennom med en gang (rad 28).

**Kvoter og kostnader.**

- **lh3** har ingen publisert kvote eller pris. Trafikken går fra hver seers
  nettleser.
- **Drive API**
  ([Usage limits](https://developers.google.com/workspace/drive/api/guides/limits)):
  - 1 000 000 kvoteenheter per minutt per prosjekt og 325 000 per bruker;
  - `alt=media` koster 200 enheter, metadata 5;
  - med en API-nøkkel deler alle seere prosjektets kvote, altså ca. 5 000
    bildenedlastinger per minutt totalt;
  - Standard Tier er gratis; fra 1.4.2027 strupes prosjekter utover
    Standard-grensene, og Scaled Tier blir betalt;
  - en daglig grense på 1 TiB utgående trafikk er varslet, men «not yet
    enforced».

**Vilkår og dokumentasjon.**

- [Google APIs Terms of Service](https://developers.google.com/terms) (sist
  endret 9.11.2021):
  - § 2(c): «You will only access (or attempt to access) an API by the means
    described in the documentation of that API.» lh3 er ikke et dokumentert
    API.
  - § 4(b)(1): nøkler skal holdes konfidensielle. En nettlesernøkkel er synlig
    for alle og må derfor begrenses.
  - § 5(e)(1): ingen bufring utover det hurtigbufferhodene tillater.
- [Google Terms of Service](https://policies.google.com/terms) (gjeldende fra
  30.7.2026): ikke «bypassing our systems or protective measures», og ingen
  automatisert tilgang i strid med maskinlesbare instruksjoner.
  - `drive.usercontent.google.com/robots.txt` er `Disallow: /`.
  - `drive.google.com/robots.txt` forbyr `/uc` og `/thumbnail`.
  - lh3 har ingen `robots.txt` (svarer `400`).
  - 403-svaret på forespørsler fra andre nettsteder (rad 7) er et slikt
    vern. Slaids skal ikke omgå det, verken i nettleseren eller med en server.
- [Create access credentials](https://developers.google.com/workspace/guides/create-credentials),
  avsnittet «API key credentials»:
  - «This authentication method is used to anonymously access publicly
    available data, such as Google Workspace files shared using the "Anyone on
    the Internet with this link" sharing setting.»
  - «Check that the API you want to use supports API keys before using this
    authentication method.»
  - «To prevent unauthorized use, we recommend restricting where and for which
    APIs the API key can be used.»
- [files.get](https://developers.google.com/workspace/drive/api/reference/rest/v3/files/get):
  - «Gets a file's metadata or content by ID.»
  - «If you provide the URL parameter `alt=media`, then the response includes
    the file contents in the response body.»
  - Referansen sier «Requires one of the following OAuth scopes:» (bl.a.
    `drive.readonly`, `drive.file`, `drive.metadata.readonly`) og nevner ikke
    API-nøkler. At `files.get` godtar en API-nøkkel for en offentlig fil,
    følger altså ikke direkte av referansen. Det må prøves, slik
    nøkkelsiden selv sier.
- [Drive API: files](https://developers.google.com/workspace/drive/api/reference/rest/v3/files):
  `thumbnailLink` er «A short-lived link … Typically lasts on the order of
  hours» og kan derfor aldri lagres. `imageMediaMetadata` gir `width`,
  `height` og `rotation`.
- [Drive API: resource keys](https://developers.google.com/workspace/drive/api/guides/resource-keys):
  nøkkelen sendes i hodet `X-Goog-Drive-Resource-Keys: fileId/resourceKey`.
  Dokumentasjonen nevner ikke `resourcekey=` i adresser.
- [Download and export files](https://developers.google.com/workspace/drive/api/guides/manage-downloads):
  filer kan ha nedlastingsbegrensninger (`capabilities.canDownload`,
  `downloadRestrictions`), og de skal respekteres.

## Beslutningsporter

**Kan avgjøres nå** (gjelder begge kandidatene):

- Innholdet lagrer en referanse: `provider`, `fileId`, eventuell `resourceKey`
  og målt `width`, `height` og `mimeType`. Aldri en Google-adresse, aldri
  bytes. Adressen bygges på ett sted ved visning, av en validert referanse.
- Bredden regnes med `requiredSize` (avsnittet «Breddevalg»).
- Alle Drive-forespørsler fra nettleseren bruker anonym CORS,
  `credentials: 'omit'` og `no-referrer`.
- Feil vises som plassholder, med kategorier. «Ukjent» (ikke lesbart svar,
  nettfeil, tidsavbrudd) skal aldri vises som «filen mangler».
- Lagrede mål er autoritative, og bare eieren bekrefter endringer.
- Serverens forhåndsvisning (`src/render/`) viser plassholder for Drive-bilder
  og sier det i advarslene. Slaids-serveren henter ikke Drive-bilder.
- `uc`, `drive.usercontent.google.com`, `thumbnail` og `/preview` brukes ikke,
  heller ikke til å sjekke om en fil finnes.

**Port 1 – valg av kandidat (Peder).** lh3 (udokumentert, ingen nøkkel) eller
Drive API med begrenset nøkkel (dokumentert, krever Google Cloud-prosjekt og
nøkkelhåndtering). Valget bør tas etter port 2 og 3. Uten et ja bygges ikke
Drive-bilder.

**Port 2 – manuell kontroll av lh3** med `kontroll.html` og egne filer (se
sjekklisten nederst). Følgende må være avklart før lh3 kan velges:

- Safari på iPhone og Mac, og Firefox;
- ekte delingsnøkkel;
- fil delt bare med bestemte personer (skal ikke vises);
- fjernet tilgang og slettet fil (hvor lenge vises den);
- «Hindre nedlasting»;
- byttet fil med annet aspekt;
- stort mobilbilde (tid, størrelse, EXIF);
- PNG med ekte gjennomsiktighet.

Hvis lh3 viser en fil som er delt bare med bestemte personer, eller ignorerer
«Hindre nedlasting», kan den ikke brukes.

**Port 3 – avgrenset test av Drive API med nøkkel.** Krever et eget godkjent
Google Cloud-prosjekt og en nøkkel begrenset til Drive API. Testen bruker bare
egne testfiler og tas bort etterpå. Den skal svare på:

- **Metadata:** `files.get` med `fields=mimeType,imageMediaMetadata,version,modifiedTime,md5Checksum,capabilities`
  for en offentlig fil. Hvilke felt kommer med en API-nøkkel?
- **Innhold:** `alt=media` fra nettleseren. Svarer det med CORS-hode, også
  ved feil (`403`/`404`), slik at kategoriene kan skilles?
- **Delingsnøkkel:** virker `X-Goog-Drive-Resource-Keys` fra nettleseren?
  Egendefinerte hoder utløser en CORS-preflight. Kan et `<img>` brukes i det
  hele tatt, eller må alt gå via `fetch` og `blob:`?
- **`no-referrer` mot nøkkelbegrensning:** en nøkkel begrenset til nettsteder
  kontrolleres etter `Referer`. Med `no-referrer` sendes det ikke, så de to
  kan være uforenlige. Det må måles, og valget dokumenteres.
- **Begrensninger og kvote:** blir «Hindre nedlasting» og begrenset deling
  respektert? Hva skjer ved kvoteoverskridelse?

**Port 4 – produktvilkår.** Brukeren får vite ved innsetting og deling at
bildet hentes fra Google hver gang, at mottakerne kan se lenken, og at
funksjonen kan slutte å virke. Det må finnes en måte å skru funksjonen av på
uten å ødelegge dekk (plassholder).

**Port 5 – eventuell serverhenting.** All henting fra Slaids-serveren, for
eksempel ekte bilder i agentens forhåndsvisning, krever en egen beslutning med
egen risikovurdering. Den foreslås ikke her.

## Anbefalt arkitektur (hvis port 1 gir ja)

Det endelige referanseformatet velges i etappe 3. Dette er et forslag som
holder begge kandidatene åpne.

**Referansen.** Innhold peker i dag på en fil med `assetId`
(`ImagePanel.assetId`, `assetId` i bildenoden i tekst, `ThemeLogo.assetId`),
og metadata ligger i `Presentation.assets` (`AssetRef`). La `AssetRef` kunne
være *ekstern*:
`external: { provider: 'google-drive', fileId, resourceKey? }`, med `width`,
`height` og `mimeType` målt ved innsetting og ingen bytes i lageret.

Da virker utsnitt, aspekt i tekst, kopiering, angre/gjenta og delte snapshots
uendret. Steder som jobber med *bytes*, må hoppe over eksterne filer:
bildeoptimalisering, deduplisering, opprydding, delingsendepunktet og
`.slaids`-eksport (som tar med referansen). Validering i domenet, også ved
import, REST og MCP, bruker `parseDriveLink`/`isDriveFileId`.

**Visning.** `AssetUrlSource` svarer for eksterne filer med adressen for
`driveRequestFor(natural, occurrences)`. Drive-bilder tegnes med
`crossorigin="anonymous"` og `referrerpolicy="no-referrer"` overalt. Feil gir
en plassholder med «Åpne i Drive», og for eieren «Bytt bilde».

**PDF i nettleseren.** `pageAssets` henter eksterne filer slik
`fetchImageBytes` i `kontrollCore.mjs` gjør: anonym CORS, `no-referrer`,
tidsavbrudd, maksimal størrelse og bytesjekk. Resultatet blir en
`data:`-adresse som for lagrede filer. Et bilde som ikke kan hentes, gir en
synlig plassholder og en melding som skiller «ukjent» fra «ikke et bilde».
Det skal ikke stoppe eksporten, og det skal ikke se ut som om bildet kom med.
Bruk aldri `thumbnail` (rad 8).

**Serverrendering og deling.** Forhåndsvisningen viser plassholder (port 5).
Det publiserte snapshotet tar med referansen, aldri bytes. Mottakerens
nettleser henter bildet selv.

**Agent-API (REST/MCP).** En operasjon som tar imot en Drive-lenke, tolker den
med samme domeneregel og lagrer referansen. Mål kan oppgis av klienten, eller
måles og bekreftes av eieren i editoren. Serveren henter ikke bildet. Ingen
API- eller MCP-endring er gjort i denne avklaringen.

**CSP.** Ingen endring nødvendig i dag. Får appen en CSP, må lh3 tillates i
`img-src` og `connect-src` (eller `https://www.googleapis.com` i
`connect-src` hvis port 3 velges).

**Video-id i bildedialogen.** lh3 gir et stillbilde fra en video (rad 25).
Dialogen må vise forhåndsvisningen og la eieren bekrefte. Med API-et kan
`mimeType` sjekkes.

## Forslag til etappe 3

1. Ta port 2 og, hvis ønsket, port 3. Velg deretter kandidat (port 1).
2. Utvid `AssetRef` med ekstern kilde, og la alle bildeveier håndtere den
   konsekvent. Oppdater planen og agentkontraktene.
3. «Fra Google Drive» i bildedialogen: lim inn lenke → forhåndsvisning med
   utsnitt → «Bruk bildet», med tydelig tekst om henting, synlighet og
   varighet.
4. Plassholdere og kategorier i editor, presentasjon, deling og PDF.
5. «Kontroller eksterne medier» i nettleseren, med samme kategorier som
   `fetchImageBytes`. For lh3 kan «finnes ikke» ikke skilles fra «ingen
   tilgang» eller nettfeil (rad 14), så svaret er «virker» eller «ukjent».
   Kontrollen gjelder en anonym bruker akkurat nå.
6. En plan for å skru funksjonen av, og en manuell sjekk av kandidaten før
   hver utgivelse.

## Manuell kontroll av Peder (1.12.2026)

Peder prøvde kontrollsiden (`images/kontroll.html`, lagt ut midlertidig i en
beskyttet forhåndsvisning på Vercel) i Chrome på Windows med et eget, stort
mobilbilde tatt på høykant. Dette er **reelt verifisert i en vanlig
nettleser**:

- Delt med «Alle med linken»: bildet ble vist både i vanlig vindu (innlogget)
  og i inkognito, via lh3 med anonym CORS og `no-referrer`.
- Bildet sto riktig vei (stående). Det første utkastet av siden viste bare
  utsnittet i en 16:9-ramme; siden viser nå også hele bildet og retningen.
- Satt til «Begrenset» og åpnet i inkognito rett etterpå: bildet ble **ikke**
  vist. lh3 viste altså ikke en fil uten offentlig tilgang i denne prøven.

Ikke kontrollert ennå: «PDF-lik kontroll» for dette bildet (ikke rapportert),
hvor lenge et bilde vises etter at tilgangen er fjernet når det allerede er
hentet (nettleserens hurtigbuffer, `max-age=86400`), «Hindre nedlasting»,
ekte gjennomsiktighet, delingsnøkkel, telefon og Safari.

## Må kontrolleres av Peder i egen nettleser

Bruk kontrollsiden `prototypes/google-drive/images/kontroll.html`. Den er én
statisk fil uten bygg og uten eksterne skript. Den er laget for en senere,
godkjent testutrulling og er **ikke publisert nå**. Lokalt kan den åpnes via
`node prototypes/google-drive/images/serve.mjs` (adressen `/kontroll.html`).

Lim inn en Drive-lenke. Siden viser:

- fil-id-en og om lenken har en delingsnøkkel (selve nøkkelen vises ikke);
- om bildet dekodes, og i hvilken størrelse;
- om lerretet kan leses;
- om hentingen gir et rasterbilde;
- en «PDF-lik» kontroll med negativ kontroll.

Har lenken en nøkkel, kjøres alt både med og uten nøkkel. Den valgfrie
«Feilsøking»-boksen prøver i tillegg med dine informasjonskapsler, merket
tydelig. Sjekklisten på siden:

1. Lenke delt med «Alle med linken», åpnet i en privat fane: «Bildet vises» og
   «PDF-lik kontroll» er grønne.
2. ~~Mobilbilde tatt stående vises riktig vei opp.~~ Gjort 1.12.2026 (riktig).
3. Stort bilde (20+ MP): noter tid og «Hentet»-størrelsen.
4. PNG med gjennomsiktig bakgrunn: bakgrunnen er fortsatt gjennomsiktig.
5. Eldre lenke med delingsnøkkel: noter forskjellen mellom «med nøkkel» og
   «uten nøkkel».
6. ~~Fil delt bare med bestemte personer: skal *ikke* vises.~~ Gjort
   1.12.2026 (ble ikke vist).
7. Fjern tilgangen, kontroller igjen straks og etter en time.
8. Filen satt til «Hindre nedlasting»: noter om den vises.
9. Gjentatt i Safari på iPhone og Mac.

Uten nettleser kan samme kontroll kjøres i Chromium med
`NODE_USE_ENV_PROXY=1 node prototypes/google-drive/images/probeBrowser.mjs --link '<lenke>'`.
Resultatet skrives uten nøkkel.
