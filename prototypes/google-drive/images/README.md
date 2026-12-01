# Prototype: bilder fra Google Drive

Avklaringsprototype for IMPLEMENTATION_PLAN.md § 26.1, etappe 2 (bilder). Den
prøver om et bilde kan vises rett fra en delbar Drive-lenke uten å kopieres til
Slaids. **Ikke produksjonskode.** Funn, beslutningsporter og åpne spørsmål står
i [`docs/GOOGLE_DRIVE_IMAGES.md`](../../../docs/GOOGLE_DRIVE_IMAGES.md).
Produksjonsvalget (lh3 eller Drive API med nøkkel) er ikke tatt.

## Filer

| Fil | Hva |
| --- | --- |
| `driveImage.ts` + `driveImage.test.ts` | Den rene delen: breddevalg med `requiredSize` fra `src/domain/imageOptimization.ts`, adresse fra en validert referanse, vurdering av svar og CSP-verter. Testes av `npm test`. |
| `kontrollCore.mjs` (+ `.d.mts`) | Ren nettleser-JS som brukes av kontrollsiden, prøvesiden og sonden. Innhold: <ul><li>kopi av lenketolkeren i `shared/driveLink.ts`, som beholder `resourcekey`;</li><li>adressebyggere som validerer;</li><li>`redactUrl`;</li><li>`fetchImageBytes` med tidsavbrudd, maksimal størrelse og kategorier;</li><li>`loadImage` med `decode()`;</li><li>sammenligning mot fasit.</li></ul> |
| `kontrollCore.test.ts` | Kontrollerer at kopiene stemmer med originalene: lenketolkeren mot `shared/driveLink.ts`, formatsjekken mot `imageBytes.ts` og utsnittet mot `imageGeometry.ts`. Sjekker også at `kontroll.html` inneholder gjeldende `kontrollCore.mjs` og ingen eksterne skript. |
| `kontroll.html` | Frittstående kontrollside for en senere, godkjent testutrulling. **Ikke publisert.** Én fil, uten bygg og eksterne skript. Lim inn lenke og se visning, lerret, henting og PDF-lik kontroll, med og uten nøkkel, pluss en sjekkliste. |
| `syncKontroll.mjs` | Kopierer `kontrollCore.mjs` inn i `kontroll.html` mellom markørene. Kjør etter hver endring i kjernen; testen feiler ellers. |
| `probeHttp.mjs` | Avgrenset HTTP-sonde, med begrensningene beskrevet under «Kjøre». Måler statuskoder, CORS-hoder, bytes, Drive API uten nøkkel, `Sec-Fetch-*`-varianter og et lite knippe forespørsler. Skriver `results/http.json`. |
| `probeBrowser.mjs` | Chromium-sonde (Playwright, ren profil, ikke innlogget). Måler: <ul><li>`<img>`/`fetch`/lerret per adresse, med og uten nøkkel;</li><li>tredjeparts informasjonskapsler blokkert;</li><li>CSP;</li><li>mobil-emulering;</li><li>hurtigbuffer;</li><li>PDF-rasterisering med fasit og negative kontroller;</li><li>kontrollsiden.</li></ul> Skriver `results/browser.json` og tar skjermbilder. |
| `prototype.html` + `prototype.mjs` | Prøveside: adressematrise, beskjæring og PDF-rasterisering med negativ kontroll. |
| `serve.mjs` | Lokal server på 127.0.0.1 for sidene (og sondene). |
| `endpoints.mjs`, `bytes.mjs` | Testfiler, adressevarianter og en liten byteleser for sondene. |
| `results/*.json` | Resultater fra siste kjøring (1.12.2026). Delingsnøkler er skjult. |

## Kjøre

Sondene går mot internett og er derfor ikke vitest-tester. Kjør dem for hånd fra
repoets rot:

```sh
# HTTP-sonde (ca. 30 s)
NODE_USE_ENV_PROXY=1 node prototypes/google-drive/images/probeHttp.mjs

# Chromium-sonde (ca. 3 min); valgfri mappe for skjermbilder, standard <tmp>/slaids-drive-bilder
NODE_USE_ENV_PROXY=1 node prototypes/google-drive/images/probeBrowser.mjs /sti/til/skjermbilder

# Egen fil uten å endre kode (resultat i <tmp>/slaids-drive-egen-fil.json, nøkkel skjult)
NODE_USE_ENV_PROXY=1 node prototypes/google-drive/images/probeBrowser.mjs --link 'https://drive.google.com/file/d/…/view'
DRIVE_TEST_LINK='https://drive.google.com/file/d/…/view' NODE_USE_ENV_PROXY=1 node prototypes/google-drive/images/probeBrowser.mjs

# Kontroll- og prøvesiden for hånd: åpne adressen som skrives ut, + /kontroll.html
node prototypes/google-drive/images/serve.mjs

# Etter endring i kontrollCore.mjs
node prototypes/google-drive/images/syncKontroll.mjs
```

- `NODE_USE_ENV_PROXY=1` trengs bare der utgående trafikk går via
  `HTTPS_PROXY`, som i skymiljøet. Chromium får samme proxy automatisk.
- Er Playwrights egen Chromium ikke installert, brukes `CHROMIUM_PATH` eller
  `/opt/pw-browsers/chromium`.
- Skjermbilder og resultater for egne filer skal ikke sjekkes inn.

`probeHttp.mjs` er avgrenset:

- bare https;
- bare vertene `drive.google.com`, `drive.usercontent.google.com`,
  `lh3.googleusercontent.com` og `www.googleapis.com`;
- uten brukerinfo og port;
- høyst 3 omdirigeringer, fulgt for hånd og kontrollert hver gang;
- 20 s tidsavbrudd og 5 MiB per svar;
- bare testfilene i `endpoints.mjs`.

Ingen sonde bruker API-nøkkel, og ingen prøver å komme rundt Googles vern.

Nettleserdelen sender som standard ingen informasjonskapsler (anonym CORS,
`credentials: 'omit'`) og ingen referrer. Varianter som sender
informasjonskapsler, er merket «sender informasjonskapsler».

Testfilene er offentlige filer andre har delt og omtalt på nettet (kilder i
`endpoints.mjs`). Slaids styrer dem ikke; forsvinner de, må nye legges inn der.
