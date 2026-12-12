# Nettlesertester i CI

Playwright-suiten (`e2e/`, `playwright.config.ts`) kjøres av GitHub Actions i to størrelser, fra `.github/workflows/e2e.yml`. Enhetstestene, typesjekken, linten og byggingen kjøres som før av `.github/workflows/test.yml`.

| Kjøring | Når | Hva | Tid (målt) |
| --- | --- | --- | --- |
| **PR-utvalget** | Hver pull request, og for hånd med `suite: pr` | Testene merket `@pr` (132 kjøringer i sju prosjekter) | ca. 2,5 min testtid, ca. 5 min med bygg og installasjon |
| **Hele suiten** | Hver natt kl. 02:17 UTC mot `main`, og for hånd fra Actions-fanen (`suite: full`) | Alle tester i alle sju prosjekter, også de visuelle referansebildene (`SLAIDS_VISUAL=1`) | ca. 25 min testtid |
| **Referansebilder** | Bare for hånd fra Actions-fanen (`suite: referansebilder`) | Tar de visuelle referansebildene på nytt og laster dem opp som artefaktet `referansebilder` | ca. 2 min |

## Regler som gjelder begge

- **Ingen nye forsøk.** `retries: 0`. En test som bare består av og til, er rød og skal synes som rød. Det finnes ingen karantene, og ingen test hoppes over for å få grønn CI. De eneste `test.skip` i suiten er betingelser om miljøet testen gjelder (berøring mot mus, én kolonne mot flere) og de opt-in visuelle testene, som den nattlige kjøringen slår på.
- **Samme konfigurasjon som lokalt.** CI bruker `playwright.config.ts` uendret, med nettleseren Playwright-versjonen i låsefilen hører til, og med to arbeidere (to testfiler om gangen, hver i sin egen nettleserkontekst). Appen bygges på nytt for hver kjøring (bare appbundelen; typesjekken og agent-API-bundelen kontrolleres av «Tester») – to ganger: i lokal modus for nesten hele suiten, og i Supabase-modus for innloggingstestene (`supabase-auth`), der en stubbet Supabase (`e2e/supabaseStub.ts`) svarer på alle kall. Ved siden av bygges prøvesiden for gjennomsiktige kort (`prototypes/card-effects`, prosjektet `card-effects-lab`), som tegner med appens egen slidetegner. Ingen kjøring når et ekte Supabase-prosjekt eller sender e-post.
- **Lesbare feil.** Med `CI` satt rapporterer Playwright også som `github` (feilmeldingen står som merknad på linjen i testfilen) og som HTML. Ved feil lastes artefaktet `playwright-rapport-pr` eller `playwright-rapport-full` opp i 14 dager: HTML-rapporten (`index.html`) med skjermbilde, konsoll og Playwright-spor (trace) for hver feilet test, og `test-results/` med de rå filene, også bildeforskjellene fra en visuell test. Jobbsammendraget forklarer hvor de ligger. Et spor åpnes med `npx playwright show-trace trace.zip` eller på <https://trace.playwright.dev>.

## Når en kjøring ikke har noe nytt å teste

Jobbene kjører alltid og gir alltid et svar, så de påkrevde sjekkene står på hver PR. Men de tunge stegene hoppes over når det som skulle kontrolleres, allerede er kontrollert, og jobbsammendraget sier hvorfor. Regelen står i `scripts/ci-plan.mjs` og testes i `scripts/ciPlan.test.ts`:

- **Natten** hopper over en commit der hele suiten allerede har bestått en tidligere natt. En natt som feilet, kjøres alltid igjen.
- **En PR som bare endrer Markdown** bygger ikke en annen app (ingen kode importerer Markdown; det sjekkes hver gang), så nettlesertestene hoppes over. Enhetstestene i «Tester» kjøres som vanlig, fordi noen av dem leser dokumentene.
- **«Tester» ved push til `main`** hopper over et Git-tre som allerede besto i PR-kjøringen. Har `main` flyttet seg siden PR-kjøringen, er treet nytt og alt kjøres.

En kjøring startet for hånd kjører alltid.

## Hva kjernen og områdegruppene dekker

Nettlesertestene er merket i tre lag. Taggene i testfilene er sannhetskilden; `npx playwright test --list --grep @pr` (eller `--grep @omr-tema` osv.) skriver ut nøyaktig hva som kjøres.

