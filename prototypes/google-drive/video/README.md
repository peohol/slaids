# Prototype: video fra Google Drive

**Prototype – ikke produksjonskode.** Avklaring for `IMPLEMENTATION_PLAN.md`
§ 26.1, etappe 2 (video). Funn og anbefaling står i
[`docs/GOOGLE_DRIVE_VIDEO.md`](../../../docs/GOOGLE_DRIVE_VIDEO.md).

## Innhold

| Fil | Hva |
| --- | --- |
| `probe.mjs` | Kjører alle prøvene i headless Chromium med en ren profil (ikke innlogget i Google) og skriver `results.json`. Krever nett. Hovedprøven (`recommended`) er den anbefalte rammen samlet; `permissions` finner minste sandkasse og delegering. |
| `kontroll.html` | Kontrollside for vanlig nettleser uten Node: lim inn en Drive-lenke, se den anbefalte rammen, fjern og sett inn igjen, bytt størrelse og kryss av en kort sjekkliste. Selvstendig fil uten eksterne skript. Laget for en senere, godkjent testutrulling; **ikke utrullet**. Kan også åpnes direkte som fil. |
| `results.json` | Resultatet fra siste kjøring (ingen verdier av informasjonskapsler, bare navn og domene). |
| `pages/app.html` | Simulert Slaids-side med én videosone. Serveres som `/app` og som `/s/<token>` med `Referrer-Policy: no-referrer`, som delingssidene. |
| `pages/host.html`, `pages/host.mjs` | Simulert avspillingsvert (`video-player.html`) på en annen origin, med CSP-en fra den ekte `video-player.html`, med eller uten `https://drive.google.com` i `frame-src`. |
| `pages/direct.html`, `pages/direct.mjs` | Et vanlig `<video>` mot Drives nedlastingsadresser og Drive API uten nøkkel. |
| `driveVideo.ts` (+ `.test.ts`) | Det en produksjonsløsning ville trenge: rammen bygget fra en validert referanse, hva Slaids kan love, og CSP-tillegget. Ren kode uten nett; testene kjører med `npm test`. |

Lenketolkingen er felles med bildeprototypen: `../shared/driveLink.ts`.

## Kjøring

```sh
# Alle prøvene (ca. 4 minutter). PLAYWRIGHT_CHROMIUM_EXECUTABLE trengs bare når
# den installerte Chromium ikke er den Playwright-versjonen venter (som i skymiljøet).
PLAYWRIGHT_CHROMIUM_EXECUTABLE=/opt/pw-browsers/chromium node prototypes/google-drive/video/probe.mjs

# Bare noen prøver; resultatet flettes inn i results.json
ONLY=previewNoReferrer,mobile node prototypes/google-drive/video/probe.mjs

# Bare serverne, for å prøve sidene selv i en nettleser
node prototypes/google-drive/video/probe.mjs --serve

# Egen fil, uten å endre kildekoden. Lenken tolkes med den felles tolkeren, og
# en resourcekey følges med til Drive. Bare rammeprøvene kjøres; resultatet
# skrives til tmp (RESULTS_FILE) med fil-id og nøkkel skjult, skjermbildene til tmp.
DRIVE_LINK='https://drive.google.com/file/d/…/view?usp=sharing' node prototypes/google-drive/video/probe.mjs
```

Ingen reelle delingsnøkler, egne fil-id-er eller verdier fra spørringer i
Googles adresser (for eksempel øktparametre) skrives til `results.json`; de
erstattes med `<resourcekey>`, `<fil-id>` og `…`.

Serverne lytter på `http://127.0.0.1:4810` (appen) og `http://localhost:4811`
(avspillingsverten), så appen og verten er forskjellige nettsteder.
Skjermbilder lagres i `SCREENSHOT_DIR` (standard
`/mnt/project-files/google-drive/video/`).

Prøvene bruker en offentlig mp4 som tilhører noen andre
(`1ecsvqBpKI-YoILtv2bd0MmzQLj7ulyqu`, lagt ut på
<https://sites.dartmouth.edu/billtest/2020/04/03/test-of-video-on-google-drive>).
Forsvinner den, må en annen offentlig testfil settes inn i `probe.mjs`.

`probe.mjs` er ikke en Vitest-test og kjøres aldri av `npm test`.
