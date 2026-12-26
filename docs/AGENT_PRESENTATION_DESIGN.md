# Agentstyrt presentasjonsdesign

Denne guiden forklarer hvordan en agent bør komponere presentasjoner i Slaids. Den er ikke en katalog med ferdige maler. Den normative agentkontrakten bor i `src/agent/design.ts`; MCP-instruksen og verktøybeskrivelsene eksponerer reglene derfra. Denne filen forklarer tankegangen og gir eksempler.

Utgangspunktet er enkelt:

> **Innholdets logiske struktur skal bestemme sonetreet. Ikke velg layout først og press innholdet inn etterpå.**

En gyldig slide er ikke nødvendigvis en god slide. Slaids kan kontrollere geometri og fit; agenten må selv kontrollere pedagogikk, relevans, rytme og visuell prioritering.

## Designhierarkiet

Rekkefølgen under er ikke tilfeldig: hvert nivå forutsetter at nivået over er avgjort.

1. **Semantikk** – hva består sliden faktisk av, og hvilke enheter og relasjoner finnes i stoffet?
2. **Slaids-native komposisjon** – sonetreet, slide-overskriften, teksten og kortene *er* sliden. Se «Native komposisjon først» rett under.
3. **Visuelt behov** – trenger en sone bilde eller figur, og er det i så fall et illustrasjonsbilde eller en diagrammatisk figur?
4. **Riktig medietype** – illustrasjon → raster, planlagt som en ekte bildesone pluss en oppføring i bildeplanen; diagrammatisk figur → SVG, og bare i den ene sonen den fyller.
5. **Citations/referanser** – faktapåstander som trenger en kilde bruker referansesystemet, aldri en egen kildeslide eller tekst inne i en SVG.
6. **Render/QA** – strukturell validering er ikke sluttkontrollen; representative slides rendres og inspiseres visuelt før dekket er ferdig.

## Native komposisjon først

> **Slidegeometri er alltid Slaids sitt sonetre. Overskrift er Slaids-overskrift, brødtekst er Slaids-tekst, kort og korttitler er Slaids sine egne innholdstyper. Bilde og SVG fyller bare den visuelle rollen til sonen de ligger i – de er aldri en alternativ slide-motor.**

En tidligere feilslått presentasjon («Menneskets evolusjon», `p_ssk8ao0znyp`) viste hva som skjer når denne regelen mangler: nesten hver innholdsslide ble tegnet ferdig som én stor SVG – tittel, kort, brødtekst, layout, illustrasjoner og bildetekster allerede tegnet inn i markupen. Presentasjonen var strukturelt gyldig og likevel dårligere enn en tidligere versjon der Slaids-soner, kort og tekst faktisk utgjorde sliden. En SVG eller et rasterbilde skal derfor aldri brukes til å omgå sonetreet eller gjenskape en innholdstype Slaids allerede har.

Anti-mønsteret å kjenne igjen: én 1400×700 SVG med tre tegnede kort, overskrifter, avsnitt og illustrasjoner, plassert som eneste innhold på sliden.

## 1. Alt publikum ser skal handle om temaet

Publikumsflaten er ikke et sted for kommentarer om hvordan presentasjonen ble laget. Tekst som forklarer «designgrep», «layoutvalg», Slaids, agentens arbeidsprosess eller testhensikten hører ikke hjemme på en vanlig faglig slide. Det kan finnes i en presentasjon bare når brukeren uttrykkelig har bedt om en presentasjon om selve design- eller arbeidsprosessen.

Det samme gjelder dekorativ tekstbruk:

- sitater bør være sjeldne;
- en quote-blokk bør inneholde en faktisk, etterprøvbar formulering fra en identifiserbar kilde der den eksakte ordlyden er viktig;
- egne oppsummeringer, parafraser og slagord skal ikke settes i anførselstegn eller quote-stil bare for å få visuell variasjon;
- har et kort eller en container god høyde, kan flere tydelige delpoenger med fordel stå som separate avsnitt eller få bevisste linjeskift i stedet for å bli presset sammen i én tett tekstblokk.

Luft i teksten skal hjelpe lesingen, ikke fylle tom plass for sin egen skyld.

## 2. Semantisk dekomponering kommer før geometri

Før agenten deler en sone, skal den spørre hva sliden faktisk består av. Let aktivt etter:

- **kategorier**;
- **aktører**;
- **faser**;
- **alternativer**;
- **årsaker og virkninger**;
- **parallelle dimensjoner**;
- **tidssekvenser**;
- **sammenlignbare objekter**;
- **hovedpåstand + evidens**;
- **ett objekt med interne underdeler**.

Disse er ikke slide-maler, men semantiske enheter. Når flere navngivbare enheter finnes, bør relasjonen mellom dem normalt kunne ses i geometrien.

### Én stor tekstsone og punktlisten

Én udelt tekstsone som hele slidens innhold er sjelden riktig svar mer enn én eller to ganger i et dekk, og aldri svaret på at stoffet var vanskelig å dekomponere.

Dette gjelder like mye uten punktliste. «Én stor tekstsone + overskrift + ett avsnitt», gjentatt slide etter slide, er det samme standardsvaret med listen tatt ut. Ender flere slides på rad slik, er det oftest fordi innholdet skulle vært delt i mindre enheter med hver sin korttittel.

En punktliste er egnet når punktene er underordnede utsagn om samme objekt eller påstand. Dersom punktene egentlig er flere kategorier, faser, aktører eller sammenligningsenheter, bør de normalt få egne soner eller kort.

Parallelle konsepter bør normalt få parallell behandling: samme innholdstype, samme nivå i treet og like eller nesten like vekter.

## 3. Sonetreet skal uttrykke relasjonene

Bygg det enkleste treet som gjør de viktige relasjonene visuelt eksplisitte.

### Likeverdige ting → søsken

To eller flere ting som skal sammenlignes direkte bør vanligvis være søsken i samme split. Eksempler:

- to arter side om side;
- tre parallelle mekanismer;
- fire definisjoner i 2×2;
- flere medlemmer av samme kategori.

Hvis likeverdige elementer får svært ulik størrelse uten semantisk grunn, kommuniserer layouten et hierarki som ikke finnes i innholdet.

### Hierarki → asymmetri

Når én del er viktigere, bør størrelsen vise det. Et hovedpoeng, en sentral figur eller en oppsummering kan dominere, mens støttende detaljer får mindre flater.

### Nested splits → bare ved intern struktur

Nested splits er gode når én del av sliden selv består av flere underdeler. De skal ikke brukes bare fordi det er teknisk mulig eller for å presse inn mer tekst.

