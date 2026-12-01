# Video fra Google Drive – teknisk avklaring

Avklaring for `IMPLEMENTATION_PLAN.md` § 26.1, etappe 2, **bare video**
(bilder fra Drive er avklart separat). Spørsmålet var om Slaids kan spille av
en video fra en vanlig delbar Drive-lenke («Alle med linken») uten at seeren
er logget inn i Google, hvilke avspillingskontroller som kan støttes, og hvor
mye av dagens videofunksjon (YouTube og Vimeo) som kan gjenbrukes.

Ingenting her er produksjonskode. Prototypen og prøveskriptet ligger i
`prototypes/google-drive/video/` (se README der). Ingen API-nøkkel, Google
Cloud-prosjekt, proxy eller endring i Vercel/Supabase er brukt.

## Kort konklusjon og anbefaling

- **Avspilling virker uten Google-innlogging i Drives egen spiller.** Adressen
  `https://drive.google.com/file/d/ID/preview` i en ramme lastet og spilte av
  en offentlig Drive-video i en ren Chromium-profil, også uten avsender
  (`no-referrer`, som Slaids' delingssider), i sandkasse, via en simulert
  avspillingsvert og med tredjeparts informasjonskapsler blokkert.
- **Bare Drives egne kontroller kan støttes.** Spill/pause, ±10 sekunder,
  lyd av/på, teksting, hastighet, innstillinger og fullskjerm virket. Drive har
  ingen dokumentert spiller-API: Slaids kan ikke styre start, slutt,
  automatisk start eller lyd, og får ingen hendelser eller feilmeldinger fra
  spilleren. Når sliden forlates, må rammen fjernes.
- **Selve videofilen kan ikke spilles i Slaids' eget `<video>`.** Google
  svarer 403 når nettleseren sier at forespørselen kommer fra et annet
  nettsted, og adressene er uansett udokumenterte. Det dokumenterte
  alternativet (Drive API `alt=media`) krever en API-nøkkel som ville ligge
  åpent i nettleseren. Googles API-vilkår ber om at nøkler holdes fortrolige,
  så en slik nøkkel må i det minste begrenses strengt, og nettstedsbegrensningen
  passer dårlig med delingssidenes `no-referrer` (et `<video>`-element kan ikke
  overstyre avsenderregelen). Det anbefales ikke, og en
  strømmeproxy er utelukket.
- **Spilleren trenger minst ca. 320 × 300 CSS-piksler.** I mindre rammer
  (for eksempel en 16:9-sone på en telefon på høykant) klippes bildet og
  kontrollene. Små soner må bruke «Spill av større».
- **Anbefaling:** gå videre til etappe 3 med en bevisst begrenset
  Drive-leverandør i den eksisterende videofunksjonen: Drives `/preview` i en
  sandkasseramme uten avsender, bare Drives egne kontroller, ingen
  start/slutt/autoplay/lyd-valg, samtykke for «Google Drive» før kontakt,
  lokal plassholder, rammen fjernet når sliden forlates, og «Åpne i Google
  Drive». Løsningen bygger på en produktfunksjon i Drive («Bygg inn element»),
  ikke en API-kontrakt, og kan endres av Google uten varsel.

## Testoppsett

- **Dato:** 1.12.2026.
- **Miljø:** Claudes skymiljø (datasenter), utgående trafikk via proxy.
  Chromium 158.0.8127.36 fra Playwright, headless, ny ren profil for hver
  prøve – altså en seer som **ikke er logget inn i Google**. Node 22.
  Chromium her kan spille H.264/AAC (`canPlayType` = `probably`), så
  kodeker var ingen begrensning i miljøet. Drive svarte normalt; det var
  ikke robotvern slik YouTube har vist fra dette miljøet.
- **Oppsett:** to lokale servere, så origin, avsender og CSP oppfører seg som
  i Slaids: appen på `http://127.0.0.1:4810` (delingssiden `/s/<token>` med
  `Referrer-Policy: no-referrer`) og en simulert avspillingsvert på
  `http://localhost:4811` med de samme hodene som `vercel.json` gir
  `video-player.html` og CSP-en fra den ekte filen.
- **Testfil:** en offentlig mp4 (3,25 MB, 1:29) som **tilhører noen andre**,
  funnet på en offentlig nettside:
  `1ecsvqBpKI-YoILtv2bd0MmzQLj7ulyqu`
  ([kilde](https://sites.dartmouth.edu/billtest/2020/04/03/test-of-video-on-google-drive)).
  En oppdiktet id med riktig form ble brukt for «filen finnes ikke».
  Ingen fil med begrenset tilgang, ingen fil som krever `resourcekey` og ingen
  stor fil var tilgjengelig.
- **Måling:** Playwright leser innholdet i Drives rammer for å måle
  avspillingen (tid, pause, lyd). Det kan bare testverktøyet; en ekte
  Slaids-side kan ikke se inn i rammen.
- **Kjøring:** `node prototypes/google-drive/video/probe.mjs`; resultatene
  ligger i `prototypes/google-drive/video/results.json`.
- **Skjermbilder** (for Peder, ikke i repoet):
  `/mnt/project-files/google-drive/video/` – `01-drive-spiller-for-avspilling`,
  `02-drive-spiller-med-kontroller`, `03-fil-finnes-ikke`,
  `04-mobil-pixel7-staende`, `05-mobil-pixel7-liggende`,
  `06-iphone-storrelse-chromium`, `07-liten-sone-240x135`,
  `08-vert-med-dagens-csp-blokkerer-drive`.

## Resultater

Nivåer: **Reelt verifisert** = reelt verifisert (Chromium i skymiljøet, ikke
innlogget). **Simulert** = Chromium med emulert telefon, ikke en ekte telefon
eller Safari. **Antakelse** = antakelse / ikke verifisert.

| # | Hva | Resultat | Nivå |
|---|---|---|---|
| 1 | `/preview` i en ramme fra et annet nettsted | Laster (HTTP 200, ingen `X-Frame-Options`/`frame-ancestors`). Ett klikk på avspillingsknappen startet videoen; tiden gikk etter ca. 2 s. `/view` kan ikke rammes inn (`X-Frame-Options: SAMEORIGIN`). | Reelt verifisert |
| 2 | Uten avsender (`referrerpolicy="no-referrer"`, delingsside med `no-referrer`) | Spiller. Drive får ingen `Referer`. | Reelt verifisert |
| 3 | `strict-origin-when-cross-origin` | Spiller; Drive får bare appens origin. | Reelt verifisert |
| 4 | Delingstokenet | Nådde aldri noen Google-vert, verken i adresse eller hoder (alle forespørsler kontrollert), i alle varianter. | Reelt verifisert |
| 5 | Sandkasse med videovertens flagg (`allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox`) | Spiller. | Reelt verifisert |
| 6 | Via simulert avspillingsvert med dagens CSP | Blokkeres: «Framing 'https://drive.google.com/' violates … frame-src». Ingen kontakt med Drive. | Reelt verifisert |
| 7 | Via vert med `https://drive.google.com` lagt til i `frame-src` | Spiller; Drive ser bare vertens origin. | Reelt verifisert |
| 8 | Tredjeparts informasjonskapsler blokkert (Chromes innstilling «Blokker tredjeparts informasjonskapsler», `profile.cookie_controls_mode = 1` i profilen) | Spiller. Kontroll: en testkake fra et annet nettsted ble lagret i standardprofilen, men ikke i den blokkerende. | Reelt verifisert |
| 9 | Kontroller i Drives spiller | Synlige: spill/pause, tidslinje, −10/+10 s, volum, lyd av, teksting, hastighet (1x), innstillinger, fullskjerm, «Pop-out» (åpner Drive i ny fane). Prøvd med mus: +10 s (5,5 → 16,7 s), lyd av og på, pause og spill igjen, fullskjerm (rammen ble fullskjermelementet). Klikk på tidslinjen ga ikke et entydig hopp i prøven – ikke konkludert. Tastatursnarveiene ga ingen virkning i headless-prøven. | Reelt verifisert |
| 10 | Dokumentert JS-API / `postMessage` for Drives spiller | Ingen funnet. Drive bruker internt en YouTube-ramme (`youtube.googleapis.com/embed`, `controls=0`) som snakker med `drive.google.com`, ikke med siden rundt. | Antakelse (dokumentasjonssøk; fravær kan ikke bevises) |
| 11 | `?autoplay=1` | Ingen kontrakt. Startet uten klikk i 1 av 3 kjøringer, ellers bare forhåndslastet. Headless Chromiums regler for automatisk avspilling kan avvike fra vanlig Chrome. | Reelt verifisert (at den er upålitelig) |
| 12 | `?t=30` og `#t=30` | Startet på 30 s etter klikk. Udokumentert – ikke en kontrakt. | Reelt verifisert |
| 13 | `?start=30`, `?mute=1` | Ingen virkning. | Reelt verifisert |
| 14 | Sliden forlates: rammen fjernes | Rammene er borte, ingen `<video>` igjen, null forespørsler til Google de neste 4 s. Lyd kan ikke fortsette. | Reelt verifisert |
| 15 | Tilbake til sliden: ny ramme | Drive viser forhåndsbildet igjen, starter ikke av seg selv, posisjonen er glemt. | Reelt verifisert |
| 16 | Skjult fane | Kunne ikke prøves: siden forble `visible` i headless Chromium selv bak en annen fane. Slaids kan uansett ikke pause Drive; bare fjerne rammen. | Antakelse |
| 17 | Fil som ikke finnes (gyldig form) | `/preview` svarer HTTP 400 og viser «Sorry, unable to open the file at this time.» Rammens `load`-hendelse kommer likevel, så appen kan ikke se forskjell på feil og suksess. | Reelt verifisert |
| 18 | Fil med begrenset tilgang / tilgang fjernet / slettet etter innsetting | Ikke prøvd (ingen slik fil). Forventet: Drives egen side om at tilgang mangler eller en innloggingsside inne i rammen; appen ser ingenting. | Antakelse |
| 19 | `resourcekey` | En oppdiktet nøkkel på en offentlig fil hindret ikke avspilling (unødvendig nøkkel er ufarlig). En fil som faktisk krever nøkkel er ikke prøvd. Googles side dokumenterer nøkkelen for API-et (hodet `X-Goog-Drive-Resource-Keys`), ikke formen i `/preview`-adressen. | Delvis reelt verifisert; resten antakelse |
| 20 | Telefon, Pixel 7 stående (16:9-flate 412 × 232) | Spiller etter ett trykk, men Drives indre spiller er 412 × 300 og klippes: bildet forskyves og kontrollraden havner delvis utenfor. | Simulert |
| 21 | Telefon, Pixel 7 liggende (732 × 412) | Spiller, ikke klippet, Drives berøringsoppsett med store knapper. | Simulert |
| 22 | iPhone 14-størrelse (390 × 219, berøring, men Chromiums egen brukeragent, ikke Safari) | Spiller, klippet som i #20. | Simulert |
| 23 | Liten sone på desktop (240 × 135) | Spiller, men indre spiller er 320 × 300 og klippes. Minstestørrelsen for et uklippet oppsett var ca. 320 × 300. | Reelt verifisert (Chromium); grensen er udokumentert |
| 24 | `<video>` mot `drive.usercontent.google.com/download?…&export=view`, `drive.google.com/uc?export=view` og `uc?export=download`, med og uten `crossorigin` | Feiler alle. Uten `crossorigin`: `ERR_BLOCKED_BY_ORB`; med: CORS-feil. Samme adresse hentet uten nettleserens hoder gir 206 `video/mp4` med `Accept-Ranges: bytes` og `Access-Control-Allow-Origin: *`; med hodene Chromium sender for et video-element på et annet nettsted (`Sec-Fetch-Site: cross-site`) svarer Google **403 HTML**. Google sperrer altså bevisst slik bruk. | Reelt verifisert |
| 25 | Er nedlastingsadressene dokumentert? | Nei, ikke funnet i Drive-dokumentasjonen. Google Workspace Developers skrev i januar 2024 at `uc?export=view` hadde sluttet å virke for innbygging av bilder (403) ([innlegg](https://justin.poehnelt.com/posts/google-drive-embed-images-403/)). | Antakelse (dokumentasjonssøk) |
| 26 | Drive API v3 uten nøkkel | `files/ID?alt=media`: 403 «The request is missing a valid API key.» Metadata: 403 «Permission denied on the service.» | Reelt verifisert |
| 27 | Drive API med nøkkel i `<video>` | Ikke prøvd (ingen nøkkel tillatt). Uvisst om Google også sperrer den på tvers av nettsteder. | Antakelse |
| 28 | Store filer (> 100 MB) | Googles virusskanning har en grense på 100 MB; nedlastingsadressene viser da en advarselsside. Om Drives spiller påvirkes, er ikke prøvd; spilleren strømmer en omkodet versjon. | Antakelse |
| 29 | Mye trafikk på én fil | Google kan midlertidig sperre en fil med «Too many users have viewed or downloaded this file recently», vanligvis i inntil 24 timer. Terskel ikke publisert. | Antakelse (Googles hjelpeside) |
| 30 | Formater | Drives spiller omkoder; hjelpesiden lister WebM, MPEG4, 3GPP, MOV, AVI, MPEGPS, WMV, FLV, MTS og OGG og maks 1920 × 1080 avspilling. Bare mp4/H.264 er prøvd. Nylig opplastede videoer kan være «under behandling». | Antakelse (unntatt mp4) |
| 31 | Kontakt med Google før avspilling | Bare å laste rammen kontaktet 11 verter: `drive.google.com`, `www.gstatic.com`, `fonts.googleapis.com`, `fonts.gstatic.com`, `apis.google.com`, `ssl.gstatic.com`, `play.google.com`, `ogads-pa.clients6.google.com`, `youtube.googleapis.com`, `content-workspacevideo-pa.googleapis.com`, `www.google.com`. Ved avspilling i tillegg `jnn-pa.googleapis.com`, `video.google.com` og `*.c.drive.google.com` (videostrømmen). Plassholderen alene kontaktet ingen. | Reelt verifisert |
| 32 | Informasjonskapsler | Google forsøkte å sette `NID` (`.google.com`, fra `drive.google.com` og `play.google.com`) og `NID` for `content-workspacevideo-pa.googleapis.com`. I den rene profilen ble ingen lagret. En seer som er logget inn i Google i egen nettleser, sender trolig sine Google-kaker med (med mindre tredjeparts kaker er blokkert), så visningen kan knyttes til kontoen. | Reelt verifisert (ren profil); antakelse (innlogget seer) |
| 33 | Ekte telefon, Safari, Firefox, innlogget seer | Ikke prøvd. | Antakelse |

## Begrensninger

- **Ingen styring fra Slaids:** ingen start/slutt, automatisk start, lyd av fra
  start, pause ved skjult fane, ferdig-hendelse eller feilmelding. Det eneste
  Slaids kan gjøre, er å laste og fjerne rammen.
- **Ingen pålitelig tilgjengelighetskontroll:** rammen sier aldri om filen
  mangler eller er sperret. En «Kontroller eksterne medier»-handling kan for
  Drive bare si «ukjent» (eventuelt «finnes ikke» ved en serverhenting av
  `/preview`, som svarte 400 for en ikke-eksisterende fil; fil med begrenset
  tilgang er ikke prøvd).
- **Minstestørrelse ca. 320 × 300 CSS-piksler** for at Drives spiller ikke
  skal klippes – høyere enn dagens felles grense på 200 × 200
  (`MIN_PLAYER_CSS_PX`). Grensen er målt, ikke dokumentert.
- **Ingen personvernforbedret modus** tilsvarende `youtube-nocookie.com` eller
  Vimeos `dnt` er funnet.
- **Drives grensesnitt følger med:** «Pop-out» åpner filen i Drive, og
  spilleren viser filnavnet for skjermlesere. Seeren kan komme seg til filen
  og (hvis eieren ikke har slått det av) laste den ned.
- **Stabilitet:** `/preview` og «Bygg inn element» er en produktfunksjon, ikke
  et API med versjonering. Google har tidligere endret Drive-adresser for
  innbygging uten lang varsling (se kilden om `uc?export=view`).
- **Testdekning:** én offentlig mp4 fra noen andre; ingen begrenset fil, ingen
  `resourcekey`-fil, ingen stor fil, ingen ekte telefon og ingen Safari.

## Sikkerhet, personvern, kvoter, kostnader og vilkår

Kilder kontrollert 1.12.2026.

- **Isolasjon:** Drive-rammen er på Googles origin, så Googles kode kan ikke
  lese Slaids' dokument, delingstoken, innlogging eller lagring. Slaids laster
  ingen Google-skript i sitt eget dokument (i motsetning til YouTubes og
  Vimeos API-klienter, som er grunnen til den isolerte avspillingsverten).
  Sandkassen uten `allow-top-navigation` hindrer at rammen navigerer Slaids.
- **Avsender:** med `referrerpolicy="no-referrer"` på rammen får Google verken
  delingslenken eller Slaids' origin. Verifisert (#2, #4).
- **Adresser bygges bare fra en validert referanse** (fil-id og eventuell
  nøkkel), aldri fra innlimt tekst; se `prototypes/google-drive/video/driveVideo.ts`
  og den felles lenketolkingen.
- **Deling gir tilgang til filen:** fil-id-en (og en eventuell `resourcekey`)
  er selve tilgangen for en «Alle med linken»-fil. Den må lagres i dekket og
  følger med til alle som får presentasjonen, også i delte øyeblikksbilder og
  `.slaids`-filer. Mottakere kan åpne filen i Drive, også etter at
  delingslenken i Slaids er slått av. Dialogen må si det, som for Vimeos
  unoterte videoer.
- **Personvern og samtykke:** å laste rammen kontakter mange Google-verter og
  forsøker å sette informasjonskapsler (#31–32). Samme regel som for YouTube og
  Vimeo må gjelde: ingen kontakt før seeren har valgt å spille av videoer fra
  **Google Drive** (eget samtykke, ikke delt med YouTube selv om begge er
  Google). Ingen eksterne miniatyrbilder i plassholderen (bildeadressen
  `lh3.googleusercontent.com/d/ID` er udokumentert og kontakter Google).
- **Kvoter og kostnader med `/preview`:** ingen nøkkel, ingen kvote for Slaids
  og ingen trafikk gjennom Slaids; videoen går direkte mellom seer og Google.
  Google kan midlertidig sperre en populær fil
  ([Drive-hjelp: Last ned en fil](https://support.google.com/drive/answer/2423534?hl=en)).
- **Drive API (ikke anbefalt), dersom det likevel vurderes:** krever en
  API-nøkkel i adressen til `<video>`, synlig for alle seere.
  [Googles API-vilkår](https://developers.google.com/terms) § 4b.1: «You will
  keep your credentials confidential». Nøkkelen må begrenses til Drive API og
  til bestemte nettsteder
  ([API-nøkler](https://docs.cloud.google.com/docs/authentication/api-keys)),
  men nettstedsbegrensning bygger på `Referer`, og delingssidene sender
  `no-referrer` – `<video>` har ikke eget `referrerpolicy`-attributt.
  Bruken er gratis i «Standard Tier» med 1 000 000 kvoteenheter per minutt per
  prosjekt og 325 000 per bruker, nedlasting koster 200 enheter, og
  1 TiB/døgn utgående trafikk (ikke håndhevet ennå); «Scaled Tier» har
  betaling over et daglig fritak
  ([Drive API-grenser](https://developers.google.com/workspace/drive/api/guides/limits)).
  Nedlasting er dokumentert med OAuth-tilgang
  ([Nedlasting](https://developers.google.com/workspace/drive/api/guides/manage-downloads));
  nøkkel for offentlige filer er ikke vist der. Ikke prøvd med nøkkel.
- **Vilkår for `/preview`:** Googles API-vilkår gjelder ikke når ingen API
  brukes. Googles egen utviklerblogg anbefaler «Open in new window» →
  «Embed item…» (som gir `/preview`-rammen) for andre filer enn bilder, og en
  egen vert/CDN for bilder
  ([Google Workspace Developers, 11.1.2024](https://dev.to/googleworkspace/embed-images-from-google-drive-in-your-website-11k6)).
  Vi fant ingen vilkår som forbyr å bygge inn en fil eieren selv har delt
  offentlig. Dette er ikke en juridisk vurdering.
- **Andre kilder:**
  [Resource keys](https://developers.google.com/workspace/drive/api/guides/resource-keys),
  [Store & play video in Google Drive](https://support.google.com/drive/answer/2423694?hl=en)
  (formater, 1920 × 1080),
  [Drive-sikkerhet](https://support.google.com/drive/answer/141702?hl=en)
  («There's a 100MB scanning limit»).

## Anbefalt arkitektur

Drive blir en tredje leverandør i den **samme** videofunksjonen, men med et
mindre løfte enn YouTube og Vimeo.

- **Domene:** nytt medlem i `VideoReference`:
  `{ provider: 'google-drive', fileId, resourceKey? }`, og en
  regelmodul `src/domain/googleDrive.ts` med samme grensesnitt som
  `youtube.ts`/`vimeo.ts` (`VideoProviderRules`), bygget på den felles
  lenketolkingen i `prototypes/google-drive/shared/driveLink.ts`.
  `hasAccessKey` er sann når `resourceKey` finnes, men dialogen må uansett si
  at lenken gir tilgang. Lenkens tider ignoreres (Drive har ingen dokumentert
  tidsparameter).
- **Hva leverandøren kan:** en liten kapabilitetstabell per leverandør (for
  Drive bare manuelle kontroller, se `DRIVE_VIDEO_SUPPORT`). Domenet avviser
  start, slutt, automatisk start og lyd av for Drive – også fra import og
  REST/MCP – og dialogen skjuler valgene, i tråd med «ikke vis innstillinger
  som ikke kan håndheves». Ny skjemaversjon av samme grunn som v20/v21.
- **Avspilling:** en Drive-ramme rett i Slaids' dokument, ikke gjennom
  `video.slaids.no`: `src` fra `drivePreviewUrl`, `referrerpolicy="no-referrer"`,
  sandkassen og `allow` som videoverten. Begrunnelse: det finnes ingen
  Google-kode å isolere i Slaids' dokument, verten ville ikke tilføre noe
  (ingen API å snakke med), og direkte ramme sender ingen avsender i det hele
  tatt (verten ville sendt `video.slaids.no`). Den virker også i
  forhåndsvisninger uten egen vert. Alternativet via verten er prøvd og virker
  (#7), men krever ny protokollversjon og `https://drive.google.com` i
  vertens `frame-src` (`withDriveFrameSrc`). Appen har i dag ingen CSP; får den
  en senere, må `frame-src` ta med `https://drive.google.com`.
- **Livssyklus:** som i dag fjernes rammen når sliden forlates. For Drive bør
  den også fjernes ved skjult fane (Slaids kan ikke pause), og plassholderen
  vises igjen. Seeren mister da posisjonen; det må stå i dialogen.
- **Størrelse:** Drive-spilleren monteres bare når den har minst
  ca. 320 × 300 CSS-piksler; ellers «Spill av større» eller bare «Åpne i
  Google Drive», som dagens 200 × 200-regel.
- **Gjenbrukes uendret:** videodialogen (lenkefelt, merknader),
  plassholder, samtykke per leverandør, «Åpne i …», «Spill av større»,
  statisk rendering og PDF-plassholder, filmstripe, deling, kopiering,
  `.slaids`-roundtrip og agentoperasjonene (`add_video_slide`,
  `set_video_slide`, `set_zone_video` tar også Drive-lenker).
- **Ikke:** API-nøkkel, `<video>` mot Drive, strømmeproxy, eksterne
  miniatyrbilder, påstand om tilgjengelighet.

## Forslag til etappe 3

1. Domene og skjema: `google-drive` i `VideoReference`, regelmodul,
   kapabilitetstabell, avvisning av uhåndhevbare valg, skjemaversjon og
   migrering, tester for lenker (også `resourcekey`) og roundtrip.
2. UI: Drive-ramme som egen liten komponent ved siden av `VideoPlayerFrame`,
   valgt i `VideoSurface` ut fra leverandør; minstestørrelse per leverandør;
   fjerning ved skjult fane; dialogtekster (ingen start/slutt/autoplay/lyd,
   lenken gir tilgang, «Alle med linken» kreves, Google får vite om visningen).
3. Samtykke «Google Drive» per seer, separat fra YouTube og Vimeo.
4. REST/MCP: samme operasjoner, `provider: "google-drive"`, beskrivelser som
   sier hva som ikke støttes; rapportere at Slaids Dev-pluginen må oppfriskes.
5. Playwright med en stubbet `drive.google.com/file/d/…/preview` (ingen ekte
   Google): ramme, avsender, sandkasse, samtykke, fjerning, minstestørrelse,
   delt dekk og PDF.
6. «Kontroller eksterne medier»: Drive merkes «ukjent». En serverhenting av
   `/preview` kan eventuelt skille «finnes ikke» (400), men bare om
   oppførselen for begrensede filer først er avklart.
7. Ekte kontroll av Peder (listen under) før funksjonen slås på.

## Må kontrolleres av Peder i egen nettleser

1. **Ekte telefon** (Android/Chrome og iPhone/Safari): last en offentlig
   Drive-video i en ramme, start, fullskjerm, og se om bildet klippes på
   høykant.
2. **Safari på Mac og iPhone** med standard sporingsvern: spiller den uten
   innlogging?
3. **Egen Drive-fil, «Alle med linken»**, åpnet i et privat vindu (ikke
   innlogget): spiller den, og hva ser seeren?
4. **Samme fil satt til «Begrenset»** etterpå: hva vises i rammen for en
   annen bruker/privat vindu? Og når filen slettes?
5. **Fil med nedlasting slått av** for lesere: spiller den fortsatt?
6. **En stor fil** (helst over 100 MB, gjerne flere hundre MB) og en nylig
   opplastet fil: spiller den, eller kommer advarsel/«behandles»?
7. **Eldre fil med `resourcekey`** i delingslenken (delt før 2021), hvis du har
   en: virker den med nøkkelen, og uten?
8. **Innlogget i Google** i vanlig nettleser: virker det likt, og vises
   kontoen din noe sted i spilleren?
