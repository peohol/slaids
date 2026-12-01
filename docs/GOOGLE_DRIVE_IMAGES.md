# Bilder fra Google Drive – teknisk avklaring (etappe 2)

> **Status:** Avklaring og prototype, ikke produksjonskode. Gjelder
> `IMPLEMENTATION_PLAN.md` § 26.1, «Etappe 2: avklar Google Drive-video og
> -bilder», **bare bilder**. Video avklares for seg; ingenting her sier noe om
> Drive-video. Testet 1.12.2026.

Spørsmålet var om Slaids kan vise et bilde rett fra en vanlig delbar
Drive-lenke («Alle med linken»), uten å kopiere bildet inn i Slaids' lager, og
om det fungerer med beskjæring, miniatyrer, delte presentasjoner og
PDF-eksport – uten Google-innlogging, uten API-nøkkel og innenfor Googles
vilkår.

Prototypen ligger i [`prototypes/google-drive/images/`](../prototypes/google-drive/images/README.md).
Rå måledata ligger i `results/http.json` og `results/browser.json` der.

## Kort konklusjon og anbefaling

1. **Det finnes ingen dokumentert, nøkkelfri måte** å vise et Drive-bilde
   direkte på en annen nettside. Den dokumenterte veien er Drive API
   (`files.get` med `alt=media`), og den avviser forespørsler uten API-nøkkel
   eller OAuth (målt: `403 The request is missing a valid API key.`).
2. **Av de udokumenterte adressene virker bare én fullt ut i nettleseren:**
   `https://lh3.googleusercontent.com/d/<fil-id>=w<bredde>`. Den vises i
   `<img>`, kan hentes med CORS (`Access-Control-Allow-Origin: *`), gir et
   lesbart lerret, og bildet kom med i en PDF laget slik appen lager PDF
   (html-to-image + jsPDF). Det gjelder uten Google-innlogging, med
   tredjeparts informasjonskapsler blokkert og med `no-referrer`.
3. **`uc?export=view` og `drive.usercontent.google.com/download` virker ikke**
   fra en annen nettside. Google svarer `403` med en HTML-side på alle
   forespørsler som har `Sec-Fetch-Site: cross-site` – det hodet sender
   nettleseren alltid når Slaids henter noe fra Google. Det er altså ikke
   informasjonskapsler som stopper dem, slik det ofte påstås på nettet: en
   forespørsel uten dette hodet (curl, en server) får `200` og bildet.
4. **`drive.google.com/thumbnail?id=…&sz=w…` vises i `<img>`**, men
   omdirigeringen mangler CORS-hode. Lerretet blir da «tainted», og
   PDF-rasteriseringen feiler for hele siden. Den passer ikke for Slaids.
5. **Anbefaling:** Hvis Peder godtar at Slaids bygger på en udokumentert
   Google-adresse, er lh3-veien den eneste som oppfyller kravene uten
   API-nøkkel, server eller kopi. Da bør den bygges slik at bare fil-id-en
   (og eventuell delingsnøkkel) lagres, at adressen lages på ett sted ved
   visning, at feil gir en tydelig plassholder, og at brukeren får vite at
   funksjonen kan slutte å virke uten varsel. Hvis udokumentert ikke er
   akseptabelt, er alternativet Drive API med en begrenset API-nøkkel
   (alternativ c nedenfor). Det krever et Google Cloud-prosjekt og gir
   originalfilene uten nedskalering, og det er **ikke testet** her. En
   Slaids-server som henter bildene (alternativ d) anbefales ikke nå: den
   trengs ikke for lh3, og for `drive.usercontent.google.com` ville den gå
   rundt både et beskyttelsestiltak og `robots.txt` (`Disallow: /`).

Sammenligning av alternativene:

| Alternativ | Virker i nettleser (målt) | PDF/lerret | Dokumentert | Nøkkel/server | Vurdering |
| --- | --- | --- | --- | --- | --- |
| a. lh3 `…/d/<id>=w<N>` direkte | Ja | Ja | Nei | Nei | Anbefalt *hvis* udokumentert godtas |
| a2. `drive.google.com/thumbnail` | Bare som vanlig `<img>` | Nei | Nei | Nei | Forkastes |
| b. `uc?export=view` / `drive.usercontent…/download` | Nei (403) | Nei | Nei | Nei | Forkastes |
| c. Drive API `alt=media` med begrenset nøkkel | Ikke testet | Trolig (antakelse) | Ja | API-nøkkel i nettleseren | Eneste dokumenterte; krever Google Cloud-prosjekt |
| d. Slaids-server henter og videresender | Ikke bygget | Ja (antakelse) | Avhenger av kilde | Server | Ikke nå |

## Testoppsett

- **Dato:** 1.12.2026.
- **Nettleser:** Chromium 158.0.8127.36 (Playwright), hodeløs, ny og tom profil
  for hver kjøring – altså en annen bruker uten Google-innlogging.
- **Tredjeparts informasjonskapsler blokkert:** egen kjøring med
  Chromium-profilinnstillingen `profile.cookie_controls_mode = 1` (det samme
  som «Blokker tredjeparts informasjonskapsler» i innstillingene). Kontrollert
  ved at en innebygd Drive-ramme ikke fikk skrive en informasjonskapsel
  (`document.hasStorageAccess()` = `false`). Bryteren
  `--test-third-party-cookie-phaseout` ble også prøvd, men hadde ingen målbar
  virkning i denne versjonen og ble derfor ikke brukt.
- **Side:** en lokal prøveside på `http://127.0.0.1:<port>` (annen opprinnelse
  enn Google, som Slaids), med `html-to-image` 1.11.13 og `jsPDF` 4.2.1 fra
  `node_modules` – de samme versjonene appen bruker.
- **Nett:** skymiljø med utgående trafikk via en egress-proxy (datasenter-IP).
  Google kan svare annerledes til en vanlig hjemmeforbindelse eller mobilnett.
- **HTTP-sonder:** Node 22.23.5 `fetch`, uten informasjonskapsler og uten nøkkel.
- **Testfiler:** offentlige filer andre har delt med «Alle med linken» og omtalt
  på offentlige nettsider. Slaids eier dem ikke. Ingen av dem krever
  delingsnøkkel (resource key), og alle er små.