### Soner vs. subfelter

Bruk egne soner når deler skal ha selvstendig visuell rolle, ulik størrelse, egen bakgrunn eller sammenlignes på tvers av sliden.

Bruk subfelter når delene sammen utgjør ett semantisk objekt og bør oppfattes som intern struktur i samme kort eller container.

## 4. Velg innholdstype etter rolle

> **Primært tekstinnhold er som hovedregel et `titled-card`.** `untitled-card` er unntaket, og `container` er det sekundære formatet for støttetekst.

Velger du `container` eller `untitled-card` til hovedinnholdet på en slide, skal du kunne si hvorfor en korttittel ville gjort sliden dårligere.

### Titled card og titled image card

Hovedregelen for navngitte, parallelle enheter er at de rammes inn med navnet som korttittel. Hvilken av de to typene det blir, avgjøres av hva som bærer enheten: **titled card** når det er tekst, **titled image card** når det er bildet.

Består sliden av flere av:

- **arter**;
- **kategorier**;
- **aktører**;
- **faser**;
- **alternativer**;
- **sammenligningsobjekter**;

så skal hver enhet normalt rammes inn, med enhetens navn som korttittel. Da ser publikum at enhetene er likeverdige, og navnet blir noe å skanne etter i stedet for en setningsstart inne i en tekstblokk.

Tre arter er både navngitte peers og et emne der bilder hører hjemme (§6). Da er svaret tre titled image cards, ikke tre bare bilder og ikke tre tekstkort. Agenten oppretter korttypen først — den kan settes på en tom sone, og sonen venter da på filen — og legger filen inn etterpå; korttittelen overlever.

Testen er enkel: kan enheten pekes på og kalles noe? Da har korttittelen noe å si.

Korttittelen står på én linje og brytes ikke. Får det fulle navnet ikke plass — «Australopithecus afarensis» i en av tre kolonner, for eksempel — kortes tittelen ned («A. afarensis») og den fulle formen står i teksten eller i bildeteksten. En avvist korttittel er aldri en grunn til å droppe rammen.

### Untitled card

Unntaket, ikke et alternativ på lik linje: bruk det der selve utsagnet er budskapet og en tittel bare ville vært støy — ett tall, én formulering, ett sitat.

### Container

En container er gjennomsiktig og rammer ingenting inn. Det er et **sekundært format**, ikke standardvalget for primært tekstinnhold: små støttefelt, bildeforklaringer, fotnotepregede felt, kildehenvisninger og annet som bevisst ikke skal fremstå som en selvstendig enhet.

Skriver du tekst i en tom sone, blir den en container. Det er utgangspunktet Slaids må velge for å ha et sted å legge teksten, ikke et designvalg. Innholdstypen settes før teksten skrives.

En container er derfor aldri svaret på at stoffet var vanskelig å dekomponere.

### Aksent er ikke korttittel

Inne i et tekstfelt finnes en fremhevet tekstblokk. I agentkontrakten heter den `accent`, og i editoren heter knappen «Aksent». Den er en **underoverskrift**: et fremhevet poeng, eller en intern oppdeling av et kort som rommer flere delpoenger.

Kortets hovedoverskrift er **korttittelen** på et `titled-card`. Et kort som trenger en overskrift, skal ha korttittel — ikke en aksent som later som den er én. Den underliggende editor-noden er fortsatt en `heading`; det er navnet i produktet og i agentkontrakten som er rettet, fordi det var navnet som fikk både forfattere og agenter til å skrive det ene i stedet for det andre.

### Image

Bruk et bart bilde når bildet står alene og bærer informasjonen selv. Er bildet ett navngitt medlem i en serie eller katalog, hører det hjemme i et titled image card i stedet — se over.

### Negativt rom

Negativt rom er bevisst tom flate, men skal brukes konservativt. Det vanligste gode tilfellet er **vertikal høydejustering av synlige kort**:

- et kort har bare én eller to korte tekstblokker;
- et kort som fyller hele tilgjengelige høyde ville fått uforholdsmessig mye tom flate;
- tittellinjen og brødteksten havner visuelt for langt fra hverandre;
- sonen splittes da gjerne som luft / kort / luft, for eksempel omtrent 1:10:1, slik at kortets høyde passer bedre til innholdet.

Dette er særlig nyttig ved siden av et stort bilde: bildet kan fylle høyden, mens et kort med lite tekst får en mer naturlig høyde.

Det er derimot som regel en dårlig idé å legge negativt rom **mellom parallelle kort sideveis**. Slaids har allerede faste mellomrom mellom soner. Ekstra horisontal luft som bare gjør kortene smalere og teksten trangere tilfører vanligvis ingenting.

En enkel kontroll er: Hvis det negative rommet fjernes og resultatet bare blir tydeligere, bredere eller romsligere uten at fokus, hierarki eller rytme svekkes, skal luften bort.

Negativt rom er ikke en måte å «vise at designet bruker negativt rom» på, og det er ikke det samme som en tom, uferdig sone.

## 5. Tekstrytme i romslige soner

Når et kort eller en container har god plass i høyden, trenger teksten ikke stå som ett kompakt avsnitt.

To eller tre korte ideer kan få hvert sitt avsnitt. Dette gjør det lettere å skanne og kan gi bedre balanse i kortet uten å legge til mer tekst. Bruk semantiske avsnitt, ikke tilfeldige tomlinjer.

Et godt kort kan derfor ha:

- kort tittellinje;
- ett tydelig avsnitt;
- et mellomrom;
- et nytt, selvstendig avsnitt.

Dette er ofte bedre enn både et langt avsnitt og et unødvendig sitat.

## 6. Bilder skal planlegges aktivt

Bilder skal ikke være pynt, men de bør heller ikke bli et sjeldent unntak bare fordi tekst er enklere å lage.

Bildespørsmålet stilles på hver enkelt slide: kan et relevant bilde, en figur eller et utsnitt av et viktig visuelt trekk forklare stoffet bedre enn mer tekst?

I visuelt konkrete emner er svaret normalt ja på flere slides:

- mennesker;
- dyr og arter;
- anatomi;
- steder og landskap;
- gjenstander og redskaper;
- historiske miljøer;
- geografi og utbredelse.

Et dekk om et slikt emne som ender uten et eneste planlagt bilde er som regel feil. En presentasjon om menneskets evolusjon skal normalt planlegge flere bilder, ikke ett.

Let konkret etter:

- rekonstruksjon av en art, organisme eller person;
- utsnitt av et viktig anatomisk trekk;
- sammenlignende morfologi;
- kart;
- foto eller rekonstruksjon av et miljø;
- faglig figur;
- illustrasjon av en mekanisme eller prosess.

