# Video fra Google Drive – teknisk avklaring

Avklaring for `IMPLEMENTATION_PLAN.md` § 26.1, etappe 2, **bare video**
(bilder fra Drive er avklart separat, i `docs/GOOGLE_DRIVE_IMAGES.md`).
Spørsmålet var om Slaids kan spille av en video fra en vanlig delbar
Drive-lenke («Alle med linken») uten at seeren er logget inn i Google, hvilke
avspillingskontroller som kan støttes, og hvor mye av dagens videofunksjon
(YouTube og Vimeo) som kan gjenbrukes.

Ingenting her er produksjonskode. Prototypen, prøveskriptet og en
kontrollside ligger i `prototypes/google-drive/video/` (se README der). Ingen
API-nøkkel, Google Cloud-prosjekt, proxy, utrulling eller endring i
Vercel/Supabase er brukt.

> **Etappe 3 (bygget):** anbefalingen under er nå bygget i Slaids, med Drives
> spiller bare på større skjermer og «Åpne i Google Drive» på telefon. Hva som
> ble bygget, står i `IMPLEMENTATION_PLAN.md` § 26.1, «Etappe 3 – Drive-video».
> Prototypene her er beholdt som referanse; produksjonskoden er
> `src/domain/googleDrive.ts`, `src/ui/video/DriveVideoFrame.tsx` og
> `src/ui/video/videoPlayers.ts`.

## Kort konklusjon og anbefaling

**Kan besluttes nå:** en *begrenset* Drive-video er lovende og kan bygges inn
i den eksisterende videofunksjonen. **Gjenstår før produksjon:** praktisk
akseptanse i ekte nettlesere og med egne filer (se siste avsnitt).

- **Den anbefalte rammen er prøvd samlet og virker.** Drives egen spiller
  (`https://drive.google.com/file/d/ID/preview`) i en ramme med sandkasse
  `allow-scripts allow-same-origin`, `allow="fullscreen"`,
  `referrerpolicy="no-referrer"`, på en delingsside med
  `Referrer-Policy: no-referrer`, i en profil med tredjeparts
  informasjonskapsler blokkert og uten Google-innlogging: avspilling,
  pause/fortsett, +10 s, lyd av/på, fullskjerm, fjerning og ny innsetting
  virket, og en fil som ikke finnes ga Drives egen feilside. Det gjelder
  desktop og emulert telefon.
- **Minste tillatelser er funnet.** Delegeringen kan begrenses til bare
  `fullscreen` (uten `autoplay`, `encrypted-media` og
  `picture-in-picture`), og sandkassen til `allow-scripts allow-same-origin`
  (uten popup og `allow-presentation`). Det eneste som forsvinner, er Drives
  «Pop-out»-knapp; Slaids har sin egen «Åpne i Google Drive». Uten
  `allow-same-origin` spilte Drive ikke av.
- **Bare Drives egne kontroller.** Drive har ingen dokumentert spiller-API:
  Slaids kan ikke styre start, slutt, automatisk start eller lyd, og får
  ingen hendelser eller feilmeldinger. Når sliden forlates, fjernes rammen.
- **Selve filen kan ikke spilles i Slaids' eget `<video>`.** Google svarer
  403 når nettleseren sier at forespørselen kommer fra et annet nettsted, og
  nedlastingsadressene er udokumenterte. Drive API med nøkkel er ikke
  nødvendig for video og er ikke prøvd. Ingen strømmeproxy.
- **Liten flate klipper spilleren.** I denne Drive-versjonen i Chromium ble
  spilleren klippet i rammer mindre enn omtrent 320 × 300 CSS-piksler (bl.a.
  en 16:9-flate på telefon på høykant). Det er en observasjon, ikke en
  garanti; små flater bør bruke «Spill av større».

## Testoppsett

