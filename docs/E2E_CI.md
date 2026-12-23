# Nettlesertester i CI

Playwright-suiten (`e2e/`, `playwright.config.ts`) kjøres av GitHub Actions fra `.github/workflows/e2e.yml`. Typesjekken, linten, enhetstestene og byggingen kjøres av `.github/workflows/test.yml`. Hvor mye begge kjører på en PR, avgjøres av risikoen i endringen (se under).

| Kjøring | Når | Hva |
| --- | --- | --- |
| **PR-kontrollen** | Hver pull request | Det risikonivået krever: ingenting, de endrede testene, den faste kjernen (`@pr`) med områdegruppene (`@omr-…`), eller hele suiten delt på fire runnere |
| **Hele suiten** | Hver natt mot `main` (planlagt 02:17 UTC, men GitHub starter planlagte kjøringer ofte flere timer senere), og for hånd fra Actions-fanen (`suite: full`) | Alle tester i alle sju prosjekter, også de visuelle referansebildene (`SLAIDS_VISUAL=1`), delt på fire runnere |
| **Kjernen** | Bare for hånd (`suite: pr`) | Testene merket `@pr` |
| **Referansebilder** | Bare for hånd (`suite: referansebilder`) | Tar de visuelle referansebildene på nytt og laster dem opp som artefaktet `referansebilder` |

## Regler som gjelder alle kjøringer

- **Ingen nye forsøk.** `retries: 0`. En test som bare består av og til, er rød og skal synes som rød. Det finnes ingen karantene, og ingen test hoppes over for å få grønn CI. De eneste `test.skip` i suiten er betingelser om miljøet testen gjelder (berøring mot mus, én kolonne mot flere) og de opt-in visuelle testene, som slås på når planen tar dem med.
- **Samme konfigurasjon som lokalt.** CI bruker `playwright.config.ts` uendret, med nettleseren Playwright-versjonen i låsefilen hører til, og med to arbeidere (to testfiler om gangen, hver i sin egen nettleserkontekst). Appen bygges på nytt for hver kjøring (bare appbundelen; typesjekken og agent-API-bundelen kontrolleres av «Tester») – to ganger: i lokal modus for nesten hele suiten, og i Supabase-modus for innloggingstestene (`supabase-auth`), der en stubbet Supabase (`e2e/supabaseStub.ts`) svarer på alle kall. Ved siden av bygges prøvesiden for gjennomsiktige kort (`prototypes/card-effects`, prosjektet `card-effects-lab`), som tegner med appens egen slidetegner. Ingen kjøring når et ekte Supabase-prosjekt eller sender e-post.
- **Ytelsesmålinger er ikke med.** `e2e/ytelse/` har sitt eget oppsett og kjøres bare for hånd (`docs/KEYFRAMES_QA.md`, «Ytelse»): tidene kan bare sammenlignes på samme maskin.
- **Delt på flere runnere.** Et stort utvalg deles på opptil fire runnere (jobbene «Nettlesertester (n/4)»), hver med sin egen installasjon og sitt eget bygg. Testene deles ut på omgang – runner 1 tar test 1, 5, 9 …, runner 2 tar test 2, 6, 10 … – gjennom en testliste (`--test-list`), så de tunge filene fordeles på alle runnerne. Playwrights egen `--shard` gir hver runner en sammenhengende bit av lista, og da havnet de tunge filene på samme runner (11 mot 6 min). Kan en test ikke stå som sin egen linje i lista – en tittel med `›`, `>`, linjeskift eller mellomrom først eller sist, eller en test med samme tittelsti som begynnelsen på en annens (`test('x')` ved siden av `test.describe('x')`) – bruker alle runnerne `--shard`; det avgjøres av suiten selv og blir likt overalt. Hver runner kontrollerer dessuten at lista treffer akkurat testene den er laget av. Feiler listingen eller den kontrollen, blir runneren rød, så delene aldri kan bruke ulik fordeling eller miste en test i stillhet. Den påkrevde sjekken er jobben `E2E (pr)`, som alltid svarer: grønn når planen ikke trengte nettlesertester eller alle delene besto, rød ellers.
- **Lesbare feil.** Med `CI` satt rapporterer Playwright også som `github` (feilmeldingen står som merknad på linjen i testfilen) og som HTML. Ved feil laster hver runner opp artefaktet `playwright-rapport-<kjøring>-<del>` (for eksempel `playwright-rapport-full-3`) i 14 dager: HTML-rapporten (`index.html`) med skjermbilde, konsoll og Playwright-spor (trace) for hver feilet test, og `test-results/` med de rå filene, også bildeforskjellene fra en visuell test. Jobbsammendraget forklarer hvor de ligger. Et spor åpnes med `npx playwright show-trace trace.zip` eller på <https://trace.playwright.dev>.