### Raster vs. SVG

Skillet er **illustrasjon vs. diagram**, ikke «fotografisk vs. resten».

SVG hører hjemme der poenget er struktur: grafer, plott, ekte diagrammer, flytskjemaer, kart der vektor passer, geometriske forklaringsfigurer, enkel ikonografi og enkle skjematiske illustrasjoner. SVG skal forbli SVG.

Illustrasjonsbilder er normalvalget rasterbilder – det gjelder generelt, ikke bare fotografiske eller biologiske motiver: mennesker, dyr, natur, bygninger, arkitektur, miljøer og interiører, mat, gjenstander, produkter, historiske scener, rekonstruerte situasjoner og andre motiver som skal illustrere rikt eller stemningsbærende. En enkel, hjemmelaget SVG-tegning er ikke en akseptabel erstatning for et slikt bilde, uansett motiv. Ikke etterlign et illustrasjonsbilde med SVG og rasteriser det etterpå.

SVG skal heller aldri brukes til å gjenskape det Slaids allerede har som egen innholdstype: en hel slide, slideoverskriften, en vanlig tekstblokk, et kort, en korttittel eller et layoutgrid – heller ikke en litteraturliste eller en teksttung infografikk som i praksis erstatter Slaids-innhold. Tekst inne i en SVG skal normalt bare være korte etiketter som er en del av selve figuren (akseetiketter, diagramnoder, kartetiketter, navn på deler i en skjematisk figur), aldri løpende brødtekst eller faktapåstander som burde hatt en citation.

### Bildearbeidsflyten

Slaids lager ingen rasterbilder. Agenten lager dem selv, med bildeverktøyet i sin egen klient, og laster dem rett opp i sonene. Planleggingen kommer først:

1. **Trenger sliden bilde i det hele tatt?** Bestem bildets faglige rolle først.
2. **Planlegg sonetreet slik at bildesonen passer motivet.** Et stående motiv trenger en høy sone; en vid scene trenger en bred sone. Passer ikke sonens format til motivet, skal sonene planlegges på nytt — motivet skal ikke presses inn i feil rektangel.
3. **Reserver sonen som en ekte bildesone:** sett innholdstypen til `image` eller `titled-image-card` uten fil. Sonen venter da på bildet, og har en bildesones minstemål. Inspeksjonen svarer med `reservedImageKinds`: bildetypene rektangelet faktisk rommer. Et titled image card trenger mer plass enn et bart bilde, så planlegger du et navngitt medlem i en serie, er det den typen som må stå i listen. Tom liste betyr at sonen må få mer plass.
4. **Legg bildet inn i dekkets bildeplan** — én oppføring per bildesone, med motiv, komposisjon og utsnitt, faglige krav, og hva som skal unngås i akkurat det bildet. Motiv og komposisjon er påkrevd — motivet er det som skiller to bilder fra hverandre, og komposisjonen er det sonens format kontrolleres mot. Faglige krav og «unngå» er valgfrie. Bilder som hører sammen, får samme `series`.
5. **Skriv dekkets felles bildekontekst** så snart minst ett rasterbilde planlegges — også om det bare er ett.

Planen er **varig**. En oppføring blir stående når bildet er på plass, har en fast id, og følger bildet når slides og soner flyttes. Senere endringer sendes som bare den oppføringen og de feltene det gjelder. Skal et ferdig bilde lages på nytt, merkes det med `replace: true`, og `get_image_brief` med `imagePlanIds` gir bestillingen for akkurat det bildet. I en ny samtale viser `remainingOnly` hva som gjenstår.

Slaids nummererer bildene i dekkets rekkefølge, måler aspect ratio fra hver sones faktiske geometri og setter plassholder-bildeteksten i hver ufylt bildesone — «Sett inn bilde 1 her», «Sett inn bilde 2 her» og så videre. Plassholderen forsvinner av seg selv når filen legges inn i sonen.

Bildene lages først når bildesonene er stabile: innhold, citations, validering, reparasjoner og den visuelle QA-en som kan endre sonene, er gjort ferdig. Endres formen på en sone etterpå, leses formatet på nytt før bildet lages.

### Bildene lages i puljer, og hvert motiv er én fil

Agenten avgjør selv hvilke bilder som hører sammen, og lager dem i samme pulje uavhengig av slidenes rekkefølge. Normalt er 3–5 bilder en god pulje, opptil 10 når motivene er enkle, og færre når de er krevende. Tallene er veiledning, ikke en grense i koden.

En pulje er aldri ett bilde med flere motiver. Det er sett: åtte planlagte bilder ble til ett storyboard, én fil ingenting kunne gjøres med. Hvert motiv skal bli én selvstendig bildefil i sonens eget format.

Uttrykket skal være felles, motiv og komposisjon skal variere. Er kontinuiteten særlig viktig, lages ett representativt bilde først. Det kan brukes som referanse når bildeverktøyet støtter det. Ellers beskrives det som skal gå igjen, presist. `get_image` viser et bilde som alt er i dekket, også i en ny samtale, men det er ikke dokumentert at bildeverktøyet i ChatGPT kan bruke det som referanse.

### Opplasting, kontroll og avbrudd

- `upload_image` tar ett bilde per kall, rett til sliden og sonen planen oppgir. Bildet er på plass når kvitteringen sier `placed: true`. Feiler kallet, sendes det samme på nytt; bildet lages ikke på nytt så lenge filen finnes.
- Bildet kontrolleres to ganger: som **fil** før opplastingen (motiv, faglig plausibilitet, krav, utsnitt, uttrykk, artefakter), og på den **gjengitte sliden** etterpå (riktig sone, ingenting viktig beskåret eller dekket). Feil utsnitt rettes med fokuspunktet. Bare bildene som ikke holder, lages på nytt.
- Stopper arbeidet underveis, ligger de ferdige bildene i dekket. Agenten sier kort hva som er ferdig, hva som mangler og hvorfor, og fortsetter senere med det som gjenstår. Den gir ikke brukeren en bildebestilling fordi noe stoppet midlertidig.

### Hva som er særlig for ChatGPT, og hva andre klienter gjør

Planen, kontrollene, statusen og reglene er de samme for alle MCP-klienter. Bare filoverføringen er forskjellig:

