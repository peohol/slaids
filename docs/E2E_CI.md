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

## Hva PR-utvalget dekker

Utvalget er minstelisten for E2E i `IMPLEMENTATION_PLAN.md` § 40, pluss én kontroll av hver flate som ellers bare den nattlige kjøringen ville sett. Det er valgt fordi det er bredt, ikke fordi testene er stabile: hele suiten er grønn, og alle tester holdes til samme krav.

Taggene i testfilene er sannhetskilden. `npx playwright test --list --grep @pr` skriver ut nøyaktig hva som kjøres. Tabellen under er en oversikt per fil; `scripts/e2eCi.test.ts` feiler hvis den og taggene kommer ut av takt.

<!-- e2e-pr-files:start -->
| Fil | Hva PR-kontrollen sjekker |
| --- | --- |
| `library.spec.ts` | Opprette (bare tittel, så åpnes temaeditoren), åpne og liste en presentasjon; den åpne presentasjonen huskes etter omlasting |
| `pdf-export.spec.ts` | Laste ned en ekte PDF med én 16:9-side per slide fra bibliotekets meny |
| `editor.spec.ts` | Legge til, duplisere, flytte og slette slider; navigere mellom slider; slå tittel av og på; tittel og brødtekst overlever omlasting; fet skrift fra tekstlinjen; kort med tittel; angre og gjør om |
| `golden-path.spec.ts` | Hele gullstien med nøyaktig ett mellomrom overalt |
| `zones.spec.ts` | Dele en sone, nøstet deling uten ekstra mellomrom, endre forhold fra inspektøren |
| `zone-compression.spec.ts` | Et skille dratt på tvers komprimerer hele raden inn i negativt rom i samme forhold, en ny komprimering gjenbruker det, og angre/gjør om tar både størrelser og struktur; en sone uten steder å forskyves komprimeres symmetrisk på tvers ved et drag inni den; det som lagres ved slipp er det som ble vist rett før, også for små drag (40–160 px, symmetrisk og ensidig) og for tekst nær fit-grensen, som aldri klippes av et trinn; en sone som endres innenfra mellom luft, viser og lagrer samme trinn begge veier; en gruppe som allerede er `n : a : n` gjenbruker sin egen luft når den komprimeres igjen fra begge sider, både under draget, etter slipp og gjennom angre/gjør om, og kan vokse tilbake til ingen luft; Shift trykket og sluppet midt i et drag bytter mellom komprimering fra begge sider og fra én, og for et skille mellom å skalere halvdelene og å flytte grensen, og det som lagres er det som vises |
| `soft-minimum.spec.ts` | En sone med tekst holder ved den myke minstegrensen før den slipper, lagres mindre enn teksten trenger, tegner teksten forminsket og helt innenfor sonen med oransje markering og forklaring i inspektøren; angre, gjør om og omlasting gir samme geometri og samme tilstand |
| `subfield-drag.spec.ts` | En delestrek mellom to delfelt dras i vanlig innholdsredigering til et helt trinn, og det som ble vist, er det som lagres, overlever omlasting og presenteres med nøyaktig samme inndeling |
| `split-preview.spec.ts` | Delingsdialogens forhåndsvisning av den nøstede 2 + 3-inndelingen: to heltrukne soner, tre stiplede underinndelinger, hele sonen synlig uten rulling |
| `split-flow.spec.ts` | Delingsdialogen fjerner soner med nøstet innhold: sier hvilke soner og hvor mye innhold, redder det til sandkassen, og angre/gjør om tar hele endringen i ett steg |
| `shortcuts.spec.ts` | Ctrl + Alt + V / H deler sonen det skrives i, også i innholdsredigering, og markøren blir stående på samme sted i teksten; i slidetittelen deler de ingenting |
| `zone-consistency.spec.ts` | Hver vei inn i delingsdialogen (inspektør, ikonrad, sonemeny, forholdstallmeny) viser samme sone, sti og handling, og fokus går tilbake til det som åpnet den, men tar ikke fokus fra noe som allerede har fått det |
| `present.spec.ts` | Presentasjonsmodus med tastatur og Escape; samme innhold som i editoren |
| `progress-indicator.spec.ts` | Fremdriftsindikatoren slås av og på i temaflatens «Utforming» (§ 15.6 F): stripen forsvinner og hovedsonen får plassen, «Opprinnelig» og angre viser samme tema, og forsiden er side 1 i presentasjonsmodus; med en høy logo begrenset av slidehøyden og en referanseside følger logo, stripe og referanseside samme tema begge veier i «Opprinnelig» |
| `derived-navigation.spec.ts` | Forfatter og år i eksisterende slideoverskrifter, referanseslides og visning; retting av referansefelter i en full sone bevarer teksten og viser den forminsket |
| `reference-lookup.spec.ts` | En DOI-lenke limt inn i teksten blir straks et citation-nummer med indikator, skrivingen fortsetter mens referansen hentes, og referansen er fylt ut etterpå |
| `sections.spec.ts` | En inndelingslinje merkes som forminsket bare når den faktisk er satt mindre, og merket står på pillen |
| `title-ink.spec.ts` | Ingen bokstav i slidetittelen eller pillene på en inndelingsside klippes: nedstreker som rekker under linjen, tegnes under den, i redigering og i visning |
| `quote.spec.ts` | Et sitat har ett stort innledende gåseøye til venstre for første linje og ingen avsluttende; alle linjene står mot samme innrykk, tegnet får plass i innrykket også med største skrift, og det står i vater med de store bokstavene i første linje |
| `auth.spec.ts` | Innlogging med engangskode (sifrene sender inn selv), feil kode med nytt forsøk, «Hold meg innlogget» overlever at nettleseren lukkes og ellers ikke, ut og inn uten at en lagret presentasjon går tapt, deaktivering stenger en åpen økt |
| `theme-editor.spec.ts` | Et nytt dekk åpner temaflaten, og eksemplet er en ekte slide med slidetittel, kort med tittel, beholder og kort uten tittel og hele bildet synlig uten rulling |
| `theme-logo.spec.ts` | En logo lastet opp i temaflaten står på forsiden og på slidene, aldri over tittel eller soner, i miniatyrbildene og etter omlasting; den dras og endres i størrelse på stagen, og på tittelens rad (§ 15.6 E) følger håndtaket pekeren også over grensen der logoen blir høyere enn tittelen, begge veier |
| `theme-templates.spec.ts` | Et tema med logo og farger lagres som temamal og brukes på et annet dekk i ett steg som én angring tar tilbake |
| `font-characters.spec.ts` | Skriftene er klare først når filen for tegnene som tegnes er lastet: et nytt kyrillisk tegn i en referanse holder editoren i «laster», og en PDF eksporteres ikke med reservefonten når filen for referansens tegn ikke virker |
| `theme-workspace.spec.ts` | Temaflaten (§ 15.6 A): statuslinjen er borte, alle seks faner nås med mus og piltaster, en endring vises straks på sliden og i eksemplet, «Opprinnelig» endrer verken dokument eller angrehistorikk og forsvinner ved lukking, angre virker etter lukking; på telefon åpner flaten seg etter «Opprett» uten eksempel og med sammenleggbare grupper |
| `images.spec.ts` | En tom bildebeholder ber om et bilde og viser sideforholdet til bildefeltet (ikke sonen) med kopiknapp, likt med egenskapspanelet, for alle tre utseender på kort med tittel; kopiknappen kopierer uten å åpne opplastingen |
| `card-look.spec.ts` | Skygger slås av og på og huskes; tittel og innhold i et kort med tittel forminskes hver for seg og merkes hver for seg, likt i redigering og presentasjon; utseendet kan velges med tastaturet |
| `shadows.spec.ts` | Justerbare skygger (§ 15.6 C) i Effekter-fanen: et nytt dekk har nøyaktig den gamle skyggen; uskarphet, spredning, forskyvning begge veier, opasitet og farge vises straks på kortet uten å flytte det og er ett angresteg hver; et drag er ett angresteg og Escape legger det tilbake; av beholder verdiene, de står etter omlasting, og tilbakestilling gir den gamle skyggen |
| `slide-title-pill.spec.ts` | Tittelpille valgt i temaflaten: pillen er like bred som teksten pluss polstringen, står midt på, til venstre og til høyre etter tittelens justering, innenfor en tittelsone som er høy nok til den, og står også i miniatyren. En kantpille (§ 15.6 E) går ut til slidekanten tittelen er justert mot, med teksten på linje med innholdet, og er en vanlig pille når tittelen er midtstilt |
| `sharing.spec.ts` | «Del» står før «Vis» og er avslått lokalt; en delingsadresse går utenom innloggingen og viser ingen presentasjon |
| `video.spec.ts` | Ny videoslide fra filmstripen med feil ved lenkefeltet, lokal forhåndsvisning og angre; i presentasjonen kontaktes YouTube først etter «Spill av», rammen sender ingen avsender og verten bare sin origin, spilleren rives ned ved sidebytte, automatisk start skjer bare etter seerens valg, og en video som ikke kan bygges inn, gir en norsk forklaring; en Vimeo-lenke går gjennom den samme dialogen og verten med delingsnøkkel, starttid og lyd av, og tillatelsen for én leverandør gjelder ikke den andre, heller ikke for en video merket for autoplay; den falske Vimeo-SDK-en går via oEmbed og en indre ramme, så vertens CSP og avsender prøves (falske API-er, ikke ekte YouTube eller Vimeo) |
| `video-share-auth.spec.ts` | Et delt dekk med video spilles av, og delingstokenet når verken avspillingsverten eller YouTube; den offentlige visningen har ingen avslutt-knapp; en unotert Vimeo-video i et delt dekk beholder delingsnøkkelen, kontakter ingen før seerens valg og sender aldri delingstokenet |
| `gradient-editor.spec.ts` | Gradienter i fargevelgeren: editoren med mus, finger og tastatur – ett drag er ett angresteg i presentasjonen, Escape og angre midt i et drag legger det tilbake, en handling som ikke endrer noe gir ikke angresteg, skrevne tall havner på riktig farge, håndtak oppå hverandre kan velges og dras, telefonen får ingen sidelengs rulling – og velgeren der fargene velges: inndelinger, korttittel, bildetekst, overskrift (ett angresteg per valg, også rett etter skriving), kontekstmenyen, Standard/Ensfarget/Gradient og angre, utkast på sliden under et drag, biblioteket (innebygd og eget: lagre, endre, nytt navn, slette, etter omlasting), kontrastmerket bare i redigeringen (også for en bildetekst), kontekstmenyen med egne gradienter etter omlasting og med mange på en smal skjerm, «Lagre i …» bare i gradienten fyllet kom fra (kontekstmenyen, angre, en annen korttype), en overskriftsfarge på bare én av to valgte overskrifter, utkastet i miniatyren, aksentens proporsjoner fra tittelpillen, og et dekk med gradient åpnes igjen med gradienten etter en omlasting |
| `mesh-animation.spec.ts` | Animerte mesh-gradienter (§ 14.2, etappe 3): det som faktisk vises, beveger seg på scenen og i presentasjonsmodus (stillbildet skjult under laget), men ikke i miniatyrene; med tiden stoppet viser en slide som arver bakgrunnen, og den samme sliden etter en inndeling med egen bakgrunn, de samme synlige pikslene (felles fase), og ingen flate viser stillbildet før laget er tegnet; en animert aksentfarge beveger seg også i en overskrift som får den fra en CSS-variabel (i presentasjonen, ikke mens teksten redigeres), med teksten over laget, også etter en annen endring i scenen; byttes variabelen til en farge, vises fargen, og tilbake beveger den seg igjen; med «redusert bevegelse» vises stillbildet; med «redusert bevegelse» og uten WebGL 2 står stillbildet (og laget kommer når bevegelse slås på igjen); editorens «Animer», Pause, en glidebryter, punktets regler («Lås fargen», egen fargetone, «Felles»), «Ny variasjon» og «Frys» er ett angresteg hver |
| `mesh-editor.spec.ts` | Mesh-editoren (§ 14.2, etappe 2): punkter og håndtak dras med mus og finger og piltaster – ett drag er ett angresteg, Escape midt i et drag legger det tilbake –, lerretet tegnes med den delte tegneren, en glidebryter er ett angresteg, heksfeltet, fargestyrke utenfor skjermens farger merkes og rettes, og fargeprøven og punktet har lerretets farge, rader og kolonner innenfor grensene, blanding, visningen av punkter/linjer/håndtak, egne proporsjoner, «Rett ut rutenettet», utsnittet som synes ved egne proporsjoner (smalere og bredere enn siden) har de samme fargene som fyllet på siden, eksport og import av JSON (også en ugyldig definisjon, og eksportnavnet etter import), «Velg fil …» med tastaturet, lagring i «Mine» med definisjonens navn, en animert gradient merket i «Mine» også etter omlasting og med ett merke i kontekstmenyen, og editoren på en telefon – også ved ytterproporsjonene 0,01 og 100 med et 6 × 6-rutenett, der arbeidsflaten strekkes, punkter og håndtak flyttes med fingeren og fyllet vises for seg; med tredobbel pikseltetthet, med og uten WebGL, at forhåndsvisningen av fyllet har et lerret i objektets størrelse og de samme fargene som fyllet på siden |
| `mesh-gradients.spec.ts` | Mesh-gradienter (§ 14.2) finnes for alle i fargevelgeren (innebygde, «Ny» og «Importer …»); en innebygd mesh-gradient fyller forsiden som et ekte stillbilde fra den delte tegneren, også etter omlasting, i presentasjonsmodus og på telefon; den lokale PDF-eksporten har det samme stillbildet som skjermen, og stopper med en forklaring når et stillbilde ikke kan leses |
| `dialog-preview.spec.ts` | Forhåndsvisningen står fast i temaeditoren, gradient- og mesh-editoren (også animert) og delingsdialogen: rullet til bunns er bildet helt på skjermen, udekket og i dialogens faste felt, det følger en endring gjort der nede, og knappene i bunnen nås med mus og tastatur – på skrivebord og telefon |
| `card-surface-editor.spec.ts` | Gjennomsiktige og uskarpe kort (§ 14.3, etappe 2): temaets glidebryter viser utkastet på sliden og i forhåndsvisningen under draget, blir ett angresteg når det slippes, og Escape legger draget tilbake uten å lukke dialogen; tallfeltet lagrer uten drag; kortets eget valg i egenskapspanelet går foran temaet, piltastene gir ett angresteg per trykk, og «Standard» gir temaets verdi tilbake; «Bilde-PDF» beholder kortets dekkevne, lysstyrke og lesbare tekst |
| `background-effects.spec.ts` | Bakgrunnslysstyrke og tekst med kontur (§ 14, § 14.4): filterlaget har uskarphet før lysstyrke og lysstyrke også uten uskarphet, et heldekkende kort har intet filter, og tekst der verken svart eller hvit holder er hvit med kontur i forhold til skriftstørrelsen, i editoren og presentasjonsmodus. «Bilde-PDF» av et forminsket kort over en gradient har de samme fargene som presentasjonen |
| `pill-effects.spec.ts` | Bakgrunnseffekter på tittelpillene og aksentformateringen (§ 14.4): tittelpillen gjør bakgrunnen lysere, en aksentpille i et gjennomsiktig kort ganger sin lysstyrke med kortets (med klipping), og en i et heldekkende kort gjør kortets fyll lysere, i editoren og presentasjonsmodus; en animert mesh-gradient beveger seg i pillene med effekt; «Bilde-PDF» har de samme pillefargene, også i forminsket innhold under en korttittel over en gradient |
| `shadow-reach.spec.ts` | Temaets skygge på et kort med forminsket innhold (§ 15.6 C) tegnes helt i presentasjonsmodus, også skarp og forskjøvet så langt det går til begge sider: skyggefargen i pikslene der skyggen skal være, bakgrunnen like utenfor |
| `card-surface-effects.spec.ts` | Gjennomsiktige og uskarpe kort (§ 14.3, etappe 1): ingen forfader til et kort har opasitet, filter, maske eller annet som skjuler slidens bakgrunn for bakgrunnsuskarpheten, i editoren, filmstripen, temaforhåndsvisningen og presentasjonsmodus, også for nøstede soner |
| `card-surface-lab.spec.ts` | Fanestilen over gjennomsiktig innhold, på prøvesiden for gjennomsiktige kort ved skala 0,73: en heldekkende fane synes ikke gjennom gjennomsiktig innhold (0 og 0,5, med og uten uskarphet, alle justeringer, kort og fullbredde tittel), og fanens kant, topp, tittelens plass og silhuett er de samme som for en heldekkende fane |
| `workspace.spec.ts` | Modus, ulagret redigering og angrehistorikk overlever bytte mellom desktop og kompakt |
| `accessibility.spec.ts` | axe-revisjonen (WCAG 2.2 A/AA) av bibliotek og editorens tilstander, i mørkt og lyst utseende |
| `appearance.spec.ts` | Et valgt utseende (lyst) går foran systemets og huskes etter omlasting |
| `interactive.spec.ts` | En miniapp kjører bare mellom Aktiver og Avslutt |
| `interactive-security.spec.ts` | Miniapprammen har nøyaktig sandkassen og innholdspolicyen som er avtalt |
| `compact.spec.ts` | Kompakt arbeidsflate, tekstlista til skriveflaten og lagring etter omlasting, i alle tre kompaktprosjektene (telefon stående, telefon liggende, smalt vindu med mus) |
<!-- e2e-pr-files:end -->