## Risikonivå: hvor mye en PR kjører

`scripts/ci-plan.mjs` ser på hele PR-ens endring – flettecommiten mot `main`, aldri bare siste commit – og gir hver endret fil et nivå fra regeltabellen der (`RULES`). PR-en får det høyeste nivået blant filene, og unionen av det filene krever. Reglene testes i `scripts/ciPlan.test.ts`.

| Nivå | Typisk | «Tester» | «Nettlesertester» |
| --- | --- | --- | --- |
| **ingen** | Dokumentasjon (`*.md`, `docs/`) | Bare enhetstestene som leser de endrede dokumentene | Ingenting |
| **lav** | Bare tester, bare referansebilder, stilark utenom slidetegningen, lintoppsettet | Typesjekk og lint av endrede testfiler, de endrede enhetstestene og testene som leser endrede filer, bygg ved stilark | De endrede spesifikasjonene og de som bruker en endret hjelpefil i `e2e/`; de visuelle testene ved bilde- eller stilendring; ved stilark også kjernen |
| **moderat** | Ordinær appkode, agent-API-ets operasjoner, prototyper og hjelpeskript | Alt | Kjernen (`@pr`) og områdegruppene filene hører til (`AREA_RULES`), de visuelle testene ved endringer i grensesnittet (`src/ui/`) |
| **høy** | Sentral geometri og soneredigering, slidetegningen (også PDF og server), datamodell, lagring, innlogging, tilgang og deling, server og API, database, avhengigheter, bygg, CI-oppsettet | Alt | Hele suiten med de visuelle testene, delt på fire runnere |

Det som er uklart, gir bredere kontroll, aldri smalere:

- En fil ingen regel kjenner, er **høy**.
- Appkode som ingen områdegruppe dekker, er **høy**: rekkevidden er ukjent.
- Felles byggeklosser – `src/ui/components/` og `src/state/` utenom det som har en egen regel (for eksempel `gradient/` for tema, eller lagring og mål, som er **høy**) – brukes av mange områder. De kjører alle områdegruppene, uten at noen trenger å holde oversikt over hvem som bruker hva.
- En dokumentfil er appkode (**moderat**) hvis kode i appen eller agent-API-et importerer dokumentasjon. Det sjekkes hver gang; i dag gjør ingen kode det, og en import som bare står som tekst i en test, teller ikke.
- Finnes ingen endrede filer, eller kan endringen ikke avgrenses (for eksempel et push til `main` med flere commiter), kjøres alt.

Hvilke enhetstester som «leser» en fil, finnes uten liste: testene som nevner filen ved navn eller gjennom en eksportert konstant med stien (slik `src/server/mcp/instructions.test.ts` leser `docs/AGENT_PRESENTATION_DESIGN.md` gjennom `DESIGN_DOCS_PATH`), og testene som går gjennom alle filer med samme endelse (som `scripts/stylesheets.test.ts` for `.css` og `scripts/e2eCi.test.ts` for `.spec.ts`). For en hjelpefil i `e2e/` kommer i tillegg enhetstestene som importerer den, også gjennom en annen hjelpefil. Å ta med en test for mye koster sekunder.

