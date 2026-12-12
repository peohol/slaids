# Slaids – instruksjoner for kodeagenter

Slaids er en nettleserbasert presentasjonseditor med matematisk sonelayout. Disse reglene gjelder alle kodeagenter som arbeider i repoet.

## Før hver oppgave

- **Før hver repooppgave:** Kontroller at du bruker siste versjon av `AGENTS.md`, og les hele filen. Bruk `README.md` som oppslagsverk, og les bare delene som er relevante for oppgaven. Hvis du allerede har den nødvendige teksten og filens Git-blob-hash (SHA) i konteksten, kan du gjenbruke teksten etter å ha kontrollert at hashen er uendret. Hvis den har endret seg, eller teksten eller hashen mangler, må du hente innholdet på nytt. Kontroller mot gjeldende arbeidsgren og eventuelle nyere instruksjoner på `main`.
- Les berørt kode før du foreslår eller gjør endringer. Ikke gjett om kode du ikke har åpnet.
- `IMPLEMENTATION_PLAN.md` er **eneste normative produkt- og arkitekturspesifikasjon**. Les relevante deler før strukturelle endringer. `README.md` beskriver dagens løsning; `VISION.md` er bare en peker.
- Ved miniapper: les `docs/INTERACTIVE_MINIAPPS.md` og bruk `examples/interactive-miniapps/starter.html`. Verifiser funksjon og utseende i nettleseren, ikke bare bygg.
- Ved arbeid med agentens presentasjonsdesign, instruksjoner eller eksempeldekk: les `docs/AGENT_PRESENTATION_DESIGN.md`.

## Språk og samarbeid

- **Skriv på norsk bokmål** i all agentkommunikasjon, PR-titler og -beskrivelser, GitHub-saker og -kommentarer, kodekommentarer, dokumentasjon og andre tekstfiler du skriver. Behold eksisterende navn på kodeelementer, API-felter, filbaner og kommandoer. Ikke oversett eksterne standarder, ordrette sitater eller innhold som uttrykkelig skal være på et annet språk. Ikke omskriv eldre engelsk tekst bare for å endre språk.
- Skriv for menneskelige samarbeidspartnere som **ikke har lest chatten eller oppdragsprompten**. Forklar kort hva arbeidet skal løse og hva som faktisk er endret. Unngå unødvendig teknisk sjargong, lange utgreiinger og henvisninger som bare gir mening i samtalen.
- **Start alltid PR-beskrivelsen med hensikten**: hvilket behov eller problem endringen gjelder. Beskriv deretter kort de viktigste endringene, hva som er kontrollert, og eventuelle kjente begrensninger. Oppgi faktisk gjennomførte tester; ikke påstå at noe er testet uten at det er gjort.
- GitHub-kommentarer og gjennomganger skal være korte, konkrete og forståelige. Ved feil: angi hva som er galt, konsekvensen og hva som må rettes.
- Når du handler gjennom en persons GitHub-konto slik at bidraget kan se ut til å komme fra mennesket, **oppgi hvilken kodeagent som skrev PR-en eller kommentaren**. Ikke utgi deg for kontoeieren.

## Arbeidsmåte

- Gjør den minste sammenhengende endringen som løser oppgaven. Ikke legg til generell fleksibilitet eller refaktorering uten behov.
- Bevar én sannhetskilde: gjenbruk domeneregler, typer, geometri og validering. Domenelogikk hører ikke hjemme i React-, REST- eller MCP-adaptere; strukturendringer går via `src/domain/commands/`.
- `src/agent/` er transportuavhengig Agent Core. `src/server/agent/` og `src/server/mcp/` er adaptere; klientkode skal ikke importere `src/server/`.
- Tester skal verifisere den generelle regelen, ikke bare ett eksempel. Ikke svekk tester for å få grønt resultat. Fjern midlertidige filer før levering.

## Overlevering og kontroll av PR-er

Alle agent-PR-er kontrolleres uavhengig og slås sammen etter [REVIEW.md](REVIEW.md). Hvordan koordinatoren, arbeidstrådene og kontrolløren samarbeider i praksis, også ved oppstart og når overleveringen svikter, står i [docs/AGENT_COORDINATION.md](docs/AGENT_COORDINATION.md). Les den før du starter eller overtar et utviklingsoppdrag.

