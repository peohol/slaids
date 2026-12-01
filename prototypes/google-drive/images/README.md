# Prototype: bilder fra Google Drive

Avklaringsprototype for IMPLEMENTATION_PLAN.md § 26.1, etappe 2 (bilder). Den
prøver om et bilde kan vises rett fra en delbar Drive-lenke uten å kopieres til
Slaids. **Ikke produksjonskode.** Funn og anbefaling står i
[`docs/GOOGLE_DRIVE_IMAGES.md`](../../../docs/GOOGLE_DRIVE_IMAGES.md).

## Filer

| Fil | Hva |
| --- | --- |
| `driveImage.ts` + `driveImage.test.ts` | Den rene delen av anbefalingen: adresse, breddetrinn, vurdering av svar, CSP-verter. Testes av `npm test`. |
| `probeHttp.mjs` | HTTP-sonder uten nettleser: statuskoder, omdirigeringer, CORS-hoder, bytes og dimensjoner, Drive API uten nøkkel, nettleserlike `Sec-Fetch-*`-hoder, et lite knippe på 48 forespørsler. Skriver `results/http.json`. |
| `probeBrowser.mjs` | Chromium-sonde (Playwright, ren profil, ikke innlogget): `<img>`/`fetch`/lerret per adresse, tredjeparts informasjonskapsler blokkert, CSP, mobil-emulering, hurtigbuffer, PDF-rasterisering (html-to-image + jsPDF), skjermbilder. Skriver `results/browser.json`. |
| `prototype.html` + `prototype.mjs` | Prøveside: lim inn en Drive-lenke og se hvilke adresser som virker, beskjæring og PDF-rasterisering. |
| `serve.mjs` | Lokal server på 127.0.0.1 for prøvesiden (og sondene). |
| `endpoints.mjs`, `bytes.mjs` | Testfiler, adressevarianter og en liten byteleser for sondene. |
| `results/*.json` | Resultatene fra siste kjøring (1.12.2026). |

## Kjøre

Sondene går mot internett og er derfor ikke vitest-tester. Kjør dem for hånd fra
repoets rot:

```sh
# HTTP-sonder (ca. 30 s)
NODE_USE_ENV_PROXY=1 node prototypes/google-drive/images/probeHttp.mjs

# Chromium-sonde (ca. 3 min); valgfri mappe for skjermbilder, standard <tmp>/slaids-drive-bilder
NODE_USE_ENV_PROXY=1 node prototypes/google-drive/images/probeBrowser.mjs /sti/til/skjermbilder

# Prøvesiden for hånd: åpne adressen som skrives ut
node prototypes/google-drive/images/serve.mjs
```

`NODE_USE_ENV_PROXY=1` trengs bare der utgående trafikk går via `HTTPS_PROXY`
(som i skymiljøet); Chromium får samme proxy automatisk. Er Playwrights egen
Chromium ikke installert, brukes `CHROMIUM_PATH` eller
`/opt/pw-browsers/chromium`. Skjermbilder skal ikke sjekkes inn.

Testfilene er offentlige filer andre har delt og omtalt på nettet (kilder i
`endpoints.mjs`). Slaids styrer dem ikke; forsvinner de, må nye legges inn der.