**Jobbsammendraget** i hver kjøring sier nivået, hvilke filer som avgjorde det, hva som ble kjørt, og hvorfor resten ikke trengtes. En begrenset kjøring sier at den er begrenset.

**Driftseffekt.** Samme regeltabell sier om en fil påvirker det Vercel bygger og serverer. `node scripts/ci-plan.mjs driftseffekt <fra> <til>` avslutter med 0 når endringen ikke har driftseffekt (bygget kan hoppes over), og med 1 når den har det, er usikker eller feiler. Den er laget for Vercels byggevakt (`scripts/vercel-ignore-build.sh`), som tar den i bruk i arbeidsstrøm E (#244).

## Det som allerede er kontrollert

Jobbene kjører alltid og gir alltid et svar, så de påkrevde sjekkene står på hver PR. Men de tunge stegene hoppes over når nøyaktig det samme allerede er kontrollert, og jobbsammendraget sier hvorfor:

- **Natten** hopper over en commit der hele suiten allerede har bestått en tidligere natt. En natt som feilet, kjøres alltid igjen.
- **«Tester» ved push til `main`** hopper over et Git-tre som allerede besto en *fullstendig* PR-kjøring (markøren `testet-tre-<tre>`). En begrenset kjøring legger aldri igjen markøren, så den kan ikke senere vises til som full testing. Uten markør får pushet sin egen plan ut fra commiten.

En kjøring startet for hånd kjører alltid det som er valgt.

## Hva kjernen og områdegruppene dekker

Nettlesertestene er merket i tre lag. Taggene i testfilene er sannhetskilden; `npx playwright test --list --grep @pr` (eller `--grep @omr-tema` osv.) skriver ut nøyaktig hva som kjøres.

- **Den faste kjernen, `@pr`**, kjøres på hver PR som endrer appen. Den er representative grunnflyter (bibliotek, slider og tekst, soner, tema, presentasjon, PDF, mobil) og kritiske sikkerhets- og integritetskontroller: innlogging og tilgang, delingsadresser og delingstoken, miniappens sandkasse, utrygg SVG, at det som vises er det som lagres og overlever omlasting, og at innhold ikke går tapt. Minstelisten for E2E i `IMPLEMENTATION_PLAN.md` § 40 er alltid med i kjernen.
- **Områdegruppene, `@omr-…`**, kjøres i tillegg når PR-en berører området (hvilke kildefiler som hører til hvilket område, står i `scripts/ci-plan.mjs`). En gruppe er testene som dekker området godt fra brukerens side, ikke alle testene som berører det. En test kan høre til flere grupper, og samspillet mellom editor, presentasjon, deling, PDF-eksport og mobil dekkes av tester som står i flere grupper der flatene møtes.
- **Hele suiten** kjøres hver natt, for hånd og på PR-er med høy risiko (geometri, rendring, datamodell, persistens, tilgang, deling, migrasjoner og annet i `scripts/ci-plan.mjs`). Derfor står de grundige geometri- og fit-testene (`zones`, `zone-compression`, `soft-minimum`, `fit` med flere) ikke i noen områdegruppe: en endring som kan brekke dem, får høy risiko og hele suiten.

Agent-API-et og MCP-verktøyene prøves av enhetstestene i «Tester»; ingen nettlesertest kaller dem. Det av agentflyten som møter nettleseren (bildebriefen og bildedeponeringen), er i `@omr-media`.

Tid, målt som summen av testenes varighet på runneren i nattkjøringen 11. desember 2026 (to arbeidere på én runner deler den omtrent i to; når planen deler et stort utvalg på flere runnere, går det raskere):

| Utvalg | Kjøringer | Summert testtid | Med kjernen, én runner |
| --- | --- | --- | --- |
| `@pr` (kjernen) | 55 | 186 s | ca. 1,6 min |
| `@omr-redigering` | 105 | 327 s | ca. 3,9 min |
| `@omr-tema` | 81 | 340 s | ca. 4,3 min |
| `@omr-presentasjon` | 41 | 240 s | ca. 3,4 min |
| `@omr-deling` | 37 | 81 s | ca. 1,8 min |
| `@omr-eksport` | 16 | 101 s | ca. 2,4 min |
| `@omr-media` | 79 | 229 s | ca. 3,3 min |
| `@omr-mobil` | 82 | 270 s | ca. 3,7 min |
| `@omr-bibliotek` | 40 | 99 s | ca. 2,2 min |
| Hele suiten | 727 | 2 774 s | ca. 25 min (før deling på fire runnere) |

Tabellen under har én rad per testfil. «Kjerne» sier om filen har tester i kjernen, «Områder» hvilke grupper testene i den hører til. `scripts/e2eCi.test.ts` feiler hvis en testfil mangler i tabellen, eller hvis tabellen og taggene kommer ut av takt.

<!-- e2e-utvalg:start -->
| Fil | Kjerne | Områder | Hva kjernen og gruppene prøver |
| --- | --- | --- | --- |
| `accessibility.spec.ts` | ja | redigering, presentasjon, mobil | Kjernen: axe-revisjonen (WCAG 2.2 A/AA) av bibliotek og editorens tilstander i mørkt utseende. Lyst utseende i redigering, nøkkelbildeflaten og de utfoldede miniatyrene i begge utseender i presentasjon, telefonens paneler i mobil |
| `align.spec.ts` | – | – | Justering av tekst, bilder og innhold i høyden |
| `app-update.spec.ts` | ja | redigering, eksport, bibliotek | Kjernen: en fane som står åpen over en ny utrulling (sak #261) får varsel med «Last inn på nytt» når alt er lagret, dekket kommer tilbake etter omlasting, og en funksjon som ikke kan hentes, gir en forståelig melding |
| `appearance.spec.ts` | – | tema | Lyst, mørkt og systemets utseende, valgt og husket |
| `assets.spec.ts` | ja | media, bibliotek | Kjernen: en SVG lastes opp og står etter omlasting, og en utrygg SVG avvises uten at noe lagres. Eksport og import med filene i bibliotek |
| `auth.spec.ts` | ja | deling, bibliotek | Kjernen: innlogging med engangskode, feil kode, «Hold meg innlogget», ut og inn uten tap, neste bruker ser ikke forriges presentasjon, bare aktive Slaids-brukere kommer inn, deaktivering stenger en åpen økt, administrator legger til en bruker med eget tomt bibliotek, en annen enhet åpner der brukeren sist var |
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
| `editor.spec.ts` | ja | redigering | Kjernen: legge til, duplisere, flytte og slette slider; navigere mellom slider; slå tittel av og på; tittel og brødtekst overlever omlasting; fet skrift fra tekstlinjen; kort med tittel; angre og gjør om |
| `filmstrip-delete-key.spec.ts` | – | redigering | Delete og Backspace i filmstripen |
| `filmstrip-follow.spec.ts` | – | – | Filmstripen følger sliden som vises |
| `filmstrip-insert.spec.ts` | – | redigering | Nye sider fra filmstripen, også mellom to slider |
| `fit-context.spec.ts` | – | – | Fit med nettfonter, gjenopprettede titler og kildehenvisninger |
| `fit.spec.ts` | – | – | Innhold som ikke får plass, forminskes og tegnes innenfor sonen |
| `font-characters.spec.ts` | – | eksport | Skriftene er klare først når tegnene som tegnes er lastet, også i PDF-en |
| `golden-path.spec.ts` | ja | redigering | Kjernen: hele gullstien med nøyaktig ett mellomrom overalt |
| `gradient-editor.spec.ts` | – | tema, mobil | Gradienteditoren og fargevelgeren med mus, tastatur og finger, med angring og lagring (skrevne tall, drag, angre midt i et drag, utkast, overskrifter, miniatyren) |
| `image-brief.spec.ts` | – | media | Bildebriefen for agenter |
| `image-deposit.spec.ts` | – | media | Bildedeponeringen fra agentens brief |
| `image-optimization.spec.ts` | – | media | Optimalisering og deduplisering av bilder |
| `images.spec.ts` | – | media | Bilder i soner: lime inn, slippe, beskjære, bildetekst |
| `interactive-authoring.spec.ts` | – | media | Miniappmalene tegnes i alle temavarianter |
| `interactive-security.spec.ts` | ja | media | Kjernen: miniapprammen har nøyaktig sandkassen og innholdspolicyen som er avtalt. Media: ingenting når ut av rammen, og den kan ikke navigeres |
| `interactive.spec.ts` | ja | presentasjon, media | Kjernen: en miniapp kjører bare mellom Aktiver og Avslutt, og forsiden er en side som alle andre. Ellers miniapper i editoren og presentasjonen |
| `keyframes-compact.spec.ts` | – | presentasjon, mobil | Redigeringsflaten for nøkkelbilder på liten skjerm: velge, skjule, bruke hurtigvalg, angre og spille av uten tastatur |
| `keyframes-dimming.spec.ts` | – | presentasjon | Nedtoning og skjuling av soner i nøkkelbilder: hver tegnet del får faktoren én gang |
| `keyframes-filmstrip-compact.spec.ts` | – | presentasjon, mobil | Nøkkelbildene i slideoversikten på telefon og i et smalt vindu, og veien derfra til flaten |
| `keyframes-filmstrip.spec.ts` | ja | presentasjon | Kjernen: nøkkelbildene under den aktive sliden, innsetting, duplisering, flytting og sletting med angring, og pil opp og ned videre til neste slide. Ellers drag, og at miniatyrer langt unna ikke tegnes |
| `keyframes-pills.spec.ts` | – | presentasjon | Aksentpiller med bakgrunnseffekt, også i sitater og tabeller: samme farge mens de skrives, flyttes og tones, som når de står stille |
| `keyframes-player.spec.ts` | ja | presentasjon | Kjernen: et trykk under en overgang fullfører bare den, og rask blaing, hopp og avslutning midt i en automatisk serie etterlater ingenting. Presentasjon: hele testpresentasjonen spilt i takt med fasiten begge veier, og samme bilde spilt, spolt tilbake og med redusert bevegelse |
| `keyframes-reference.spec.ts` | ja | presentasjon | Kjernen: referansesekvensen på sju nøkkelbilder bygges i redigeringsflaten, lagres som fasiten, tåler én enkelt endring uten at noe annet endres, og har tilstanden i fasiten på scenen, i forhåndsvisningen og i presentasjonen |
| `keyframes-rendering.spec.ts` | – | presentasjon | Nøkkelbilder på sliden: samlet opasitet, skygge, uskarphet og forskyvning, i ro og midt i bevegelsen |
| `keyframes-share-auth.spec.ts` | ja | deling | Kjernen: en delt presentasjon spiller de samme nøkkelbildene som lokal visning |
| `keyframes-shortcuts.spec.ts` | ja | presentasjon | Kjernen: tre kort avdekkes med tre valg og tre trykk, og en hurtiginnstilling brukes, lagres, endres og slettes. Presentasjon: fremheving, og hvilke innstillinger som passer det valgte |
| `keyframes-titles.spec.ts` | – | presentasjon | Titler i nøkkelbilder: alle skifter av justering for slidetittel og tittelpanel, og tittelpanelet opp og ned bak et gjennomsiktig innhold |
| `keyframes-video.spec.ts` | – | presentasjon, media | En video som er skjult eller utenfor sliden i nøkkelbildet, har ingen spiller, starter ikke av seg selv, og det er aldri to spillere |
| `keyframes-workspace.spec.ts` | ja | presentasjon | Kjernen: et element velges og dras på scenen, kontrollene endrer det valgte nøkkelbildet, varighetene stilles i sekunder (tregere med Shift), og forhåndsvisningen blar. Presentasjon: flere valgte, tittel og egen timing, sekvensen uten trykk mot presentasjonsmodus, en slide uten nøkkelbilder, og at tekst og soner ikke kan endres på scenen |
| `keyframes-writing.spec.ts` | – | presentasjon | Skriveeffekten: ett tegn om gangen i leserekkefølge, også i lister og tabeller, uten at linjene eller DOM-en endres |
| `library-folder-select-layout.spec.ts` | – | bibliotek | Mappevelgeren i et smalt kort |
| `library.spec.ts` | ja | bibliotek | Kjernen: opprette, åpne og liste en presentasjon; den åpne presentasjonen og sliden huskes etter omlasting; biblioteket beholder mappe, rulleposisjon og liste etter editoren |
| `mesh-animation.spec.ts` | – | tema | Animerte mesh-gradienter på scenen og i presentasjonen |
| `mesh-editor.spec.ts` | – | tema, mobil | Mesh-editoren med mus, tastatur og finger, også farger, rutenett og blanding |
| `mesh-gradients.spec.ts` | ja | tema, eksport, mobil | Kjernen: en mesh-gradient fyller forsiden som stillbilde, også etter omlasting og i presentasjonen. Eksport: PDF-en har det samme stillbildet |
| `modes.spec.ts` | – | presentasjon | Samme slide i innholdsmodus, sonemodus og presentasjon |
| `negative-space.spec.ts` | – | – | Negativt rom (luft) i soner |
| `no-dialogs.spec.ts` | – | – | Angrebare handlinger uten popuper |
| `pdf-export.spec.ts` | ja | eksport | Kjernen: en ekte PDF med én 16:9-side per slide fra bibliotekets meny |
| `pill-effects.spec.ts` | – | tema, eksport | Bakgrunnseffekter på tittel- og aksentpiller, og de samme fargene i «Bilde-PDF» |
| `present.spec.ts` | ja | presentasjon | Kjernen: presentasjonsmodus med tastatur og Escape; samme innhold som i editoren |
| `presentation-steps-compact.spec.ts` | – | presentasjon, mobil | En eldre presentasjon med trinn: nøkkelbilder med knapper, trykk og sveip |
| `presentation-steps-share-auth.spec.ts` | ja | deling | Kjernen: en delt presentasjon fra før skjema v33 spiller de samme nøkkelbildene og overgangene som lokal visning, og slutter med QR-siden |
| `presentation-steps.spec.ts` | ja | presentasjon, eksport | Kjernen: en eldre presentasjon uten trinn blar momentant som før. Presentasjon: eldre trinn som nøkkelbilder, overganger og navigasjon begge veier. Eksport: PDF-en har alt innhold |
| `progress-indicator.spec.ts` | – | tema, presentasjon | Fremdriftsindikatoren i temaflaten og i presentasjonen |
| `quote.spec.ts` | – | – | Sitatets gåseøye og innrykk |
| `reference-lookup.spec.ts` | – | redigering | DOI- og PubMed-lenker blir kildehenvisninger |
| `responsive.spec.ts` | – | mobil | Ingen sideveis rulling i bibliotek og editor ved sju vindusstørrelser |
| `richtext.spec.ts` | – | redigering | Tabeller, aksent, innlimt HTML og bilder i tekst |
| `save-conflict.spec.ts` | ja | bibliotek | Kjernen: samme presentasjon endret i to faner gir et valg i stedet for overskriving, og egne endringer beholdes som kopi. Bibliotek: «Åpne nyeste versjon» og videre lagring |
| `sandbox-slides.spec.ts` | – | redigering | En hel slide parkeres i sandkassen og settes tilbake |
| `sections.spec.ts` | – | redigering, tema | Forsiden og inndelingssidene i redigering, inndelingsfarger i tema |
| `shadow-reach.spec.ts` | – | tema | Temaets skygge tegnes helt i presentasjonen |
| `shadows.spec.ts` | – | tema | Justerbare skygger i temaflaten |
| `sharing-auth.spec.ts` | ja | deling | Kjernen: Del-bryteren i Supabase-modus gir en lenke som virker, og når delingen slås av, forsvinner lenken, QR-siden og den offentlige visningen; den gamle lenken kommer ikke tilbake |
| `sharing.spec.ts` | ja | deling | Kjernen: «Del» er avslått lokalt, og en delingsadresse går utenom innloggingen og viser ingen presentasjon. Deling: ødelagte adresser og mappedeling |
| `shortcuts.spec.ts` | – | redigering | Hurtigtaster |
| `slide-start.spec.ts` | ja | presentasjon, media | Kjernen: hele presentasjonen velges automatisk i editoren og spilles uten et trykk, en video får bli ferdig først, og et trykk bakover stanser den |
| `slide-title-pill.spec.ts` | – | tema | Tittelpiller og kantpiller |
| `slide-transition-pictures.spec.ts` | ja | presentasjon | Kjernen: bildene på siden som forlates, står i ro før og under krysstoning og ton via svart, og den nye siden har sitt før den synes |
| `soft-minimum.spec.ts` | ja | – | Kjernen: en forminsket sone tegnes likt i redigering og presentasjon |
| `split-flow.spec.ts` | ja | redigering | Kjernen: delingsdialogen redder nøstet innhold til sandkassen, og ett angresteg tar hele endringen |
| `split-preview.spec.ts` | – | – | Forhåndsvisningen i delingsdialogen |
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
| `zones.spec.ts` | ja | – | Kjernen: dele en sone, nøste en deling uten ekstra mellomrom, og endre forhold fra inspektøren |
<!-- e2e-utvalg:end -->

Filer og tester uten områdetagg (rundt 300 kjøringer, de fleste geometri-, fit- og typografitester og de visuelle referansebildene) kjøres hver natt, for hånd og ved høy risiko.

## Hva bare den nattlige kjøringen dekker

Den nattlige kjøringen er hele suiten: alt over, også de 18 visuelle testene med 39 referansebilder (`visual.spec.ts`, `visual-chrome.spec.ts`), som bare kjøres med `SLAIDS_VISUAL=1`.

En rød nattlig kjøring betyr at noe på `main` er brukket eller ustabilt. Den rettes som en vanlig feil, i en egen PR; den skal ikke dempes ved å fjerne testen fra kjøringen.

## Endre utvalget

- **Ny testfil:** før den opp i tabellen over med samme kjerne og områder som taggene; `scripts/e2eCi.test.ts` feiler til den står der.
- **Ny test:** gi den taggen til området den prøver fra brukerens side, som `{ tag: '@omr-tema' }` eller `{ tag: ['@omr-tema', '@omr-mobil'] }`, når den dekker området godt og gruppen fortsatt holder seg rundt to–tre minutter. Ellers står den uten tagg og kjøres om natten og ved høy risiko.
- **Kjernen** utvides bare for en ny grunnflyt eller en kritisk sikkerhets- eller integritetskontroll, og bare så lenge den holder seg rundt to minutter på én runner. En test som tas ut av kjernen eller en gruppe, kjøres fortsatt hver natt.
- Ukjente tagger (som en skrivefeil i `@omr-…`) får `scripts/e2eCi.test.ts` til å feile.

## Visuelle referansebilder

Referansebildene ligger i `e2e/*.spec.ts-snapshots/` og er **tatt på GitHub-runneren** (Ubuntu 24.04, Chromium fra Playwright-versjonen i låsefilen). Grensesnittet tegnes med systemfonten, som ikke er den samme på en utviklermaskin, så bildene sammenlignes bare der de ble tatt: på runneren, i den nattlige kjøringen og på PR-er som endrer grensesnittet, stilark eller referansebilder. Lokalt kan `SLAIDS_VISUAL=1 npx playwright test visual` derfor vise forskjeller i tekst som ikke er feil.

En tilsiktet endring i grensesnittet krever nye referansebilder:

1. Push endringen til grenen.
2. Kjør **Nettlesertester** for hånd fra Actions-fanen på den grenen med `suite: referansebilder`.
3. Last ned artefaktet `referansebilder`, pakk det ut over `e2e/`, se over bildene og commit dem sammen med endringen.