- **ChatGPT** legger ved filen den har laget, i et eget filfelt i `upload_image` (`openai/fileParams`). Serveren henter filen fra en midlertidig adresse som aldri lagres.
- **En klient som kan sende bytes selv**, bruker `upload_asset` og deretter `set_zone_asset`.
- **En klient som verken kan lage eller overføre bilder**, leser `get_image_brief` med `includeBrief: true` og gir brukeren `brief` ordrett. Det samme gjelder når brukeren uttrykkelig ber om bildebeskrivelsene. Filene legges da inn fra bildebriefen i editoren, eller rett i hver bildesone.

### Bildeplanen er et mellomsteg

Den observerte feilen var ikke et bilde som ble feil. Det var en samtale som tok slutt: agenten bygget dekket, skrev bildeplanen, leste et svar med tom `issues`-liste og meldte presentasjonen ferdig uten bilder.

Derfor svarer `plan_deck_images` og `get_image_brief` med `workflow`: hvor bildearbeidet står, avledet av dekket selv.

- `workflow.complete` er en påstand om **dokumentet**: hvert planlagte bilde ligger i dekket. Den blir sann av opplastingene, ikke av noe agenten sier.
- `workflow.nextAction` sier hva som skal gjøres nå, og `workflow.remainingSteps` hva som gjenstår. Listen er tom når bildene er på plass.
- `workflow.completionCriteria` er hva fullført krever, også når et avbrudd hindrer resten.
- `workflow.forbiddenClosings` navngir avslutningene som er gale: å melde presentasjonen ferdig mens bilder mangler, å stoppe ved bildeplanen, å gi arbeidet med prompter og filer til brukeren, og å si at et bilde er på plass før kvitteringen sier det.

**Slaids later aldri som om det vet at et bilde finnes.** Det lagres ingen påstand om generering. Det eneste dekket kan observere, er at en bildesone holder en fil. Derfor er `images-in-deck` den eneste ferdig-tilstanden som gjelder bildene. Slaids kan ikke vurdere hva bildet viser, så det må agenten kontrollere.

Stadiene:

- **`no-planned-images`** — dekket planlegger ingen rasterbilder. Ferdig.
- **`plan-needs-repair`** — `checkImagePlan` har funn. Kontrollene leses før enhver ferdig-gren, så reserverte bildesoner uten bildeplan, eller planfeil i et dekk der hver sone har fil, kan ikke rapporteres som en leveranse. Oppføringene funnene peker på, rettes, og så lages bildene.
- **`awaiting-images`** — planen er i orden, og noen bilder mangler eller skal byttes ut: lag dem og last dem opp. Bilder som er på plass, røres ikke.
- **`images-in-deck`** — hver planlagt bildesone har fått en fil, og ingen er merket for utskifting. Ferdig.

Det finnes to gyldige stopp, og ingen andre: brukeren har uttrykkelig bedt om å stoppe, eller det foreligger en konkret teknisk blokkering som navngis — hvilket kall, hvilken feil.

### Ett enkelt bilde om igjen

Er ett bilde feil, merkes det med `replace: true`, og `get_image_brief` med `imagePlanIds` gir bestillingen for akkurat det bildet. Det nye bildet lastes opp med `replaceAssetId`. De andre bildene røres ikke. I editoren finnes den samme bestillingen bak «Kopier prompt».

Agenten oppgir aldri aspect ratio i fritekst. Det er nettopp den doble beskrivelsen som gjorde at brede prompter ble skrevet til nær kvadratiske soner.

### Bildedeponering: når brukeren legger inn filene selv

En bruker som har bildene fra et annet sted, kan legge inn alle på én gang. Kallet som skriver bildeplanen, åpner **bildedeponeringen**. Hver planlagte bildesone får det nummeret briefen bruker lagret internt på seg, og presentasjonen merkes som «venter på bilder» (`pending`). Ingen flere Slaids-kall kreves for å åpne eller holde deponeringen åpen.

Brukeren møter dette slik:

1. Presentasjonen åpnes, og en dialog forklarer at den har *N* bildeplasser som kan fylles automatisk. To valg: **«Generer og legg inn bilder»** eller **«Gå til editoren»**. Å velge editoren avslutter ingenting — knappen for bildebriefen øverst i editoren står der hele tiden.
2. Bildebriefen vises: den felles bildekonteksten øverst, og under den hele bestillingen som én tekst med en **«Kopier bildebrief»**-knapp. Ett fold ned ligger listen over de enkelte bildene, med «Kopier prompt» på hver rad — til å lage ett bilde om igjen.
3. Bildene lages i den samtalen briefen limes inn i, og lagres som separate filer. Heter de `1`, `2`, `3` … opp til *N*, leser Slaids rekkefølgen av navnene. Formatene kan gjerne være forskjellige: `1.png`, `2.jpg`, `3.webp`.
4. «Bildene er klare» åpner deponeringsdialogen. Filene dras inn eller velges, og hver av dem vises som et ekte miniatyrbilde med nummeret den får. Sier ikke filnavnene rekkefølgen, går dialogen over i **manuell rekkefølge**: bildene dras i riktig rekkefølge, posisjon 1 er bildeplass 1, og en enkel bekreftelse bekrefter arrangementet. **«Fullfør»** er deaktivert til nøyaktig *N* brukbare bilder er på plass.
5. Når deponeringen fullføres, lastes alle filene opp, hvert bilde havner i sonen det ble bestilt for, plassholderteksten forsvinner, og statusen settes til `completed`.

**De to måtene å angi rekkefølge på, og ingen tredje.** Enten utgjør filnavnene et komplett og entydig sett `1`…`N` — og da er navnene rekkefølgen, uansett hvilken rekkefølge filene ble valgt, droppet eller returnert i — eller de gjør det ikke, og da er det brukeren som sier den. Slaids gjetter aldri: `01.png`, `bilde1.png`, `1-final.png` og `slide2.jpg` er vanlige filnavn, ikke ødelagte tall, og de går inn i den manuelle rekkefølgen som alt annet. Å gjette ville satt et bilde på feil slide; å avvise dem ville avvist en helt ordinær leveranse.

Færre enn *N* filer betyr at flere kan legges til — de som alt er valgt beholdes. Flere enn *N* holder «Fullfør» deaktivert til de overskytende er fjernet. Hele settet går inn atomisk: en deponering som landet halvveis er nettopp den tilstanden denne flyten finnes for å unngå.

Sonene er vanlige bildeelementer hele veien; deponeringsnummeret er intern metadata på bildepanelet og vises aldri for publikum.

Endrer brukeren strukturen slik at koblingen brytes — sletter en nummerert bildesone, tømmer den eller gjør den om til tekst — advarer appen om at den automatiske innsettingen avsluttes for godt. Bekreftes det, settes statusen til `abandoned`, numrene fjernes, og dekket blir et vanlig dekk.