- **Den faste kjernen, `@pr`**, kjøres på hver PR som endrer appen. Den er representative grunnflyter (bibliotek, slider og tekst, soner, tema, presentasjon, PDF, mobil) og kritiske sikkerhets- og integritetskontroller: innlogging og tilgang, delingsadresser og delingstoken, miniappens sandkasse, utrygg SVG, at det som vises er det som lagres og overlever omlasting, og at innhold ikke går tapt.
- **Områdegruppene, `@omr-…`**, kjøres i tillegg når PR-en berører området (hvilke kildefiler som hører til hvilket område, står i `scripts/ci-plan.mjs`). En gruppe er testene som dekker området godt fra brukerens side, ikke alle testene som berører det. En test kan høre til flere grupper, og samspillet mellom editor, presentasjon, deling, PDF-eksport og mobil dekkes av tester som står i flere grupper der flatene møtes.
- **Hele suiten** kjøres hver natt, for hånd og på PR-er med høy risiko (geometri, rendring, datamodell, persistens, tilgang, deling, migrasjoner og annet i `scripts/ci-plan.mjs`). Derfor står de grundige geometri- og fit-testene (`zones`, `zone-compression`, `soft-minimum`, `fit` med flere) ikke i noen områdegruppe: en endring som kan brekke dem, får høy risiko og hele suiten.

Agent-API-et og MCP-verktøyene prøves av enhetstestene i «Tester»; ingen nettlesertest kaller dem. Det av agentflyten som møter nettleseren (bildebriefen og bildedeponeringen), er i `@omr-media`.

Tid, målt som summen av testenes varighet på runneren i nattkjøringen 11. desember 2026 (to arbeidere deler den omtrent i to):

| Utvalg | Kjøringer | Summert testtid | Med kjernen, to arbeidere |
| --- | --- | --- | --- |
| `@pr` (kjernen) | 49 | 134 s | ca. 1,1 min |
| `@omr-redigering` | 105 | 327 s | ca. 3,6 min |
| `@omr-tema` | 73 | 297 s | ca. 3,5 min |
| `@omr-presentasjon` | 41 | 240 s | ca. 3,0 min |
| `@omr-deling` | 37 | 81 s | ca. 1,6 min |
| `@omr-eksport` | 16 | 101 s | ca. 1,9 min |
| `@omr-media` | 79 | 229 s | ca. 2,9 min |
| `@omr-mobil` | 82 | 270 s | ca. 3,2 min |
| `@omr-bibliotek` | 40 | 99 s | ca. 1,8 min |
| Hele suiten | 727 | 2 774 s | ca. 25 min |

Tabellen under har én rad per testfil. «Kjerne» sier om filen har tester i kjernen, «Områder» hvilke grupper testene i den hører til. `scripts/e2eCi.test.ts` feiler hvis en testfil mangler i tabellen, eller hvis tabellen og taggene kommer ut av takt.