- **Dato:** 1.12.2026.
- **Miljø:** Claudes skymiljø (datasenter), utgående trafikk via proxy.
  Chromium 158.0.8127.36 fra Playwright, headless, ny ren profil for hver
  prøve – altså en seer som **ikke er logget inn i Google**. Node 22.
  Chromium her kan spille H.264/AAC (`canPlayType` = `probably`), og
  nettleseren krever brukerhandling for lyd (en stille lydfil uten klikk ble
  avvist med `NotAllowedError`), så prøvene uten `autoplay` er meningsfulle.
  Drive svarte normalt; det var ikke robotvern slik YouTube har vist herfra.
- **Oppsett:** to lokale servere, så origin, avsender og CSP oppfører seg som
  i Slaids: appen på `http://127.0.0.1:4810` (delingssiden `/s/<token>` med
  `Referrer-Policy: no-referrer`) og en simulert avspillingsvert på
  `http://localhost:4811` med hodene `vercel.json` gir `video-player.html` og
  CSP-en fra den ekte filen. «Tredjeparts informasjonskapsler blokkert» er
  Chromes egen innstilling (`profile.cookie_controls_mode = 1`), kontrollert
  med en testkake fra et annet nettsted som ble lagret i en vanlig profil,
  men ikke i den blokkerende.