- Koordinatoren fordeler arbeidet, avklarer avhengigheter og følger fremdriften til PR-ene er slått sammen, avsluttet eller eksplisitt avventer en beslutning.
- Arbeidstråden dokumenterer oppgave, akseptansekriterier (eventuelt med peker til planen), gjennomførte tester og kjente begrensninger i PR-en. Bruk utkast mens arbeidet pågår, og meld PR-en klar til kontroll når den er ferdig. Arbeidstråden retter funn fra kontrolløren og Codex, svarer i PR-en og melder den nye versjonen klar. Den slår ikke sammen egen PR.
- Den uavhengige kontrolløren har ikke skrevet endringen. Den kontrollerer hver PR-versjon, gir tilbakemelding og slår sammen innenfor mandatet i `REVIEW.md`. Peder beholder sin fullmakt.
- Peder skal ikke måtte videreformidle PR-numre, be om ny kontroll eller slå sammen. Han involveres bare ved reelle produktmessige, prinsipielle eller sikkerhetsmessige beslutninger. Prod-migreringer, deploy av Supabase-funksjoner og andre manuelle produksjonssteg krever fortsatt hans ja, og gjøres før PR-en slås sammen. At sammenslåingen publiserer `main` automatisk, krever ikke i seg selv hans ja; vilkårene i `REVIEW.md` § 5 gjelder fortsatt. Ved forhold som krever avklaring etter mandatet, stans den berørte PR-en og løft spørsmålet til koordinatoren.

## Viktige tekniske grenser

- Sonegeometri beregnes sentralt i `src/domain/geometry.ts`. Bevar prinsippet om ett globalt gap; ikke lag parallelle geometri-, rendrings- eller innholdstilpasningssystemer.
- En gyldig redigeringsoperasjon skal ikke skjule synlig innhold. Bruk eksisterende innholdsmåling og fit-kontroll, og følg eventuelle eksplisitte unntak i `IMPLEMENTATION_PLAN.md`.
- Persistens velges i `src/persistence/activeRepository.ts`: Supabase når nødvendige variabler er satt, ellers Dexie når ingen er satt. Delvis konfigurasjon skal gi feil, ikke stille fallback. Ikke lagre presentasjoner eller filer i `localStorage`.
- Supabase Auth er eneste brukerautentisering. Deling publiserer et renset snapshot, aldri den private arbeidskopien. REST og MCP deler domenelogikk og håndhever tillatelser på serveren.
- Eksterne filer går gjennom `src/domain/assetIngress.ts`; SVG skal renses før lagring.

## Verifikasjon

Testomfanget skal stå i forhold til endringens risiko. Arbeidsdelingen er:

- **Arbeidstråden** kjører målrettede tester av berørt kode og brukerflyt underveis, ikke hele testpakken eller nytt bygg for hver liten endring. Før levering av en kodeendring: `npm run typecheck`, `npm run lint` og enhetstestene for det som er berørt; hele `npm test` når endringen har risikonivå høy eller usikker rekkevidde (felleskode, sentral geometri, rendring, datamodell, persistens, tilgang, deling, server, avhengigheter). `npm run build` når bygg, avhengigheter, server eller Vercel berøres. Ved UI-endringer: relevante `npm run e2e`-tester og egen kontroll i nettleseren i aktuelle skjermstørrelser. Rene dokumentasjonsendringer trenger ingen apptester.
- **CI** velger kontrollene før sammenslåing ut fra hele PR-ens endring, med nivåene ingen, lav, moderat og høy fra `scripts/ci-plan.mjs`. Jobbsammendraget sier nivået, hva som ble kjørt og hvorfor resten ikke trengtes. Detaljer i [docs/E2E_CI.md](docs/E2E_CI.md). Ikke kjør lokalt det CI uansett kjører, bare for gjentakelsens skyld.
- **Kontrolløren** vurderer om testene er tilstrekkelige og kjører egne tester når de gir reell trygghet ([REVIEW.md](REVIEW.md)).
- Oppgi i PR-en hvilke tester du faktisk har kjørt. Ikke påstå at noe er testet uten at det er gjort.
- Vercel-forhåndsvisning lages bare når et menneske må vurdere en UI-endring før sammenslåing ([docs/AGENT_COORDINATION.md](docs/AGENT_COORDINATION.md)).

## Operasjonelle sikkerhetsgrenser

- Supabase deles med mdeditz. **Bruk aldri `supabase db push`, `migration repair` eller `db pull` til Slaids-migrasjoner.** Bruk `scripts/deploy-migrations.sh` og Slaids' egen historikk i `public.slaids_migrations`.
- Deploy aldri Supabase-funksjoner med `--prune`. Slaids eier bare egne `slaids_`-objekter og egen Edge Function.
- Hemmeligheter og service-role-nøkler skal aldri til frontend eller variabler med `VITE_`-prefiks. Ikke legg nye `.ts`-filer under `api/` uten å verifisere Vercel-rutingen.

## Vedlikehold av AGENTS.md

- Endre bare filen etter uttrykkelig ønske om nye prosjektinstruksjoner, eller ved reell endring av varige, tverrgående regler.
- Hold denne filen kort (helst langt under 200 linjer). Detaljer hører hjemme i normativ plan, kode, tester eller oppgavespesifikk dokumentasjon. Ikke kopier historikk, løste feil eller subsystemdetaljer hit. Ikke importer hele `README.md` med `@README.md`: det ville laste hele den lange filen inn i hver sesjon.