Reglene bor i `src/domain/imageDeposit.ts` og `src/domain/commands/imageDeposit.ts`, og er dekket av tester.

### Felles bildekontekst vs. motiv

To forskjellige ting, og de må holdes fra hverandre:

- **Felles bildekontekst** er det som er sant om alle bildene i dekket: uttrykk, realismegrad, lyssetting, kontrast, tidsperiode, miljø, bakgrunnskarakter, detaljnivå, fargeholdning, komposisjonsprinsipper, hvordan mennesker, dyr og gjenstander fremstilles, og hva som konsekvent skal unngås. Den står én gang, øverst i briefen, under «FELLES BILDEKONTEKST».
- **Motivet** er hva ett bestemt bilde viser, og hører hjemme i bildeplanens oppføring for den sonen.

Beskriver konteksten ett enkelt motiv, overstyrer den oppføringen for det bildet når de to settes sammen — og det er en av kontrollene Slaids faktisk melder fra om.

### Seriebriefen

Seriebriefen er bestillingen samlet i én tekst, for en bruker som ber om den og for en klient som ikke kan lage eller overføre bilder. Den er **generert**, ikke skrevet, og bærer ingen id-er eller filnavn fra Slaids. Antallet er lengden på listen, nummereringen er listens egen rekkefølge, og hvert aspect ratio er målt fra sonen bildet skal fylle. Formatet er dette:

```
Lag nøyaktig [ANTALL] separate bilder til én presentasjon.

VIKTIGE REGLER FOR LEVERANSEN
Hvert nummer nedenfor er én selvstendig bildefil.
[ANTALL] bilder betyr [ANTALL] separate bildefiler.
Ikke kombiner flere nummer i samme bilde.
Ikke lag collage, kontaktark, storyboard, diptyk, split-screen,
før/etter-paneler eller ett bredt bilde som viser flere av motivene samtidig,
med mindre dette uttrykkelig står i beskrivelsen av akkurat det bildet.
Bilde 1 skal bare vise motivet til bilde 1, bilde 2 bare motivet til bilde 2 osv.

Aspect ratio for hvert bilde er spesifisert eksplisitt.
Følg dette forholdet så nøyaktig som bildegeneratoren tillater.
Ikke gjør et stående eller nær-kvadratisk bilde liggende bare fordi motivet
også kunne vært fremstilt i landskapsformat.

Ingen tekst, etiketter, rammer eller infografikkelementer i bildene
med mindre dette eksplisitt er bedt om for det aktuelle bildet.

FELLES BILDEKONTEKST
[Dekkets felles bildekontekst, ordrett.]

BILDE 1 AV [ANTALL]
Aspect ratio: 4:5 (stående)

Motiv:
[...]

Komposisjon og utsnitt:
[...]

Faglige krav:
[...]

Unngå i akkurat dette bildet:
[...]

BILDE 2 AV [ANTALL]
...

FØR GENERERING
Kontroller at det er nøyaktig [ANTALL] separate bilder i listen,
at hvert bilde har ett eksplisitt aspect ratio,
at hvert nummer beskriver ett entydig motiv,
og at motivene ikke utilsiktet er slått sammen eller gjort til varianter
av det samme bildet.

Generer deretter alle [ANTALL] bildene i denne ene oppgaven, som [ANTALL]
separate bildefiler – én fil per nummer, aldri ett bilde som inneholder
flere av motivene.
```

Seksjoner som ikke sier noe, utelates — en overskrift over ingenting er en instruks om å tegne ingenting bestemt. For ett enkelt planlagt bilde er teksten grammatisk riktig i entall: «Lag nøyaktig 1 bilde til én presentasjon», og reglene om å kombinere flere nummer utelates, fordi det ikke finnes noe å kombinere det med.

### Prompten for ett bilde

For ett bilde alene komponerer Slaids en egen, selvstendig prompt. Den inneholder alt det ene bildet trenger, og ingenting som antyder at det finnes et bilde til: ingen opptelling, ingen nummerering, intet filnavn, ingen slide, ingen presentasjon og intet annet motiv. Formatet er dette:

```
Lag ett bilde.

Stil og kvalitet:
[Den felles bildekonteksten, ordrett — som stilen dette bildet skal ha.]

Motiv:
[...]

Komposisjon og utsnitt:
[...]

Faglige krav:
[...]

Unngå:
[...]

Format:
Aspect ratio 4:5 (stående). Følg dette forholdet så nøyaktig som
bildegeneratoren tillater, og gjør ikke et stående eller nær kvadratisk
bilde liggende fordi motivet også kunne vært fremstilt i landskapsformat.

Krav til bildefilen:
Ett motiv i ett bilde: ikke del flaten i paneler, ikke sett varianter av
motivet ved siden av hverandre, og ikke legg ramme rundt bildet. Ingen
tekst, etiketter eller infografikkelementer i bildet med mindre det er
bedt om over.
```

«Unngå» heter nettopp `Unngå` og ikke «Unngå i akkurat dette bildet», som briefen kaller den: i en prompt som *er* det eneste bildet som finnes, er «akkurat dette» en henvisning til de andre.

Begge malene bor i `src/domain/imagePlan.ts` og er dekket av tester. Utdragene over er en gjengivelse for lesere, ikke en andre normativ kilde: endres formatet, endres det der.

### Kontrollene før bildeplanen er ferdig

Slaids sjekker planen mot dekket og melder fra om:

- en bildeoppføring som ikke har noen bildesone lenger, verken på en slide eller i sandkassen;
- en bildesone som venter på en fil uten at noen oppføring beskriver den;
- en beskrivelse som oppgir et annet format enn sonen faktisk har — enten som et uttrykkelig formatuttrykk («panorama», «stående utsnitt», «liggende format», «portrettformat») eller som et skrevet forholdstall som ikke stemmer;
- en tekst som viser til de andre bildene («samme utsnitt som forrige bilde», «alle bildene skal ha samme stil») — hvert nummer skal beskrive ett motiv som står på egne ben;
- to oppføringer som i praksis beskriver samme motiv;
- en plassholdertekst på sliden som ikke lenger sier det samme nummeret som briefen — det skjer når slides flyttes etter at planen ble skrevet, og rettes med et kall til `plan_deck_images` uten endringer;
- planlagte bilder uten felles bildekontekst;
- en felles bildekontekst som gjentar motivet til ett enkelt bilde.

En tom liste betyr at *planen* er klar — ikke at bildearbeidet er ferdig. Hvor bildearbeidet står, svarer `workflow` på; se «Bildeplanen er et mellomsteg» over.


## 7. Komposisjoner som ofte fungerer