- **Testfil:** en offentlig mp4 (3,25 MB, 1:29) som **tilhører noen andre**,
  funnet på en offentlig nettside: `1ecsvqBpKI-YoILtv2bd0MmzQLj7ulyqu`
  ([kilde](https://sites.dartmouth.edu/billtest/2020/04/03/test-of-video-on-google-drive)).
  En oppdiktet id med riktig form ble brukt for «filen finnes ikke». Ingen
  fil med begrenset tilgang, ingen fil som krever `resourcekey` og ingen stor
  fil var tilgjengelig.
- **Måling:** Playwright leser innholdet i Drives rammer for å måle
  avspillingen (tid, pause, lyd) og klikker med mus på knappenes plass.
  Det kan bare testverktøyet; en ekte Slaids-side kan ikke se inn i rammen.
- **Kjøring:** `node prototypes/google-drive/video/probe.mjs`; resultatene
  ligger i `prototypes/google-drive/video/results.json`
  (`recommended` er hovedprøven, `permissions` tillatelsene).
- **Skjermbilder** (for Peder, ikke i repoet), i
  `/mnt/project-files/google-drive/video/`:
  `01-anbefalt-ramme-for-avspilling`, `02-anbefalt-ramme-med-kontroller`,
  `03-anbefalt-fil-finnes-ikke`, `04-anbefalt-pixel7-staende`,
  `05-anbefalt-pixel7-liggende`, `06-kontrollside`,
  `07-anbefalt-liten-sone-240x135`, `08-vert-med-dagens-csp-blokkerer-drive`.

Nivåer i tabellene: **Reelt verifisert** = reelt verifisert (Chromium i
skymiljøet, ikke innlogget). **Simulert** = Chromium med emulert telefon,
ikke en ekte telefon eller Safari. **Antakelse** = antakelse / ikke verifisert.

## Hovedresultat: den anbefalte rammen samlet

Alt i denne tabellen er kjørt i **én** oppsetning: delingsside med
`Referrer-Policy: no-referrer`, rammen med `sandbox="allow-scripts
allow-same-origin"`, `allow="fullscreen"` og `referrerpolicy="no-referrer"`,
tredjeparts informasjonskapsler blokkert, ren profil.

| Hva | Resultat | Nivå |
|---|---|---|
| Lasting og avspilling, desktop 800 × 450 | `/preview` svarte 200; ett klikk startet videoen, tiden gikk etter ca. 2,6 s. | Reelt verifisert |
| Pause og fortsett (Drives knapp) | Pauset, og startet igjen. | Reelt verifisert |
| Spoling +10 s | 5,6 → 16,8 s. | Reelt verifisert |
| Lyd av og på | `muted` ble sann og så usann. | Reelt verifisert |
| Fullskjerm | Drives knapp ga fullskjerm; rammen ble fullskjermelementet i siden. | Reelt verifisert |
| «Pop-out» | Klikket gjorde ingenting (ingen ny fane), som forventet uten popup i sandkassen. | Reelt verifisert |
| Avsender og delingstoken | Ingen `Referer` til Drive. Tokenet i sideadressen nådde aldri noen Google-vert (alle forespørsler kontrollert). | Reelt verifisert |
| Informasjonskapsler | Google forsøkte å sette `NID`; ingen ble lagret. | Reelt verifisert |
| Rammen fjernes (sliden forlates) | Ingen Google-rammer eller `<video>` igjen, null forespørsler til Google de neste 4 s. | Reelt verifisert |
| Rammen settes inn igjen | Drive viser forhåndsbildet, starter ikke av seg selv, posisjonen er glemt. | Reelt verifisert |
| Fil som ikke finnes | `/preview` svarte 400 og viste «Sorry, unable to open the file at this time.» Rammens `load`-hendelse kom likevel, så appen ser ingen forskjell. | Reelt verifisert |
| Liten sone 240 × 135 | Spiller, men Drives indre spiller var 320 × 300 og ble klippet. | Reelt verifisert |
| Pixel 7 stående, 16:9-flate 412 × 232 | Spiller etter ett trykk; indre spiller 412 × 300, klippet. | Simulert |
| Pixel 7 liggende, 732 × 412 | Spiller etter ett trykk; ikke klippet. | Simulert |
| Skjult fane | Kunne ikke prøves: siden forble `visible` i headless Chromium. Slaids kan uansett ikke pause Drive, bare fjerne rammen. | Antakelse |

## Minste tillatelser

Samme samlede oppsetning, bare sandkasse og `allow` endret. «Alt virket» =
avspilling, pause, fortsett, +10 s, lyd av/på og fullskjerm.

| Sandkasse | `allow` | Resultat | Nivå |
|---|---|---|---|
| som videoverten (`allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox`) | `autoplay; encrypted-media; picture-in-picture; fullscreen` (+ `allowfullscreen`) | Alt virket; «Pop-out» åpnet `/view` i ny fane. | Reelt verifisert |
| som videoverten | `encrypted-media; picture-in-picture; fullscreen` | Alt virket; «Pop-out» åpnet. | Reelt verifisert |
| som videoverten | `fullscreen` | Alt virket; «Pop-out» åpnet. | Reelt verifisert |
| som videoverten | ingen | Alt unntatt fullskjerm. | Reelt verifisert |
| `allow-scripts allow-same-origin allow-presentation allow-popups` | `fullscreen` | Alt virket; «Pop-out» åpnet `/view` (i sandkasse). | Reelt verifisert |
| `allow-scripts allow-same-origin allow-presentation` | `fullscreen` | Alt virket; «Pop-out» gjorde ingenting. | Reelt verifisert |
| **`allow-scripts allow-same-origin`** | **`fullscreen`** | **Alt virket; «Pop-out» gjorde ingenting. Anbefalt.** | Reelt verifisert |
| `allow-scripts` (opak origin) | `fullscreen` | Spilte ikke av: Googles egne forespørsler ble avvist (CORS fra origin `null`, `ERR_BLOCKED_BY_RESPONSE.NotSameSite`). | Reelt verifisert |

`allow-same-origin` gir Drive-rammen **Drives** origin, ikke Slaids'; rammen
kan fortsatt ikke lese Slaids' dokument, navigere Slaids eller åpne vinduer.
Om en eldre nettleser eller Safari trenger mer, er ikke prøvd.

## Øvrige resultater

Enkeltvariable prøver fra første runde (uten sandkasse eller med andre
tillatelser) og prøver av alternativer. De er kjørt på nytt 1.12.2026.

| # | Hva | Resultat | Nivå |
|---|---|---|---|
| 1 | `/preview` uten sandkasse, `no-referrer` eller `strict-origin-when-cross-origin` | Spiller. Med den siste får Drive bare appens origin. | Reelt verifisert |
| 2 | `/view` i ramme | Kan ikke rammes inn (`X-Frame-Options: SAMEORIGIN`). | Reelt verifisert |
| 3 | Via simulert avspillingsvert med dagens CSP | Blokkeres («Framing 'https://drive.google.com/' violates … frame-src»), ingen kontakt med Drive. | Reelt verifisert |
| 4 | Via vert med `https://drive.google.com` lagt til i `frame-src` | Spiller; Drive ser bare vertens origin. | Reelt verifisert |
| 5 | Kontroller som var **synlige**, men **ikke prøvd** | Tidslinje (et klikk ga ikke et entydig hopp – ikke konkludert), −10 s, volumglidebryter, teksting, hastighet (1x), innstillinger, transkripsjon. Tastatursnarveiene ga ingen virkning i headless-prøven. | Reelt verifisert (synlighet); funksjon ikke prøvd |
| 6 | Dokumentert JS-API / `postMessage` for Drives spiller | Ingen funnet. Drive bruker internt en YouTube-ramme (`youtube.googleapis.com/embed`, `controls=0`) som snakker med `drive.google.com`, ikke med siden rundt. | Antakelse (dokumentasjonssøk) |
| 7 | `?autoplay=1` | Ingen kontrakt: startet uten klikk i noen kjøringer, i andre bare forhåndslastet. | Reelt verifisert (at den er upålitelig) |
| 8 | `?t=30` og `#t=30` | Startet på 30 s etter klikk. Udokumentert – ikke en kontrakt. | Reelt verifisert |
| 9 | `?start=30`, `?mute=1` | Ingen virkning. | Reelt verifisert |
| 10 | `resourcekey` | En oppdiktet nøkkel på en offentlig fil hindret ikke avspilling, også når den ble gitt som egen lenke (`DRIVE_LINK`). En fil som faktisk krever nøkkel er ikke prøvd. Googles side dokumenterer nøkkelen for API-et (hodet `X-Goog-Drive-Resource-Keys`), ikke formen i `/preview`-adressen. | Delvis reelt verifisert; resten antakelse |
| 11 | iPhone 14-størrelse (390 × 219, berøring, Chromiums egen brukeragent, ikke Safari) | Spiller, klippet som Pixel 7 stående. | Simulert |
| 12 | `<video>` mot `drive.usercontent.google.com/download?…&export=view`, `drive.google.com/uc?export=view` og `uc?export=download`, med og uten `crossorigin` | Feiler alle (`ERR_BLOCKED_BY_ORB` eller CORS-feil). Samme adresse hentet uten nettleserens hoder gir 206 `video/mp4` med `Accept-Ranges: bytes`; med hodene Chromium sender for video på et annet nettsted (`Sec-Fetch-Site: cross-site`) svarer Google **403 HTML**. | Reelt verifisert |
| 13 | Er nedlastingsadressene dokumentert? | Ikke funnet i Drive-dokumentasjonen. Google Workspace Developers skrev i januar 2024 at `uc?export=view` hadde sluttet å virke for innbygging av bilder ([innlegg](https://justin.poehnelt.com/posts/google-drive-embed-images-403/)). | Antakelse (dokumentasjonssøk) |
| 14 | Drive API v3 uten nøkkel | `files/ID?alt=media`: 403 «The request is missing a valid API key.» Metadata: 403 «Permission denied on the service.» | Reelt verifisert |
| 15 | Drive API med nøkkel | Ikke prøvd (ingen nøkkel i dette arbeidet). | Antakelse |
| 16 | Store filer (> 100 MB) | Googles virusskanning har en grense på 100 MB; om Drives spiller påvirkes, er ikke prøvd. | Antakelse |
| 17 | Mye trafikk på én fil | Google kan midlertidig sperre en fil («Too many users have viewed or downloaded this file recently»), vanligvis i inntil 24 timer. | Antakelse (Googles hjelpeside) |
| 18 | Formater | Hjelpesiden lister WebM, MPEG4, 3GPP, MOV, AVI, MPEGPS, WMV, FLV, MTS og OGG og maks 1920 × 1080 avspilling. Bare mp4/H.264 er prøvd. | Antakelse (unntatt mp4) |
| 19 | Kontakt med Google før avspilling | Bare å laste rammen kontaktet 11 verter: `drive.google.com`, `www.gstatic.com`, `fonts.googleapis.com`, `fonts.gstatic.com`, `apis.google.com`, `ssl.gstatic.com`, `play.google.com`, `ogads-pa.clients6.google.com`, `youtube.googleapis.com`, `content-workspacevideo-pa.googleapis.com`, `www.google.com`. Ved avspilling i tillegg `jnn-pa.googleapis.com`, `video.google.com` og `*.c.drive.google.com`. Plassholderen alene kontaktet ingen. | Reelt verifisert |
| 20 | Innlogget seer | Sender trolig sine Google-kaker med (med mindre tredjeparts kaker er blokkert), så visningen kan knyttes til kontoen. | Antakelse |
| 21 | Kontrollsiden (`kontroll.html`) | Åpnet både som fil og fra en server med `no-referrer`: gyldig lenke, anbefalt ramme, ingen avsender, avspilling etter klikk, «Fjern» etterlot ingen Google-rammer. | Reelt verifisert |

## Begrensninger

- **Ingen styring fra Slaids:** ingen start/slutt, automatisk start, lyd av
  fra start, pause ved skjult fane, ferdig-hendelse eller feilmelding. Slaids
  kan bare laste og fjerne rammen.
- **Ingen tilgjengelighetskontroll:** rammen sier aldri om filen mangler
  eller er sperret. En «Kontroller eksterne medier»-handling må merke
  Drive-video som «ukjent». Ingen serverhenting av `/preview` for å avgjøre
  dette.
- **Klipping i små flater:** observert grense omtrent 320 × 300 CSS-piksler i
  én Drive-versjon i Chromium – ikke dokumentert og ikke garantert. Høyere
  enn dagens felles grense på 200 × 200 (`MIN_PLAYER_CSS_PX`).
- **Ingen personvernforbedret modus** tilsvarende `youtube-nocookie.com` eller
  Vimeos `dnt` er funnet.
- **Drives grensesnitt følger med:** «Pop-out»-knappen vises, men gjør
  ingenting i den anbefalte sandkassen.
- **Stabilitet:** `/preview` («Bygg inn element») er en produktfunksjon, ikke
  et versjonert API, og Google har tidligere endret Drive-adresser for
  innbygging.
- **Testdekning:** én offentlig mp4 fra noen andre; ingen begrenset fil,
  ingen `resourcekey`-fil, ingen stor fil, ingen ekte telefon, ingen Safari
  eller Firefox og ingen innlogget seer.

## Sikkerhet, personvern, kvoter, kostnader og vilkår

Kilder kontrollert 1.12.2026.

- **Isolasjon:** Drive-rammen er på Googles origin, så Googles kode kan ikke
  lese Slaids' dokument, delingstoken, innlogging eller lagring. Slaids laster
  ingen Google-skript i sitt eget dokument. Sandkassen `allow-scripts
  allow-same-origin` hindrer navigering av Slaids, popup, skjemaer og
  nedlastinger fra rammen; `allow="fullscreen"` er den eneste delegeringen.
- **Avsender:** med `referrerpolicy="no-referrer"` får Google verken
  delingslenken eller Slaids' origin (verifisert i hovedprøven).
- **Adresser bygges bare fra en validert referanse** (fil-id og eventuell
  nøkkel), aldri fra innlimt tekst; se `driveVideo.ts` og den felles
  lenketolkingen i `prototypes/google-drive/shared/driveLink.ts`.
- **Deling gir tilgang til filen:** fil-id-en (og en eventuell `resourcekey`)
  er selve tilgangen for en «Alle med linken»-fil. Den lagres i dekket og
  følger med til alle som får presentasjonen, også i delte øyeblikksbilder og
  `.slaids`-filer. Mottakere kan åpne filen i Drive, også etter at
  delingslenken i Slaids er slått av. Dialogen må si det, som for Vimeos
  unoterte videoer.
- **Personvern og samtykke:** å laste rammen kontakter mange Google-verter og
  forsøker å sette informasjonskapsler. Samme regel som for YouTube og Vimeo:
  ingen kontakt før seeren har valgt å spille av videoer fra
  **Google Drive** (eget samtykke). Ingen eksterne miniatyrbilder i
  plassholderen.
- **Kvoter og kostnader med `/preview`:** ingen nøkkel, ingen kvote for
  Slaids og ingen trafikk gjennom Slaids. Google kan midlertidig sperre en
  populær fil
  ([Drive-hjelp: Last ned en fil](https://support.google.com/drive/answer/2423534?hl=en)).
- **Drive API:** Google dokumenterer API-nøkler for anonym tilgang til
  offentlig lenkedelte Workspace-filer
  ([Create access credentials](https://developers.google.com/workspace/guides/create-credentials)).
  For video er det ikke nødvendig, fordi Drives spiller virker uten nøkkel, og
  det er ikke prøvd. Hvis det en gang vurderes (for eksempel for en egen
  spiller): nøkkelen ville stå i adressen til `<video>` og være synlig for
  alle seere; [Googles API-vilkår](https://developers.google.com/terms)
  § 4b.1 sier «You will keep your credentials confidential»; nettsteds­begrensning
  av nøkkelen bygger på `Referer`, som delingssidene ikke sender, og `<video>`
  har ikke eget `referrerpolicy`-attributt
  ([API-nøkler](https://docs.cloud.google.com/docs/authentication/api-keys)).
  Bruken er gratis i «Standard Tier» innenfor 1 000 000 kvoteenheter per
  minutt per prosjekt og 325 000 per bruker (nedlasting 200 enheter)
  ([Drive API-grenser](https://developers.google.com/workspace/drive/api/guides/limits)).
  Om Google sperrer `alt=media` på tvers av nettsteder slik nedlastings­adressene
  gjør, er ukjent.
- **Vilkår for `/preview`:** Googles API-vilkår gjelder ikke når ingen API
  brukes. Google Workspace Developers anbefaler «Open in new window» →
  «Embed item…» (som gir `/preview`-rammen) for andre filer enn bilder
  ([11.1.2024](https://dev.to/googleworkspace/embed-images-from-google-drive-in-your-website-11k6)).
  Vi fant ingen vilkår som forbyr å bygge inn en fil eieren selv har delt
  offentlig. Dette er ikke en juridisk vurdering.
- **Andre kilder:**
  [Resource keys](https://developers.google.com/workspace/drive/api/guides/resource-keys),
  [Store & play video in Google Drive](https://support.google.com/drive/answer/2423694?hl=en),
  [Drive-sikkerhet](https://support.google.com/drive/answer/141702?hl=en)
  («There's a 100MB scanning limit»).

## Anbefalt arkitektur

Drive blir en tredje leverandør i den **samme** videofunksjonen, men med et
mindre løfte enn YouTube og Vimeo.

- **Domene:** nytt medlem i `VideoReference`:
  `{ provider: 'google-drive', fileId, resourceKey? }`, og en regelmodul
  `src/domain/googleDrive.ts` med samme grensesnitt som `youtube.ts`/`vimeo.ts`
  (`VideoProviderRules`), bygget på den felles lenketolkingen. Lenkens tider
  ignoreres (ingen dokumentert tidsparameter).
- **Hva leverandøren kan:** en liten kapabilitetstabell per leverandør (for
  Drive bare manuelle kontroller, se `DRIVE_VIDEO_SUPPORT`). Domenet avviser
  start, slutt, automatisk start og lyd av for Drive – også fra import og
  REST/MCP – og dialogen skjuler valgene. Ny skjemaversjon av samme grunn som
  v20/v21.
- **Avspilling:** en Drive-ramme rett i Slaids' dokument, ikke gjennom
  `video.slaids.no`: `src` fra `drivePreviewUrl`,
  `sandbox="allow-scripts allow-same-origin"`, `allow="fullscreen"`,
  `referrerpolicy="no-referrer"` (`driveVideoFrame` i prototypen). Det finnes
  ingen Google-kode å isolere i Slaids' dokument, verten ville ikke tilføre
  noe, og direkte ramme sender ingen avsender. Alternativet via verten er
  prøvd og virker, men krever ny protokollversjon og `https://drive.google.com`
  i vertens `frame-src`. Appen har i dag ingen CSP; får den en senere, må
  `frame-src` ta med `https://drive.google.com`.
- **Livssyklus:** rammen fjernes når sliden forlates, og bør også fjernes ved
  skjult fane (Slaids kan ikke pause); plassholderen vises igjen og
  posisjonen glemmes.
- **Størrelse:** egen minstestørrelse for Drive, foreløpig omtrent
  320 × 300 CSS-piksler; ellers «Spill av større» eller bare «Åpne i Google
  Drive». Verdien må kontrolleres ved akseptansen.
- **Gjenbrukes uendret:** videodialogen, plassholder, samtykke per
  leverandør, «Åpne i …», «Spill av større», statisk rendering og
  PDF-plassholder, filmstripe, deling, kopiering, `.slaids`-roundtrip og
  agentoperasjonene (i etappe 3; ingen API-/MCP-endring nå).
- **Ikke:** API-nøkkel, `<video>` mot Drive, strømmeproxy, eksterne
  miniatyrbilder, serverhenting for tilgjengelighet.

## Forslag til etappe 3

1. Domene og skjema: `google-drive` i `VideoReference`, regelmodul,
   kapabilitetstabell, avvisning av uhåndhevbare valg, skjemaversjon og
   migrering, tester for lenker (også `resourcekey`) og roundtrip.
2. UI: Drive-ramme som egen liten komponent ved siden av
   `VideoPlayerFrame`, valgt i `VideoSurface` ut fra leverandør;
   minstestørrelse per leverandør; fjerning ved skjult fane; dialogtekster
   (ingen start/slutt/autoplay/lyd, lenken gir tilgang, «Alle med linken»
   kreves, Google får vite om visningen).
3. Samtykke «Google Drive» per seer, separat fra YouTube og Vimeo.
4. REST/MCP: samme operasjoner, `provider: "google-drive"`, beskrivelser som
   sier hva som ikke støttes; rapportere at Slaids Dev-pluginen må
   oppfriskes.
5. Playwright med en stubbet `drive.google.com/file/d/…/preview` (ingen ekte
   Google): ramme, sandkasse, `allow`, avsender, samtykke, fjerning,
   minstestørrelse, delt dekk og PDF.
6. «Kontroller eksterne medier»: Drive-video merkes «ukjent».
7. Akseptansen under må være gjennomført før funksjonen slås på.

## Manuell kontroll av Peder (1.12.2026)

Peder prøvde kontrollsiden (`video/kontroll.html`, lagt ut midlertidig i en
beskyttet forhåndsvisning på Vercel) med en egen video i Google Drive, delt
med «Alle med linken». Dette er **reelt verifisert i vanlige nettlesere**.

| Nettleser | Resultat |
| --- | --- |
| Chrome 158 på Windows, innlogget og i privat vindu | Avspilling etter ett klikk, pause/fortsett, spoling, lyd av/på og fullskjerm virket. «Fjern rammen» stoppet lyden straks, og ny innsetting viste plakatbildet uten å starte. Filen satt til «Begrenset» ga en tydelig melding fra Google i rammen. Ved 412 × 232 og 240 × 135 ble bildet og kontrollene klippet, som ventet. |
| Chrome på Android, **innlogget** i Google | **Blokkert.** Rammen viste Chromes feilside «Dette innholdet er blokkert. Kontakt nettstedseieren for å løse problemet.» med den samme lenken som virket på PC. Uinnlogget mobil-forespørsel fra skymiljøet ga 200 uten rammeforbud, så blokkeringen henger trolig sammen med innloggingen (en omdirigering til en Google-side som ikke kan vises i en ramme). Årsaken er ikke bekreftet. |
| Chrome på Android, inkognito | Spilte av, men Drives verktøylinjer dekket det meste av videoen og så rotete ut. I fullskjerm var det brukbart på høykant, men ikke på tvers: videoen ble mørklagt av et halvgjennomsiktig lag, og kontrollene lå hulter til bulter. |
| Safari (Mac/iPhone) | Ikke prøvd. |

**Konsekvens for anbefalingen:** Drive-video er brukbar på PC, men ikke på
Android-telefon, der de fleste seere er innlogget i Google. Etappe 3 bør
derfor **ikke** bygge inn Drives spiller på telefon (smal flate eller
berøringsskjerm). Der vises plassholderen med «Åpne i Google Drive» i stedet.
Forfatteren bør få vite at Drive-video bare spilles inne i Slaids på større
skjermer. Fordi blokkeringen trolig skyldes innlogging, kan den i prinsippet
også ramme enkelte innloggede seere på PC; det er ikke observert, og
plassholderen med «Åpne i Google Drive» må uansett finnes som reserve.

## Akseptanseporten for etappe 3 (avklart 1.12.2026)

Porten under («må gjøres før en produksjonsimplementering slås på») er
**ikke** oppfylt i sin helhet. Etappe 3 slås likevel på ved sammenslåing, med
dette som et uttrykkelig og begrunnet avvik, som Peder avgjør når han slår
sammen:

- **Verifisert:** Peders manuelle kontroll av den samme rammen (PC og
  Android, over); ekte avspilling **i selve Slaids-appen** fra skymiljøet
  (Chromium på PC, ikke innlogget, offentlig testfil: spilleren lastet, videoen
  spilte etter et klikk i Drives spiller, og «Lukk spilleren» fjernet rammen;
  skjermbilde i prosjektfilene `google-drive/video/`); og Playwright-tester med
  en stubbet Drive, også en feilside uten hendelser.
- **Før sammenslåing:** Peder prøver den beskyttede forhåndsvisningen med en
  egen fil, på PC og på telefonen (der skal bare «Åpne i Google Drive» vises).
- **Ikke verifisert:** Safari/iPhone, Firefox, en ekte fil med `resourcekey`,
  en stor fil og en fil med nedlasting slått av (punktene under).
- **Hvorfor avviket er forsvarlig:** telefon, der blokkeringen ble sett, får
  aldri rammen; på større skjermer står «Lukk spilleren» og «Åpne i Google
  Drive» alltid under spilleren, så en seer som møter Googles feilside eller
  en blokkering, har en vei videre uten å bytte side; og ingenting lagres som
  ikke kan fjernes ved å bytte video. Går et av punktene under galt, rettes
  det i en oppfølging.

## Gjenstående akseptanse

Dette er **ikke gjort**. Det enkleste verktøyet er `prototypes/google-drive/video/kontroll.html`:
én fil som kan åpnes direkte i nettleseren (eller fra en senere, godkjent
testutrulling – den er ikke utrullet nå). Lim inn lenken, kryss av listen og
bruk «Lag sammendrag»; lenken og nøkkelen tas ikke med i sammendraget. Den
som har Node, kan også kjøre `DRIVE_LINK='<lenke>' node
prototypes/google-drive/video/probe.mjs` uten å endre kildekoden.

1. **Ekte telefon:** Android/Chrome er prøvd (se over: blokkert når innlogget,
   rotete i inkognito). iPhone/Safari gjenstår.
2. **Safari** på Mac og iPhone med standard sporingsvern, og **Firefox**.
3. ~~Egen fil, «Alle med linken», i et privat vindu~~ – gjort på PC (virket).
4. ~~Samme fil satt til «Begrenset»~~ – gjort på PC (Googles melding i rammen).
   Etter sletting gjenstår.
5. **Fil med nedlasting slått av** for lesere: spiller den fortsatt?
6. **Stor fil** (over 100 MB) og en nylig opplastet fil.
7. **Eldre fil med `resourcekey`** i delingslenken, med og uten nøkkelen.
8. **Innlogget i Google:** virket på PC (Chrome/Windows), blokkert på
   Android. Om kontoen vises i spilleren, er ikke kontrollert.