## Hva bare den nattlige kjøringen dekker

Alt annet, rundt 380 kjøringer: resten av sone-, fit-, tekst-, bilde-, miniapp- og kompakttestene, kontekstmenyer, hurtigtaster, justering, temaer, oppgavematrisen (`task-matrix.spec.ts`), responsivitet, og de 18 visuelle testene med 39 referansebilder (`visual.spec.ts`, `visual-chrome.spec.ts`).

En rød nattlig kjøring betyr at noe på `main` er brukket eller ustabilt. Den rettes som en vanlig feil, i en egen PR; den skal ikke dempes ved å fjerne testen fra kjøringen.

## Endre utvalget

Legg til `{ tag: '@pr' }` som andre argument til `test(...)`, og nevn filen i tabellen over hvis den er ny. Hold utvalget til flyter som en anmelder ellers måtte prøve for hånd, og hold kjøretiden rundt to–tre minutter. En test som tas ut av utvalget, kjøres fortsatt hver natt.

## Visuelle referansebilder

Referansebildene ligger i `e2e/*.spec.ts-snapshots/` og er **tatt på GitHub-runneren** (Ubuntu 24.04, Chromium fra Playwright-versjonen i låsefilen). Grensesnittet tegnes med systemfonten, som ikke er den samme på en utviklermaskin, så bildene sammenlignes bare der de ble tatt: i den nattlige kjøringen. Lokalt kan `SLAIDS_VISUAL=1 npx playwright test visual` derfor vise forskjeller i tekst som ikke er feil.

En tilsiktet endring i grensesnittet krever nye referansebilder:

1. Push endringen til grenen.
2. Kjør **Nettlesertester** for hånd fra Actions-fanen på den grenen med `suite: referansebilder`.
3. Last ned artefaktet `referansebilder`, pakk det ut over `e2e/`, se over bildene og commit dem sammen med endringen.