Dette er startpunkter, ikke maler.

### Hovedpåstand + forklaring + peers

En sterk faglig komposisjon er:

- et kort hovedutsagn øverst;
- en kort forklaring under;
- 2–4 likeverdige kort eller figurer i en rad nederst.

Dette fungerer når sliden først skal etablere én idé og deretter vise flere dimensjoner eller bevis som hører til den. Det er særlig effektivt når hver underdel har en kort, naturlig etikett.

### Direkte sammenligning

To likeverdige objekter → to like søskensoner. Dersom innholdet er kort, kan hvert kort få redusert høyde med luft over og under i stedet for å fylle hele hovedområdet.

### Bilde + kompakt kort

Et stort bilde kan dominere én side. Et kort med bare en kort forklaring på den andre siden trenger ikke strekke seg over samme høyde; bruk heller vertikal negativ plass rundt kortet dersom det gir bedre balanse.

### Taksonomi / katalog

Flere parallelle medlemmer → regelmessig grid eller rad med konsistent innholdstype.

### Oversikt + detaljer

Én overordnet idé → stor hovedsone, med en mindre nested gruppe for evidens eller detaljer.

### Fokus / pause

Ett stort bilde, ett tall eller én kort formulering kan få dominere en hel slide når poenget faktisk tåler det.

## 8. Farger skal støtte semantikk

Like roller bør ha en gjenkjennelig visuell grammatikk, men det betyr ikke at alle kort må ha identisk farge.

- samme farge kan understreke at flere kort tilhører samme gruppe;
- ulike, harmoniske headerfarger kan hjelpe publikum å skille to kontrasterende eller tydelig separate peers;
- fargevariasjon skal ha en funksjon, ikke være tilfeldig dekorasjon.

Typografi, kortform, spacing og hierarki bør være mer konsistente enn selve fargene.

Gradienter følger de samme reglene. Hvert fargefelt tar en hex-farge eller en
full gradientdefinisjon, og en gradient bør brukes nøkternt: på forsiden, en
inndelingsbakgrunn eller én fremhevet flate – ikke på hvert kort – og med samme
uttrykk gjennom hele dekket. `list_gradients` gir de innebygde og brukerens egne,
i den formen fargefeltene tar. Tekstfargen over en gradient utledes av
kontrasten over hele flaten, så fargene i en gradient bør være omtrent like lyse
eller like mørke.

En gradient kan også være en mesh-gradient (`type: "mesh"`): et rutenett av
fargede knutepunkter med myke overganger, gjerne fra en av de innebygde i
`list_gradients`. Den er mer uttrykksfull enn en lineær gradient og bør brukes
enda mer nøkternt – én bakgrunn på forsiden eller en inndeling, ikke bak hvert
kort. En animert mesh-gradient beveger seg i presentasjonsmodus; bruk den
sjelden, særlig bak tekst, og da på en side med lite tekst, med små fargeavvik
og rolig hastighet. Eksport og miniatyrer viser stillbildet.

Kortene kan i tillegg gjøres gjennomsiktige og få bakgrunnen uskarp og lysere
eller mørkere bak seg (§ 14.3: `opacity`, `blur` og `brightness`, der 1 er
nøytral lysstyrke). Temaet har én fellesverdi per egenskap (`cardEffects.shared` i
`set_theme`), og kortbakgrunnen, korttittelen, tittelpillene og aksentformateringen
følger den til en egenskap frikobles med et eget tall (`null` kobler den til igjen).
Ved behov kan et enkelt kort overstyre (`surfaceEffects` i `set_zone_card`, der
`null` går tilbake til temaet). Standard er heldekkende kort
uten effekt, og det passer de fleste dekk. Effektene er et virkemiddel som henger
sammen med bakgrunnen: over en gradient eller mesh-gradient kan en svak
gjennomsiktighet med litt uskarphet la bakgrunnen skimte gjennom uten at teksten
blir urolig, mens uskarphet over en ensfarget bakgrunn ikke gjør noe. Lav
dekkevne over en urolig eller animert bakgrunn går ut over lesbarheten.
`validate_slide` og `validate_presentation` rapporterer slike flater i
`contrast`, det samme som kontrastmerket i editoren. Et slikt funn rettes med
høyere dekkevne eller en roligere bakgrunn; mer uskarphet løser det ikke. Når
verken svart eller hvit tekst når kravet, tegnes teksten hvit med tynn svart
kontur og skygge – en nødløsning, ikke en garanti for lesbarhet. Bruk samme effekt i hele
dekket eller en inndeling, og kontroller med en rendret forhåndsvisning.

Kort, bilder, piller og miniapp-rammer kaster én felles skygge (§ 15.6 C).
`boxShadows` i `set_theme` skrur den av og på og beholder verdiene; `boxShadow`
endrer `blur`, `spread`, `offsetX`, `offsetY`, `color` og `opacity` hver for seg,
i logiske slide-px. Standardskyggen er myk og nøytral og passer de fleste dekk.
En skarp, farget eller langt forskjøvet skygge er et tydelig stiltrekk: bruk den
bevisst, i hele dekket, og sjekk at den ikke når inn over nabokortene i gapet.
Skyggen er bare maling og endrer aldri plassen innholdet har.

Slidetittelen kan tegnes som ren tekst (standard) eller som en tittelpille i
aksentfargen til inndelingen som styrer sliden (`slideTitleStyle` i
`set_theme`). Valget gjelder hele dekket og gir slidetitlene samme form som
inndelingspillene. Pillen er like bred som teksten og står der tittelens
justering sier. Den gjør tittelsonen litt høyere og gir teksten litt mindre
bredde, så den passer best med korte titler og aksentfarger med god kontrast.

`slideTitleStyle: 'edge-pill'` er den samme pillen, kantforankret (§ 15.6 E):
en venstre- eller høyrejustert tittel får fyllet helt ut til slidekanten på den
siden, med bare den innvendige enden avrundet, og teksten står der ren tekst
ville stått. En midtstilt tittel har ingen kant å forankres i og tegnes som
vanlig pille. Stilen er global, justeringen per slide (`align` i
`set_slide_title`); bruk samme justering på titlene i dekket så kantene står
likt.

En logo i et øvre hjørne kan stå på samme rad som slidetittelen i stedet for i
en egen stripe over den (`slides.titleRow` i `set_theme_logo`). Tittelsonen blir
da smalere på logoens side, med ett gap mellom, en midtstilt tittel sentreres i
plassen som er igjen, og raden blir høyere bare hvis logoen er høyere enn
tittelen. Logoen tar høyst halve raden. Slides uten tittel, og slides der en
`edge-pill`-tittel er justert mot logoens side, beholder egen stripe;
`inspect_slide` sier per slide om logoen deler rad (`logoSharesTitleRow`). Å
flytte logoen inn på raden gir titlene mindre bredde, så en tittel som da ikke
får plass, avvises med `CONTENT_DOES_NOT_FIT`.