<!-- e2e-utvalg:start -->
| Fil | Kjerne | Områder | Hva kjernen og gruppene prøver |
| --- | --- | --- | --- |
| `accessibility.spec.ts` | ja | redigering, mobil | Kjernen: axe-revisjonen (WCAG 2.2 A/AA) av bibliotek og editorens tilstander i mørkt utseende. Lyst utseende i redigering, telefonens paneler i mobil |
| `align.spec.ts` | – | – | Justering av tekst, bilder og innhold i høyden |
| `appearance.spec.ts` | – | tema | Lyst, mørkt og systemets utseende, valgt og husket |
| `assets.spec.ts` | ja | media, bibliotek | Kjernen: en SVG lastes opp og står etter omlasting, og en utrygg SVG avvises uten at noe lagres. Eksport og import med filene i bibliotek |
| `auth.spec.ts` | ja | deling, bibliotek | Kjernen: innlogging med engangskode, feil kode, «Hold meg innlogget», ut og inn uten tap, neste bruker ser ikke forriges presentasjon, bare aktive Slaids-brukere kommer inn, deaktivering stenger en åpen økt, administrator legger til en bruker med eget tomt bibliotek |
| `background-effects.spec.ts` | – | tema, eksport | Bakgrunnslysstyrke og tekst med kontur, og de samme fargene i «Bilde-PDF» |
| `card-chrome.spec.ts` | – | tema | Kortets overskrift og skygge |
| `card-look.spec.ts` | – | tema | Skygger av og på, og forminsking av tittel og innhold i kort med tittel, likt i presentasjon |
| `card-surface-editor.spec.ts` | – | tema, eksport, mobil | Gjennomsiktige og uskarpe kort i temaet og egenskapspanelet, i «Bilde-PDF» og på telefon |
| `card-surface-effects.spec.ts` | – | tema | Ingen forfader skjuler slidens bakgrunn for et uskarpt kort, på alle flater |
| `card-surface-lab.spec.ts` | – | tema | Fanestilen over gjennomsiktig innhold, på prøvesiden for gjennomsiktige kort |
| `centring.spec.ts` | – | – | Luft over og under tekst og bilder |
| `compact.spec.ts` | ja | mobil | Kjernen: kompakt arbeidsflate og tekstlista til skriveflaten i alle tre kompaktprosjektene. Mobil: de viktigste flytene med trykk, sveip, langtrykk, rotasjon, presentasjon og lagring |
| `context-menu.spec.ts` | – | redigering | Kontekstmenyene i sone- og innholdsmodus og på inndelingssider |
| `derived-navigation.spec.ts` | ja | presentasjon | Kjernen: forfatter og år i titler, referanseslides og visning |
| `dialog-preview.spec.ts` | – | mobil | Faste forhåndsvisninger i gradient-, mesh- og delingsdialogen; telefonen i mobil |
| `editor.spec.ts` | ja | redigering | Kjernen: legge til, duplisere, flytte og slette slider; tittel og brødtekst overlever omlasting; fet skrift fra tekstlinjen; angre og gjør om |
| `filmstrip-delete-key.spec.ts` | – | redigering | Delete og Backspace i filmstripen |
| `filmstrip-follow.spec.ts` | – | – | Filmstripen følger sliden som vises |
| `filmstrip-insert.spec.ts` | – | redigering | Nye sider fra filmstripen, også mellom to slider |
| `fit-context.spec.ts` | – | – | Fit med nettfonter, gjenopprettede titler og kildehenvisninger |
| `fit.spec.ts` | – | – | Innhold som ikke får plass, forminskes og tegnes innenfor sonen |
| `font-characters.spec.ts` | – | eksport | Skriftene er klare først når tegnene som tegnes er lastet, også i PDF-en |
| `golden-path.spec.ts` | ja | redigering | Kjernen: hele gullstien med nøyaktig ett mellomrom overalt |
| `gradient-editor.spec.ts` | – | tema, mobil | Gradienteditoren og fargevelgeren med mus, tastatur og finger |
| `image-brief.spec.ts` | – | media | Bildebriefen for agenter |
| `image-deposit.spec.ts` | – | media | Bildedeponeringen fra agentens brief |
| `image-optimization.spec.ts` | – | media | Optimalisering og deduplisering av bilder |
| `images.spec.ts` | – | media | Bilder i soner: lime inn, slippe, beskjære, bildetekst |
| `interactive-authoring.spec.ts` | – | media | Miniappmalene tegnes i alle temavarianter |
| `interactive-security.spec.ts` | ja | media | Kjernen: miniapprammen har nøyaktig sandkassen og innholdspolicyen som er avtalt. Media: ingenting når ut av rammen, og den kan ikke navigeres |
| `interactive.spec.ts` | – | presentasjon, media | Miniapper i editoren og presentasjonen |
| `library-folder-select-layout.spec.ts` | – | bibliotek | Mappevelgeren i et smalt kort |
| `library.spec.ts` | ja | bibliotek | Kjernen: opprette, åpne og liste en presentasjon; den åpne presentasjonen huskes etter omlasting |
| `mesh-animation.spec.ts` | – | tema | Animerte mesh-gradienter på scenen og i presentasjonen |
| `mesh-editor.spec.ts` | – | tema, mobil | Mesh-editoren med mus, tastatur og finger |
| `mesh-gradients.spec.ts` | ja | tema, eksport, mobil | Kjernen: en mesh-gradient fyller forsiden som stillbilde, også etter omlasting og i presentasjonen. Eksport: PDF-en har det samme stillbildet |
| `modes.spec.ts` | – | presentasjon | Samme slide i innholdsmodus, sonemodus og presentasjon |
| `negative-space.spec.ts` | – | – | Negativt rom (luft) i soner |
| `no-dialogs.spec.ts` | – | – | Angrebare handlinger uten popuper |
| `pdf-export.spec.ts` | ja | eksport | Kjernen: en ekte PDF med én 16:9-side per slide fra bibliotekets meny |
| `pill-effects.spec.ts` | – | tema, eksport | Bakgrunnseffekter på tittel- og aksentpiller, og de samme fargene i «Bilde-PDF» |
| `present.spec.ts` | ja | presentasjon | Kjernen: presentasjonsmodus med tastatur og Escape; samme innhold som i editoren |
| `presentation-step-effects.spec.ts` | – | presentasjon | Nedtoning og skjuling i presentasjonstrinn |
| `presentation-steps-compact.spec.ts` | – | presentasjon, mobil | Presentasjonstrinn med knapper, trykk og sveip |
| `presentation-steps-share-auth.spec.ts` | – | deling | En delt presentasjon spiller de samme trinnene og overgangene som lokal visning |
| `presentation-steps.spec.ts` | ja | presentasjon, eksport | Kjernen: en eldre presentasjon uten trinn blar momentant som før. Presentasjon: trinn, overganger og navigasjon begge veier. Eksport: PDF-en har alt innhold |
| `progress-indicator.spec.ts` | – | tema, presentasjon | Fremdriftsindikatoren i temaflaten og i presentasjonen |
| `quote.spec.ts` | – | – | Sitatets gåseøye og innrykk |
| `reference-lookup.spec.ts` | – | redigering | DOI- og PubMed-lenker blir kildehenvisninger |
| `responsive.spec.ts` | – | mobil | Ingen sideveis rulling i bibliotek og editor ved sju vindusstørrelser |
| `richtext.spec.ts` | – | redigering | Tabeller, aksent, innlimt HTML og bilder i tekst |
| `sandbox-slides.spec.ts` | – | redigering | En hel slide parkeres i sandkassen og settes tilbake |
| `sections.spec.ts` | – | redigering, tema | Forsiden og inndelingssidene i redigering, inndelingsfarger i tema |
| `shadow-reach.spec.ts` | – | tema | Temaets skygge tegnes helt i presentasjonen |
| `shadows.spec.ts` | – | tema | Justerbare skygger i temaflaten |
| `sharing.spec.ts` | ja | deling | Kjernen: «Del» er avslått lokalt, og en delingsadresse går utenom innloggingen og viser ingen presentasjon. Deling: ødelagte adresser og mappedeling |
| `shortcuts.spec.ts` | – | redigering | Hurtigtaster |
| `slide-title-pill.spec.ts` | – | tema | Tittelpiller og kantpiller |
| `soft-minimum.spec.ts` | ja | – | Kjernen: en forminsket sone tegnes likt i redigering og presentasjon |
| `split-flow.spec.ts` | ja | redigering | Kjernen: delingsdialogen redder nøstet innhold til sandkassen, og ett angresteg tar hele endringen |
| `split-preview.spec.ts` | – | – | Forhåndsvisningen i delingsdialogen |
| `steps-workspace.spec.ts` | ja | presentasjon, mobil | Kjernen: et presentasjonstrinn lages fra markeringen, forhåndsvises, endres og angres |
| `subfield-drag.spec.ts` | – | – | Delestreker mellom delfelt |
| `symbols.spec.ts` | – | – | Spesialtegn |
| `task-matrix.spec.ts` | – | – | Antall trykk per oppgave holder seg |
| `text-toolbar.spec.ts` | – | redigering | Tekstlinjen: hva som gjelder, hva som ikke kan gjøres, tastatur og plass |
| `theme-editor.spec.ts` | ja | tema | Kjernen: et nytt dekk åpner temaeditoren med en forhåndsvisning fra den ekte rendreren |
| `theme-logo.spec.ts` | ja | tema, eksport, mobil | Kjernen: en opplastet logo står på forsiden og slidene, klar av tittel og innhold |
| `theme-scale.spec.ts` | – | – | Luft og skriftstørrelse i temaet |
| `theme-templates.spec.ts` | – | tema, mobil, bibliotek | Temamaler lagres, brukes, endres og velges som standard |
| `theme-workspace.spec.ts` | ja | tema, mobil | Kjernen: en endring i temaflaten vises straks, «Opprinnelig» endrer ingenting, «Gjenopprett» setter tilbake og angre virker |
| `title-ink.spec.ts` | – | – | Ingen bokstav i titler og piller klippes |
| `toolbar.spec.ts` | – | redigering | Hovedlinjens innholdstype og menyer |
| `typography.spec.ts` | – | – | Autoerstatning |
| `unused-files.spec.ts` | – | media, bibliotek | «Filer …» og sletting av ubrukte filer uten å røre det som er i bruk |
| `video-compact.spec.ts` | – | media, mobil | Video på telefon og i smalt vindu |
| `video-share-auth.spec.ts` | ja | deling, media | Kjernen: en video i et delt dekk spilles av uten at delingstokenet følger med (YouTube, Vimeo, Google Drive) |
| `video.spec.ts` | ja | media | Kjernen: i presentasjonen spilles video bare etter et trykk, i en ramme uten avsender, og stanses ved sidebytte |
| `visual-chrome.spec.ts` | – | – | Visuelle referansebilder av app-chromen (bare om natten) |
| `visual.spec.ts` | – | – | Visuelle referansebilder av slidetilstander (bare om natten) |
| `workflows.spec.ts` | – | redigering | Sandkassen, utklippstavlen og oppsettmaler |
| `workspace.spec.ts` | ja | mobil | Kjernen: modus, ulagret redigering og angrehistorikk overlever bytte mellom desktop og kompakt |
| `zone-compression.spec.ts` | ja | – | Kjernen: et skille dratt på tvers komprimerer raden, og angre tar det tilbake |
| `zone-consistency.spec.ts` | – | – | Alle veier inn i delingsdialogen, zoom, berøring og tvungne farger |
| `zones.spec.ts` | ja | – | Kjernen: dele en sone og nøste en deling uten ekstra mellomrom |
<!-- e2e-utvalg:end -->