| Fil | Id | Original | Kilde |
| --- | --- | --- | --- |
| JPEG (foto) | `19Fx6pTBdS-ZkoucTCId2QZ0zVgmvOCom` | 600×600, 56 177 byte, progressiv, uten EXIF | [justin.poehnelt.com](https://justin.poehnelt.com/posts/google-drive-embed-images-403/) |
| PNG (grafikk) | `18onwpszLRsc62P92f7biat6ORbXtL7u4` | 600×400, 11 211 byte, RGBA men helt dekkende | [dev.to](https://dev.to/googleworkspace/embed-images-from-google-drive-in-your-website-11k6) |
| Video (ikke bilde) | `1ecsvqBpKI-YoILtv2bd0MmzQLj7ulyqu` | MP4, 3,3 MB | Testfil fra videoavklaringen |
| Finnes ikke | `1AbCdEfGhIjKlMnOpQrStUvWxYz012345` | – | Oppdiktet id i Drives format |

Kommandoene står i prototypens README: `probeHttp.mjs` og `probeBrowser.mjs`.

## Resultater

Nivåene betyr:

- **Reelt verifisert** = Reelt verifisert (Chromium i skymiljøet, ikke innlogget),
  eventuelt supplert med HTTP-sonden fra samme miljø.
- **Simulert** = etterlignet (f.eks. mobil-brukeragent i Chromium, eller en
  prøveside med samme hoder som Slaids, ikke selve Slaids).
- **Antakelse / ikke verifisert** = ikke testet; begrunnet antakelse.

| # | Hva | Resultat | Nivå |
| --- | --- | --- | --- |
| 1 | lh3 `=w<N>` som `<img>`, med og uten `crossorigin="anonymous"`, med og uten `referrerpolicy="no-referrer"` | Vises i alle fire varianter for JPEG og PNG. `naturalWidth/Height` er riktige. | Reelt verifisert |
| 2 | lh3 via `fetch` med CORS | `200`, `Access-Control-Allow-Origin: *`, bytene kan dekodes med `createImageBitmap`. | Reelt verifisert |
| 3 | Lerret og PDF med lh3 | Med `crossorigin` er lerretet lesbart (`toDataURL` virker); uten blir det «tainted», som ventet. Både appens vei (`fetch` → `data:`-adresse → html-to-image `toCanvas`, `pixelRatio: 2` → `jsPDF.addImage`) og direkte `src` ga bildet i PDF-en (piksler målt i lerretet, skjermbilde 2). Dette er en tro gjenskaping av `presentationPdf.tsx`, ikke selve appen. | Reelt verifisert |
| 4 | `uc?export=view` og `drive.usercontent.google.com/download?…&export=view` | Feiler som `<img>` (Chromium: `ERR_BLOCKED_BY_ORB`) og som `fetch` (CORS-feil). Rå svar i nettleseren: `403 text/html`. HTTP-sonden viser at det er hodet `Sec-Fetch-Site: cross-site` som utløser 403; `same-site`, `none` eller ingen `Sec-Fetch` gir `200 image/*`. Gjelder også `drive.google.com/uc` selv. | Reelt verifisert |
| 5 | `drive.google.com/thumbnail?id=…&sz=w1600` | Vises som vanlig `<img>` (302 til lh3). Med `crossorigin` eller `fetch` feiler den: 302-svaret fra `drive.google.com` har ikke CORS-hode. html-to-image feilet da for hele siden – én slik adresse ville stoppet hele PDF-eksporten. | Reelt verifisert |
| 6 | Delingslenken (`/file/d/<id>/view`) som bildeadresse | HTML-side, `<img>` feiler. Lenken brukeren limer inn må alltid gjøres om til en id. | Reelt verifisert |
| 7 | Tredjeparts informasjonskapsler blokkert | Samme resultat som 1–6, og PDF-rasteriseringen med lh3 virket. | Reelt verifisert |
| 8 | Side med `Referrer-Policy: no-referrer` (som Slaids' `/s/`) | Samme resultat som 1–6. | Simulert (prøveside med samme hode) |
| 9 | Mobil | iPhone 13-emulering (brukeragent, skjerm, berøring) i Chromium ga samme resultat. Ekte Safari/WebKit var ikke tilgjengelig. | Simulert |
| 10 | Safari, iPhone og Firefox | Forventes å oppføre seg likt for lh3 (vanlig CORS-bilde uten informasjonskapsler) og likt for usercontent (Safari sender `Sec-Fetch-*` fra versjon 16.4). | Antakelse / ikke verifisert |
| 11 | Oppløsning og bytes | Google skalerer aldri opp. Når bestilt bredde ≥ originalen (`=w1600`, `=w4000`, `=s0`, uten suffiks, `thumbnail&sz=w1000`), er bytene **identiske med originalen** (SHA-256 lik nedlastingen). `=w400` ble omkodet til 400 px bredde (JPEG 400×400, PNG 400×267). `thumbnail` uten `sz` gir 220 px. | Reelt verifisert (bare små filer) |
| 12 | Dimensjoner uten API-nøkkel | `naturalWidth/Height` etter dekoding i nettleseren stemmer med originalen når bildet ikke er nedskalert, og aspektforholdet følger med ved nedskalering (avrunding ±1 px). Pålitelige mål trenger altså ikke API-et; den *originale* oppløsningen for et stort bilde får man bare ved å be om en bredde større enn originalen. | Reelt verifisert (små filer) |
| 13 | Store bilder (20+ MP, 10+ MB) | Ikke testet: ingen offentlig stor testfil funnet. Ukjent om lh3 har en øvre grense, hvor lang tid omkodingen tar, og hva adressen uten suffiks gir. | Antakelse / ikke verifisert |
| 14 | EXIF-orientering (mobilbilder tatt på skrå) | Testfilene har ingen EXIF. Ukjent om lh3 snur bildet ved omkoding. | Antakelse / ikke verifisert |
| 15 | PNG-transparens | Originalen er RGBA, men uten gjennomsiktige piksler. `=w1600` gir originalbytene; `=w400` ble omkodet til RGB **uten alfakanal**. Om ekte gjennomsiktighet bevares ved nedskalering er ikke kjent – risiko for hvit/svart bakgrunn på logoer. | Delvis: observasjonen er reelt verifisert, konsekvensen er en antakelse |
| 16 | Beskjæring/utsnitt | Appens regler (`object-fit: cover` + `object-position` fra `focus`) virker uendret på lh3-bildet, i brede, smale og lave soner (skjermbilde 1). | Reelt verifisert (prøveside med samme CSS) |
| 17 | Miniatyrer/filmstripe | Ti `<img>` med samme adresse ga én nettverksforespørsel. lh3 svarer `Cache-Control: private, max-age=86400`. Ved ny navigering kom `=w400` fra diskbufferen, `=w1600` ble hentet på nytt (årsak ukjent). | Reelt verifisert |
| 18 | Mange forespørsler | 48 forespørsler mot lh3, fire samtidig, ga 48 × `200` på 1–2 s. Sier ingenting om grensene; brukere har rapportert ratebegrensning med mange `thumbnail`-bilder på én side ([GitHub-diskusjon](https://github.com/orgs/community/discussions/86986)). | Reelt verifisert (lite omfang); grenser ukjent |
| 19 | CSP | Slaids' app har **ingen CSP i dag** (verken i `vercel.json` eller `index.html`). Med en CSP-prøveside: lh3 trenger bare `https://lh3.googleusercontent.com` i `img-src` og `connect-src` (ingen omdirigering). `thumbnail` trenger i tillegg `https://drive.google.com`. | Reelt verifisert (prøveside) |
| 20 | Fil som ikke finnes | lh3: `500 text/html` (uten CORS-hode); usercontent/uc: `404 text/html`. I nettleseren: `<img>` feiler, `fetch` feiler. Kan vises som en tydelig plassholder (skjermbilde 3). | Reelt verifisert |
| 21 | Fil som ikke er et bilde (video) | lh3 gir et **stillbilde fra videoen** (JPEG 1280×720) som ser ut som et vanlig bilde. usercontent gir `video/mp4` (men er uansett blokkert i nettleseren). Uten API-et kan Slaids ikke se at filen er en video. Antakelse: en PDF eller et Google-dokument i Drive gir på samme måte et forhåndsbilde. | Reelt verifisert (video); antakelse (andre filtyper) |
| 22 | Drive API uten nøkkel | `files.get?alt=media`: `403 The request is missing a valid API key.` Metadata (`fields=imageMediaMetadata,…`): `403 Permission denied on the service.` | Reelt verifisert |
| 23 | Drive API med nøkkel fra nettleseren | Ikke testet (ingen nøkkel eller Google Cloud-prosjekt i oppdraget). | Antakelse / ikke verifisert |
| 24 | Delingsnøkkel (resource key) | En falsk `resourcekey` på en fil uten nøkkel ble ignorert (lh3, thumbnail og usercontent ga `200`). Om lh3 tar imot en ekte nøkkel som `?resourcekey=` er ukjent; ingen offentlig fil med nøkkel ble funnet. | Delvis verifisert; det viktige er en antakelse |
| 25 | Innlogget Google-bruker | Med `crossorigin="anonymous"` sender nettleseren ingen informasjonskapsler til Google, så en innlogget eier ser det samme som en anonym mottaker. | Antakelse / ikke verifisert |
| 26 | Fjernet tilgang, slettet fil, endret fil, nedlastingsbegrensning | Ikke testbart uten egne filer. Antakelse: lh3 gir samme feil som for en fil som ikke finnes; nettleseren kan likevel vise en bufret kopi i inntil 24 timer (`max-age=86400`); en oppdatert fil kan vises gammel like lenge. Ukjent om «Hindre nedlasting» stopper lh3. | Antakelse / ikke verifisert |

Skjermbilder (ikke i repoet): `/mnt/project-files/google-drive/bilder/`

- `1-bildeutsnitt-fra-drive.png` – samme Drive-bilde i soner med ulikt format og utsnitt.
- `2-pdf-rasterisering.png` og `2-pdf-eksport-test.pdf` – lerretet og PDF-en fra appens PDF-vei.
- `3-feilsituasjoner.png` – ukjent fil, video via usercontent, video via lh3 (stillbilde), delingslenke som bilde.
- `4-prototypeside.png` – prøvesiden etter en kjøring med JPEG-lenken.

## Begrensninger

- lh3-adressen er **udokumentert**. Google kan endre eller stenge den når som
  helst, slik `uc?export=view` sluttet å virke for innbygging rundt januar
  2024 ([Poehnelt](https://justin.poehnelt.com/posts/google-drive-embed-images-403/),
  [GitHub-diskusjon](https://github.com/orgs/community/discussions/86986)), og
  slik Google stengte webhotellet i Drive i 2016
  ([Google Workspace Updates](https://workspaceupdates.googleblog.com/2015/08/deprecating-web-hosting-support-in.html)).
- Alle tester er fra ett skymiljø med datasenter-IP, én Chromium-versjon og
  bare små testfiler. Store bilder, EXIF-orientering, ekte transparens, filer
  med delingsnøkkel, begrenset tilgang og ekte Safari er ikke testet.
- Prototypen gjenskaper appens CSS og PDF-vei; selve appen er ikke endret og
  ikke kjørt med et Drive-bilde.
- Ratebegrensningen for lh3 er ukjent og udokumentert.
- Uten nett vises ikke Drive-bilder (heller ikke i presentasjonsmodus), med
  mindre nettleseren har dem i bufferen.

## Sikkerhet, personvern, kvoter, kostnader og vilkår

Kilder kontrollert 1.12.2026.

**Sikkerhet.** Med lh3 direkte i nettleseren gjør Slaids ingen
serverforespørsler, så det er ingen proxy, ingen SSRF-flate og ingen nøkkel å
lekke. Adressen bygges av en validert fil-id (`shared/driveLink.ts`) og en fast
vert, aldri av brukerens tekst. Svaret vises som bilde (`<img>`, eller bytes som
sjekkes med `probeImageFormat` før de blir en `data:`-adresse i PDF-en); HTML
fra Google blir aldri tolket. SVG fra Drive skal ikke godtas på denne veien.

**Personvern.** Mottakerens nettleser kontakter Google for hvert bilde, med sin
IP-adresse og brukeragent. Med `referrerpolicy="no-referrer"` (målt at det
virker) får Google ikke vite hvilken Slaids-side bildet vises på, og med
`crossorigin="anonymous"` sendes ingen Google-informasjonskapsler. Fil-id-en
står i den delte presentasjonen, så alle som får presentasjonen, kan åpne
bildet i Drive – det må brukeren få vite (felles regel i § 26.1). Fjernet
tilgang slår ikke nødvendigvis igjennom med en gang: bufring i inntil 24 timer
(antakelse, se rad 26).

**Kvoter og kostnader.**

- lh3 og de andre udokumenterte adressene har ingen publisert kvote eller pris.
  Trafikken går fra hver seers nettleser, ikke fra Slaids. Én forespørsel per
  bilde og breddetrinn når nettleseren er varm (rad 17).
- Drive API
  ([Usage limits](https://developers.google.com/workspace/drive/api/guides/limits)):
  1 000 000 kvoteenheter per minutt per prosjekt og 325 000 per bruker; en
  nedlasting (`files.get` med `alt=media`) koster 200 enheter, en
  metadataforespørsel 5. Med en API-nøkkel uten OAuth deler alle seere
  prosjektets kvote: ca. 5 000 bildenedlastinger per minutt totalt. Standard
  Tier er gratis; fra 1.4.2027 strupes prosjekter utover Standard-grensene, og
  Scaled Tier blir betalt over en daglig gratisandel. Daglig utgående grense på
  1 TiB per prosjekt er varslet, men «not yet enforced». Feil ved overskridelse:
  `403 User rate limit exceeded` eller `429`.
- Slaids-server (alternativ d): Vercel-funksjoner svarer med høyst 4,5 MB uten
  strømming ([Vercel Functions Limits](https://vercel.com/docs/functions/limitations),
  oppdatert 24.8.2026), og prises etter CPU- og minnetid. Et originalfoto er
  ofte større enn 4,5 MB, så serveren måtte strømme eller skalere ned.

**Vilkår.**

- [Google APIs Terms of Service](https://developers.google.com/terms) (sist endret
  9.11.2021) § 2(c): «You will only access (or attempt to access) an API by the
  means described in the documentation of that API.» lh3 er ikke et API med
  dokumentasjon; Drive API er det. § 4(b)(1): nøkler skal holdes konfidensielle
  og ikke ligge i åpen kildekode – en nettlesernøkkel er synlig for alle, så den
  må begrenses til Drive API og Slaids' domener
  ([Google: best practices for API keys](https://support.google.com/googleapi/answer/6310037)).
  § 5(e)(1): ingen bufring utover det hurtigbufferhodene tillater.
- [Google Terms of Service](https://policies.google.com/terms) (gjeldende fra
  30.7.2026): ikke «bypassing our systems or protective measures», og ikke
  «using automated means to access content … in violation of the
  machine-readable instructions» (som `robots.txt`).
  `drive.usercontent.google.com/robots.txt` er `Disallow: /`, og
  `drive.google.com/robots.txt` forbyr `/uc` og `/thumbnail` (bare bestemte
  stier er tillatt). lh3 har ingen `robots.txt` (svarer `400`). En
  Slaids-server som henter fra usercontent for å komme rundt 403-vernet,
  vil derfor være vanskelig å forsvare. At en brukers nettleser viser et bilde
  brukeren selv har lenket til, er ikke automatisert innsamling, men lh3 er
  heller ikke lovet til slik bruk.
- [Drive API: Download and export files](https://developers.google.com/workspace/drive/api/guides/manage-downloads):
  nedlasting skal autoriseres med et scope som gir lesetilgang; filer kan ha
  nedlastingsbegrensninger (`capabilities.canDownload`, `downloadRestrictions`).
- [Drive API: files](https://developers.google.com/workspace/drive/api/reference/rest/v3/files):
  `thumbnailLink` er «A short-lived link … Typically lasts on the order of
  hours» – den kan aldri lagres i en presentasjon. `imageMediaMetadata` gir
  `width`, `height` og `rotation`.
- [Drive API: resource keys](https://developers.google.com/workspace/drive/api/guides/resource-keys):
  nøkkelen sendes i hodet `X-Goog-Drive-Resource-Keys: fileId/resourceKey`.
  Dokumentasjonen nevner ikke `resourcekey=` i adresser.

## Anbefalt arkitektur

Forslaget forutsetter at Peder godtar lh3-adressen (alternativ a). Det endelige
referanseformatet velges i etappe 3; dette er en anbefaling.

**Referansen.** Bilde-innhold peker i dag på en fil med `assetId`
(`ImagePanel.assetId` for `image` og `titled-image-card`, `assetId` i
bildenoden i tekst, `ThemeLogo.assetId`), og filens metadata ligger i
`Presentation.assets` (`AssetRef`). Enkleste konsekvente vei: la innholdet
fortsatt peke på en `assetId`, men la `AssetRef` kunne være *ekstern* – f.eks.
`external: { provider: 'google-drive', fileId, resourceKey? }`, `width`,
`height` og `mimeType` målt ved innsetting, og ingen bytes i lageret. Da
virker utsnitt, aspekt i tekst, `deckAssetIds`, kopiering, angre/gjenta og
delte snapshots uendret, og de stedene som jobber med *bytes* må hoppe over
eksterne filer: bildeoptimalisering, deduplisering, opprydding av foreldreløse
filer, delingsendepunktet som serverer filer, og `.slaids`-eksport (som tar med
referansen, ikke filen). Ingen adresse til Google lagres – bare id og nøkkel.
Validering i domenet (også ved import, REST og MCP) bruker
`parseDriveLink`/`isDriveFileId`.

**Visning.** `AssetUrlSource` (`src/state/assetSource.tsx`) får svare for
eksterne filer med `driveImageUrl(ref, driveRequestWidth(sonebredde))` fra
`prototypes/google-drive/images/driveImage.ts`. Breddetrinnene (400, 800, 1600,
2400, 3200) og tetthetsregelen `OPTIMIZATION_PIXEL_DENSITY` gjør at scene,
filmstripe og presentasjonsmodus treffer samme adresse og bufferen. Drive-bilder
tegnes med `crossorigin="anonymous"` og `referrerpolicy="no-referrer"`
overalt. Feil (`onerror`) gir en tydelig plassholder med «Åpne i Drive», og for
eieren «Bytt bilde».

**Beskjæring og tekstflyt.** Uendret: `object-fit: cover` med `focus`. Aspektet
lagres i referansen ved innsetting, målt fra det dekodede bildet. Den originale
oppløsningen er bare kjent hvis man ber om en bredde større enn originalen; for
utsnitt og tekstflyt er aspektet nok.

**Miniatyrer/filmstripe.** Samme `SlideView` og derfor samme adresse: ingen
ekstra forespørsler. Et dekk med 100 Drive-bilder gir omtrent 100 forespørsler
per seer ved første visning (`distinctDriveImageRequests`).

**PDF i nettleseren.** `pageAssets` i `src/ui/export/presentationPdf.tsx`
henter eksterne filer med `fetch` (CORS) fra lh3, sjekker bytene med
`classifyDriveImageResponse` og lager `data:`-adresser som for lagrede filer.
Bruk et større trinn enn skjermen (f.eks. 2400) for skarphet. Et bilde som ikke
kan hentes, skal gi en synlig plassholder i PDF-en, ikke stoppe hele eksporten
(i dag kaster `pageAssets` ved manglende fil). Bruk aldri `thumbnail`-adressen:
den stopper html-to-image for hele siden (rad 5).

**Serverrendering (agentens forhåndsvisning, `src/render/`).** Den henter i dag
bare Slaids' egne filer som `data:`-adresser, og siden den laster, henter
ingenting selv. Første versjon: vis en plassholder for Drive-bilder i
forhåndsvisningen og si det i advarslene. Hvis det senere trengs ekte bilder
der, kan serveren hente fra lh3 med streng begrensning: bare
`lh3.googleusercontent.com`, ingen omdirigeringer, kontroll av IP mot interne
nettverk, tidsavbrudd, maksimal størrelse, bytesjekk, ingen lagring. Ikke fra
`drive.usercontent.google.com`.

**Deling.** Det publiserte snapshotet tar med referansen (id + nøkkel), aldri
bytes. Delingsendepunktet skal ikke servere eller videresende Drive-bilder;
mottakerens nettleser henter dem selv. Brukeren skal ved innsetting og deling
få vite at lenken blir synlig for mottakerne.

**Agent-API (REST/MCP).** En operasjon som tar imot en Drive-lenke, tolker den
på serveren med samme domeneregel, og lagrer referansen. Serveren trenger ikke
hente bildet. Mål (bredde/høyde) kan oppgis av klienten eller måles første gang
editoren viser bildet.

**CSP.** Ingen endring nødvendig i dag (appen har ingen CSP). Får appen en CSP,
må `img-src` og `connect-src` tillate `https://lh3.googleusercontent.com` – og
ikke flere Google-verter.

**Video-id i bildedialogen.** lh3 gir et stillbilde fra en video. Uten API-et
kan ikke Slaids se forskjell, så dialogen må vise forhåndsvisningen og la
brukeren bekrefte. Med en API-nøkkel kunne `mimeType` sjekkes.

## Forslag til etappe 3

1. **Beslutning først:** Peder velger mellom lh3 (udokumentert, ingen nøkkel) og
   Drive API med nettlesernøkkel (dokumentert, Google Cloud-prosjekt, kvote).
   Uten et ja til ett av dem bør Drive-bilder ikke bygges.
2. Kjør punktene i «Må kontrolleres av Peder» før implementering, særlig store
   bilder, EXIF og Safari.
3. Utvid `AssetRef` med ekstern kilde, og la alle bildeveier håndtere den
   konsekvent (visning, PDF, deling, `.slaids`, optimalisering, dedup,
   opprydding). Oppdater § 26, § 33.1 og agentkontraktene.
4. «Fra Google Drive» i bildedialogen ved siden av opplasting: lim inn lenke →
   forhåndsvisning med utsnitt → «Bruk bildet». Tydelig tekst om at bildet
   hentes fra Google hver gang, at mottakere ser lenken, og at funksjonen kan
   slutte å virke.
5. Plassholder ved feil, i editor, presentasjon, deling og PDF.
6. «Kontroller eksterne medier»: hent hvert Drive-bilde i et lite trinn
   (`=w400`) med CORS. Bilde → bekreftet; HTML/feilstatus → bekreftet feil;
   nettverksfeil → ukjent. Si tydelig at kontrollen gjelder en anonym bruker
   akkurat nå.
7. Overvåk at lh3-adressen fortsatt virker (f.eks. en manuell sonde før
   utgivelser), og ha en plan for å skru funksjonen av uten å ødelegge dekk.

## Må kontrolleres av Peder i egen nettleser

Bruk prøvesiden (`node prototypes/google-drive/images/serve.mjs`, åpne
adressen) eller lim adressene rett inn i en privat fane uten å være logget inn.
Bytt `ID` med fil-id-en fra lenken.

1. **Safari på iPhone og Mac:** åpne en side med
   `<img src="https://lh3.googleusercontent.com/d/ID=w1600">` (prøvesiden) og
   se at bildet vises og at PDF-testen nederst sier «kom med».
2. **Eget foto fra Drive, 20+ MP, tatt på mobil stående:** del med «Alle med
   linken». Sjekk at `…/d/ID=w1600` og `…/d/ID=w3200` vises riktig vei opp,
   hvor stor filen blir, og hva `…/d/ID` uten suffiks gir.
3. **PNG-logo med gjennomsiktig bakgrunn:** sjekk at bakgrunnen fortsatt er
   gjennomsiktig i `=w400` og `=w1600`.
4. **Begrenset tilgang:** samme fil delt bare med bestemte personer – skal ikke
   vises i en privat fane (og heller ikke for deg innlogget, siden Slaids ikke
   sender informasjonskapsler).
5. **Eldre fil med delingsnøkkel** (lenke med `resourcekey=`): virker
   `…/d/ID=w1600?resourcekey=NØKKEL` i en privat fane?
6. **Fjern tilgangen etterpå** (eller slett filen): hvor lenge vises bildet
   fortsatt i en fane som har sett det, og i en ny privat fane?
7. **Bytt bildet i Drive** (ny versjon av samme fil): når vises den nye?
8. **«Hindre nedlasting, utskrift og kopiering»** på filen: vises den fortsatt?