Tittelpillene (forsiden, inndelingene og slidetitlene som pille) og
aksentformateringen i teksten – overskrifter tegnet som pille – er egne grupper
av bakgrunnseffekter i temaet (`cardEffects.titlePill` og `cardEffects.accent`),
med de samme tre egenskapene, og følger fellesverdien til de frikobles. En
pille i et gjennomsiktig kort ser kortet bak seg, så lysstyrkene ganges sammen;
hold dem nær 1 når både kortet og pillene har lysstyrke, og kontroller
kontrasten.

## 9. Kilder går gjennom referansesystemet

Når en faktapåstand støttes av en ekstern kilde, registrer kilden i Slaids sitt innebygde referansesystem og la tekstblokken bruke en citation som peker på den. Slaids sine avledede referansesider genererer selve kildelisten – agenten skriver aldri et nummer eller en bibliografi for hånd.

Ikke opprett en egen slide bare for å ramse opp kilder eller referanser. Unntaket er en faglig slide brukeren uttrykkelig har bedt om, som diskuterer f.eks. evidenskvalitet eller metodiske begrensninger; selv da hører selve bibliografien hjemme i referansesystemet, ikke skrevet eller tegnet som en liste på sliden.

En konsekvens av dette: en faktapåstand som trenger en citation skal aldri bakes inn som tekst i en SVG. Det er nettopp den veien som omgår citation-systemet, og validatoren kan ikke lese SVG-tekst som en referanse.

## 10. Fit er redaksjonell tilbakemelding

Når noe ikke får plass:

1. kort ned teksten;
2. fjern redundans og detaljer som kan sies muntlig;
3. sjekk om grouping er feil;
4. juster vekter dersom hierarkiet tilsier det;
5. bygg om treet hvis relasjonen er feil representert;
6. del sliden hvis den egentlig gjør flere kommunikative jobber.

Ikke løs overflow ved å gjøre skriften stadig mindre eller ved å lage ekstremt smale soner.

## 11. Visuell konsistens uten layoutmonotoni

Repeter den samme visuelle grammatikken for like semantiske roller:

- typografi;
- korttype;
- hierarki;
- fargebruk med samme betydning;
- rekkefølge i gjentatte sammenligninger.

Varier geometrien når innholdsrelasjonen endres. Et godt dekk trenger ikke at hver slide ser ulik ut, men det skal heller ikke falle tilbake til samme layout bare fordi den er enkel å produsere.

## 12. Overganger og nøkkelbilder

Overganger og nøkkelbilder er pedagogiske verktøy for å styre publikums oppmerksomhet – ikke dekorasjon. Begge er av som standard, og et dekk uten dem er et godt dekk.

### Overganger mellom slides

Standard er momentant sideskift. En rolig `crossfade` eller `fade-through` (via presentasjonsflatens mørke bakgrunn) kan gjøre skiftene mykere. Arven har tre nivåer – presentasjonen, inndelingen og den enkelte sliden – og nærmeste nivå vinner.

- Velg én standard for hele dekket, med standardvarigheten.
- Bruk eventuelt en annen overgang inn til inndelingene, for å markere at en ny del begynner.
- Ikke gi enkeltslides egne overganger for effektens skyld. En overgang skal ikke legges merke til.
- Slides med video skifter alltid momentant, og redusert bevegelse gjør alle skift momentane.

### Slides som begynner av seg selv

En slide venter på et trykk som standard. Med `set_slide_start` kan den i stedet begynne når alt på siden før er ferdig, for én slide eller hele presentasjonen.

- La den som presenterer, styre takten. Velg automatisk bare når brukeren ber om det, for eksempel til en skjerm uten foredragsholder.
- Gi publikum tid til å lese siden før. Standarden på tre sekunder passer til lite tekst; en tettere side trenger mer.
- Skal alt gå uten trykk, må også nøkkelbildene ha automatisk start.

### Nøkkelbilder

Et nøkkelbilde sier hvordan hele sliden ser ut på ett tidspunkt. Slaids lager bevegelsen mellom dem, og publikum går videre med samme trykk som ellers. Vanlige slides og inndelinger kan ha nøkkelbilder; miniapper, videoslides og avledede sider kan ikke.

Bruk dem bare der rekkefølgen hjelper publikum:

- **Gradvis avdekking** når publikum ellers ville lest foran det du sier: en rekke argumenter som bygger på hverandre, en prosess i steg, et spørsmål før svaret, en hypotese før resultatet.
- **Fremheving** når én del av en kompleks slide skal diskuteres mens resten står som kontekst: ett kort i en sammenligning, én del av en figur med forklarende kort rundt.

Ikke bruk dem på hver slide, for å avdekke kort én for én når de uansett leses som én helhet, eller for å gjøre en enkel slide «levende».

Slik lager du dem:

- **Få nøkkelbilder.** De fleste slides trenger ingen, og to–fire er som regel nok. Trenger en slide mange, er den ofte to slides.
- **Hurtigkommandoene først.** Avdekk, skjul, fremhev og opphev fremheving dekker nesten alle behov, og de lager nøkkelbildene selv, også utgangstilstanden. Sett enkeltverdier bare når det er noe de ikke kan.
- **Bevegelse bare når den hjelper publikum.** La en forskyvning, en tittel som flytter seg eller et panel som trekkes ned, vise en sammenheng: at noe kommer fra noe annet, eller at to ting hører sammen. Skriveeffekt og sprett passer sjelden, og aldri på flere slides på rad.
- **Behold standardtimingen.** Automatisk videre passer bare når to bevegelser er ett poeng.
- **Hvert nøkkelbilde er fullstendig.** Et element du ikke nevner, vises i sin vanlige utforming, ikke «som i forrige». Det som skal være skjult i tre nøkkelbilder, må være skjult i alle tre.
- **Sliden er fortsatt én helhet.** Et skjult element beholder plassen sin, og nøkkelbilder endrer aldri layout, fit eller tekst. PDF, miniatyrer og redigering viser alt innhold i vanlig utforming.
- **Ikke dekk en video.** Et element som flyttes inn over en video, skjuler den for publikum.