Filer og tester uten områdetagg (rundt 300 kjøringer, de fleste geometri-, fit- og typografitester og de visuelle referansebildene) kjøres hver natt, for hånd og ved høy risiko.

## Hva bare den nattlige kjøringen dekker

Den nattlige kjøringen er hele suiten: alt over, også de 18 visuelle testene med 39 referansebilder (`visual.spec.ts`, `visual-chrome.spec.ts`), som bare kjøres med `SLAIDS_VISUAL=1`.

En rød nattlig kjøring betyr at noe på `main` er brukket eller ustabilt. Den rettes som en vanlig feil, i en egen PR; den skal ikke dempes ved å fjerne testen fra kjøringen.

## Endre utvalget

- **Ny testfil:** før den opp i tabellen over med samme kjerne og områder som taggene; `scripts/e2eCi.test.ts` feiler til den står der.
- **Ny test:** gi den taggen til området den prøver fra brukerens side, som `{ tag: '@omr-tema' }` eller `{ tag: ['@omr-tema', '@omr-mobil'] }`, når den dekker området godt og gruppen fortsatt holder seg rundt to–tre minutter. Ellers står den uten tagg og kjøres om natten og ved høy risiko.
- **Kjernen** utvides bare for en ny grunnflyt eller en kritisk sikkerhets- eller integritetskontroll, og bare så lenge den holder seg rundt halvannet minutt. En test som tas ut av kjernen eller en gruppe, kjøres fortsatt hver natt.
- Ukjente tagger (som en skrivefeil i `@omr-…`) får `scripts/e2eCi.test.ts` til å feile.

## Visuelle referansebilder

Referansebildene ligger i `e2e/*.spec.ts-snapshots/` og er **tatt på GitHub-runneren** (Ubuntu 24.04, Chromium fra Playwright-versjonen i låsefilen). Grensesnittet tegnes med systemfonten, som ikke er den samme på en utviklermaskin, så bildene sammenlignes bare der de ble tatt: i den nattlige kjøringen. Lokalt kan `SLAIDS_VISUAL=1 npx playwright test visual` derfor vise forskjeller i tekst som ikke er feil.

En tilsiktet endring i grensesnittet krever nye referansebilder:

1. Push endringen til grenen.
2. Kjør **Nettlesertester** for hånd fra Actions-fanen på den grenen med `suite: referansebilder`.
3. Last ned artefaktet `referansebilder`, pakk det ut over `e2e/`, se over bildene og commit dem sammen med endringen.