Les elementene og hierarkiet fra slidens inspeksjon. Et element inne i et annet følger det: er kortet skjult, er tittelen i det også skjult. Se på de viktigste nøkkelbildene i en rendret forhåndsvisning, og les varslene i valideringen før du leverer. Automatiske beskrivelser i inspeksjonen sier hva publikum ser skje i hvert nøkkelbilde; er en av dem «Ingen endring», er nøkkelbildet trolig overflødig.

## 13. Anti-mønstre

Unngå aktivt:

- publikumsinnhold som beskriver Slaids, layoutvalget eller agentens arbeidsprosess;
- oppdiktede eller parafraserte «sitater» brukt som dekorasjon;
- negativt rom mellom sideordnede kort når det bare gjør kortene smalere;
- store synlige kort med svært lite tekst og unødvendig mye tom høyde når en enkel vertikal trim ville gitt bedre balanse;
- å bruke negativt rom for å demonstrere at presentasjonen har negativt rom;
- å skrive en bred, liggende bildeprompt til en nær kvadratisk eller stående sone;
- å oppgi aspect ratio i fritekst i stedet for å la sonen bestemme den;
- å be brukeren kopiere prompter, laste filer ned eller opp, eller bekrefte hver pulje;
- å la bildegeneratoren samle flere motiver i én fil;
- å melde presentasjonen ferdig mens planlagte bilder mangler, eller å stoppe ved bildeplanen;
- å lage et ferdig bilde på nytt når arbeidet fortsetter, eller når bare overføringen feilet;
- å laste opp etter nummer eller antatt rekkefølge i stedet for til sliden og sonen planen oppgir;
- å bruke en aksent som om den var kortets hovedoverskrift, der korttittelen skulle båret navnet;
- å tegne en hel slide, en slideoverskrift, kort eller korttitler som SVG i stedet for å bruke Slaids sine egne innholdstyper;
- å tegne mennesker, dyr, bygninger eller andre illustrasjonsmotiver som hjemmelaget SVG i stedet for et rasterbilde eller en planlagt bildesone;
- å tegne en litteraturliste eller kildeoversikt som SVG i stedet for å bruke referansesystemet;
- å bruke bilder som ren fyllmasse;
- én stor tekstsone + punktliste som generelt standardsvar;
- gjennomsiktig container brukt som format for primært tekstinnhold;
- navngitte, parallelle enheter uten synlig innramming, der korttittelen kunne båret navnet — også når enheten bæres av et bilde;
- flere navngivbare konsepter i én punktliste når de burde være peers;
- nested splits uten faktisk hierarki;
- asymmetri uten semantisk grunn;
- tekst lagt inn bare for å fylle tom plass;
- nøkkelbilder på hver slide, avdekking av kort én for én uten pedagogisk grunn, eller ulike overganger slide for slide for effektens skyld;
- mange nøkkelbilder på en slide, eller bevegelse, sprett og skriveeffekt som ikke viser publikum noe;
- å levere en presentasjon som bare er strukturelt validert, uten at representative slides – særlig med egenprodusert SVG – faktisk er rendret og sett på.

## 14. Arbeidsflyt

For hver slide:

1. Formuler én kommunikativ oppgave.
2. Kontroller at alt planlagt publikumsinnhold faktisk handler om denne oppgaven.
3. Dekomponer stoffet i semantiske enheter.
4. Uttrykk enhetene som Slaids-soner og native innholdstyper – sonetreet, overskriften, tekst og kort er komposisjonen, ikke en SVG.
5. Still bildespørsmålet for hver sone som trenger visuelt innhold: er behovet et illustrasjonsbilde eller en diagrammatisk figur?
6. Illustrasjonsbilde → raster: lag bildesonen slik at formatet passer motivet, og legg bildet inn i bildeplanen. Når sonene er stabile, lager du bildene i puljer og laster dem opp. Diagrammatisk figur → SVG, avgrenset til den ene sonen den fyller.
7. Klassifiser relasjonen mellom enhetene og bygg det enkleste sonetreet som gjør relasjonen synlig.
8. Velg innholdstype og vekter etter semantisk rolle — før teksten skrives, ikke etter. Primært tekstinnhold er et `titled-card` med mindre du kan si hvorfor ikke.
9. Skriv kort tekst; bruk avsnitt eller linjeskift når en romslig flate har flere tydelige delpoenger, og bruk citations der en faktapåstand trenger en kilde.
10. Bruk quote bare når et ekte sitat fortjener det.
11. Bruk negativt rom bare når du kan forklare den konkrete kompositoriske gevinsten; særlig for å trimme høyden på synlige kort med lite innhold.
12. Render representative slides og inspiser dem visuelt – spesielt slides med egenprodusert SVG – før dekket anses ferdig. Strukturell validering er nødvendig, men ikke tilstrekkelig.

### Kontrollpunkter

For hver tekstsone:

1. Har jeg brukt `container` eller `untitled-card` der dette egentlig burde vært et `titled-card`?
2. Har jeg brukt en aksent som om den var kortets hovedoverskrift, der korttittelen skulle båret navnet?
3. Kunne dette tekstinnholdet vært fordelt på flere mindre soner med hver sin korttittel?
4. Hvis ikke: kunne sonen likevel fått bedre intern oppdeling med subfelter og aksenter?

Når første hele utkast står:

1. Har semantisk like elementer fått lik visuell behandling gjennom hele presentasjonen?
2. Passer fargevalgene til temaene og strukturen, og bærer de mening i stedet for å være dekorasjon?
3. Har flere slides falt tilbake til det samme standardmønsteret uten god grunn?
4. Er bildeplanen i samsvar med sonene: én oppføring per planlagt bilde, og ingen ventende sone uten oppføring?
5. Stemmer hvert planlagt motiv med formatet på sonen det skal ligge i?
6. Er to planlagte bilder blitt så like at de i praksis beskriver nesten samme motiv?
7. Er hvert planlagte bilde på plass, og er det sett på både som fil og på sliden?

Når kontrollpunktene er besvart, det du fant er rettet og `workflow.remainingSteps` er tom, er arbeidet ferdig: ikke start en ny forbedringsrunde uten at det er kommet en ny instruks eller et nytt funn. I `no-planned-images` og `images-in-deck` er listen tom. I `awaiting-images` mangler bilder: fortsett, eller si hva som mangler og hvorfor hvis noe hindrer deg.

Den viktigste testen er fortsatt:

> **Hvis jeg bare så geometrien og innholdstypene, ville hierarkiet og relasjonene fortsatt ligne på det innholdet prøver å si?**

Legg nå til en andre test:

> **Hvis jeg fjernet alle forklaringer om designprosessen og alt dekorativt tekstgrep, ville sliden blitt faglig svakere? Hvis nei, skulle de elementene aldri vært der.**
