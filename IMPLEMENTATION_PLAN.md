# Slaids – implementeringsplan

> **Status:** Normativ teknisk og produktmessig plan for første utviklingsfase.  
> **Erstatter:** `VISION.md` som aktiv spesifikasjon. Den opprinnelige visjonen skal arkiveres, ikke slettes.  
> **Mål:** Gjøre Slaids raskt operativt som en faktisk presentasjonseditor, samtidig som fundamentet er robust nok til senere Supabase-, API- og agentintegrasjon.

---

## 1\. Produktmål

Slaids er en desktop-først, nettleserbasert presentasjonseditor for å lage, lagre og vise 16:9-presentasjoner.

Produktet skal **ikke** forsøke å gjenskape PowerPoint. Hovedstyrken skal være det motsatte av fri plassering: innhold skal tvinges inn i et matematisk, konsistent layoutsystem som gjør presentasjoner ryddige, geometrisk stabile og visuelt konsistente.

Kjerneideen er:

1. Hver slide har et fast logisk 16:9-rom.
2. Slidens hovedområde består av et rekursivt tre av soner.
3. Soner deles ved eksplisitte forholdstall.
4. Innhold finnes kun i bladsoner.
5. Alt innhold holder seg innenfor sonen sin.
6. Samme globale gap skal gjelde mellom faktisk innhold uavhengig av hvor dypt layoutet er nestet.
7. Presentasjonens bakgrunn og fonter er globale for presentasjonen, ikke per slide.
8. Editor og presentasjonsmodus skal bruke samme geometriske sannhetskilde.

### Ikke-mål i første fase

Følgende skal ikke forsinke en operativ editor:

- PowerPoint-eksport;
- Supabase;
- innlogging;
- flerbrukerfunksjoner;
- REST-API;
- MCP-server;
- agenttokens;
- avansert ekstern integrasjon.

Disse skal kunne legges til senere uten at domenemodellen må skrives om.

> **Oppdatert:** Supabase og innlogging er ikke lenger ikke-mål. Den operative
> editoren står, og Supabase er nå primær persistens i konfigurert produksjon –
> se § 18 og § 43. Domenemodellen ble ikke skrevet om: byttet skjedde bak
> `SlaidsRepository`, akkurat slik denne planen forutsatte. REST-API, MCP-server
> og agenttokens er fortsatt ikke-mål.
>
> **Oppdatert:** deling er bygget – se § 43.5. Det er ikke en flerbrukerfunksjon,
> og «flerbruker» er fortsatt et ikke-mål. Deling er publisering: en hemmelig
> lenke til en skrivebeskyttet kopi. Det finnes ingen invitasjoner, ingen roller,
> ingen skrivetilgang for andre enn eieren, og ingen katalog å finne delte
> presentasjoner i.
>
> **Oppdatert:** mobilredigering var et ikke-mål i første fase og er det ikke
> lenger. Slaids er fortsatt desktop-først, men ikke desktop-eksklusivt: den
> samme domenemodellen, geometrien og de samme kommandoene betjenes fra en
> kompakt arbeidsflate når vinduet er for lite til tre permanente kolonner – se
> § 44.5. Det ble ikke laget en egen mobil presentasjonsmodell, og ingenting av
> dette rørte dokumentformatet.

---

## 2\. Prioriteringsprinsipp

Første store PR skal være en **maksimal vertikal slice**, ikke en ren scaffold- eller arkitektur-PR.

Det viktigste tidlige spørsmålet er om den constrained layout-editoren faktisk fungerer godt å bruke. Derfor skal vi få et ekte UI som kan testes manuelt så tidlig som mulig.

Første milepæl er at brukeren kan:

1. åpne appen;
2. opprette en presentasjon;
3. velge bakgrunn og fonter;
4. opprette slides;
5. velge med/uten tittel;
6. splitte soner med forholdstall;
7. neste soner;
8. legge inn kort/beholdere;
9. skrive og redigere tekst;
10. bytte og reorganisere slides;
11. reloade nettleseren uten datatap;
12. vise presentasjonen i presentasjonsmodus.

Når dette fungerer, skal agenten **ikke stoppe**. Den skal fortsette ned den prioriterte backlogen så langt det er teknisk forsvarlig innen samme PR.

---

## 3\. Teknologistack

Anbefalt første stack:

| Lag               | Valg                      | Begrunnelse                                                   |
| ----------------- | ------------------------- | ------------------------------------------------------------- |
| App               | React + TypeScript + Vite | Egnet for kompleks klientinteraksjon og rask iterasjon        |
| TypeScript        | `strict: true`            | Reduserer skjult state-/modellfeil                            |
| Runtime-skjema    | Zod                       | Validering, schemaVersion og senere import/API                |
| Rich text         | Tiptap / ProseMirror      | Strukturert dokumentmodell, egne nodes, tabeller og citations |
| UI-primitiver     | Radix Primitives          | Robuste dialoger, popovers, tooltips, slider osv.             |
| Drag-and-drop     | dnd-kit                   | Kontrollerbar DnD, sensors og DragOverlay                     |
| Persistens (produksjon) | Supabase (Postgres + Storage) | Data følger Slaids' ene tillatte bruker; RLS avviser alle andre Auth-brukere |
| Persistens (lokal/test) | IndexedDB via Dexie | Bedre enn localStorage for strukturert data og Blobs          |
| Auth              | Supabase Auth             | Én fast personlig Slaids-bruker i Slaids' eget Supabase-prosjekt |
| Unit tests        | Vitest                    | Domenelogikk og geometri                                      |
| E2E/browser       | Playwright                | Reelle arbeidsflyter, browser-geometri og screenshots         |

State-bibliotek (Zustand/Redux e.l.) er sekundært. Det avgjørende er at UI-et **ikke muterer domeneobjekter direkte**.

---

## 4\. Fast logisk koordinatsystem

Alle slides skal ha samme logiske dimensjoner:

```ts
export const SLIDE_WIDTH = 1600
export const SLIDE_HEIGHT = 900
```

Editorviewporten kan være større eller mindre, men sliden rendres i dette designrommet og skaleres uniformt til tilgjengelig plass.

Konsekvenser:

- samme geometri på laptop og stor monitor;
- presentasjonsmodus og editor deler samme layout;
- browserens aktuelle CSS-piksler blir ikke sannhetskilden;
- hit-testing kan konvertere pointer-koordinater til 1600×900-koordinater;
- unit tests kan teste layout uten browser.

---

## 5\. Sonemodell: én entydig invariant

Layoutet skal representeres som et rekursivt `split | leaf`-tre.

```ts
type LayoutNode = SplitNode | LeafNode

type SplitNode = {
  id: string
  kind: 'split'
  axis: 'x' | 'y'
  weights: number[]
  children: LayoutNode[]
}

type LeafNode = {
  id: string
  kind: 'leaf'
  content: ZoneContent | null
}
```

### Harde regler

- En `SplitNode` har barn og **aldri innhold**.
- En `LeafNode` kan ha innhold og **aldri barn**.
- `children.length === weights.length`.
- En split har minst 2 og maks 10 barn.
- Alle vekter er **hele tall mellom 1 og 10**. En lagret layout inneholder
  aldri desimaler, 0, negative tall eller tall over 10; ønsker som ikke er det
  kvantiseres til nærmeste lovlige forhold før de måles og lagres. Se §11.5.
- Roten for hovedområdet kan ikke slettes.
- Layouttreet normaliseres etter strukturelle endringer.

Dette fjerner tvetydigheten rundt «sone med både innhold og subsoner».

### Splitting av en leaf med innhold

Hvis en leaf med eksisterende innhold splittes:

1. leaf erstattes atomisk av en split;
2. nye leaf-barn opprettes;
3. eksisterende innhold må enten:
   - flyttes til ett eksplisitt valgt barn dersom `canFit()` godkjenner det; eller
   - flyttes til Sandbox;
4. ingen mellomtilstand med både barn og innhold er tillatt.

### Sletting

Ved sletting av et barn:

- søsknenes tilgjengelige plass fordeles på nytt ved samme vekter/prinsipp;
- dersom en split står igjen med ett barn, kollapses splitten automatisk til dette barnet;
- subtree-sletting skal være eksplisitt og håndteres atomisk;
- innhold skal ikke gå tapt uten at handlingen kan angres.

Eksplisitte slettehandlinger som kan angres i editoren, utføres direkte uten
bekreftelse (tidligere brukerinnstillingen «Færre popuper», nå alltid slik).
Innholdet slettes fremfor å flyttes til sandkassen, og Ctrl+Z gir det tilbake.
Bekreftelse for permanent sletting og avbrudd av en aktiv bildedeponering vises
fortsatt.

---

## 6\. Geometry engine: produktets viktigste tekniske kjerne

Det globale gapkravet skal løses matematisk, ikke ved å håpe at nestede CSS-grid/margins oppfører seg riktig.

Definer et globalt design-token:

```ts
export const G = 24
```

Den eksakte verdien er justerbar senere. Arkitekturen skal ikke avhenge av `24`.

En ren funksjon beregner rektangler:

```ts
computeLayoutRects(
  node: LayoutNode,
  rootRect: Rect,
  gap: number
): Map<NodeId, Rect>
```

For en split langs én akse med tilgjengelig lengde `L`, `n` barn og vekter `w_i`:

```text
usable = L - G * (n - 1)
unit = usable / sum(weights)
childLength[i] = unit * weights[i]
```

Barna plasseres sekvensielt med **nøyaktig `G` mellom seg**.

### Viktig semantikk

`G` måles mellom layout-/border-bokser. Box shadows regnes ikke som geometri.

Strukturelle noder skal ikke innføre egne margins/padding som dobler gap ved nesting.

### Krav til geometry engine

Den skal:

- være ren og deterministisk;
- være uavhengig av React;
- returnere rect for hver node;
- validere at ingen leaf går utenfor parent;
- håndtere flyttall robust;
- ha omfattende unit tests;
- brukes av både rendering og hit-testing;
- senere kunne brukes av API/agentvalidering.

---

## 7\. Minimumsstørrelse og maksimal nesting

Det skal ikke være en vilkårlig maksdybde som «4 nivåer».

Splitting stoppes når geometri gjør resultatet ubrukelig — og «ubrukelig»
avhenger av hva sonen skal inneholde, ikke av ett globalt tall.

### Minstemålet er innholdstypens

Det finnes ingen felles minstestørrelse alle blader må klare. Domenet svarer i
stedet på ett spørsmål, i `src/domain/contentSize.ts`:

> Kan denne innholdstypen tegnes i dette rektangelet?

- **Negativt rom** (§7.1) har ingen minstestørrelse. Det tegner ingenting, så
  ingen rektangel er for lite for det.
- **En tom sone** — `content: null` — har heller ingen. Den tegner heller
  ingenting; forskjellen på de to er hva de *betyr*, ikke hvor små de kan være.
- **Tekstbærende typer** (`container`, `untitled-card`, `titled-card`) trenger
  bredden en linje løpende tekst er lesbar i, og høyden av sitt eget krom pluss
  én linje: kortpadding, og for et kort med tittel også tittelfeltets høyde.
  Høyden er derfor avledet av temaets tokens og vokser med skriftstørrelsen.
- **Bildetyper** trenger flaten et bilde fortsatt er et bilde i.

De to tallene som er skjønn og ikke aritmetikk står igjen som tokens:

```ts
export const MIN_TEXT_WIDTH = 180
export const MIN_IMAGE_SIZE = 120
```

En foreslått split kan bare committes dersom hvert nytt leaf-/subtree-rektangel
er gyldig for det innholdet det faktisk har. Nye, tomme barn begrenser derfor
ingenting, og en split i luft er lovlig ved ethvert forhold stigen kan uttrykke.
Én ting gjelder uansett innhold: en split med `n` barn trenger plass til sine
`n - 1` mellomrom, ellers har barna ingen lengde i det hele tatt.

Hvis valgt sone har innhold, måles mottakerbarnet både mot innholdstypens
minstemål (`ZONE_TOO_SMALL`) og mot `canFit()` (`CONTENT_DOES_NOT_FIT`). De to
er ulike feil fordi de har ulik reparasjon: større sone, eller kortere tekst.

Den samme regelen brukes av layout- og ratio-kommandoene, innholdsvelgeren i
alle flater, drag/placement-targets, `validateSlideGeometry` og Agent Core. Det
finnes ingen egen implementasjon for editoren og en annen for agenten.

### Hard og myk minstegrense

En sone med innhold har to grenser, og de betyr forskjellige ting
(`src/domain/softSize.ts`):

- **Hard minstegrense** er innholdstypens minstemål over: hva typen trenger
  *tom*. En gruppe trenger hvert barns harde grense pluss mellomrommene mellom
  dem (`minimumSizeFor`). Den håndheves alltid, av alle, også når et menneske
  drar (`ZONE_TOO_SMALL`).
- **Myk minstegrense** er den minste størrelsen der *det innholdet sonen faktisk
  har* får plass med normal typografi: tekstmengden, temaet, fonten,
  korttittelen, delfeltene, bildeteksten. Den er ikke et tall som lagres, men et
  svar fra den samme fit-målingen som alt annet (`canFit`, DOM-måleren
  offscreen). For en agent er den bindende (`CONTENT_DOES_NOT_FIT`). For en
  person som drar, er den en magnetisk grense som kan overvinnes (§11.5,
  «Den myke grensen under dra»).

**En person nektes aldri en endring fordi innholdet ikke får plass.** Bare en
person kan lagre innhold under den myke grensen, og en person kan gjøre det på
alle måter: dra eller skrive en sone mindre, skrive eller lime inn mer tekst
enn det er plass til (§17, «Skriving i en sone»), velge en annen font, mer
luft, større skriftstørrelse eller et annet kortutseende i temaflaten,
plassere innhold fra sandkassen eller flytte, kopiere og lime inn innhold i en
for liten sone, dele en sone eller endre en deling (retning, antall,
forholdstall), legge til delfelt, bytte innholdstype, legge til en bildetekst,
slå på slidetittelen igjen, gi en slidetittel eller en inndelingsside en lengre
tekst, og flytte slides eller sitere slik at citation-numre et annet sted blir
bredere. Det som ikke lenger får plass i normal størrelse, tegnes mindre og
merkes (§17, «Forminsket visning»); ingenting skjules og ingenting avvises.

Alt dette har én inngang: `src/domain/commands/manualLayout.ts`. `HUMAN_EDIT`
er valgene hver kommando i grensesnittet kjøres med, og
`setSplitWeightsByHand`, `rearrangeZonesByHand` og `setBodyWeightsByHand` er
geometrikommandoene for drag og størrelsesknapper. Kommandoene er de samme som
alle andre bruker, men uten fit-målerne — slik at verken plassering eller
fit-regresjon vurderes, mens hard minstegrense, kvantisering, strukturregler og
luftregelen gjelder uendret. Modulen er ikke eksportert fra
`commands/index.ts`, og `manualLayout.boundary.test.ts` feiler hvis noe utenfor
`src/ui/` importerer den. Det finnes ingen API-parameter som slår av
fit-regelen: agentoperasjonene har strikte inndataskjemaer, sender alltid
fit-målerne (`structuralOptions`), og en ukjent nøkkel som `allowOverflow`
avvises.

En sone en person har gjort for liten, er fortsatt ugyldig sett fra agenten:
`inspect_slide` melder `fits: false`, `validate_slide` melder
`CONTENT_DOES_NOT_FIT`, og fit-regelen («aldri verre») gjør at en agent kan
reparere den — gjøre den større, korte ned teksten — men aldri gjøre den
mindre eller fylle den med mer. Den forminskede visningen (§17) påvirker ingen
av disse svarene; de måles alltid i normal størrelse.

---

## 7.1\. Negativt rom

Bevisst luft er et designgrep, ikke en ugyldig layout. Innholdstypen
`negative-space`:

- har ingen tekst, filer, subfelter eller annen payload — det er definisjonen,
  ikke en utelatelse;
- tegner ingenting, hverken i editoren eller i presentasjonen;
- har ingen minstestørrelse og kan være vilkårlig liten.

**Tom sone og negativt rom er to forskjellige ting.** En tom sone (`content:
null`) er et hull forfatteren ennå ikke har fylt: editoren tilbyr
innholdsvelgeren i den, og `inspect_slide` rapporterer `empty: true`. Negativt
rom er en beslutning: velgeren er borte, og agenten leser
`contentKind: 'negative-space'`. De skilles overalt på om det finnes et
innholdsobjekt — aldri på hva sonen tilfeldigvis tegner.

Å konvertere innhold *til* negativt rom er den ene konverteringen som ikke kan
ta noe med seg. Den avvises derfor når sonen har noe å miste; «Tøm sone» parkerer
innholdet i sandkassen først, og den tømte sonen kan så gjøres til luft.

Å legge til innholdstypen krevde ingen migrasjon: ingen lagret dokument endrer
form, og et lagret tomt blad er fortsatt `content: null`.

### Luft holdes samlet

To negative rom som møtes, er ett rom tegnet to ganger. Hver skriving av en
innholdsslide går gjennom `withSlide`, og der slår `mergeNegativeSpace` dem
sammen til ett. Regelen er uavhengig av hvordan luften oppsto – et drag, en
sletting mellom to luftsoner, «gjør til negativt rom» ved siden av luft, en
duplisering, en ny slide fra en mal eller fra agenten – fordi den sitter i
`normalizedSlide`, som begge dørene inn i dekket bruker: `withSlide` for én
slide og `withSlides` for en ny slideliste.

Det som teller, er kanten slik den står på sliden, ikke hvor dypt i treet
luften ligger. Luft ytterst i en split med **samme akse**, som ligger mot luft
utenfor den, er samme rom: `[n, [n, a, n], n]` lagres som `[n, a, n]`, og det
gjelder gjennom flere nivåer. Luft i en split som går **på tvers** dekker bare
en del av kanten og er annen luft; den røres ikke.

**Sammenslåing endrer bare luft.** Langs aksen beholder hver innholdssone sin
andel av raden eksakt – eller, der luften må gi fra seg plass for å passe
stigen 1–10, vokser alt innholdet i raden med én og samme faktor, så forholdet
mellom sonene er eksakt og ingen blir mindre. Luft kan bare gis fra seg i en
split som ingen split over seg med samme akse har; ellers ville én del av en
rad vokse mot resten av den. Hvert møte løses med den omskrivingen som lar
innholdet vokse minst, og hver måles mot det løftet før den tas:

- **søsken:** en rekke luft side ved side blir det **første** bladet, med
  hele rekkens vekt;
- **løfte ut:** nøstet luft tas ut til splitten der den møter naboen, og
  slås sammen der; gruppen den forlot beholder id og indre forhold;
- **slå sammen grupper:** to grupper som møtes med luft blir én, den første,
  med luften i midten: `[[a, n], [n, b], c…]` blir `[[a, n, b], c…]`. Slik får
  også en split med 10 barn slått sammen luften – den får ett barn færre, ikke
  ett flere;
- **droppe den ytre:** den ytre biten utelates så den nøstede er all luften:
  `[n, [[n, a], b]]` med `a : b = 1 : 110` blir `[[n, a], b]`, der alt
  innholdet vokser likt.

En split som ender med ett barn, erstattes av barnet. Finnes ingen omskriving
som holder løftet, kan stigen 1–10 ikke vise det innholdet med én bit luft.
Da står treet som det er, og en kommando som ville skapt et slikt møte avvises
med `NEGATIVE_SPACE_CANNOT_MERGE` (sjekket i `guardFit` og ved sletting), så
lagret dobbel luft finnes bare der den ble lagret før denne regelen. Et drag
som ville gitt det, viser og lagrer i stedet nærmeste trinn som godtas (§11.5).

Luft opprettes, gjenbrukes og fjernes ellers av sonedragene (§11.5): de legger
den til der de komprimerer, krymper den som allerede finnes på den siden, og
fjerner den – også luft forfatteren har laget selv – når innhold vokser inn i
den.

---

## 7.2\. Bildekontekst, bildeplan og seriebrief

Slaids-agent-API-et genererer ikke rasterfiler; det er et bevisst skille mellom
presentasjonsplanlegging og bildegenerering. Arbeidsflyten for rasterbilder er
alltid den samme: agenten reserverer bildesonene, skriver bildeplan og felles
bildekontekst, og Slaids setter sammen den ferdige **seriebriefen** for hele
dekket. **Bildeplanen er et mellomsteg, aldri en ferdig leveranse.** Har dekket
planlagte rasterbilder, skal de bestilles — det gjelder alltid når
brukerbestillingen forutsetter bilder for å være oppfylt, også formuleringer som
«med bilder», «bruk bilder» eller «bilder i hvert steg», men planlagte
bildesoner er i seg selv nok.

Briefen gis videre fra en **endelig** bildeplan, etter at citations, øvrige
innholdsendringer, validering/reparasjoner og visuell QA som kan endre
bildesonene er ferdige. En plan lest tidligere i arbeidsflyten er foreløpig, og
briefen fra den er feil. Når bildesonene er stabile, leser agenten planen på nytt
fra den endelige presentasjonstilstanden og gir brukeren `brief` **ordrett**, som
én sammenhengende tekst. At planen finnes i verktøyresponsen er ikke en
overlevering; leveransen er først gjort når briefen faktisk står i svaret til
brukeren, sammen med hva hun skal gjøre med den. Endres bildeplanen etterpå,
hentes briefen på nytt. Slaids har ingen egen bildegenerering, ingen bilde-API og
ingen filbro, og planlegger ingen — issue #89 er lukket som `not planned`.

### Én bildeoppgave, N separate filer

Skillet som avgjør alt i dette kapittelet er ikke «ett bilde om gangen» mot
«alle på én gang». Det er:

- **én bildegenereringsoppgave som produserer N separate bildefiler** — ønsket;
- **N bildegenereringsoppgaver med annet arbeid mellom seg** — ikke ønsket.

Begge feilene er observert, og den andre overstyrte svaret på den første.

**Den første:** en plan på åtte bilder ble sendt videre som én jobb, og det som
kom tilbake var ett storyboard — åtte motiv på ett lerret, én fil, ingen
nummerering, ingenting bildedeponeringen kunne plassere. Svaret på den var å
slutte å vise noen hele planen: Slaids delte ut én ferdig, selvstendig prompt om
gangen, agenten meldte koblingen tilbake etter hvert bilde, og neste jobb fantes
først når den forrige var meldt.

**Den andre:** den løkken. Å veksle mellom ordinært agentarbeid og
bildegenerering — hent jobb, generer, meld, hent neste — viste seg å være den
upålitelige delen i praksis, og maskineriet som ble bygget rundt den
(genereringsrekkefølge som egen tilstand, bindingsdata, manifest, avtrykk,
workflow-stadier for meldte bilder) gjorde den ikke mer pålitelig. Det gjorde
den bare vanskeligere å forstå, og det lot dekket bære påstander om bilder Slaids
aldri hadde sett.

Det som fungerer er det første problemet løst ordentlig: **én oppgave, N filer.**
Seriebriefen er skrevet for nettopp det. Den åpner med å telle filene, gjentar
tallet i hver seksjonstittel («BILDE 3 AV 8»), og avslutter med å be om dem som
separate filer. Reglene under åpningslinjen svarer på den ordinære oppførselen
til en bildegenerator som får en nummerert liste: ett bredt bilde med alle
motivene ved siden av hverandre.

Agentens del er liten og streng:

- briefen gis **ordrett**, som én tekst — ikke forkortet, ikke delt opp, ikke
  oppsummert til agentens egen bestilling;
- agenten kaller ikke et bildegenereringsverktøy selv, ber ikke om ett bilde om
  gangen, og veksler ikke mellom presentasjonsarbeid og bildegenerering;
- brukeren limer briefen inn i **én samtale** — gjerne en ny — som fra det
  punktet bare er en bildegenereringsoppgave.

En egen samtale gir isolasjonen ingen instruks kan gi: den har ingen annen
kontekst enn bestillingen, og bestillingen sier selv, i første linje, i hver
seksjonstittel og i siste linje, at N bilder betyr N separate filer.

### Briefen bærer ingen Slaids-bokføring

Den kopierbare teksten er optimalisert for én ting: at en bildegenerator lager
den komplette serien riktig. Alt annet er støy som forteller leseren at oppgaven
er administrasjon i stedet for N bilder.

Derfor er ingenting av dette i briefen: bildeplan-id-er, slide- eller sone-id-er,
filnavn, «skal brukes på slide …», manifest- eller hashinstrukser, bindingsdata,
«ett kall per bilde», eller beskjed om å komme tilbake til Slaids mellom bildene.
Nummeret er den eneste identifikatoren serien trenger, og det er der fordi hver
seksjon skal kunne kjennes igjen som ett bilde.

Bildenummeret, sonen og slideetiketten blir liggende strukturert i `images` ved
siden av briefen, der de hører hjemme: de svarer på spørsmål Slaids og agenten
har, ikke spørsmål en bildegenerator har. `composeImageBrief` har en test som
holder hver enkelt av disse ute av teksten.

### Fallbacken: ett enkelt bilde om igjen

Kommer ett av bildene feil ut, eller mangler det, er svaret ikke å bestille hele
serien på nytt. Brukeren åpner bildeplanen i editoren, finner bildet, trykker
**«Kopier prompt»** og limer den ene prompten inn i en ny, tom samtale. Den står
alene og sier ingenting om de andre, så det som kommer tilbake er det ene bildet.

**Den kopierbare prompten er selvstendig.** Den kommer fra
`composeImageGenerationPrompt`, satt sammen av de samme feltene seriebriefen
bruker for det bildet — samme bestilling, uttrykt for en samtale som bare skal
lage ett bilde. Én compose-funksjon, så serien og reparasjonen ikke kan beskrive
det samme bildet forskjellig.

**Intern bildeplan og brukerens genereringsprompt er to ting.** Slaids trenger
fortsatt bildenummer, `slideId`, `nodeId`, slideetikett og deponeringsmetadata —
men ingenting av det skal inn i teksten brukeren limer inn. Editoren viser
nummeret og sliden på raden, som orientering, og kopierer bare prompten.

### Bildesonen er reservasjonen

En sone som skal få et bilde settes til `image` eller `titled-image-card` **uten
fil**. Panelet har `assetId: null`, og sonen venter.

Dette er hele reservasjonen, og den er en ekte bildesone med vilje:

- den har **bildetypens minstemål**, så en senere splitt eller vektendring som
  ville krympet den under et bildes gulv blir avvist i stedet for å ødelegge
  reservasjonen i stillhet;
- den har et **faktisk rektangel**, som er det formatet blir målt fra;
- når filen kommer, går den rett inn i den sonen som allerede sto der — ingen
  konvertering, og en korttittel overlever.

`inspect_slide` svarer med `reservedImageKinds` på en sone som venter på en fil:
bildetypene rektangelet faktisk rommer, målt med `contentKindFitsRect`. Det er en
liste og ikke et ja eller nei, fordi de to bildetypene ikke er samme reservasjon:
et `titled-image-card` har en tittellinje over bildet og trenger derfor en
tekstsones bredde og den linjens høyde i tillegg til bildets eget minstemål. En
tom liste betyr at sonen er blitt for liten til noe bilde i det hele tatt.

### Bildeplanen er motivene

```ts
interface PlannedImage {
  slideId: string
  nodeId: string
  subject: string
  composition: string
  requirements: string
  avoid: string
}

interface Presentation {
  imagePlan?: PlannedImage[]
}
```

- **Lagret adressert av sone, ikke av en lagret id.** Sonen bestemmer formatet,
  bærer plassholderen forfatteren leser, og er der den ferdige filen havner. En
  lagret id ved siden av ville vært én ting mer å holde i takt. Oppføringens
  Nummeret briefen og deponeringen bruker er dekkets rekkefølge, avledet i én
  pass av `resolveImagePlan` — ikke et felt som kan komme ut av takt.
- **Fire felt, ikke ett.** Hvert felt er én seksjon i prompten — og i briefen —
  og kontrolleres hver for seg: motivet er det som må skille to bilder fra hverandre,
  komposisjonen er det som må passe sonens form, og «unngå» er det som må bli
  værende lokalt i stedet for å lekke inn i den felles konteksten.
- **Formatet står ikke i planen.** Aspect ratio måles fra sonens geometri. Det
  er hele poenget: en agent som beskrev formen i prosa mens sonen hadde en annen
  form, var nettopp feilen denne modellen erstatter.

Planen skrives hel om gangen (`setImagePlan`, agentens `plan_deck_images`), fordi
nummereringen er en egenskap ved *settet*: en oppføring lagt til alene ville
renummerert alt etter seg likevel.

### Plassholderen på sliden

Når planen skrives, stempler Slaids bildeteksten «Sett inn bilde N her» i hver
ufylt bildesone, med N fra dekkets rekkefølge. Den forsvinner av seg selv når
`setImageAsset` legger en fil i sonen: instruksen er utført i det øyeblikket, og
å la den stå ville trykket den over det ferdige dekket.

En bildetekst forfatteren selv har skrevet røres aldri — verken skrevet over
eller fjernet. Bare en tekst Slaids selv skrev (`isPlaceholderCaption`) tas
tilbake, og det er den samme testen plassholderne skrives etter, så ingenting
annet kan forveksles med en.

**Nummereringen er dekkets rekkefølge, og dekket fortsetter å flytte på seg.**
En slide dratt i filmstripen renummererer briefen mens bildetekstene står igjen
med det de sa. Å stemple på nytt inne i hver kommando som kan flytte en slide
eller en sone ville vært en regel et dusin kallsteder må huske — og den ville
fortsatt ikke fanget en bildetekst noen slettet for hånd. I stedet spør
`checkImagePlan` dokumentet om nummeret på sliden stemmer med nummeret i
briefen (`PLACEHOLDER_STALE`), og `syncImagePlaceholders` er reparasjonen: ett
idempotent kall som bringer et hvilket som helst dekk i orden igjen. Editorens
bildebrief-dialog kjører det når den åpnes, så forfatteren aldri ser et utdatert
nummer; agenten skriver bildeplanen på nytt.

**To av de fire feltene er påkrevd**, og hvilke to er én regel
(`REQUIRED_PLANNED_IMAGE_FIELDS`) som tre flater leser:

- **`subject`** er det oppføringen *er*. Det er feltet som må skille to bilder
  fra hverandre, og en prompt uten noe å vise er en prompt som produserer hva
  som helst.
- **`composition`** er det sonens format kontrolleres mot. Uten den har
  `ASPECT_MISMATCH` ingenting å lese, og planen kan ikke kontrolleres mot dekket
  i det hele tatt — som er det hele modellen finnes for.

`requirements` og `avoid` er valgfrie. Å kreve dem ville produsert «ingenting
spesielt å unngå» i hver eneste oppføring, og både prompten og briefen skriver
derfor bare de seksjonene som faktisk sier noe: en overskrift over «(ikke beskrevet)» er en
instruks om å tegne ingenting spesielt.

Regelen håndheves tre steder, og ingen av dem gjentar den: `plan_deck_images`
sitt skjema, `setImagePlan`, og `plannedImageSchema` ved persistens leser alle
`REQUIRED_PLANNED_IMAGE_FIELDS` og avleder påkrevd/valgfritt fra den. Det er
poenget — et felt som flyttes inn i eller ut av listen endrer alle tre grensene
samtidig, i stedet for to av dem og en kommentar. Briefens seksjoner er avledet
på samme måte, fra `PLANNED_IMAGE_SECTION_HEADINGS`, så et nytt felt i en
oppføring ikke kan bli stille utelatt fra teksten forfatteren limer inn.

Persistensgrensen er ikke defensiv duplisering mellom interne lag — et
`.slaids`-arkiv er en fil et menneske kan redigere, så uten den kunne et
importert dokument bære en plan den vanlige skriveveien aldri ville tillatt.
Blanke felt (bare mellomrom) er tomme felt alle tre steder. `checkImagePlan` har
derfor ingenting å si om saken: en ufullstendig oppføring kan ikke oppstå, og en
tom kontrolliste betyr fortsatt at planen er klar.

### Den felles bildekonteksten

```ts
interface Presentation {
  imageContext?: string
}
```

- **Presentasjonsnivå-metadata**, ikke en sone på første slide.
- **Vises aldri for publikum**, og publiseres aldri: snapshotet lister hva som
  skal med, og hverken konteksten eller planen er på listen.
- **Valgfri, og fraværende betyr «dekket har ingen»**. Feltet skrives aldri inn
  som tom streng — å åpne dialogen og lukke den igjen skal la dokumentet være
  som det var — av samme grunn som `AssetRef.contentHash` er valgfritt.
- **Avgrenset** av `MAX_IMAGE_CONTEXT_CHARS`.
- **Lagres nøyaktig som den ble skrevet.** Dialogen er et kontrollert felt som
  kjører kommandoen på hvert tastetrykk og viser tilbake det som ble lagret, så
  alt kommandoen normaliserer er et tegn forfatteren ser forsvinne under
  markøren. Et avsluttende mellomrom er slutten på hvert ord i en setning
  bortsett fra det siste, og et avsluttende linjeskift er et avsnittsskift.
  Tomhet er derfor et *spørsmål* kommandoen stiller til verdien, aldri en endring
  den gjør på den.

Konteksten beskriver **hvordan bildene skal se ut — ikke hva de skal vise**:
uttrykk, realismegrad, lyssetting, kontrast, tidsperiode, miljø,
bakgrunnskarakter, detaljnivå, fargeholdning, komposisjonsprinsipper, hvordan
mennesker, dyr og gjenstander fremstilles, og hva som konsekvent skal unngås.
Motivene hører hjemme i bildeplanen.

### Prompten for ett bilde genereres

Seriebriefen er hovedflyten. `composeImageGenerationPrompt` er **reparasjonen**:
ett bilde bestilt på nytt, alene, når bilde 5 kom feil ut eller aldri kom. Det er
teksten editorens «Kopier prompt» legger på utklippstavlen, og den komponeres i
domenet slik at serien og reparasjonen ikke kan beskrive det samme bildet
forskjellig.

Den ser **én** oppføring. Den inneholder dekkets felles bildekontekst som ren
stil- og kvalitetsinstruks, oppføringens eget motiv, komposisjon, faglige krav og
hva som skal unngås, og formatet målt fra den sonen bildet skal ligge i. Den
inneholder ikke noe som forutsetter et bilde til: ingen opptelling, ingen
nummerering, intet filnavn, ingen slide, ingen presentasjon og intet annet motiv.
En bestilling limt inn i en tom samtale er ett bilde; en leser som får se ni
nummererte motiver har fått et sett å komponere.

**En oppføring skal beskrive ett motiv som står på egne ben.** Feltene kopieres
ordrett inn i seksjonen «BILDE n» i briefen — og i den enkeltstående prompten når
bildet lages om igjen — så «samme utsnitt som forrige bilde» eller «bilde 2 av 8»
er ikke en beskrivelse av et motiv, men en relasjon en generator like gjerne
løser ved å slå to motiver sammen som ved å lage to filer.
`crossImageReferences` finner slike referanser, og `checkImagePlan` melder dem
som `CROSS_IMAGE_REFERENCE` **på oppføringen**.

Regelen gjelder med vilje *ikke* den felles bildekonteksten. Det var riktig så
lenge konteksten ble kopiert inn i hver isolerte enkeltprompt: der navnga «alle
bildene» bilder prompten ikke inneholdt. I seriebriefen står konteksten én gang,
under «FELLES BILDEKONTEKST», øverst i en bestilling som åpent gjelder N bilder —
«alle bildene skal ha samme fotorealistiske uttrykk» er nettopp det den
overskriften er til for, og å avvise den ville sendt en ellers korrekt plan til
`plan-needs-repair` og blokkert hele leveransen. Det konteksten fortsatt ikke får
gjøre, er å beskrive ett enkelt bildes motiv; det er `CONTEXT_OVERREACH`.

Det som med vilje heller ikke fanges noe sted, er den nakne flertallsformen —
«ingen tekst i bildene» navngir ikke noe annet bilde, og å melde den ville gjort
kontrollen til noe forfattere går utenom.

Feltene «Unngå» viser hvorfor teksten genereres to steder fra samme data:
briefen kaller seksjonen «Unngå i akkurat dette bildet», som bare betyr noe ved
siden av de andre oppføringene, mens prompten kaller den `Unngå`. Overskriftene
er avledet av briefens (`IMAGE_PROMPT_SECTION_HEADINGS`), med nettopp den ene
forskjellen skrevet der den gjøres.


### Seriebriefen genereres: leveransen

`composeImageBrief` setter sammen hele bestillingen som én tekst, og det er den
teksten agenten gir brukeren. Alt i den er avledet: antallet er lengden på
listen, nummereringen er listens egen rekkefølge, og hvert aspect ratio er målt
fra sonen bildet skal fylle. En brief som sier «lag 7 bilder» og lister seks er
en brief som produserer seks, eller åtte — her er tallet, nummereringen og listen
det samme arrayet.

Malen, med det som er avledet i klammer:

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
[imageContext, ordrett]

BILDE [n] AV [ANTALL]
Aspect ratio: [målt fra sonen] ([orientering])

Motiv:
[subject]

Komposisjon og utsnitt:
[composition]

Faglige krav:
[requirements]

Unngå i akkurat dette bildet:
[avoid]

… én slik seksjon per oppføring, i dekkets rekkefølge …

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

**Den felles bildekonteksten står én gang**, under sin egen overskrift, øverst.
Serien *er* én oppgave, så «slik skal alle se ut» er riktig å si der — og å si
det én gang er det som hindrer at den gjentas i N litt forskjellige varianter
nede i seksjonene.

**Tomme felter utelates.** En overskrift over ingenting er en instruks om å tegne
ingenting bestemt, og den leses av forfatteren som en defekt i briefen i stedet
for som et hull i planen. Bare valgfrie felter kan være tomme:
`REQUIRED_PLANNED_IMAGE_FIELDS` avvises blanke av kommandoen og av skjemaet.

**For ett planlagt bilde er teksten grammatisk riktig i entall.** «Lag nøyaktig 1
bilde til én presentasjon», «Oppgaven er ett bilde, og leveransen er én
bildefil», og reglene om å kombinere flere nummer utelates — det finnes ikke noe
å kombinere det med. `BILDE 1 AV 1` står fortsatt, fordi seksjonsformen er den
samme uansett antall.

`null` når dekket ikke planlegger bilder. En brief for ingenting er en melding med
«lag nøyaktig 0 bilder» øverst.

### Bildeplanen er et mellomsteg: `workflow`

Malene over sier hva bildene skal være. De sier ikke om de finnes, og det var
nettopp det som manglet. En agent bedt om å lage et illustrert foredrag bygget
dekket, skrev bildeplanen, leste et svar med tom `issues`-liste og avsluttet
samtalen med «presentasjonen er opprettet, bildene er ikke satt inn ennå». Alle
reglene om bildene lå i det svaret, som prosa. Det som ikke lå der, var det ene
som betydde noe: at arbeidet ikke var over.

En regel til ville ikke hjulpet — reglene fantes. Derfor er tilstanden **avledet
av dekket** og returnert ved siden av planen, av `composeImageWorkflowStatus`, i
svaret fra `plan_deck_images` og `get_image_brief`.

#### Det eneste dekket kan observere

**Slaids ser aldri en generert bildefil, og er aldri i rommet når en lages.**
Bildene lages i en samtale Slaids ikke er med i, og de kommer inn gjennom
*brukerens* deponering i nettleseren. Det finnes derfor nøyaktig én observerbar
hendelse i hele flyten: at en bildesone holder en fil.

Alt denne modulen rapporterer er avledet av det ene faktumet og av planen. Det er
korreksjonen dette kapittelet bærer. Dekket lagret tidligere hva agenten *sa* den
hadde generert — `Presentation.generatedImages`, én kobling per fil, med id,
nummer, sone, filnavn og eventuelt et avtrykk — og en slik kobling var like
billig å produsere ved å kopiere planen som ved å lage bildene. Alle feltene sto
i planen før noe bilde fantes, og avtrykket hadde Slaids ingen fil å holde det
opp mot. Feltet er fjernet (schemaVersion 17 dropper det), og Slaids later ikke
lenger som om det vet at et bilde er laget.

#### Stadiene

| `stage` | `complete` | Betyr |
| --- | --- | --- |
| `no-planned-images` | ✓ | Dekket planlegger ingen rasterbilder. Ingenting utestående. |
| `plan-needs-repair` | ✗ | `checkImagePlan` har funn. Planen rettes og skrives på nytt først. |
| `plan-outdated` | ✗ | Noen planlagte bildesoner har alt en fil, og andre ikke. Briefen bestiller hele planen, så slik den står bestiller den bilder dekket allerede har. |
| `awaiting-images` | ✗ | Planen er i orden, og leveransen står igjen: gi brukeren briefen. |
| `images-in-deck` | ✓ | Hver planlagt bildesone har fått en fil. |

Rekkefølgen på grenene er designet. Planens egne kontroller leses først, så et
dekk med ventende bildesoner og ingen plan i det hele tatt — som planlegger null
bilder — ikke kan rapportere den billigste feilen som en leveranse. `plan-outdated`
kommer før ferdig-grenene av samme grunn: en plan som holder en ferdig sone er en
plan som ikke lenger beskriver det den påstår.

**`images-in-deck` sier ikke at filen i sonen viser motivet som ble bestilt.** Det
sier at hver planlagt sone holder en fil, og at ingenting dekket kan se er
utestående. Slaids ser aldri et bilde, så et bilde byttet for hånd etterpå er
ikke til å skille fra det som ble deponert — bildene skal ses gjennom i tillegg,
og hver terminal tilstand sier det.

#### Feltene agenten leser

- **`complete`** er en påstand om *dokumentet*: de planlagte bildene ligger
  faktisk i dekket. Den kan bare bli sann av at brukeren deponerer filene. Den er
  derfor aldri en kvittering for agentens arbeid, og `complete: false` er aldri i
  seg selv en beskjed om at agenten skylder noe.
- **`nextAction`** sier hva som skal gjøres nå, med dekkets egne tall i seg.
- **`remainingSteps`** er det stoppet avgjøres på. Er listen tom, er agenten
  ferdig. Er den ikke tom, gjør agenten det den sier og avslutter når **det** er
  gjort — ikke når listen blir tom, for den blir ikke tom av noe agenten gjør:
  det er brukerens deponering som endrer dekket, og den venter agenten aldri på.
  Stegene i leveransestadiene er: hent briefen, gi den ordrett til brukeren, og
  si hva hun skal gjøre med den.
- **`completionCriteria`** er hva fullført krever, og listen er den samme
  `IMAGE_WORKFLOW_COMPLETION_CRITERIA` agentinstruksen er bygget av. To kopier av
  en definisjon av ferdig er nettopp hvordan en leveranse kommer til å oppfylle
  den ene av dem.
- **`forbiddenClosings`** navngir avslutningene som er gale: «presentasjonen er
  opprettet» uten at briefen er gitt, «bildeplanen er klar», å be om en ny
  brukerbeskjed, å vente på deponeringen, å skrive briefen om til sin egen
  oppsummering, og å påstå at bildene er laget eller kontrollert.

Én liste med forbudte avslutninger, ikke to. Det fantes en egen liste for «etter
at leveransen er gjort», og den krevde et stadium som visste at filene var
overlevert — noe Slaids ikke kan vite, siden bildene lages i en annen samtale. Det
er derfor ett utestående stadium og ett sett gale avslutninger for det.

#### Hvorfor `plan-outdated` finnes

Briefen bestiller hele planen, og deponeringen venter én fil per planlagt
oppføring. En plan som beholder en sone som allerede har fil, bestiller derfor et
bilde dekket har, og ber brukeren om en fil å overskrive det med. Veien ut er å
skrive planen på nytt med bare sonene som fortsatt venter — den samme
reparasjonen deponeringens egen nummerering trenger.

Et dekk der *alle* planlagte soner har fil er noe annet, og det er `images-in-deck`:
der er planen oppfylt, ikke utdatert.

### Kontrollene

`checkImagePlan` spør planen, sonene og geometrien samtidig — det er spørsmål
ingen av delene kan svare på alene:

| Kode | Hva den fanger |
| --- | --- |
| `ZONE_GONE` | En oppføring peker på en sone som ikke finnes lenger, eller ikke er en bildesone. |
| `ZONE_NOT_PLANNED` | En bildesone venter på en fil uten at noen oppføring beskriver den. |
| `ASPECT_MISMATCH` | Beskrivelsen oppgir et annet format enn sonen har — som et uttrykkelig formatuttrykk eller som et forholdstall skrevet inn i teksten. Positur og fasong («stående helfigur», «liggende skjelett», «kvadratisk steinplate») beskriver motivet og telles ikke. |
| `NEAR_DUPLICATE` | To oppføringer beskriver i praksis samme motiv. |
| `PLACEHOLDER_STALE` | Nummeret på sliden og nummeret i briefen har kommet fra hverandre. |
| `MISSING_CONTEXT` | Det planlegges bilder uten felles bildekontekst. |
| `CONTEXT_OVERREACH` | Den felles konteksten gjentar motivet til ett enkelt bilde og overstyrer det. |

Strukturelle feil — ukjent sone, en sone som ikke er en bildesone, to oppføringer
på samme sone — avvises av kommandoen i stedet, og ingenting skrives. Det er ikke
et dekk med et problem i; det er et kall som mente en annen sone.

En tom kontrolliste er sluttpunktet for *planarbeidet*, ikke for bildearbeidet:
den betyr at planen er klar til bildegenerering. Hvor selve bildearbeidet står,
svarer `workflow` på. Det finnes ingen åpen forbedringssløyfe etter at begge er
ferdige.

### Editoren

Én knapp, «Bildebrief», åpner én dialog med begge halvdelene: den felles
konteksten som et redigerbart felt, og den genererte seriebriefen under den med
kopier-knappen. Kopier-knappen kopierer *briefen*, ikke feltet over den — det er
ærendet dialogen finnes for, og hele bestillingen limt inn i én samtale er hele
flyten. Kontrollene listes under briefen, fordi en brief som ikke lenger stemmer
med sonene er nettopp den briefen noen er i ferd med å lime inn.

Ett fold ned ligger de samme bildene som en nummerert liste — nummer, format,
motiv og slide — med «Kopier prompt» på hver rad. Den listen er reparasjonen, og
den er navngitt som det: kom ett bilde feil ut, kopieres den ene bestillingen inn
i en ny, tom samtale i stedet for at hele serien bestilles på nytt.

### Notater er fjernet

Innholdstypen `note` — redaksjonell tekst parkert i en sone, med
`purpose: 'image-prompt'` som reservasjon — finnes ikke lenger. Den tegnet
ingenting og hadde ingen minstestørrelse, så reservasjonen kunne krympes i
stillhet; motivet lå i sonen mens formatet lå i geometrien, og de to drev fra
hverandre; og «briefen» var et stilavsnitt ingen kunne lime inn alene.

`schemaVersion` 16 pensjonerer typen: en lagret notatsone blir `negative-space`.
Det er det konservative svaret, ikke det bekvemme. Å gjøre den om til et kort med
teksten i ville tatt arbeidsmateriale ingen har vist noen og lagt det på en slide
et publikum leser — det ene utfallet en migrasjon ikke får produsere. Å fjerne
sonen ville flyttet alle søsknene, så et gammelt dekk ville åpnet som en
komposisjon forfatteren aldri la. Luft beholder rektangelet og plassen i treet,
tegner ingenting og har ingen minstestørrelse — nøyaktig det et notat gjorde på
alle flater unntatt editorens egen knapp. Selve teksten forsvinner, fordi det
eneste stedet igjen som kunne holdt den er en slide. Samme versjon døper om
`imageBrief` til `imageContext`, slik at «brief» bare betyr den ene genererte
teksten.

## 7.3\. Bildedeponering

Briefen er bestillingen. En vertsklient kan sende den direkte til
bildegenerering. Når filene er produsert, er deponeringen returen: brukeren
legger bildene inn samlet, og hver fil havner i sonen den ble bestilt for uten at
noen må pare fil mot sone for hånd.

```ts
type ImageDepositStatus = 'pending' | 'completed' | 'abandoned'

interface ImageDeposit {
  status: ImageDepositStatus
  expectedCount: number
}

interface ImagePanel {
  depositIndex?: number
}

interface Presentation {
  imageDeposit?: ImageDeposit
}
```

**Ingen ny synlig innholdstype.** Sonene er vanlige `image`/`titled-image-card`
hele veien. Det eneste nye på sliden er et tall på bildepanelet, som aldri
tegnes og aldri publiseres. «Aldri publiseres» er en egenskap ved én
gjennomgang og ikke et løfte to filer gir hver for seg: `buildSharedSnapshot`
stripper numrene med `withoutDepositNumbers` — den samme funksjonen som skriver
dem — på vei ut. Sandkassen strippes alltid av samme grunn: innhold parkert der
ligger ikke på en slide og er derfor ikke med i noen deponering, så et innhold
som ble reddet til sandkassen av nettopp den endringen som avsluttet
deponeringen bærer ikke nummeret sitt tilbake når det plasseres igjen.

**Nummeret bor på elementet, ikke i en liste ved siden av.** Et manifest på
presentasjonsnivå ville fortsatt navngitt en sone som er borte; et tall på
panelet forsvinner med sonen. Det er nettopp det som gjør et brutt oppsett til
noe `depositIsOpen` kan *se* — settet av numre er ikke lenger 1‥N — uten at
noen kommando må rapportere det selv.

**Nummereringen er briefens egen.** `syncImagePlaceholders` stempler
bildeteksten, deponeringsnummeret og briefseksjonen i én og samme gjennomgang av
`resolveImagePlan`. «Sett inn bilde 3 her», «BILDE 3 AV 7» og `3.png` er derfor
det samme 3 av konstruksjon, og det finnes ingen andre nummerering å holde i
takt. Deponeringen åpnes av å skrive bildeplanen — det er ingenting en agent må
skru på i tillegg — og `plan_deck_images`/`get_image_brief` rapporterer
tilstanden i `deposit`.

**Det er to måter å si rekkefølgen på, og ingen tredje.** `DepositReview.mode`
sier hvilken:

| `mode` | Hva som er autoritativt | Når |
| --- | --- | --- |
| `numbered` | nummeret i filnavnet | filnavnene utgjør nøyaktig `1`…`N`, hver én gang |
| `manual` | posisjonen brukeren har dratt filen til | alt annet |

Den første er den opprinnelige protokollen: `1.png`, `2.jpg`, `3.webp` — et tall,
et punktum, en støttet filendelse, ingenting annet. Den ene instruksen som
overlever å bli båret mellom to programmer av et menneske. Rekkefølgen filene ble
valgt, droppet eller returnert av operativsystemet i er irrelevant: navnene bærer
svaret.

Den andre er det denne modulen fikk da bildene sluttet å bli generert ett om
gangen. En samtale som lager hele serien kaller filene `IMG_4821.png` og
`padmasambhava.webp` like gjerne som `1.png`, og å avvise dem var å avvise den
ordinære leveransen. Rekkefølgen er noe et menneske kan gi på to sekunder ved å
dra — og den er det ene de er sikre på — så dialogen spør om den, med de faktiske
bildene på skjermen.

**Slaids gjetter aldri.** Et sett leses som nummerert bare når det er komplett og
entydig: N filer med basenavnene `1`…`N`, hver nøyaktig én gang. `1.png, 2.jpg,
3.webp` er en nummerering; `1.png, bilde2.png, 3.webp` er ikke en nummerering med
en defekt i seg — det er et sett med vanlige navn, og da spørres brukeren i
stedet for å få vite at én av tre filer er «feil». `01.png`, `bilde1.png`,
`1-final.png` og `slide2.jpg` er nettopp vanlige navn: ledende null trimmes ikke,
fordi `01.png` og `1.png` i samme mappe er to filer til ett bilde, og et navn
Slaids ikke kjenner igjen som et tall er et navn som ikke sier noe om rekkefølgen
— ikke et navn som er ødelagt. Regelen er `imageFileNumber`, ved siden av regelen
som skriver navnet.

**Verdiktene er posisjonelle, ikke navnebaserte.** `DepositReview.files` har én
oppføring per valgt fil, på samme plass som navnet ble gitt inn. To mapper kan
begge holde en `IMG_4821.png`, så et oppslag på navn ville plassert den ene to
ganger — og posisjonen er dessuten nettopp det brukeren arrangerer i manuell
modus, så den er det eneste som kan bære svaret deres.

To ting kan være galt med en fil, og ingen av dem handler om navnets *form*:
`TYPE` er en fil som ikke er et bilde Slaids lagrer i det hele tatt, og `EXCESS`
er et bilde utover de N dekket har plass til — hvilke av dem som skal fjernes er
brukerens valg, ikke Slaids'. En `TYPE`-fil tar ingen bildeplass: de tre bildene
rundt den får fortsatt 1, 2 og 3, mens «Fullfør» venter til den er fjernet.

`reviewDepositFiles` er den ene inngangen — navnene i den rekkefølgen de står — og
den er både det som gråer ut «Fullfør» og det `completeImageDeposit` avviser på,
så knappen kan ikke være aktiv for et sett skrivingen ville nektet.

**Miniatyrbildene er hvordan rekkefølgen faktisk gis.** Hver valgt fil vises som
et ekte bilde, fra en `URL.createObjectURL` over blobben nettleseren alt holder.
URL-ene lages når filen plukkes og holdes på `File`-objektet, fordi listen bygges
om ved hver fjerning og hvert drag — en URL laget per render ville fått bildene
til å blafre nettopp i det øyeblikket brukeren ser på dem. De frigis samlet når
dialogen lukkes, ikke i det en fil fjernes: å revoke en URL et `<img>` fortsatt
viser tegner et ødelagt bilde.

**Dragingen er idémodulens egen gest, ikke en ny.** `useReorderDrag` er den
gesten trukket ut som én mekanisme: rask drag med mus, press-and-hold på touch så
en vertikal sveip fortsatt scroller, en placeholder som viser gapet, et løftet
element som følger pekeren, og autoscroll ved kantene. Idélisten og
bildedeponeringen bruker den samme, så de to føles like — og der de skiller seg,
skiller de seg i én ting hver: idélisten sier hvilken beholder en rad kan lande i
(en kategori, eller roten), deponeringen har bare én. Utfallet bestemmes av
kaller-en: her er posisjon bildeplass, så flyttingen er en vanlig array-flytting.

Det løftede elementet regner om koordinatene sine mot nærmeste transformerte
forfar. En `transform` hvor som helst over gjør den forfaren til containing block
for `position: fixed`, og dialogen er sentrert med nettopp en transform — uten
omregningen ville kortet fløyet til siden for pekeren i det det ble løftet.

**Bekreftelsen gjelder ett arrangement, ikke dialogens levetid.** I manuell modus
er rekkefølgen brukerens eget svar, og en avkrysning som bekrefter den er billig
— men den må gjelde *dette* arrangementet. Nøkkelen er arrangementet selv, så det
å flytte ett bilde krysser av boksen igjen av seg selv. En nummerert leveranse
spør om ingenting: den som navnga filene `1`…`N` laget koblingen, og Slaids leste
den bare.

Ingenting av dette sier noe om hva bildet *viser*. Dialogen holder de to fra
hverandre i ordlyden, fordi en rekkefølge som ser riktig ut er lett å lese som en
godkjenning av motivene.

**Deponeringen er én skriving.** Filene lagres først, og deretter settes hele
settet inn i ett kall. Et dekk som tok tre av fem bilder er nøyaktig den
tilstanden denne arbeidsflyten finnes for å unngå. Skrivingen går utenom
angrehistorikken, av samme grunn som bildeoptimalisereren gjør det: filene er
allerede lagret, og en Ctrl+Z tilbake til «ingen bilder» ville vært en angring
inn i en tilstand dekkets egne filer ikke lenger passer.

«Alle eller ingen» gjelder også lagringen, og det er ikke gratis: bytene
skrives før noe peker på dem, så et sett som stopper halvveis ville etterlatt
filer dekket ikke lister — unåbare, og ikke noe `deleteOrphanAssets` rydder,
siden den bare tar rader hvis *presentasjon* er borte. Derfor huskes hver fil
kallet selv skriver, og med mindre dokumentet blir skrevet tas de alle tilbake
(`discardUploadedAssets`) før dialogen kan brukes igjen. En fil som ble
*gjenbrukt* telles aldri med: den var dekkets fra før, og å slette den ville
tatt et bilde av en slide.

**Dekket kan flytte seg under opplastingen.** Ctrl+Z når dokumentet også mens
denne dialogen står åpen, og `replaceDocument` sjekker bare presentasjonens
*id*. Derfor holdes dokumentet fullføringen ble regnet ut fra, og er det ikke
lenger det levende dokumentet, skrives ingenting: å skrive ville lagt tilbake en
versjon brukeren nettopp gikk bort fra, og tømt historikken på veien. Det er den
samme regelen den tilbakeholdte strukturendringen følger — en utregning gjelder
bare mot dokumentet den ble gjort på.

**`abandoned` er endelig; `completed` avslutter en runde.** Begge avslutningene
fjerner numrene fra panelene, så et ferdig dekk er et helt vanlig dekk. Men et
dekk kan bestille bilder på nytt — skriv om et motiv eller den felles
bildekonteksten, og planen ber om bilder dekket ikke har — og da åpner en
`completed` deponering igjen for den nye runden. Betingelsen er reell:
`awaitsPictures` spør om dekket har planlagte soner som mangler fil eller holder
et bilde fra en tidligere bestilling, så et ferdig dekk som ikke har bestilt noe
nytt blir liggende. `abandoned` åpner aldri: der har noen sagt nei til den
automatiske flyten, og det er et svar og ikke en tilstand ved dekket. Se §7.2,
som er der hele livssyklusen står.

### Editoren, når dekket venter

- Ved åpning sier en dialog hva som mangler, og tilbyr to veier: bildebriefen
  eller editoren. Å velge editoren avslutter **ingenting** — det lukker en
  dialog. Knappen for bildebriefen fører tilbake til flyten når som helst, så
  lenge grunnlaget er gyldig.
- «Bildene er klare» åpner deponeringsdialogen: dra-og-slipp eller filvelger, og
  hver valgt fil som et ekte miniatyrbilde med nummeret den får. Én linje sier
  hvor rekkefølgen kom fra — lest av filnavnene `1`–N, eller brukerens egen — og
  i manuell modus dras bildene på plass og bekreftes med ett avkrysningsfelt.
  «Fullfør» er deaktivert til nøyaktig N brukbare bilder er der: færre, og flere
  kan legges til; flere, og de overskytende må fjernes først. En liste under
  viser hvilke numre som fortsatt mangler, med motiv og format fra bildeplanen.

### Den strukturelle endringen

Spørsmålet «ødelegger denne endringen deponeringen?» er ikke en egenskap ved noen
enkelt kommando: å slette en nummerert sone, tømme den, gjøre den om til tekst,
slette sliden den ligger på og klippe ut innholdet er fem kommandoer som ikke har
annet til felles enn tilstanden de etterlater. Derfor stilles spørsmålet ett
sted — i butikken, som hver eneste kommando går gjennom — og det stilles til det
*prospektive* dokumentet: var deponeringen åpen før og ikke etter, holdes
endringen tilbake og brukeren spørres.

Bekrefter brukeren, skrives endringen og deponeringen avsluttes som **én**
historikkoppføring: det var én beslutning, og en Ctrl+Z som tok sonen tilbake men
lot dekket stå uten deponeringen ville angret noe ingen gjorde. Avbryter
brukeren, er ingenting skrevet — dokumentet ble aldri byttet ut.

Den tilbakeholdte endringen gjelder bare mot det dokumentet den ble regnet ut
fra, så hver vei som bytter ut dokumentet slipper den — også angre og gjenta,
som når dekket selv om en dialog står åpen (ett dekk, én historikk, uansett hva
som har fokus). Å skrive en tilbakeholdt endring etterpå ville lagt tilbake et
dokument brukeren nettopp gikk bort fra.

Et pastet innhold mister nummeret sitt (`cloneContentWithNewIds`): en kopi er
ikke dekkets bilde 3, og to soner som begge påstår 3 ville vært akkurat den
brutte tilstanden `depositIsOpen` finnes for å nekte — nådd ved å trykke Ctrl+V.

---

## 8\. Tittelsone

> Kantforankret pille (`edge-pill`) og logo på tittelens rad: se § 15.6 E (implementert, skjema v29). Énlinjeinvarianten gjelder uendret.

Den opprinnelige visjonen beskrev tittelen som innholdsdrevet i høyde. Dette skaper ustabil geometri og bør unngås.

Tittelsone skal derfor være deterministisk:

- én linje;
- fast fontstørrelse;
- fast line-height;
- høyde = nøyaktig én linjeboks av sin egen type (`titleZoneHeightFor`), eller
  hele tittelpillen når temaet tegner slidetittelen som pille (se under);
- ingen manuelle linjeskift;
- ingen individuell fontformatering;
- tekst som ikke får plass skal ikke kunne committes;
- citations kan tillates i tittelen.

Høyden er bevisst *ikke* et eget tall. En sone høyere enn linjen ville lagt slark
over og under teksten som ingen har valgt: sliden ville lest som om den hadde én
avstand over tittelen og en annen overalt ellers. Å utlede den fra typografien
gjør dessuten «større tekst havner aldri i en boks bygget for mindre» sant ved
konstruksjon, i stedet for ved at to konstanter holdes i takt. Med en
tittelpille er sonen på samme måte nøyaktig pillen, utledet av den samme
typografien og pillens polstring.

Hvor langt glyfene rekker over og under linjen, er en egenskap ved skriftsnittet
snarere enn en avstandsbeslutning. I flere av katalogens fonter rekker en
aksent eller en underlengde forbi linjen, og ingen linjehøyde passer for alle
fonter. Derfor klipper en tittellinje (slidetittelen, overskriften i et kort med
tittel og linjene på en inndelingsside) bare til sidene, aldri i høyden: det som
stikker ut over eller under linjen, er blekk og tegnes i luften rundt tittelen
uten å endre noe mål. En aksent eller en underlengde klippes aldri.

**Ren tekst eller tittelpille.** Temaet velger hvordan slidetittelen på vanlige
slides tegnes (`slideTitleStyle`, `SLIDE_TITLE_STYLES`): `text` (standard, og
det alle dekk fra før valget har) eller `pill`. En tittelpille har samme form
som pillene på en inndelingsside – polstring i em av tittelens egen skrift
(`SECTION_PILL_PADDING_X_EM`, `SECTION_PILL_PADDING_Y_EM`), full radius, temaets
skygge – og fylles med aksentfargen til inndelingen som styrer sliden, også en
gradient eller mesh-gradient. Tekstfargen følger kontrasten mot fyllet. Pillen
er like bred som teksten pluss polstringen, aldri bredere enn tittelsonen, og
står til venstre, midt på eller til høyre etter tittelens justering
(`titleAlign`). Én komponent tegner alle tittelpiller (`TitlePill`), med
flaten fra `surfaceBackground` og effekten temaet gir tittelpiller
(`titlePillEffect`).

Pillen står alltid *innenfor* tittelsonen. Med en pille er tittelsonen derfor
like høy som hele pillen, rundet opp til hele piksler
(`titlePillZoneHeightFor`), og hovedsonen begynner ett gap under den. Teksten
har sonens bredde minus pillens polstring på begge sider, midt i høyden
(`titleLineRect` i `computeSlideGeometry`). Det er denne linjen fit-kontrollen,
estimatoren og en avvisning måler mot, og den samme bredden pillen gir
teksten, slik `computeSectionGeometry` gjør for en inndelingsside. En tittel
som ikke får plass i normal størrelse, settes mindre i pillen (`titleFit.ts`);
pillen beholder høyden og polstringen. En tom tittel tegnes uten pille i den
ferdige sliden, men med pille i editoren, så det er noe å skrive i.

Sliden har enten:

```text
[ title zone ]
G
[ main zone  ]
```

eller bare:

```text
[ main zone ]
```

Når tittelen fjernes, ekspanderer hovedområdet automatisk. Layouttreets relative forhold beholdes.

---

## 8.5\. Seksjoner og forsiden

En **seksjon** er en slide som åpner en del av dekket: en stor overskrift og en
valgfri underoverskrift i fargede piller, og de to fargene alt etter den tegnes
i. Den er en `Slide`, men ikke en med soner:

```ts
type SectionSlide = {
  id: string
  kind: 'section'
  title: TitleDoc
  subtitle: TitleDoc
  /** Piller her, og standardfargen for overskrifter fram til neste seksjon. */
  accentColor: string
  /** Sidefargen for denne siden og hver slide fram til neste seksjon. */
  backgroundColor: string
}

type Slide = ContentSlide | SectionSlide | InteractiveSlide
```

(Den tredje sorten, en miniapp fra én HTML-fil, er § 8.7.)

**Første slide er alltid en seksjon**, og det er dekkets forside. Det er ikke en
regel en kommando må huske: `slides` har typen

```ts
type DeckSlides = readonly [SectionSlide, ...Slide[]]
```

så «alle presentasjoner har en forside» er en egenskap ved typen, ikke ved
disiplinen til hver enkelt kommando. Den ene veien fra en vanlig liste til
`DeckSlides` er `asDeckSlides` i `src/domain/deckSlides.ts`, og hver kommando som
setter inn, fjerner eller stokker om slides ender der. Skjemaet stiller det
samme spørsmålet én gang på lagrede dokumenter, så en kastet `as Presentation`
etter en godkjent parse er en konstatering og ikke et håp.

Forsiden kan derfor godt slettes – så lenge seksjonen etter den overtar som
forside. Regelen er formulert om *resultatet*, ikke om posisjon 0, fordi «drop
den første delen av dekket» er noe en forfatter mener. `canDeleteSlide` er den
samme koden stilt som et spørsmål, slik at søppelbøtta i filmstripen og
kommandoen svarer det samme.

### De to linjene

- **Overskriften** settes i nøyaktig samme størrelse som en slide-tittel
  (`TITLE_FONT_SIZE`), slik at dekket åpner i typografien det fortsetter i.
- **Underoverskriften** settes ett hakk under (`SECTION_SUBTITLE_FONT_SIZE`) –
  et hakk, ikke en annen slags tekst – og er **valgfri**.
- Begge er **alltid horisontalt midtstilt**, og de er **samlet vertikalt
  midtstilt**. En seksjon med bare overskrift midtstiller derfor den ene linjen,
  og en med begge midtstiller paret; ingen av delene er skrevet ned noe sted, de
  faller ut av `justify-content: center` på siden. Midtstillingen er heller ikke
  et valg som lagres: `titleExtensions` fjerner justeringsattributtet helt, så
  det finnes ingen annen tilstand å havne i – heller ikke via paste eller et
  API-kall.
- Hver linje er **én linje**, som en tittelsone: tekst som ikke får plass
  avvises, den klippes aldri. `computeSectionGeometry` eier bredden hver linje
  faktisk har (siden minus pillens egen polstring), og både fit-porten og
  `max-width` på pillen leser den samme.
- En seksjon kan **ikke sitere**. Et citation-nummer utledes av første forekomst
  blant *innholdsslidene*, så en citation her ville tegnet en tom pille.
  `CitationExtension` er derfor ikke med i seksjonens skjema.
- En linje uten tekst tegner **ingen pille** når dekket vises. I editoren tegnes
  begge: den tomme pillen *er* plassholderen, og det eneste det går an å klikke
  på før en underoverskrift finnes.

### Fargene arves av slidene fram til neste seksjon

Hver side hører til seksjonen foran seg, og tegnes i dens to farger. Hvilken
seksjon som styrer en gitt side er noe bare dekket vet – som et citation-nummer,
eller hvor full fremdriftsindikatoren er – så det utledes én gang av siderekka
(`deckSectionColors` i `src/domain/pages.ts`) og ligger i `SlideRenderContext`.
De avledede sidene til slutt fortsetter den siste seksjonen: det er der leseren
er når de kommer dit.

- **`backgroundColor`** er sidefargen. Den lå før i temaet, som ett tall for hele
  dekket; den er en seksjons nå, av samme grunn som aksentfargen er det – et dekk
  leses som en rekke deler, og en del er det en forfatter fargelegger.
- **`accentColor`** maler pillene her, og er samtidig standardfargen for de
  pilleformede overskriftene, kortheaderne og bildetekstene i innholdet.

Det avgjørende er hva «bruker standardfargen» betyr. Det betyr **ikke** at
overskriften har samme hex-kode som seksjonen. Det betyr at ingen har valgt en
farge for den:

- en overskrift uten valgt farge lagrer **ingen** farge (`color: null`), og
  males av `--slaids-heading-pill`, som settes fra seksjonens `accentColor`;
- en overskrift som *har* fått en farge lagrer den, og beholder den.

Derfor treffer en fargeendring på en seksjon hver eneste overskrift i dens del av
dekket som følger standarden – også de som lages senere – uten at ett eneste
lagret dokument endres, og uten at noe av dette kan angres bort som en
dokumentendring. Alternativet, å skrive standardfargen inn i dokumentet, ville
gjort «ikke valgt» og «valgte akkurat denne blåfargen» til det samme dokumentet,
og da kunne ingen av dem følge seksjonen igjen.

Migrasjonen til v8 gjør nøyaktig dette for dokumenter som allerede finnes: en
lagret farge som er *nøyaktig* den gamle standarden fjernes (den var aldri et
valg), alle andre farger står urørt.

### En ny seksjon arver den forriges farger

`addSection` tar fargene fra seksjonen foran innsettingspunktet når kalleren ikke
oppgir dem. En forfatter som vil holde samme uttrykk gjennom hele dekket får det
ved å ikke gjøre noe; en som vil ha et nytt uttrykk bytter to fargeprøver.
Overskriften måles på vei inn – absolutt, som enhver annen plassering: en
seksjon som ikke fantes for et øyeblikk siden har ingen forrige tilstand å
regrediere fra.

### Å opprette et dekk er også en redigering

Forsidens overskrift starter som dekkets navn. Da er navnet ikke lenger bare
metadata i biblioteket – det er en linje som tegnes – og et navn som ikke får
plass på én linje ville blitt lagret som en klippet forside, i en tilstand den
aller neste redigeringen av den linjen ville avvist.

`createPresentation` forblir derfor en ren fabrikk (lasting, migrering og
import skal aldri stoppes av en fit-regel), mens kommandoen `createDeck` er
formen de to stedene et menneske eller en agent lager et dekk av tekst de nettopp
skrev. Den måler forsiden absolutt og avviser med samme feilkode som en for lang
slide-tittel.

### Migrering: v12 → v13

Forsiden var før et felt (`cover`) ved siden av `slides`, og bakgrunnsfargen ett
tall i temaet. Migrasjonen flytter begge inn i seksjonen den lager som dekkets
første slide, og gir hver eksisterende slide `kind: 'content'` – som er det de
alltid var. Ingenting ved et migrert dekk ser annerledes ut; det som endret seg
er hvor fargen kan endres fra.

---

## 8.6\. Fremdriftsindikator

Fremdriftsindikatoren er et temavalg (`theme.progressIndicator`, § 15.6 F),
på som standard for nye og gamle dekk. Den slås av og på i temaarbeidsflatens
fane **Utforming** («Vis fremdriftsindikator») og med `progressIndicator` i
agentens `set_theme`.

Plassen reserveres av geometrimotoren før noe innhold plasseres, men bare når
valget er på: `progressReservation(theme)` i `domain/metrics.ts` gir
`PROGRESS_BAR_HEIGHT` eller `0`, og `geometryForTheme`/`sectionGeometryForTheme`
gir den videre som `progressHeight`. Avledede sider (referanseslides og
QR-siden) har aldri indikator og reserverer aldri noe: de legger
`DERIVED_PAGE_GEOMETRY` over temaets geometri, både når referansene pagineres
og når siden tegnes. Å slå indikatoren på er en vanlig temaendring
(`guardThemeChange`): den måles mot hele dekket, en sone som da ville blitt
mindre enn minstemålet avvises med `ZONE_TOO_SMALL` for både person og agent,
og agenten avvises i tillegg med `CONTENT_DOES_NOT_FIT` hvis tekst ville
blitt skjult. Feilmeldingen nevner fremdriftsindikatoren.

Formen er en lav stripe i bunnen av sliden:

```text
[ title zone ]
G
[ main zone  ]
G
[▓▓▓▓▓▓▓░░░░░]   ← PROGRESS_BAR_HEIGHT, helt ut til begge kanter
```

- Full slidebredde, helt inntil bunnkanten: ingen luft under og ingen på
  sidene.
- Nøyaktig én luft over seg, og det er dekkets eget gap. Reservasjonen i
  `computeMainRect` er derfor `PROGRESS_BAR_HEIGHT` og ikke
  `PROGRESS_BAR_HEIGHT + G`: gapet over den er bunninnrykket innholdsområdet
  allerede hadde.
- Høyden er en tykkelse og ikke en avstand mellom to ting, så `spacing` skalerer
  den ikke.
- En beholder i seksjonens aksentfarge med 30 % opacity, og en voksende del i den
  samme fargen med full opacity. De to er søsken i DOM-en, ikke forelder og
  barn: `opacity` gjelder for hele gruppen.
- Rund i den enden som vokser, rett i den den vokser fra. Ingen skygge, ingen
  tall, ingen tekst.
- Den voksende delen beveger seg til sin nye posisjon over 600 ms med
  `ease-in-out` i stedet for å hoppe dit.

**Telling.** `deckProgress(pages)` i `domain/pages.ts` er den ene
beregningen. Forsiden er tittelsiden og ikke en del av fremdriften: den viser
aldri indikatoren, og fremdriften begynner på første slide etter den (Peder
2026-12-04, endrer § 15.6 F). Etter forsiden teller den bare ordinære sider i
dokumentets siderekke – senere inndelinger med – slik at første slide etter
forsiden er 1/N og siste N/N = 100 %. Forsiden beholder samme plassering av
pillene og logoen som inndelingene etter den, så utseendet er uendret; bare
stripen mangler.
Om en side er avledet, avgjøres av sidemodellen (`isDerivedPage`), aldri av
tittel eller plass. Avledede sider er aldri med i teller eller nevner og får
ingen verdi, så de tegner ingen indikator. Resultatet ligger i
`SlideRenderContext` ved siden av `numbering`, og `SlideProgressBar` slår opp
siden selv. Om indikatoren vises, avgjør `SlideProgressBar` ut fra temaet i den
samme konteksten som gir sidens geometri, så stripen og plassen den tar alltid
følger det viste temaet (også et utkast eller «Opprinnelig» i temaflaten).

Logoen på inndelinger regner sitt gulv med samme reservasjon
(`sectionFloor(theme)` i `domain/logo.ts`), og logoens største høyde på vanlige
slides bruker geometriens `progressHeight`.

Ordinære spesialsider teller med: en videoslide teller, men tegner ingen
indikator over videoen; en miniapp tegner indikatoren på forsiden sin, og en
kjørende miniapp dekker den.

Indikatoren henger i sidens egen boks (`DeckPageView`), ikke inne i sliden, så
den forblir montert når sidetypen bytter (f.eks. fra forsiden til første
slide) og animasjonen har en forrige bredde å gå fra.

Den tidligere brukerinnstillingen «Tell med referanseslides i
fremdriftslinjen» er fjernet sammen med all virkning i rendering, deling,
PDF og agentens forhåndsvisning. Kolonnen `include_references_in_progress` i
`slaids_user_settings` leses ikke lenger.

---

## 8.7\. Interaktive slider (miniapper)

En **interaktiv slide** viser én selvstendig miniapp fra én HTML-fil som
forfatteren laster opp. Publikum ser en forside i dekkets design – navnet,
merkingen «Interaktiv miniapp» og knappen «Aktiver miniapp» – og appen kjører
først når noen trykker på knappen, i en ramme som fyller slideflaten. «Avslutt
miniapp» øverst til høyre tar den ned igjen. Slaids kjører aldri filen selv:
ikke i miniatyrer, ikke på en server, ikke i en eksport.

### Modellen

```ts
type InteractiveSlide = {
  id: string
  kind: 'interactive'
  /** Det forsiden viser. */
  name: string
  /** Filnavnet, som tekst. */
  fileName: string
  /** Hele filen, som UTF-8-tekst. Lagres som data, kjøres aldri av Slaids. */
  html: string
  /** Designkontrakten filen ble skrevet mot. Se «Designkontrakten» under. */
  styleContract: InteractiveStyleContract
}

type Slide = ContentSlide | SectionSlide | InteractiveSlide
```

Ingen soner og ingen layouttre: sliden er ikke en `ContentSlide` med et tomt
tre, den er en tredje sort. `mapDeckSlides` i `src/domain/deckSlides.ts` krever
en gren per sort, så hvert sted som tidligere antok «ikke seksjon ⇒ innhold»
måtte si hva det mener om en interaktiv slide, og kompilatoren sier fra neste
gang en sort kommer til. Forsiden er fortsatt en seksjon (§ 8.5); en interaktiv
slide kan aldri stå først, og `withSlides` avviser det for enhver kommando.

Duplisering gir en kopi med ny id og samme navn, filnavn og kilde; sletting og
flytting er `deleteSlide` og `moveSlide` som for enhver annen slide. Fit-vakten
(`src/domain/commands/fitGuard.ts`) måler ingenting på den – det er ingen tekst
et fonttrinn kan dytte ut av en boks, og sliden kan ikke sitere – og det er
skrevet ned i vaktens kommandoliste som en bevisst utelatelse, ikke en glemt.
Geometrimotoren ser den aldri.

### Filen: hva som godtas

Én dør, `src/domain/interactive.ts`, for opplastingsdialogen, panelets «Erstatt
HTML-fil» og agentoperasjonene, så hva Slaids godtar ikke avhenger av hvem som
spør. Alt i den er datavalidering: filen dekodes og måles, aldri parses til et
dokument, aldri evalueres.

- **Én `.html`-fil**, etter navn, uansett hvordan endelsen er skrevet.
  `File.type` brukes ikke; navnet er en høflig sjekk som stopper feil fil før
  den leses, innholdet er det som valideres.
- **UTF-8**, dekodet strengt. Et UTF-8-merke hoppes over; en UTF-16-fil
  gjenkjennes på merket og avvises med beskjed om å lagre som UTF-8; en fil som
  ikke er gyldig UTF-8 (en Latin-1-eksport, et omdøpt binærformat) avvises i
  stedet for å lagres med hvert tegn som ikke lot seg lese erstattet.
- **Ikke tom**, ingen NUL-byte, og minst ett element (`<` fulgt av en bokstav
  eller `!`). Det er ikke en parse og ikke en sikkerhetssjekk: det fanger en
  tekstfil med feil navn før den blir en blank slide.
- **Innenfor grensen** `MAX_INTERACTIVE_HTML_BYTES` (2 MiB), målt i byte av
  UTF-8 på teksten som faktisk lagres – aldri `string.length`, som teller
  UTF-16-enheter og ville sluppet en fil av trebytetegn gjennom tre ganger for
  stor. Skjemaet måler det samme på lagrede dokumenter.
- **Innenfor budsjettet** `MAX_INTERACTIVE_HTML_TOTAL_BYTES` (tre filers verdi,
  6 MiB) for hele dekket, spurt *før* noe lagres. En utskifting måles med
  slidens egen kilde holdt utenfor. `findPresentationIssues` rapporterer
  `INTERACTIVE_BUDGET_EXCEEDED` på et dokument som likevel er over.
- Navn og filnavn trimmes, må ha innhold og er begrenset til 200 tegn. De vises
  som tekst, aldri som markup.

**Den samme døren gjelder et lagret dokument.** En `.slaids`-backup skrives
like lett for hånd som av Slaids, og importen går gjennom `migratePresentation`
rett til `repository.savePresentation` — uten å innom en eneste kommando. Derfor
stiller `validatePresentation` de samme spørsmålene om hver interaktive slide et
dokument holder (`storedInteractiveRefusal`), og om budsjettet for hele dekket,
i samme åndedrag som layouttre-invariantene. Reglene er ikke gjentatt der: det
er den samme funksjonen kommandoene kaller, spurt om det som allerede står
lagret. Et dokument som holder en slide kommandoene ville avvist, åpner ikke —
og blir dermed heller aldri lagret. `findSlideIssues` rapporterer det samme som
`INTERACTIVE_SOURCE_INVALID`, så `validate_presentation` finner det også.

Å passere døren sier at filen *kan lagres*. Det sier ingenting om hva appen
gjør når publikum starter den, og ingenting i modulen er en påstand om at filen
er trygg. Dialogen sier det samme til forfatteren, i fire setninger: alt appen
trenger må ligge i filen; den kjører bare etter «Aktiver miniapp» og starter på
nytt hver gang; hele kilden følger med når presentasjonen deles; aktiver bare
filer du stoler på.

Grensene mot transportene, og hvordan grensen faktisk holdes: agent-API-ets
standard kroppsgrense er 4 MiB (`src/server/agent/config.ts`), og Vercel tar
4,5 MB per forespørsel. En fil sendt som JSON-strengen `html` *escapes* på veien
— et anførselstegn, en omvendt skråstrek og et linjeskift blir to byte hver, et
kontrolltegn seks — så en fil på 2 MiB kan bli over 4 MiB som JSON. Å heve den
interne grensen løser det ikke, siden plattformen har sin egen.

Derfor tar `add_interactive_slide` og `set_interactive_slide` filen på begge
måter, gjennom nøyaktig den samme tagged union som `upload_asset`: `html` som
JSON-streng, eller `content` som fil — base64 eller tekst over JSON, og rå bytes
over REST, der kroppen *er* filen og feltene ligger i query-strengen. Ingenting
escapes da, så en fil på grensen trenger en kropp på grensen, og grensen Slaids
annonserer er en agenten faktisk kan nå. Bytene dekodes av den samme døren som
opplastingsdialogen bruker (streng UTF-8, BOM hoppet over, UTF-16 avvist ved
navn). Nøyaktig én av de to per kall: en forespørsel som bar filen to ganger,
har sagt to forskjellige ting. `REQUEST_TOO_LARGE` navngir veien som virker.

Når kroppen er filen, ligger de andre feltene i query-strengen — som tekst.
Transporten gjetter ikke typer på noens vegne; den vet ikke hvilken operasjon
som spurte etter hvilket felt, og en transport som gjettet ville vært en andre,
løsere grammatikk ved siden av skjemaene. Feltet sier det derfor selv, ett sted:
`index` tar et heltall eller sifrene i ett (`wholeNumberSchema`), så en fil som
*må* sendes som rå kropp fortsatt kan settes inn der den skal. Den publiserte
kontrakten er fremdeles et tall — det er hva en JSON- eller MCP-kaller sender,
og hva som kommer ut uansett vei.

Dokumentet lagres som én rad i Supabase, og budsjettet holder hele dokumentet
godt under det som er praktisk å autosave og publisere som snapshot.

### Kommandoene

`src/domain/commands/interactive.ts`: `addInteractiveSlide` (fil → navn →
budsjett → innsetting; en avvisning oppretter ingenting), `setInteractiveSlideName`
og `setInteractiveSlideHtml` (fil og filnavn sammen; id, plass og navn beholdes;
en avvisning gir det samme objektet tilbake, så appen som lå der beholdes).
Alle tre går gjennom `withSlides` og er vanlige, angrbare redigeringer. Sone- og
tittelkommandoer avviser sliden som `NOT_A_CONTENT_SLIDE`.

### Forside og kjøretid er to ting

`InteractivePageView` er forsiden: statisk markup i seksjonens farger og temaets
type — navnet, midtstilt, og én grønn, kvadratisk play-knapp med et inline
SVG-ikon under det. Ikke mer: en forside er det publikum ser mens noen bestemmer
seg for å starte appen, så den sier det ene de trenger og tilbyr det ene de kan
gjøre. Filnavnet hører til den som redigerer, og står i panelet. Knappen er grønn
og ikke seksjonens aksent, fordi «trykk her for å starte» er ett av få steder der
farge betyr noe før man har lest noe. Den tegnes av `DeckPageView` overalt en
side tegnes – filmstripen, scenen,
spilleren, den rendrede previewen, en eksport. Ikke én byte av appen er i den.
Knappen er en ekte `<button>` bare der en *aktivering* er gitt gjennom
`InteractiveActivation`-konteksten; ellers tegnes den samme formen inert
(`aria-hidden`). Om et render kan starte kode avledes altså aldri fra
`isStatic`, `pointer-events` eller hvor pekeren er: det er om treet har fått en
aktivering, og nøyaktig én komponent deler dem ut.

`InteractiveSlideSurface` er den komponenten. Den monteres to steder:
`PlayerPage` i `PresentationPlayer` – og dermed også i den delte visningen, som
er samme spiller – og `InteractiveStage` på editorens scene, så forfatteren kan
prøve appen der den redigeres. Miniatyrer, den skrivebeskyttede scenen og
serverens preview monterer den aldri.

Hver aktivering er en ny økt med egen nøkkel, så React bygger en ny
`InteractiveRuntime` og en ny ramme: appen starter på nytt hver gang, og ingen
tilstand fra en forrige kjøring finnes noe sted – ingenting av kjøretiden
lagres, autosaves, deles eller angres. Økten husker slidens id og kilde, og er
avledet «ikke lenger i live» i det sliden bytter fil under den (en utskifting,
en angring). Å forlate presentasjonen, bytte slide eller modus avmonterer
flaten, og med den rammen. Ved avslutning fjernes `<iframe>`-elementet – aldri
bare skjult – som er det som stopper appens dokument og hver timer i det;
fokus går tilbake til «Aktiver miniapp».

### Designkontrakten: hva appen arver

En miniapp kjører i en ramme nettleseren holder helt atskilt fra Slaids — ingen
delt origin, ingen delt DOM, intet delt stilark. Uten videre ville den derfor
blitt tegnet i nettleserens standarder: Times New Roman på hvitt, midt i et dekk
satt i Quicksand på mørkeblått. Slaids gir den i stedet dekkets design **som
data**, i den ene formen som krysser grensen: CSS-tekst, skrevet inn i
dokumentet Slaids bygger rundt filen.

Tre deler, i denne rekkefølgen, foran filen:

1. **Fontene.** `@font-face`-regler der hver fontfil ligger inne som en
   `data:`-URL. Rammen får ikke hente noe — det er hele poenget med den — så
   fontene må ankomme *som* dokumentet. Motoren er `src/fonts/inlineFaces.ts`,
   trukket ut av `render/fonts.ts`: den samme henteren, den samme
   gstatic-allowlisten og den samme cachen som den hodeløse
   previewrendereren bruker, slik at de to ikke kan bli uenige om hvilke vekter
   en familie har. Flaten ber om dem når *forsiden* monteres, ikke når noen
   trykker play, så de normalt er der lenge før. Og skulle noen rekke å trykke
   først, venter aktiveringen på svaret i stedet for å starte: rammen kan ikke
   hente en font selv, så en kjøring som begynte uten dem, beholder feil skrift
   så lenge den varer. Både forespørselen og svaret er nøklet til fontparet de
   hører til, slik at et fontbytte i dekket ikke kan besvares med forrige temas
   ansikter — et dokument der variablene navngir én familie og
   `@font-face`-reglene bærer en annen, ville falt tilbake uten å kunne hente
   forskjellen. Ventingen har to tak — henterens egen frist, og et kort tak på
   selve trykket — så et nett som ikke svarer, forsinker ingenting mer enn et
   øyeblikk. En familie som ikke kan hentes, utelates: variabelen
   navngir hele stakken, så appen faller tilbake nøyaktig som dekket gjør. En
   lokal font (Calibri, Segoe UI) hentes ikke — den er maskinens eller ingen,
   som ellers i Slaids.
2. **Variablene.** `:root`-erklæringer med de effektive fargene for *denne*
   sliden — den styrende seksjonens — og dekkets fontroller, typeskala og mål.
   Verdiene er dekkets egne tall fra `themeMetrics` og `constants.ts`, så en
   miniapp og sliden ved siden av er satt i samme type i samme størrelse.
   Lengder er i designrommets piksler: rammen *er* slidens 1600 × 900-boks.
3. **Basisstilarket.** Slaids' egen CSS for vanlig semantisk HTML, skrevet bare
   mot variablene. En app som er en overskrift, et avsnitt og en knapp ser ut
   som en del av dekket uten én linje CSS. Bare elementselektorer, og forfatterens
   `<style>` leses etter det, så én klasse i appens CSS slår hva som helst i det.

Alt dette er `src/domain/interactiveStyle.ts` (kontrakten) og
`src/ui/interactive/documentStyle.ts` (sammensetningen for én kjøring). Ingen ny
tillatelse trengs: `style-src 'unsafe-inline'` tillater reglene og
`font-src data:` tillater fontene, som begge allerede sto i policyen.

**Ingenting av dette skrives inn i forfatterens fil.** Stilen bygges ved
aktivering og kastes med rammen, så en omfarget seksjon eller en ny dekkfont slår
gjennom neste gang appen startes — uten at noe lagret er endret og uten noe for
angre å gå tilbake gjennom. Den fanges samtidig *med* kjøringen: en font som blir
ferdig lastet, eller en seksjon noen farger om mens appen kjører, bygger ikke
dokumentet på nytt under en app som er i gang.

#### Versjonert, fordi den er publisert

En app har ekte CSS som avhenger av hva variablene heter og av hva en ustilet
`<button>` ser ut som. Å endre noen av delene under en app som allerede finnes,
ville vært å endre appen. Derfor er kontrakten versjonert, og versjonen lagres
på sliden (`styleContract`, i dag `1`).

Kompatibilitetsstrategien er hele poenget med feltet: en endring en eksisterende
app kunne merke, blir en *ny* versjon. v1-arket blir stående nøyaktig som det er
og serveres videre til hver slide som står på `1`; en slide flyttes bare hvis
noen flytter den. Å legge til en versjon er ett tall i
`INTERACTIVE_STYLE_CONTRACTS`, ett ark i registeret ved siden av det, og en
migrasjon bare hvis den *lagrede* formen endres. Migrasjonen v14 → v15 satte
`styleContract: 1` på slidene som fantes fra før.

`docs/INTERACTIVE_MINIAPPS.md` er kontrakten i prosa for dem som skriver appene,
og `get_interactive_contract` er den som data for en agent som heller vil spørre.

### Låsen

`src/state/interactiveRuntime.ts` er ett faktum alle navigasjonshåndterere spør
om: kjører en miniapp nå? `InteractiveRuntime` holder låsen nøyaktig så lenge
rammen er montert. Spillerens tastatur-, klikk- og sveipehåndterere og
editorens tastatur- og hjulhåndterere står da av – piler, Space, PageUp/Down,
Home/End, klikk for neste side, Ctrl+E, F5, Ctrl+Z – uten `preventDefault`, så
Space og Enter på Slaids' egen avslutt-knapp fortsatt er et trykk på den.
Escape avslutter ikke presentasjonen mens appen kjører; «Avslutt miniapp» er
den ene veien ut, og den ligger utenfor rammen, over den, tegnet i skjermstørrelse
uansett slidens skalering.

Kontrollen er liten å se på og ikke liten å treffe, og det er to forskjellige
mål med vilje. Det synlige er en diskret «×» i øvre høyre hjørne – det eneste
som dekker appen – mens treffflaten rundt den er usynlig og større, og større
igjen på en coarse flate, der tallet er det felles `--touch-target`. Det
tilgjengelige navnet er fortsatt «Avslutt miniapp»; hover, tastaturfokus og
trykk gjør den utvetydig, og trykk fordi en finger ikke kan hovre;
safe-area-insets holder den innenfor skjermen. Hvilken peker som er i bruk
avgjøres ett sted (§ 44.5.2) – miniappsystemet har ingen egen deteksjon.

### Isolasjonsgrensen

Opplastet HTML er aldri Slaids' egen markup. Den lastes som data inn i en ramme
nettleseren holder atskilt fra siden rundt, og `src/ui/interactive/sandboxDocument.ts`
bygger den rammens dokument. Det er sikkerhetsgrensen, sagt på ett sted og
testet som data.

To rammer, ikke én:

- **Apprammen** holder filen, med `sandbox="allow-scripts"` og ingenting mer:
  opak origin (ingen tilgang til Slaids' lagring, økt eller DOM), ingen
  skjemaer, popups, toppnavigasjon, modaldialoger, nedlastinger, pekerlås,
  fullskjerm. `referrerpolicy="no-referrer"`, og en Permissions Policy som
  nekter kamera, mikrofon, geolokasjon, skjermdeling, betaling, USB, MIDI,
  utklippstavle og resten ved navn. Dokumentet bærer en Content Security Policy
  som nekter alt som utgangspunkt og tillater nøyaktig det en selvstendig fil
  trenger: `default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline';
  img-src data: blob:; font-src data: blob:; media-src data: blob:; connect-src 'none';
  object-src 'none'; frame-src 'none'; worker-src 'none'; manifest-src 'none';
  form-action 'none'; base-uri 'none'`. Ingen nettverk: ikke `fetch`, XHR,
  WebSocket, beacon, eksternt skript, stilark, font, bilde, ramme, objekt eller
  worker; ingen `eval`; ingen `<base>`.
- **Innpakningen** er et lite dokument Slaids skriver selv, sandkasset likt, og
  apprammen er dens barn. Den finnes for den ene regelen appens egen policy
  ikke kan uttrykke: hvilke adresser apprammen får *navigere til*. `connect-src`
  stopper forespørsler, ikke navigasjoner, og en rammes egen `frame-src` sier
  ingenting om rammen selv – men *forelderens* gjør det. Innpakningens
  `frame-src 'none'` får nettleseren til å nekte hver navigasjon av apprammen –
  `location`, en lenke, et skjema, `<meta refresh>`, til internett eller til
  Slaids' egen origin – før forespørselen lages. Chromium viser deretter sin
  egen blokkeringsside i rammen; appen er borte, og «Avslutt miniapp» er veien
  tilbake.

Policyen står foran innholdet: et `srcdoc`-dokument arver forelderens policy,
så apprammen kjører under innpakningens policy fra første byte, før noe av
filen er parset, og kopien i appdokumentets eget `<head>` kan bare stramme
inn. Filen kan ikke løsne noe: en `<meta>` kan legge til en policy men aldri
lempe på en, `<base>` avvises av `base-uri 'none'`, og filens egne
`<meta http-equiv>` havner i `<body>` der parseren overser dem. Filen legges
inn som en escapet attributtverdi i innpakningens markup – det ene stedet
upålitelig tekst går inn, med den komplette escapingen for den konteksten – og
innpakningen settes som `srcdoc` på rammen Slaids monterer, som en egenskap,
ikke serialisert inn i noe. Aldri `innerHTML`, `dangerouslySetInnerHTML`,
`document.write` eller `eval`; aldri en URL på Slaids' origin som serverer den
opplastede filen; ingen `postMessage`-bro, ingen meldingslyttere, ingen token,
tilstand eller repository-tilgang i rammen.

Det som *ikke* beskyttes, sagt like tydelig: dette er ikke en nettverksbrannmur
– en `<link rel=preconnect>` kan fortsatt åpne en forbindelse som ikke bærer
noe, og nettleserens DNS er nettleserens; CPU, minne og lyd isoleres ikke; og
det er ikke et vern mot en feil i nettleserens sandkasse- eller
CSP-implementasjon. Det er nettleserens egen isolasjon, konfigurert så stramt
som en selvstendig app tillater. Chromium logger «Potential permissions policy
violation» i konsollen for hver funksjon `allow`-attributtet nekter; det er
kosmetisk, og e2e-vaktene ser bort fra det. Firefox og WebKit har ikke vært
kjørt i utviklingsmiljøet (se «Tester»).

### Migrering: v13 → v14 → v15

v14 endret ingen lagret data; versjonen finnes for at et dokument med en
`interactive`-slide aldri skal åpnes av en klient som ikke kjenner sorten.
v15 setter `styleContract: 1` på hver interaktive slide — den kontrakten alt som
finnes, ble skrevet mot — slik at neste endring i standard-CSS kan la dem være.
Skjemaet avviser en ukjent `kind`, en ukjent kontraktversjon, og en kilde,
et navn eller et filnavn kommandoene ville avvist.

### Lagring, deling og statisk rendering

Kilden er et felt i JSON som alt annet: begge lagringsmodusene, `.slaids`-
sikkerhetskopi og import, duplisering og reload bevarer den byte for byte uten
å kjøre den. Det publiserte snapshotet tar den med – det er det deling *er* for
denne sorten, og dialogen sier det. Eldre presentasjoner og snapshots åpner som
før. Den rendrede previewen (§ 44), miniatyrer og enhver eksport tegner
forsiden: ingen `<iframe>`, ingen `<script>`, ingen byte av kilden.

Agentflaten: `get_interactive_contract` (`presentations:read`) svarer med
kontraktversjonen, variabelnavnene — lest av tokenene selv, ikke listet ved siden
av dem — flatestørrelsen, grensene og hva sandkassen nekter, så en agent kan
oppdage at typen finnes og hva den skriver mot uten å kjenne en eneste font eller
farge.

Variablene er den lette halvdelen. Den som stille går galt er layout — en
høydekjede som ikke er avgrenset, flere konkurrerende rulleflater, en
avstandsskala funnet opp per element — og ingenting av det synes på det første
skjermbildet. Kontrakten svarer derfor også med `layout`, de obligatoriske
strukturkravene som tekst (én tydelig rot, avgrenset høydekjede,
`box-sizing: border-box`, `html, body` uten default-marger, nøyaktig én navngitt
vertikal rulleflate med `min-height: 0` og `overflow-y: auto`, at `overflow-x`
ikke er et bevis på at innholdet har plass, én eier per avstand gjennom
`--slaids-gap`/`--slaids-padding`/`--slaids-block-spacing`, panelbasert og
balansert hovedinnhold, og friplassen til «Avslutt miniapp»), og med `starter`,
de samme reglene som det minste skallet som følger dem. En agent på den andre
siden av MCP har ingen utsjekking å lese, så reglene leveres i stedet for å
henvises til.

Begge feltene er **additive forfatterdata og bumper ikke `styleContract`**.
Versjonen over beskytter runtime-CSS-en og tokenene en app som alt finnes kunne
merke; en regel eller et skall som beskriver hvordan en *ny* fil bør skrives,
endrer ingen lagret app. Sannhetskilden er `INTERACTIVE_LAYOUT_RULES`,
`INTERACTIVE_STARTER_SKELETON` og `INTERACTIVE_EXIT_CLEARANCE` i
`src/domain/interactiveStyle.ts`; `docs/INTERACTIVE_MINIAPPS.md` peker dit i
stedet for å kopiere dem, og eksemplene i `examples/interactive-miniapps/`
måles mot skallet.

`add_interactive_slide` og `set_interactive_slide` (begge
`presentations:write`) går gjennom nøyaktig de samme kommandoene, så en agents
fil møter den samme døren som et menneskes. `get_presentation` og
`inspect_slide` beskriver sliden med navn, filnavn og `htmlByteSize` – aldri
kilden – og `render_slide_preview` tegner forsiden.

### Editoren

`+ Interaktiv` under `+ Slide` og `+ Seksjon` i filmstripen. Dialogen tar én
fil (velg eller dra), viser navn og størrelse, foreslår filnavnet uten endelsen
som navn, viser avvisningen der den står og oppretter ingenting før filen har
passert og «Opprett» er trykket; avbryt oppretter ingenting. Sliden settes inn
etter gjeldende slide, som en vanlig slide. Panelet ved scenen gir nytt navn og
bytter fil (en fil som avvises beholder appen); begge er angrbare. Filmstripen
kaller den «Interaktiv».

### Tester

Enhet: `src/domain/interactive.test.ts` (endelse, navn, dekoding, NUL,
elementkrav, bytegrense i UTF-8, budsjett),
`src/domain/interactiveStyle.test.ts` (variablene er dekkets egne tall og
seksjonens farger, de to fontrollene, basisarket som bare leser variabler og
bare bruker elementselektorer, ett ark per versjon, strukturreglene som sier
rulle-, høyde-, avstands- og box-sizing-kravene direkte, skallet som følger sine
egne regler med nøyaktig én rulleflate og uten egne farger eller fontstørrelser,
og eksemplene som fortsatt bærer skallets bærende regler),
`src/ui/interactive/documentStyle.test.ts` (fonter som `data:`-URL-er uten noe
igjen som peker på en vert, ingenting hentet for en systemstakk, tom CSS når en
font ikke kan hentes, rekkefølgen fonter → variabler → basisark),
`src/domain/commands/interactive.test.ts`
(innsetting og forsideregelen, navn, atomisk utskifting som gir samme objekt ved
avvisning, budsjett med og uten egen slide, duplisering som ikke kan sprenge
budsjettet, et dekk over budsjettet som fortsatt kan redigeres ned,
flytting/sletting, sonekommandoer), skjema og migrering, delingssnapshot, invariantsjekken,
Dexie og `.slaids`-rundtur byte for byte, store-oppførsel,
`src/ui/interactive/sandboxDocument.test.ts` (policyen som data, rekkefølgen,
escapingen, én ramme og ett skript uansett fil), `src/agent/interactive.test.ts`
(operasjonene, avvisninger med kode, ingen kilde i lister eller inspeksjon,
scopes, kontrakten som data med variabelnavn lest av tokenene selv og med
strukturreglene og startskallet levert direkte, filen sendt
som `content` i stedet for som JSON-streng), `src/render/document.test.tsx` (previewen er forsiden),
`src/ui/slide/interactive.test.tsx` (forside uten aktivering og uten merkelapp
eller filnavn; flaten monterer og avmonterer rammen, holder låsen, gir fokus
tilbake; appen får seksjonens farger og dekkets fontroller; en omfarget seksjon
slår gjennom ved neste kjøring uten å røre den lagrede filen, og bygger ikke
dokumentet på nytt under en app som kjører; et trykk som kommer før fontsvaret,
venter og får de inlinede `@font-face`-reglene i den *første* kjøringen, og et
trykk rett etter et fontbytte venter på den nye familien i stedet for å bli
besvart med den forrige) og
`src/ui/present/interactivePlayer.test.tsx` (spilleren uten `onExit` – den delte
visningen – eier tastene mens appen kjører).

Skjemagrensen og importen har sine egne: `src/domain/schema.test.ts` avviser et
navn, et filnavn eller en kilde kommandoene ville avvist, og et dekk over
budsjettet uansett hvordan det ble skrevet; `src/persistence/persistence.test.ts`
gjør det samme mot en håndredigert `.slaids`-fil, og sjekker at ingenting ble
lagret. Transporten har sine: `src/server/agent/handler.test.ts` sender
escaping-tung HTML nær grensen som JSON (avvist med `REQUEST_TOO_LARGE`, og
feilen navngir veien som virker) og den samme filen som rå kropp (går gjennom,
byte for byte), og setter en fil sendt som rå kropp inn på en oppgitt `index`
fra query-strengen — mens en posisjon som ikke er et tall avvises i stedet for
å gjettes.

E2E, Chromium: `e2e/interactive.spec.ts` (dialogen og avvisningene, forsiden
og miniatyren uten kjøring, presentasjon med aktivering, rammen som fyller
slideflaten, tastatur inn i appen, ingen sidebytte mens den kjører, avslutning
med samme side og fokus, ny kjøring med ny tilstand, ingen timer etter
avslutning, scenen med låste snarveier, nytt navn, utskifting, angre/gjør om,
reload, duplisering og sletting; og temaet: appen arver seksjonens farger,
dekkets to fontroller og basisstilarket mens appens egen CSS fortsatt vinner,
fontene ligger i dokumentet slik at rammen ikke ber om noe som helst, en treg
fontlast får play-knappen til å vente i stedet for å starte i reservefonten, og
en ny seksjonsfarge slår gjennom neste gang uten at filen endres) og `e2e/interactive-security.spec.ts`
(`e2e/apps/escape-app.html` forsøker alt over, med og uten brukeraktivering;
spec-en måler utenfra: ingen forespørsel når nettverkslaget, det som
rapporteres er nektet av policyen i rendereren, ingen popups, nedlastinger,
dialoger eller rammenavigasjoner, og siden rundt er urørt). Spesifikasjonene
kjøres i et eget Playwright-prosjekt med `--disable-features=IsolateSandboxedIframes`,
fordi Playwright ellers ikke ser den innerste rammen i Chromiums egen prosess
for sandkassede rammer; policyen og sandkassen håndheves av rendereren uansett
prosess. Den delte visningen mot en ekte backend, og Firefox og WebKit, er
ikke kjørt i utviklingsmiljøet og står som ubekreftet.

---

## 9\. Soneredigeringsmodus

Appen har to hovedmodi:

1. **Innholdsredigering**
2. **Soneredigering**

I soneredigering:

- alle sonegrenser visualiseres tydelig, f.eks. stiplet;
- hover/selection legger et translucent overlay og moderat backdrop blur over valgt subtree;
- valgt node får en tydeligere outline;
- innhold skal være visuelt dempet slik at strukturen står i fokus;
- handlingsknapper vises over overlayet.

### Handlinger på valgt node

Relevante handlinger:

- velg/endre innholdstype;
- flytt innhold til Sandbox;
- splitt leaf;
- rediger eksisterende split;
- tøm node/subtree;
- slett node/subtree der det er lov.

Handlinger som er semantisk umulige skal være disabled eller skjult.

---

## 10\. Hit-testing og navigering i hierarkiet

Hit-testing skal baseres på geometry engine, ikke kompliserte overlappende DOM-elementer.

Prosedyre:

1. konverter pointer fra viewport til slide-koordinater;
2. finn alle node-rects som inneholder punktet;
3. velg dypeste treff;
4. dersom punktet ligger i gapet mellom barn, vil parent-rect inneholde punktet mens child-rects ikke gjør det;
5. parent velges dermed naturlig.

Dette realiserer ideen om å kunne «treffe supersone via gap» uten z-index-hacks.

### Tastaturnavigering

Når en node er valgt:

- `ArrowUp`: parent;
- `ArrowDown`: første child dersom node er split;
- `ArrowLeft`: forrige sibling med wrap;
- `ArrowRight`: neste sibling med wrap.

I tillegg anbefales en liten breadcrumb:

```text
Rot > 2 > 1
```

Hver ancestor i breadcrumb skal kunne klikkes.

### Størrelse uten å dra

Inspektøren skiller to spørsmål som begge endrer forholdstall:

- En valgt **delt sone** får «Fordeling inni denne sonen»: forholdstallene
  mellom dens direkte subsoner.
- En valgt sone **med forelder** får «Størrelse blant søskensonene»: dens
  forholdstall i foreldrens deling.
- En delt sone som selv har forelder får begge, i den rekkefølgen, hver med
  stien til delingen den endrer («Rot › 2»). Sonemenyen bruker de samme
  navnene («Fordel subsonene likt», «Fordel søskensonene likt»).

Begge går gjennom den samme kommandoen som dragehåndtaket.

---

## 11\. Splitt-modal

«Ny slide» oppretter en slide med overskrift uten å spørre. «Del sone» deler en
bladsone i to like deler langs samme akse som dialogen ville foreslått.
«Avansert deling» i sonemenyen og «Rediger deling» åpner dialogen.

Splitt-dialogen skal vise valgt sone med riktig aspektforhold og live preview.

Den er én dialog med samme mål, sti og handling uansett hvor den åpnes fra
(inspektør, ikonraden over sonen, sonemenyen, forholdstallmenyen,
malredigeringen): «Del sone» for et blad, «Rediger deling» for en delt sone.
Lukking gir fokus tilbake til kontrollen som åpnet den.

### Kontroller

1. **Orientering**
   - `x`: side ved side;
   - `y`: over/under.
   - default velges basert på om sonen er bredere eller høyere.
2. **Antall barn**
   - min 2;
   - maks 10;
   - heltall;
   - velges eksakt med minus/pluss eller et tallfelt; et tall utenfor 2–10 blir
     stående i feltet med en forklaring og brukes ikke.
3. **Forholdstall**
   - ett input per barn, navngitt med sonens nummer i previewet;
   - default 1;
   - tillat positive desimaltall, tall under 1 og tall over 10 – feltene
     begrenses ikke mens man skriver;
   - tallene er relative: `[1, 2]`, `[0.5, 1]` og `[2, 4]` beskriver samme
     layout;
   - det som lagres er nærmeste hele forhold 1–10 (§11.5), og dialogen viser
     hvilket ved feltene, sammen med hver sones andel av plassen som er igjen
     når mellomrommene er trukket fra;
   - «Fordel likt» setter alle til 1;
   - et felt som ikke kan leses, får sin egen feilmelding;
   - feltet og sonen det gjelder, markeres sammen (fokus eller peker), og et
     klikk i en sone i previewet – også i en beholdt underinndeling – fokuserer
     feltet til den direkte subsonen. Redigeringsnivået endres aldri fra
     previewet.

### Live preview

Endringer skal forhåndsvises umiddelbart.

Previewet – og minstemålskontrollen bak «Bruk» – kjøres på de **kvantiserte**
forholdstallene, ikke på de innskrevne: det dialogen viser skal være nøyaktig
det commit produserer.

Previewet viser hele målsonen i ett avgrenset felt: én felles skala som får
plass både i bredden og høyden, sonens egentlige aspektforhold, ingen egen
rulling, og alle fire ytterkanter innenfor feltet. De direkte subsonene – det
dialogen endrer – tegnes heltrukket og nummerert; underinndelinger som beholdes,
tegnes som stiplede skiller, aldri som en ekstra ramme rundt en delt subsone.
Et forslag som avvises av minstemålet, tegnes likevel, med de for små sonene
markert. Geometrien måles i det temaet kalleren validerer mot: dekkets eget i
editoren, kladdedekkets standardtema i malredigeringen.

### Konsekvenser og anvendelse

Dialogen er et utkast. Avbryt, Escape og lukking endrer ingenting; «Bruk» er én
angrebar endring.

- **Lavere antall** fjerner de siste direkte subsonene med hele undertrærne
  deres. Dialogen sier hvilke soner som fjernes og hvor mange innholdselementer
  som finnes i dem, uansett hvor dypt. Standard er å flytte innholdet til
  sandkassen; å slette det er et valg i dialogen, og «Bruk» utfører det som
  én angrebar endring uten en ekstra bekreftelse.
- **Deling av en fylt sone**: dialogen viser hvilken subsone som er valgt for
  innholdet – som forslag til tørrkjøringen har svart, deretter som resultat i
  tekst og preview. Går innholdet til sandkassen fordi det ikke får plass,
  påstår verken preview, tekst eller previewets beskrivelse at det havner i
  en subsone.
- **Tørrkjøring**: når innhold er berørt og geometrien er lovlig, kjører
  dialogen den samme kommandoen som «Bruk» – med de samme fit-kontrollene – mot
  dokumentet slik det står. Et avslag vises med domenets begrunnelse og den
  berørte subsonen markert, og «Bruk» er av; at innholdet vil bli flyttet til
  sandkassen fordi det ikke får plass, sies før «Bruk». «Bruk» venter til
  tørrkjøringen har svart for gjeldende forslag. Ingen regel tolkes på nytt i
  dialogen.
- Avvises endringen likevel ved «Bruk», står dialogen åpen med begrunnelsen.

«Bruk»-knappen er disabled hvis:

- input er ugyldig, også et antall utenfor 2–10;
- et barn blir mindre enn minimum;
- eksisterende innhold ikke kan plasseres lovlig (minstemålet, og
  tørrkjøringens fit-kontroll, som «Bruk» venter på når innhold er berørt).


---

## 11.5\. Forholdstall er heltall 1–10

En ferdig layout lagres alltid med hele forholdstall mellom 1 og 10 – aldri
desimaler, aldri 0, aldri negative tall, aldri over 10. Dette gjelder uansett
hvordan forholdstallene ble satt: dra-håndtaket, «Rediger soner», en mal, en
import eller et agentkall.

### Hvorfor

Et forholdstall er noe forfatteren leser og skriver ned. `0.3125 : 0.625 :
0.3125` er ikke det, og det var akkurat den slags tall en sluppet
dra-operasjon lagret: pekeren stoppet et sted, og tallet ble stående. Med et
endelig sett lovlige forhold får dekket en stige å feste seg til – to layouter
som ser like ut skrives likt, og en drag-operasjon kan snappe til nærmeste
trinn i stedet for å bevare en tilfeldighet.

### Kvantiseringen

`src/domain/ratios.ts` er **eneste** implementasjon. Begge redigeringsmåtene går
gjennom den, og det gjør domenekommandoene også, slik at ingen vei rundt den kan
lagre noe annet.

Ønsket normaliseres først til proporsjoner `p_i = x_i / Σx`. Kvantiseringen
finner heltallene `r_i ∈ [1, 10]` der de normaliserte kandidatproporsjonene
`q_i = r_i / Σr` ligger nærmest, målt som `loss = Σ (p_i - q_i)²`.

Det er **ikke** avrunding av hvert tall for seg: `[0.25, 1.6, 3.14]` avrundet
individuelt er `[0, 2, 3]` – en sone borte, og en form ingen ba om. Det som
tilnærmes er fordelingen.

Søket er eksakt uten å være `10^n`. Med totalen `S = Σ r_i` låst er

```text
loss = (1/S²) · Σ (S·p_i - r_i)²
```

separabel, så for hver av de høyst 91 mulige totalene er beste vektor et lite
bounded knapsack-problem – velg `r_i ∈ [1, 10]` som minimerer en kostnad per
sone under `Σ r_i = S` – løst med dynamisk programmering over den løpende
summen. Hver lovlig vektor er et gyldig punkt i delproblemet for sin egen total,
så den beste av vinnerne er global beste.

Ved lik loss vinner den minste totalen: `1 : 2 : 1` foretrekkes framfor
`2 : 4 : 2`, som beskriver nøyaktig samme layout. Det gjør også kvantiseringen
stabil – en layout som allerede er lovlig kommer uendret tilbake i stedet for å
drive mot en større ekvivalent av seg selv. Resten brytes av den minste vektoren
i rekkefølge, så samme input gir alltid samme output.

### Dragging: vist i trinnene som lagres

Et drag vises i trinnene det kan lagres i, hele veien: det som står på sliden
når pekeren slippes, er nøyaktig det som lagres. Tidligere fulgte et
forholdsdrag pekeren trinnløst og snappet ved slipp, mens drag inn i luft ble
vist i trinn; med den myke grensen (under) må alle drag vise det som lagres,
fordi det er dét — og ikke en flytende mellomtilstand — som avgjør om teksten
får plass. Trinnet velges på nytt først når pekeren har flyttet seg
`STEP_HYSTERESIS_PX` (3 skjermpiksler) fra der trinnet ble valgt, så en hånd
som hviler på grensen mellom to trinn ikke får sliden til å flimre.

Trinnet som vises er det samme som slippet ville valgt:

> Soner som hadde samme forholdstall før dragingen, og som gesten ikke skilte
> fra hverandre, skal ha samme forholdstall etterpå.

`2 : 5 : 3 : 3 : 3` med den første separatoren dratt vurderer altså bare
løsninger på formen `a : b : c : c : c`. Gruppene leses fra forholdstallene
**før** gesten – aldri fra midlertidige flyttallsbredder, som aldri er nøyaktig
like. Hvilke soner gesten frigjør fra regelen, avgjør gesten selv; se
`equalityKeysForDrag`, `equalityKeysForZoneResize` og `equalityKeysForZoneDrag`.

Nærmeste trinn kan fortsatt bli avvist av minstemål eller fit-guarden. Da prøves
de nest nærmeste i tur (`RATIO_SNAP_CANDIDATES`), og først når alle er avvist
får forfatteren avvisningen fra det nærmeste – et håndtak som ikke gjør noe
fordi snappet bommet med en hårsbredd, leser som ødelagt.

En gest kan i tillegg si at noen trinn svarer den bedre enn nærhet alene kan
avgjøre. Forskyvning gjør det: hele løftet dens er at sonen beholder størrelsen,
og det gjør den helt fram til snappet, som ellers gjerne bytter en hårsbredd av
den mot en bedre helhet. `3 : 2 : 3` skjøvet mot høyre lander på `9 : 5 : 5`,
der midtsonen stille har vokst fra en firedel av splitten til 5/19 – nok til å
ses. `keepsZoneSize` plukker derfor ut trinnene som lar sonen beholde nøyaktig
sin andel, og de prøves først, i den rekkefølgen de ble rangert. Sammenligningen
er eksakt fordi begge sider av den er heltall. En preferanse innsnevrer bare
hvilket trinn som velges; finnes ingen, faller gesten tilbake til det nærmeste,
og den kan derfor aldri få en gest til å mislykkes.

### Den myke grensen under dra

Et drag kan ta en sone med innhold under dens myke minstegrense (§7), ned til
den harde. Grensen er likevel verdt å finne, og å finne uten å lete:

- **Stopp.** Når en sone som får plass, krymper til der teksten slutter å få
  plass, blir den stående mens hånden drar `SOFT_LIMIT_RESISTANCE_PX` (16
  skjermpiksler) videre. Deretter følger den hånden igjen, like langt bak, så
  den aldri hopper.
- **Tilbake.** En sone som er under grensen, trekkes opp på den når pekeren
  kommer innenfor 16 skjermpiksler av stedet der teksten får plass.
- **Uavhengig av zoom og fart.** Motstanden er i skjermpiksler og regnes om med
  skalaen sliden tegnes i. Hver gest er en ren funksjon av én skalar —
  hvor langt pekeren har gått langs sin akse (`dragAmount`, `lengthsAt` i
  `zoneGesture.ts`) — og hvert barns lengde endrer seg monotont med den. Et
  barns myke grense blir dermed et punkt på pekerens akse, og magneten er en
  avbildning av aksen på seg selv (`magneticAmount` i `softLimitDrag.ts`). Den
  avhenger av hvor pekeren er, ikke hvordan den kom dit: et raskt kast og en
  langsom bevegelse, mus og berøring, ender samme sted.
- **Målt én gang.** Hvert barns myke grense måles offscreen med den samme
  fit-måleren som kommandoene bruker, ved bisection (`shortestFittingLength`),
  første gang draget faktisk trenger den, og huskes resten av draget. Hver
  mulig commit vurderes én gang og huskes også. Ingen DOM-måling per
  pekerbevegelse ut over dette.
- **Riktig inngang.** Er minst ett barn tatt lenger under sin myke grense enn
  det var da draget startet, lagres trinnet gjennom
  `manualLayout.ts`; ellers gjennom de vanlige kommandoene med fit-regelen. Et
  drag som bare gjør en for liten sone større, er en reparasjon og går den
  vanlige veien.

Det gjelder for alle tre gestene, for komprimering inn i luft og for nøstede
grupper: barna som måles er barna i splitten gesten endrer, og en gruppes myke
grense er der den første av dens etterkommere slutter å få plass.

#### Hvorfor 1–10 beholdes

Forholdstallene er fortsatt heltall 1–10. Over en hel rad (1456 px å fordele
mellom to soner) ligger trinnene 5–38 designpiksler fra hverandre: tettest midt
mellom enkle forhold, glissest rundt `1 : 1` og `1 : 2`, der det enkle forholdet
er det man vil treffe. I nøstede splitter er avstandene tilsvarende mindre. Den
harde grensen nås: for en tekstsone (180 px) er det nærmeste trinnet over den
182 px. Trinnene bestemmer dermed ikke hvor fint man kan dra under den myke
grensen mer enn de allerede gjør over den. Å heve maksimumsverdien ville gjort
hvert lagret forhold vanskeligere å lese og skrive (§11.5, «Hvorfor»), endret
kvantiseringen av alle eksisterende dekk og agentkontrakten, uten å løse noe
denne funksjonen trenger.

### De tre gestene

Alle gestene er rene funksjoner av tilstanden splitten **startet** med, aldri
av forrige frames tall. Det er det som gjør at et langt drag ikke akkumulerer
avrundingsfeil, at ett langt drag gir det samme som mange korte, og at pekeren
kan vandre og komme tilbake til nøyaktig samme layout. De regner i
designpiksler langs splitten (`zoneGesture.ts`); funksjonene i `ratioDrag.ts` er
enhetsløse og brukes uendret på lengder.

**Grensedrag** (`draggedWeights`) – et trykk i mellomrommet mellom to soner.
Grensen følger pekeren, bare de to sonene den ligger mellom endres, og summen
deres er bevart, så resten av splitten står stille. Paret på hver side av
separatoren er unntatt fra likhetsregelen over: `2 : 2 : 5` med separatoren
mellom de to første dratt *skal* kunne ende med ulike tall, fordi det er nettopp
det forfatteren ba om.

**Proporsjonal resize** (`resizedWeights`) – et trykk *inni* en sone, dratt på
tvers av splittens retning. Alle de andre sonene i splitten betaler for
endringen i forhold til sin egen størrelse – med én og samme faktor:

```text
x_i' = x_i · (T − b') / (T − b)
```

der `T` er splittens total, `b` sonens vekt da gesten startet og `b'` vekten nå.
Søsknene beholder dermed nøyaktig forholdet de hadde seg imellom: `1 : 1 : 1 : 1`
med sone 2 forstørret til 40 % gir 20 % til hver av de tre andre, og hvilken side
av sonen en søskensone ligger på, spiller ingen rolle. Sonen selv flytter seg
derfor bare når naboene på hver side har ulik samlet størrelse; mellom like
naboer endrer den størrelse om sitt eget sentrum.

Tidligere ga hver *side* fra seg halvparten av endringen. En sone med én nabo til
venstre og to til høyre tok da like mye fra den ene som fra de to til sammen, og
den ensomme naboen krympet dobbelt så fort. Et langt drag viste skjevheten; flere
korte skjulte den, fordi hvert av dem startet på nytt fra det skjeve resultatet.

Ved slipp holdes snappet til samme løfte: likhetsnøklene leses uten side
(`equalityKeysForZoneResize`), og trinnene som bevarer søsknenes forhold
*eksakt* (`proportionKeepingSnaps`, bygd på `proportionalQuantizations`) er de
**eneste** som kan lagres; den vanlige stigen brukes ikke. Stigen bøyer gjerne
forholdet for en marginalt bedre helhet: `4 : 2 : 3` med første sone forstørret
lander der på `9 : 3 : 5`, og de to andre har gått fra `2 : 3` til `3 : 5`.
Avvises alle de proporsjonsbevarende trinnene, avvises slippet, og splitten
blir stående som den var. Shift + skille holdes på samme måte til hver blokks
indre forhold, og en komprimering til blokkens. Hver geometri prøves bare én
gang (`distinctLayouts`): `1 : 2 : 1` og `2 : 4 : 2` er samme layout, og et
avvist forsøk ville bare blitt avvist igjen.

**Forskyvning** (`translatedWeights`) – samme trykk, dratt langs splittens
retning. Sonen beholder forholdstallet sitt; siden den beveger seg mot
komprimeres med nøyaktig det siden den forlater vokser med. Begge sider skaleres,
så begge beholder sine innbyrdes forhold.

Retningene er én gest tegnet to ganger, en kvart omdreining fra hverandre: en rad
vokser oppover, og den samme gesten på en kolonne – rotert med klokka – vokser
mot høyre. En rads sone forskyves mot venstre mot starten av splitten, og den
samme kvarte omdreiningen gjør «venstre» til «opp». Ingen retning velges særskilt
for kolonner; `zoneDragAmount` er hele rotasjonen.

Hvilken av de to gestene et drag inni en sone er, avgjøres av den dominerende
retningen og **låses** så snart bevegelsen er stor nok til å bety noe
(`ZONE_DRAG_THRESHOLD_PX`). Uten dødsonen ville en hånd som starter litt skjevt
vippet mellom modusene før den satte seg, og layouten ville hoppet med den.
Hit-testing skiller de to trykkene uten avstandsmåling: mellomrommet er dekket
av sitt eget håndtak, og et trykk der når aldri sonen under.

### Komprimering inn i negativt rom

Et drag kan også gjøre innhold mindre og gi plassen til luft. Hva et drag gjør,
avgjøres av hvor det starter og av den første bevegelsens retning; det ligger så
fast resten av draget. Shift velger mellom de to variantene i tabellen og kan
trykkes eller slippes **mens pekeren er nede**: draget blir da den andre
varianten fra samme trykk, som om Shift hadde vært slik hele tiden, og det som
vises er den variantens trinn (`withShift`). Slipp lagrer varianten som gjaldt
da. Inni en sone og ved et drag på tvers av et skille betyr Shift ingenting.
Det hele er fortsatt ett drag og ett angresteg:

| Trykk på | Langs splitten | På tvers av splitten |
| --- | --- | --- |
| mellomrommet mellom to soner | flytt grensen | komprimer hele blokken, begge sider |
| … med Shift | skaler de to halvdelene | (som uten Shift) |
| inni en sone | forskyv sonen ¹ | proporsjonal resize ² |
| en sones ytterkant | komprimer fra den siden | |
| … med Shift | komprimer fra begge sider | |

¹ En sone ytterst i splitten har ingen steder å forskyves. Samme bevegelse
komprimerer den i stedet *på tvers* av splitten – i retningen den fyller helt –
symmetrisk, til `n : a : n` i en ny split med riktig retning rundt sonen. To
soner over hverandre: et trykk inni den øverste dratt nedover gjør den smalere
fra begge sider. Koblingen er den samme som en resize i den nye splitten bruker
(en rad vokser oppover), så neste drag inni sonen, som nå har luft på hver side,
fortsetter å gjøre det samme.
² Rotsonen har verken split eller søsken. Den behandles som eneste sone i en
rad, og begge bevegelsene komprimerer den, hver i sin retning.

- **Blokken** er det som komprimeres som én: hele splitten for et skille, sonen
  selv for en ytterkant. Ligger sonen i en split med samme retning som kanten,
  er blokken splitten; ellers pakkes sonen inn i en ny split med riktig retning
  på riktig nivå, så luften havner der den hører hjemme. Blokken skaleres med
  én faktor, så `a : b : c` og nøstede grupper beholder forholdet sitt eksakt.
- **Symmetrisk** gir `n : a : b : c : n`. Fra én side gir `n : a : b : c` eller
  `a : b : c : n`. Shift på en ytterkant er samme regnestykke som et skille.
- **Gjenbruk:** finnes luft allerede på en side, er det den som vokser eller
  krymper; nye luftsoner legges bare til der det mangler. Gjentatte drag gir
  derfor aldri `n : n : a : b : c : n : n`. Ulik luft på de to sidene endres med
  like store beløp. Komprimeres en gruppe som selv er `n : a : n` i samme
  retning, er luften dens egen kant: draget komprimerer innholdet i gruppen og
  gjenbruker den luften i stedet for å legge ny utenfor. Forhåndsvisningen
  normaliseres med samme regel som lagringen (§7.1 «Luft holdes samlet»), så
  det aldri står to luftsoner etter hverandre mens pekeren er nede.
- **Shift + skille** skalerer blokkene `{a, b, c} | {d, e}` mot hverandre, og hver
  blokk beholder sine indre forhold. Uten Shift er grensedraget uendret.
- **Vokse inn i luft:** luft blant søsknene til en sone som vokser (resize) eller
  forskyves, skaleres med hele sitt fotavtrykk – lengden pluss gapet sitt. Ved
  faktoren der luften er borte tar den derfor ingen plass, og innholdet står
  nøyaktig der det vil stå etter slipp, når luften er fjernet. Innholdssøsken
  beholder forholdet sitt eksakt.
- **Full split:** en split med 10 barn komprimeres som alle andre. Under draget
  kan den levende splitten ha flere barn enn en lagret kan; ved slipp flyttes
  blokken og den nye luften ett nivå ned, i en split med samme retning
  (`[n : [a … j] : n]`), med blokkens egne forhold uendret. En nøstet split med
  samme retning har gapene sine nøyaktig der den flate hadde dem.

**Kontinuitet.** Luft som ennå ikke finnes, starter med lengde −gap: da tar den,
med mellomrommet sitt, null plass, og innholdet står nøyaktig der det sto. Den
vokser derfra jevnt, og forsvinner på samme måte. `splitRect` tillater derfor
vilkårlige endelige vekter med positiv total og klemmer hver lengde til ≥ 0;
lagrede vekter er fortsatt heltall 1–10. Luft har ingen minstestørrelse og kan
forsvinne helt; innhold stopper ved sitt minstemål i stedet for å bøye
forholdene.

**Slipp.** Et drag som berører luft, lagres med `rearrangeZones`: én
domenekommando som bytter ut et undertre, men bare godtar et nytt tre der
innholdsbladene er de samme, med samme innhold, i samme rekkefølge. Ved slipp
vurderes for hver luftsone om den skal beholdes eller falle bort, layoutene
rangeres etter hvor nær innholdets rects de kommer, og trinnene som bevarer
blokkens forhold eksakt er de eneste som tilbys. To luftsoner en symmetrisk
komprimering laget sammen, eller som var like store, beholdes eller slippes
sammen og får samme forholdstall, så en blokk som var sentrert under draget,
også lagres sentrert. Den første som passerer
`guardFit`, er den som vises under draget og lagres ved slipp (se «Vist i trinn»).
Et drag som ender der det startet, lagrer ingenting. Ett drag er ett
angresteg, som gjenoppretter både størrelser og struktur. Escape avbryter draget,
og et slipp utenfor editoren avslutter det som vanlig.

**Vist i trinn.** Modellen over er kontinuerlig, men sliden viser den ikke slik:
et drag som berører luft – legger den til, lar den vokse eller krympe, eller
bruker den opp – viser hele tiden layouten et slipp ville lagret –
den nærmeste godtatte av kandidatene over (`shownFor`) – og slippet endrer derfor ingenting
på sliden. Grunnen er stigen 1–10: luft ved siden av én sone kan aldri lagres
tynnere enn `1 : 10 : 1`, en tolvdel av splitten på hver side, så et lite drag
kunne ellers vises som en liten komprimering og hoppe ved slipp. Sonene går
derfor i synlige hakk, mens blokkens stiplede ramme følger pekeren kontinuerlig
mellom dem. Soner som gesten holder på samme forholdstall (`equalityKeysForDrag`
og søsknene), beholder det også her, men bare med soner av samme slag: luft
skaleres med fotavtrykket og innhold med lengden. Et trinn vises bare når slippets egen kommando – `rearrangeZones`
med de samme fit-kontrollene – godtar det; ellers vises nærmeste trinn som
godtas, eller utgangstilstanden. Slippet lagrer nøyaktig trinnet som ble vist,
så tekst nær fit-grensen blir aldri klippet under draget og sliden endrer seg
aldri ved slipp. Svarene huskes for draget, siden hvert av dem er en måling. Et drag som bare fordeler plass mellom innholdssoner, følger
fortsatt pekeren og snappes ved slipp.

**Tilbakemelding.** Den valgte sonen viser håndtak på ytterkantene der en
komprimering er mulig (ingen nabo, eller luft, på den siden), med en
resize-markør og et hint om Shift. Under draget markeres blokken som
manipuleres der pekeren har den, og de andre håndtakene skjules.

### Stoppbetingelser

Ingen gest avvises fordi den ble dratt for langt; den stopper der geometrien
stopper, og blir stående der. Minstemålet her er den harde grensen (§7); den
myke er en magnet som kan overvinnes (se «Den myke grensen under dra»). Grensen stopper ved naboens minstemål. En resize
stopper når den første søskensonen når sitt minstemål – å fortsette inn i de
andre ville bøyd forholdet den lovet å bevare – eller ved sonens eget minstemål
når det er den som krymper. En forskyvning stopper når siden som komprimeres har nådd den første av
sine soners minstemål.

En sone ytterst i splitten kan ikke forskyves: det finnes verken plass å åpne
bak den eller noen til å ta plassen den forlater. Den kan derimot endre
størrelse, med den ene siden sin som mottaker – se over – og samme bevegelse som
ville forskjøvet den, komprimerer den på tvers (se «Komprimering inn i negativt
rom»).

### Delestreker mellom delfelt

Delestreken mellom to delfelt inni et kort eller en beholder kan dras i vanlig
innholdsredigering, uten å bytte til sonemodus. Det er grensedraget ett nivå
lenger inn, med bare de delene av sonedraget som gir mening der: et delfelt kan
ikke forskyves, komprimeres eller få luft ved siden av seg.

- **Grensedrag.** De to feltene på hver side av streken bytter lengde; resten
  står stille (`draggedWeights`). Med **Shift** skaleres blokkene på hver side
  mot hverandre, og hver blokk beholder sitt indre forhold
  (`shiftedBoundaryWeights`). Shift kan trykkes og slippes midt i draget.
- **Trinn.** Draget vises og lagres i hele forholdstall 1–10, valgt med de
  samme reglene og i samme rekkefølge som et sonedrag, med samme hysterese.
  Delfeltenes forholdstall er ikke bundet til heltall i domenet; et drag gir
  likevel alltid hele tall. Har kortet desimaler fra før, faller et
  Shift-drag tilbake til grensedragets trinn.
- **Myk grense.** Magneten holder et felt der teksten slutter å få plass, og
  et drag forbi den lagres gjennom `manualLayout.ts` (`setBodyWeightsByHand`),
  slik at teksten i sonen tegnes mindre i stedet for at draget avvises. Det
  samme gjelder forholdstall skrevet inn i inspektøren. Agentens
  `adjust_subfields` har fortsatt fit-regelen.
- **Gulv.** Et felt kan ikke dras kortere enn én linje brødtekst
  (`minimumSubfieldLength`); et felt som alt er kortere, beholder sin lengde
  som gulv.
- **Escape** slipper draget uten å lagre noe.

Håndtaket ligger inni streken og dekker mellomrommet på begge sider av den,
aldri teksten, og er usynlig til pekeren er over det. Sliden legges derfor ut
nøyaktig likt i redigering og presentasjon. Logikken er `subfieldDrag.ts`
(rene funksjoner) og `useSubfieldDrag.tsx` (pekeren, målingen og lagringen).

### Håndhevelse og bakoverkompatibilitet

- `splitLeaf` og `updateSplit` kvantiserer **før** de måler, så geometrien som
  valideres er geometrien som lagres. `addSlide` gjør det samme med et
  layouttre den får utenfra.
- Zod krever heltall 1–10 i `layoutNodeSchema`, og `validateTree` rapporterer
  alt annet som strukturbrudd.
- Migrasjon 11 → 12 skriver om lagrede dekk, og `validateLayoutTemplate` gjør
  det samme for maler, som ikke har noen `schemaVersion` å migrere på. Ingen
  eksisterende layout blir uleselig: den skrives om til det nærmeste den kan
  uttrykkes som, og en mal med gamle tall repareres i stedet for å forsvinne fra
  listen.
- Agent-API-et tar fortsatt imot vilkårlige positive vekter – kontrakten er
  uendret – og `inspect_slide` svarer med heltallene som faktisk ble lagret.

---

## 12\. Redigering av eksisterende splits

Samme modal/prinsipp brukes til å endre:

- orientering;
- antall barn;
- vekter.

Endringer må være atomiske og valideres før commit.

Dersom antall barn reduseres og fjernede subtrees har innhold:

- brukeren må få et eksplisitt valg om å flytte dette til Sandbox eller slette;
- appen skal ikke stille miste innhold.

Valget i dialogen og «Bruk» er tilstrekkelig.

Direkte manipulasjon av ratios finnes: separatoren mellom to soner kan dras
(langs splitten flytter den grensen, på tvers komprimerer den hele splitten inn
i negativt rom), et drag inni en sone endrer størrelsen på den proporsjonalt (på
tvers av splitten) eller forskyver den (langs splitten), og en sones ytterkant
komprimerer den fra den siden. Under dragingen er bevegelsen trinnløs, ved slipp
snapper layouten til nærmeste lovlige forhold. Se §11.5.

**Omrokkering** (`reorderLayoutNode`) flytter en sone til en annen plass blant
søsknene sine, og forholdstallet følger sonen: `A : B : C` i `1 : 2 : 1` med B
flyttet først blir `B : A : C` i `2 : 1 : 1`. En delt sone flyttes med hele
undertreet, egne forholdstall og alle id-er i behold, så ingen sone endrer
størrelse og en omrokkering kan aldri gjøre en sone for liten. Den går likevel
gjennom `guardFit`, fordi rekkefølgen i treet er leserekkefølgen citations
nummereres i. Editoren tilbyr den i sonemenyen («Flytt sone»: ett hakk hver vei,
og helt til hver ende når splitten har flere enn to soner) og med Shift +
piltast i soneredigering; agenten bruker `reorder_zone`.

---

## 13\. Innholdstyper

En leaf kan ha `content: null` eller én `ZoneContent`.

Første operative innholdstyper:

### 13.1 Container

Usynlig wrapper:

- transparent bakgrunn;
- ingen box shadow på selve beholderen;
- ingen visuell kortflate;
- ingen ytre padding som påvirker layoutgap;
- inneholder subfelt med RichDoc, og ingenting annet: et bilde som fyller
  sonen er sin egen innholdstype (§13.4), ikke en beholder med en annen hatt.

Beholderen maler fortsatt ingenting, men **et bilde som fyller sonen får
kortets dybde og kan få kortets hjørner** – se §26. Det er bildet som males,
ikke beholderen: en beholder med tekst er like usynlig som før.

Tekstfarge velges automatisk mot slidebakgrunn.

En beholder er et gjennomsiktig kort: tekstsiden bruker den samme
`CardBody`-en et kort bruker, med de samme kommandoene og de samme
skillelinjene. Ett subfelt er det en beholder var før. Skillelinjene følger
tekstfargen bakgrunnen tilsier (hvit eller svart, delvis gjennomsiktig),
mens et korts skillelinjer er nøytralt grå uansett headerfarge – en
skillelinje er struktur, ikke dekorasjon.

### 13.2 Untitled card

Kort uten separat header:

- avrundede hjørner;
- box shadow;
- bakgrunnsfarge;
- intern padding;
- RichDoc i body.

Skyggen er en helt vanlig ytre `box-shadow` som faller ned i gapet rundt
kortet. Inneslutningsregelen (§17) handler om *innhold*, og klippingen hører
derfor hjemme på innholdsboksen, som er nøyaktig sonens boks — ikke på
sone-elementet. Da er sonen selv uklippet, og skyggen har plass. Det koster
ingen layout: en skygge er maling, så kortet fyller fortsatt sonen nøyaktig
og det er fortsatt én avstand mellom to kort. Standardskyggen holdes innenfor
`G`, slik at to naboskygger møtes i gapet i stedet for å nå hverandres kort;
en større skygge temaet har valgt (§ 15.6 C), kan nå inn over naboen, men
flytter fortsatt ingenting.

### 13.3 Titled card

> Utvidede globale skyggestillinger: se § 15.6 C.

Kort med:

- headerområde;
- bodyområde;
- ingen egen kortflate under de to: header og body bærer hver sin farge og
  sine egne hjørner, ellers blandes den underliggende flaten inn i den
  antialiaserte kanten mellom dem og legger seg som en lys strek langs
  fargepanelet — særlig fordi sliden tegnes i en brøkdels skala, som lander
  den rette overkanten på en halv piksel;
- kontrollert typografi;
- støtte for flere body-subfields.

Body-subfields skal ha intern layoutsemantikk som ikke blandes med slide-sonetreet.

**Utseende.** Hvordan et kort med tittel tegner tittelen er et temavalg
(`titledCardStyle`, `TITLED_CARD_STYLES`), så alle slike kort i et dekk ser
like ut. Det gjelder både kort med tittel og kort med tittel og bilde:

- `joined` – som over: header og body er ett kort, headeren over hele bredden.
  Alle dekk fra før valget fantes ser slik ut.
- `tab` – bodyen er et eget kort med avrundede hjørner også øverst, og headeren
  er en farget fane som står opp bak den. Fanen er like bred som tittelteksten
  pluss polstring og står aldri inn over bodyens avrundede øvre hjørner: med
  bodybredde B og hjørneradius r er margen mot hver kortkant minst r og
  fanen høyst B − 2r bred. Venstrejustert begynner fanen der bodyens venstre
  hjørnebue møter den rette overkanten (bodyens venstre kant + r),
  høyrejustert tilsvarende til høyre, midtstilt er den sentrert innenfor de
  samme grensene. Fanen løper én radius ned bak bodyen så dens egne nedre
  hjørner aldri vises; den delen ligger helt bak bodyens rette overkant.
- `floating` – headeren er et eget kort, like bredt som teksten og høyst like
  bredt som bodyen, ett globalt gap over bodykortet.

En header smalere enn kortet står der tittelen er justert. Valget flytter to
tall i `ThemeMetrics`: hvor langt ned bodyen begynner (`cardBodyOffset`,
headeren pluss gapet når den svever) og hvor mye av bredden headeren aldri kan
ta (`cardTitleInset`, 2r for en fane). Renderer, estimator og bildebrief leser de samme
tallene. Minstemålet for et kort (`contentSize.ts`) avhenger bevisst *ikke*
av utseendet, så et bytte kan aldri gjøre en sone ulovlig liten. Tekst et
bytte gir for lite plass tegnes forminsket, akkurat som i en sone en person
har dratt liten (§ «Forminsket visning»): en person som endrer noe i
temaflaten får det alltid (`HUMAN_EDIT`), mens agentens `set_theme`
måler dekket og avviser.

**Skygger** kan slås av for hele dekket (`boxShadows`) og justeres
(`boxShadow`, § 15.6 C). Det gjelder alle `box-shadow`-er på slidene – kort,
bilder, inndelingspiller, miniapp-rammer og deres `--slaids-shadow` – og leses
ett sted (`cardShadow` i `metrics.ts`). Tekstskygger for lesbarhet er ikke
berørt. En skygge er maling, så valget måles aldri.

### 13.4 Bilde

Et bilde som fyller en sone er et kort fylt til randen med bilde:

- avrundede hjørner og box shadow, som ethvert annet kort — et bilde skal stå
  blant kortene rundt seg, ikke lese som et hull skåret i sliden;
- ingen padding og ingen letterboxing: bildet dekker sonen helt ut til kantene;
- **beskjæres** når filens format ikke er sonens. Er bildets bredde:høyde
  større enn sonens, strekkes det til å fylle høyden og det som går utenfor på
  sidene skjules; er den mindre, gjelder det motsatte.

Beskjæringen sletter ingenting. `focus` er to tall mellom 0 og 1 — hvor i filen
vinduet står, `0.5` er midtstilt — så utsnittet er et *vindu inn i filen* og kan
flyttes når som helst. `object-fit: cover` og `object-position` gjør regnestykket;
`EditableImagePanel` utleder nøyaktig det samme for å tegne den skjulte delen på
riktig sted.

I editoren er utsnittet under pekeren: hover over et beskåret bilde viser de
skjulte delene utenfor rammen med redusert opasitet, markøren er en åpen hånd, og
et dra flytter filen bak vinduet. Midten har en magnet (`IMAGE_FOCUS_SNAP_PX`),
fordi midtstilt er utsnittet et bilde begynner i og det eneste som er umulig å
finne tilbake til for hånd. Hele draget er én kommando, så én Ctrl+Z setter
utsnittet tilbake.

Fordi et bilde alltid er beskåret til rammen sin, kan det aldri flyte over.
Det eneste fit-guarden har en mening om her er **bildeteksten**.

Et bilde kan også settes inn *inne i* en tekst, og de to veiene møtes i
opplastingsdialogen: «Fyll sonen» eller «I tekstfeltet». Om det siste er mulig,
avgjøres av feltets eget skjema (`acceptsInlineImage`), ikke av hvilken felttype
markøren står i. Bare `bodyExtensions` registrerer `slaidsImage`; en slide-tittel,
en seksjonslinje og en bildetekst er én linje tekst, og `titleExtensions` lar noden
være ute i stedet for å skjule en knapp. Å spørre editoren i stedet for å liste
felttyper er det som holder skjemaet og dialogen sammen: en liste svarer riktig i
dag, må vedlikeholdes for hånd den dagen en femte felttype dukker opp, og første
tegn på at ingen gjorde det er at `insertSlaidsImage` ikke finnes — kastet *etter*
at filen alt er lagret i presentasjonen.

### 13.5 Bildetekst

En valgfri tekst over bildet, i en beholder som

- alltid er horisontalt midtstilt;
- har valgfri bakgrunnsfarge med 30 % opasitet og 3px backdrop-blur. Fargen er
  `null` til noen velger en, og leser da seksjonens aksentfarge — samme arv som en
  overskrift og et titteldpanel. Teksten er hvit med skygge uansett: 30 % av en
  farge over et ukjent fotografi er ingen bakgrunn å regne kontrast mot;
- henger fra taket øverst (nedre hjørner avrundet), står på gulvet nederst
  (øvre hjørner avrundet), og er avrundet hele veien rundt i midten;
- vokser i bredden til den nærmer seg sonens vegger — det er alltid litt luft på
  sidene — og bryter så til en ny linje. En toppjustert bildetekst vokser nedover,
  en bunnjustert oppover, en midtstilt begge veier. Det går an å skrive helt til
  det ikke er plass til mer, og da avviser fit-guarden.

**Det finnes ikke en tom bildetekst.** En ny tar markøren, og en som forlates tom
fjerner seg selv. Det er dét som gjør det trygt at *enhver* tom bildetekst
autofokuseres: en tom kan bare være en helt fersk.

### 13.6 Kort med tittel og bilde

Et kort med tittel (§13.3) der innholdsfeltet i sin helhet er et bilde:

- tittelpanelet er alltid øverst, og er nøyaktig det samme panelet — samme høyde,
  samme fargearv;
- bildet fyller bodyen 100 %, uten padding og uten hvit flate under seg, og
  oppfører seg ellers som §13.4 i ett og alt;
- bildeteksten kan bare stå i midten eller nederst. Øverst ligger tittelpanelet
  allerede, og en bildetekst av samme form rett under det ville lest som en
  blekere andre-header.

De to bildetypene bærer den samme `ImagePanel`, så det finnes ett utsnitt, én
bildetekst og én renderer (`ImagePanelView`) for begge.

### 13.7 Bildesonen som venter

En bildetype uten fil (`assetId: null`) er en sone som er reservert til et bilde
som lages et annet sted. Den fulle regelen står i §7.2, sammen med bildeplanen og
de genererte tekstene den gir opphav til.

---

## 14\. Farger og kontrast

Bakgrunnsfargen settes per seksjon og arves av slidene fram til neste – se §8.5.
Et dekk med én seksjon har derfor én bakgrunnsfarge, slik det alltid har hatt.

Kort kan bruke en begrenset, deterministisk palett.

Forslag fra visjonen:

- hue: `0°, 30°, …, 330°`;
- saturation: `25%`;
- lightness: `20%, 40%, 60%, 80%`;
- samt svart og hvitt.

Editorens rutenett grupperer fargene etter fargetone: hver rad har to fargetoner, hver fra mørkest til lysest (åtte ruter), og siste rad har svart, hvitt og en rute som åpner systemets fargevelger. Paletten er en måte å klikke en farge på, ikke en begrensning – enhver gyldig hex-farge kan velges.

Hvert fyll- og bakgrunnsfelt kan også inneholde en gradient – se § 14.1 og, for mesh-gradienter, § 14.2. Reglene her gjelder heldekkende farger, og er uendret.

Tekst på bakgrunn velges mellom svart og hvitt ut fra bakgrunnens lyshet (HSL-lightness) alene: under 50 % gir hvit tekst, ellers svart. Alle palettfarger på samme lyshetstrinn får derfor samme tekstfarge – 20 % og 40 % hvit, 60 % og 80 % svart. Bare hvis det gir under 3:1 i kontrast – mulig for sterkt mettede farger utenfor paletten, som ren blå – brukes den andre.

Tekstskygge kan brukes dekorativt på mørke bakgrunner, men skal ikke være forutsetningen for lesbarhet.

### Tekst med kontur

Reglene over avgjør svart eller hvit tekst så lenge en av dem når
`MIN_TEXT_CONTRAST` mot hele flaten bak teksten – det gjør de alltid for en
heldekkende farge. Når **verken svart eller hvit** når kravet (en gradient fra
lyst til mørkt, en mesh-gradient, eller en gjennomsiktig flate over en urolig
bakgrunn), tegnes teksten **hvit med tynn svart kontur og tekstskygge**
(`FillContrast.outline`, felles regel i `textChoiceForLuminance`):

- Konturen og skyggen er i em, altså proporsjonale med skriftstørrelsen der
  teksten tegnes (`OUTLINE_TEXT` i `fill.ts`: strek 0,06 em, skygge
  `0 0.04em 0.09em` i 42 % svart). Konturen tegnes bak fyllet
  (`paint-order: stroke fill`), så bare den ytre halvdelen synes og den hvite
  delen av bokstavene ikke blir smalere.
- Valget er en funksjon av fyllene og effektene alene, regnet én gang med den
  eksisterende kontrastberegningen og dens hurtiglager – aldri per
  animasjonsbilde. Farge, kontur og skygge er derfor stabile gjennom hele
  forløpet til en animert gradient.
- Konturen er ikke en garanti for lesbarhet: `sufficient` er fortsatt `false`,
  og kontrastmerket vises i redigeringsmodus som før.
- Hver flate med egen kontrastregel – siden (slidetittel, beholdere),
  kortet, korttittelen, innholdet i kort med tittel, inndelingspillene og
  aksentpillene – setter sin egen tekststil (`textLook.ts`) som CSS-variabler
  (`--slaids-text-stroke`, `--slaids-text-halo`). Den nærmeste flaten vinner,
  så tekst i en pille eller et kort aldri arver kontur eller skygge fra
  flaten rundt. Bildetekster beholder sin egen regel (§ 13.5), og
  fremdriftsindikatoren sin.
- Piller (inndelingspiller og aksentpiller) har aldri hatt den dekorative
  skyggen på hvit tekst; de får bare konturens skygge når konturen brukes.

Standardfargen for de pilleformede overskriftene i innholdet er ikke en konstant
i paletten, men **seksjonens aksentfarge** – se §8.5. En overskrift uten valgt
farge lagrer ingen farge og følger den; en overskrift som har fått en farge,
beholder den.

---

## 14.1\. Fargegradienter

Status 2.12.2026: alle fire etapper er bygget – fundamentet, gradienteditoren,
fargevelgeren med biblioteket og kontrastmerket, og agentstøtten. Gradientene
er på for alle (skjemaversjon 23); se «Innføring i etapper».

En gradient er et **likeverdig alternativ til en heldekkende farge** i hvert
brukerdefinerbare fyll- og bakgrunnsfelt i en presentasjon. Den er en utvidelse
av fargesystemet over, ikke et eget system: samme felt, samme arv, samme
`null`, samme rendringsvei og samme tekstfargeregel – med en gradientgren der
det trengs.

### Hvilke felt

Et **fyll** (`Fill` i `src/domain/fill.ts`) er enten en hex-streng – nøyaktig
det feltet alltid har inneholdt – eller et gradientobjekt. Det gjelder:

- seksjonens `accentColor` og `backgroundColor` (og dermed sidebakgrunnen og alt
  som arver aksenten);
- `untitled-card.backgroundColor`;
- `headerColor` på `titled-card` og `titled-image-card`;
- bildetekstens `color`;
- fargen på en overskriftspille i rik tekst (`color`-attributtet på `heading`);
- temamalens forsidefarger (`front`).

`null` betyr fortsatt «ikke valgt – arv», og er ikke et fyll. Appens egne
farger (grensesnittet, idékategoriene) er ikke presentasjonsfyll og berøres
ikke.

**Bakoverkompatibilitet uten migrering.** En lagret hex-farge er et gyldig fyll
og tegnes byte for byte som før (`fillCss(hex) === hex`), så ingen eksisterende
presentasjon eller temamal endrer utseende, og ingen data skrives om.

### Datamodellen

```ts
type Fill = string | Gradient

type Gradient = (
  | { type: 'linear'; angle: number }                  // 0 ≤ angle < 360
  | { type: 'radial'; center: { x: number; y: number } } // prosent av objektet
) & {
  stops: { color: string; start: number; end: number }[] // 2–64, #rrggbb
  midpoints: number[]          // ett per nabopar, 0 < m < 100
  aspectRatio: number | null   // gradientflatens bredde/høyde; null = objektets
}
```

- **Aksen** går fra 0 til 100 %. Hver farge er ensfarget i intervallet
  `start`–`end`; `start === end` er et vanlig fargepunkt.
- **Overgangen** mellom to naboer går fra den førstes `end` til den nestes
  `start`. Bredde og plassering er derfor ikke egne felt – de følger av
  intervallene og kan ikke motsi dem. Å flytte en overgang er å flytte de to
  kantene like mye; bredde 0 er en skarp fargegrense.
- **Midtpunktet** er hvor i overgangen fargene er blandet 50:50, i prosent av
  overgangen; 50 er jevn blanding. Blandingen følger kurven
  `w(t) = (1 − h)·t / ((1 − h)·t + h·(1 − t))`, som går gjennom (0, 0),
  (h, ½) og (1, 1), er glatt og stigende, og er symmetrisk under speiling:
  `1 − w(1 − t; h) = w(t; 1 − h)`. En overgang lest baklengs er altså den samme
  kurven med speilet midtpunkt. CSS' interpolasjonsmidtpunkt
  (`t^(ln 0,5 / ln h)`) er ikke symmetrisk – svart→hvit med midtpunkt 10 % er
  ca. 207/255 midt i overgangen, men den reverserte med 90 % ca. 252/255 på
  samme sted – så det brukes ikke; kurven skrives ut som mellomstopp
  (se Rendringen).
- **Én skrivemåte** (`normalizeGradient`): første farge starter i 0 og siste
  slutter i 100 (før og etter er det bare den fargen uansett), intervallene
  ligger i rekkefølge uten overlapp, en skarp overgang har midtpunkt 50, farger
  er `#rrggbb` med små bokstaver, vinkelen ligger i [0, 360), og tall lagres med
  to desimaler (proporsjoner med fire). `gradientRefusal` krever nøyaktig denne
  formen av alt som lagres.
- **Det som mangler, får en entydig standard**: farger uten posisjon fordeles
  jevnt mellom naboene som har en (0 og 100 i endene), midtpunktene er 50,
  vinkelen 180 (ovenfra og ned, som CSS), sentrum 50 % 50 %, flaten objektets.
  Bare et utelatt felt får standarden: `null` eller en verdi av feil type er
  ugyldig (unntatt `aspectRatio: null`, som betyr objektets proporsjoner), og en
  farge med `position` kan ikke samtidig ha en `start` eller `end` som sier noe
  annet. Ugyldige verdier avvises; de rettes aldri stilltiende.
- **Grenser mot misbruk**, ikke designregler: 2–64 farger, proporsjoner
  0,01–100.
- **Fargeinterpolasjonen er sRGB** – i rendringen og i kontrastberegningen –
  så de bygger på samme forutsetning. Den lagres ikke; en senere metode blir et
  nytt, valgfritt felt.

Gradienter lagres aldri som bilder eller som CSS-strenger, og et API skal aldri
måtte sende CSS for å beskrive en.

Redigering som rene funksjoner, felles for editoren og agentene:
`reverseGradient` speiler farger, intervaller og midtpunkter, og fordi
blandingskurven er symmetrisk, har den reverserte gradienten i hvert punkt `p`
nøyaktig fargen originalen har i `100 − p`. `distributeGradientStops` fordeler
fargene jevnt og beholder intervallenes bredde (fyller de aksen nøyaktig, blir
overgangene skarpe; er de til sammen bredere, blir de punkter). Den regner i
hele enheter av den lagrede presisjonen, så avrunding i flyttall aldri kan gjøre
intervaller som akkurat fyller aksen, for brede.

### Geometrien

`gradientPositionAt` er den fullstendige definisjonen av hvor på aksen et punkt
i objektet ligger.

- **Gradientflaten** har proporsjonene `aspectRatio` – objektets egne (`null`),
  kvadratisk (`1`) eller egendefinerte – og skaleres proporsjonalt til den
  dekker hele objektet, som `object-fit: cover`. Overskuddet beskjæres; flaten
  strekkes aldri.
- **Lineær**: gradientlinjen følger CSS-konvensjonen på flaten (0° opp, 90° mot
  høyre, gjennom midten, så lang at hjørnene får 0 og 100 %). Flaten er
  sentrert over objektet.
- **Radiær**: ellipsen har alltid flatens proporsjoner (kvadratisk flate gir en
  sirkel, også med flyttet sentrum – CSS' `farthest-corner` ville endret
  proporsjonene). Den er akkurat stor nok til at 100 % når det hjørnet av
  flaten som ligger lengst fra sentrum, målt i flatens egne andeler
  (`radialExtent`). Sentrum angis i prosent av **objektets synlige flate**, og
  flaten legges slik at sentrum står på samme relative sted i flaten som i
  objektet.

  *Avvik fra oppdraget, begrunnet:* oppdraget sier at flaten skal være
  sentrert over objektet. For en radiær gradient med flyttet sentrum og egne
  proporsjoner er den i stedet forskjøvet så langt sentrum er flyttet (med
  sentrum i 50 % 50 % er den sentrert). Grunnen er at et fyll må kunne tegnes
  uten å kjenne objektets størrelse: piller, bildetekster og overskrifter er så
  store som teksten sin, og serverens PDF og forhåndsvisninger er statisk HTML
  uten skript. Omregningen mellom objektets og flatens koordinater er da ren
  CSS (`background-position`). Resultatet har det som betyr noe for brukeren:
  sentrum der det ble satt, riktige proporsjoner, dekket objekt.
- **Hvert objekt tegner fyllet i sine egne mål.** En arvet gradient er ikke én
  flate på tvers av objektene, og en endring av objektets størrelse krever
  ingenting.
- Fyllet følger objektets avrundede hjørner og øvrige beskjæring, og påvirker
  aldri sonegeometri, tekstombryting eller innholdstilpasning.

### Rendringen: én vei

`fillCss(fill, { opacity })` gir verdien til CSS-egenskapen `background`, også
når den sendes gjennom en egendefinert egenskap (`--slaids-heading-pill`) og
leses med `background: var(...)`. Hver flate – editoren, presentasjonsmodus,
miniatyrene, temaforhåndsvisningene, delte presentasjoner, agentenes
forhåndsvisninger og begge PDF-eksportene – tegner fyll herfra.

- **Objektets proporsjoner**: en ekte CSS-gradient (`linear-gradient`,
  `radial-gradient` med prosentradier), med intervaller som doble posisjoner.
- **Egne proporsjoner**: et SVG-bilde med flatens proporsjoner (`viewBox`, uten
  egen størrelse) og `background-size: cover`. En CSS-gradient har ingen egne
  proporsjoner og kan ikke dekke på denne måten. Bildet tegnes som lag, ett per
  overgang, hver med en gradient som bare spenner over sin egen overgang
  (lineær: et bånd langs aksen fra overgangen og utover; radiær: en ellipse med
  `fr` og `r` i overgangens kanter, fra den ytterste og innover). Nettleseren
  (Skia) slår sammen stopp som ligger nærmere enn 1/4096 av gradientens lengde
  til en skarp kant, og en flate med proporsjoner ned til 0,01 kan være hundre
  ganger større enn objektet; med én gradient over hele aksen ville en smal,
  synlig overgang blitt en kant. Tall i SVG-en skrives med åtte desimaler.
  Gjennomsiktighet gjelder lagene samlet (`opacity` på gruppen).
- **Et forskjøvet midtpunkt** tegnes i begge som mellomstopp langs
  blandingskurven, med både like fargesteg og like posisjonssteg (`drawnStops`
  i `fill.ts`, felles for CSS og SVG). Verken CSS eller SVG kan tegne kurven
  selv, så CSS, SVG, PDF og kontrastberegningen bygger på den samme formelen.
- **Halvgjennomsiktig fyll** (bildetekster, `CAPTION_TINT_OPACITY`): fyllet
  tegnes heldekkende i et eget lag i bildeteksten, og laget får dekkevnen –
  for en farge og en gradient det samme som å blande dekkevnen inn i fyllet,
  og en mesh-gradient (§ 14.2) bruker da det samme bildet som overskriftene.
  Bildetekstens øvrige egenskaper (uskarphet, hvit tekst over foto) er
  uendret.
- Den arvede aksenten deles ut som `--slaids-heading-pill` (fyllet) og
  `--slaids-heading-pill-text` (tekstfargen), satt sammen i `pillTokenStyle` –
  også der en korttittel overstyrer den for sin egen bildetekst. En
  bildetekst uten egen farge leser den samme `--slaids-heading-pill`.
- **Rastereksporten** gir `html-to-image` bare en grunnfarge
  (`fillBaseColor`); gradienten tegnes av siden selv, så det blir verken
  dobbelt fyll eller tapt gradient. Serverens frosted-glass-utflating
  (`flattenBackdropFilters`) beholder en bildeteksts gradientlag.
- **Serverens PDF** skriver begge varianter som vektorer (PDF-skyggelegging),
  ikke bilder; teksten forblir søkbar. Kontrollert i `pdfParity.test.ts` med et
  testdekk som har gradienter i hvert fyllfelt.
- `gradientRender.test.ts` tegner mange gradienter i mange boksformer i
  Chromium og krever at hver prøvepiksel har fargen domenet sier.

**Miniapper** får variablene sine (`--slaids-background`, `--slaids-accent` …)
som farger, fordi de er publisert som farger og brukes som det. En seksjon med
gradient gir appen én representativ farge – snittet langs aksen
(`fillBaseColor`) – og teksten velges mot den fargen appen faktisk tegner.
*Avvik:* appens egen bakgrunn er da ensfarget. Å gi appene gradienten krever en
ny versjon av den publiserte kontrakten (§ 8.7) og vurderes for seg.

### Tekstfarge og kontrast

- **Heldekkende farger: uendret** (`bestTextColor`).
- **Gradienter**: laveste og høyeste luminans i hele gradienten regnes ut,
  interpolerte farger medregnet (`gradientLuminanceRange`). Høyeste ligger i en
  av fargene; laveste kan ligge inne i en overgang (rødt og grønt blandet i sRGB
  er mørkere enn begge) og finnes deterministisk med jevne prøver og gyllent
  snitt. Midtpunktet endrer ikke spennet – det flytter bare hvor blandingene
  havner – og en skarp overgang tegner ingen blandinger. Svart eller hvit velges
  etter **høyest laveste kontrast** (`gradientTextChoice`). En gradient med bare
  én farge følger regelen for heldekkende farger.
- Kontrasten vurderes konservativt mot hele aksen, også deler som er beskåret
  bort på et gitt objekt.
- Når ingen av dem når `MIN_TEXT_CONTRAST`, sier `fillContrast` det
  (`sufficient: false`). Editoren skal markere det diskret i redigeringsmodus,
  med en forklaring om at deler av teksten kan bli vanskelige å lese (etappe
  3). Det blokkerer aldri redigering eller presentasjon, endrer aldri
  gradienten, legger aldri en bakgrunn bak teksten og vises aldri i
  presentasjonsmodus eller PDF.
- Tekstskygge (`fillTextShadow`) og skillelinjefarge (`fillDividerColor`)
  utledes av den valgte tekstfargen, slik de alltid har gjort.

### Arv og overstyring

Arveprinsippene i § 8.5 og § 14 er uendret: en seksjons aksent og bakgrunn kan
være gradienter og arves av sidene fram til neste seksjon; det som i dag arver
aksenten (overskriftspiller, korttitler, bildetekster), arver en gradient på
samme måte, og en bildetekst i et kort med tittel arver korttittelens fyll. Et
objekt kan overstyre med en farge eller en gradient, og «Standard» fjerner
overstyringen (`null`).

### Validering og kommandoer

`fillSchema` er skjemaet for et fyll; `normalizeFill` er den ene kontrollen for
mennesker, kommandoer og agent-API (hex normaliseres som før, gradienter via
`normalizeGradient`). Fargekommandoene (`setSectionAccentColor`,
`setSectionBackgroundColor`, `setCardColor`, `setImageCaption`, `addSection`)
tar et `Fill`.

### Editoren

Én kontrollert komponent, `GradientEditor` (`src/ui/components/gradient/`),
brukes overalt der en gradient redigeres. Den får en gradient (`value`) og
objektets proporsjoner, og melder fra med `onChange` **én gang per fullført
endring** – et helt drag, et lagret tall eller et knappetrykk – så vertens
angrehistorikk får ett steg for hvert. Underveis i et drag melder den et utkast
med `onPreview` (og `null` når draget er over), så verten kan vise endringen på
lerretet uten å lagre den. Escape eller en avbrutt peker legger draget tilbake.

Alle endringer er rene funksjoner i `src/domain/gradientEdit.ts` og går gjennom
`normalizeGradient`, så editoren kan aldri lage en gradient som skjemaet
avviser; en endring som ikke lar seg gjøre, gir den opprinnelige gradienten
tilbake, og en endring som ikke endrer noe, er ikke et angresteg. Et drag
regnes alltid ut fra gradienten slik den var da draget begynte, ikke trinn for
trinn. Et tall som er skrevet og ikke lagret, lagres på det det ble skrevet
for i det et drag eller et nytt valg begynner, og draget regner fra det; et
tall følger aldri med til en annen farge eller overgang. Endres verdien
utenfra mens et drag pågår (angre, gjør om), avbrytes draget, så det aldri
legger en eldre gradient over en nyere.

- **Stripen** har tre spor. Øverst overgangene: et felt for hele overgangen,
  og under det de to kantene og midtpunktet (en rombe), som kan dras hver for
  seg – feltet ligger for seg, så også en skarp eller svært smal overgang kan
  flyttes som en helhet. I midten gradienten selv; dobbeltklikk legger til en
  farge der. Nederst fargene: et håndtak per farge, som flytter fargen med
  hele intervallet sitt. Første farges håndtak står ved slutten av
  intervallet, siste farges ved starten, de andre midt i.
- **Håndtak oppå hverandre** (to farger på samme sted, smale overganger tett i
  tett): det valgte ligger alltid øverst, så et drag tar det, og et nytt trykk
  uten å dra på samme sted velger det neste som ligger der. Panelet har i
  tillegg «forrige» og «neste».
- **Tallfelt** for valgt farge (fra, til) og valgt overgang (fra, til,
  midtpunkt), vinkel, sentrum og egne proporsjoner. Feltene tar desimalkomma,
  lagrer ved Enter eller når fokus går, og piltastene endrer ett trinn; Escape
  forkaster det som er skrevet (og lukker ikke dialogen rundt). En kant som
  skrives forbi den andre kanten, stopper der, akkurat som når den dras – den
  andre kanten ligger fast.
- **Knapper**: legg til (midt i den bredeste overgangen, eller midt i det
  bredeste intervallet når alle overgangene er skarpe), fjern (minst to farger blir igjen, og naboene møtes med
  midtpunkt 50), flytt fram og bak (bytter bare fargene, posisjonene står),
  fordel jevnt og reverser. En ny farge i en overgang får den blandede fargen
  og midtpunkter som bevarer kurven. Den legges der den kan lagres (med to
  desimaler); har overgangen ikke et slikt punkt inni seg, deles fargens
  intervall ved kanten i stedet. Er midtpunktet så skjevt at kurven ikke kan
  deles uten å endres, legges ingen farge til, og editoren sier hvorfor.
- **Type** byttes uten å miste vinkel eller sentrum: editoren husker begge.
  **Vinkelen** settes med tall, med et lite hjul eller ved å dra i
  forhåndsvisningen (Shift låser til 15 grader). **Sentrum** dras i
  forhåndsvisningen, settes med tall eller sentreres med «Sentrer».
  **Proporsjoner**: objektets egne, kvadrat eller egne tall.
- **Forhåndsvisningen** er objektets proporsjoner og tegnes med `fillCss`, den
  samme rendringen som presentasjonen.
- **Tastatur**: hvert håndtak er en `slider`. Piltastene flytter 1, med Shift
  10, med Alt 0,1; Delete fjerner en farge.
- **Berøring**: alt bruker pekerhendelser med `touch-action: none` på
  håndtakene, og på en grov peker blir håndtakene større.
- Enkeltfargene velges med dagens palett (`ColorSwatchGrid`), som også har
  systemets fargevelger.

Endres verdien fordi noen har bedt om angre eller gjør om, avbrytes et drag
straks – også før steget er gjort, mens editoren viser siden det gjelder
(`historyRequests` i editorens lager, gitt til editoren som `interruptions`).

### Fargevelgeren

`FillPicker` (`src/ui/components/fill/`) er velgeren for hvert fyll: i
egenskapspanelet (kort, korttittel, bildetekst, inndelingens aksent og
bakgrunn), i temaeditoren (forsidens farger, gjennom `FillPickerButton`) og i
tekstverktøylinjen (overskriftens aksent). Den har tre valg:

- **Standard** (bare der fyllet kan arve): fjerner det valgte fyllet (`null`), og
  viser hva det arver – en farge eller en gradient.
- **Ensfarget**: paletten og systemets fargevelger, akkurat som før. Den som
  bare vil ha en farge, møter aldri gradientinnstillingene.
- **Gradient**: biblioteket som fargeprøver, «Ny gradient» (fra fargen som er
  i bruk, et hakk mørkere eller lysere bort fra tekstfargen, så kontrasten
  holder) og «Rediger …», som åpner den felles editoren i en dialog. Hver
  ferdige endring i dialogen er ett angresteg i presentasjonen.

Valget som vises, følger fyllet som er i bruk; et valg av fane som ikke er
brukt ennå, gjelder til fyllet endres – av et valg, et angre eller
kontekstmenyen. Velgeren hører til ett mål (`target`: én inndelings bakgrunn,
ett korts bakgrunn eller én korttittel – også når kortet bytter type –, én
overskrift i ett felt): for et annet mål begynner den på nytt, så verken
fanen, en åpen editor eller hvilken gradient i biblioteket fyllet kom fra,
følger med.

**Opphavet** – den egne gradienten «Lagre i «navn»» lagrer tilbake i – er bare
det velgeren selv har bekreftet: et valg fra biblioteket eller en lagring i det
(`fillOrigin.ts`). Lik verdi er ikke bevis: B fra kontekstmenyen, snudd til det
samme som A, og to gradienter med samme definisjon, har ikke hverandres
opphav. Velgeren følger derfor fyllobjektene i dokumentet, ikke verdiene: en
endring i editoren fører opphavet videre bare når den endrer et fyll som kom
fra det, og et angre eller gjør om kjennes igjen fordi det legger tilbake
nettopp det fyllobjektet som var der. Alt annet – kontekstmenyen, en annen
velger, et nytt objekt med lik verdi – gjør at fyllet ikke har opphavet, og da
tilbys ingen overskriving. Et valg av det fyllet som alt gjelder, endrer ingenting
og gir intet angresteg. En lagring som svarer etter at dialogen er lukket, eller
etter at fyllet er endret eller valgt på nytt (også til lik verdi), blir ikke
opphav. Er gradientene ikke slått på, er velgeren bare paletten, uendret.

**Under et drag** i editoren vises utkastet på lerretet uten å lagres: et fyll
i presentasjonen gjennom `showPreview` i editorlageret (scenen, filmstripens
miniatyrer og temaeditorens forhåndsvisning tegner det; inspektørene, menyene
og alt som endrer, ser det lagrede), en overskrift som et dekor på overskriften
i tekstfeltet. Escape, angre eller en lukket dialog tar utkastet bort.

Editoren har **proporsjonene** til det som fylles, målt når den åpnes
(`measuredAspect`): sonen, korttittelen, bildeteksten og overskriften markøren
står i. En inndelings aksent farger mest av alt inndelingens tittelpille, så
det er den som måles – på scenen når inndelingen vises der, ellers i
filmstripen; i temaeditoren forsidens pille i filmstripen, siden scenen kan vise
en annen side. Overskrifter og kortheadere senere i inndelingen arver aksenten,
men pillen er den som representerer den. Er objektet ikke på skjermen, brukes
en vanlig pilles proporsjoner (5:1).

**En overskrift** får fargen gjennom tekstfeltet, men et fargevalg er ikke
skriving: hvert valg og hver ferdige endring i editoren er sitt eget angresteg
(`separateNextChange`), aldri slått sammen med teksten før eller etter.
Velgeren i verktøylinjen gjelder overskriften markøren står i – den første når
utvalget går over flere – og bare den, både utkastet og det som lagres
(`setHeadingFillAt`). Kontekstmenyen gjelder utvalget, som andre tekstvalg der.

**Kontekstmenyene** har den samme paletten og, når gradientene er på,
biblioteket som fargeprøver etter fargene: de brytes over flere rader i
palettens bredde og ruller når de er mange, så menyen aldri blir bredere eller
høyere av dem. En undermeny som ikke får plass ved siden av menyen den kom fra
(en smal skjerm), flyttes sidelengs inn i vinduet. En gradient redigeres i
panelet.

### Biblioteket

- **Innebygd** (`BUILT_IN_GRADIENTS` i `src/domain/gradientLibrary.ts`): Hav,
  Skifer, Skog, Sand, Nordlys, Skumring, Is, Grafitt og Lavendel – nøkterne,
  med nok kontrast mot svart eller hvit tekst over hele flaten (testet).
- **Personlig**: hver bruker lagrer egne gradienter med navn
  (`GradientLibraryRepository`): i nettleseren i tabellen `gradients`
  (IndexedDB), med konto i `public.slaids_gradients` med samme tilgangsregel som
  temamalene – bare eieren, og bare en aktiv bruker, kan se, lagre, endre og
  slette (RLS). Å lagre en ny er en ren innsetting (en id som finnes, også hos
  en annen eier, avvises), å endre er en oppdatering av bare feltene som
  endres, avgrenset til eieren også uten radregler (servernøkkel), og oppretter
  aldri. I editoren (`state/gradientLibrary.ts`) hører listen til den
  innloggede brukeren: den tømmes ved hvert brukerbytte, og svar som er på vei
  for den forrige, kastes. Hvert kall til lageret har med seg brukeren det ble
  bestilt for (`null` bare uten konto: Supabase-lageret avviser et kall uten
  eier, også med servernøkkel), og Supabase-lageret avviser det uten å sende
  noe hvis innloggingen i mellomtiden er en annen – også før appen har fått beskjed om
  byttet – og avgrenser spørringen til nettopp den brukeren. Endringer av én
  gradient sendes én om gangen, i rekkefølge, og en slettet gradient endres
  ikke mer, så et sent svar aldri gjenoppretter eller overskriver noe. Feiler
  en sletting, kommer gradienten tilbake i den nyeste utgaven lageret har
  bekreftet. I editoren: «Lagre i biblioteket …» i gradientdialogen, «Lagre
  i «navn»» når en egen gradient er valgt og endret, og «Ordne …» for nytt navn
  og sletting (feltet viser og sammenligner med det siste navnet som er sendt
  til lageret har svart, så et navn skrevet tilbake før svaret kommer, sendes
  også). En ny gradient fra en eksisterende er å velge den, endre den og
  lagre den som ny.
- **Et valg kopierer** definisjonen inn i presentasjonen. Ingen presentasjon
  peker på biblioteket, så en gradient som senere endres eller slettes der,
  endrer ingenting som alt er laget.

### Kontrastmerket

Når et fyll på sliden er en gradient som verken svart eller hvit tekst når
`MIN_TEXT_CONTRAST` mot (`fillWarnings`: bakgrunnen, aksenten på en
inndeling, kort, korttitler, overskriftspiller og bildetekster, med fargen som
faktisk tegnes, egen eller arvet), viser scenen et lite merke, «Lav kontrast»,
i hjørnet. Bildeteksten tegnes som før – hvit tekst med skygge over bildet,
bak en halvgjennomsiktig utgave av fyllet – og vurderes med den samme regelen,
men forklaringen sier hva det betyr der: hvit tekst kan bli vanskelig å lese
der gradienten er lys, særlig over et lyst bilde. Et trykk
forklarer at deler av teksten kan bli vanskelige å lese, og hva det gjelder.
Gradientdialogen og velgeren viser den samme forklaringen for fyllet som
velges. Merket er bare i redigeringen – aldri i presentasjonsmodus, en delt
visning eller PDF – og stopper, endrer eller legger aldri noe bak teksten.

### Innføring i etapper

Etappene var en arbeidsdeling, ikke en tillatelse til å vise uferdige
gradienter i produksjon. Fram til etappe 4 sto en sperre i `fill.ts` av, så
verken lagrede dokumenter, temamaler, utklipp eller kommandoene slapp inn en
gradient, og gradientene kunne bare prøves i en fane med lokal lagring. Etappe
4 tok bort sperren og prøven og økte skjemaversjonen til 23
(`migrate22to23`, som ikke endrer noe), slik at en eldre fane som åpner et
dokument med gradient, sier fra i stedet for å feile.

Fargen på en overskrift i rik tekst er fortsatt strengere enn de andre
attributtene: skjemaet for en tekstnode godtar en farge, en gyldig gradient
eller ingen (`headingColorSchema`), så et dokument, en import eller et utklipp
med noe annet der avvises. Gradientbiblioteket trenger databasetabellen fra
migrasjonen `20261202120000_slaids_gradients.sql` i Supabase.

**Agentene** (etappe 4) bruker de samme reglene som editoren. Hvert fargefelt i
REST og MCP – `create_presentation`, `add_section`, `set_section_colors`,
`set_zone_card`, `set_image_caption` og aksentpillen i tekstformatet
(`agent/text.ts`) – tar en hex-farge som før eller en gradient, beskrevet av ett
felles skjema (`agentFillSchema` i `src/agent/fill.ts`). En løs gradient – bare
farger, uten posisjoner – blir den ene lagrede formen i `normalizeFill`, og en
ugyldig avvises med domenets forklaring før noe lagres. Det en agent leser
(også forsidens farger i en temamal), kan sendes tilbake som det er.
`list_gradients`, `save_gradient`, `update_gradient` og `delete_gradient` gir
agenten biblioteket: de innebygde og brukerens egne, private gradienter. Et valg
derfra er en kopi, som i editoren. `GRADIENT_RULE` i agentinstruksjonene sier at
gradienter brukes nøkternt og med samme betydning som en farge.

1. **Fundament** (bygget): denne spesifikasjonen, datamodell og validering,
   geometri, felles rendring på alle flater, kontrast, arv, tester.
2. **Gradienteditor** (bygget): felles editor med gradientstripe, flyttbare farger,
   intervallkanter, midtpunkter og hele overganger; numeriske felt; legg til,
   fjern, ordne, fordel jevnt, reverser; type, vinkel (tall og visuell
   kontroll), sentrum (tall, dra i forhåndsvisningen, «Sentrer»), proporsjoner;
   kontinuerlig forhåndsvisning i objektets proporsjoner; én draoperasjon er
   én angrebar endring; mobil og berøring. Enkeltfargene velges med dagens
   palett og systemets fargevelger.
3. **Full integrasjon** (bygget): fargevelgeren får «Standard / Ensfarget / Gradient»
   uten at den som bare vil ha en farge, møter gradientinnstillingene; alle
   fargeprøver (også den arvede) viser gradienter; temaeditoren,
   egenskapspanelet, tekstverktøylinjen og kontekstmenyene bruker de samme
   komponentene; kontrastmerket i editoren; innebygd bibliotek (nøkterne
   gradienter som Hav, Skifer, Skog, Sand, Nordlys, Skumring, Is, Grafitt,
   Lavendel) og personlig bibliotek per bruker med samme tilgangskontroll som
   temamalene. Et valg fra biblioteket kopierer definisjonen inn i
   presentasjonen.
4. **Agentstøtte og sluttkontroll** (bygget): Agent Core, REST og MCP leser og skriver
   fulle gradientdefinisjoner (seksjoner, overstyringer, temamaler, biblioteket)
   med samme `normalizeFill`; eksisterende hex-kall virker som før; det
   agentvennlige tekstformatet (`agent/text.ts`) får gradientene med;
   verktøybeskrivelser og agentinstruksjoner oppdateres; bryteren slås på og
   skjemaversjonen økes; visuell kontroll av alle flater og begge PDF-eksporter.

## 14.2\. Mesh-gradienter

Status 3.12.2026: alle fire etapper er bygget – fundamentet (PR #188),
editoren og biblioteket (PR #189), animasjonen (PR #192) og agentstøtten med
påslaget (etappe 4). Mesh-gradientene er på for alle (skjemaversjon 24); se
«Innføring».

En mesh-gradient er en **tredje gradienttype** ved siden av lineær og radiær
(§ 14.1), ikke et eget system: samme felt, samme arv og overstyring, samme
`null`, samme `fillCss`, samme tekstfargeregel, samme bibliotek og samme
agentskjema – med en mesh-gren der det trengs. Den bygger på den godkjente,
frittstående prototypen (`prototypes/mesh-gradient/`, PR #186), som beskriver
matematikken, fargehåndteringen, animasjonsmodellen og de geometriske
sikkerhetsmekanismene i sin `README.md`. Den beskrivelsen gjelder uendret;
her står bare det integrasjonen legger til.

### Én motor

Prototypens motor flyttes uendret til `src/domain/mesh/` (ren TypeScript,
ingen DOM): modell, OKLCH/OKLab og fargeromskartlegging, Bézier-flater og
gyldighetskontroll, fargen i et punkt, støy og animasjon, redigering,
JSON-lesing, programvaretegner, PDF-tensorflater og forhåndsinnstillingene.
WebGL-tegneren flyttes til `src/ui/mesh/` (nettleser, men uavhengig av
React). Prototypen beholdes som utviklings- og testverktøy og importerer begge
derfra; den har ingen egen kopi. Prototypens motortester flyttes med.
Matematikken og animasjonsmodellen endres ikke uten et konkret, dokumentert
behov.

### Datamodellen

```ts
type Fill = string | Gradient | MeshFill        // Gradient = lineær | radiær (§ 14.1)

interface MeshFill {
  type: 'mesh'
  mesh: MeshGradient              // prototypens rutenett: rows, cols, nodes, interpolation
  animation: AnimationSettings | null   // null = statisk; ellers prototypens regler
  aspectRatio: number | null      // som § 14.1: null = objektets, 1 = kvadratisk
}
```

- **Knutepunktene** har posisjon (0–1 på flaten), farge i OKLCH
  (`{ l, c, h }`) og Bézier-håndtak (`null` = automatisk). Statisk og animert
  er samme modell; animasjonen er et valgfritt felt.
- **Grenser** som i prototypen: statisk 2 × 2 til 6 × 6, animert 2 × 2 til
  3 × 3 knutepunkter. Proporsjonene har grensene fra § 14.1.
- **Én skrivemåte** (`normalizeMeshFill`): tone i [0, 360), kantpunkter på
  kanten, tall med høyst seks desimaler, manglende valgfrie felt med
  prototypens standardverdier. `meshFillRefusal` krever nøyaktig denne formen
  og gyldig geometri (`isMeshValid`) av alt som lagres; ugyldige verdier
  avvises med en forståelig melding, de rettes aldri stilltiende. Den samme
  kontrollen brukes av skjemaet, kommandoene, biblioteket, importen og
  agentene.
- **Prototypens JSON** (`format: "slaids-mesh-gradient"`, versjon 1) kan
  importeres: `mesh` og `animation` blir et `MeshFill` med objektets
  proporsjoner. Eksport gir det samme formatet, så definisjoner kan gå begge
  veier.
- Lagres som strukturerte data – aldri som bilde, CSS-streng eller video.
  Avspillingstid er flyktig og lagres aldri.

Koden som antok at et gradientobjekt har fargestopp (editoren, biblioteket,
fargevelgeren, kontrasten, agentene), skiller på `type`: `isGradientFill`
gjelder alle tre typene, `isStopGradient` lineær og radiær, `isMeshFill` mesh.

### Rendringen: fortsatt én vei

`fillCss(meshFill)` gir et ferdig tegnet **stillbilde** av gradienten som
`background` – for en animert gradient bildet i t = 0. Alle flater
(editoren, presentasjonsmodus, miniatyrer, temaforhåndsvisninger, delte
presentasjoner, agentenes forhåndsvisninger og begge PDF-eksportene) får det
derfra, så de kan ikke gli fra hverandre. Animasjonen (etappe 3) legges oppå
dette stillbildet bare der den faktisk spilles.

- **Bildet** tegnes av `meshRaster` (`src/domain/mesh/raster.ts`): i
  nettleseren med **én delt WebGL 2-kontekst** for hele appen, ellers (server,
  tester, nettlesere uten WebGL 2, eller hvis WebGL feiler) med
  programvaretegneren. Begge tegner det samme trekantnettet med den samme
  fargeformelen og dithering. Bildet er alltid sRGB, så skjerm og eksport
  stemmer (*avvik fra prototypen*, som tegner i Display P3 når skjermen kan).
- **Én gang per definisjon**: bildet hurtiglagres med definisjonen som nøkkel,
  så like fyll – den arvede bakgrunnen på alle sidene i en inndeling, alle
  miniatyrene – deler ett bilde. Hurtiglageret er begrenset i antall og
  byte; i nettleseren er bildet en `blob:`-adresse, på serveren en
  `data:`-adresse (statisk HTML uten skript). PDF-eksporten på serveren gir
  i stedet hvert bilde én kort adresse og sender det som egen fil, som
  bildene ellers, så et arvet fyll ikke skrives inn på nytt på hver side.
- **En utlevert adresse virker så lenge den vises**: et bilde som faller ut
  av hurtiglageret, legges til side og frigis først når ingen flate i
  dokumentet viser det lenger (sjekket etter at siden er tegnet, og igjen
  med jevne mellomrom så lenge noe er lagt til side). Ber noen om
  det igjen, får de samme adresse. Minnet er dermed hurtiglagerets grenser
  pluss det som faktisk vises.
- **Oppløsning**: lengste side 1024 px med WebGL og på serveren, 512 px med
  programvaretegneren i nettleseren. En mesh-gradient er glatt; skalert opp
  til skjermen er avviket fra en tegning i full oppløsning målt til i snitt
  under 0,2 av 255 nivåer (enkelte punkter med kraftig fargeromskartlegging
  opp mot noen få nivåer).
- **Proporsjoner** som § 14.1: objektets (`null`) tegnes som et kvadratisk
  bilde strukket til objektet (`background-size: 100% 100%`) – posisjonene er
  normaliserte, så det er nøyaktig regelen –, faste proporsjoner som et bilde
  med de proporsjonene og `cover`, sentrert, overskuddet beskjæres.
- **Gjennomsiktighet**: en bildetekst tegner fyllet heldekkende i et eget lag
  som gjøres halvgjennomsiktig (som fremdriftslinjens spor), så den bruker
  det samme bildet som overskriftene i stedet for en blekere kopi. Avrundede
  hjørner og beskjæring følger av at det er en vanlig CSS-bakgrunn. Fyllet
  påvirker aldri sonegeometri, tekstflyt eller innholdstilpasning.
- **Feil i tegningen** gir fyllets representative farge i stedet, aldri en
  tom side.
- **PDF med søkbar tekst** får fyllet som et høyoppløselig bilde; teksten og
  de andre vektorene forblir vektorer. Bildebudsjettet teller hvert bilde
  dokumentet selv viser (to fyll som gir samme bilde, ett); et bilde som bare
  står i en CSS-variabel (aksenten), telles ikke før nettleseren har vist at
  det brukes. Rekkefølgen er de billige kontrollene først (sider og filene
  dekket oppgir), så plassen i nettleseren (`gate.ts`), så – bare når dekket
  har en mesh-gradient – en prøvegjennomgang som ikke tegner, før filene
  leses, og til slutt dokumentet. Nettleseren dekoder og teller
  bakgrunnsbildene den faktisk viser, før utskrift. Den lokale rastereksporten
  dekoder også bakgrunnsbildene før hver side fotograferes, og stopper med
  en forklaring hvis ett ikke kan vises. Rastereksporten får bildet som en
  vanlig bakgrunn. `toPdfTensorPatches` beholdes i motoren for en senere ekte
  vektor-mesh (PDF-skyggelegging type 7), men er ikke en forutsetning.

### Tekstfarge og kontrast

- **Statisk**: fargene på flaten er nøyaktig fargene i rutenettets
  parameterområde (geometrien dekker flaten nøyaktig én gang), så kontrasten
  vurderes mot hele den interpolerte flaten ved tett prøvetaking i
  parameterområdet – med OKLab-blandingen og kartleggingen inn i sRGB, som
  tegnes –, forfinet rundt den mørkeste og lyseste prøven. Svart eller hvit
  velges etter høyest laveste kontrast, som for andre gradienter. Det er en
  tett tilnærming, ikke en matematisk garanti.
- **Animert** (etappe 3): tekstfargen er en funksjon av definisjonen alene og
  skifter aldri under avspilling. Den velges mot et konservativt utvalg:
  stillbilder over hele forløpet (eller løkken) og ytterpunktene der alle
  knutepunkter samtidig har største avvik i lyshet og fargestyrke. Merket
  sier ikke at kontrasten er garantert.
- Representativ farge (`fillBaseColor`, snittet av stillbildet), skygge og
  skillelinje utledes én gang per definisjon og endres aldri under
  avspilling. Miniappene får som før én representativ farge (§ 14.1).
- Kontrastmerket i redigeringsmodus er uendret og gjelder også mesh.

### Editoren (etappe 2)

Under «Gradient» velges **Lineær**, **Radiær** eller **Mesh**. Mesh-editoren
er en romslig modal (ikke en popover) med prototypens funksjoner tilpasset
Slaids' utseende: direkte flytting av knutepunkter og Bézier-håndtak,
OKLCH-fargevalg (med merking og retting av farger utenfor sRGB), rader og
kolonner, vis/skjul punkter, linjer og håndtak, myk og lineær blanding,
tilbakestill geometrien, punktvalg i panelet, og alle prototypens mekanismer
for tette rutenett og berøring (grepsavstand, arbeidsmarg, felles
treffregel). Forhåndsvisningen har objektets proporsjoner og tegnes live med
den delte WebGL-konteksten; det ferdige fyllet er det samme stillbildet som
lerretet viser. Angre følger § 14.1: én ferdig endring – et helt drag – er
ett angresteg, utkast vises uten å lagres, Escape eller avbrudd legger
tilbake, og en endring utenfra (angre, gjør om) avbryter et pågående drag.

Slik er den bygd:

- **Én tegning av rutenettet.** Linjene, punktene og håndtakene og
  treffregelen for dem (`src/ui/mesh/MeshOverlay.tsx`, `editTargets.ts`,
  `handleGrip.ts`, `hitTest.ts`) deles med prototypen, som bare legger sin
  egen draglogikk rundt.
- **Én WebGL-kontekst.** Lerretet i editoren og hurtiglageret for
  stillbildene tegner med den samme konteksten (`appMeshGpu` i
  `rasterBackend.ts`); lerretet kopierer bildet derfra, med
  programvaretegneren som reserve.
- **Hva en handling gjør, står i domenet** (`src/domain/meshEdit.ts`): rene
  funksjoner som alltid gir fyllet i sin lagrede form, eller fyllet uendret
  når endringen ikke kan lagres – da blir det heller ikke et angresteg.
  Rader og kolonner holdes innenfor grensene (lavere for animerte), og
  punktreglene i en animasjon følger punktene sine.
- **Utkastet tegnes bare i editoren.** Under et drag tegnes lerretet for hvert
  trinn; sliden får fyllet når draget slippes, så hurtiglageret ikke fylles
  med mellomtrinn. En glidebryter (lyshet, fargestyrke, fargetone) er ett
  utkast bundet til selve bevegelsen (pekeren eller tasten ned til den
  slippes): avbryter nettleseren den, lagres ingenting, og etter Escape,
  angre eller gjør om gjør resten av den samme bevegelsen ingenting.
- **Egne proporsjoner:** hele gradientflaten kan redigeres, men det som
  beskjæres bort på objektet (`cover`, `visibleSurfaceRegion`), dempes, og en
  stiplet ramme viser utsnittet som faktisk blir fyllet.
- **Svært avlange proporsjoner** (gradienten tillater 0,01–100): arbeidsflaten
  holdes innenfor 1:3 og 3:1, så punkter og håndtak i et tett rutenett
  fortsatt ligger fra hverandre og kan flyttes, også på en telefon. Posisjonene
  er brøker av flaten, så redigeringen gjelder like fullt; fyllet slik det
  faktisk blir, med objektets proporsjoner og utsnitt, vises da for seg under
  flaten. Forhåndsvisningens lerret har objektets størrelse, og bare utsnittet
  tegnes (`region` i begge tegnerne), så lerretet aldri blir større enn det
  som synes. Lerretene holdes innenfor en grense for både areal og lengste
  side, og gir GPU-en en mindre tegnebuffer enn lerretet ber om, tegner
  programvaretegneren.
- **Farger utenfor sRGB** merkes med fargestyrken skjermen kan vise, og
  «Bruk den» lagrer den – rundet ned, så avrundingen ved lagring aldri
  skyver den ut igjen. Fargeprøver, spor og punkter males med motorens
  sRGB-kartlegging, som lerretet; prototypen beholder CSS-OKLCH.
- **«Ny»** under Mesh lager alltid et nytt 3 × 3-rutenett rundt fyllets
  representative farge; **«Importer …»** tar en definisjon i prototypens
  JSON-format, limt inn eller som fil (bare det siste valget gjelder, og
  ingenting brukes etter at dialogen er lukket), og åpner editoren.
  Definisjonens navn, kortet ned til bibliotekets grense, foreslås ved
  lagring og brukes ved eksport så lenge fyllet kommer fra importen (fulgt
  som opphavet, `fillOrigin.ts`). Editoren kan laste ned og kopiere
  definisjonen som JSON.
- **Animerte** mesh-gradienter vises som stillbilde i prøvene (velgeren,
  biblioteket, kontekstmenyen) og merkes med et avspillingsmerke og
  «(animert)» i navnet.
- Proporsjonsfeltet er det samme som i gradienteditoren (`AspectField`).

### Animasjon (etappe 3)

- **Én animator** for appen: én WebGL-kontekst, én `requestAnimationFrame`-
  løkke. Hvert synlig animert fyll får et lerretslag bak innholdet i sitt
  objekt; hver ulik definisjon tegnes én gang per bilde og kopieres til lagene
  som viser den. Ingen React-tilstand eller dokumenttilstand endres per bilde.
- **Bare det som vises**: den aktive sliden i presentasjonsmodus og scenen i
  editoren. Miniatyrer, biblioteket og andre sekundære visninger viser
  stillbildet. Skjult fane, sider utenfor skjermen og
  `prefers-reduced-motion` gir stillbildet.
- **Felles tidsbase** for presentasjonen, så like definisjoner er i fase, og
  sider som arver samme animerte bakgrunn fra samme inndeling, går over uten
  hopp. Tiden er flyktig.
- **Tilpasset kvalitet**: lavere oppløsning (gradientene er glatte) og
  bildefrekvens når mange fyll animeres samtidig; begrenset GPU-minne.
- Editoren har egen avspillingskontroll; «Animer» gjør en statisk gradient
  animert og «Frys» lagrer et stillbilde som statisk gradient, som i
  prototypen.

Slik er den bygd:

- **Lag oppå stillbildet.** Alle flater tegner fyllet som før, som et
  stillbilde (bildet i t = 0). Der animasjonen spilles – scenen i editoren og
  sliden i presentasjonsmodus, som melder seg med `useMeshAnimation` –
  finner animatoren (`src/ui/mesh/meshAnimator.ts`) elementene som viser et
  animert fylls stillbilde (`animatedMeshStill` i `meshRaster.ts` slår opp
  fyllet bak `blob:`-adressen) og legger et lerret bak innholdet i det
  samme elementet. Fyllet kan stå i elementets egen bakgrunn eller komme fra
  en CSS-variabel over det (overskriftenes og bildetekstenes standardfarge,
  `--slaids-heading-pill`); da leses den beregnede bakgrunnen, men bare under
  elementer som har en slik variabel. Hvordan bildet legges på – strukket
  eller dekkende – leses fra flatens egen bakgrunn, ikke fra adressen, som
  like definisjoner med ulike proporsjoner kan dele (`null` og 1 gir samme
  bilde). Mens laget har et bilde, skjules stillbildet under det, så et fyll
  med innbakt dekkevne ikke legges dobbelt; bare et lag som faktisk fikk
  bildet, skjuler det. Når fyll fra en CSS-variabel leses på nytt, tas
  skjulingen bort mens det leses, så et bytte av fyll eller til en farge
  oppdages. En skjult fane tegner ingenting; når den vises igjen, tegnes
  bildet for da med en gang. Ingen flate trenger å vite om animasjonen, og alt annet –
  miniatyrer, biblioteket, eksportene, tekst som redigeres – viser
  stillbildet. Et nytt lag tegnes før nettleseren viser det, så stillbildet
  aldri blinker fram.
- **Én tegning per definisjon per bilde**, med den delte WebGL-konteksten
  (`paintMeshFrameOnGpu`), kopiert til lagene som viser den. Uten WebGL 2,
  eller når tegningen feiler, fjernes lagene, og stillbildet står.
- **Én tidsbase for hele appen** (`animationTime`): like definisjoner er i
  fase, og en side som arver den samme animerte bakgrunnen, fortsetter der
  forrige slapp.
- **Kvaliteten** (`layerPlan`): hvert lag tegnes i sin egen flates størrelse
  på skjermen, aldri over 1024 piksler på lengste side, og hver definisjon
  tegnes én gang så stor som det største laget trenger. Alt som tegnes og
  kopieres i ett bilde holdes innenfor 2,4 millioner piksler. Tar tegningen
  for lang tid, tegnes bare annethvert eller hvert tredje skjermbilde. Et lag
  utenfor skjermen gir fra seg pikslene og viser stillbildet, og skjulte faner
  tegnes ikke.
- **Bare der mesh finnes:** animatoren leter bare når et animert fylls
  stillbilde finnes (`hasAnimatedMeshStills`); uten det fjernes lagene, og en
  vanlig side koster bare den sjekken. (Fram til etappe 4 ble den heller ikke
  laget mens mesh-gradientene var sperret.)
- **Tekstfargen** velges mot 24 stillbilder jevnt over løkken (eller 120
  sekunder uten løkke) og fire ytterpunkter i lyshet og fargestyrke
  (`meshContrastColorSets`). Fargetonen alene kan flytte luminansen litt
  utenfor (målt under 0,01); det er en tett tilnærming, som for stillbildet.
- **Editoren:** «Animer» gir prototypens standardinnstillinger og et nytt
  forløp (et for stort rutenett forenkles, og det sies fra). Avspillingen
  (Pause/Spill av og tiden) er editorens egen og lagres aldri; den står på
  pause med «redusert bevegelse». Klokkene integreres med hastigheten som
  gjelder (`advancePlayback`), så en endret hastighet ikke får bildet til å
  hoppe. «Ny variasjon» gir et nytt forløp med de
  samme innstillingene, og «Frys» gjør bildet som vises, til en statisk
  gradient (`freezeMesh`). Det valgte punktet har prototypens punktregler
  (`MeshNodeRules`, `setMeshNodeRule`): «Lås fargen», og egen variasjon i
  fargetone, fargestyrke og lyshet felt for felt, med «Felles» for å følge
  hele gradienten igjen. Glidebryterne for bevegelse, farger, samspill,
  frastøtning og løkke er ett utkast per bevegelse, som fargene
  (`MeshSlider`), og hver knapp er ett angresteg.

### Biblioteket

Samme bibliotek og samme tabell (`slaids_gradients`, `jsonb`, ingen ny
migrasjon): innebygde mesh-gradienter fra prototypens forhåndsinnstillinger,
egne mesh-gradienter med navn, og import/eksport av definisjoner som JSON
(etappe 2). Animerte merkes i prøven, men prøvene er stillbilder. Et valg
kopierer definisjonen inn i presentasjonen, som før.

### Agentene (etappe 4)

`agentFillSchema` får mesh-varianten, med den samme `normalizeMeshFill`.
Agentene kan lage, endre og lese tilbake hele definisjoner, også animerte;
bibliotekverktøyene tar dem uten nye verktøy. Instruksjonene sier at
animerte gradienter brukes nøkternt, særlig bak tekst. Endrede
verktøyskjemaer listes i PR-en, så ChatGPT-tilkoblingen kan oppdateres.

Slik er den bygd:

- **Samme felt, én form til.** `agentFillSchema` og `agentGradientSchema`
  (`src/agent/fill.ts`) tar en hex-farge eller en gradient skilt på `type`:
  `linear`, `radial` eller `mesh`. Mesh-formen er motorens egne skjemaer
  (`mesh/serialize.ts`, med beskrivelser som verktøyskjemaet viser), så
  agentene og importen leser det samme – for agentene i en streng utgave
  (`strictMeshSchema`, `strictAnimationSchema`) der et ukjent felt på hvilket
  som helst nivå avvises, så en skrivefeil som `motion.sped` ikke stilltiende
  gir standardverdien. Importen ser bort fra ukjente felt, som før.
  Utelatte valgfrie felt får standardverdiene (automatiske håndtak, myk
  blanding, rolige animasjonsinnstillinger); domenets kontroll
  (`normalizeFill` → `normalizeMeshFill`) gir den lagrede formen eller en
  forklaring, også for geometrien. Det agenten leser, kan sendes tilbake som
  det er.
- **Forståelige avvisninger.** Når en agent tydelig har valgt én form (de
  andre feiler allerede på typen), får den innvendingene mot den formen med
  stien til feltet (`agentIssues` i `registry.ts`), ikke bare «ingen form
  passer». Det gjelder alle felt med flere former.
- **Biblioteket uten nye verktøy.** `list_gradients` viser også de innebygde
  mesh-gradientene (`builtInGradients`), og `save_gradient`/`update_gradient`
  tar mesh-definisjoner med den samme kontrollen som editoren
  (`normalizeLibraryFill`). Den største definisjonen (6 × 6 med håndtak)
  holder seg godt under tabellens grense på 16 KB.
- **Instruksjonene** (`MESH_GRADIENT_RULE`) sier at mesh-gradienter brukes
  enda mer nøkternt enn andre gradienter, og animerte sjelden – særlig bak
  tekst –, og at eksport og miniatyrer viser stillbildet.
- **Endrede verktøyskjemaer** (fargefeltene og biblioteket):
  `create_presentation`, `add_section`, `set_section_colors`, `set_zone_text`
  og `set_zone_card` (også tekstformatets aksentpille), `set_image_caption`,
  `save_gradient` og `update_gradient`. Ingen verktøy er nye eller fjernet.

### Innføring

Fram til etappe 4 slapp ingen mesh-gradient inn: en sperre i `fill.ts`
holdt dem ute av skjemaet, kommandoene, utklipp, importer og agentene, akkurat
som gradientsperren i § 14.1, og de kunne bare prøves i en nettleserfane med
lokal lagring (`?mesh`), i en egen lokal database. Etappe 4 tok bort sperren
og prøven og økte skjemaversjonen til 24 (`migrate23to24`, som ikke endrer
noe), så en eldre Slaids som møter et dokument med mesh, sier fra i stedet
for å feile. Animatoren følger nå scenen og presentasjonen for alle, men leter
bare når et animert fylls stillbilde finnes (`hasAnimatedMeshStills`), så en
side uten animerte fyll koster bare den sjekken.

Etappene, hver sin PR:

1. **Fundament og statiske mesh-gradienter**: motoren flyttes, datamodell og
   validering, stillbildet i `fillCss` med delt WebGL og hurtiglager,
   kontrast, alle fyllfelt (via de innebygde mesh-gradientene i fargevelgeren,
   bak sperren), begge PDF-eksportene, delte og forhåndsviste presentasjoner,
   tester.
2. **Editor og bibliotek**: mesh-editoren i modal, angre/gjør om og utkast,
   egne mesh-gradienter, import og eksport av JSON.
3. **Animasjon**: animator, presentasjonsmodus og kontinuitet, stillbilder i
   sekundære visninger og eksport, stabil tekstfarge, ytelse med mange fyll.
4. **Agentstøtte og sluttkontroll**: REST og MCP, dokumentasjon, helhetlig
   regresjonstesting, sperren av og skjema 24.

Etappe 3 og 4 slås ikke sammen: animasjonen er den største risikoen for
ytelse og trenger en egen gjennomgang, og agentstøtten er liten når modellen
står fast. Sperren gjør at ingen etappe viser noe uferdig i produksjon.

---

## 14.3\. Gjennomsiktige kort og bakgrunnsuskarphet

> Nye valgintervaller, fellesjustering og migrering: se § 15.6 D.

Planlagt etter at mesh-gradientene (§ 14.2) er ferdigstilt og slått på.
Hensikten er å la slaidens bakgrunn, særlig en animert mesh-gradient,
skinne gjennom kortene. Dette er egenskaper ved en synlig flate, ikke en
ny fylltype, en ny gradientdefinisjon eller en endring av sonegeometrien.

### Omfang og semantikk

- Kort uten tittel og brødtekstflaten i kort med tittel får dekkevne
  (opasitet) og bakgrunnsuskarphet. Brødtekstflaten i kort med tittel
  beholder sitt nåværende hvite fyll; et eget fargevalg for denne flaten er
  ikke del av oppgaven.
- Tittelplaten i kort med tittel og kort med tittel og bilde får de samme
  to egenskapene, uavhengig av brødtekstflaten. Bildet i et bildekort er
  fortsatt et heldekkende bilde, ikke en gjennomsiktig kortbakgrunn.
- Opasitet 0–100 % (lagret som tall 0–1) gjelder fyllet samlet, enten det
  er ensfarget, lineært, radiært, statisk mesh eller animert mesh. Ingen
  endring av fargestopp, gradientbibliotek eller fyllformat.
- Bakgrunnsuskarphet er radiusen til CSS blur i slaidens logiske
  koordinatsystem (1600 × 900), foreløpig 0–40 px, med hele px som
  redigeringstrinn. Fastsett endelig øvre grense etter utprøvingen i første
  etappe; den skal være felles for alle innganger.
- Ved 0 % opasitet og positiv uskarphet er fyllet usynlig, men bakgrunnen
  uskarp. Ved 0 px er bakgrunnen skarp; ved 100 % opasitet er uskarpheten
  ikke synlig og trenger ikke beregnes. Innstillingene beholdes også når
  den ene gjør den andre usynlig.
- Tekst, bilder, skillelinjer, kantlinjer og skygger får ikke redusert
  opasitet eller uskarphet av innstillingene. De påvirker ikke plassbehov,
  hit-testing, sonegeometri eller innholdstilpasning.
- Usynlige beholdere, negativt rom, delingsnoder, videoflater, bilder,
  aksentpiller og bildetekster omfattes ikke. Bildetekster beholder sin
  eksisterende effekt (§ 13.5).

### Tema, arv og validering

Temaet får seks innstillinger: kortets opasitet, bakgrunnsuskarphet og
bakgrunnslysstyrke, og korttittelens tre tilsvarende. Standardverdier er 1,
0 og 1 for begge flatetyper (lysstyrken: se § 14.4). Hver relevant innholdstype kan overstyre hver
aktuell egenskap separat; utelatt/standard betyr arv fra temaet, mens
eksplisitt 0 er en verdi. Velg én kanonisk lagret form for arv. Arv er
ikke en kopi av temaets verdi: å endre temaet endrer alle flater uten
overstyring, også allerede opprettede kort. Fargearven fra § 14.1 er
uendret og uavhengig av effektene.

Én domenemodell og felles validering for endelige, gyldige tall innenfor
grensene, én oppløsning av effektive verdier. Ugyldige verdier avvises før
lagring. Angre/gjør om, konvertering mellom innholdstyper (behold relevante
effekter), duplisering, kopiering, sandkasse, layoutmaler, temamaler og deres
forhåndsvisninger, lokal og ekstern lagring, deling og import/eksport skal
følge samme regel. Nye kort og kopierte kort som arver, følger temaet i
måldekket; eksplisitte verdier beholdes. Eldre dokumenter og maler skal se
ut som før og få nøytrale temaeffekter ved lesing. Ikke skriv om
gradientbiblioteket. Vurder skjemaøkning med migrering ved utgivelsen,
etter mesh-versjonen; eldre klienter skal ikke kunne stille miste nye
innstillinger. Ingen ny databasetabell er planlagt.

### Rendringen: geometrisk hierarki er ikke et laghierarki

Delingsnoder er kun geometri. Slaiden tegner allerede endesonene som
søskenelementer (`collectLeaves` i `SlideView.tsx`). Bevar dette. Et kort
på tredje nivå ser samme slaidbakgrunn som et kort på første nivå; ingen
opasitet, filter eller ny malt flate på delingsnoder. `ZoneContentFrame`
er felles for editor og statisk renderer og er utgangspunktet for én
gjenbrukbar bakgrunnseffekt. Ingen egen rendringsvei for redigering,
presentasjon, deling eller eksport.

For hver synlig kortflate ligger filterlaget bak fargelaget, som igjen
ligger bak det skarpe innholdet. Filteret får full egen opasitet;
fargelagets opasitet gjelder hele fyllet samlet. Bruk eksisterende
`fillCss` og mesh-motorens bakgrunnslag der det passer. For animerte fyll
skal effekten ikke kreve ny animator, WebGL-kontekst eller et nytt
gradientbilde per kort per animasjonsbilde. Fyllets egen animasjon følger
samme tidsbase som ellers. Bruk nettleserens komposisjon så langt den
oppfyller de visuelle reglene.

Unngå å sette opacity, filter, backdrop-filter, mask, clip-path eller
tilsvarende som etablerer en backdrop root, på en forfader til filterlaget
slik at slaidbakgrunnen blir utilgjengelig. Se
[MDN om backdrop-filter](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/backdrop-filter).
Ingen filter på en wrapper rundt tittel og body. Bakgrunnseffektens klipp
følger den faktiske kortflatens avrundede hjørner; innhold, skygge,
redigeringshåndtak og markeringer skal ikke endre filterets mål eller
hindre redigering. Ved automatisk innholdsforminsking må blur fortsatt
være uttrykt i slaidens koordinater, ikke i den forminskede tekstboksens.

De tre kortstilene:

- `joined`: header og body er tilstøtende flater, uten tredje fyll eller
  filter under begge.
- `floating`: hver flate er selvstendig; gapet viser den opprinnelige
  slaidbakgrunnen.
- `tab`: en heldekkende fane over heldekkende body går én hjørneradius ned
  bak bodyen (§ 13.3). Når fanen eller bodyen er gjennomsiktig, ville den
  delen gitt en mørkere eller ekstra uskarp stripe, eller fanens farge
  gjennom bodyen; fanen tegnes da med lag og slutter ved bodyens overkant,
  også når den selv er heldekkende. Fordi fanen alltid holder minst én
  hjørneradius fra bodyens kanter (§ 13.3), møter dens rette underkant
  bodyens rette overkant, og lagene dekker nøyaktig fanens egen boks
  (`inset: 0`) uten maske. Silhuett, høyde, hjørner, tittelens tekstplass
  og hit-testing er de samme som for en heldekkende fane; fanens skygge
  faller på sliden under en gjennomsiktig body. Kontrolleres i en ekte
  nettleser ved brøkdels skalering (`e2e/card-surface-lab.spec.ts`).

Filtre må ikke hente piksler fra andre slaider, appens grensesnitt eller
redigeringsmarkeringer. Kontroller også at nabokort ikke gir utilsiktede
filterartefakter. Hvis native backdrop-filter ikke kan oppfylle reglene
for fanestilen, undersøk en felles, delt uskarp utgave av bakgrunnslaget
med utsnitt i slaidkoordinater; ikke lag en separat gradientmotor.
Nettlesere uten filterstøtte viser fyllet med riktig opasitet uten blur.

### Kontrast

Heldekkende flater følger eksisterende kontrastregler nøyaktig. For en
gjennomsiktig flate er bakgrunnen den sammensatte fargen av kortfyllet og
slaidbakgrunnen, ikke kortfyllet alene. Bruk de eksisterende
farge-/gradientfunksjonene til å vurdere sammensetningen, inkludert
mulige farger i mesh-animasjonen og uskarphetens blanding av nærliggende
farger. En konservativ vurdering av spenn/prøver er tilstrekkelig, men
skal ikke kalles en garanti. Velg svart eller hvit tekst med best laveste
kontrast; tekstfarge, eventuelle tekstskygger og kontrastbaserte
skillelinjer skal være stabile gjennom animasjonen. Ved 0 % opasitet
vurderes den underliggende bakgrunnen. Når kontrasten er utilstrekkelig
eller usikker, brukes det eksisterende kontrastmerket (og relevant
forklaring); ikke endre brukerens valgte fyll eller opasitet automatisk.
Ingen kontrastberegning per animasjonsbilde.

### Editor, API og eksport

Temaeditoren får tre glidebrytere for hver av «Kortbakgrunn» og
«Korttittelbakgrunn»: «Opasitet» i prosent, «Bakgrunnsuskarphet» i px og
«Bakgrunnslysstyrke» i prosent (§ 14.4).
Egenskapspanelet bruker samme kontroller for aktuelle flater med
«Standard» (arv) per egenskap. Hold fargevalget uendret; brødtekstflaten
i kort med tittel får effekter selv om den ikke har et fargevalg.
Vis tallverdier og øyeblikkelig forhåndsvisning, med samme renderer som
sliden; ett avsluttet drag er ett angresteg, Escape avbryter utkastet.
Mobilkontrollene må kunne brukes uten dragging, f.eks. via tallfelt.
Temaets eksisterende miniatyrkomposisjon viser begge typene.

Utvid eksisterende Agent Core-operasjoner for tema, kort og inspeksjon
(blant annet set_theme, set_zone_card, get_presentation og inspect_slide)
med de samme fire temaegenskapene og relevante individuelle overstyringer.
Utelatte argumenter ved endring bevarer gjeldende verdier; eksplisitt
tilbakestilling gir arv. REST og MCP deler kontrakt, domeneregler og
validering; ingen nye verktøy dersom de eksisterende er tilstrekkelige.
Dokumenter hvilke verktøyskjemaer er endret og behov for oppdatering av
ChatGPTs Slaids Dev MCP-tilkobling.

Redigering, presentasjonsmodus og delte presentasjoner prioriteres.
Miniatyrer og sekundære visninger benytter fortsatt statiske mesh-fyll;
bruk blur der ytelsen tillater det. Ikke endre animasjonens eksisterende
kontinuitet, reduced-motion-regel eller hvile i skjulte visninger.

PDF skal bevare opasiteten. Undersøk gjenbruk av
`flattenBackdropFilters` i `src/render/chromium.ts` (se
`docs/PDF_EXPORT.md`), og begge eksportveier med de nye bakgrunnslagene.
Hvis riktig uskarphet kan oppnås enkelt og innenfor eksisterende
ressursgrenser, bevar den. Ellers er det et akseptabelt og dokumentert
avvik at PDF viser samme fyll og opasitet uten uskarphet. Serverens PDF
skal ikke rasterisere tekst eller hele slaider for å gjenskape blur.
Ikke utvid PDF-prosjektet for denne funksjonen. Kontroller også at tekst
fortsatt er lesbar ved det valgte eksportavviket.

### Etapper og aksept

Arbeidet begynner først når § 14.2 er ferdig. Hver etappe har en
avgrenset PR; uferdige nye dokumentinnstillinger slippes ikke ut i
produksjon.

1. **Rendring og teknisk utprøving.** Test ekte slaidrenderer med statisk
   og animert bakgrunn, forskjellig opasitet/blur, alle tre kortstiler
   (med tekst og bilde), avrundede hjørner, innholdsforminsking og dype
   sonetrær. Bruk tydelige kontrastmønstre som avslører feil sampling,
   også sammenligningsbilder ved 0 og 100 % og ulike blur-radier. Undersøk
   Chrome/Chromium, Safari/WebKit og Firefox; test mobil i praksis der
   mulig. Mål bildefrekvens, CPU/GPU og minne mot samme presentasjon
   uten blur, med mange kort (f.eks. 4, 12, 24, så mange geometrien
   tillater) og med aktiv mesh-animasjon. Fastsett praktisk øvre grense
   og kvalitetstiltak etter måling, ikke en vilkårlig grense for antall
   kort. Ingen usynlige eller opake flater skal bruke filterressurser
   unødig. Hvis nødvendig, prioriter jevn presentasjon med en dokumentert
   kvalitetsreduksjon uten å endre lagrede innstillinger.
   Resultater og anbefalinger: `docs/CARD_SURFACE_EFFECTS_TRIAL.md`.
2. **Ferdig funksjon.** Fullfør domenemodell, felles renderer, arv,
   editor, kontrast, lagring/temamaler, deling, API, PDF-avklaring og
   skjemaversjon ved utgivelsen. Hvis omfanget tilsier det, kan
   agentstøtte skilles ut før produksjonsaktivering, som i § 14.2.
   Test gamle presentasjoner/maler, nye verdier og grensetilfeller,
   per-egenskap-arv, angre/gjør om, konvertering og kopiering, roundtrip
   gjennom lagring/import/REST/MCP, samt visuell likhet mellom
   editor/presentasjon/deling. Test at filter ikke endrer geometri,
   fit-måling, tekstens skarphet eller klikkmål. Test begge PDF-veier med
   transparent fyll og blur og dokumenter valgt avvik. Kjør relevante
   enhets-, nettleser- og regresjonstester etter AGENTS.md.
   Gjennomført i én PR med skjemaversjon 25: temaets `cardEffects`, kortets
   `surfaceEffects` (utelatt = arv), øvre grense 24 px, ingen uskarphet over
   ensfarget bakgrunn eller i filmstripens miniatyrer, og «Bilde-PDF» uten
   uskarphet som dokumentert avvik (`docs/PDF_EXPORT.md`). Avviket er fjernet
   i § 14.4: «Bilde-PDF» tegner nå både uskarpheten og lysstyrken.

Ferdigkriteriet er uavhengige, forutsigbare effekter på alle aktuelle
kortflater, uten avhengighet av sonetredybde, stabil lesbarhet og
akseptabel ytelse med animert bakgrunn. Nøyaktig PDF-blur er ikke et
ferdigkriterium.

---

## 14.4\. Bakgrunnslysstyrke

> Nye redigeringstrinn og koblingsmodell: se § 15.6 D. Multiplikativ rendring er uendret.

Status 3.12.2026: bygget sammen med tekst med kontur (§ 14), skjemaversjon 26.

Bakgrunnseffektene i § 14.3 har en tredje egenskap: **bakgrunnslysstyrke**
(`brightness`), lagret som faktor 0–3 (0–300 %) der 1 er nøytral, og
redigert i hele prosent. Den har samme form for tema, arv, overstyring per
egenskap, validering (`SURFACE_RANGES`, én felles representasjon) og
agentkontrakt som opasitet og uskarphet.

- Lysstyrken er **multiplikativ**: fargekanalene i det som synes bak flaten
  ganges med faktoren (CSS `backdrop-filter: brightness()`) og klippes ved
  full styrke. Den skal ikke erstattes av innblanding av svart eller hvitt;
  poenget er blant annet at en fargerik mesh-gradient kan gløde gjennom en
  gjennomsiktig flate.
- Lagene komponeres nedenfra: underliggende bakgrunn, uskarphet, lysstyrke,
  flatens fyll med sin opasitet, tekst og innhold. Ett filterlag har begge
  filtrene i den rekkefølgen (`backdropFilterCss`: `blur(…) brightness(…)`).
- Lysstyrken virker også når uskarpheten er 0 og når fyllets opasitet er 0.
  Ved opasitet 1 tegnes ingen filtre (de synes ikke), men innstillingene
  beholdes. Over en ensfarget, heldekkende bakgrunn droppes bare
  uskarpheten; lysstyrken tegnes. Filmstripens miniatyrer tegner lysstyrken,
  men ikke uskarpheten.
- Ingen effekt endrer opasiteten, lysstyrken eller skarpheten til tekst og
  innhold, eller geometri, plassbehov og klikkmål.
- Kontrasten (`surfaceStackContrast`) bygger på samme komposisjon som
  rendringen: bakgrunnens farger, blandinger for uskarpheten, hver kanal
  ganget med lysstyrken i sRGB og klippet, og fyllet med sin opasitet over.
  En flate i en annen gjennomsiktig flate ser den andres ferdige bakgrunn, så
  effektene forsterker hverandre (1,5 × 1,5 = 2,25, med klipping).
- PDF fra serveren bevarer lysstyrken sammen med uskarpheten (filterlaget
  tegnes inn som et lite bilde, `flattenBackdropFilters`). Lesbarheten går
  foran: flatene med lysstyrke tegnes først. Går eksportens grenser over, kan
  bare uskarpheten på flater uten lysstyrke utelates (med advarsel); får ikke
  flatene med lysstyrke plass, avvises PDF-en (`PDF_TOO_LARGE`), og appen
  lager «Bilde-PDF» i stedet. Teksten forblir tekst. «Bilde-PDF» tegner
  begge filtrene som vanlig `filter` på en kopi av flaten bak kortet
  (`backdropEmulation.ts`), plassert i filterlagets koordinater og med
  bakgrunnen i flatens egne, så et forminsket kort blir riktig; andre
  elementer bak kortet filtreres ikke der. Se `docs/PDF_EXPORT.md`.

### Tittelpiller og aksentformatering

Status 3.12.2026: skjemaversjon 27.

Temaets bakgrunnseffekter (`cardEffects`, `ThemeSurfaceEffects`) har fire
grupper, i denne rekkefølgen i temaeditoren under «Bakgrunnseffekter»:
**Kortbakgrunn** (`card`), **Korttittelbakgrunn** (`cardTitle`),
**Tittelpiller** (`titlePill`) og **Aksentformatering** (`accent`). Hver
gruppe har opasitet, uskarphet og lysstyrke med de samme grensene
(`SURFACE_RANGES`). Gruppene er listet ett sted (`THEME_SURFACE_GROUPS`), og
editoren, valideringen, migreringen og agentkontrakten leser den listen.

- **Tittelpillene** er pillene på forsiden og inndelingssidene (begge linjene)
  og slidetitlene når temaet tegner dem som pille (`slideTitleStyle`). De
  tegnes med de samme lagene som kortene (`surfaceLayers.tsx`), over slidens
  bakgrunn, og teksten velges mot det som synes gjennom
  (`surfaceText`), med kontur når verken svart eller hvit holder.
- **Aksentformateringen** er overskriftene i teksten, tegnet som pille.
  Gruppen er en overstyring av tittelpillene (`SurfaceEffectOverride`): en
  egenskap som mangler, følger tittelpillene, og hver egenskap kan overstyres
  og settes tilbake for seg (`accentEffect`, `withThemeSurfaceValue`). Et nytt
  og et migrert tema har ingen egne valg (`accent: {}`). Fargen på en
  overskrift endrer ikke effekten.
- Kortenes egne overstyringer per kort (`surfaceEffects`) gjelder som før, bare
  for kortbakgrunn og korttittel.
- En aksentpille har samme markup i editoren (Tiptap) og i den statiske
  visningen. Er effekten ikke heldekkende, tegnes pillen med to
  pseudo-elementer bak teksten: filteret (`::before`) og fyllet med sin
  dekkevne (`::after`). Modusen står som `data-accent-surface` (`fill` eller
  `filter`) på sliden og verdiene som variabler (`pillTokenStyle`); en
  overskrift med egen farge skriver fyllet som `--slaids-heading-fill`.
  Markør, utvalg, linjebryting, tilpasning og angrehistorikk merker ingen
  forskjell. Med nøytrale effekter er markupen nøyaktig som før.
- En aksentpille i et kort ser kortets ferdige flate. Kontrasten regnes mot
  hele kjeden (`surfaceStackTextLook`): slidens bakgrunn, kortets lag og
  pillens, så lysstyrkene ganges sammen med klipping per kanal (kort 150 % ×
  pille 150 % = 225 %). Kjeden kommer fra kortet rundt (`AccentBackdrop`);
  editoren får den samme verdien gjennom en dekorasjon (`accentSurfacePlugin`)
  som ikke er et angresteg.
- Kontrastmerket og agentenes validering (`fillWarnings`) regner mot de samme
  flatene som rendringen: tittelpillene med tittelpillenes effekt over
  sidens bakgrunn, og aksentpillene med aksentformateringens effekt over
  kortet de står i (`pillCardLayer`, `inheritedPillFill` i
  `domain/accentPills.ts`, som `ZoneContentFrame` også bruker), med
  overskriftens farge, arvet fra kortets tittel eller aksenten, eller egen.
  En gjennomsiktig pille med for lav kontrast heter `translucentAccent`
  (tittelpille) eller `translucentHeading` (aksentpille) og får forklaringen
  for gjennomsiktige flater; heldekkende er det `accent` og `heading` som
  før. Bildetekstene følger sine egne regler som før.
- Eksportene: PDF fra serveren gjør pillens `::before` om til et ekte
  filterlag og tegner det inn som et bilde som kortenes. Mens bildet tas, er
  teksten i pillen skjult med kontur og egen bokstavfarge, så bare
  bakgrunnen kommer i bildet; teksten skrives over som tekst, med konturen. «Bilde-PDF» gjør det
  samme og etterligner filteret på en kopi av bakgrunnen med lagene til de
  gjennomsiktige flatene pillen står i, så lysstyrkene ganges sammen også der.
  I forminsket innhold er pillen ikke egen stabel under eksporten, ellers
  mister html-to-image den (kontrollert med en pille under en korttittel
  over en gradient).
- En animert mesh-gradient i en aksentpille med lag animeres med den samme
  animatoren som ellers (`meshAnimator.ts`): fyllet leses fra `::after`,
  lerretet legges som første barn – over filteret, under teksten – med
  pillens dekkevne ganget med fyllets, og stillbildet på `::after` skjules
  mens lerretet er tegnet. Felles fase, «redusert bevegelse» og
  pikselbudsjettet gjelder som for alle andre flater. I tekst som redigeres
  står stillbildet, som før. Går en overskrift med et lag som alt animeres
  inn i eller ut av pillemodus (heldekkende ↔ fyll/filter), beholdes laget og
  fasen, og lerretet får dekkevnen på nytt; innenfor samme modus følger den
  pillens variabel av seg selv.
- Kjent begrensning: «Bilde-PDF» filtrerer bare bakgrunnen og kortlagene bak
  en pille, ikke andre elementer.
- Agentkontrakten: `set_theme` tar `cardEffects.titlePill` og
  `cardEffects.accent`; i `accent` går `null` tilbake til tittelpillenes
  verdi. Verktøylisten i ChatGPT (Slaids Dev) må oppdateres etter at dette er
  publisert.

---

## 15\. Presentasjonstema

> Ny arbeidsflate og utvidelse av temafeltene er vedtatt i § 15.6.

Når en ny presentasjon opprettes, spørres det bare om **tittelen**. Dekket
lages med gjeldende standardtema, og temaeditoren åpnes straks over det – se
§ 15.1. Fonter, luft, skriftstørrelse, kortutseende og forsidens to farger
velges der, i temaflaten som alltid står nederst i editoren (§ 15.6 A).

Fontene gjelder globalt i presentasjonen. Bakgrunnsfargen gjør det ikke: den
settes på forsiden og arves av slidene fram til neste seksjon – se §8.5.

Det skal ikke være mulig å få tilfeldig fontmiks per slide.

Designet skal være token-basert:

```ts
type PresentationTheme = {
  headingFontFamily: string
  bodyFontFamily: string
  /** Luft: én multiplikator på alle avstander. */
  spacing: number
  /** Skriftstørrelse: én multiplikator på all typografi. */
  fontScale: number
  /** Om kort, bilder, piller og miniapp-rammer kaster skygge. Se § 13.3. */
  boxShadows: boolean
  /** Skyggen de kaster, i logiske slide-px; beholdes når skyggene er av. Se § 15.6 C. */
  boxShadow: { offsetX: number; offsetY: number; blur: number; spread: number; color: string; opacity: number }
  /** Hvordan et kort med tittel tegner tittelen. Se § 13.3. */
  titledCardStyle: 'joined' | 'tab' | 'floating'
  /** Slidetittelen som ren tekst eller tittelpille. Se § 8. */
  slideTitleStyle: 'text' | 'pill'
}
```

**Slidetittelens utseende** er et temavalg som `titledCardStyle`: det gjelder
alle vanlige slides, og en enkeltslide kan ikke avvike. Ren tekst er standard,
og migreringen fyller det inn for dekk og temamaler fra før valget fantes. En
tittelpille gjør tittelsonen høyere og gir tittelteksten polstringen mindre
bredde (§ 8), så valget er fit-relevant: en person får det alltid
(`HUMAN_EDIT`; tekst som ikke lenger får plass, tegnes forminsket), mens en
agents `set_theme` avvises med `CONTENT_DOES_NOT_FIT` når det ville skjult
tekst. Som for skriftstørrelsen avvises det også, for alle, hvis den høyere
tittelsonen ville gjort en sone mindre enn minstemålet (`ZONE_TOO_SMALL`).

Fontvalg bør starte med et kontrollert sett vanlige system-/Windowsfonter og et begrenset sett webfonter. Unngå å gjøre fontsystemet til et stort prosjekt i første PR.

**Luft** og **skriftstørrelse** er to skalaer, ikke to lister med tall.
`spacing` ganger opp alle avstander samlet – det globale gapet, slide-
innrykket, kortpolstringen, avstanden mellom subfelt og mellom tekstblokker.
At de flyttes samlet er det som holder ett-gap-invarianten sann på hvert
trinn: gapet er fortsatt én avstand, bare en annen. `fontScale` ganger opp
all typografi, inkludert boksene hvis høyde er diktert av typografi
(tittelsonen og kortheaderen), så større tekst aldri havner i en boks bygget
for mindre.

Utledningen fra basistokens hører hjemme ett sted (`src/domain/metrics.ts`),
og geometrimotoren, DOM-en og den hodeløse estimatoren leser alle den samme
utledningen – ellers glir de fra hverandre. Begge skalaene er derfor
fit-relevante: en temaendring som ikke er en font må måle decket på nytt på
samme måte som en font gjør.

Begge skalaene er kontinuerlige i domenet. `SPACING_RANGE` og
`FONT_SCALE_RANGE` er de virkelige grensene, og fit-guarden avgjør hva som er
brukbart innenfor dem. Editoren tilbyr fire navngitte trinn på hver, fordi et
menneske vil ha knapper og ikke en glidebryter – men trinnene er et utvalg, ikke
en regel. De er derfor deklarert i `src/domain/metrics.ts` sammen med
intervallene (`SPACING_PRESETS`, `FONT_SCALE_PRESETS`), ikke i modalen: agent-
API-et siterer den samme listen når det forteller en agent hva «normal» er, og
én liste er det som holder de to fra å si forskjellige ting.

Begge stigene er forskjøvet oppover: det tetteste et dekk kan settes i er det
som en gang var «Luftig», og det luftigste er luftigere igjen enn det gamle
maksimum. Basistallene i `constants.ts` er ikke rørt – det som er flyttet, er
multiplikatoren, og det er det ærlige stedet å flytte den: en lagret `spacing`
betyr fortsatt nøyaktig det den betydde, den tilbys bare ikke lenger under det
nye gulvet.

Derfor er `DEFAULT_SPACING` ikke lenger det samme tallet som «basistokenene
uskalert». Et dekk som ble lagret før temaet hadde disse skalaene ble tegnet på
`NEUTRAL_SCALE`, og det er *det* en migrering fyller inn – aldri `DEFAULT_*`,
som er det et **nytt** dekk åpner i. Å gjenskape et lagret dekk og å style et
nytt er to forskjellige jobber, og de så bare like ut så lenge standarden
tilfeldigvis var nøytral. Stigene har siden flyttet seg forbi den nøytrale
verdien, så et slikt dekk kan ikke lenger tegnes nøyaktig som det var:
`repairPresentation` klemmer det opp til det tetteste temaet fortsatt tilbyr.
Det er en villet konsekvens av å heve gulvet, ikke et uhell – og det er derfor
verdien fortsatt har et navn: hva en migrering fyller inn er et faktum om
dokumentet, og hva klemmen så gjør med det er en egen beslutning.

Fontkatalogen (`src/domain/fonts.ts`) er på samme måte det ene stedet en font
er navngitt. Både editorens velger, den hodeløse estimatorens glyffbredder og
agentkontraktens publiserte fontenum leses ut av den.

Temaet kan lagres som standard for nye presentasjoner. Det er en lokal
preferanse (localStorage, som vindusgeometri), ikke presentasjonsdata, og
valideres på vei ut igjen.
Denne lokale standarden er erstattet av temamaler (§ 15.4): et menneske skal
ikke møte to konkurrerende måter å si «slik starter mine dekk» på. Et tema som
allerede er lagret lokalt, gjelder til brukeren velger en mal som standard.

---

## 15.1\. Opprettelse og temaeditoren

> § 15.6 A erstatter ThemeModal med en ikke-modal arbeidsflate; felles opprettelsesflyt og ekte renderer består.

**Én editor.** Temaflaten (`ThemeWorkspace`, § 15.6 A) står alltid nederst i
editoren, sammenfoldet til vanlig og fast utfoldet rett etter at et dekk er
opprettet. Det finnes ingen egen «ny presentasjon»-variant av den, og ingen
menyoppføring som åpner den.

**Opprettelse er tittel og ingenting annet.** Dialogen for ny presentasjon har
tittelfeltet, **Avbryt** og **Opprett**. **Opprett** gjør tre ting i rekkefølge:

1. lager dekket med `createDeck` i gjeldende standardtema og standardfargene
   (`DEFAULT_BACKGROUND_COLOR`, `DEFAULT_PILL_COLOR`) og lagrer det;
2. åpner det i editoren;
3. folder ut temaflaten under det.

Dekket finnes fra trinn 1. Å folde sammen temaflaten er å beholde dekket slik
det er, aldri å angre opprettelsen. Hver endring i temaflaten er en vanlig,
angrebar dokumentendring.

**Forsidens farger.** Temaflatens Farger-fane har forsidens
bakgrunnsfarge og aksentfarge. De er *forsidens* (`slides[0]`), ikke nye globale
farger: kontrollene kjører de samme kommandoene som forsidens egenskapspanel
(`setSectionBackgroundColor`, `setSectionAccentColor`), og senere inndelinger
beholder sine egne farger. Modellen i § 8.5 er uendret.

**Forhåndsvisningen er den ekte rendreren.** Temaflaten viser en
miniatyrkomposisjon (eksemplet, § 15.6 A) tegnet med de samme komponentene som stage, miniatyrbilder,
presentasjonsmodus og headless rendering bruker (`SlideView` med
`ZoneContentView` og `ZoneFitBox`), aldri en løs etterligning. Komposisjonen er
en vanlig innholdsslide med en venstrejustert slidetittel «Slidetittel» og uten
fremdriftsindikator, bygd av domenets egne fabrikker:

- **venstre:** et kort med tittel, tittel «Tittel», innhold først en aksent
  «Aksent» og så brødteksten «Slik ser brødtekst ut.»;
- **høyre:** en sone delt i to – øverst en beholder med «Her er mer
  brødtekst.», nederst et kort uten tittel med «Og her er atter mer
  brødtekst.».

All tekst i kortene er midtstilt både vannrett (`textAlign: 'center'`) og loddrett
(`verticalAlign: 'middle'`). Komposisjonen tegnes i dekkets gjeldende tema og
forsidens farger, så fonter, størrelser, luft, skygger, aksentformatering og
kortutseende er nøyaktig det slidene får. Den ligger i en `BoundedPreview`, så
den alltid er helt synlig i et avgrenset område – den krymper med vinduet og
scroller eller klippes aldri. Tekst som ikke får plass i normal størrelse
forminskes av `ZoneFitBox` slik den ville blitt på en slide; forhåndsvisningen
viser ikke den oransje markeringen, som er redigeringshjelp og ikke resultat.

Slidetittelen tegnes av sliden selv, så den står som ren tekst eller pille slik
temaet tegner den (§ 8), med logoen der dekket har den. Under komposisjonen står
inndelingspillen på forsidens bakgrunn og i forsidens aksent, tegnet av den
samme komponenten som slidene bruker (`TitlePill`). Valget av slidetittelens
utseende gjøres i Utforming-fanen under «Slidetittel», med små
forhåndsvisninger som etiketter, slik som for «Kort med tittel».

Komposisjonen lagres aldri og er ikke en del av dokumentet.

---

## 15.2\. Logo

> Logo på samme rad som slidetittelen i øvre hjørner (`slides.titleRow`): se § 15.6 E (implementert, skjema v29).

En presentasjon kan ha **én logo**, og den er en del av temaet:

```ts
type LogoSectionVisibility = 'none' | 'front' | 'all'
type LogoSectionPlacement = 'above' | 'below'
type LogoSlidePosition =
  | 'top-left' | 'top' | 'top-right'
  | 'left' | 'right'
  | 'bottom-left' | 'bottom' | 'bottom-right'

type ThemeLogo = {
  assetId: string
  /** Filens bredde delt på høyden, lest fra filen når den settes som logo. */
  aspect: number
  sections: { visibility: LogoSectionVisibility; placement: LogoSectionPlacement; height: number }
  slides: { visible: boolean; position: LogoSlidePosition; height: number }
}

type PresentationTheme = {
  // … som før
  /** Fraværende betyr ingen logo. */
  logo?: ThemeLogo
}
```

`logo` er valgfri, slik at et dekk uten logo er byte-identisk med et dekk fra før
feltet fantes, og gamle presentasjoner tegnes uten noen synlig endring.

### Filen

- Opplasting går gjennom `assetIngress` og SVG-rensingen, nøyaktig som et bilde i
  en sone. De samme formatene er tillatt, også SVG. Det finnes ingen egen eller
  svakere vei inn.
- Filen er en vanlig `AssetRef` i `presentation.assets`. Proporsjonene er filens
  `width`/`height` og endres aldri. De kopieres inn i temaet som `aspect` når
  filen settes som logo, så geometrien trenger bare temaet og slidene – også i
  et delt øyeblikksbilde og i en temamal. Bare **én** størrelse lagres per
  gruppe (`height`, i logiske enheter), og bredden følger av forholdet.
- Logoen er et asset-*bruk* på lik linje med en sone. Én funksjon
  (`themeAssetIds`) sier hvilke filer temaet bruker, og de sentrale
  traverseringene leser den: `usedAssetIds` (og dermed opprydding av ubrukte
  filer og nektet sletting), `deckAssetIds` (slidenes filer pluss temaets) for
  publiserte snapshots og `pageAssetIds` for headless rendering, `remapAssetIds`
  ved import, duplisering og innliming, `dropAssetIds` når en fil ikke kan tas
  med, sammenslåing av like filer og `validate_presentation`. Ingen av dem får
  en egen, parallell logovei.
- Standardtemaet for nye presentasjoner bærer aldri logoen: en ny presentasjon
  har ingen filer. Temamalene (§ 15.4) tar med en egen kopi.

### To grupper innstillinger

**Inndelinger** (forsiden og senere inndelinger): visning `none` / `front`
(bare forsiden) / `all`, og plassering over eller under overskriften. Logoen er
alltid vannrett midtstilt.

- *Over:* logoens sentrum ligger midt mellom slidens øvre kant og overskriftens
  øvre kant.
- *Under:* sentrum ligger midt mellom slidens nedre kant (eller oversiden av
  fremdriftsindikatoren der den vises) og underkanten av overskriften – eller av
  underoverskriften når den er i bruk.
- Overskrift og underoverskrift flyttes aldri av logoen.

**Vanlige slides** (innholdsslides, også de avledede referanseslidene): av/på
og én av åtte plasseringer. Miniappsider og QR-siden får ingen logo: en miniapp
fyller hele sliden når den kjører, og QR-siden er en egen, fast side.

- *Øverst* (venstre, midt, høyre): en vannrett stripe reserveres øverst. Tittel
  og hovedsone flyttes ned, og hovedsonen blir lavere.
- *Venstre/høyre, loddrett midtstilt:* tittelen står der den står; bare
  hovedsonens bredde og plassering endres.
- *Nederst* (venstre, midt, høyre): en stripe reserveres mellom hovedsonen og
  fremdriftsindikatoren. Tittelen påvirkes ikke, og indikatoren flyttes eller
  overlappes aldri.
- Slides uten tittel følger de samme reglene; stripen øverst tar da plassen fra
  hovedsonen alene.
- Reservert plass følger ett-gap-regelen: én global luft mellom logoen og det
  den står ved siden av, og slideinnrykket mot kanten.

### Geometri

All logogeometri beregnes i domenet, deterministisk og i 1600 × 900:
`src/domain/logo.ts` beregner logoens rektangel og reservasjonen, og
`computeSlideGeometry` / `computeSectionGeometry` tar reservasjonen inn via sine
`GeometryOptions`. Det finnes ikke noe eget system for sonegeometri eller
teksttilpasning ved siden av.

Logoen skal aldri gå utenfor sliden, overlappe overskrift, underoverskrift eller
fremdriftsindikator, eller gjøre hovedsonens geometri ugyldig.

**Én størrelse per gruppe.** Alle inndelinger som omfattes deler én størrelse og
plassering, og alle vanlige slides deler én. Største lovlige størrelse beregnes
derfor på tvers av **alle** berørte slides (`logoLimits(deck)`),
ikke bare den som vises: den er den minste av hver enkelt slides grense.
Grensen for en vanlig slide er det som lar hovedsonens tre fortsatt oppfylle
**hard** minimumsstørrelse (§ 7); tekst som da ikke får plass i normal størrelse
forminskes med de eksisterende mekanismene (§ 7 og § 17: en person nektes aldri en endring fordi innholdet ikke får plass).
En agent måles strengt som før.

En lagret størrelse er et ønske; det som tegnes er `min(lagret, største lovlige)`.
Er største lovlige mindre enn `LOGO_MIN_HEIGHT`, tegnes logoen ikke i den
gruppen, og temaeditoren sier det. Grensen for vanlige slides tar alltid med en
tom slide med tittel, så referanseslidene alltid har plass.
Når innholdet senere endres – en underoverskrift legges til, en tittelsone slås
på – tegnes logoen derfor mindre i stedet for å overlappe, uten at dokumentet
skrives om.

Logoen tegnes overalt et dekk tegnes: editor, miniatyrbilder,
presentasjonsmodus, delte presentasjoner og headless forhåndsvisning. Håndtak
vises bare i editoren.

---

## 15.3\. Direkte manipulering av logoen

- **Flytte:** logoen dras i stage, men slippes aldri fritt. Pekerens posisjon
  velger den nærmeste lovlige plasseringen; med en liten hysterese, så den ikke
  hopper fram og tilbake nær grensen mellom to. Logoen, tittelen og hovedsonen
  animerer kort og samtidig til ny plassering.
- **Størrelse:** håndtak i kanter og hjørner. Bort fra sentrum forstørrer, mot
  sentrum forminsker, forholdet bevares, og forstørring stopper ved største
  lovlige størrelse.
- Under dra vises en forhåndsvisning uten lagrede dokumentendringer. Slipp er
  **én** angrebar operasjon; avbrutt dra (Escape, tap av peker) tilbakestiller.
- Draget bruker `@dnd-kit/core`-oppsettet editoren allerede har, og tar hensyn til
  stageskalering og eksisterende dra-operasjoner.
- En endring på én inndeling gjelder alle inndelinger som omfattes; en endring
  på en vanlig slide gjelder alle vanlige slides.
- Temaeditoren tilbyr de samme plasserings- og størrelsesvalgene, så alt kan
  gjøres uten å dra.

**Slik er det løst.** All utregning ligger i `src/domain/logo.ts` ved siden av
geometrien fra § 15.2: `logoMoveTargets` (de lovlige plassene på siden, med
sentrum slik logoen faktisk ville tegnes der – en plass uten rom for
minstemålet er ikke med), `nearestLogoTarget` (nærmeste plass, med
`LOGO_MOVE_HYSTERESIS`), `resizedLogoHeight` og `logoGrowth` (hvor mye en kant
flytter seg når logoen vokser – ½ på en akse der den er midtstilt, så
håndtaket følger pekeren). Stagen legger forslaget over dekkets logo for
stagen alene (`LogoDragScope` i `src/ui/editor/LogoHandles.tsx`), så tittel og
soner flytter seg med mens miniatyrbildene står. Håndtakene vises når pekeren
er over logoen, etter et trykk på den (berøring) og mens den dras; er logoen
liten på skjermen, står bare hjørnene. Et håndtak på en kant som står fast mot
siden (for eksempel høyre og nedre kant når logoen står nederst til høyre),
tilbys ikke (`logoHandlesFor`): det ville blitt stående mens logoen vokste
vekk fra det.

---

## 15.4\. Temamaler

En **temamal** er en egen maltype, adskilt fra layoutmalene (§ 29,
`slaids_templates`). Den er et uavhengig øyeblikksbilde av:

1. alle innstillingene i temaeditoren;
2. forsidens bakgrunnsfarge og aksentfarge;
3. logofilen med alle innstillinger for visning, plassering og størrelse.

Den inneholder aldri tekst, slides eller sonetrær.

**Mine maler og Delte maler.** En mal er enten privat (bare eieren ser, bruker og
sletter den) eller delt (alle aktive Slaids-brukere ser og bruker den; alle aktive
brukere kan opprette delte maler; bare den som opprettet en mal kan endre eller
slette den).

**Lagring.** Egne tabeller med `slaids_`-prefiks (`slaids_theme_templates`) og et
eget, privat Storage-område for logoer i maler. RLS bygger på Supabase Auth og
`slaids_is_active_user()` (§ 43.1). Ingen bildefil lagres som base64 i malens
JSON. I lokal modus (Dexie) finnes den samme modellen i egne tabeller. Ingen
andre appers objekter i det delte Supabase-prosjektet berøres.

**Bruk av mal.** Temaeditoren viser Mine maler og Delte maler med en enkel
forhåndsvisning, lar brukeren bruke en mal, lagre gjeldende tema som ny mal (navn
og synlighet), endre og slette egne maler – uten et stort kontrollpanel.

- Å bruke en mal er én angrebar operasjon som setter temaet, forsidens to farger
  og logoen.
- Logoen **kopieres inn i presentasjonens eget fillager** og får sin egen
  `AssetRef`. Kopien går gjennom `assetIngress` og eksisterende deduplisering, og
  presentasjonen virker videre selv om malen eller presentasjonen malen ble laget
  fra, slettes. En operasjon som feiler halvveis rulles tilbake.
- En senere endring i en mal endrer aldri eksisterende presentasjoner.

**Standard for nye presentasjoner.** «Bruk som standard for nye presentasjoner»
blir et valg på en mal, ikke en egen mekanisme ved siden av: brukeren peker ut én
mal som standard (lagret per bruker, ikke i nettleseren), og et nytt dekk starter
i den. Et tema som allerede er lagret som lokal standard, fortsetter å virke til
brukeren velger en mal – bakoverkompatibelt, og uten at to standarder kan gjelde
samtidig.

**Slik er det løst.**

- *Modellen* står i `src/domain/themeTemplate.ts`: `ThemeTemplateContent` er
  `{ theme, front, logo }`, der `theme` er temaet uten logo, `front` forsidens to
  farger og `logo` filens beskrivelse (`AssetRef` uten id) og innstillingene
  (`ThemeLogo` uten `assetId`), eller `null`. Innholdet kontrolleres av
  `themeTemplateContentSchema` ved hver lesing og skriving, og temaet legges
  over dagens standardverdier, så en eldre mal får nye innstillingers standard
  i stedet for å bli ugyldig.
- *Å bruke en mal* er domenekommandoen `applyThemeTemplate`, som setter temaet,
  forsidens farger (med de samme kommandoene som temaeditoren) og logoen, og
  kontrolleres med `guardThemeChange` – det samme spørsmålet som `setTheme`
  stiller, så en agent avvises og en person slipper gjennom som ellers.
  `ui/editor/themeTemplates.ts` henter logofilen, kopierer den inn gjennom
  `storeUploadedFile` (`assetIngress`, SVG-rensing, deduplisering) og kjører
  kommandoen i samme angresteg som filen registreres
  (`ui/editor/placeStoredAsset.ts`, som logoopplastingen også bruker). Avvises
  steget, eller er en annen presentasjon åpnet i mellomtiden, tas kopien
  tilbake – aldri en fil presentasjonen hadde fra før.
- *Lagring* er grensesnittet `ThemeTemplateRepository`, ved siden av
  `SlaidsRepository` slik delingen er det. I Supabase: tabellen
  `slaids_theme_templates` og den private bucketen `slaids-theme-templates`
  med stien `<eier>/<mal>/logo`, låst til eieren med en `check`. Filen lastes
  opp før raden og tas tilbake om raden avvises; ved sletting går raden før
  filen. Logoen i en delt mal kan leses av alle aktive brukere, resten av
  bucketen bare av eieren. Malens JSON kan ikke bære `;base64,` og er høyst
  64 kB. I Dexie: tabellene `themeTemplates` og `themeTemplateLogos`
  (databaseversjon 3).
- *Standardmalen* er `UserSettings.defaultThemeTemplateId`
  (`slaids_user_settings.default_theme_template_id`, med `on delete set null`;
  i Dexie tømmes valget i samme transaksjon som malen slettes). Velges en mal,
  glemmes standardtemaet i nettleseren (`clearDefaultTheme`), så to standarder
  aldri gjelder samtidig. Knappen «Bruk som standard for nye presentasjoner» i
  temaeditoren er erstattet av stjernen på hver mal og et avkrysningsfelt når
  en mal lagres. Et nytt dekk opprettes og lagres som før, og får deretter
  standardmalen (`startInThemeTemplate`); går det ikke, beholdes dekket i
  standardtemaet med en melding.
- *I temaeditoren* (`ThemeTemplates.tsx`) står Mine maler (private) og Delte
  maler (alle delte, egne merket «Din») med en liten forhåndsvisning: forsidens
  farger, «Aa» i titlenes font og logoen.
- *Å endre en mal* skjer der temaer endres, ikke i et eget malredigeringsvindu.
  Blyanten på en egen mal bruker malen på den åpne presentasjonen (ett
  angrebart steg) og åpner et lite skjema for navn og synlighet; resten av
  temaeditoren endrer temaet som ellers, og forhåndsvisningen viser det.
  «Lagre i malen» (i dialogens bunn, alltid synlig) skriver øyeblikksbildet av
  presentasjonens tema over malen med samme id, så standardvalget og de delte
  brukerne følger med. «Avbryt» setter presentasjonens tema, forsidens farger
  og logo tilbake slik de var (`restoreTheme`, ett angrebart steg; logofilen
  ligger fortsatt i fillageret). Lukkes dialogen midt i en endring, spørres
  det om endringene skal lagres i malen. Presentasjoner som har brukt malen
  før, endres ikke. Tilstanden står i `ui/editor/useThemeTemplateEdit.ts`;
  reglene i `ui/editor/themeTemplates.ts` (`updateThemeTemplateFromDeck`).
  Mens en logo lastes opp, en font lastes eller en annen mal tas i bruk,
  venter «Lagre i malen» og «Avbryt», så malen aldri lagres uten det som var
  på vei. Lageret har `updateThemeTemplate`: i Supabase får en ny logo sin egen
  sti (`<eier>/<mal>/logo-<utgave>`), raden pekes dit i én oppdatering, og den
  gamle filen slettes etterpå; avvises raden, slettes bare den nye. En gammel
  fil skrives aldri over, så raden og filen kan ikke sprike, heller ikke ved
  to lagringer samtidig. Oppdateringen gjelder bare raden slik den nettopp ble
  lest (`updated_at`); er malen lagret et annet sted i mellomtiden, er det en
  konflikt. Migrasjonen `20261113090000_slaids_theme_template_logo_versions.sql`
  lar `logo_path` ha en utgave, fortsatt bare i eierens mappe for malen. I
  Dexie er det én transaksjon. Agentene kan ikke lagre eller endre maler; de
  ser den endrede malen i `list_theme_templates`.
- *Migrasjonen* er `20261111120000_slaids_theme_templates.sql`, med
  tilbakerulling i `supabase/rollback/` og tilgangstester i
  `supabase/tests/access.test.ts`.

**Agent-API.** Temaets felt eksponeres for agentene gjennom de samme kontraktene
som i dag (`set_theme`, `get_presentation`); nye felt og operasjoner (logo, maler)
legges til i Agent Core først og speiles i REST og MCP, med de samme reglene som
editoren. Hver PR sier eksplisitt om ChatGPTs Slaids Dev MCP-tilkobling må
oppdateres.

## 15.5\. Integrasjon: logoen i alle filveier og agentflaten

**Slik er det løst (etappe 5).** Logoen er en vanlig fil i presentasjonen som
står i temaet i stedet for i en sone. Hver vei som spør «hvilke filer bruker
dette dekket?», går derfor gjennom de samme hjelperne, og de ser temaet:

| Vei | Hvordan logoen er med |
| --- | --- |
| Opprydding og sletting (`usedAssetIds`, `pruneAssets`, `removeAsset`) | Logoen regnes som brukt og kan ikke slettes mens den er logo. |
| Deling og headless (`deckAssetIds`, `pageAssetIds`) | Det delte øyeblikksbildet og hver rendret side tar med logoen. |
| Kopiering, import og innliming (`remapAssetIds`) | Logoen pekes om til kopiens egen fil. |
| Avvist fil ved import (`dropAssetIds`) | Logoen tas ut av temaet; resten av dekket kommer inn. |
| Sammenslåing av like filer (`mergeDuplicateAssets`) | Logoen pekes om til filen som blir stående. |
| Bildeoptimalisering (`assetOccurrences`, `replaceAssetUses`) | Logoen er en egen forekomst (`logo`) som dimensjoneres som om den kunne fylle en hel slide i sin egen form, og aldri beskjæres – heller ikke når den samme filen fyller en bildesone. Byttes filen ut, følger logoen med og tar den nye filens form. |
| Skjemamigrering | `logo` er valgfri. Et dokument uten logo har ingen filer i temaet og nøyaktig den samme geometrien som før. |

En `.slaids`-fil er én presentasjon, og temaet med logoen følger med som en del
av den. Temamalene hører til kontoen (og kan være delt med andre), så de tas
ikke med i filen: ellers ville hver import lage en ny kopi av hver mal.

**Agentene** har de samme reglene som editoren, gjennom de samme kommandoene:

- `set_theme_logo` setter, flytter eller fjerner logoen
  (`setThemeLogo`/`updateThemeLogo`/`removeThemeLogo`). Fil og plassering kan
  gis i ett kall og blir ett steg. Høyden er et ønske; svaret sier hvor stor
  logoen faktisk tegnes (`drawnHeight`). Filen lastes opp først med
  `upload_asset` eller `create_svg_asset`.
- `list_theme_templates` gir egne og delte maler, med `isDefault` for brukerens
  standardmal.
- `apply_theme_template` bruker en mal med `applyThemeTemplate` og kopierer
  logoen inn gjennom den samme døren som `upload_asset` (scopes
  `presentations:write` og `assets:write`). Malen prøves først uten å skrive,
  så en avvisning lagrer verken filen eller temaet; feiler selve bruken etter
  at filen er lagret, tas en ny fil tilbake.
- Å lage og slette maler er editorens sak. `create_presentation` gir standardtemaet,
  og beskrivelsen ber agenten bruke standardmalen med `apply_theme_template`
  rett etterpå, slik editoren gjør med nye presentasjoner.
- Nye feilkoder: `THEME_TEMPLATE_NOT_FOUND` (404) og
  `THEME_TEMPLATES_UNAVAILABLE` (501).

---

## 15.6\. Ny temaarbeidsflate og utvidede temavalg (4.12.2026)

**Status: implementert 4.12.2026** (PR #203, #204, #209, #205 og #213; akseptkontrollen står under G). Formulert av ChatGPT
på grunnlag av eierens bestilling og godkjente designforslag. Denne
paragrafen erstatter motstridende eldre krav i §§ 8, 8.6, 13.3,
14.3–14.4, 15–15.5, 22, 44 og 44.6. Eksisterende arkitektur og øvrige
invariants består. Oppdater berørte paragrafer og README til faktisk
løsning under implementeringen, slik at spesifikasjonen igjen er entydig.

### A. Temaarbeidsflaten

- Erstatt temamodalen med en ikke-modal, høydejusterbar arbeidsflate
  nederst under gjeldende slide. Behold Presentasjon → Tema. Fjern
  hele den eksisterende statuslinjen permanent (Slide x av y,
  Ctrl + E for soneredigering og Hurtigtaster). Hurtigtaster finnes
  i Verktøy. Behold nødvendige funksjoner som ikke tilhører denne
  linjen, herunder autosave og tydelig redigeringsmodus.
- Gjeldende slide skaleres proporsjonalt til gjenværende plass, aldri
  beskjæres. Navigasjon mellom slides fungerer med åpent tema.
  Endringer vises direkte i gjeldende slide, med eksisterende
  kommandoer, fit, fontinnlasting og undo/redo. En avsluttet
  sliderbevegelse er ett angresteg, avbrutt drag avbryter utkastet.
  Lukking beholder endringene; angre virker også etter lukking.
  En knapp viser midlertidig temaet fra åpningstidspunktet uten å
  endre dokumentet eller historikken.
- Behold en standardisert, ikke-lagret eksempelslide med ekte renderer
  (§ 15.1), nå som en liten skjerm som stikker opp til venstre over
  temaflaten. Tilpass filmstripe og Ny slide-knappen ved behov.
  Eksempelet skal ikke dekke vesentlig del av gjeldende slide, kan
  skjules/vises uavhengig, og skalerer i lave vinduer. Vis slidetittel,
  begge korttyper, aksent, brødtekst og egnet eksempel på
  seksjonspiller og logo. Ingen separat etterligning av renderer.
- Seks faner: **Maler** (velg, lagre, administrer, standard);
  **Logo** (fil, størrelse, plassering, forhold til tittel);
  **Utforming** (slidetittel, kort med tittel, luft, eksisterende
  layout-/radieinnstillinger, fremdrift); **Skrift** (familier,
  størrelser/skala, relevante skriftegenskaper, eksempler);
  **Farger** (forsidens bakgrunn, aksent, alle eksisterende fyll-
  og gradienttyper, relevante fargevalg); **Effekter** (skygger og
  bakgrunnseffekter). Bevar alle eksisterende temainnstillinger.
  Farger er fortsatt seksjonsvise (§ 8.5): fargefanen endrer
  forsidens farger, ikke øvrige seksjoners eksplisitte farger;
  gjeldende slide viser faktisk arvet/overstyrt farge. Angi tydelig
  hvilken seksjon fargekontrollene gjelder.
- Kompakte, visuelt avgrensede grupper side om side på desktop,
  primært horisontal overflow i fanen, ikke hele appen. Faner og
  lukking alltid tilgjengelige. Tilbakestilling per egnet gruppe
  med undo. Gjenbruk eksisterende kontrastberegning for diskret
  lesbarhetsadvarsel, også ved gradienter og transparens.
- Compact: høydejusterbar og sammenfoldbar bunnmeny, eksempel skjult
  som utgangspunkt men tilgjengelig; vertikal rulling i valgt
  fane, horisontal fanerekke ved behov, sammenleggbare grupper,
  berørings-/tastaturvennlige kontroller og tallfelt. Ingen viktig
  funksjon krever dragging eller hover. Bruk eksisterende compact/
  coarse-avgjørelse og viewport (§ 44.5). Bevar åpen fane og panel
  ved navigasjon, rotasjon, skjermtastatur og skjellbytte. Husk
  sist valgte fane og eksempelvisning som UI-preferanser, ikke
  dekkdata. Sammenfolding er ikke lukking.
- Samme arbeidsflate ved opprettelse: dagens titteldialog lager
  dekket og åpner temaet direkte i editoren. Ingen egen variant.
  Andre dialoger som gradienteditoren kan fortsatt være modale.
- *Endret av eieren 4.12.2026 (erstatter «Behold Presentasjon → Tema»,
  lukking og eksempelets plass over):* Flaten står alltid nederst og
  kan ikke skjules helt; den er sammenfoldet til fanerekken som
  utgangspunkt og åpnes ikke lenger fra Presentasjon-menyen. På stor
  skjerm folder den seg animert ut når pekeren kommer over den
  sammenfoldet, og sammen igjen når pekeren går ut; en knapp slår
  dette av, så den bare åpnes og lukkes for hånd. Eksempelet er skjult
  som standard og vises, omtrent fire ganger større enn før, til høyre
  over Eksempel-knappen. «Gjenopprett» setter temaet tilbake til
  tilstanden da presentasjonen ble åpnet. I det kompakte skallet er et
  åpent panel den store flaten: temaflaten står da bare som fanerekken
  under det (en fane folder den ut og lukker panelet), og er det bredt
  nok, står navn, faner og knapper på én rad.

*Løsning:* `src/ui/editor/theme/`. `ThemeWorkspace` tegnes av begge skallene
der statuslinjen stod (som er fjernet; sidenummeret står i filmstripen).
Tilstanden (fane, høyde per skall, sammenfoldet, kikk, pekervalg, eksempel
per skall, lukkede grupper, bildet av temaet da presentasjonen ble åpnet)
står i en egen liten butikk (`themeWorkspaceStore.ts`), så den overlever
skallbytte og navigasjon; editoren knytter flaten til dekket når det lastes
(`attach`) og løser den når editoren lukkes (`detach`). Fane, høyde og
pekervalg huskes med `prefs.ts`; eksemplet skjules når et dekk åpnes og når
flaten foldes sammen. Et kikk (pekeren over en sammenfoldet flate) legger
flaten over sliden med negativ toppmarg, så sliden står stille; et trykk på
en fane eller pilknappen folder den fast ut, og da tar den plass fra sliden.
Pekeren som går ut, folder den sammen etter et kort opphold. På stor skjerm
står fanerekken nederst i flaten og valgene over den (`column-reverse`, samme
rekkefølge i dokumentet), så flaten vokser oppover fra rekken og knappene står
stille under pekeren mens den glir (sak #252). Høyden begrenses
så sliden alltid beholder minst 30 % av plassen. Fanene er en liste (`themeTabs.ts` +
`tabs/`) av små grupper (`ThemeGroup`, med tilbakestilling per gruppe via
`themeChange.ts`), så en ny gruppe er én komponent og én linje i sin fane.
Endringer går gjennom `setTheme` med `HUMAN_EDIT`; «Opprinnelig» er et utkast
(`showPreview`) av `applyThemeTemplate` med temaet fra åpningen; knappen står
i fanerekken, så den kan slås av også når flaten er sammenfoldet, og utkastet
ryddes når editoren lukkes. «Gjenopprett» er `restoreTheme` med det samme bildet, ett
angrebart steg. Et gjenopprettingspunkt (også det «Avbryt» i en malendring
bruker) holder logofilen sin hel i editoren (`retainAssets`), så en
bildeoptimalisering ikke beskjærer eller sletter den, og følger filer som er
byttet ut uten angresteg (`assetReplacements`). Er logofilen slettet for godt,
settes resten av temaet tilbake uten logo, og personen får beskjed. Arbeid som fortsatt endrer temaet (skrift eller logo som lastes),
meldes med `useThemeTask`, så «Lagre i malen» venter på det også om fanen
byttes. Eksemplet (`ThemeExample`) er `ThemePreview` i en skjerm til høyre
over flaten, på samme side som Eksempel-knappen (på stor skjerm står knappen
nederst i fanerekken, med valgene mellom), fire filmstripebredder bred så langt
vinduet tillater, og lavere i lave vinduer.

### B. Skriftvelger og Google Fonts

- Tilby hele tilgjengelige Google Fonts-katalogen, ikke bare dagens
  kuraterte utvalg. Bevar lokale skrifter og gamle font-id-er.
  Hent metadata fra Google Fonts Developer API eller en oppdatert
  felles katalog bygget fra denne. Cache, oppdater, håndter feil
  og behold kjent utvalg ved katalogfeil. Ingen hemmelig nøkkel i
  klienten; ikke hent alle fontfiler.
- Egen søkbar velger med sans-serif, serif, display, monospace,
  håndskrift og øvrige faktiske katalogkategorier; filter for
  skriftsystem/tegnstøtte (latin som praktisk utgangspunkt,
  andre skriftsystemer fortsatt tilgjengelige), alfabetisk/
  popularitetssortering, favoritter og nylig brukte. Vis navn
  og representativ tekst i hver skrift, også norske bokstaver.
  Last kun synlige/valgte skrifter, med begrenset samtidighet,
  caching og forståelig lastestatus/feil. Ikke presenter en
  reservefont som om den var den valgte.
- Én felles familie kan styre all typografi, med individuelle
  overstyringer for titler, korttitler og brødtekst. Bevar tidligere
  heading/body-semantikk og hierarki ved migrering. Ingen fontvalg
  per slide; gjenbruk fontScale og eksisterende typografiske
  tokens. Vis representativ tittel og brødtekst i skriftfanen.
  Reelt tilgjengelige vekter der det er relevant; frie variable
  fontakser er ikke nødvendig i denne etappen.
- Last nødvendige fontfiler før commit/fit og PDF-eksport; vis
  faktiske feil. Felles validerbare font-id-er og innlasting for
  editor, deling, headless rendering, PDF og agent. Behold
  garanterte agentfontvalg (§ 44) og ikke påstå at nye familier
  er garanterte uten pålitelig estimat og headless innlasting.
  Avklar skalerbar oppdagelses-/valideringskontrakt for nye
  agentvalg fremfor tusenvis av enumverdier per kall. Ingen
  vilkårlige font-URL-er eller stille fallback i agentpreview.
  Dokumenter begrensninger eksplisitt.

### C. Skygger

Behold global av/på og eksisterende omfang (kort, bilder, piller,
miniapp-rammer og øvrige boksskygger); utvid med uskarphetsradius,
spredning, vannrett og loddrett forskyvning (begge fortegn), farge
og opasitet. Tekstskygger for lesbarhet er uendret. Kompakte
kontroller, tallfelt, fargevelger og synlig eksempel. Fastsett
hensiktsmessige felles intervaller i logiske slideenheter, så
utseendet skaleres med sliden. Av beholder verdiene. Migrer gamle
dekk og maler til eksakt dagens aktive skygge eller ingen skygge.
Én avledning i metrics/rendering; ingen påvirkning på geometri/fit.

*Løsning:* `theme.boxShadow` (`src/domain/boxShadow.ts`), ved siden av
bryteren `boxShadows`. Felles grenser for alle innganger: uskarphet 0–64 px,
spredning −32–32 px, forskyvning −64–64 px hver vei og opasitet 0–100 %;
editoren går i hele px og hele prosent. Standard er x 0, y 5, uskarphet 16,
spredning 0, svart og 28 %. `boxShadowCss` tegner hovedskyggen og under den en
kontaktskygge avledet av den (forskyvning og spredning × 0,2, uskarphet × 3/16,
opasitet × 5/7, tonet inn med uskarpheten opp til 16 px). Standardverdien gir
dermed nøyaktig den gamle tolagsskyggen, og en skarp skygge får ett lag. Gamle
dekk og maler får standardverdien. Effekter-fanens gruppe «Skygger» har
bryteren, et eksempel i slidens målestokk, fem glidebrytere med tallfelt og
fargevelgeren; agentens `set_theme.boxShadow` er delvis.

### D. Bakgrunnseffekter og fellesjustering

- Fire eksisterende grupper (§ 14.4): Kortbakgrunn,
  Korttittelbakgrunn, Tittelpiller, Aksentformatering. Tre
  uavhengige felleskontroller: opasitet 0–100 % i trinn på
  10 prosentpoeng; bakgrunnsuskarphet 0, 1, 2, 4, 8, 16, 32
  logiske px; bakgrunnslysstyrke 100–200 % i trinn på
  10 prosentpoeng. Lysstyrke forblir multiplikativ, ikke blanding
  med hvitt. Nøytrale verdier 100 %, 0 px, 100 %. Bruk samme
  trinn i slidere/tallfelt og relevante per-elementredigerere.
- Én fellesverdi per egenskap, selvstendig kobling per gruppe
  **og** egenskap. Koblede kontroller er deaktivert og viser
  effektiv fellesverdi, med aktiv lenke-/brutt-lenke-knapp
  og tilgjengelig tekstetikett. Frikobling starter på gjeldende
  verdi, gjenkobling overtar fellesverdien. Fellesjustering
  endrer kun koblede verdier, ikke frikoblede eller eksplisitte
  enkeltkortoverstyringer. Nye temaer er nøytrale og koblet.
- Én kanonisk modell for fellesverdi og arv/overstyring, ikke
  kopier fellesverdiene inn i tolv felter. Avklar tidligere
  aksentarv fra tittelpillene og per-kort-arv. Migrer eksisterende
  effektive verdier tapsfritt med deterministisk fellesverdi,
  koble passende verdier og behold avvik frikoblet; respekter
  tidligere eksplisitte overstyringer. Bevar alle lovlige gamle
  verdier utenfor nye intervaller/trinn (inkludert lysstyrke
  under 100 %/over 200 % og blur over 32 px) til aktiv justering,
  også ved lagring, angre og import. Vis slike verdier tydelig.
  Skille validering av eldre dokumentdata fra nye aktive valg.
  UI og REST/MCP skal ha konsistent semantikk for endring og arv.
- Tydelige fieldsets, kompakte kontroller og synlig koblingsstatus.
  Bevar eksisterende lagrekkefølge, kontrast, per-kort-arv,
  mesh-animasjonsfase, reduced motion og eksportbegrensninger.
  Samme innstillinger betyr ikke nødvendigvis samme visuelle
  effekt i nestede flater.

### E. Kantforankrede tittelpiller og logo

- Slidetittel får tre varianter: ren tekst, frittstående pille
  (dagens), kantforankret pille. Ved venstre-/høyrejustering
  går kantforankret fyll til slidens ytterkant; bare den
  innvendige enden er avrundet. Teksten beholder innrykk som
  tilsvarende ren tekst, med innvendig pillepolstring. Fyllet
  kan strekke seg utenfor tittelsonen og klippes ved slidegrensen,
  uten å endre øvrige soners bredde. Samme renderer, gradient/
  kontrast/effekter og fit. Dagens énlinjeinvariant består.
  Ved midtstilt tittel tegnes frittstående pille og UI forklarer
  dette; stil er global, justering lokal.
- Øvre venstre/høyre logo kan velges på samme linje som
  slidetittelen eller i dagens egen stripe; behold øvrige
  posisjoner og inndelingslogoens regler. Eksisterende dekk
  beholder egen stripe. Tittelrommet innskrenkes på logosiden
  med ett gap mellom dem. Midtstilt tittel sentreres i resterende
  rom, ikke hele sliden. Felles rad kan bli høyere hvis logoen
  krever det, men reserver bare nødvendig høyde.
- Kantforankret tittel og logo på samme side kan aldri dele rad.
  Globalt temavalg, lokal titteljustering: behold preferansen
  om samme rad, bruk egen stripe på inkompatible slides og
  forklar avviket i UI. På kompatible slides gjelder valget
  fortsatt. Midtstilt eller motsatt justering kan dele rad.
  Slide uten tittel beholder eksisterende øvre logoreservasjon.
- Logo, tittelrom, fit, hovedsone og største lovlige størrelse
  beregnes felles i logo.ts/geometry.ts. Kontroller alle berørte
  slides; ett-gap-regel, brede/smale logoer, tomme/lange titler,
  direkte manipulering, hard minimumsgeometri og gjeldende
  HUMAN_EDIT-/agentregler. Ingen overlapp eller tap av synlig
  innhold. Ingen parallell geometrimotor.

**Løsning (skjema v29).** `SLIDE_TITLE_STYLES` er `text`, `pill` og
`edge-pill`; `ThemeLogo.slides.titleRow` er ønsket om rad (påkrevd, `false`
for alle dekk og maler fra før). `computeSlideGeometry` leser tittelens
justering fra sliden selv (`titlePlacementOf`), og `computeTitleRect`,
`computeMainRect` og `computeTitleLineRect` tar justeringen i stedet for et
ja/nei, så rad, stripe og kantpille avgjøres ett sted for alle lesere.
`LogoReservation.titleRow` bærer logoens side og bredde; en slide som kan dele
rad (`canShareTitleRow`), får raden `max(tittelsone, logo)` høy med begge
midtstilt i den, og tittelsonen er smalere med logoens bredde pluss ett gap. En
logo på raden tar høyst halve raden (`LOGO_TITLE_ROW_MAX_SHARE`), så tittelen
alltid har plass; ellers tegnes logoen lavere, som før. Kantpillen har
polstring bare innvendig (`titleLineRectIn`) og tegnes av `TitlePill` med
negativ marg ut til kanten. Fit-vakten måler alle slides på nytt når logoens
rad endres. Håndtakene på stagen regner høyden av den samme geometrien
(`resizedLogoHeight` finner høyden der den dratte kanten står ved pekeren, og
`logoHandlesFor` tilbyr bare kanter som flytter seg i høyden logoen har nå), så
en logo lavere enn tittelen vokser opp og ned fra midten av raden, en høyere
står fast mot overkanten, og håndtaket følger pekeren over grensen begge veier.
Temaflaten forklarer avvik: Utforming sier fra når gjeldende slide
har midtstilt tittel med kantpille, og Logo sier hvor mange slides (og om
gjeldende) som får egen stripe. Agent: `slideTitleStyle` i `set_theme`,
`slides.titleRow` i `set_theme_logo`, og `logoSharesTitleRow` per slide i
`inspect_slide`.

### F. Valgfri fremdriftsindikator

- Temavalg i Utforming, på som standard for nye og gamle dekk.
  Fjern tidligere brukerpreferanse om å telle referanseslides
  og dens virkning i rendering. Avledede slides, blant annet
  automatisk genererte referanser og QR-kode, inngår aldri i
  teller eller nevner og viser aldri indikatoren.
- Beregn sentralt fra ordinære slides i dokumentets siderekke,
  inkludert ordinære seksjoner, men ikke forsiden, som aldri viser
  indikatoren (Peder 2026-12-04): første slide etter forsiden 1/N, siste
  N/N = 100 %. Bruk typet sidemodell, ikke tittel eller posisjon
  for å avgjøre avledet. Ordinære spesialsider med eksplisitt
  fullskjermsinvariant (f.eks. kjørende miniapp/video) teller
  fortsatt, uten å legge indikator over interaktivt innhold.
- Ingen reservasjon når indikatoren er av eller siden avledet.
  Ellers behold § 8.6s utforming, gap, tykkelse og animasjon
  og samordne geometri med rendering. Å slå på kan redusere
  hovedsonen: bruk eksisterende geometriregresjons- og
  fit-kontroller for hele dekket, med forståelig avvisning
  ved ulovlig minstegeometri og gjeldende menneske-/agentregler.
  Ingen skjult tekst.
- Ny fremdriftsberegning og endret reservasjon på forside/
  avledede slides er tilsiktet også for eksisterende dekk.
  For øvrige valg skal migrering bevare eksisterende utseende.

### G. Samordning, migrering, API og akseptanse

Koordinatoren leser berørt kode, avklarer felles kontrakt for
temaets datamodell, default, migrering, validering, kommandoer,
fit, rendering og fanegrensesnitt først. A–F er parallelle
arbeidspakker, ikke seks uavhengige temaimplementasjoner.
Koordinatoren eier delte typer/skjema/migreringsversjon,
rotkomponent, geometriintegrasjon og API-kontrakt. Fordel
filansvar eksplisitt; E og F deler geometriavhengigheter, A
integrerer fanene. Små PR-er i integrasjonsrekkefølge som holder
bygg og tester grønne. Ingen konkurrerende skjemaøkninger.

- Test gammel/ny presentasjon, private/delte/standard temamaler,
  lokal og Supabase-persistens, delte snapshots, import/eksport,
  duplisering, undo/redo og assets. Bevar gamle font-id-er,
  skyggestil, effektverdier, arv, logo og øvrige innstillinger.
  Bruk dokument-/malskjema fremfor DB-migrering hvis tilstrekkelig.
  Følg AGENTS.md.
- Oppdater eksisterende Agent Core/REST/MCP (set_theme,
  get_presentation, aktuelle kortkommandoer/inspeksjon,
  temamaler og preview) med felles domeneregler. Delvise
  endringer bevarer utelatte felter; dokumenter arv, nullstilling
  og kompatibilitet. Oppdater verktøyskjemaer, eksempler og docs.
  Test begge adaptere; rapporter hvilke skjemaer er endret og
  behov for oppdatering av ChatGPTs Slaids Dev MCP-verktøyliste
  etter publisering. Ingen ubegrunnede fontgarantier.
- Verifiser samme geometri/utseende i editor, eksempelslide,
  filmstripe, fullskjerm, delte dekk, headless preview og begge
  PDF-veier. Dokumenter eksportavvik; ikke rasteriser hele
  sliden for å gjenskape lokalt filter. Test lange titler,
  ulike logoformat, konfliktkombinasjoner, eldre effektverdier,
  hver kobling, skygger av/på, fontbytte/feil, indikator av/på
  med referanse-/QR-sider og fullskjermspesialsider.
- Produktaksept på vanlig desktop, smalt/lavt vindu og mobil:
  alle faner nås, faktisk slide oppdateres live, eksempelet kan
  skjules, ingen unødig rulling av hele appen, lukking/angring/
  navigasjon fungerer. Test rotasjon, skjermtastatur, fokus,
  tilgjengelighet og berøring. Kjør relevante unit-/integrasjons-/
  e2e-tester, typecheck, lint og build etter AGENTS.md.
  Rapporter faktisk verifikasjon og gjenstående manuell aksept.

*Løsning og akseptkontroll (4.12.2026).* Arbeidet ble flettet i rekkefølgen
#203 (grunnlaget: temamodell v28, migrering, felles kontroller og
agentkontrakt) → #204 (F) → #209 (A, med B, C og D) → #205 (E, skjema v29) →
#213 (bryteren for F i Utforming). Den felles kontrakten står i
`docs/THEME_WORKSPACE_CONTRACT.md`. Kontrollert på `main` etter siste
fletting: typesjekk, lint, bygg, alle enhetstester – blant dem REST/MCP-
paritet, PDF-paritet og agentløkken med ekte rendering – og hele
nettlesersuiten på GitHub. Visuelt er temaflaten sett i 1600 × 1000,
1100 × 640 og på telefon (412 × 892): alle seks faner nås, sliden skaleres
uten å beskjæres, og appen ruller aldri som helhet. Et dekk med kantforankret
tittelpille, mesh-bakgrunn, gjennomsiktige kort, egen skygge, egen skrift for
titlene og fremdriftsindikator ser likt ut i editor, miniatyr og
presentasjon. Gjenstår som manuell aksept: rotasjon og skjermtastatur på en
ekte telefon, og begge PDF-veiene med produksjonens skrifter. Etter
publisering må verktøylisten til Slaids Dev i ChatGPT oppdateres:
`set_theme` (`fonts`, `boxShadow`, `cardEffects`, `slideTitleStyle` med
`edge-pill`, `progressIndicator`), `set_theme_logo` (`slides.titleRow`),
`inspect_slide` (`logoSharesTitleRow`) og det nye `list_fonts`.

---

## 16\. Rich text

Bruk Tiptap/ProseMirror og lagre dokumentet som strukturert JSON, ikke rå HTML.

En overskrift er en pille, og fargeattributtet er `null` når ingen har valgt noe.
Standarden lagres aldri i dokumentet – den kommer fra seksjonen gjennom en
CSS-variabel – slik at «ikke valgt» og «valgte akkurat denne fargen» forblir to
forskjellige dokumenter. Se §8.5.

### Første RichDoc-scope

Støtt minst:

- paragraphs;
- headings med Slaids-kontrollerte nivåer;
- bold;
- italic;
- underline dersom ønskelig;
- bullet lists;
- ordered lists;
- links;
- line breaks;
- justering (venstre/midt/høyre) per blokk, også for et bilde som står
  mellom teksten;
- senere citations og tabeller.

Justering lagres på dokumentet som den samme inline-stilen begge rendringene
skriver, så editoren og sliden ikke kan bli uenige. Innhold justeres også
loddrett (topp/midt/bunn) i feltet det står i; det er en egenskap ved feltet,
ikke ved teksten.

### Standardjusteringen: brødtekst fra venstre, etiketter i midten

Løpende tekst – avsnitt, lister, sitater og tabellceller i et innholdsfelt –
står **venstrejustert** som standard: den leses linje for linje, og en ujevn
venstrekant får hver linje til å begynne et nytt sted. En etikett er det
motsatte tilfellet. En slidetittel, en korttittel, en bildetekst og en
inndelings to linjer er etiketter, og en aksent (overskriftspillen i et felt)
er en linje satt til side fra teksten – de står **midtstilt**, og det samme gjør
et bilde som står mellom teksten. Loddrett starter hvert felt **midtstilt**: et
felt holder noen få linjer i en boks som stort sett er høyere enn dem, og tekst
festet øverst leser som et uhell heller enn som en beslutning.

`DEFAULT_TEXT_ALIGN` (én verdi per blokktype: tekst, aksent, bilde, tittel) og
`DEFAULT_VERTICAL_ALIGN` i `src/domain/constants.ts` er de eneste stedene det
avgjøres, og `drawnAlign` i `src/domain/richdoc.ts` er det ene stedet fravær
blir en verdi. De leses som betydningen av **fravær** – de skrives aldri inn i
nytt innhold. Det er dét som gjør at standarden kan flyttes uten å skrive om ett
eneste lagret dokument, og at et felt noen *har* justert beholder justeringen
sin. Editoren, den statiske rendringen og agentens lesing løser alle fravær
gjennom de samme konstantene.

Tiptaps egen justeringsattributt slår de to spørsmålene sammen, og må derfor
deles opp: verdien man konfigurerer som standard blir både attributtets
skjemastandard *og* den ene verdien hvis stil ikke skrives ut. Begge halvdeler
er gale her.

En skjemastandard er ikke «fravær»: ProseMirror fyller den inn i hver node, og
`editor.getJSON()` skriver den rett ut igjen – så `center` som skjemastandard
ville stemplet `textAlign: "center"` inn i hvert tidligere ujustert avsnitt
første gang noen skrev i feltet, altså akkurat det motsatte av det standarden er
til for. Attributten står derfor på `null`, som er måten dette kodebasen
allerede lagrer «ikke valgt» på – se overskriftspillens farge.

Og stilen skrives ut hver gang, fravær inkludert. Å utelate den ville gjort
editorens markup ulik `RichDocView` sin for nøyaktig én justering – den
vanligste – og den forskjellen er ikke kosmetisk: en overskriftspille er
`max-content` bred og et bilde er smalere enn spalten sin, så begge plasseres
med `margin-inline` gjennom selektorer som leser inline-stilen.

Verktøylinja spør et tredje spørsmål, og skal ha det tredje svaret: knappen som
lyser er den justeringen teksten *tegnes* med, ikke den som er lagret
(`alignmentIsActive`). Ellers ville et avsnitt ingen har justert vist ingen
knapp som valgt.

**En justert listeboks flytter seg som én ting – kulepunkt og tekst sammen.**
Å justere avsnittet inne i punktet er ikke nok, og ser ødelagt ut: et
listemerke plasseres mot punktets egen innholdskant og ikke mot linja med ord
inne i det, så midtstilling flyttet teksten inn til midten og lot hvert eneste
kulepunkt bli igjen ytterst til venstre. Punktet krymper derfor rundt sin egen
tekst og skyves på plass med automatiske marger – samme svar som en
overskriftspille og et bilde får. Lista beholder innrykket sitt, og det er dét
som holder dette innenfor regelen om at ingenting en sone holder males utenfor
den: et punkt som er for langt til å krympe fyller spalten, og merket har
innrykket å henge i.

**En plassholder står der teksten den står for kommer til å stå.** Den er et
pseudoelement uten node å måle, så en flytende boks kan si `text-align: center`
og likevel males ytterst til venstre – som er nøyaktig det som skjedde: en
midtstilt tittel viste plassholderen sin til venstre og hoppet til midten ved
første tastetrykk. Den tegnes derfor som en blokk med høyde null, som arver
avsnittets `text-align` og følger den av seg selv, og som fortsatt koster
ingen plass i målingen.

### Autoerstatning mens man skriver

Reglene er **brukerens egne**, samme modell som i mdeditz: en liste med par
(`from` → `to`) som brukeren selv oppretter, endrer og sletter under
**Verktøy → Autoerstatt**. En bruker som aldri har lagret en liste får
`DEFAULT_AUTOCORRECT_RULES` (mdeditz' regler: ` - ` → ` – `, ` * ` → ` · `,
to mellomrom → ett, `--` → `–`, `–-` → `—`, `->` → `→`, `–>` → `⟶`,
`—-` → `―`); en lagret tom liste er et valg og står. Lista lagres per bruker
(`slaids_user_settings.autocorrect` i Supabase, `settings` i Dexie) og repareres
av `normalizeAutocorrectRules` ved hver lesing og skriving
(`src/domain/autocorrect.ts`).

Rekkefølgen i lista er også brukerens: en regel flyttes ved å dra i grepet
foran den – samme dnd-kit-sortering og samme pekersensor som filmstripen –
eller med tastaturet (mellomrom løfter, pilene flytter, Escape legger tilbake).
En løftet regel stopper ved første og siste plass i lista, og lista lagres i den rekkefølgen den står. Rekkefølgen er bare for oversikten
og avgjør ikke hvilken regel som treffer. Det finnes ingen knapp som setter
lista tilbake til standardreglene; standardlista er bare utgangspunktet for en
bruker som aldri har lagret.

Reglene gjelder overalt hvor noen skriver tekst: innholdsfelt, slidetittel,
korttittel, en seksjons to linjer, en bildetekst – og de helt vanlige
`<input>`-feltene som også ender opp på en slide (ny seksjon, og referansens
tittel og forfattere). `findAutocorrectRule` er den ene beskrivelsen av hva som
treffer (lengste regel vinner, bare på teksten rett foran markøren);
input-regelen i editoren og `useTypedSubstitution` for et vanlig felt leser
begge den, og begge leser brukerens liste ved tastetrykket, så en lagret endring
gjelder også felt som allerede er åpne.

**Et felt der man skriver må ta vare på mellomrommene sine.** Å kollapse dem er
ikke bare et rendringsvalg: et mellomrom sist på linja ville vært usynlig, så
nettleserens redigeringsmotor skriver et hardt mellomrom (U+00A0) i stedet, og
det som leses tilbake ut av DOM-en etterpå er kollapset på nytt. Det var dét som
i stillhet slo ut de to erstatningene som er bygget rundt et mellomrom: de
utløses på det avsluttende mellomrommet, altså nøyaktig det tegnet et
`white-space: nowrap`-felt ikke klarte å holde på, mens `...` – den ene regelen
uten mellomrom i seg – virket overalt hele tiden. Enlinjefelt settes derfor med
`white-space: pre`: én linje som før, men mellomrommene beholdes, akkurat som en
bildetekst alltid har gjort. Reglene tåler i tillegg det harde mellomrommet, så
de handler om hva som ble skrevet og ikke om hvordan feltet tilfeldigvis er
stylet.

Egenskapen er verdiløs uten en test som skriver på ordentlig:
`e2e/typography.spec.ts` bruker ekte tastetrykk i en ekte nettleser, i hvert av
feltene over. En simulert innsetting går en annen kodevei enn tastaturet og sier
ingenting om hvorvidt det å skrive virker – som er nøyaktig hvordan
titteltilfellet kunne rapporteres som dekket uten at noen noensinne hadde
skrevet i en tittel.

### Den tomme linjen på slutten er ikke innhold

Et felt justerer hele flyten sin, marger og tomme linjer inkludert. Derfor er
to ting som ser ut som ingenting nok til at «midtstilt» ikke blir midtstilt:

- **Ytterste marger.** Hver blokk bærer en avstand ned til blokken etter seg.
  Den første blokkens toppmarg og den siste blokkens bunnmarg skiller teksten
  fra ingenting, og skal derfor være null. Ellers havner halve avstanden under
  teksten som luft ingen har valgt.
- **Blanke linjer til slutt.** En blank linje mellom to avsnitt er en avstand
  forfatteren har valgt; en blank linje etter den siste er en linje med
  ingenting i. Den lagres aldri (`trimTrailingBlankLines`), verken når noen
  trykker Enter til slutt eller når et bilde settes inn – å sette inn en
  blokknode i et avsnitt splitter det og legger igjen nettopp en slik linje.

Editoren har den likevel, og må ha den: et bilde er en atom, så et felt som
slutter med et bilde har ingen plass å sette skrivemerket. Linjen finnes derfor
så lenge noen står i feltet, og gis tilbake i det de forlater det. Det er
`TrailingLineExtension` (StarterKits egen `trailingNode` er slått av, fordi den
skrev linjen inn i dokumentet). Regelen er «siste blokk kan ikke bære et
skrivemerke» (`!isTextblock`), ikke en liste med nodenavn.

At linjen forsvinner ved blur er ikke kosmetikk: innholdsmodus, sonemodus og
presentasjonsmodus tegner det samme dokumentet gjennom den samme rammen, og
fit-målingen leser den samme rammen – så et felt ingen står i må se ut nøyaktig
som sliden.

### Ekstern paste

Vanlig paste fra nettsider/Word skal **ikke importere tilfeldig fremmed styling**.

Default:

- ignorer ekstern CSS/font/font-size;
- parse tekst og enkel struktur;
- konverter til native Slaids/Tiptap-noder;
- ha «paste as plain text»-atferd som sikker basis.

Strukturell kopiering av hele Slaids-kort/innhold skal være en egen intern clipboard-semantikk.

---

## 17\. Content fit / overflow

Dette er en hard produktinvariant:

> Innhold skal ikke bli semantisk lagret som «gyldig ferdig innhold» dersom vesentlig innhold ikke er synlig innenfor sonen.

Vi skiller mellom:

### Visuell containment

Alt *innhold* rendres med clip/hidden slik at ingenting en sone holder males
utenfor den. Klippet ligger på innholdsboksen, som har nøyaktig sonens
størrelse; sone-elementet selv klipper ikke, slik at et korts skygge kan falle
i gapet. Sliden klipper: en skygge kan havne i gapet, aldri utenfor sliden.

### Forminsket visning: når en person har gjort sonen for liten

En sone en person har gjort for liten eller for full for innholdet sitt (§7,
«Hard og myk minstegrense»), tegnes med
innholdet forminsket, slik at alt fortsatt er synlig innenfor sonen
(`src/ui/slide/ZoneFitBox.tsx`). Innholdet legges ut i en boks `1/s` ganger
sonen og tegnes skalert ned med `s`, der `s` er den største skalaen der alt får
plass (`fitScale` i `softSize.ts`, presisjon 0,5 %). Alt i sonen krymper
sammen — skrift, avstander, lister, tabeller, referanser, padding, bildetekst —
fordi det er tegningen som skaleres, ikke en liste over størrelser.
Det finnes ingen nedre skriftgrense ut over den harde minstegrensen for sonen.

- Et kort med tittel har to felt som forminskes helt hver for seg. Tittelen er
  én linje i en header med fast høyde: en for lang tittel settes i mindre
  skrift for seg (`fitTitleLines`), innenfor headerens polstring så luften er
  lik på begge sider. Innholdet under er sitt eget område (`data-fit-region`,
  `fitTarget`): tekst som ikke får plass, tegnes mindre der, mens headeren,
  tittelen, kortets polstring og gapet under en svevende tittel beholder sin
  størrelse. Det ene feltet påvirker aldri det andre.
- Tittellinjer utenfor sonene — slidetittelen og de to linjene på en
  inndelingsside, også forsiden — følger samme regel som en korttittel: en
  linje for lang for boksen sin settes i mindre skrift (`fitTitleLines` i
  `src/ui/slide/titleFit.ts`, via `TitleFitLine`). Boksen beholder høyde,
  polstring og plass; bare skriften krymper. Variabelen er den samme,
  `--slaids-title-fit`.

- Lagret skriftstørrelse og tema endres ikke. Skalaen er ikke lagret; den
  avledes av innhold og geometri hver gang, og forsvinner av seg selv når sonen
  får plass igjen.
- Målingen er tegningen: skalaen finnes ved å måle det synlige elementet med
  samme `measureOverflowParts` som all annen fit, og søket starter fra forrige
  svar, så et drag koster én eller to layouter av den ene sonen.
- Den samme visningen brukes i editoren, i presentasjonsmodus, i miniatyrer og i
  delte snapshots. Den offscreen-måleren kommandoer og agenter dømmes av,
  tegner innholdet *uten* boksen, så en forminsket sone aldri leses som en sone
  som får plass. Agentens PNG-forhåndsvisning (`src/render/`) er statisk markup
  uten effekter; rasteriseringen kjører derfor det samme søket i siden før
  skjermbildet (`fitShrunkZones`, med appens egen `measureOverflowParts`,
  `drawZoneFit`, `fitTarget` og `fitTitleLines`), så agenten ser sonen og
  tittellinjene slik personen ser dem. Forhåndsvisningen
  er bare et bilde: `inspect_slide`/`validate_slide` svarer fortsatt fra
  normal størrelse og melder at innholdet ikke får plass.
- I redigeringsmodusene (sone og innhold) markeres det som er forminsket med en
  diskret oransje stiplet kant og et lite varselmerke der det er plass
  (`ShrunkZoneMarker`): hele sonen, i et kort med tittel bare tittelen
  eller bare innholdet, og en slidetittel eller pille på en inndelingsside som
  er satt mindre. Markeringen tar ingen peker, ligner ikke valgmarkeringen
  og vises aldri i presentasjon eller eksport. Inspektøren forklarer den for valgt
  sone: «Innholdet er automatisk forminsket. Gjør sonen større for å gjenopprette
  normal skriftstørrelse.», og tilbyr å vise bare den sonen forstørret for
  redigering — den samme fokuserte visningen en kompakt arbeidsflate skriver i.

### Semantisk fit

En sentral funksjon:

```ts
canFit(content, rect, context): FitResult
```

`context` er den **prospektive** rendringskonteksten: temaet som skal gjelde
etter commit, og siteringsnummereringen decket får etter commit. Den
tilstanden som skal vises etter commit, er den som måles før commit.

### En sone er flere steder som kan klippe

`FitResult` bærer både et samlet tall og en oppdeling per **region**: kortets
tittelfelt, hvert tekstfelt i kroppen, bildeteksten over et bilde. Regionen er
enheten fit-regelen sammenligner i, og det er ikke en detalj: måles en sone som
ett verste tall, kan en korttittel vokse ut av headeren sin uten at tallet
flytter seg — kroppen flommet allerede over mer — og «aldri verre» leses som
«ingenting skjedde». Det var hullet korttitlene kom gjennom.

Begge målerne rapporterer det samme: estimatoren deler opp per innholdstype, og
DOM-måleren leser `data-fit-part` på hver klippende boks. En enkeltlinjeboks
markeres i tillegg med `data-fit-axis="x"`: den er like høy som typen den er satt
i, så den kan bare feile sidelengs, og dekorasjonen rundt et citation-nummer
stikker ut vertikalt ved design.

**Boksen som klipper må være boksen som måles.** En klippende boks holder sin
egen overflow for seg selv, så et ekstra klipp inne i et tittelfelt gjorde at
headeren rapporterte null uansett hvor langt teksten stakk forbi den. Én linje
legges derfor ut i `max-content` med `100 %` som gulv, slik at den som ikke får
plass starter ved venstre kant og hele overflyten er på høyre side, der
`scrollWidth` faktisk ser den.

skal etter hvert brukes av:

- typing;
- paste;
- Sandbox DnD;
- structural paste;
- splitting med eksisterende innhold;
- ratioendringer;
- globale fontendringer.

For RichDoc kan appen bruke en offscreen/static render med identiske typografiske parametre.

### Første operative iterasjon

Det er akseptabelt at tidlig prototype først:

- tydelig markerer overflow under aktiv redigering;
- blokkerer strukturelle handlinger som å flytte innhold til en for liten target.

Men full `canFit()`-håndheving skal være første prioritet etter den operative vertikale slicen.

Ved streng typing-validering kan «last valid document»-mønster brukes, men IME/composition må ikke brytes ved rollback midt i composition.

**Skriving i en sone.** En sones egne tekstfelt (brødtekst, delfelt,
korttittel, bildetekst) avviser aldri tekst fordi den ikke får plass. Skriver
eller limer en person inn mer enn sonen rommer i normal skriftstørrelse, tas
alt imot, og sonen tegner innholdet forminsket til alt får plass (se
«Forminsket visning» over). Lagret skriftstørrelse og tema endres ikke; angres
eller kortes teksten ned, er normal størrelse tilbake av seg selv. Det samme
gjelder felter utenfor en sone — slidetittelen og linjene på en inndelingsside
— som settes i mindre skrift (se «Forminsket visning»), og andre soner som får
bredere citation-numre fordi en citation endret nummereringen: de tegnes mindre.
Ingen tekstfelt måler derfor overflyt eller ruller tilbake. Agenter er uendret:
`set_zone_text` og de andre operasjonene holdes til fit-regelen.

---

## 18\. Lagring

Slaids har to lagringsmoduser. Valget tas **ett sted** –
`src/persistence/activeRepository.ts` – og resten av appen ser bare
`SlaidsRepository`.

| Modus                  | Når                                                              | Implementasjon             |
| ---------------------- | ---------------------------------------------------------------- | -------------------------- |
| Supabase (produksjon)  | `VITE_SUPABASE_URL` **og** `VITE_SUPABASE_PUBLISHABLE_KEY` finnes  | `SupabaseSlaidsRepository` |
| Lokal (utvikling/test) | Ingen av variablene finnes                                         | `DexieSlaidsRepository`    |
| Konfigurasjonsfeil     | Nøyaktig én av variablene finnes                                   | ingen – appen stopper      |

Dette er en **modus, ikke en fallback**. En konfigurert Supabase som er nede skal
gi en forståelig feil; appen skal ikke begynne å skrive lokalt og lage to
konkurrerende sannhetskilder.

Et halvkonfigurert bygg er ingen av delene. Det er en deploy-feil, og Dexie er
aldri svaret på en deploy-feil: da ville produksjon stille skrevet til
nettleseren fordi en variabel manglet i Vercel. Appen monterer verken bibliotek
eller editor, og sier hvilken variabel som mangler.

### Lokal modus

Ikke bruk `localStorage` som hoveddatabase for presentasjoner.

Bruk:

```text
IndexedDB
  ↓
Dexie
```

Begrunnelse:

- asynkront;
- strukturert;
- bedre egnet til større datasett;
- kan lagre Blobs;
- langt bedre egnet når bilder/SVG kommer.

`localStorage` kan brukes til små UI-preferanser som:

- vindusposisjon;
- sist valgte mode;
- ikke-kritiske lokale toggles.

### Repository-abstraksjon

UI skal avhenge av et interface:

```ts
interface SlaidsRepository {
  listPresentations(): Promise<PresentationSummary[]>
  loadPresentation(id: string): Promise<Presentation>
  savePresentation(presentation: Presentation): Promise<void>
  deletePresentation(id: string): Promise<void>
}
```

Begge implementasjonene ligger bak det samme interfacet:

```text
SlaidsRepository
  ├─ DexieSlaidsRepository
  └─ SupabaseSlaidsRepository
```

Alt som leses fra en av dem kjøres gjennom den samme migrerings- og
valideringskjeden før det når domenelaget. En utdatert eller håndredigert rad i
Supabase skal gi en tydelig feil, ikke en ødelagt editor.

---

## 19\. Schema, versjonering og migrations

Fra første persistente format:

```ts
type Presentation = {
  schemaVersion: 1
  id: string
  ...
}
```

Zod brukes ved innlasting/import.

Ha et eksplisitt migrationslag selv om første versjon bare har `v1`.

Målet er at tidlige testpresentasjoner ikke blir permanent uleselige når modellen utvikles.

---

## 20\. Autosave

Endringer skal lagres fortløpende.

Krav:

- debounced autosave for hyppige editorendringer;
- eksplisitt save-status:
  - `Saved`
  - `Saving…`
  - `Save failed`;
- aldri markere «Saved» før repository-kallet faktisk er fullført;
- reload-test skal være en del av E2E;
- å forlate editoren er et lagringspunkt. Det ventende snapshotet finnes bare i
  autosave-kontrolleren, og den slutter å prøve på nytt når editoren unmountes –
  så «Tilbake» flusher først og blir stående hvis skrivingen ikke gikk igjennom.
  Dette gjelder Slaids' egen navigasjon, der vi faktisk kan garantere det. Å
  lukke fanen eller laste siden på nytt kan vi ikke stoppe: så lenge en endring
  ikke er lagret, også etter en feilet lagring, ber nettleseren brukeren
  bekrefte først (`beforeunload`), og `pagehide`/`visibilitychange` prøver å
  lagre det som venter.

---

## 21\. Presentation library / startside

Første UI må ha en enkel startside med:

- liste/grid over presentasjoner;
- opprett ny;
- åpne;
- rename;
- delete med bekreftelse;
- sist endret;
- eventuelt duplicate.

Mappeorganisering kan komme senere.

### Arbeidsposisjon: appen åpner der brukeren sist var

Appen husker hvor brukeren var, på to nivåer (sak #262, del A i
`docs/NEXT_MULTI_DEVICE_REALTIME.md`):

**Biblioteket i samme fane.** Biblioteket monteres på nytt hver gang editoren
lukkes. Det viser straks det det viste sist – samme liste, samme utvalg (alle,
en mappe eller søppelkassen) og samme rulleposisjon – og henter listen på nytt i
bakgrunnen (`state/libraryMemory.ts`). En mappe som ikke lenger finnes, gir
«Alle». Minnet er visningstilstand i fanen, ikke data: det hører til brukeren
det ble laget for og tømmes ved utlogging. Kortene i listen er alltid så høye
som innholdet; er listen høyere enn vinduet, ruller den.

**Arbeidsposisjonen mellom økter og enheter.** Én liten, serverlagret status per
bruker, ved siden av dokumentene: `surface` (`library` eller `presentation`),
presentasjonens id og sliden (`domain/workPosition.ts`, tabellen
`slaids_work_positions` i Supabase, innstillingen `workPosition` i Dexie). Det er
navigasjonstilstand – ikke presentasjonsdata, ikke angrebar, ikke en del av
autosave. Reglene:

- Å åpne en presentasjon lagrer `presentation` med sliden den åpnes på, og hvert
  slidebytte oppdaterer sliden. Skrivingene slås sammen: høyst én om gangen, og
  bare den nyeste posisjonen venter (`state/workPosition.ts`).
- Å gå tilbake til biblioteket lagrer `library`.
- Når appen starter (etter innloggingen), leses posisjonen før startflaten
  velges. En presentasjon åpnes på den lagrede sliden; finnes sliden ikke lenger,
  åpnes presentasjonen der den ellers åpnes, og posisjonen rettes av seg selv.
- Finnes presentasjonen ikke lenger (slettet eller i søppelkassen), går appen til
  biblioteket med en kort melding og lagrer `library`. En annen feil ved åpningen
  vises som før.
- Kan posisjonen ikke leses eller lagres, eller kommer svaret ikke innen 2,5
  sekunder, starter appen i biblioteket. Det er aldri en feil brukeren må
  forholde seg til.
- En presentasjon som åpnes fra biblioteket, åpnes som før der arbeidet er (den
  første sliden med innhold). Posisjonen gjelder neste start.
- En enhet som allerede er åpen, følger ikke posisjonen fra en annen. Den brukes
  bare ved neste start.
- Lageret avviser et kall for en annen bruker enn den som er innlogget, uten å
  sende noe, som for brukerinnstillingene.

### Søppelkasse

Å slette en presentasjon fra biblioteket sletter ingenting. Den flyttes til
søppelkassen: `deletedAt` settes ved siden av dokumentet (`deleted_at` i
Supabase, et felt på Dexie-recorden), og dokumentet, filene og delingskolonnene
står urørt. Derfra kan den **gjenopprettes** – tilbake til biblioteket, i mappen
den lå i, med lenken den hadde – eller **slettes for godt**. Søppelkassen tømmes
automatisk etter `TRASH_RETENTION_DAYS` (30) dager, og kan tømmes for hånd.

Reglene, og hvor de bor:

- `deletedAt` er lagringsmetadata, ikke et felt i dokumentet. Editoren lagrer
  dokumentet den holder, og en lagring skriver aldri `deletedAt` – så et dekk som
  kastes fra én fane blir liggende i søppelkassen når en annen fane autolagrer
  det. Dexie bærer den lagrede verdien over ved `put`; Supabase-raden nevner
  aldri kolonnen i en lagring, og version-triggeren lar `version` og `updated_at`
  stå for en skriving som bare rører `deleted_at`.
- Repositoryet har `trashPresentation` (vaktet som `deletePresentation`),
  `restorePresentation`, `listTrashedPresentations` og `purgePresentation`.
  `listPresentations` er biblioteket alene, og de to listene overlapper aldri.
  `deletePresentation` er fortsatt den ubetingede permanente slettingen, og
  kalles nå bare av tilbakerullingen i en duplisering.
- **En presentasjon i søppelkassen kan ikke åpnes.** `loadPresentation` avviser
  den med `RepositoryNotFoundError`, så editoren åpner den ikke fra en husket id,
  og for agentflaten er den `PRESENTATION_NOT_FOUND` – ikke listet, ikke lest,
  ikke redigert, ikke kopiert og ikke slettet en gang til. Agentens
  `delete_presentation` er den samme flyttingen som biblioteket gjør, med de
  samme scopene; det finnes ingen agentoperasjon som ser søppelkassen.
- Den offentlige delingslenken er død så lenge presentasjonen ligger i
  søppelkassen (`slaids-share` filtrerer på `deleted_at is null`, og
  `publishedDocument` avviser raden i tillegg), og virker igjen når den
  gjenopprettes. Delingskolonnene roteres ikke: en sletting som kan angres skal
  kunne angres helt.
- Tømmingen ligger i `src/persistence/library.ts` (`purgeExpiredTrash`,
  `emptyTrash`), tar repositoryet som argument som resten av bibliotekreglene, og
  sletter én presentasjon om gangen med `purgePresentation` – aldri en egen
  slettesekvens, og aldri den ubetingede `deletePresentation`. Listingen er en
  lesing, og mellom den og slettingen kan en annen fane gjenopprette dekket; en
  ubetinget sletting ville da tatt en levende presentasjon med alle filene.
  `purgePresentation(id, deletedAt)` gjør «fortsatt i søppelkassen, kastet på
  akkurat dette tidspunktet» og slettingen til ett atomisk steg i lageret – én
  `DELETE`-setning med `id` og `deleted_at` i Supabase, én transaksjon i Dexie –
  og svarer `false` for en oppføring som ikke lenger er der (gjenopprettet,
  kastet på nytt, allerede slettet) uten å røre noe. Det samme kallet står bak
  «Slett for godt» på ett kort. Den automatiske tømmingen kjører når biblioteket
  åpnes, før listingen, slik orphan-sveipet gjør. Slaids har ingen serverklokke,
  og trenger ingen: en søppelkasse ingen ser på koster ingenting før noen ser på
  den.
- Å kaste noe som allerede ligger i søppelkassen starter klokken på nytt heller
  enn å avvises; det er den ene regelen begge lagrene kan uttrykke i én setning.
- **En slettet presentasjon gjenoppstår aldri fra en gammel editor.** En fane
  som fortsatt holder dekket etter at en annen fane har tømt søppelkassen,
  autolagrer mot en rad som er borte. Supabase avviser det allerede: en rad
  repositoryet har sett lagres med en vaktet `UPDATE`, og en `UPDATE` som ikke
  treffer er en konflikt, ikke en `INSERT`. Dexie holder nå det samme minnet
  (`knownIds`: id-er den har lest, listet eller lagret), og en lagring av en
  kjent id uten rad er en `RepositoryConflictError` – med eller uten vakt, siden
  vakten handler om revisjonen og dette om at raden finnes i det hele tatt. Bare
  en sletting gjennom det samme repositoryet glemmer id-en igjen, som
  tilbakerullingen i en duplisering er avhengig av.
- Import behandler en id i søppelkassen som opptatt, og importerer som kopi.

Kortet i biblioteket viser også hvor mye plass presentasjonen tar.
`PresentationSummary.byteSize` er dokumentets JSON i UTF-8 pluss `byteSize` for
hver fil dokumentet lister (`presentationByteSize` i `domain/presentation.ts`,
én regel). Dexie regner det ut ved listing; Supabase skriver det i kolonnen
`byte_size` ved hver lagring, som `slide_count`, og migrasjonen fyller den inn
for radene som fantes fra før uten å røre `document` – og dermed uten å flytte
`version`.

---

## 22\. Editor shell

> Etter § 15.6 A fjernes den gamle bunnstatuslinjen; temaarbeidsflaten står alltid nederst.

Editoren skal minst ha:

- top toolbar;
- slide-filmstrip/sidebar;
- sentral slide stage;
- temaflaten nederst, alltid til stede og sammenfoldet til vanlig (§ 15.6 A); ingen statuslinje;
- enkel indikator for innholdsmodus vs sonemodus (Innhold/Soner i verktøylinjen);
- autosave-status.

UI er desktop-først: den romslige trekolonneflaten er standarden, ikke en
variant av den lille. Den er ikke desktop-eksklusiv – når vinduet er for lite
til å holde filmstripe, stage og inspector samtidig, mountes et kompakt skall i
stedet for det romslige. Nøyaktig ett skall er mountet om gangen. Se § 44.5.

---

## 23\. Slidehåndtering

Støtt tidlig:

- opprett slide;
- velg med/uten tittel;
- delete;
- duplicate;
- reorder;
- navigering mellom slides.

Reorder bør bruke dnd-kit eller en enkel deterministisk mekanisme.

---

## 24\. Presentasjonsmodus

Presentasjonen skal kunne vises direkte i nettleseren.

Krav:

- samme slide-renderer/geometri som editoren;
- UI chrome skjules;
- keyboard:
  - neste/forrige slide;
  - Escape ut;
- sliden skaleres uniformt til viewport;
- ikke bygg separat «presentasjonslayout».

> **Oppdatert:** presentasjonsmodus og den offentlige delte visningen er samme
> komponent, `PresentationPlayer` (§ 43.5). Sidelisten er felles og inkluderer de
> avledede referansesidene og, når delingen er på, QR-siden.
>
> Siden er hele skjermen: ingen teller, ingen avslutt-knapp, ingenting tegnet
> oppå sliden. Hvor langt ut i dekket man er, er det fremdriftsindikatoren som
> sier (§ 8.6), og veien ut er Escape — som bare finnes der `onExit` gjør det,
> altså ikke i den delte visningen.
>
> Én side kan gjøre mer enn å tegnes: en interaktiv slide (§ 8.7) har en knapp
> som starter miniappen i en ramme over sliden. Mens den kjører eier appen
> tastatur, klikk og sveip – spilleren blar ikke, og Escape avslutter ikke
> presentasjonen – og «Avslutt miniapp», Slaids' egen knapp utenfor rammen,
> er den ene veien tilbake til siden.
>
> **Oppdatert:** der det ikke finnes noe tastatur finnes det knapper. På en
> kompakt eller coarse flate tegnes forrige, neste og avslutt som trykkbare
> kontroller som skjuler seg av seg selv og hentes tilbake med et trykk på
> sliden; med mus er et klikk på sliden fortsatt «neste». Sveip blar når gesten
> starter utenfor en lenke, en knapp eller en kjørende miniapp. Se § 44.5.7.
>
> **Oppdatert 7.12.2026:** «neste» og «forrige» går gjennom sidens
> presentasjonstrinn før de blar, og en side kan komme inn med en overgang.
> Se § 24.1.
>
> **Vedtatt 22.12.2026:** nøkkelbilder erstatter presentasjonstrinnene. Se
> § 24.2, som også sier hva som gjelder til det er bygget.

---

## 24.1\. Overganger og presentasjonstrinn (7.12.2026)

**Status: spesifisert 7.12.2026, under implementering.** Bygget er
datamodellen (A), overgangene mellom slides med gruppen «Overgang» og
overgangen i avspilleren (B), trinntilstand, navigasjon og trinnrendring (C),
arbeidsflaten «Presentasjonstrinn» i editoren (D) og agentflaten (E).
Formulert på grunnlag av eierens bestilling «Overganger og presentasjonstrinn» (7.12.2026).
Paragrafen er normativ for arbeidstrådene A–F og erstatter motstridende
eldre krav i §§ 5, 23, 24, 25, 27, 33.1, 33.2, 43.5, 44 og 44.5.7. Øvrige
invariants består. Oppdater berørte paragrafer og README til faktisk
løsning under implementeringen.

Formålet er pedagogisk: foredragsholderen skal styre hva publikum ser, og
når. Slaids får derfor to enkle mekanismer og ikke et animasjonsbibliotek:
en **overgang** mellom to slides, og **presentasjonstrinn** innenfor én
ordinær innholdsslide. Utenfor: morfing, zoom, rotasjon, animasjon av
enkeltord, egne animasjonskurver og en tradisjonell tidslinje. Ingen PDF-side
per trinn (kan bli et valg senere).

> **Endret 22.12.2026:** nøkkelbilder, forskyvning, automatisk videreføring og
> skriveeffekt for hele tekstfelt var opprinnelig utenfor. De er nå bestilt og
> spesifisert i § 24.2, som erstatter presentasjonstrinnene. Slik gjelder
> paragrafen videre:
>
> - **B (overgangene mellom slides)**, og overgangsdelene av A, G, I, J og K,
>   består uendret.
> - **C–F og trinndelene ellers** beskriver løsningen som er i drift til
>   overgangen til nøkkelbilder er slått sammen (PR S i § 24.2 N), og reglene
>   omregningen av eldre trinn bygger på (§ 24.2 L). Trinnene får ingen nye
>   funksjoner. C1 er bygget, så § 24.2 H sier hvordan også trinn tegnes. Når
>   B2 er slått sammen, sier § 24.2 G hvordan de spilles av. S fjerner delene
>   som da er historikk.

### Begreper

- **Overgang**: hvordan sliden kommer inn når man blar til den. Tre typer:
  `none` (momentant), `crossfade` og `fade-through` (fade ut – fade inn).
- **Presentasjonstrinn** (trinn): ett trykk på «neste» innenfor sliden.
  Et trinn har én eller flere samtidige **handlinger**.
- **Utgangstilstand** (trinn 0): det publikum ser når sliden kommer inn
  forfra. Trinn 1…N er tilstanden etter at trinn 1…N er spilt.
- **Element**: et innhold i én endesone som kan være mål for et trinn:
  `container`, `untitled-card`, `titled-card`, `image` og
  `titled-image-card`. Ikke luft (`negative-space`), tom sone eller
  `video`.
- **Gruppe**: en delingsnode (`SplitNode`) i sonetreet. Den står for de
  elementene som til enhver tid ligger under den.
- **Mål**: et element eller en gruppe.

### A. Datamodell (skjema v31)

Alle nye felt er valgfrie, og fravær betyr «som før». Ingen eksisterende
dokument skrives om; migreringen til v31 er bare versjonsnummeret.
Varigheter og nedtoning lagres bare når de avviker fra standard.

```ts
type SlideTransitionKind = 'none' | 'crossfade' | 'fade-through'
interface SlideTransition {
  kind: SlideTransitionKind
  /** Fraværende = standard for typen. Aldri på `none`. */
  durationMs?: number
}

DeckSource.transition?: SlideTransition        // fravær = { kind: 'none' }
SectionSlide.sectionTransition?: SlideTransition // inndelingen og sidene fram til neste inndeling
ContentSlide.transition?: SlideTransition       // og likt på SectionSlide,
InteractiveSlide.transition?: SlideTransition   // InteractiveSlide og VideoSlide:
VideoSlide.transition?: SlideTransition         // overgangen inn til denne siden

ContentSlide.presentationSteps?: PresentationSteps

interface PresentationSteps {
  /** Minst ett trinn. Uten trinn lagres ikke objektet i det hele tatt. */
  steps: PresentationStep[]
  /** Eksplisitt utgangstilstand per mål. Fravær = avledet (se C). */
  initialVisibility?: Record<StepTargetId, 'hidden' | 'visible'>
}

interface PresentationStep {
  id: string                 // stabil, `newStepId()` = createId('st')
  actions: StepAction[]      // minst én
}

type StepTargetId = string   // innholds-id (element) eller delingsnodens id (gruppe)

type StepAction =
  | { kind: 'reveal'; targets: StepTargetId[]; durationMs?: number }
  | { kind: 'hide'; targets: StepTargetId[]; durationMs?: number }
  | { kind: 'highlight'; targets: StepTargetId[]; durationMs?: number; dimOpacity?: number }
  | { kind: 'clear-highlight'; durationMs?: number }
```

Standarder og grenser (ett sted i domenet: overgangenes i
`src/domain/transitions.ts`, trinnenes i `src/domain/presentationSteps.ts`;
aldri gjentatt i UI eller agent):

| Verdi | Standard | Lovlig |
|---|---|---|
| `crossfade` | 250 ms | 100–2000 ms, hele ms |
| `fade-through` | 400 ms totalt (halvt ut, halvt inn) | 100–2000 ms |
| `reveal`, `hide` | 150 ms | 0–2000 ms; 0 = momentant |
| `highlight`, `clear-highlight` | 200 ms | 0–2000 ms; 0 = momentant |
| `dimOpacity` | 0,3 | 0,1–0,9 i trinn på 0,05 |
| trinn per slide | – | høyst 50 |

Gyldighet (validering og kommandoer, samme funksjon):

- Et trinn har høyst én handling av hver type, og aldri både `highlight` og
  `clear-highlight`.
- `reveal`, `hide` og `highlight` har minst ett mål, uten duplikater. Hvert
  mål er enten id-en til et element på sliden eller id-en til en
  delingsnode på sliden. En endesones node-id er ikke et mål: den blir en
  gruppe-id i det øyeblikket sonen deles (`splitLeaf` gjenbruker id-en).
- Samme mål-id kan ikke stå i både `reveal` og `hide` i samme trinn.
  Treffer de to handlingene samme element gjennom ulike mål (et element og
  en gruppe rundt det, eller to nestede grupper), er det lovlig, og det
  nærmeste målet vinner (C, regel 2). Derfor kan ingen strukturendring gjøre
  en gyldig sekvens ugyldig ved at elementer flyttes inn i eller ut av
  grupper.
- `presentationSteps` finnes bare på ordinære innholdsslides
  (`ContentSlide` i `presentation.slides` eller `sandboxSlides`). Avledede
  referanseslides får aldri feltet.
- Overgangen `none` har aldri `durationMs`. Bytte av type fjerner varigheten,
  så den nye typen får sin standard.

### B. Overganger

**Oppløsning** (B eier `src/domain/transitions.ts`):

```ts
resolveSlideTransition(deck, pages, pageIndex)
  → { transition: Required<SlideTransition>; source: 'slide' | 'section' | 'deck' | 'default'; sectionId?: string }
```

Rekkefølgen er sidens egen `transition`, deretter `sectionTransition` på
inndelingen som styrer siden (samme regel som `deckSectionColors`; en
inndeling styrer seg selv), deretter `deck.transition`, ellers `none`.
Avledede sider (referanser, QR) har ingen egen innstilling og arver fra
inndelingen som styrer dem og dekket. Forsidens egen overgang spilles aldri,
fordi ingen side kommer før den; forsidens `sectionTransition` gjelder
første del av dekket.

**Avspilling**: En sides overgang gjelder inn til siden ved fremover-
navigasjon. Bakover brukes overgangen til siden med høyest indeks av de to,
i motsatt retning. Overgang spilles bare mellom nabosider (indeksforskjell
1). Home, End, direkte hopp og første visning er momentane.

- `crossfade`: den inerte kopien av utgående side ligger over den levende
  inngående og toner fra opasitet 1 til 0. Bildet er `(1−t)·A + t·B` uten
  mørk dupp, og den levende siden får aldri opasitet på en forfader (se E),
  så trinneffekter og bakgrunnsuskarphet på siden publikum skal se er
  urørt. Kopien kan miste uskarpheten mens den toner ut; det er godtatt.
- `fade-through`: et slør i presentasjonsflatens nøytrale farge (`.present`,
  den samme mørke flaten som i dag) toner inn over kopien i første halvdel,
  kopien fjernes midtveis, og sløret toner ut over den levende siden i andre
  halvdel. Ingen av sidene får opasitet. Ingen hvit eller lys ramme, ingen
  bilder som popper inn under inntoningen.
- Momentant i stedet, uansett innstilling: `prefers-reduced-motion`, når en
  av de to sidene har video (`pageVideos(page).length > 0`), når en miniapp
  kjører, og når en ny navigasjon kommer mens en overgang pågår (den løpende
  avsluttes momentant, og målet vises; indeksen venter aldri på en
  animasjon).
- Den utgående siden tegnes som en inert kopi med `DeckPageView`, uten
  avspillingskapabilitet og uten `InteractiveSlideSurface`, så det aldri
  finnes to aktive spillere eller miniapper. Den inngående siden er den
  eneste som får kapabiliteten, akkurat som i dag.
- Kopien tegnes, ved både `crossfade` og `fade-through`, i trinnet den ble
  forlatt i: `stepStateAt(slide, trinn ved avreise)` uten `timing`, altså
  momentant og uendret under hele overgangen. Den inngående siden tegnes i
  trinnet den kommer inn i (trinn 0 fremover, siste trinn bakover), også
  uten animasjon. Skjult innhold blinker dermed aldri fram, og nedtoning
  forsvinner ikke, i noen retning.
- Mesh-animasjonen følger den felles tidsbasen (§ 14.2); en overgang starter
  den ikke på nytt. Fremdriftsindikatoren beholder betydningen sin og skal
  ikke hoppe eller vises dobbelt på en synlig forstyrrende måte.
- Samme renderer (`DeckPageView`), ingen ny renderingsmotor.

### C. Presentasjonstrinn: tilstand

Tilstanden er en ren funksjon av sliden og trinnummeret, uavhengig av hva som
er spilt før (C eier `src/domain/presentationSteps.ts`):

```ts
stepCount(slide): number                       // 0 for alt som ikke er en ordinær innholdsslide med trinn
eligibleElements(slide): string[]              // innholds-id-er i lesefølge (collectLeaves)
resolveStepTarget(slide, targetId): string[]   // element → [id]; gruppe → elementene under den nå; ugyldig → []
stepStateAt(slide, step): StepState            // step 0…stepCount
stepTiming(slide, from, to): Map<string, number> // varighet per element for overgangen mellom to nabotrinn
describeStep(slide, step): string              // automatisk beskrivelse, norsk
elementLabel(slide, targetId): string

interface ElementStepState {
  visible: boolean
  focused: boolean
  dimmed: boolean
  opacity: number   // 0 skjult, dimOpacity nedtonet, ellers 1
}
type StepState = ReadonlyMap<string /* innholds-id */, ElementStepState>
```

Reglene, per element `e`:

1. **Utgangstilstand.** `e` er skjult i trinn 0 hvis en eksplisitt
   overstyring sier det; ellers gjelder overstyringen på nærmeste gruppe over
   `e` som har en; ellers er `e` skjult hvis og bare hvis dens første
   synlighetshandling (første `reveal` eller `hide` som treffer `e`, direkte
   eller gjennom en gruppe, i trinnenes rekkefølge) er `reveal`. Treffer
   både `reveal` og `hide` `e` i det første trinnet som berører den, avgjør
   det nærmeste målet, som i regel 2. Ingen fremheving i trinn 0.
2. **Et trinn** anvendes på tilstanden før det: `reveal` gjør målene synlige,
   `hide` skjuler dem; treffer begge samme element i ett trinn, gjelder
   handlingen med det nærmeste målet (elementet selv, ellers den innerste
   gruppen), `highlight` erstatter hele den forrige fremhevingen
   med sine mål og sin `dimOpacity`, `clear-highlight` opphever den.
3. **Fremheving viser aldri noe.** Et skjult element forblir skjult, også om
   det er fremhevet. Fremhevingen er aktiv så lenge minst ett fremhevet
   element er synlig; da er alle andre synlige elementer nedtonet til
   `dimOpacity` av sin vanlige opasitet. Et element som avdekkes mens en
   fremheving er aktiv og ikke er blant de fremhevede, kommer inn nedtonet.
4. **Grupper løses der og da.** Et mål på en gruppe treffer elementene under
   den i den tilstanden sliden har nå. Luft, tomme soner og videoer under en
   gruppe påvirkes aldri.
5. **Én faktor per element.** Hvert element har nøyaktig én opasitet fra
   trinnet. Nesting i sonetreet multipliserer aldri: grupper har ingen egen
   opasitet, og et element i en nedtonet gruppe som også er fremhevet, er
   fremhevet.
6. **Utenfor trinnsystemet**: slidetittelen, logoen, fremdriftsindikatoren,
   bakgrunnen, luft, tomme soner og videosoner er alltid synlige og aldri
   nedtonet.
7. **Tidsbruk** mellom nabotrinn `k−1` og `k` (begge retninger): et element
   som bytter synlighet, bruker varigheten til handlingen som byttet den; et
   element som bare bytter nedtoning, bruker varigheten til `highlight`/
   `clear-highlight` i trinn `k`, ellers den lengste handlingen i trinn `k`.
   Ved hopp over flere trinn, ved sidebytte og med `prefers-reduced-motion`
   er alt momentant.

**Beskrivelser.** `describeStep` lager teksten fra handlingene og målenes
navn, f.eks. «Avdekk «Mål» og «Metode» · Fremhev «Resultater»». Et elements
navn er korttittelen; ellers bildeteksten eller første tekstlinje (forkortet
til ca. 32 tegn); ellers typen («Bilde», «Kort uten tekst»). En gruppe er
«gruppe med N elementer («A», «B» …)». Samme tekst i editoren og for agenter.

**Varsler, ikke avvisninger** (i `validate_slide` og i editoren): et element
som aldri vises under presentasjonen, fremheving av bare skjulte elementer,
avdekking av noe som allerede er synlig og skjuling av noe som allerede er
skjult.

### D. Domeneregler for strukturendringer

Trinnene peker på stabile id-er, aldri på posisjon. Én funksjon,
`reconcilePresentationSteps(before, after)` (A), avstemmer hver
innholdsslide (parret på slide-id) mellom dokumentet **før kommandoen** og
dokumentet **når hele kommandoen er ferdig**. Den kjøres én gang per
kommando der en kommando blir et nytt dokument – i dag to steder: `commit`
i `src/state/store.ts` (editoren) og `mutatePresentation` i
`src/agent/presentation.ts` (Agent Core). Aldri ved mellomliggende
`withSlide`-skrivinger inne i en kommando: en
flytting som først tømmer kilden og så fyller målet (`transferZoneContent`),
skal ikke miste trinnet underveis. En variant uten `before` kjøres i
`repairPresentation` ved innlasting. Ingen enkeltkommando trenger å huske
trinnene, og tilstandsfunksjonen tåler mellomtilstander med ugyldige id-er.
A dokumenterer i koden hvilke commit-veier som finnes, og tester at alle
avstemmer.

- **Ugyldig mål** (finnes ikke på sliden, eller er ikke lenger et element):
  fjernes. Var det en gruppe som forsvant (en deling som kollapset eller ble
  erstattet ved omorganisering), erstattes den av de største målene under
  den i `before` som fortsatt finnes på sliden, i lesefølge: en undergruppe
  som fortsatt er en gruppe, ellers elementene (og under en undergruppe som
  også forsvant, det samme ett nivå ned). Aldri elementene under en
  undergruppe som står igjen: den kan ha sin egen handling eller
  overstyring, og skal fortsatt være nærmest elementene sine. Uten `before`
  fjernes målet. Gir dette samme id i både `reveal` og `hide` i ett trinn,
  beholdes den i handlingen hvis mål var nærmest den i `before` (samme regel
  som «nærmeste mål vinner» ved avspilling), og fjernes fra den andre; ved
  lik avstand fjernes den fra begge.
- En overstyring av utgangstilstanden på en gruppe som forsvant, erstattes
  på samme måte av overstyringer på målene som erstatter gruppen, med mindre
  et mål har sin egen. Forsvant flere grupper over hverandre, gjelder den
  dypeste (nærmeste) gruppens overstyring. For elementene som er igjen, snur
  dermed verken utgangstilstanden eller hvilken handling som vinner i et
  trinn. Eksempel: `outer(inner(A, B), C)` med `{outer: hidden, inner:
  visible}`; når C slettes, forsvinner `outer`, og `{inner: visible}` står
  igjen – A og B er fortsatt synlige.
- Så fjernes handlinger uten mål (ikke `clear-highlight`), trinn uten
  handlinger, overstyringer av utgangstilstanden for mål som er borte, og
  `presentationSteps` når ingen trinn står igjen. Resultatet er
  deterministisk og idempotent. Tilstandsfunksjonen tåler likevel ugyldige
  id-er (de ignoreres).
- **Sletting** av sone, innhold eller tømming: elementet forsvinner fra
  trinnene; angre gir dokumentet med trinnene tilbake.
- **Flytting innenfor sliden** (`moveZoneContent`, `reorderLayoutNode`,
  `rearrangeZones`, splitting der innholdet blir i et barn): samme innholds-
  id, så trinnene følger elementet.
- **Flytting til en annen slide**: elementet forsvinner fra kildeslidens
  trinn og deltar ikke i målslidens før noen legger det til.
- **Deling av en sone**: innholdet beholder id-en i barnet det havner i;
  havner det i sandkassen, forsvinner det fra trinnene. Den nye delingsnoden
  er en ny gruppe som ingen trinn peker på ennå.
- **Konvertering av innhold** mellom elementtyper beholder innholds-id-en
  (`convertContentKind` endres til å bevare den; samme element, nytt
  utseende). Til luft eller video blir målet ugyldig og fjernes.
- **Duplisering av en hel slide**: trinnene følger med og peker på kopiene.
  `cloneSubtreeWithNewIds` gir et id-kart gammel → ny for innhold og noder,
  og trinn-id-ene fornyes. Det samme gjelder alle andre veier som kopierer en
  hel slide.
- **Duplisering eller kopiering av en sone/et innhold**, lim inn og
  plassering fra sandkassen gir nye id-er, og ingen trinn peker på kopien
  direkte. Havner kopien under en gruppe som er mål, følger den gruppens
  handlinger og avledede utgangstilstand som alt annet innhold i gruppen
  (C, regel 4). Ellers er den synlig hele tiden.
- **Sandkassen**: innhold som parkeres, forlater trinnene. En hel slide som
  parkeres (`sandboxSlides`), beholder trinnene sine og får dem tilbake
  ved «Sett tilbake».
- **Layoutmaler** tar ikke med trinn. **Undo/redo** er dokumentbilder og
  tar trinnene med.
- Trinn og overganger påvirker aldri geometri, fit, myk/hard minimumsgrense
  eller fit-vakten; ingen kommando her måles mot plass.

### E. Rendring av trinntilstanden

> **Endret 22.12.2026:** trinnene tegnes gjennom § 24.2 H, med
> `PagePoseProvider` og `data-element-state` i stedet for `PageStepProvider` og
> `data-step-state`. Resten av avsnittet er historikk.

- Trinntilstanden gis **per side**, aldri i den dekkvide
  `SlideRenderContext` (som spilleren og editoren deler med filmstripen og
  alle miniatyrer). En egen provider, `PageStepProvider` med verdien
  `{ state: StepState; timing?: ReadonlyMap<string, number> }`, legges
  rundt nøyaktig én sides undertre, slik `PageColorsProvider` gjør med
  fargene, og `SlideView` leser den med `usePageStep()`. Spilleren gir én
  til `current` og én til `leaving`; editorens trinnforhåndsvisning gir den
  bare til scenens slide. Uten provider – editor, filmstripe, miniatyrer,
  PDF, delt forhåndsvisning, agentens preview uten `step` – tegnes sliden
  nøyaktig som i dag, med samme DOM.
- Effekten legges på endesonens eget element (`.slide-zone`), som skal
  beholde nøyaktig samme rektangel: aldri transform, størrelse, marg,
  display eller noe som endrer layout eller fit.
- **Skjult**: opasitet 0, og etter overgangen `visibility: hidden`,
  `pointer-events: none`, `inert` og `aria-hidden`. Plassen står.
- **Ingen opasitet på en forfader til et bakteppe.** Opasitet, filter
  eller maske på en forfader til et `backdrop-filter` gjør uskarpheten
  borte (målt i Chromium). Sonen får derfor faktoren som en arvet
  CSS-variabel (`--slaids-step-opacity`), og `slide.css` fordeler den med
  `:has()` (bygget, tråd C):
  - En sone uten bakteppe (`.surface-layer--filter`, `.image-caption`) får
    faktoren som `opacity` på seg selv.
  - I en sone med bakteppe får de øverste delene uten bakteppe under seg
    faktoren som `opacity`, og det samme gjør bakteppet selv: opasitet på
    elementet som har `backdrop-filter`, bevarer uskarpheten.
  - Fyllaget ved siden av et filterlag har sin egen dekkevne som stil, så
    faktoren ganges inn med `filter: opacity()` der.
  - Elementer over et bakteppe (bildepanelet, kortet med tittel) får ingen
    opasitet. Skyggene deres tones gjennom fargene: `zoneShadow` ganger
    alfaen med `--slaids-step-shadow-opacity`, som settes tilbake til 1
    under alt som allerede har opasitet.
  Hver tegnet del får faktoren nøyaktig én gang, så nedtoning ganges aldri
  (`e2e/presentation-step-effects.spec.ts` måler det). Kortets egne verdier
  (opasitet, fyll, gradient, mesh, uskarphet, lysstyrke, skygge) endres
  aldri, bare ganges med faktoren mens den er under 1. En aksentpille med
  effekt ligger i kortets fyll- og innholdsgruppe og har kortflaten som
  bakgrunn (§ 14.4); mens kortet er nedtonet, får pillen opasitet på en
  forfader og mister derfor sin egen uskarphet til nedtoningen er over.
- Animasjonen er CSS-overganger mot måltilstanden, med varighet fra
  `timing`. En ny navigasjon midt i en animasjon setter et nytt mål fra der
  den står; det finnes ingen kø.
- Mesh-gradienter i sliden fortsetter uten omstart: et trinnskifte bytter
  bare stil på sonene, aldri `key` eller montering.

### F. Navigasjon i PresentationPlayer

Spilleren forblir én komponent for lokal og offentlig visning. Posisjonen er
en markør `{ page, step }`, og all navigasjon går gjennom én ren funksjon
(C eier `src/ui/present/presentationCursor.ts`):

```ts
navigate(cursor, command, pages): { cursor; motion }
command = 'next' | 'prev' | 'first' | 'last' | { goto: number }
motion  = { kind: 'none' }
        | { kind: 'step'; page: number; from: number; to: number }
        | { kind: 'page'; from: number; to: number; direction: 1 | -1; adjacent: boolean }
```

- **Fremover**: neste trinn hvis det finnes, ellers neste side i trinn 0.
- **Bakover**: forrige trinn; fra trinn 0 forrige side i dens siste trinn.
- **Home**: første side, trinn 0. **End**: siste side, siste trinn.
  **Direkte navigasjon** (`startIndex`, `{ goto }`): trinn 0. **Escape**
  avslutter som før og gir tilbake siste forfattede slide.
- Pil høyre/venstre, PageDown/PageUp (presentasjonsfjernkontroller),
  mellomrom, klikk med mus, sveip og knappene forrige/neste er alle
  `next`/`prev`. Et trykk med finger på en coarse flate viser fortsatt
  kontrollene. Forrige er deaktivert i første side, trinn 0; neste i siste
  side, siste trinn. Telleren og `data-page` teller sider, ikke trinn.
- En kjørende miniapp eier fortsatt all input. Et trinnskifte er ikke et nytt
  besøk på siden (`visit`), så videoer startes ikke på nytt.
- B bruker `motion.kind === 'page'` til overgangen; C bruker
  `motion.kind === 'step'` til trinnanimasjonen. Ingen av dem har egen
  indeks eller egen tastaturhåndtering.

### G. Medier, miniapper og avledede sider

- Videoer og miniapper styres ikke av trinn i denne etappen: videosoner er
  aldri mål og påvirkes ikke av grupper eller fremheving; miniapp- og
  videoslides har ingen trinn. Automatisk avspilling skjer når siden kommer
  inn, som i dag.
- Inndelinger, forsiden, miniappslides, videoslides og avledede sider
  (referanser, QR) har ingen trinn; arbeidsflaten forklarer hvorfor.
- Offentlig delte presentasjoner får trinn og overganger gjennom det
  rensede øyeblikksbildet (`sharing.ts` slipper feltene gjennom). Edge-
  funksjonen sender dokumentet videre uendret; ingen ny utrulling trengs.

### H. Statisk rendering

PDF (begge veier), miniatyrer, filmstripen, eksempelsliden, vanlig
redigering, delte forhåndsbilder og agentens `render_slide_preview` uten
`step` viser alt faglig innhold i vanlig formatering, uten nedtoning.
Ingen PDF-side per trinn.

### I. Editoren

- **Overganger** (B): én gruppe «Overgang» som viser overgangen inn til
  gjeldende side, hva den er (type og varighet), og hvor den kommer fra
  (`Denne sliden`, inndelingen ved navn, `Presentasjonen`, `Standard`). Tre
  rader: denne sliden, inndelingen den hører til, presentasjonen. Hver rad
  har typevalg, varighet og «Arv» (fjerner overstyringen). Gruppen står i
  arbeidsflaten under for alle sidetyper, også der trinn ikke finnes.
  Filmstripen kan markere sider med egen overgang og antall trinn.
- **Arbeidsflaten «Presentasjonstrinn»** (D) følger mønsteret til
  temaarbeidsflaten (§ 15.6 A): nederst, ikke-modal, sammenfoldbar,
  høydejusterbar, og sliden skaleres alltid så den vises hel. Tema og
  Presentasjonstrinn deler denne bunnflaten med et valg mellom dem; ett om
  gangen er åpent. Gjenbruk temaflatens skall og butikkmønster
  (`themeWorkspaceStore`) i stedet for å kopiere det.
- Innhold: overgangsgruppen; en enkel nummerert liste med «Utgangstilstand»
  øverst og trinn 1…N under, hver med automatisk beskrivelse; legg til,
  dupliser, slett og flytt opp/ned (dra er valgfritt, aldri nødvendig);
  handlingsvalg per trinn (avdekk, skjul, fremhev, opphev fremheving, flere
  samtidig); varighet med «Momentant»; nedtoning for fremheving;
  overstyring av utgangstilstanden per element; «Spill av» som går gjennom
  sekvensen på scenen med neste/forrige og piltastene.
- **Forhåndsvisning.** Når arbeidsflaten er åpen på en innholdsslide med
  trinn, viser scenen tilstanden på valgt rad med ekte renderer og
  `PageStepProvider` rundt scenens slide (aldri filmstripen). Det skal være tydelig: et merke på scenen
  («Trinn 2 av 4 – forhåndsvisning»), og skjulte elementer tegnes som
  svake omriss slik at de kan velges, med en bryter for å se det publikum
  ser. Tekstredigering er av så lenge forhåndsvisningen vises.
  Sammenfoldet eller lukket flate gir vanlig redigering med alt innhold.
- **Valg av mål** skjer direkte på sliden: et trykk velger elementet, Shift
  (eller avkrysning på berøringsflate) legger til flere, og overordnet gruppe
  velges med samme hierarkiske regel som sonemodus (§ 10) eller fra
  sonestien. En gruppe som inneholder en video, merkes med at videoen ikke
  påvirkes.
- Hver endring er én domenekommando med `HUMAN_EDIT` og ett angresteg; en
  avsluttet glidebryterbevegelse er ett steg.
- Desktop og kompakt skall (§ 44.5): alle funksjoner kan nås med berøring og
  tastatur, ingen krever dragging eller hover. Bruk `/frontend-design`.
- Avledede sider og sider uten trinn kan ikke redigeres i flaten; den sier
  hvorfor.

### J. Agent Core, REST og MCP (E)

Tynne operasjoner over de samme domenekommandoene og funksjonene:

- `set_transition` `{ presentationId, scope: 'deck' | 'section' | 'slide',
  slideId?, transition: SlideTransition | null }`. `null` fjerner
  overstyringen (arv); for `deck` betyr den `none`. `section` krever en
  inndeling og setter `sectionTransition`.
- `set_presentation_steps` `{ presentationId, slideId, steps: [{ id?,
  actions }], initialVisibility? }`: erstatter hele sekvensen atomisk.
  Oppgitte trinn-id-er beholdes, nye får id. Tom liste fjerner trinnene;
  en tom liste med overstyringer av utgangstilstanden avvises
  (`INVALID_STEPS`), fordi overstyringene ellers ville forsvinne stille.
  Avvisninger peker på trinn og handling.
- `inspect_slide`: `transition { own, effective, source }`, og for
  innholdsslides `presentationSteps` med trinn (id, nummer, beskrivelse,
  handlinger), utgangstilstanden per element (skjult/synlig og om den er
  overstyrt eller avledet) og hvilke mål som kan brukes (elementer og
  grupper med navn og node-id). Valgfri `step` gir tilstanden i det
  trinnet.
- `get_presentation`: dekkets overgang, `sectionTransition` per inndeling,
  og per slide egen overgang og antall trinn.
- `render_slide_preview`: valgfri `step` (0…antall trinn) tegner den
  tilstanden statisk. Uten `step` som før: alt innhold.
- `validate_slide` gir varslene fra C. `duplicate_slide` følger D.
- Oppdater verktøyskjemaer, eksempler og `docs/AGENT_PRESENTATION_DESIGN.md`:
  gradvis avdekking passer når publikum ellers leser foran (en liste med
  argumenter, en prosess i steg, et spørsmål før svaret); fremheving passer
  når én del av en kompleks slide skal diskuteres. Bruk få trinn, ikke
  trinn på hver slide, og standardvarighetene. Overganger: én rolig standard
  for hele dekket, eventuelt en annen ved inndelinger; ikke ulike overganger
  for effektens skyld.
- Etter publisering: verktøylisten til Slaids Dev i ChatGPT må **oppdateres**
  (Refresh), fordi det kommer nye verktøy og endrede skjemaer. Tilkoblingen
  trenger ikke kobles til på nytt så lenge autentiseringen er uendret.

### K. Testkroker

Navnene er bindende for D og F; endringer avtales med F.

- `present-view`: `data-page`, `data-page-count` (som før),
  `data-step` (0 = utgangstilstand), `data-step-count`, `data-animating`
  (bare mens en overgang eller trinnanimasjon pågår) og `data-transition`
  (`crossfade` eller `fade-through` mens en overgang spilles).
- `.present__page[data-role="current"]` finnes alltid rundt siden som vises;
  under en overgang finnes i tillegg `.present__page[data-role="leaving"]`.
  Bare `current` har avspillingskapabilitet og miniappflate, `leaving` er
  `inert`.
- Effektiv opasitet for et element, målt som produktet av CSS-opasitet fra
  teksten eller bildet og opp til roten, er i ro nøyaktig 1 eller
  `dimOpacity`; et skjult element har i tillegg `visibility: hidden`.
- Med trinntilstand: `.slide-zone[data-node-id]` får
  `data-element-state="visible|partial|hidden"` (§ 24.2 H), der et nedtonet
  element er `partial`. Uten trinntilstand finnes ikke attributtet. Grupper
  har ingen DOM.
- Editoren: scenen har `data-step-preview="N"` mens et trinn forhåndsvises.
  Test-id-er: `steps-workspace`, `steps-row` (med `data-step-index`, 0 =
  utgangstilstand), `steps-add`, `steps-duplicate`, `steps-delete`,
  `steps-move-up`, `steps-move-down`, `steps-action-reveal`,
  `steps-action-hide`, `steps-action-highlight`,
  `steps-action-clear-highlight`, `steps-duration`, `steps-dim`,
  `steps-initial`, `steps-play`; for overganger `transition-kind`,
  `transition-duration`, `transition-inherit` og `transition-source`, hver
  med `data-scope="slide|section|deck"`.

### L. Arbeidsdeling, filansvar og PR-rekkefølge

Koordinatoren (denne paragrafen) eier kontrakten. Én eier per fil; den
som trenger en endring i en annens fil, avtaler den med eieren. A legger
grunnfunksjonene og tabellene som validering og avstemming trenger, før B og
C begynner: overgangenes standarder, grenser og lagringsregler øverst i
`transitions.ts`, trinnenes tabeller og
`eligibleElements`/`resolveStepTarget` i `presentationSteps.ts`. B og C
bygger på dem, så ingen regel finnes i to utgaver.

| Tråd | Eier | PR |
|---|---|---|
| A | typer i `types.ts`, skjema v31 og validering, grunnfunksjonene og tabellene B og C bygger på (overgangenes standarder, grenser og lagringsregler i `transitions.ts`, trinnenes tabeller, `eligibleElements` og `resolveStepTarget` i `presentationSteps.ts`), kommandoer i `src/domain/commands/presentation.ts` (overgang og trinn), `reconcilePresentationSteps` i begge commit-veiene, id-kart ved slideduplisering, bevart id ved konvertering, `repairPresentation`, `sharing.ts` | A1, grunnlaget, flettes først |
| C | resten av `src/domain/presentationSteps.ts` (tilstand, tid, beskrivelser, varsler), `src/ui/present/presentationCursor.ts`, trinneffekten i `SlideView`/flatelagene og `PageStepProvider`, markøren i `PresentationPlayer` | C1 (ren domene og markør) kan bygge på A1s gren; C2 (spiller og rendring) etter A1 |
| B | oppløsningen i `src/domain/transitions.ts` (`resolveSlideTransition`, under As del), sideovergangen i spilleren (egen komponent rundt sidene), overgangsgruppen i editoren | B1 etter A1; spillerdelen rebases på C2 |
| D | arbeidsflaten «Presentasjonstrinn», den delte bunnflaten med temaflaten, forhåndsvisning, valg av mål, avspilling på scenen, filmstripemerker | etter A1, C1 og C2 |
| E | Agent Core-operasjoner, REST/MCP-skjemaer, docs og agentinstruksjoner | etter A1, C1 og B1 |
| F | testpresentasjon, e2e- og integrasjonstester, visuell kontroll | testplan straks; tester etter hvert som PR-ene kommer; sist |

Flettingsrekkefølge: denne spesifikasjonen → A1 → C1 → B1 → C2 → B2 (spiller)
→ D → E → F. Uavhengige PR-er kan flettes i annen rekkefølge når de ikke
berører samme filer. Hver PR holder typesjekk, lint, enhetstester og bygg
grønne. Ingen konkurrerende skjemaøkninger: bare A øker skjemaversjonen.

### M. Akseptanse

F lager en testpresentasjon (fixture i `e2e/` og eksempeldekk for agenten)
med alle tre overgangstypene, arv på alle nivåer, samtidige handlinger,
hierarkisk sonelayout med grupper, animert mesh-bakgrunn og fremheving av
gjennomsiktige kort med bakgrunnsuskarphet. Kontroller:

- Fremover og bakover gir riktig tilstand og riktig side, også ved raske
  gjentatte trykk; ingen fastlåst animasjon.
- Sonenes geometri er identisk i alle trinn (samme rektangler som uten
  trinn).
- Eldre presentasjoner oppfører seg som før: momentane skift, ingen trinn.
- Lokal og offentlig presentasjonsmodus er like.
- PDF inneholder alt faglig innhold.
- Duplisering, sletting, flytting, deling, konvertering, sandkasse og
  angre/gjør om gir gyldige referanser etter D.
- Videoer og miniapper virker som før; aldri to aktive spillere.
- `prefers-reduced-motion` gir momentane endringer med samme trinn.
- Bakgrunnsuskarpheten er bevart på nedtonede og avdekkede kort.
- Under en overgang, i begge retninger, endrer ingen skjult eller nedtonet
  tilstand seg på den utgående siden, og filmstripens miniatyrer viser
  aldri trinntilstand.
- Desktop og mobil er tilfredsstillende.
- REST, MCP og editoren gir samme resultat for samme endring.

Kjør enhetstester, integrasjonstester og nettlesertester, og kontroller
faktisk i nettleseren. Rapporter hva som er kontrollert og hva som gjenstår
som manuell aksept.

---

## 24.2\. Nøkkelbilder (22.12.2026)

**Status: under bygging.** A1 er bygget (22.12.2026): datamodellen,
hierarkiet, rammene, tilstanden, avstemmingen og kommandoene (A–E, og L til og
med v32). C1 er bygget (22.12.2026): sliden tegnes i et nøkkelbilde, med opasitet,
forskyvning, bevegelse og skjult video (H). C2 er bygget (22.12.2026):
justeringen av slidetittel og tittelpanel, og tittelpanelet oppe og nede (H).
C3 er bygget (22.12.2026): skriveeffekten (H).
B1 og B2 er bygget (22.12.2026): kurvene, bevegelsesplanen, tilstandsmaskinen og
spilleren (F og G). D1 og E1 er bygget (22.12.2026):
redigeringsflaten og filmstripen, bak adressebryteren (J). Formulert på grunnlag av
eierens bestilling «Erstatt presentasjonstrinn med nøkkelbilder»
(22.12.2026). Paragrafen er normativ for arbeidstrådene A–H og erstatter
presentasjonstrinnene i § 24.1 når overgangen (PR S i N) er slått sammen.
Overgangene mellom slides (§ 24.1 B) består som en egen funksjon. Øvrige
invariants består. Hver tråd oppdaterer sin del her, og berørte paragrafer og
README, til den faktiske løsningen.

Brukeren sier hvordan sliden ser ut på bestemte tidspunkter, og Slaids regner
ut bevegelsen mellom dem. Den enkle bruken – avdekk ett kort om gangen – skal
fortsatt ta svært få trykk. Prioriteringen ved tvil er: forutsigbarhet, enkel
direkte manipulering, tydelig hva man redigerer, umiddelbar tilbakemelding,
enkel navigasjon, stabile overganger.

Utenfor denne omgangen: animert sonegeometri, skriftstørrelse, farge, rotasjon
og zoom; animasjon av enkeltord eller tekstutvalg; egne kurver; tradisjonell
tidslinje; PDF-side per nøkkelbilde; automatisk videreføring til neste slide.
Bakgrunn, logo og fremdriftsindikator er som før i alle nøkkelbilder.

**Hva som er låst, og hva som er åpent.** A–I, K og M–O er låst når denne
paragrafen er slått sammen. J (redigeringsflaten) skiller mellom det
bestillingen avgjør, og utformingen, som er åpen til eieren har vurdert den
interaktive prototypen. Endringer i det låste går gjennom tråd A og føres inn
her før noen bygger på dem.

### Begreper

- **Nøkkelbilde**: en fullstendig visuell tilstand for sliden. Det første har
  indeks 0 i koden og heter «Nøkkelbilde 1» for brukere og agenter.
- **Element**: noe som har egen tilstand – en gruppe, et innhold, en del av et
  innhold, slidetittelen eller en linje på en inndeling.
- **Ordinær verdi**: slik elementet ser ut uten nøkkelbilder.
- **Egen verdi**: det nøkkelbildet sier om elementet. **Samlet verdi**: det som
  tegnes, når elementene over er regnet med.
- **Overgang**: bevegelsen inn til et nøkkelbilde fra det forrige.

### A. Datamodell (skjema v32)

```ts
ContentSlide.keyframes?: Keyframe[]     // minst ett; fravær = ingen nøkkelbilder
SectionSlide.keyframes?: Keyframe[]     // også forsiden
Presentation.keyframePresets?: KeyframePreset[]  // aldri i delt øyeblikksbilde

interface Keyframe {
  id: string                            // stabil, newKeyframeId() = createId('kf')
  entry?: KeyframeEntry                 // overgangen INN hit; ligger ubrukt på det første
  elements?: Record<ElementId, ElementState>
}

interface KeyframeEntry {
  start?: 'auto'                        // fravær = klikk
  waitMs?: number                       // bare ved 'auto': ventetid etter at forrige overgang er ferdig
  durationMs?: number
  easing?: KeyframeEasing
}

interface ElementState {
  opacity?: number                      // fravær = 1
  x?: number | 'left' | 'right'         // fravær = 0; kantnavn = forankret rett utenfor den kanten
  y?: number | 'top' | 'bottom'
  align?: TextAlign                     // fravær = tittelens ordinære justering
  panel?: 'down'                        // fravær = oppe
  written?: false                       // fravær = skrevet
  motion?: { durationMs?: number; easing?: KeyframeEasing; delayMs?: number }
}

type KeyframeEasing = 'linear' | 'ease-in' | 'ease-out' | 'ease-in-out' | 'spring'
```

- **Fravær betyr den ordinære verdien, aldri «som forrige nøkkelbilde».** Hvert
  nøkkelbilde kan derfor leses alene, og en endring i ett kan ikke endre et
  annet. Bare avvik lagres, så nytt innhold er synlig i alle nøkkelbilder uten
  at noe skrives, og kostnaden er null for en slide uten nøkkelbilder.
- Nøkkelbilder inneholder aldri tekst, bilder, sonetrær eller andre
  innholdsdata, og leses aldri av geometri, innholdstilpasning,
  minimumsstørrelser eller fit-vakten.
- En `motion` uten andre felt er lovlig: elementet har egen timing inn hit. En
  egen varighet på 300 ms er et valg og lagres; det gjør den ikke i `entry`,
  der den er standarden.

| Verdi | Standard | Lovlig |
|---|---|---|
| `durationMs` | 300 ms | 0–10 000 hele ms; 0 = momentant |
| `waitMs` | 0 | 0–60 000 hele ms |
| `delayMs` | 0 | 0–10 000 hele ms |
| `easing` | `ease-in-out` | de fem over |
| `opacity` | 1 | ethvert tall i 0–1; kontrollene i flaten har steg på 0,1 |
| `x`, `y` | 0 | hele px i 1600 × 900, begrenset som i E |
| nøkkelbilder per slide | – | høyst 60 |

**Stegene på 10 % er en regel for kontrollene i flaten, ikke for dataene.**
Skjemaet, innlastingen, avstemmingen og kommandoene godtar hele området og
runder aldri av. Eldre nedtoninger som 0,35 består derfor, også når de lagres i
en hurtiginnstilling og brukes på andre elementer, og det gjør også produktet
når en gruppe forsvinner (0,5 × 0,35 = 0,175, se D). Agentene får beskjed om å
bruke steg på 10 %, men avvises ikke uten.
Flaten viser slike verdier i hele prosent. Standardverdier lagres aldri. Alt dette står ett sted, `src/domain/keyframes/model.ts`.

`keyframes` og `presentationSteps` kan aldri stå på samme slide, og et dokument
med begge er ugyldig. Miniapp-,
video- og avledede slides har ingen nøkkelbilder.

### B. Elementer og referanser

`slideElements(slide)` gir hele hierarkiet i lesefølge, med id, type, nivå over
og navn. Det er den eneste listen over hva som kan styres; editoren, agentene,
valideringen og rendreren bruker den samme.

| Element | `ElementId` | Klasse | Egenskaper |
|---|---|---|---|
| Sonegruppe | delingsnodens id | `object` | opasitet, x, y |
| Innhold i en sone (beholder, kort, bilde, bildekort, video) | innholdets id | `object` | opasitet, x, y |
| Kortets tittelpanel | `<innhold>#title` | `card-title` | opasitet, panel, justering |
| Kortets titteltekst | `<innhold>#title-text` | `text` | opasitet, skrevet |
| Innholdspanel (kort med tittel og bildekort) | `<innhold>#body` | `panel` | opasitet |
| Delfelt | `<innhold>#field:<delfeltets id>` | `text` | opasitet, skrevet |
| Bildetekst | `<innhold>#caption` | `text` | opasitet, skrevet |
| Slidetittel med eventuell pille | `__title__` | `title` | opasitet, x, y, justering |
| Slidetittelens tekst | `__title__#text` | `text` | opasitet, skrevet |
| Inndelingens (forsidens) tittel | `__section_title__` | `object` | opasitet, x, y |
| Inndelingens undertittel | `__section_subtitle__` | `object` | opasitet, x, y |
| Teksten i hver av dem | `…#text` | `text` | opasitet, skrevet |

- En endesones node-id er aldri et element: `splitLeaf` gjenbruker den på
  gruppen som erstatter sonen. Luft og tomme soner er ikke elementer.
- Delfeltets nøkkel har innholdets id foran, fordi eldre dekk kan ha kopier som
  deler delfelt-id.
- **Ingen doble nivåer i grensesnittet.** Når to nivåer er samme visuelle
  objekt, sier `slideElements(slide, theme)` det (`sameAs`), og flaten viser ett
  nivå med begge egenskapssettene. Elementet med `sameAs` vises ikke; det det
  peker på, vises og bærer egenskapene de har felles: et enslig delfelt peker på
  beholderen, teksten i en slidetittel uten pille på tittelen, og en gruppe med
  bare ett element under seg på det elementet, så en verdi på et enslig kort
  aldri gjelder et nytt kort i gruppen. Pekeren kan gå i flere ledd, og bare
  `sameAs` avhenger av temaet. Lagringen er alltid på
  elementet egenskapen hører til, så et nytt delfelt eller et annet temavalg
  endrer ingen data.
- Hva hver klasse støtter, står i én tabell (`ELEMENT_PROPERTIES`). En egenskap
  elementet ikke støtter, avvises av kommandoene.

### C. Tilstand

Ren funksjon av sliden og indeksen, uten historikk:

```ts
keyframeCount(slide): number                    // 0 uten nøkkelbilder
slidePoseAt(slide, index): SlidePose | null     // egne verdier, alle felt utfylt
resolvePose(slide, pose, frames): ResolvedPose  // samlet, per element
interface ResolvedElement { opacity: number; x: number; y: number; hidden: boolean }
```

- Samlet opasitet er produktet av egne opasiteter fra elementet og opp:
  gruppene, innholdet, panelet, teksten. Samlet forskyvning er summen. Hver
  tegnet del får hvert nivås faktor nøyaktig én gang, og faktorene ganges med
  temaets og elementets egen gjennomsiktighet uten å endre den.
- **Hvert nivå interpoleres for seg**, og produktet tas i hvert øyeblikk. To
  nivåer med ulik varighet kan derfor ikke forenkles til én animasjon av
  produktet.
- **`hidden` har én definisjon, og bare `resolvePose` avgjør den:** samlet
  opasitet er 0, rammen flyttet med samlet forskyvning ligger helt utenfor
  sliden, eller elementet er et tittelpanel som er nede, eller teksten i det.
  Et panel som er nede, beholder sine egne verdier. Rammene er en påkrevd inngang (`elementFrames`, E), så ingen kan spørre
  om et element er skjult uten dem. `SlidePose` alene sier ikke noe om det.
- Et skjult element beholder plassen, men kan ikke trykkes, få fokus eller leses
  opp. Under en overgang tegnes elementet til den er ferdig, men det er
  måltilstanden som avgjør om det kan brukes.
- `slideKeyframes(slide)` er den ene inngangen for avspiller og rendrer: slidens
  nøkkelbilder, ellers nøkkelbildene trinnene tilsvarer (L), ellers ingenting.
  Dermed går eldre trinn gjennom den nye motoren fra første leveranse, og det
  finnes aldri to rendringsveier for tilstand.

### D. Kommandoer og strukturendringer

`src/domain/commands/keyframes.ts` (A), brukt av både editoren og Agent Core:

| Kommando | Regel |
|---|---|
| `insertKeyframe` | `after`: et nøkkelbilde (utelatt: det siste), eller `null` for før det første. Kopi av **tilstanden** til det foregående, uten timing. Før det første: kopi av det første. På en slide uten nøkkelbilder: ett ordinært nøkkelbilde. |
| `duplicateKeyframe` | Kopi med alt, også overgang og egen timing, rett etter |
| `deleteKeyframe`, `moveKeyframe` | De andres tilstand er urørt. Overgangen følger nøkkelbildet sitt. Uten nøkkelbilder igjen fjernes feltet |
| `setKeyframeEntry` | Start, ventetid, varighet og kurve; `null` per felt = standard. Ventetiden forsvinner når starten blir et trykk |
| `setElementValues` | Verdier for ett eller flere elementer. `scope`: `this`, `following` (dette og alle etter) eller `all`. Skriver bare egenskapene som er oppgitt, aldri andre; `null` = ordinær verdi. Tar tall og kantnavn, og begrenser tallene i hvert nøkkelbilde for seg |
| `setElementMotion` | Egen varighet, kurve og forsinkelse, samme `scope`; `null` = følg nøkkelbildet |
| `setKeyframes` | Erstatter hele sekvensen atomisk. Bare tall som er nye, begrenses |

Første kommando på en slide med trinn gjør trinnene om til nøkkelbilder (L) i
samme angresteg. Hver kommando er ett angresteg, også på tvers av nøkkelbilder.
En kommando som ikke endrer noe, gir samme dokumentobjekt tilbake. Avvisningene
har kodene `INVALID_KEYFRAMES` (med `keyframeIndex` og `elementId`) og
`KEYFRAME_NOT_FOUND`.

**Avstemming.** `reconcileKeyframes(before, after)` kjøres én gang per kommando
på samme steder som i dag (`commit` i `store.ts`, `mutatePresentation` i Agent
Core) og uten `before` i `repairPresentation`. Aldri i `withSlide`.

| Hendelse | Resultat |
|---|---|
| Flytting, omorganisering eller deling på samme slide | Innholdets tilstand følger med. Den nye gruppen rundt gjelder i tillegg |
| En gruppe forsvinner | Gruppens verdier føres ned på de største målene under den som står igjen: opasitet ganges, piksler legges sammen, barnets kantforankring og egen timing går foran gruppens. Er gruppen forankret til en kant og barnet forskjøvet i den, får barnet pikslene de til sammen ble tegnet med. Publikum ser det samme. Det gjelder også et element som ble flyttet et annet sted på sliden av kommandoen som fjernet gruppen |
| Sletting av innhold, delfelt, bildetekst eller tittel | Tilstanden fjernes; angre gir den tilbake |
| Konvertering | Innholdets og delfeltenes id-er består, så tilstanden for helheten og for deler som fortsatt finnes, består. Deler som forsvinner, mister sin |
| Duplisering av slide | Tilstanden følger kopiens elementer. Nye nøkkelbilde-id-er |
| Duplisering eller kopiering av en sone på samme slide | Kopien får originalens tilstand i hvert nøkkelbilde |
| Innliming, sandkasse, flytting til en annen slide | Ordinær tilstand, altså synlig i alle nøkkelbilder. En hel parkert slide beholder sine |
| Tema og sonegeometri | Pikselverdier står; det som tegnes, begrenses på nytt (E). Kantforankring regnes på nytt |

Id-kartet fra `cloneSubtreeWithNewIds` og `cloneContentWithNewIds` må derfor
også omfatte delfelt. Avstemmingen er deterministisk og idempotent, og
tilstandsfunksjonen tåler ukjente id-er. Ingen kommando nekter brukeren en
strukturendring på grunn av nøkkelbilder.

### E. Forskyvning

- Positiv x er mot høyre, positiv y er nedover, uavhengig av zoom og skjerm.
  Forskyvning flytter bare tegningen, aldri soner.
- **Rammen** til et element er boksen det tegnes i, med skyggen når det kaster
  en, og hele pillen når tittelen har en. En gruppes ramme omslutter
  elementene under den før forskyvning. Tittelens ramme følger justeringen i
  nøkkelbildet. `elementFrames(slide, geometry, pose, measured?)` (A) er den ene
  kilden.
- **Tekstbrede rammer** – tittel- og inndelingspiller, og tittelpanelet i kort
  med fane eller svevende tittel – kjenner bare rendreren nøyaktig. Den (C) gir
  dem i `measured`. Uten måling er rammen den største boksen geometrien gir
  elementet, aldri et tekstestimat. På en inndeling er den hele `areaRect` i
  høyden, fordi en linje som står alene, plasseres ulikt i avspilleren og i
  editoren. **En umålt ramme omslutter derfor alltid den tegnede**, og grensene
  den gir, er aldri trangere. Følgen er:
  - et tall som setter elementet helt utenfor i flaten, begrenses aldri av
    kommandoen, så ingen stripe blir stående igjen;
  - et tall som går lenger enn den tegnede rammen tilsier, begrenses når sliden
    tegnes;
  - umålt `hidden` tar bare feil én vei: Et tekstbredt element kan være meldt
    som synlig selv om det så vidt er utenfor, men aldri som skjult mens
    publikum ser det. Kantforankring er nøyaktig begge steder.
- For rammen `x, y, w, h` på en slide `W × H` går samlet forskyvning fra
  `−(x + w)` til `W − x` og fra `−(y + h)` til `H − y`. Et elements egne
  grenser er disse minus forskyvningen over det, og 0 er alltid lov. Grensene
  rundes utover til hele px, og et kantnavn løses til nøyaktig den samme
  grensen.
- Et kantnavn løses til grensen på den aksen når sliden tegnes. Et tall
  begrenses når det settes, og på nytt når det tegnes; det lagrede tallet
  endres aldri av at geometrien endres.
- Kantnavn og tall blir til piksler ett sted, i `resolvePose` (A, C over).
  Rendreren og redigeringsflaten kaller den med målte rammer; kommandoene,
  valideringen og agentene uten måling. Rammene til soner, grupper og alt
  innhold, også video, kommer fra geometrien og er identiske begge steder.
  Spilleren kaller den ikke og måler aldri.
- **Tegnerekkefølge:** slidetittel, soner i lesefølge, logo,
  fremdriftsindikator. Rekkefølgen er den samme i alle nøkkelbilder. Hver sone
  er sin egen stablingskontekst på en slide med nøkkelbilder, ellers kan
  innholdet i ett kort legge seg over nabokortet.
- Slidekanten beskjærer. Sonen selv beskjærer ikke, men bilder og tekstfelt
  beholder sin egen beskjæring.

### F. Overganger og timing

```ts
motionPlan(slide, from, to): MotionPlan       // B, ren funksjon
interface MotionPlan { tracks: PropertyTrack[]; totalMs: number }
interface PropertyTrack {
  elementId: ElementId
  property: 'opacity' | 'x' | 'y' | 'align' | 'panel' | 'written'
  from: …; to: …; delayMs: number; durationMs: number; easing: KeyframeEasing
}
```

- Bare egenskaper som endrer seg, får et spor. Elementets `motion` i
  målnøkkelbildet går foran nøkkelbildets standard, felt for felt. Alle starter
  samtidig, med mindre de har egen forsinkelse. `motion` gjelder bare elementets
  egne egenskaper og arves ikke av delene inni det. `totalMs` er slutten på det
  siste sporet.
- **Kurver** (`src/domain/keyframes/easing.ts`): én tabell gir både CSS-verdien
  og den samplede funksjonen (`easingCss`, `easingProgress`). `spring` går
  omtrent 10 % over målet én gang og legger seg til ro. For opasitet og skriving
  brukes `ease-out` i stedet, så verdiene aldri går over grensen eller baklengs;
  byttet står alt i sporet. For `panel` og `align` speiles den delen som går
  over målet, så tittelpanelet og en justert tittel spretter tilbake fra
  endestillingen og aldri forbi den; ellers ville det åpnet seg en glipe mot
  innholdspanelet, eller teksten ville gått ut over kanten. Rendreren leser
  forløpet med `trackEasingCss` og `trackProgress`, som kjenner regelen. I
  nettlesere uten CSS `linear(…)` lander disse to mykt i stedet.
- **Bakover** spilles overgangen til nøkkelbildet man forlater, baklengs: samme
  spor, uten forsinkelser, høyst 300 ms, `ease-in-out`. En lang skriveeffekt
  skal ikke holde foredragsholderen igjen.
- Andre hopp enn til nabonøkkelbildet er momentane.

### G. Avspilling

Markøren er fortsatt `{ page, step }`, der `step` er indeksen til
nøkkelbildet, så posisjoner fra eldre trinn er de samme. All avspilling går
gjennom én ren tilstandsmaskin (B, `src/ui/present/keyframePlayback.ts`) som
spilleren og editorens forhåndsvisning deler:

```ts
interface Playback {
  cursor: PresentationCursor
  motion: CursorMotion
  phase: { kind: 'rest' } | { kind: 'moving'; until: number } | { kind: 'waiting'; until: number }
  held: boolean                               // automatisk videreføring er stanset
  clickWaitMs: number | null                  // satt når sekvensen spilles uten trykk
}
type PlaybackEvent =
  | { kind: 'command'; command: NavigationCommand; now; reducedMotion? }
  | { kind: 'clock'; deadline: number; now; reducedMotion? }   // fristen tidtakeren ble satt for
  | { kind: 'page-settled'; motion: CursorMotion; now }        // slideovergangen for denne bevegelsen
startPlayback(cursor, pages, now, clickWaitMs?): Playback      // åpning, «Spill fra start», «Spill herfra»
playEntry(cursor, pages, now, reducedMotion?): Playback        // «Vis overgang»: spiller den ene og blir stående
playingPlan(state, pages): MotionPlan | null                   // det rendreren skal vise nå
playback(state, event, pages): Playback
nextDeadline(state): number | null
```

| Hendelse | Resultat |
|---|---|
| Neste under en overgang mellom nøkkelbilder | Overgangen fullføres straks. Markøren står |
| Neste i ro eller under ventetid | Neste nøkkelbilde, ellers neste slide. `held` oppheves |
| Forrige, når som helst | Forrige nøkkelbilde, ellers forrige slides siste. `held` settes |
| Overgangen er ferdig, og neste nøkkelbilde er automatisk | `waiting` i `waitMs`, så videre, med mindre `held` |
| Siste nøkkelbilde | Stopper. Aldri automatisk til neste slide |
| Slide kommer inn forfra | Nøkkelbilde 1. Automatisk ventetid begynner når slideovergangen er ferdig |
| Slide kommer inn bakfra, `End`, hopp til et bestemt nøkkelbilde | Riktig tilstand uten animasjon, og `held` |
| `Home`, hopp til en slide | Nøkkelbilde 1 uten animasjon, automatisk videreføring som normalt |
| «Spill herfra» i editoren | Valgt nøkkelbilde uten animasjon, automatisk videreføring som normalt |

- «Fullføres straks» gjelder overganger mellom nøkkelbilder. Under en overgang
  mellom slides gjelder § 24.1 B: et nytt trykk avslutter den og går videre.
- Det finnes høyst én tidtaker, satt fra `nextDeadline` og kastet ved hver ny
  tilstand. Ingen kø og ingen `animationend`. Navigasjon, sidebytte og avslutning
  etterlater derfor ingen foreldede hendelser.
  En hendelse som likevel kommer fra en tilstand som er forlatt, gjenkjennes på
  fristen eller bevegelsen den bærer, og gjør ingenting.
- Under en slideovergang er fasen `moving` uten frist. Scenen melder
  `page-settled` når overgangen er ferdig, og straks når ingen overgang spilles.
- `useKeyframePlayback` gir tilstandsmaskinen klokken. Spilleren bruker den, og
  editorens forhåndsvisning skal bruke den samme. `data-animating` på
  `present-view` følger fasen `moving`.
- `prefers-reduced-motion`: tilstanden skifter straks. Tiden overgangen ellers
  ville tatt, legges til ventetiden før et automatisk nøkkelbilde, så rytmen
  består, og et trykk går alltid videre.
- Kopien av siden man forlater ved en slideovergang, tegnes stille i
  nøkkelbildet den ble forlatt i.
- Tastatur, fjernkontroll, berøring, miniapplås og delt visning er som i
  § 24.1 F.

### H. Rendring

- `PagePoseProvider` (C) erstatter `PageStepProvider`, med verdien
  `{ pose: SlidePose; motion: MotionPlan | null }`, rundt nøyaktig én sides
  undertre. Uten provider tegnes sliden med samme DOM som før.
- **DOM-en står alltid i måltilstanden.** Bevegelsen er et lag av
  nettleserens egne animasjoner (Web Animations) over den. Å fullføre eller
  avbryte er å fjerne laget. React tegner én gang per nøkkelbilde, aldri per
  bilde i animasjonen, og stilattributtene som innholdstilpasningen lytter på,
  endres ikke underveis. CSS-egenskapene som bærer opasiteten, settes på sonens
  ytterste boks, også for delene inni; ellers måler innholdstilpasningen på
  nytt.
- **Hver boks bærer sin tilstand.** Sonen til et innhold, tittelsonen og hver
  pille på en inndeling er en `pose-box` (`elementPose.ts`): forskyvningen er
  `translate`, og opasitetene er én egenskap per gruppe over innholdet, én for
  innholdet selv og én per del. `slide.css` («Nøkkelbilder») ganger dem der de
  tegnes. En gruppe tegner ingenting selv, så en endring på den er én animasjon
  per boks i den, med samme start.
- **Avstander legges sammen.** Forskyvningen inn til et nøkkelbilde animeres
  som avstanden som gjenstår, lagt til boksens egen (`composite: add`). Da får
  en gruppe og et kort i den hver sin varighet. Et element som er forankret til
  en slidekant i begge nøkkelbildene, blir stående der når gruppen flyttes.
- **En ny plan midt i en bevegelse** begynner i verdiene som vises, så ingenting
  hopper. Det den ikke har spor for, går resten av veien samtidig, og er framme
  senest når den er ferdig. Samme plan tegnet på nytt fortsetter der den var.
- **Skyggen følger det som vises.** Et sammenhengende kort kaster én skygge for
  det tittelpanelet og innholdet har felles; er den ene tydeligst, kaster den
  resten selv. Piller toner skyggen med seg.
- **Delestreken** mellom to delfelt er aldri tydeligere enn det svakeste av dem.
- Bare titler som er forskjøvet, måles for å tegnes (`poseMeasure.ts`). Rammene
  til alt annet som kan forskyves, kommer fra geometrien.
- **Uskarphet bak flater må overleve.** Målt i Chromium 159 (22.12.2026):
  `opacity`, `filter`, `clip-path` og `will-change: opacity` på en forfader
  fjerner `backdrop-filter`. `transform`, `overflow: hidden`/`clip`,
  `isolation` og `z-index` gjør det ikke, og det gjør heller ikke `opacity`
  eller `clip-path` på selve filterlaget. Derfor:
  - forskyvning er `translate` på elementets boks, og kan stå på forfedre;
  - opasitet følger fordelingen i § 24.1 E: så høyt oppe som mulig uten et
    filterlag under, ellers på hver del. Flere nivåer kombineres med registrerte
    CSS-egenskaper, én per nivå, som ganges der de tegnes. En nestet opasitet
    på 0,5 × 0,5 er målt til 0,25 med hver sin varighet;
  - beskjæring av tittelpaneler er `overflow: clip`, aldri `clip-path` på en
    forfader.
- **Slidetittel.** Justeringen i et nøkkelbilde flytter tittelen innenfor
  tittelsonen den ordinære justeringen gir. Den endrer aldri tittelsonen,
  logoens rad eller hovedområdet. Pillen måles én gang i hver ende; plassering,
  hjørner, polstring og utstrekning mot kanten animeres samlet uten ny
  tekstmåling. Står logoen i tittelraden på siden tittelen flyttes til, er
  pillen en vanlig pille der, ikke kantforankret. Formen i hver justering
  regnes ut av tekstens bredde (`slideTitleShape.ts`), og en avbrutt bevegelse
  begynner i en blanding av dem (`titleMotion.ts`). Får tittelen en justering i
  noe nøkkelbilde, settes skriften etter plassen en vanlig pille har, så den er
  like stor i alle. Bredden på teksten animeres aldri, bare polstringen: en ny
  tilpasning av skriften midt i bevegelsen ville ellers målt mot feil plass.
- **Tom pille.** Skjult eller uskrevet tekst endrer ikke pillens størrelse.
- **Tittelpanel nede** er panelet flyttet ned bak innholdspanelets overkant og
  beskåret der, så det aldri synes gjennom et gjennomsiktig innholdspanel, i
  noe øyeblikk eller noen utforming (sammenhengende, fane, svevende).
  Innholdspanelet beholder størrelse og plass. I den sammenhengende utformingen
  får det runde øvre hjørner når panelet er nede, og skyggen følger det som
  vises. Beskjæringen er et vindu rundt headeren (`.card-header-window`) som
  slutter ved innholdspanelets overkant. Er panelet helt oppe, beskjærer det
  ingenting, og kortet tegnes som ellers.
- **Justering av tittelpanel.** Fyller panelet kortets bredde, står det stille,
  og teksten flyttes i det. Er det smalere, flyttes panelet med teksten i.
  Kortutformingen avgjør hvilket (`titledCardStyles`), og hjørnene følger
  den plasseringen panelet har. Panelets bredde og tekstens linjebrytning er de
  samme i alle justeringer: begge ender måles én gang, og bare flyttingen
  animeres. Den kombineres med oppe/nede som en uavhengig akse.
- **Skriving** avdekker ferdig lagt ut tekst i leserekkefølge, ett
  brukeropplevd tegn om gangen (`Intl.Segmenter`). Et bilde, et punktmerke eller
  en henvisning i teksten er ett steg. Teksten måles én gang før start, og
  verken DOM, linjebrytning eller skriftstørrelse endres underveis.
  Tekstboksen beskjæres langs målte tegnkanter, ett bilde i animasjonen per steg
  (`textWriting.ts`); en aksentpille med uskarphet mister den da mens teksten
  skrives, og det er godtatt. En tabell skrives celle for celle. Skjermlesere
  får hele teksten fra første tegn. Mens den er uskrevet, kan den verken leses
  opp eller få fokus, som annet publikum ikke ser.
- **Video.** Opasitet og forskyvning gjelder rammen rundt spilleren. En video
  som er `hidden`, kan ikke starte, ha lyd eller ta imot trykk. Blir den skjult
  mens den spiller, stoppes den idet overgangen begynner. Er den åpen i den store
  visningen, lukkes den. Automatisk start skjer første gang videoen
  blir synlig under besøket på sliden, og ellers gjelder § 26.1 uendret.
- En animert mesh fortsetter uten omstart: et nøkkelbilde bytter aldri `key`
  eller montering.

### I. Statisk visning og deling

PDF, vanlige miniatyrer, delte forhåndsbilder og agentens forhåndsvisning uten
`keyframe` viser alt innhold i ordinær utforming. Miniatyrer av nøkkelbilder i
filmstripen tegnes med `PagePoseProvider` uten bevegelse. Delte presentasjoner
får nøkkelbildene med øyeblikksbildet; hurtiginnstillingene publiseres ikke.
Edge-funksjonen er uendret.

### J. Redigeringsflaten

**Avgjort av bestillingen.** Avsnitt 12–15 og 17 i den gjelder fullt ut. Det
viktigste:

- «Nøkkelbilder» tar plassen til «Presentasjonstrinn» i bunnflaten den deler
  med Tema, med samme sammenfolding og høydejustering. Stor skjerm går foran;
  flaten skal ikke være ødelagt på små.
- Scenen viser sliden i valgt nøkkelbilde med den ekte rendreren. Tekst og
  soner kan ikke endres der. Hele sliden er synlig uansett høyde på flaten, og
  flaten viser hvilket nøkkelbilde som redigeres. Lukket eller sammenfoldet flate gir vanlig
  redigering med alt innhold.
- Et trykk velger objektet som helhet, gjentatte trykk på samme sted går ett
  nivå dypere. Stien vises som knapper, og pekeren over et nivå viser det på
  sliden. «Alle elementer» når også det som er skjult, utenfor sliden eller
  vanskelig å treffe. Shift-trykk velger flere; da vises bare felles
  egenskaper, og ulike verdier merkes.
- Opasitet: glidebryter i steg på 10 %, tall, «Skjul», «Vis» og tilbakestilling.
  Forskyvning: dra på sliden, tall for x og y, fire hurtigvalg for kantene og
  tilbakestilling.
- Sekundært valg per egenskap: bare dette, dette og etterfølgende, eller alle.
- Egen timing på et element er tydelig merket og kan nullstilles.
- Skjulte elementer har diskrete, stiplede omriss, som kan slås av for å se
  nøyaktig det publikum ser.
- «Vis overgang», «Spill fra start», «Spill herfra» og stopp bruker
  tilstandsmaskinen og rendreringen i G og H, uten markeringer. I tillegg kan
  hele sekvensen spilles uten trykk.
- Filmstripen folder ut den aktive sliden med innrykkede miniatyrer. Hver viser
  nummer og faktisk tilstand. Ved overgangen den gjelder, står varigheten,
  klikk eller automatisk, og ventetiden når den finnes. Den har innsetting (også
  først) etter dagens mønster for slides, duplisering, sletting og flytting. Pil
  opp og ned går gjennom nøkkelbildene og videre til neste slide, men ikke fra
  tallfelt og menyer. Filmstripen følger valgt nøkkelbilde slik den i dag følger
  valgt slide.
- Hurtiginnstillinger brukes med ett trykk, og bare de som passer elementet,
  vises. Egne kan lagres fra gjeldende verdier, med valg av hvilke egenskaper de
  omfatter, og navngis, endres og slettes i flaten.

**Valgt etter at eieren har vurdert prototypen** (D1, bak `?nokkelbilder`):

- Prototypen (`prototypes/keyframes`) er fasit for plassering, ordlyd og
  utseende. Kontrollene står som grupper side om side, slik temaflaten gjør det.
  Uten valgt element gjelder de overgangen til nøkkelbildet, med element gjelder
  de elementet, så flaten aldri viser begge deler samtidig.
- Det sekundære valget «Bruk på» står som en meny i hver gruppe.
- «Alle elementer» står i inspektørens plass på stor skjerm og som en gruppe i
  flaten på liten.
- Egen timing på et element, med startforsinkelse, er en egen gruppe.
- Festet til midtlinjen kan ikke slås av med en tast. Når det først er våkent på
  en akse, er det våkent resten av draget. Et element som står ved en kant,
  holdes der til draget har gått mer enn 10 skjermpiksler.
- Escape avbryter et drag, stopper avspillingen, og går ellers ett nivå ut til
  ingenting er valgt.
- «Spill alt uten klikk» venter 800 ms der publikum ville ventet på et klikk.
- Overgangen inn til sliden (§ 24.1 I) står ved det første nøkkelbildet, og på
  slider som ikke har eller ikke kan ha nøkkelbilder.
- En slide uten nøkkelbilder viser alt innhold. Den første endringen lager det
  første nøkkelbildet i samme angresteg.

- Hurtigvalgene (F2) står blant gruppene for det valgte: kommandoene først, og
  hurtiginnstillingene foran «Bevegelsen hit». En kommando som lager et nytt
  nøkkelbilde, velger det. «Dette» i stedet for «Nytt nøkkelbilde» gjelder til
  det byttes tilbake.
- En ny hurtiginnstilling omfatter alt det valgte har, til noe krysses av. Det
  som ikke kan lagres sammen, som forskyvning og skrevet tekst på slidetittelen,
  kan ikke krysses av samtidig. Den lagres fra ett element om gangen. Navnet kan
  endres uten at verdiene gjør det.

Tidskontrollen i filmstripen og dra-og-slipp der avgjøres i E1.

**Kan bygges før vurderingen**, fordi det ikke avhenger av utformingen:

- `src/ui/editor/keyframes/keyframeWorkspaceStore.ts` (D): slide, valgt
  nøkkelbilde (id), valgte elementer, «som publikum» og avspilling. D, E og F
  deler den og har ingen egne kopier av valget. Forsvinner nøkkelbildet eller
  elementet ved angring, velges nærmeste som finnes.
- Trefftesting og hierarkisk valg (`hitTest.ts`) som ren funksjon av rammer og
  hierarki. Skyggen er ikke noe å trykke på, og et trykk velger aldri en gruppe;
  den nås fra stien.
- **Akselåsen** (`axisLock.ts`) som ren funksjon av pekerpunkter med tid:
  retningen avgjøres av bevegelsen de siste ca. 110 ms, aldri av avstanden fra
  startpunktet. Går hånden så sakte at det ikke er blitt 5 slide-px på den
  tiden, leses den lenger tilbake, høyst ett sekund; ellers ville et langsomt
  drag ikke fått valgt akse. Låsen skifter først når vinduet har minst 5
  slide-px bevegelse og den andre aksen er minst 1,8 ganger så stor. Posisjonen
  langs aksen man forlater, står. Å trykke eller slippe Shift midt i et drag gir
  ingen hopp. Tallene er de prototypen er prøvd med.
- Under 4 skjermpiksler er et trykk, over er det et drag.
- **Magnetisk feste** (`dragOffset.ts`, eierens ønske etter prototypen): et drag
  fester seg innenfor 10 skjermpiksler der midten av elementet står på den
  loddrette eller vannrette midtlinjen i sonen det hører til. For innhold, som
  fyller sonen, er det forskyvning 0. Slidetittelen fester seg både på sin
  ordinære plass og midt i tittelsonen. Hver akse fester seg for seg, og først
  når draget har gått 4 skjermpiksler langs den; det som står på midten fra før,
  holdes der. Dras flere samtidig, gjelder det nærmeste festet blant dem. Mens
  draget er festet, vises midtlinjen gjennom hele sonen, i en annen farge enn
  linjen for Shift-låsen. Festet gjelder det som vises og lagres, ikke den
  oppsamlede bevegelsen, så elementet tar igjen pekeren når den går videre.
  Tallfeltene fester seg ikke. Piltastene i dem flytter hvert valgt element fra der
  det selv står, med de samme målte grensene som et drag, og lagrer kantnavnet
  når kanten er nådd.
- **Et drag** flytter elementet direkte (`setLiveOffset` i
  `src/ui/slide/poseMotion.ts`, C), uten
  dokumentversjon, lagring eller React-tegning per pekerbevegelse, og skriver
  én kommando når det slippes. Når draget står på grensen for å være helt
  utenfor sliden, lagres kantnavnet i stedet for tallet, så elementet også er
  `hidden` uten måling. Dette gjelder bare drag; et tall skrevet i feltet
  lagres som tall. Escape avbryter.

**Filmstripen, slik den er bygget (E1, 22.12.2026).**

- Den aktive sliden er foldet ut bare mens flaten er det, og bare når sliden kan
  ha nøkkelbilder. Uten nøkkelbilder står knappen «Nytt nøkkelbilde» der.
  Merket i nummerraden viser antallet på alle slides, også når flaten er lukket.
- Overgangen står mellom nøkkelbildet den kommer fra, og det den går inn til. Et
  trykk på den velger nøkkelbildet og viser innstillingene for overgangen i
  flaten. Plusstegnet samme sted setter inn mellom de to, og det øverste først.
- Duplisering tar med overgangen. Flytting skjer ved å dra i miniatyren eller fra
  menyen; et nøkkelbilde kan ikke dras ut av sliden. Hver operasjon er ett
  angresteg og velger nøkkelbildet den gjaldt.
- Pil opp fra det første nøkkelbildet går til forrige slides siste; pil ned fra
  det siste går til neste slides første. Rullehjulet over scenen og sveip går
  samme vei. Pilene virker også rett etter et trykk på en knapp i flaten, men
  ikke fra tallfelt, menyer og faner.
- Stripen følger det valgte, og under en forhåndsvisning det som spilles. Står
  tastaturet i stripen, følger fokuset med. Delete gjelder derfor alltid det som
  vises, også for slides.
- På en liten skjerm er det plass til slideoversikten eller flaten, ikke begge.
  Oversikten viser nøkkelbildene så lenge flaten er stilt på «Nøkkelbilder», og
  et trykk på ett, eller på en overgang, lukker oversikten og åpner flaten der.
  Miniatyrene er halvparten så brede som slidens.
- **Tegning** (`FilmstripThumb.tsx`): en miniatyr tegnes først når den er høyst
  ett synsfelt unna, og på nytt bare når noe som synes i den, er endret. Et
  endret nøkkelbilde tegner bare sin egen miniatyr, og en endret overgang ingen.

### K. Hurtigkommandoer og hurtiginnstillinger

Hurtigkommandoene (F, `src/domain/commands/keyframeShortcuts.ts`) lager
vanlige nøkkelbilder og lagrer ingenting om seg selv:

| Kommando på nøkkelbilde *k* | Resultat |
|---|---|
| **Avdekk** | Elementene skjules i *k* og i de sammenhengende nøkkelbildene før der de vises. Et nytt nøkkelbilde etter *k* viser dem og blir valgt. Var de skjult i *k*, viser de sammenhengende etter det, der de er skjult, dem også |
| **Skjul** | Nytt nøkkelbilde etter *k* der de er skjult. Vistes de i *k*, skjuler de sammenhengende etter det, der de vises, dem også |
| **Fremhev** | Nytt nøkkelbilde etter *k* der målet har 100 %, og alt annet synlig innhold har høyst 30 %. En tidligere fremheving erstattes dermed |
| **Opphev fremheving** | Nytt nøkkelbilde etter *k* der alt synlig innhold har 100 % |

Avdekk og Skjul gjelder altså til elementet uansett skifter mellom skjult og
synlig, så det ikke dukker opp igjen eller forsvinner i neste nøkkelbilde.
Senere skifter brukeren har laget, består, også når elementet alt har den
ønskede synligheten i *k*. Fremhev og Opphev endrer bare det nye nøkkelbildet.

Alle fire skriver **bare opasitet**, og «skjult» og «synlig» betyr samlet
opasitet lik 0 og over 0, ikke `hidden`: Et element som er flyttet ut av sliden,
beholder forskyvningen sin og regnes som synlig. En gruppe tegner ingenting
selv, så den er også skjult når alt innholdet i den er det.

**Å vise et skjult mål** gjøres likt i Avdekk og Fremhev, og bare nuller endres.
Målet får 100 % der dets egen verdi er 0. Er det skjult av noe over seg – en
gruppe, kortet eller et panel – settes det til 100 %, og søsknene på hvert nivå
ned til målet får 0 i stedet, så bare det valgte kommer frem. Andre verdier over
og under målet står.

Fremhev og Opphev skriver ellers bare opasiteten på **innholdsnivået** (kort,
bilde, beholder, video, og tittel og undertittel på en inndeling), aldri på
grupper, deler eller slidetittelen, så faktoren ganges aldri to ganger. Er målet
en gruppe, unntas alt innhold under den; er det en del, unntas innholdet den
hører til; er det slidetittelen, dempes alt innhold. Det unntatte innholdet får
100 % der det er synlig. Et skjult mål vises først etter regelen over, og
dempingen regnes av det som da er synlig: Søsken som var skjult med målet,
forblir skjult og dempes ikke. Innhold som alt har lavere egen opasitet enn
30 %, beholder den.

Kommandoene husker ikke hvem som satte en verdi. Opphev overstyrer derfor også
en opasitet brukeren har valgt på innholdet, for eksempel «Dempet», men bare i
det nye nøkkelbildet; de tidligere er urørt. Opasitet på grupper og deler
består.

På en slide uten nøkkelbilder opprettes det første i samme angresteg. Tre kort
avdekkes derfor med tre valg og tre trykk: A, B, C gir fire nøkkelbilder.
`revealOneByOne` gjør det samme for alt innholdet på sliden i ett angresteg.
Hver kommando kan også brukes på nøkkelbilde *k* selv i stedet for å lage et
nytt: Avdekk lar da målet komme frem i *k* og skjuler det i de sammenhengende
før.

Hurtiginnstillinger (F, `src/domain/keyframes/presets.ts`):

```ts
interface KeyframePreset {
  id: string; name: string; elementClass: ElementClass
  values: { opacity?; x?; y?; align?; panel?: 'up' | 'down'; written?: boolean }
}
```

Her er fravær «omfattes ikke», og ordinære verdier skrives ut, så en ren
opasitetsinnstilling lar forskyvningen stå. Verdiene kopieres når den brukes;
senere endringer av den påvirker ingenting. Den tilbys elementer i samme
klasse, og `object` også for `title`. De innebygde for `object` er Normal,
Skjult, Dempet (80 %), Fremhevet (y −20), Før landing (0 %, y −30) og Før
oppstigning (0 %, y 30), alle med x 0. `title` har i tillegg Utenfor venstre, og
de andre klassene har noen få som bare gjelder dem (Trukket ned, Uskrevet og
Skrevet, foruten Normal, Skjult og Dempet). De innebygde står i koden, ikke i
dokumentet, og kan ikke endres. Høyst 50 egne per presentasjon.

Kommandoene avvises som de andre i D: `INVALID_KEYFRAMES` når målene, `into`
eller nøkkelbildene er feil, også når et kall fra en agent har feil type, og
`KEYFRAME_NOT_FOUND`. For hurtiginnstillinger gjelder i tillegg
`INVALID_KEYFRAME_PRESET` (ugyldig, innebygd eller passer ikke elementet) og
`KEYFRAME_PRESET_NOT_FOUND`. Id-er som begynner med `builtin:`, er forbeholdt de
innebygde, også når en presentasjon lastes inn.

Der flaten viser flere elementer som ett nivå (`sameAs`, B), skrives hver
egenskap på elementet som bærer den: opasiteten til et enslig tekstfelt på
beholderen, skriveeffekten på feltet. Flaten og kommandoene bruker de samme
funksjonene for dette (`shownElement` og `propertyOwner` i
`src/domain/keyframes/levels.ts`, F). Et slikt nivå tilbys innstillingene for
begge klasser, uten de innebygde som bare gjentar en annen. Hurtigkommandoene
skriver også på elementet flaten viser.

### L. Migrering og eldre klienter

- **`stepsToKeyframes(slide)`** (A): nøkkelbilde 1 er utgangstilstanden, og
  hvert trinn blir ett nøkkelbilde, med tilstanden fra dagens `stepStateAt`
  skrevet på innholds-id-ene. Skjult blir 0, nedtonet beholder sin faktor også
  utenfor stegene på 10 %. Nøkkelbildets varighet er den vanligste blant
  elementene som endrer seg (den lengste ved likt antall), og resten får egen
  varighet. Trinn-id-ene blir nøkkelbilde-id-er, og det første får slidens id
  med `#start`, så omregningen er deterministisk.
- Kurven blir den nye standarden i stedet for CSS `ease`; på 150–200 ms er det
  den eneste forskjellen.
- **To skjemaversjoner.** v32 (A1) åpner feltene uten å skrive om noe. v33 (S)
  gjør alle trinn om til nøkkelbilder og fjerner `presentationSteps`. Dermed kan
  hver PR slås sammen for seg uten at `main` er ødelagt underveis, og ingen
  tråd arbeider mot en langlivet samlegren. S flytter trinnberegningen
  migreringen trenger, til `src/domain/keyframes/legacySteps.ts`, og sletter
  resten.
- **Eldre faner** kan ikke lese v32 («nyere format», `migratePresentation`), og
  kan ikke overskrive: versjonsvakten i lagringen gir konflikt når dokumentet er
  endret siden de leste det (§ 43). Derfor økes versjonen *før* noen flate kan
  skrive nøkkelbilder. Et nytt lagret felt senere krever en ny versjon; et felt
  som stille strippes av en eldre app, er tap av brukerens arbeid.
- Nødkopier, sikkerhetskopier, delte øyeblikksbilder og parkerte slides går
  gjennom samme migrering. A tester hver av veiene, og at en eldre app verken
  åpner eller lagrer over et v32- eller v33-dokument.
- Ingen databasemigrering.

**Bryteren.** Til S er slått sammen, vises den nye flaten bare når adressen har
`?nokkelbilder` (`keyframesEnabled()`, D), og «Presentasjonstrinn» står som før.
Avspiller og rendrer følger dataene og har ingen bryter. En slide som alt har
nøkkelbilder, kan ikke få trinn: trinnkommandoene avviser den, og trinnflaten
sier at sliden har nøkkelbilder i stedet for å vise tomme trinn (D0). Agentenes
skrivende verktøy registreres først i S (M). S fjerner bryteren.

### M. Agent Core, REST og MCP (G)

- `inspect_slide`: `keyframes` med id, nummer, overgang, lagret tilstand og
  automatisk beskrivelse; `elements` fra `slideElements`; valgfri `keyframe`
  gir samlet tilstand der, og hver sone sier hvilket element den er
  (`elementId`). `get_presentation`: antall per slide og presentasjonens egne
  hurtiginnstillinger; de innebygde står i beskrivelsen av `edit_keyframes`.
- `set_keyframes`: erstatter sekvensen atomisk. `edit_keyframes`: en liste med
  handlinger – opprett, dupliser, flytt, slett, sett verdier, sett overgang og
  egen timing, bruk hurtiginnstilling og hurtigkommandoene – utført samlet eller
  ikke i det hele tatt; en avvisning sier hvilken handling (`actionIndex`).
  `manage_keyframe_presets`: opprett, endre og slett. Skjemaene avviser et kall
  med feil form som `INVALID_INPUT` før en kommando ser det. Svaret er
  sekvensen med beskrivelser og varslene for den.
- En `keyframe` er id-en eller nummeret, regnet fra 1. Finnes den ikke, er
  svaret `KEYFRAME_NOT_FOUND` med antallet sliden har.
- Beskrivelsene og varslene er domenekode (`describe.ts` og `warnings.ts` i
  `src/domain/keyframes/`), så flaten kan vise de samme.
- `render_slide_preview`: `keyframe` (id eller nummer). `validate_slide`:
  varsler for innhold som aldri vises, et nøkkelbilde uten forskjell fra det
  forrige, endringer på et element som er skjult av noe over seg, og et element
  som dekker en video. Varslene gjelder slides med egne nøkkelbilder; en slide
  med trinn har varslene i `steps` til S.
- G1 kan slås sammen før S med lesing, forhåndsvisning og validering. De
  skrivende verktøyene bygges og testes i G1, men registreres først i S, så en
  agent ikke lager nøkkelbilder brukeren ennå ikke kan redigere.
- **S registrerer dem** ved å legge `keyframeOperations`
  (`src/agent/operations/keyframes.ts`) til i `src/agent/registry.ts`. S bytter
  også `PRESENTATION_STEPS_RULE` med `KEYFRAMES_RULE` i
  `src/server/mcp/instructions.ts`, fjerner trinndelene av lesingen
  (`presentationSteps`, `stepCount`, `stepTargetId`, `steps`, `step`) og
  avsnittet om trinn i `docs/AGENT_PRESENTATION_DESIGN.md` § 12, og snur testen
  som i dag krever at verktøyene ikke er registrert.
- **Eldre verktøy:** `set_presentation_steps` og `step`-parameteren virker til
  S. Da fjernes de fra verktøylisten, og et kall med det gamle navnet får et
  svar som peker til de nye og ber om at verktøylisten oppdateres. En
  oversetter beholdes ikke: den ville gitt to måter å skrive samme data på, og
  kunne slettet forskyvninger den ikke kjenner.
- `docs/AGENT_PRESENTATION_DESIGN.md`: få nøkkelbilder, hurtigkommandoer først,
  bevegelse bare når den hjelper publikum.
- Etter S må verktøylisten til Slaids Dev i ChatGPT oppdateres (Refresh).
  Sluttrapporten sier det og lister endringene.

### N. Arbeidsdeling, filansvar og rekkefølge

Én eier per fil. Den som trenger en endring i en annens fil, avtaler den med
eieren. Bare A øker skjemaversjonen. Prototypetråden endrer ikke `src/`;
prototypen er et grunnlag for vurderingen, ikke kode som slås sammen.

| Tråd | Eier | Leveranser |
|---|---|---|
| **A** Datamodell | `types.ts`, `schema.ts`, `migrations.ts`, `src/domain/keyframes/` (`model`, `elements`, `elementIds`, `pose`, `offsets`, `integrity`, `fromSteps`, `types`), `contentNames.ts`, `commands/keyframes.ts`, id-kartene, `store.ts` og tilkoblingen av avstemmingen i `src/agent/presentation.ts`, `stepIntegrity.ts`, `presentationSteps.ts` | **A1**: A–E og L til og med v32, med typene i F, K og `MotionPlan` · **S**: overgangen, v33 |
| **B** Motor og avspilling | `keyframes/easing.ts`, `keyframes/motion.ts`, `keyframePlayback.ts`, `presentationCursor.ts`, `PresentationPlayer.tsx`, `PageTransitionStage.tsx` | **B1**: kurver, plan og tilstandsmaskin (rene funksjoner) · **B2**: spilleren |
| **C** Rendring | `src/ui/slide/**`, `slide.css`, videoflatens synlighet | **C1**: provider, opasitet, forskyvning, bevegelseslaget, video, måling av rammer, `setLiveOffset` · **C2**: slidetittel, inndelinger og tittelpaneler · **C3**: skriving |
| **D** Redigeringsflate | `src/ui/editor/keyframes/**` unntatt filmstrip- og hurtigdelen, bunnflatens valg, tilkoblingen i `EditorView.tsx`, `src/ui/editor/steps/**` til S | **D0**: bryter, butikk, trefftesting, akselås · **D1**: scenen, hierarkiet og kontrollene |
| **E** Filmstripe | `Filmstrip.tsx`, `FilmstripInsert.tsx`, `keyframes/filmstrip/` | **E1**: miniatyrer, operasjoner og piltaster |
| **F** Hurtigvalg | `commands/keyframeShortcuts.ts`, `keyframes/presets.ts`, `keyframes/levels.ts`, `commands/keyframePresets.ts`, `ui/editor/keyframes/shortcuts/` | **F1**: domenet · **F2**: kontrollene i flaten |
| **G** Agenter | `src/agent/**` ellers, `src/render/**` (forhåndsvisningen), serveradaptere, agentdokumentasjon | **G1**: operasjonene og forhåndsvisningen |
| **H** Integrasjon | `docs/KEYFRAMES_QA.md`, testdekket, tverrgående e2e, e2e-testene for trinn (C1 bytter testkrokene i dem, S fjerner det som ikke lenger gjelder), ytelsesmåling | **H1**: testplan, dekk og målinger av dagens nivå · **H2**: sluttkontroll |

**Når kan trådene starte?**

| Start | Leveranser |
|---|---|
| Straks denne paragrafen er slått sammen | A1. B1 og D0 kan begynne mot typene over. H1s testplan |
| Når A1 er slått sammen | C1, F1, H1s testdekk; B1 og D0 slås sammen |
| Når B1 og C1 er slått sammen | B2, C2, C3. C2 og C3 går etter hverandre, fordi begge endrer `ZoneContentFrame` og tittelen |
| Når B1, C1 og F1 er slått sammen | G1, som også tilbyr hurtigkommandoene og hurtiginnstillingene |
| **Når eieren har vurdert prototypen**, og D0 og C1 er slått sammen | D1. Så E1 og F2, parallelt |
| Når alt over er slått sammen | S, så H2 |

Rekkefølge: § 24.2 → A1 → B1, D0, F1 → C1 → B2, C2 → C3 → G1 · etter
vurderingen D1 → E1, F2 → S → H2. Uavhengige PR-er kan bytte plass. D1, E1 og F2
**starter** ikke før eieren har vurdert prototypen; ingen andre leveranser
venter på det. Når vurderingen foreligger, er kravet oppfylt: PR-ene følger
vanlig kontroll og trenger verken ny godkjenning eller etiketten «krever
menneskelig godkjenning» av den grunn. S slås ikke sammen før H har kjørt
referansesekvensen med bryteren på.

Endrer vurderingen det lagrede formatet, gjør A det først, med en ny
skjemaversjon hvis v32 er slått sammen. Overgangen i S får da neste nummer.

**CI:** `src/domain/keyframes/**` står i `scripts/ci-plan.mjs` på nivå høy, med
området `presentasjon`. Den første PR-en med filer i `src/ui/editor/keyframes/**`
(D0) legger mappen til samme område; en regel uten filer avvises av testene.
Trådene kjører målrettede tester; hele pakken kjøres i A1, C1, S og H2.

**Testkroker**, bindende for D, E og H:

- `present-view` beholder `data-page`, `data-page-count`, `data-animating` og
  `data-transition`. `data-step` er indeksen til nøkkelbildet, og
  `data-step-count` er antall nøkkelbilder etter det første. Nytt:
  `data-playback="rest|moving|waiting"` og `data-held`.
- Elementer med tilstand har `data-element-id` og
  `data-element-state="visible|partial|hidden"`. De erstatter
  `data-step-state`, og C1 tilpasser testene for trinn.
- Scenen har `data-keyframe-preview="<nummer>"`. Test-id-er: `keyframes-workspace`,
  `keyframe-thumb`, `keyframe-insert`, `keyframe-path`, `keyframe-elements`,
  `keyframe-opacity`, `keyframe-x`, `keyframe-y`, `keyframe-scope`,
  `keyframe-duration`, `keyframe-easing`, `keyframe-start`, `keyframe-play`,
  `keyframe-audience`.

### O. Akseptanse

**Referansesekvensen** bygges gjennom det vanlige grensesnittet og prøves i
redigering, forhåndsvisning, presentasjonsmodus og delt visning:

1. Tom slide. Bare bakgrunnen vises.
2. En venstrejustert tittelpille glir inn fra venstre mens den toner inn 0–100
   %. Teksten er uskrevet.
3. Automatisk: tittelen skrives på to sekunder, raskt først. Pillen står stille.
4. Et bilde til venstre toner inn og lander fra y −30.
5. Et kort med tittel til høyre lander på samme måte. Tittelpanelet er nede, og
   begge tekstene er skjult.
6. Tittelpanelet spretter opp. Innholdspanelet er delvis gjennomsiktig, og
   panelet synes aldri gjennom det.
7. Tittelteksten og innholdsteksten toner inn samtidig.

Deretter endres bare forskyvningen i nøkkelbilde 4, og alt annet er uendret.

**I tillegg:**

- Sonenes rektangler er identiske i alle nøkkelbilder og uten nøkkelbilder.
- Direkte hopp til hvert nøkkelbilde gir samme bilde som å spille seg dit.
- Tilstander og timing i testdekket er skrevet ut for hånd, ikke hentet fra
  koden (`AGENTS.md`, «Uavhengig fasit»).
- Samlet opasitet per tegnet del er målt med nestede nivåer og ulik varighet, i
  alle kortutforminger, med uskarphet, lysstyrke, skygge, gradient og mesh.
- Bilder midt i bevegelsen (10, 50 og 90 %) for tittelpiller i alle seks
  justeringsskifter, tittelpaneler i alle tre utforminger og skriving med
  linjebrudd, aksentformatering, `æøå`, sammensatte tegn og emojier.
- Raske trykk, forrige under bevegelse og ventetid, avslutning midt i en
  automatisk serie: ingen foreldede hendelser.
- Alle rader i tabellen i D, og angre og gjør om for hver.
- Testdekket for trinn (§ 24.1 M) gir samme sluttbilder før og etter v33.
- PDF og vanlige miniatyrer viser alt innhold. Skjult video spiller aldri.
- Avdekking av tre kort tar ikke flere operasjoner enn i K.
- **Ytelse**, målt av H før og etter på samme maskin: et drag og en animasjon
  gir ingen React-tegning av sliden per bilde. En slide uten nøkkelbilder er
  ikke tregere å redigere eller vise. Med 60 slides og 30 nøkkelbilder på den
  aktive tegnes bare miniatyrene i og nær synsfeltet.
- Redusert bevegelse, stor skjerm, telefon (avspilling) og tastatur.
- Editoren, REST og MCP gir samme dokument for samme endring.

---

## 25\. Sandbox

Sandkassen er et arbeidsområde for innhold og slides som midlertidig er tatt ut av en presentasjon.

Formål:

- unngå at innhold må slettes ved strukturendring;
- flytte innhold mellom soner/slides;
- håndtere splitting/sletting trygt.

Krav:

- et parkert soneelement beholder typen `ZoneContent`;
- ikke render hele objektet i full størrelse under drag;
- bruk en liten `DragOverlay`;
- target-zoner markeres bare som gyldige hvis:
  - target er leaf;
  - target er tom eller handlingen eksplisitt støtter erstatning;
  - innholdstypen er kompatibel;
  - `canFit()` godkjenner plassering når streng fit er implementert.

En vanlig innholdsslide kan flyttes til sandkassen fra slideoversikten. Tittel,
sonetre og innhold bevares samlet. «Sett tilbake» setter sliden inn etter den
valgte sliden. Begge operasjonene kan angres. Parkerte slides er private og
teller ikke i fremdriften eller henvisningsrekkefølgen. Bilder og referanser de
bruker beholdes, slik at sliden kan settes tilbake. Inndelinger og miniapper
parkeres ikke.

> **Oppdatert:** en agent har tilgang til soneinnhold i sandkassen gjennom
> `list_sandbox_items`, `place_sandbox_item`, `duplicate_sandbox_item` og
> `delete_sandbox_item` i § 44 – tynne innpakninger over de samme
> domenekommandoene (`placeSandboxItem` m.fl.) som drag-and-drop-flyten over
> bruker, aldri en egen agentkopi av reglene.

---

## 26\. Bilder og SVG

Rasterbilder og SVG lagres som assets i IndexedDB/Dexie.

Metadata og binærdata skal skilles logisk.

SVG skal beholdes vektorbasert, men vises som asset via `<img>`/Blob URL som sikker default, ikke injiseres som vilkårlig rå HTML/SVG markup.

Uansett hvilken inngang en SVG kommer gjennom – opplastingsdialogen,
agent-API-et eller `.slaids`-import – saneres den av `src/domain/svg.ts` før den
lagres, og det som lagres er reserialiseringen. Se «Én dør inn til
assetlageret» i §44.

Innhold refererer til `assetId`, ikke store base64-strenger i presentasjons-JSON.

Et bilde kan settes inn enten i et tekstfelt, sammen med teksten, eller som
innhold som fyller hele sonen. Hvor det havner spørres om, det utledes ikke
av hvilken modus editoren tilfeldigvis står i.

Et bilde som fyller sonen er sin egen innholdstype – se §13.4, som eier
beskjæringen, utsnittet og bildeteksten. Å velge en fil for en sone som
allerede viser et bilde bytter bare filen: utsnittet, bildeteksten og, på et
kort med tittel og bilde, tittelpanelet blir stående. Å erstatte hele innholdet
ville kastet bort tre ting brukeren ikke ba om å miste.

En bildefil kan også slippes direkte i en bladsone. Et bilde fra
utklippstavlen følger teksteditorens innliming når markøren står i et
tekstfelt. Utenfor tekstfelt settes det inn direkte når sliden har én
bladsone. Med flere bladsoner velger brukeren målet på sliden. Begge veier
bytter bare bildefilen
i et eksisterende bildepanel og fyller en tom sone direkte. Annet eksisterende
soneinnhold slettes direkte og kan hentes tilbake med Ctrl+Z.
Plasseringen og registreringen av bildefilen angres som én endring.

Et nytt bilde får bredden som faktisk er ledig i feltet, og kan dras i
størrelse etterpå. Bare bredden dras – høyden følger av aspektforholdet – så
bildet kan aldri forvrenges, og draget stopper ved den ledige plassen i
sonen. Fit-vakten har fortsatt siste ord. «Ledig plass» regnes mot flyten slik
den blir *etter* innsettingen: linjen splittingen legger igjen, bildets egen
marg, og margen den blokken som er sist nå får tilbake i det den slutter å være
sist.

### Et bilde som fyller sonen

Se §13.4. Et bilde beskjæres alltid til sonen, så elementet *er* sonen: hjørnene
en radius runder og omrisset en skygge følger er da sonens egne, og en vanlig
`box-shadow` på boksen er skyggen på bildet. Det var ikke sant så lenge et bilde
kunne vises helt — da var det letterboxet, boksen var større enn bildet, og både
radius og skygge måtte følge en boks som ble trimmet ned til bildet etter
størrelsesforholdet. Den maskineriet er borte med `contain`: det er ikke noe å
trimme lenger.

Slaids lager ikke bilder selv, verken for et menneske eller for en agent. Hvor
et bilde kan komme fra, og hvordan SVG-markup fra en agent valideres og saneres
før den blir et asset, står i §44 – «Rasterbilder», «SVG som førsteklasses
agentformat» og «SVG-sikkerhet».

### Bildeoptimalisering

En lagret fil er ofte langt større enn det sliden noen gang viser av den. Slaids
kan derfor gjøre bildefilene mindre – én fil fra inspektøren, eller alle filene
fra «Optimaliser bilder» i verktøylinjen – uten at noe på slidene ser annerledes
ut. Planleggingen er ren domenelogikk (`src/domain/imageOptimization.ts`), og
den bygger på nøyaktig samme geometri som tegner bildet: sonerektangelet fra
`geometry.ts`, minus tittelpanelet på et kort med tittel og bilde, og
`cover`-regnestykket i `src/domain/imageGeometry.ts` – den ene implementasjonen
editorens dra-utsnitt og optimalisereren deler.

**Hva som vises avgjør hva som beholdes.** For hver fil finnes alle stedene den
vises (`assetOccurrences`): bildepaneler med ramme og utsnitt, innlinjebilder
med sin andel av kolonnen, og sandkassen, som regnes som en hel slide fordi
ingen vet hvor innholdet lander. Nødvendig størrelse er den største visningen
ganger `OPTIMIZATION_PIXEL_DENSITY` (2 filpiksler per logisk piksel, for
høy-DPI-skjermer og moderat senere forstørring). En fil skaleres aldri opp, og
en nedskalering må fjerne minst 10 % av hver side (`MIN_DOWNSCALE_RATIO`) for å
være verdt en omkoding.

**Permanent beskjæring** gjelder bare en fil som vises i nøyaktig én
bilderamme, og bare når rammen skjuler minst `MIN_CROP_SHARE` av pikslene.
Kilden er `visibleSourceRect` – pikslene `object-fit: cover` faktisk setter på
skjermen – og målet får rammens proporsjoner (høyden avledes av bredden via
rammen, ikke rundes for seg), så filen *er* rammens form etterpå, `cover` har
ingenting å skjule, og utsnittet sentreres uten synlig hopp. En delt fil
beskjæres for ingen av stedene: det ett vindu skjuler kan et annet vise. Ber
brukeren om beskjæring av én forekomst av en delt fil, er det en **fork**: det
panelet får en egen fil, de andre beholder originalen.

**Format og komprimering** avgjøres av pikslene, ikke av filendelsen
(`encodingChoices`): transparens beholdes alltid; et fotografi – eller piksler
som alt har vært gjennom en tapsgivende kodek – går i WebP (kvalitet
`WEBP_QUALITY`) der nettleseren kan skrive det og JPEG ellers; grafikk, tekst og
skjermbilder forblir tapsfrie (PNG eller tapsfri WebP, den minste vinner).
Foto/grafikk leses av et utvalg piksler (`isPhotographic`), med terskler som
heller mot grafikk når det er tvil. En tapsgivende kilde omkodes bare når
pikslene uansett endres. SVG forblir SVG; animerte filer røres ikke. Et resultat
som ikke er mindre forkastes, og en ren omkoding må spare `MIN_RECODE_SAVING_RATIO`.

**Metadata** (EXIF, GPS, miniatyrbilder, XMP, kommentarer) forsvinner ved
redraw, og fjernes tapsfritt for JPEG/PNG/WebP som ikke trenger redraw
(`src/domain/imageMetadata.ts`). Fargeprofil og Adobe-fargetag beholdes;
orienteringen skrives tilbake som én tag, siden den bestemmer hva som er opp.
Det gjelder alle tre containerne som kan bære et EXIF-blokk – JPEGs `APP1`,
PNGs `eXIf` og WebPs `EXIF` – for den tapsfrie veien er per definisjon visuelt
invariant: alt annet i blokken beskriver bildet, mens orienteringen er en
instruksjon en renderer følger. Av samme grunn måler `readRasterImage` den
*tegnede* størrelsen i alle tre containerne, ikke bare i JPEG: en `AssetRef` skal
bety det samme uansett hvilken dør filen kom inn gjennom – nettleserens dekoder,
som snur bildet, eller bitstrømsmålingen – og et innlinjebilde tar formen sin
fra referansen. Den nye taggen skrives i den formen filen selv
brukte (med eller uten `Exif\0\0`-markøren), så ingen dekoder som kunne lese
originalen kan lese erstatningen feil.

**Deduplisering** er innholdsbasert: SHA-256 av de lagrede bytene, notert som
valgfri `AssetRef.contentHash` (uten skjemaversjonsbump – en referanse uten hash
er en fil ingen har hashet ennå). Den noterte hashen er aldri bevis: referansen
ligger i dokumentet og bytene i lageret, og ingenting binder dem hardt nok
sammen til at den ene kan gå god for den andre. Derfor brukes en notert hash bare
til å *utelukke* kandidater, mens et treff alltid avgjøres på de faktisk lagrede
bytene – sammenlignet byte for byte før en fil gjenbrukes eller to filer slås
sammen. Begge dørene inn i assetlageret
(`state/assetUpload.ts`, `agent/assetStore.ts`) spør
`persistence/assetDedupe.ts` før de skriver og gjenbruker filen de finner;
`upload_asset` svarer da med `deduplicated: true`. «Optimaliser bilder» slår
sammen eksisterende kopier (`mergeDuplicateAssets`) *før* planleggingen, så en
sammenslått fil ses med alle sine steder. Bare filer som er i bruk, slås
sammen, og bare de telles i optimaliseringens «før»: en ubrukt fil
optimaliseres aldri, og å fjerne den er opprydningens sak (se under). Bare
innenfor én presentasjon: filer eies av presentasjonen og slettes med den.

**Livssyklus og atomisitet.** Pikselarbeidet skjer i nettleseren, i en Web
Worker (`src/state/imageWorker.ts`, `imagePipeline.ts`) med `createImageBitmap`
og `OffscreenCanvas`; nettleseren har dekodere for alle formatene Slaids lagrer,
og ingen byte forlater maskinen. Analysen (`analyzeImages`) produserer de
faktiske resultatbytene i minnet og skriver ingenting; dialogen viser derfor
eksakte størrelser, ikke estimater. Anvendelsen (`applyImageOptimization`)
skriver i den rekkefølgen som er trygg å stoppe i: nye filer under nye id-er
først, så dokumentet (`replaceAssetUses`, som også registrerer den nye
referansen og fjerner den gamle når ingenting viser den lenger), så lagring, og
først *etter* lagringen slettes filene ingenting peker på. Ett bilde som feiler
feiler alene.

En lagring som feiler er en utsettelse, ikke en slutt: autosave fortsetter å
prøve, og slettingen følger den skrivingen som til slutt går gjennom
(`AutosaveController.afterSave`, brukt via `onceSaved`). Uten det ville et
øyeblikks nettverkstrøbbel etterlatt de erstattede filene for godt – dokumentet
blir lagret et sekund senere uten å nevne dem, og verken en ny
optimaliseringsrunde eller `deleteOrphanAssets` (som bare rydder filer hvis
presentasjon er borte) finner dem igjen. Slettingen leser alltid den *lagrede*
presentasjonen først (`reclaimReplacedAssets`) og lar en fil den fortsatt viser
være i fred, så den er trygg å kjøre når som helst – også når editoren ble
forlatt med skrivingen hengende, og lageret altså fortsatt har det gamle
dokumentet.

Resultatet valideres ved den samme døren som all annen lagring
(`acceptAsset` med `raster: 'bitstream'`), så størrelsen kommer fra bitstrømmen.
Operasjonen ligger utenfor angrehistorikken (`replaceDocument` i storen), fordi
et angre-steg som peker på slettede filer ville vært en slide med et hull;
dialogen sier det før noe skjer, sammen med advarselen om at bortbeskårne
piksler er borte for godt.

### Opprydding av ubrukte filer

Et bilde eller en logo som fjernes fra presentasjonen, blir liggende i
presentasjonens filliste. Det er ønsket – brukeren kan ville bruke det igjen –
men kan koste mye lagring. Ingen fil slettes derfor automatisk; brukeren ser
hva som er ubrukt og velger selv å slette det.

**Én definisjon.** En fil er i bruk når `usedAssetIds`
(`src/domain/commands/assets.ts`) finner den: som innholdet i en sone eller
inline i rik tekst, på en slide (alle soner, også nøstede), i sandkassen
(parkerte innholdsobjekter og parkerte slider), eller som temaets logo.
Inndelinger, video- og miniappslider har ingen filer. Filoversikten
(`assetStorageOverview`), optimaliseringen, `delete_asset` og opprydningen
(`pruneAssets`) bygger alle på denne ene traverseringen. Angrehistorikken,
utklippstavlen og andre presentasjoner teller ikke: en fil hører til én
presentasjon (en kopi får egne filer), temamaler har sin egen kopi av logoen, og
det delte øyeblikksbildet viser bare filer slidene viser og publiseres på nytt
av samme lagring som fjerner en fil.

**Filoversikten** («Filer …» i Presentasjon-menyen) viser hver fil med navn,
mål og størrelse, samlet størrelse, størrelse i bruk og ubrukt, en diskret
merkelapp «Ikke i bruk» og et filter for bare ubrukte filer. Størrelsene er
referansenes `byteSize`, som lagringen skriver ut fra de lagrede bytene; ingen
fil lastes ned for å vise dem. «Slett ubrukte filer» vises bare når det finnes
ubrukte filer, og åpner en bekreftelse med antall, frigjort plass, listen
(navn og størrelse), presentasjonens størrelse etterpå
(`presentationByteSize`, samme tall som biblioteket) og beskjed om at
slettingen ikke kan angres.

**Serveren avgjør.** Selve slettingen er agentoperasjonen
`delete_unused_assets` (`assets:write`, som `delete_asset`). Appen sender bare
listen brukeren bekreftet; operasjonen leser det lagrede dokumentet, tar ut
bare filer som er ubrukt *nå* (en fil tatt i bruk etter at bekreftelsen ble
åpnet, havner i `keptInUse`), og lagrer med vakt mot revisjonen den leste, så
en samtidig endring gir `CONFLICT` i stedet for datatap. Dokumentet lagres
først og bytene slettes etterpå, fil for fil (raden, så objektet). Feiler en
sletting av bytene, står dokumentet likevel riktig – en fil ingen peker på,
aldri en referanse uten fil – og `fileRemoved: false` sier det; `freedBytes`
teller bare det som faktisk ble slettet. Med Supabase kjøres operasjonen på
serveren bak `POST /api/agent/v1/files/delete-unused`, som bare tar imot
brukerens vanlige innlogging (som PDF-eksporten); i lokal modus kjøres den
samme operasjonen i nettleseren mot det lokale lageret. Editoren lagrer det
den har før kallet, og tar det lagrede dokumentet inn igjen etterpå
(`replaceDocument`), som tømmer angrehistorikken – et angresteg som pekte på en
slettet fil, ville vært en slide med et hull.

*Samtidig redigering og tapte svar.* Hver lesning gjennom editorens lager
flytter lagerets minne om hvilken versjon editoren bygger på, så editoren leser
bare når den også tar det leste inn: etter en sletting, og når filene allerede
er borte (`notFound`, typisk et nytt forsøk etter et tapt svar). Ellers leses
ingenting. Et kall uten resultat er enten et *avslag* (operasjonen svarte nei,
4xx – ingenting er lagret, «Ingen filer er slettet») eller et *ukjent utfall*
(nettfeil, tidsavbrudd, 5xx – serveren kan ha lagret, eller gjøre det senere).
Ved ukjent utfall leser editoren ikke, sier at det er uklart og ber om å laste
inn siden; den gamle versjonen står, så en lagring serveren gjør etterpå, gjør
editorens neste lagring til en konflikt i stedet for at den blir skrevet over.
I lokal modus kjører operasjonen mot en egen leser av den samme databasen, slik
serveren har sitt eget lager. Optimaliseringen leser det lagrede dokumentet
tilbake gjennom en slik egen leser, men sletter de erstattede filene gjennom
editorens aktive lager: en sletting rører ikke versjonsminnet, og en fysisk
sletting som feiler, blir liggende i det lagerets vanlige kø for nye forsøk
(`deleteOrphanAssets`) i stedet for å forsvinne med en kortlivet leser. Resultatet skiller filer der bytene er slettet,
fra filer som bare er tatt ut av presentasjonen.

**Deduplisering.** Hver fil-id har sine egne bytes (stien er
`eier/presentasjon/id`); identiske bytes slås sammen til én id ved opplasting og
optimalisering, aldri ved at to id-er deler data. Å slette en ubrukt id kan
derfor aldri ta data fra en fil som er i bruk.

**Integrasjon med «Optimaliser bilder».** For hele presentasjonen viser
dialogen to uavhengige valg: «Optimaliser bilder» (valgt fra start) og «Slett
ubrukte bilder» (krever et aktivt valg), med besparelsen for hvert, summen og
forventet størrelse etterpå. Ubrukte bilder er aldri med i optimaliseringen,
så ingenting prosesseres unødig eller telles to ganger. Er begge valgt,
optimaliseres først, og så kjøres den samme opprydningen; dialogen viser til
slutt faktisk spart plass.

**Hva som telles som spart.** Estimat og resultat bruker samme regel: et nytt
bilde som erstatter originalen, sparer forskjellen; en egen beskåret kopi der
originalen beholdes (den brukes et annet sted, eller temaets
gjenopprettingspunkt holder den hel), legger til hele kopien. Resultatet teller
bare det som faktisk skjedde i lagringen – slettede gamle filer minus nye filer
(`ApplyReport.freedBytes`, `addedBytes`, `savedBytes`) – så en gammel fil som
ikke kunne slettes, eller som venter på lagringen, er ikke regnet som spart, og
en økning vises som økning. Det gjelder også for én sone: der vises filens
størrelse før og etter for seg, og lagringens endring etter regelen over.
Presentasjonens størrelse (filene dokumentet viser til) vises for seg.

Ikke dekket: rader i fillageret som presentasjonens dokument ikke nevner (rester
etter avbrutte opplastinger). De ser ut som en opplasting som pågår, og
slettes med presentasjonen.

## 26.1\. Eksterne medier: video og bilder fra Google Drive

> **Status:** YouTube (etappe 1A, PR #177) og Vimeo (etappe 1B, PR #178) er
> implementert, slått sammen og praktisk bekreftet av Peder på slaids.no
> (1.12.2026). Google Drive er foreløpig avklart i etappe 2, med
> beslutningsporter før produksjon (se «Etappe 2 – resultat» nedenfor og
> `docs/GOOGLE_DRIVE_VIDEO.md` og `docs/GOOGLE_DRIVE_IMAGES.md`):
> begrenset Drive-video er lovende, mens løsningen for Drive-bilder er åpen.
> Drive-**video** er bygget i etappe 3 (se «Etappe 3 – Drive-video» nedenfor),
> med Drives egen spiller bare på større skjermer. Drive-**bilder** er ennå
> ikke bygget; løsningsvalget venter på de gjenstående kontrollene.
> Denne delen beskriver mål, grenser og akseptansekriterier, ikke en ferdig
> Drive-kontrakt.

### Mål og avgrensning

Brukeren skal kunne sette inn video i en bladsone på tilsvarende måte som et
bilde, eller opprette en egen slide av typen `video` som viser én video over
hele presentasjonsflaten. Første versjon støtter YouTube og Vimeo og, forutsatt
at avklaringen nedenfor lykkes, videofiler i Google Drive via delbar lenke.

Det skal også være mulig å sette inn et bilde fra en delbar Google Drive-lenke
som alternativ til dagens bildeopplasting. Det eksterne bildet skal bruke
eksisterende bildeinnholdstyper, ikke være en ny sonetype. Målet er å kunne
gjenbruke filer som allerede ligger i Drive, også i store presentasjoner.

Slaids skal bare persistere nødvendige mediereferanser og metadata. Ingen
videofil eller originalbilde fra Drive skal kopieres til Slaids' database,
assetlager eller sikkerhetskopier som del av denne funksjonen. Midlertidig
henting til nettleseren for visning eller eksport er tillatt. Dagens
bildeopplasting, bildeoptimalisering og bildeplan/deponering skal fortsette å
fungere som før. Brukeren velger selv om et bilde skal lagres i Slaids eller
refereres eksternt.

Ingen Google-kontokobling, OAuth-flyt, Picker, tilgang til private Drive-filer
på vegne av andre, lokal videoopplasting eller generell innebygging av
vilkårlige nettsteder i første omgang. Slaids skal ikke endre
delingstillatelser hos medieleverandøren.

### Felles regler

- Innsetting skjer med en vanlig delbar lenke. Slaids gjenkjenner
  leverandøren, normaliserer lenken og viser en forhåndsvisning eller en
  forståelig feilmelding. Behold nødvendige delingsparametre (f.eks.
  Vimeos unlisted-hash eller Drives resource key); ikke lagre
  autentiseringstokens, kortlivede nedlastingslenker eller vilkårlig HTML.
- Valider mediereferanser i domenet, også ved import, lagring, offentlig
  snapshot og REST/MCP-operasjoner. Bygg avspillings-/bildeadresser fra
  validerte referanser med et eksplisitt sett av tillatte leverandører.
  Ingen vilkårlige iframes, åpne proxyer eller usikre URL-omdirigeringer.
  Eventuell serverhenting må begrenses til de konkrete leverandørene,
  også etter omdirigering, med ressursgrenser og avvisning av interne
  nettadresser. CSP og iframe-tillatelser skal være så snevre som mulig.
- Deling av en presentasjon gir ikke nye rettigheter til mediet. Delte
  snapshots skal kunne inneholde de nødvendige referansene, men ingen
  private nøkler eller autentiseringsopplysninger. Brukeren skal forstå at
  en delbar medielenke kan bli synlig for mottakeren, og at leverandøren kan
  motta nettverksforespørsler fra mottakerens nettleser.
- Hvis mediet er utilgjengelig, viser Slaids en tydelig plassholder med
  mulighet til å åpne kilden eller, for eieren, endre referansen. En
  manglende fil skal ikke ødelegge resten av dekket. Ingen påstand om at
  en lenke er tilgjengelig for alle basert på eierens innloggede visning.
- Eksterne referanser beholdes ved kopiering, angre/gjenta, deling,
  lagring, gjenåpning og .slaids-eksport/import. Import og validering av
  eksisterende dekk skal fungere som før. Uten nett kan ikke ekstern
  avspilling/visning garanteres; dette må fremgå ved bruk og eksport.
- Statisk rendering skal ikke starte en videospiller. Vis et tilgjengelig
  stillbilde eller en lesbar plassholder med tittel/kilde. Ved PDF-eksport
  skal utilgjengelige eksterne medier merkes synlig, ikke forsvinne i
  stillhet. Et bilde som kan hentes sikkert, gjengis med samme utsnitt som
  i presentasjonen.

### Etappe 1: YouTube og Vimeo

- Innfør en video-innholdstype i vanlige bladsoner og en egen slide-type
  `video` uten sonetre, tittelsone, marger eller logo. Begge bruker samme
  validerte videoreferanse og avspillingskomponent. Videosonen følger
  eksisterende geometri og minstegrenser; videosliden fyller den logiske
  16:9-flaten. Videoens aspektforhold bevares, med svart overskytende areal
  ved behov.
- Innsetting og utskifting skjer i en felles dialog for videolenke med
  forhåndsvisning. Den skal være tilgjengelig fra de vanlige
  innholdshandlingene og menyen for ny slide.
- Bruk leverandørenes offisielle innebygde spillere og støtt manuell
  avspilling/pause og spoling. Tilby valgfri start/slutt, automatisk
  avspilling (av som standard) og avspilling uten lyd når leverandøren
  støtter det. Nettleserens og leverandørens begrensninger må respekteres;
  ved blokkert autoplay skal manuell avspilling være mulig. Ikke vis
  innstillinger som ikke kan håndheves.
- Ikke last aktive spillere i miniatyrbilder, PDF, slideoversikt eller
  andre inaktive slides. Spilleren skal fjernes eller stanses når sliden
  forlates, slik at lyd ikke fortsetter. Avspillerens interaksjoner skal
  ikke samtidig utløse sidenavigasjon; Slaids' egne navigasjons- og
  avslutningskontroller må fortsatt kunne brukes, også på mobil.
- Integrer hele den vertikale funksjonen: domenetyper, skjema og eventuell
  migrering, domeneoperasjoner, editor, presentasjonsmodus, statisk
  rendering, deling, kopiering, import/eksport og agent-API. Gjenbruk
  eksisterende side- og sonerendering fremfor å etablere et parallelt
  layoutsystem. REST og MCP deler domeneregler og tilgangskontroll;
  agenten skal kunne opprette, lese og erstatte videoreferanser.
- Kontroller normaliserte lenker, ugyldige lenker, begrenset tilgang,
  avspillingslivssyklus, layout, statiske visninger og roundtrip gjennom
  lagring/deling/import. Bruk både automatiserte tester og reell
  avspilling i nettleser på desktop og mobil. Test også innbygde videoer
  med innebygging sperret hos leverandøren.

Offisiell dokumentasjon: [YouTube IFrame Player API](https://developers.google.com/youtube/iframe_api_reference),
[Vimeo Player SDK](https://github.com/vimeo/player.js).


#### Etappe 1A: YouTube – detaljert gjennomføringsplan

YouTube gjennomføres som første vertikale leveranse, uten å vente på Vimeo
eller Drive. Ikke legg inn uvirksomme valg for disse leverandørene i UI-et.
Kravene nedenfor supplerer de felles reglene over. Filhenvisningene er et
kart over koden på main ved planleggingen, ikke et krav om å opprette
parallelle systemer dersom koden har flyttet seg.

##### 1A.0 – avklar avspilleren før resten av arbeidet bindes

Bruk den offisielle YouTube-innbyggingen og IFrame Player API, ikke YouTube
Data API. Ingen Google Cloud-prosjektopprettelse, nøkkel, brukerinnlogging,
nedlasting av video, serverproxy, nye lagringsbøtter eller video-asset.
En enkel nettlesertest med en offentlig video som tillater innebygging er
første tekniske oppgave, men prototypen er ikke i seg selv en leveranse.

- Generer adressen fra den validerte video-ID-en på Slaids' side. Bruk
  `https://www.youtube-nocookie.com/embed/VIDEO_ID` som foretrukket
  personvernforbedret innbygging, med `enablejsapi=1`,
  `origin` lik den faktiske avspillingsvertens origin, `playsinline=1`
  og YouTubes egne kontroller. `autoplay=0` ved opprettelse; eventuell
  automatisk start skjer først under vilkårene nedenfor. Bruk de
  dokumenterte `start` og `end`-parametrene eller dokumentert køing via API.
  Personvernforbedret modus er ikke en garanti for at ingen data deles.
- Kontroller at den offisielle API-klienten faktisk kan styre denne
  innbyggingen, inkludert `onReady`, `onStateChange`, `onError`,
  `onAutoplayBlocked`, `mute()`, `pauseVideo()` og `destroy()`.
  Bruk ikke reverse-engineeret postMessage-protokoll eller udokumenterte
  parametre (f.eks. for å skjule reklame/branding).
- **Beskytt delingslenkene:** `vercel.json` setter i dag
  `Referrer-Policy: no-referrer` og `X-Robots-Tag: noindex, nofollow` på
  /s-rutene. `src/ui/share/SharedPresentationView.tsx` setter tilsvarende
  metatagger. Behold den generelle beskyttelsen og noreferrer på vanlige
  eksterne lenker. YouTube krever avsenderidentifikasjon; manglende
  Referer gir feil 153. Bruk en snever referrer-policy på den konkrete
  YouTube-rammen, f.eks. `strict-origin-when-cross-origin` eller `origin`,
  satt før navigasjon, slik at bare origin og aldri /s/<token>, query
  eller fragment kan formidles. Test faktiske forespørselshoder på
  både privat og delt visning, også via delt mappe. Ikke erstatt den
  generelle delingspolicyen med en løsere policy for hele appen.
- **Isoler ekstern JavaScript-kode:** en iframe er isolert fra appens
  dokument; et tredjepartsskript lastet i appens hoveddokument er det ikke.
  Foretrekk en isolert avspillingsvert for Googles offisielle API-kode,
  som ikke kan lese Slaids' delingstoken, DOM, innloggingsdata eller
  nettleserlagring. Prøv en liten avgrenset ramme med egen ikke-hemmelig
  adresse og uten samme-origin-rettigheter til appen. Verifiser faktisk
  opprinnelse, referrer, API-kommunikasjon og delegerte iframe-tillatelser.
  En sandbox med både scripts og same-origin på Slaids' eget origin er
  ikke en slik isolasjon. Ved egen avspillingsvert skal kommunikasjon
  begrenses til kjente meldinger, eksakt forventet kilde/origin (hvis
  origin er opak, også eksplisitt kilde-/kanalbinding), validerte data og
  avspillingskommandoer; ingen generell meldingsbro, evaluering eller
  deling av autentisering. En eventuell separat origin som krever
  ny infrastruktur må begrunnes før den innføres. Ikke løs problemer
  med API-et ved å slå av delingsbeskyttelse, vilkårlig utvide iframe-
  tillatelser eller åpne miniappenes sandbox for nettverk.
- Dersom en fullverdig API-integrasjon ikke lar seg verifisere med
  disse grensene, dokumenter hva som feiler. En ren offisiell iframe
  med start/slutt og manuelle kontroller er et mulig første delmål
  dersom dette fungerer sikkert; ikke påstå at mute, feilkoder eller
  andre programstyrte funksjoner virker hvis de må utsettes. Bruk
  resultatene til å velge en endelig løsning, før UI-et lover funksjoner.
- Behold YouTubes reklame, avspillingskontroller, lenker og øvrige
  spillerfunksjoner. Ikke legg Slaids-kontroller, sonegrep, logo,
  fremdriftsindikator, klikkfangere eller andre elementer over en
  aktiv spiller. Spilleren skal ikke vises under et modaloverlegg.
- Google krever minst 200 × 200 CSS-piksler for avspilleren; vurder både
  rammens egen størrelse og faktisk synlig størrelse etter Slaids'
  transformerte skalering. 480 × 270 er anbefalt størrelse ved 16:9.
  En statisk plassholder kan være mindre enn en aktiv spiller. Test
  særlig en liten sone og en telefon i portrett- og landskapsmodus.
- Avklar leverandørens vilkår og nødvendig personverninformasjon/samtykke
  for både forfatter og publikum før den eksterne spilleren lastes.
  YouTube skal ikke kontaktes bare fordi et dekk åpnes i biblioteket,
  redigeres eller eksporteres. Bruk lokal plassholder som standard
  (uten eksterne thumbnails); aktiv forhåndsvisning/avspilling skal
  være et bevisst valg, eller følge et gyldig valg fra den aktuelle
  seeren. Forfatterens autoplay-innstilling er ikke samtykke på
  publikums vegne.

Kilder som er kontrollert 30.11.2026:
[API-referansen](https://developers.google.com/youtube/iframe_api_reference),
[spillerparametre](https://developers.google.com/youtube/player_parameters),
[krav til innbygging](https://developers.google.com/youtube/terms/required-minimum-functionality),
[utviklerregler](https://developers.google.com/youtube/terms/developer-policies),
[personvernforbedret modus](https://support.google.com/youtube/answer/171780).
Kontroller dokumentasjonen igjen ved implementering. Ingen reell
nettleseravspilling i Slaids er verifisert ved planleggingen.

##### 1A.1 – domenemodell og kommandoer

Bruk én delt, liten videomodell for både sone og slide. Følgende er ønsket
semantikk (feltnavn kan tilpasses eksisterende navnekonvensjoner, men
normalisert leverandør-ID og avspillingsinnstillingene skal være eksplisitte):

```ts
type VideoReference = { provider: 'youtube'; videoId: string }
type VideoPlayback = {
  startSeconds: number // 0 som standard
  endSeconds: number | null // null betyr til videoens naturlige slutt
  autoplay: boolean // false som standard
  muted: boolean // false som standard
}
type VideoMedia = {
  source: VideoReference
  playback: VideoPlayback
  label?: string // valgfri kort, ren tekst; aldri HTML
}
type VideoZoneContent = { id: string; kind: 'video'; video: VideoMedia | null }
type VideoSlide = { id: string; kind: 'video'; video: VideoMedia }
```

`null` i en videosone er en ufylt plass, analogt med en tom bildesone.
En videoslide opprettes først når en gyldig referanse er bekreftet.
Utvid referansens diskriminerte union når Vimeo faktisk implementeres;
ikke lag et generelt URL- eller provider-plugin-system nå. Ingen varighet,
spillerstatus, avspillingstid, samtykke, DOM, html, token eller filbytes
i presentasjonsmodellen. En valgfri etikett er ikke metadata som må hentes
fra YouTube. Uten etikett brukes en lokal standardtekst («YouTube-video»).

- Lag én ren, nettverksfri lenkeparser og validering i domenet, f.eks.
  `src/domain/video.ts`. Aksepter https-lenker til én video i vanlige
  YouTube-formater: `youtube.com/watch?v=ID`, `youtu.be/ID`,
  `youtube.com/shorts/ID`, `youtube.com/live/ID` og
  `youtube.com/embed/ID` (og offisielle hostvarianter, inkludert den
  dokumenterte nocookie-embed-hosten). Tillat eksplisitt
  `youtube.com`, `www.youtube.com`, `m.youtube.com`, `youtu.be`
  og `www.youtube-nocookie.com` på relevante stier, ikke suffiks-
  matching av vilkårlige domener. En live-lenke er bare en referanse
  til én video; aktiv direktesending er ikke garantert støttet.
  Valider ID mot 11 ASCII-tegn fra A–Z, a–z, 0–9, understrek og bindestrek.
  Avvis userinfo, andre skjema enn https, ikke-standard porter, ekstra
  stisegmenter, dupliserte tvetydige ID-parametre, bare spilleliste,
  kanallenke, søk, iframe-markup og etterlignede vertsnavn. Ikke følg
  omdirigeringer. Godta vanlig delingsstøy som si og list på en
  gyldig enkeltvideo, men lagre den ikke og start aldri en spilleliste.
- Hent valgfritt startpunkt fra et entydig `t` eller `start` (sekunder
  eller vanlig 1h2m3s-format) og sluttpunkt fra dokumentert `end` ved
  innliming. Bruk dialogens eksplisitte innstillinger som sannhetskilde
  etterpå. Avvis ugyldige/tvetydige tider eller be brukeren korrigere
  dem; ikke gjør stilltiende tolkning. Tider i v1 er hele, endelige,
  ikke-negative, sikre heltall; slutt må være strengt større enn start.
  Ikke bruk videovarighet som obligatorisk nettverksvalidering.
  Ugyldig referanse ved import/agentkall skal avvises, ikke repareres
  til en tilsynelatende gyldig URL.
- `types.ts`, `schema.ts` (v19 ved planlegging), `migrations.ts`:
  legg til de to variantene og del samme videovalidering mellom
  kommandoer, skjema, import og validering. Bruk neste dokumentversjon
  med en bakoverkompatibel migrering uten endring av eksisterende
  slideinnhold; kontroller også gamle snapshots og filer. Behov for
  databasemigrering følger av faktisk lagringskontrakt, ikke av at
  dokumentet får en ny JSON-variant.
- `deckSlides.ts` / `mapDeckSlides` krever eksplisitt mapping for hver
  slide-type. Alle kallsteder i bl.a. `docs.ts` og domenetraverseringer
  må beholde videoreferansen uendret ved tekst- og assettransformasjon.
  Video har verken RichDoc, citation IDs eller asset IDs. Første
  slide er fortsatt en seksjon; video skal telles som en vanlig
  presentasjonsside og ikke endre seksjonens farger for senere sider.
  Utvid `validation.ts` slik at en videoslide ikke faller inn i
  validering av et sonetre den ikke har.
- `content.ts`, `contentSize.ts`, `fit.ts`, `commands/content.ts`:
  en videosone med referanse er ikke tom selv om `contentDocs()`
  og `contentAssetIds()` er tomme. Velg et hardt logisk minstemål
  på 200 × 200 som første utgangspunkt; det er en Slaids-layoutregel,
  ikke nok til å garantere YouTubes fysiske skjermstørrelse. Ingen
  tekstmåling for videoinnhold, men samme geometriske hardgrense
  og fit-vakt som andre soner. Ingen beskjæring eller strekk av
  spilleren. Ikke gjør video til negativt rom, tekst eller bilde,
  eller omvendt, ved en «tapsfri» konvertering som mister innhold.
  `contentConversionRefusal` og konverteringskommandoen må ta
  eksplisitt høyde for video. En fylt sone kan byttes etter
  eksisterende eksplisitte tøm-/sandkasse-/slettehandlinger; agenten
  skal ikke kunne kaste innhold ved å sette video.
- Sentrale domeneoperasjoner for å sette/endre videosone, legge til
  videoslide og endre videoslide, f.eks. `setZoneVideo`,
  `addVideoSlide`, `setVideoSlide`. Oppdatering valideres før skriving;
  feil og avbrutt dialog lar gammel referanse og innstillinger stå.
  Bruk vanlige domene-/strukturkommandoer, revisjon, fit og undo/redo,
  ikke direkte mutasjon av dokumentet.
- `commands/slides.ts` (bl.a. `copyOf`), kopiering av sone,
  sandkasseinnhold, layoutsplitting, slideflytting/-sletting,
  duplisering av presentasjon og strukturell utklippstavle bevarer
  referanse og innstillinger med nye nødvendige ID-er ved kopiering.
  Hele videoslides behandles som miniapper i første versjon: kan
  flyttes, kopieres og slettes, men ikke parkeres som en hel slide
  i den nåværende sandkassen som bare tar `ContentSlide`. Videosoner
  i sandkassen forblir statiske og kan settes tilbake. Ingen ny
  sandkassemodell for denne oppgaven.

##### 1A.2 – editor og statisk visning

- Følg `pageKinds.ts` og `NEW_PAGE_OPTIONS` for «Ny videoslide» i alle
  eksisterende ny-slide-menyer og filmstripens innsettingspunkter.
  Bruk den eksisterende innsettingsindeksen og forsideinvarianten.
  Følg `contentKinds.ts`, innholdsvelgeren, kontekstmenyene, inspektøren
  og kompaktverktøyene for «Video» i bladsone. Ikke legg til video i
  tekstfelt eller «kort med tittel og video» i denne leveransen.
- En felles videodialog for begge typer: lim inn lenke, valgfri
  etikett, start/slutt (vis som min:sek eller time:min:sek),
  «Start automatisk» og «Start uten lyd». Vis kun innstillinger som
  faktisk kan håndheves. Vis valideringsfeil ved feltet, og tilby
  eksplisitt forhåndsvisning med lokal plassholder før aktivering.
  «Sett inn»/«Lagre» er én endring; «Avbryt» endrer ingenting.
  Ved gyldig lenke men ukjent tilgjengelighet kan brukeren lagre
  referansen med klar beskjed; ikke krev kontakt med YouTube for
  å lagre, gjenåpne, kopiere eller importere.
- Editorens vanlige stage er statisk for video (også i innholdsmodus)
  slik at høyreklikk, sonedrag, zoom og valg fungerer. Forhåndsvis
  avspilling bare på en egen, eksplisitt aktivert visning med
  tilstrekkelig størrelse og uten autoplay. Lukking av dialog eller
  skifte av lenke avvikler den gamle spilleren. Gjenbruk
  `EditorView.tsx`, `pageKinds.ts`, `contentKinds.ts`,
  `EditableZoneContent.tsx`, `Inspector.tsx`, `stageView.ts`,
  `Filmstrip.tsx` og eksisterende modal-/menyprimitiver.
- `ZoneContentFrame.tsx` er felles renderingsramme for soner;
  `DeckPageView.tsx` er felles sideinngang. Utvid disse i stedet
  for å tegne annen geometri i presentasjonsmodus. Pass på
  at `SlideRenderContext.isStatic` allerede er true i
  `PresentationPlayer`: bruk en egen eksplisitt avspillings-
  kapabilitet som er av som standard, ikke slutning fra isStatic.
  Bare den aktive presentasjonssiden og den eksplisitte
  forhåndsvisningen får montere en spiller.
- Videoplassholderen er lokal, nøytral og lesbar, med eventuell
  etikett, YouTube som kilde og et videomotiv. Den tegnes også
  i filmstrip, biblioteksminiatyr, sandbox, agentpreview
  (`src/render/preview.ts`) og PDF (`src/ui/export/presentationPdf.tsx`).
  Ingen YouTube-iframe, script, thumbnail-forespørsel eller venting på
  ekstern video i disse statiske flatene. Det er tilstrekkelig med
  en plassholder i første versjon; ikke innfør metadatahenting for
  å få et thumbnail. Ingen ny binærfil i Slaids' backup.
- En videoslide er kant-til-kant over den logiske 1600 × 900-flaten,
  med svart bakgrunn, ikke sonetre, logo, tittel eller inset.
  Bruk YouTubes egen letterboxing for filmens proporsjoner.
  Skjul den tegnede fremdriftslinjen på videosliden, men behold
  siden i dekkets fremdriftsberegning. Ved videosone skal
  fremdriftslinje og andre eksisterende tema-elementer ikke
  ligge over spillerflaten.

##### 1A.3 – aktiv avspilling og navigasjon

- Én avspillingskomponent for sone, videoslide og forhåndsvisning,
  med separat lokal avspillingstilstand (venter/lastes/klar/
  spiller/pauset/slutt/feil). Bruk den samme `PresentationPlayer`
  for privat og offentlig visning. Kun den aktive siden kan
  ha aktive spillere; identiteten følger side-ID, innholds-ID
  og referanse. Inaktive spillere finnes ikke skjult i DOM.
- Før innbygging må faktisk synlig spillerareal være minst
  200 × 200 CSS-piksler. Bruk eksisterende skalering og mål faktisk
  ramme/visningsflate; ikke bare logiske mål. Hvis en videosone
  ikke har plass, vis lokal plassholder og tilby «Spill av
  større» på en egen midlertidig flate (stopp andre spillere
  først); hvis også den er for liten, tilby «Åpne i YouTube».
  Når skjermrotasjon/resize gjør en aktiv spiller for liten,
  avslutt den og vis plassholder. Ikke bruk skalering av en
  skjult/større iframe for å omgå minstekravet.
- Start fra lagret startpunkt ved ny aktivering; pause/resume
  gjelder den pågående avspillingen. Bruk `start`/`end` eller
  `cueVideoById({videoId, startSeconds, endSeconds})` med
  dokumentert API. Startpunkt kan avvike noe pga. nøkkelbilder;
  sluttpunkt er et avspillingsvalg, ikke en tilgangsbegrensning.
  Dokumentasjonen sier at `seekTo()` kan oppheve `endSeconds`.
  Test vanlig avspilling, spoling med YouTubes kontroller og
  ny avspilling etter slutt. Ikke lov eksakt eller ufravikelig
  klippavgrensning dersom API-et ikke kan håndheve det med
  innebygde kontroller; informer om begrensningen eller utsett
  innstillingen til den virker. Ikke avbryt/omgå YouTubes reklame.
  Ved start uten lyd brukes dokumentert `mute()` før eventuell
  programstyrt start; brukeren skal kunne skru lyden på.
- Autoplay er av som standard. Hvis forfatteren har bedt om det
  og seeren har tillatt den eksterne spilleren, start først når
  mer enn halvparten av spilleren er synlig, siden er aktiv og
  nettleserfanen er synlig. Maksimalt én automatisk start per
  sideaktivering: ved flere merkede videosoner velges første
  kvalifiserte i sonetreets rekkefølge, øvrige er manuelle.
  Opplys om dette i dialogen. Ingen autoplay i editor, modal-
  forhåndsvisning, miniatyr eller eksport. Ved `onAutoplayBlocked`
  behold manuell avspilling og vis kort forklaring; ikke
  gjenta avspillingsforsøk eller skru av lyd uten brukerens valg.
- Last API-klienten én gang per avspillingsvert med håndtert
  oppstart, feil, timeout og ny prøve. Flere instanser, React
  StrictMode, bytte av side/lenke før onReady og sen callback
  etter avmontering skal være trygt. På slidebytte, lukking,
  avmontering eller overgang til en annen visning: pause/stopp,
  fjern lyttere, observatører og eventuelle timere, og destroy/
  fjern iframen. Ingen lyd skal fortsette. På skjult fane
  pauses avspilling; ikke gjenoppta automatisk når brukeren
  kommer tilbake. Nytt besøk på sliden starter på lagret start,
  ikke på en lagret avspillingsposisjon.
- `PresentationPlayer.tsx` bruker i dag klikk, touch og globale
  taster til sidenavigasjon. Spillere og deres plassholdere eier
  egne interaksjoner, uten klikkfangere over YouTubes ramme.
  Utvid den eksisterende gest-/fokusavgrensningen. En cross-origin
  iframe kan holde fokus slik at foreldredokumentet ikke mottar
  Escape/piltaster. Derfor skal tilbake/neste og avslutt
  (i privat visning) være tilgjengelige utenfor aktiv spiller,
  også på desktop. På mobil skal de ikke autogjemmes på en
  måte som krever klikk i iframen for å få dem tilbake.
  Bruk egne kontroller utenfor spilleflaten, med tilgjengelige
  navn og fokus; på trange skjermer vis større avspilling på
  separat flate med tydelig tilbakeknapp. Behold eksisterende
  klikk-/tastenavigasjon for andre slides og klikk utenfor video.
  Nettleserfullskjerm fra spillerens egen knapp skal være
  mulig der den støttes; ikke bland det med selve slide-typen.
- Håndter ugyldig kilde (2), avspillingsfeil (5), fjernet/privat
  video (100), nektet innebygging (101/150), avsenderfeil (153)
  og ukjente feil med forståelige norske meldinger og trygg
  fallback. En utilgjengelig spiller skal kunne prøves på
  nytt eller åpnes i YouTube via normalisert kildeadresse.
  Bruk `noopener noreferrer` på slike utgående lenker.
  Vis forskjell mellom syntaktisk gyldig referanse og verifisert
  spillbar video. Ikke be om å endre nettleserens sikkerhets-
  eller personverninnstillinger for å få videoen til å spille.

##### 1A.4 – deling, persistens og agentflaten

- `sharing.ts` bygger et renset snapshot og leser det gjennom
  samme migrering/validering som et dekk. Behold bare normalisert
  videoreferanse, etikett og avspillingsinnstillinger i publisert
  slide. Videoen kan være utilgjengelig for publikum selv om
  eierens test virker. Ikke legg inn cookies, midlertidige
  avspillingsadresser, privatmetadata eller autentisering.
  Test private og delte dekk, inkludert mappelinker.
- `persistence/backup.ts`, begge repository-implementasjoner,
  presentasjonskopiering, `contentAssetIds`/asset-opprydding,
  bildedeponering og logo-/tematraverseringer: video er kun JSON
  og refererer ikke til Slaids-assets. Kontroller at den overlever
  roundtrip uten nett og at ingen videobytes skrives. Ingen
  endring i lagring av vanlige bilder eller miniapper.
- Oppdater Agent Core samtidig, ikke som en senere portering
  av UI-et. Foreslåtte operasjoner: `add_video_slide`,
  `set_video_slide`, `set_zone_video`, med `presentationId`,
  `expectedRevision`, `slideId`/`nodeId` eller valgfri
  innsettingsindeks, vanlig videolenke, etikett og
  avspillingsinnstillinger. Omitted felt ved redigering beholder
  verdi; referanse og innstillinger valideres atomisk. Et nytt
  tidspunkt fra lenken skal ikke overskrive eksplisitt valg.
  Følg eksisterende `defineOperation`, `mutatePresentation`,
  `presentations:write` og revisjonskonflikter. En sonemutasjon
  krever tom sone, ufylt videosone eller eksisterende videosone;
  annen innholdstype må først håndteres uttrykkelig. Agentens
  strukturelle fit-regler gjelder fortsatt.
- `src/agent/operations/deck.ts` må få en ny variant av
  `SlideSummary`/`SlideInspection`, og `ContentInspection`
  må gi videoens referanse og innstillinger uten å late som
  den har tekstfelt eller et asset. Leseresultater og previews
  skal virke også når YouTube ikke kan nås; ingen agentoperasjon
  kontakter YouTube på vegne av brukeren. Ikke utvid
  `set_zone_card` med en skjult konvertering til video.
- Registrer operasjonene i `src/agent/registry.ts`. MCP-katalogen
  i `src/server/mcp/tools.ts` genereres fra registrerte
  operasjoner; REST og MCP skal ha samme schema/semantikk.
  Oppdater agentinstruksjoner, eventuell generert API-typning,
  dokumentasjon og smoke/paritetstester etter gjeldende
  arbeidsflyt. Nye funksjoner trenger ingen nye OAuth-scopes.
  Sjekk om eksisterende Slaids Dev MCP-plugin må få verktøylisten
  oppfrisket, selv om serveren genererer katalogen; ikke påstå at
  klientens refresh er automatisk uten verifikasjon.

##### 1A.5 – arbeidspakker og ferdigkriterier

Forslag til organisering: først 1A.0 (liten teknisk prøve og avklaring);
deretter 1A.1 som felles kontrakt. Når kontrakten er stabil kan editor/
statisk rendering (1A.2), avspilling (1A.3) og agent/persistens (1A.4)
arbeides med parallelt, med koordinert eierskap til felles typer og
renderingsflater. Ikke publiser en synlig halvferdig video-innholdstype
på main: lever én sammenhengende vertikal YouTube-funksjon, eller
bruk allerede etablert skjerming til hele funksjonen er klar.
Vimeo blir en egen leveranse (1B) som gjenbruker denne modellen.

Automatiser uten nettverksavhengighet i CI. Bruk falsk spilleradapter
og kontrollerte iframe-/nettverksfixtures for hendelser, feilkoder
og livssyklus; ikke tolk en slik test som reell YouTube-avspilling.
Kjør i tillegg manuelle eller nettleserautomatiserte kontroller mot
den ekte tjenesten. Bruk selv eide/testvideoer eller offentlig
innbyggbare videoer som det er legitimt å bruke, ikke hemmelige
lenker i testkoden.

| Område | Akseptanse |
| --- | --- |
| Lenker og schema | Alle godkjente formater gir samme ID; avvis forfalskede hosts, markup, ugyldige tider og tvetydige parametre, også ved import/API. Ingen nett ved validering. |
| Soner og slides | Opprett fra alle relevante menyer; avbryt, endre, angre/gjenta, kopier, splitt, flytt og parker sone uten tap. Forsiden består. Ingen logo/marger/overlegg over full videoslide. |
| Format og skalering | 16:9 og vertikal video uten forvrengning eller beskjæring. Ingen aktiv iframe under minstekravet; sjekk liten sone, vinduszoom og mobilrotasjon. |
| Livssyklus | Manuell avspilling, mute, start/slutt der støttet, blokkert autoplay, flere soner, raske slidebytter, modalstenging, fane skjult, utdatert callback og API-timeout. Ingen lyd fra forlatte sider. |
| Navigasjon | Klikk, spoling, touch, tastaturfokus og spiller-fullskjerm fungerer uten uønsket sidebytte. Man kan alltid gå tilbake/neste/avslutte via Slaids' egne kontroller utenfor iframe. |
| Feil | Privat, fjernet, nektet innebygging, feil 153, blokkert tredjepart og offline. Tydelig fallback uten å ødelegge dekket. |
| Deling og sikkerhet | Faktisk YouTube-avspilling i offentlig dekk med no-referrer på siden; verifiser at ingen delingstoken eller private data går til tredjepart. Unngå utvidet app-/miniapp-tilgang. |
| Statiske flater | Bibliotek, filmstrip, redigering uten aktivering, sandkasse, PDF og agentpreview viser plassholder uten eksterne videoforespørsler. |
| Persistens | Eksisterende dekk og gamle delingsdata åpnes; video bevares ved reload, duplisering, .slaids roundtrip og snapshots. Ingen nye binærfiler eller asset-referanser. |
| Agent | Opprett, les og endre begge videotyper over REST og MCP; autorisasjon, revisjonskonflikt, ugyldig input, ingen stille tap av eksisterende soneinnhold, og samme resultat i editor. |

Minimum før levering: relevante nye domenetester, unit-tester for
spilleradapter og visning, agent/REST/MCP-tester og Playwright
for editor, deling, presentasjon, PDF og mobil. Kjør typecheck,
lint, test, build og relevante e2e-suiter. Rapporter hvilke
nettlesere og faktiske leverandørfunksjoner som er kontrollert.
Eventuelle gjenstående leverandør- eller personvernbegrensninger
er eksplisitte avvik, ikke «grønn» verifikasjon. Ikke gjør
Google Drive- eller Vimeo-avklaringen til en del av denne PR-en.


##### 1A – status etter implementering (1.12.2026)

Etappe 1A er implementert som én sammenhengende YouTube-funksjon.

**Resultat av 1A.0 – valgt løsning: en egen avspillingsvert.** Googles
API-kode kjører bare i `video-player.html` (`src/video/host.ts`, startet
av `src/video/hostEntry.ts`), lastet
fra en egen origin satt med `VITE_VIDEO_PLAYER_ORIGIN` (i produksjon
f.eks. `https://video.slaids.no`, samme Vercel-prosjekt og samme bygg).
Begrunnelsen for ny infrastruktur:

- En sandkasse uten `allow-same-origin` på Slaids' eget origin (opak
  origin) ble prøvd først og virker ikke: rammen sender da ingen
  avsender, YouTube svarer med feil 153, `onReady` kommer aldri, og
  spillerskriptet kaster feil. Dette er nettopp det planen advarte om.
- Direkte innbygging med API-klienten i appens dokument ville gitt
  Googles kode tilgang til delingstoken, DOM, innlogging og lagring.
- En egen origin er derfor den eneste verifiserte måten å både isolere
  koden og beholde det dokumenterte API-et (`mute`, feilkoder, pause,
  `onAutoplayBlocked`).

Slik er grensene håndhevet:

- **Ramme:** sandkassen er `allow-scripts allow-same-origin
  allow-presentation allow-popups allow-popups-to-escape-sandbox`,
  og vertens egen origin kan ikke navigere Slaids. `allow` gir bare
  `autoplay; encrypted-media; picture-in-picture; fullscreen`.
  Rammen har `referrerpolicy="no-referrer"`, så verten aldri ser
  /s/<token>.
- **Vertssiden:** den har `<meta name="referrer"
  content="strict-origin">`, så YouTube bare ser vertens origin, og en
  streng CSP der skript bare kommer fra verten selv og
  `www.youtube.com`, og rammer bare fra `www.youtube-nocookie.com`.
  `vercel.json` setter i tillegg `noindex`, `strict-origin`, `nosniff` og
  en snever `Permissions-Policy`.
- **Kommunikasjon:** én `MessageChannel`, sendt én gang til vertens
  eksakte origin. Verten godtar bare den første init-meldingen fra sitt
  eget foreldervindu. Begge sider validerer hver melding strengt
  (`src/video/protocol.ts`, med de samme id- og tidsreglene som
  domenet).
- **Verten håndhever isolasjonen selv:** vertssiden bygges og serveres
  også på appens origin, så den tar bare imot en kanal når den faktisk
  kjører på den konfigurerte, separate origin, og når foreldervinduet er
  en app den er bygget for (`playerHostAccepts`). App-originene er
  `VITE_VIDEO_APP_ORIGINS` (produksjonens står i `.env.production`) pluss
  Vercels adresser for den samme utrullingen. Ellers lastes ingenting fra
  Google, selv med en gyldig kanal, og uten konfigurasjon feiler den
  lukket.
- **Seerens siste ønske gjelder:** en pause eller skjult fane før
  spilleren er klar, gjelder også etterpå, og en fane som vises igjen,
  starter ingenting av seg selv.
- **Appen på vertens origin:** `main.tsx` nekter å starte appen der,
  så ingen kan logge inn eller lagre noe på den origin-en Googles kode
  kjører på.
- **Uten konfigurert vert**, eller med en ugyldig vert eller samme origin
  som appen, spilles ingenting inne i Slaids; plassholderen tilbyr da
  bare «Åpne i YouTube». Det er det trygge standardvalget.

**Verifisert:**

- Domene, kommandoer, lenketolking, skjema v20 og migrering, deling,
  `.slaids`-roundtrip, agentoperasjonene (`add_video_slide`,
  `set_video_slide` og `set_zone_video` over REST og MCP), spillerens
  livssyklus og komponentene.
- Playwright for editor, presentasjon (privat og delt), PDF og mobil
  (telefon på høykant og tvers, og smalt vindu med mus).
- Playwright bruker en falsk IFrame API-klient og stubbede verter
  (`e2e/videoHost.ts`). Den prøver hele Slaids-kjeden: ramme,
  sandkasse, kanal, avsenderhoder, feil 150, autoplay, sidebytte,
  «Spill av større» og 200 × 200-grensen. Den prøver ikke ekte YouTube.
- Nettleser: Chromium. Firefox og Safari er ikke kjørt automatisk.

**Eksplisitte avvik og begrensninger:**

- **Oppdatert 1.12.2026: YouTube-avspilling er praktisk bekreftet.** Etter at
  PR #177 var slått sammen og ute i produksjon, testet Peder avspilling på
  slaids.no i sin egen nettleser og bekreftet at YouTube-integrasjonen
  virker. Punktet under beskriver situasjonen før sammenslåingen.
- **Ekte YouTube-avspilling var ikke verifisert før sammenslåing.** Fra
  skymiljøet der dette ble bygget, svarer YouTube med «This content isn't
  available» (feil 150) på alle videoer, også i en vanlig innbygging uten
  Slaids. Det er YouTubes robotvern for datasenter-adresser. Det ble ikke
  forsøkt omgått. En egen testvert for forhåndsvisningen
  (`video-test.slaids.no`) ble prøvd 1.12.2026, men Vercels
  innloggingsvern på forhåndsvisninger nekter å vises i en ramme fra en
  annen adresse, så den kunne ikke brukes. Peder valgte uttrykkelig å ta
  første ekte kontroll på slaids.no etter sammenslåing, i en vanlig
  nettleser med en offentlig video som tillater innebygging: «Spill av»,
  mute, start/slutt, blokkert autoplay, fullskjerm, sidebytte og en liten
  skjerm. Feiler den, er en rettelse eller tilbakerulling neste steg.
- **Sluttid håndheves av YouTube, ikke av Slaids.** Seeren kan spole forbi
  den med YouTubes kontroller, og dialogen sier det.
- **Avspilling i produksjon:** domenet `video.slaids.no` er lagt til i
  Vercel-prosjektet og `VITE_VIDEO_PLAYER_ORIGIN` er satt (1.12.2026).
  Avspilling virker når denne koden er ute i produksjon. En
  forhåndsvisning kan bare spille av med sin egen vert, fordi
  produksjonsverten bare godtar produksjonsappen.
- **Ingen miniatyrbilder:** plassholderen er lokal og nøytral.

**Rettet etter gjennomgang (1.12.2026):**

- Automatisk start velger den første merkede videoen i sidens rekkefølge
  som faktisk har plass og er mer enn halvt synlig, høyst én per
  sidebesøk. En video seeren starter selv, bruker opp sidens automatiske
  start, så ingen annen starter ubedt ved siden av. Teksten ved «Spill av»
  sier at tillatelsen også gjelder automatisk start når visningen har
  slike videoer.
- «Video» i en tom sone endrer ingenting før dialogen er bekreftet: da er
  det én endring, og avbrutt er ingen.
- En videosone som er under 200 × 200 CSS-piksler på skjermen, har
  knappene sine under sliden i full størrelse. Ellers får knapper, tekst
  og YouTubes egne kontroller skjermstørrelse også i en nedskalert slide,
  og teksten klippes før knappene.
- Beskjeder om blokkert avspilling vises i dialogens forhåndsvisning og
  på den store flaten, der seeren ser dem.
- Statiske plassholdere (filmstripe, bibliotek, PDF) måler ingenting.
- Feil 150 forklares uten å skylde på videoeieren, fordi YouTube gir den
  samme koden når den selv stopper avspillingen.

**Rettet etter andre gjennomgang (1.12.2026):**

- Hva «Spill av» laster, står synlig før seeren har valgt det, også på små
  skjermer: i sonen når den har plass, ellers i linja under sliden – ikke
  bare som verktøytips.
- En pause eller skjult fane før kanalen til verten er koblet opp, gjelder
  lastekommandoen: videoen lastes uten å starte, og starter ikke når fanen
  vises igjen.
- Én regel for å gjøre en sone om til video, i velgeren, `inspect_slide`
  (`availableContentKinds`), `set_zone_video` og `setContentKind`: bare en
  tom sone (eller en som alt er video) kan bli video. Et tomt kort, en tom
  bildesone og negativt rom tømmes uttrykkelig først; ingenting forsvinner
  stille.
- Videolinja under sliden er høyst to rader og ruller resten, etiketter
  kortes av, og forrige/neste/avslutt står alltid først og på skjermen.
- Automatisk start venter til alle merkede videoer foran i sidens
  rekkefølge er målt (størrelse og synlighet). «Ikke målt ennå» skilles
  fra «kvalifiserer ikke», så en senere video aldri tar plassen fordi en
  tidligere svarte sent.

#### Etappe 1B: Vimeo – valgt løsning (1.12.2026)

Vimeo er bygget inn i den samme videofunksjonen som YouTube: samme domene-
modell, videodialog, plassholder, avspillingsflater, isolerte avspillingsvert,
kanal og agentoperasjoner. Det finnes ingen egne Vimeo-operasjoner eller
Vimeo-komponenter i UI-et; det leverandørspesifikke er samlet i tre små
moduler.

**Teknisk forarbeid – Vimeos offisielle dokumentasjon** (kontrollert
1.12.2026: [Player SDK](https://github.com/vimeo/player.js), med
innebyggingsvalgene i SDK-ens typedefinisjoner og
[developer.vimeo.com/player/sdk/embed](https://developer.vimeo.com/player/sdk/embed),
og Vimeos hjelpesider om unoterte videoer, starttid i lenker,
[delte utsnitt](https://help.vimeo.com/hc/en-us/articles/22926991831057-How-to-share-a-segment-of-a-video)
og [spillerens informasjonskapsler](https://help.vimeo.com/hc/en-us/articles/26080940921361-Vimeo-Player-Cookies)):

- **Spiller:** `Vimeo.Player` fra `https://player.vimeo.com/api/player.js`.
  Den kan lage spilleren fra videoens adresse (`url`) eller koble seg på en
  eksisterende ramme. `start_time` virker bare når SDK-en lager spilleren selv,
  så Slaids gjør det. SDK-en slår da opp videoen via Vimeos oEmbed
  (`vimeo.com/api/oembed.json`) og svarer «not found» (404) eller «not
  embeddable» (403) når videoen ikke kan bygges inn.
- **Kontroller:** Vimeos egne kontroller beholdes. `play()`, `pause()`,
  `setCurrentTime()`, `destroy()` og `ready()` gir løfter; `play()` avvises med
  `NotAllowedError` når nettleseren stopper avspilling, `PasswordError` for
  passordbeskyttede og `PrivacyError` for private videoer. Hendelser:
  `play`, `playing`, `pause`, `ended`, `bufferstart`, `seeked`, `timeupdate`
  (omtrent hvert kvarter sekund) og `error` (med `method` når feilen kom fra et
  metodekall).
- **Start/slutt:** `start_time` er dokumentert. `end_time` finnes bare som
  «Segmented Playback», uten dokumentert oppførsel for alle kontoer, så Slaids
  bruker den ikke. Vimeos delingslenker har tidene i fragmentet, sammen med
  andre parametre: `#t=1m42s&share=copy`, og for et delt utsnitt
  `#t=1m30s&end=3m10s&share=copy`.
- **Automatisk start og lyd:** `autoplay` og `muted` er innebyggingsvalg.
  Slaids setter `autoplay: false` og starter selv med `play()` etter de samme
  reglene som for YouTube; `muted: true` gir start uten lyd, og seeren kan
  skru lyden på i spilleren.
- **Personvern:** `dnt: true` ber spilleren la være å spore økten og å sette
  informasjonskapsler for statistikk og markedsføring – Vimeos motstykke til
  YouTubes personvernforbedrede modus. Det hindrer ikke alle
  informasjonskapsler: ifølge Vimeo setter spilleren fortsatt de som er
  nødvendige for at den skal virke, og informasjonskapsler seeren allerede har
  fra Vimeo, kan fortsatt sendes med.
- **Tilgang:** en offentlig video kan spilles. En **unotert** video har en
  delingsnøkkel (Vimeos «h») som må følge med; den står i delelenken
  (`vimeo.com/ID/NØKKEL`) eller som `?h=` i innebyggingsadressen. En
  **privat** eller **passordbeskyttet** video kan ikke spilles utenfor Vimeo
  for andre enn eieren. En video med innebygging **begrenset til bestemte
  nettsteder** kan bare spilles der eieren har tillatt det – og hos Slaids er
  det avspillingsvertens adresse (`video.slaids.no`), ikke `slaids.no`, fordi
  det er der spilleren faktisk lastes.

**Valgt løsning:**

- **Lenker og domene:** `src/domain/video.ts` velger leverandør ut fra
  vertsnavnet; reglene for hver leverandør står i `youtube.ts` og `vimeo.ts`
  med ett felles grensesnitt (`VideoProviderRules` i `videoLink.ts`):
  hvilke verter de eier, hvordan en lenke leses, hva en gyldig referanse er og
  hvilke adresser som bygges fra den. `VideoReference` er en diskriminert union
  med `{ provider: 'vimeo', videoId, hash? }` som nytt medlem. Godtatt fra
  Vimeo: `vimeo.com/ID`, `vimeo.com/ID/NØKKEL`, `channels/…/ID`,
  `groups/…/videos/ID`, `showcase/…/video/ID` (og `album/…`),
  `manage/videos/ID[/NØKKEL]` og `player.vimeo.com/video/ID?h=NØKKEL`. Start
  og slutt leses fra fragmentet slik Vimeo deler dem (`t` og `end`, ved siden
  av for eksempel `share=copy`), og fra spørringen der noen har kopiert dem
  dit. Står en tid flere steder, må alle si det samme, og slutten må komme
  etter starten; ellers avvises lenken i dialogen og i agent-API-et med den
  samme meldingen. Avvist: profiler, kanaler og samlinger uten én video,
  direktesendinger (`event/…`), gjennomgangslenker (`…/review/…`), ugyldige
  eller motstridende nøkler, ekstra stisegmenter og etterlignede verter. Id er
  et positivt heltall, nøkkelen heksadesimal.
- **Skjema:** `videoMediaSchema` har en diskriminert union per leverandør.
  Dokumentversjonen er løftet til **v21** med en migrering som bare endrer
  versjonsnummeret, av samme grunn som v19 → v20: eksisterende dekk endrer ikke
  form, men en eldre Slaids som bare kjenner YouTube, avviser et dekk lagret av
  den nye med en tydelig melding om nyere format, i stedet for å feile i
  valideringen av en ukjent leverandør. Ingen databaseendring.
- **Avspillingsvert:** `src/video/host.ts` har én felles livssyklus (seerens
  siste ønske, skjult fane, generasjoner mot sene svar) og en liten adapter per
  leverandør. Vimeo-adapteren lager `Vimeo.Player` med adressen bygget fra
  referansen (`vimeoPlayerUrl`, med `h`), `dnt`, `playsinline`, `muted` og
  `start_time`. Vertens CSP er utvidet nøyaktig med `player.vimeo.com` (skript
  og ramme) og `vimeo.com` (bare oEmbed-oppslaget). Protokollen er versjon 2:
  lastekommandoen bærer hele referansen, og feil meldes som en felles årsak
  (`invalid`, `unsupported`, `not-found`, `embed-blocked`, `no-referrer`,
  `password`, `unknown`) som appen forklarer med leverandørens navn. Verten
  forstår også versjon 1 (bare YouTube, feil som YouTubes tallkode) i en
  overgang, så en fane som var åpen før utrullingen, fortsatt kan spille av
  YouTube-videoer når den møter den nye verten.
- **Sluttid:** håndheves av avspillingsverten med Vimeos dokumenterte
  `timeupdate`, så stoppet er **omtrentlig** (noen tideler sekund), ikke
  bildepresist. Når avspillingen når sluttiden, ber verten om pause og melder
  videoen ferdig først når Vimeo har bekreftet pausen, også om seeren har spolt
  forbi. Spilles den igjen derfra, spoles den til starttiden, og tidshendelser
  som kommer mens spolingen pågår, ignoreres. Avviser Vimeo pausen eller
  spolingen, prøver verten igjen ved neste tidshendelse etter sluttiden. Spoler
  seeren selv tilbake før sluttiden, gjelder den posisjonen. Dialogen sier at
  stoppet har litt slingring.
- **Feil etter at spilleren er klar:** en feil Vimeo melder selv (hendelsen
  `error` uten `method`, for eksempel når seeren starter med Vimeos egne
  kontroller) og en avvist `play()` som ikke er blokkert autoplay eller en
  avbrutt start, gir den samme forklaringen og «Åpne i Vimeo» som en feil ved
  lasting. Blokkert programstyrt start gir bare beskjeden om å trykke på
  avspillingsknappen i videoen. Kaster SDK-en når spilleren lages, får seeren
  også en forklaring i stedet for en spiller som aldri blir klar.
- **Unoterte videoer – hva som deles:** delingsnøkkelen er det første i en
  video som er en tilgangsnøkkel. Den lagres i dekket og følger med til alle
  som får presentasjonen, også i delte øyeblikksbilder og `.slaids`-filer, for
  ellers kan ingen spille videoen. Den skjules derfor ikke for seerne. Dialogen
  sier det med en egen merknad når lenken har en nøkkel: alle som får
  presentasjonen, kan finne lenken og åpne videoen hos Vimeo, også etter at
  delingslenken i Slaids er slått av. Inspektøren sier at nøkkelen lagres og
  følger med ved deling og eksport, og agent-API-ets beskrivelse av `link` sier
  det samme.
- **Samtykke per leverandør:** seerens «Spill av» gjelder leverandøren videoen
  er fra. En tillatelse for YouTube lar ingen Vimeo-video starte av seg selv,
  og omvendt. Teksten ved «Spill av» nevner leverandøren, og forfatterens
  hjelpetekst ved «Start automatisk» sier at seeren må ha trykket «Spill av» på
  en video fra samme leverandør.
- **Overalt ellers likt:** dialog (lenkefeltet tar begge, etikettens
  standardtekst og merknadene følger leverandøren), plassholder, «Åpne i
  Vimeo», 200 × 200-grensen, «Spill av større», kontrollene under sliden,
  deling, PDF, filmstripe, sandkasse og `.slaids`-roundtrip.
- **Agent-API:** `add_video_slide`, `set_video_slide` og `set_zone_video`
  tar Vimeo-lenker; leverandøren finnes ut fra lenken, og svaret har
  `provider`. Ingen nye operasjoner, scopes eller verktøynavn.

**Begrensninger:**

- Private og passordbeskyttede Vimeo-videoer kan ikke spilles i Slaids;
  seeren får en forklaring og «Åpne i Vimeo».
- En video med innebygging begrenset til bestemte nettsteder må tillate
  avspillingsvertens domene (`video.slaids.no`). Dialogen sier det.
- Vimeos SDK skiller ikke feilårsaker med faste koder ved lasting; Slaids
  leser «not found»/«not embeddable» fra SDK-ens melding og faller ellers
  tilbake til en generell forklaring.
- Startpunkt kan avvike litt fra det oppgitte (nøkkelbilder), som for YouTube.
- Sluttiden håndheves med noen tideler sekunds slingring (se over).
- Dekk med Vimeo-video kan ikke åpnes i en Slaids-fane som er eldre enn denne
  versjonen; den sier at dekket har et nyere format.
- Direktesendinger (Vimeo Events) støttes ikke.

**Kontroll:**

- Automatisk (simulert, uten nett): lenketolking med delings- og
  utsnittslenker, skjema og v21 (`src/domain/vimeo.test.ts`), protokoll og vert
  med falsk `Vimeo.Player` – inkludert bekreftet og avvist pause, sen
  tidshendelse under spoling, avvist spoling, spoling forbi slutt, vanlig og
  avbrutt `play()`-feil, `error` etter klar og kast fra konstruktøren
  (`src/video/*.test.ts`), dialog og komponenter, agentoperasjoner og
  REST/MCP-paritet, og `.slaids`-rundtur med begge leverandører
  (`src/persistence/persistence.test.ts`). Playwright med en falsk `player.js`
  som går SDK-ens vei – oEmbed-oppslag fra vertens sandkasse og en indre ramme
  fra `player.vimeo.com`, så vertens CSP, henvisningsregel og rammetillatelser
  faktisk prøves: dialog med nøkkelmerknad, innebyggingsvalg, trafikk og
  avsender, samtykke per leverandør med en YouTube-video merket for autoplay
  etter Vimeo, og nektet innebygging (`e2e/video.spec.ts`); unotert video i et
  delt dekk med nøkkelen bevart, ingen kontakt før seerens valg og
  delingslenken aldri sendt (`e2e/video-share-auth.spec.ts`); Vimeo på telefon
  (`e2e/video-compact.spec.ts`) og i PDF (`e2e/pdf-export.spec.ts`). Alle
  eksisterende YouTube-tester er kjørt på nytt.
- **Oppdatert 1.12.2026: Vimeo-avspilling er praktisk bekreftet.** Etter at
  PR #178 var slått sammen og ute i produksjon, testet Peder avspilling på
  slaids.no i sin egen nettleser og bekreftet at Vimeo-integrasjonen virker.
  Punktet under beskriver situasjonen før sammenslåingen.
- **Reell Vimeo-avspilling var ikke verifisert før sammenslåing** fra
  skymiljøet, av samme grunn som for YouTube. Første ekte kontroll ble derfor
  gjort av Peder på slaids.no etter sammenslåing.

**Etter utrulling – Slaids Dev-appen i ChatGPT:** ingen nye verktøy, navn,
scopes eller ny tilkobling. Beskrivelsene av videoverktøyene og `link` er
endret, og en lest video kan ha `provider: "vimeo"`. Oppfrisk appens
verktøyliste i ChatGPT etter utrulling, så modellen ser de nye beskrivelsene
(README, «Vimeo og Slaids Dev-tilkoblingen»).

### Etappe 2: avklar Google Drive-video og -bilder

Lag først en liten, avgrenset teknisk prototype, uten å gjøre en uverifisert
URL-variant eller et bestemt Drive-API til permanent produktkontrakt.
Undersøk både videoens innebygde forhåndsvisning og faktisk bildehenting via
dokumenterte muligheter der de finnes. Offisiell dokumentasjon for
[filhenting](https://developers.google.com/workspace/drive/api/guides/manage-downloads),
[filmetadata](https://developers.google.com/workspace/drive/api/reference/rest/v3/files)
og [resource keys](https://developers.google.com/workspace/drive/api/guides/resource-keys)
er utgangspunkt, men er ikke bevis for at en bestemt integrasjon fungerer
uten OAuth eller at den gir en stabil innebyggingsadresse.

Avklar separat for video og bilder:

- Fungerer visning fra en vanlig «Alle med linken»-lenke uten at
  mottakeren er logget inn i Google, også for lenker som krever resource key?
  Test med en faktisk annen bruker eller i en ren nettleserøkt.
- Fungerer det i delte presentasjoner, på desktop og mobil og når
  tredjeparts informasjonskapsler er blokkert? Hva skjer ved fjernet
  tilgang, sletting, filoppdatering, nedlastingsbegrensning, store filer
  eller kvote-/trafikkbegrensning?
- Video: hvilke formater, avspillingskontroller og livssyklusregler
  fungerer pålitelig? Kreves Googles egen spiller, eller finnes en
  dokumentert, egnet måte å hente video for avspilling?
- Bilde: får nettleseren selve bildet (ikke HTML eller en kortlivet
  thumbnail-lenke), tilstrekkelig oppløsning og pålitelige dimensjoner?
  Fungerer det med eksisterende utsnitt, tekstflyt, miniatyrer og
  nettleserbasert PDF-rasterisering, også med CORS-begrensninger?
- Er løsningen stabil, sikker og innenfor leverandørens vilkår uten
  individuell Google-innlogging? Hvis en API-nøkkel eller serverhenting
  er nødvendig, avklar nøkkelhåndtering, trafikk, kostnad, kvoter,
  tilgangskontroll og sikkerhet før dette velges. Ikke bygg automatisk en
  strømmeproxy for video som fallback.

Dokumenter observasjoner, avgrensninger og anbefaling her før
produksjonsimplementeringen. Dersom Drive-video og Drive-bilder krever
forskjellige løsninger, velges de uavhengig. En fungerende prototype for
én medietype skal ikke tolkes som bevis for den andre. Ikke blokker
YouTube/Vimeo på dette arbeidet.

#### Etappe 2 – resultat (1.12.2026)

Etappe 2 er avsluttet som en **dokumentert, foreløpig avklaring med
eksplisitte beslutningsporter**, ikke som en godkjent produktløsning. De
fullstendige rapportene, med testtabeller, kilder og vilkår, står i
[`docs/GOOGLE_DRIVE_VIDEO.md`](docs/GOOGLE_DRIVE_VIDEO.md) og
[`docs/GOOGLE_DRIVE_IMAGES.md`](docs/GOOGLE_DRIVE_IMAGES.md). Prototypene,
måleskriptene og de lagrede (sladdede) resultatene ligger under
`prototypes/google-drive/` (felles lenketolking i `shared/`, ellers `video/` og
`images/`). De er ikke produktkode og brukes ikke av appen.

**Hvordan det er testet.** «Reelt verifisert» betyr her: kjørt i Chromium i
skymiljøet med en ren profil som ikke er logget inn hos Google, mot offentlige
Drive-filer som andre har delt på nettet, fra lokale testsider med
Slaids-lignende origin og `no-referrer` som på /s-sidene, med tredjeparts
informasjonskapsler blokkert der det står. «Simulert» betyr Chromiums
telefonemulering eller en tro gjengivelse av appens PDF-vei utenfor appen.
Safari, Firefox, ekte telefoner, innloggede seere, filer som krever
`resourcekey`, filer med begrenset tilgang, fjernet tilgang, «Hindre
nedlasting», store filer og Drive API med nøkkel er **ikke** testet; det som
står om dem, er antakelser fra Googles dokumentasjon og hjelpesider.

**Kontrollsider for vanlig nettleser.** `prototypes/google-drive/video/kontroll.html`
og `prototypes/google-drive/images/kontroll.html` er selvstendige, statiske
sider uten byggesteg eller eksterne skript. Man limer inn en Drive-lenke,
lenken valideres med de samme reglene som prototypene (testet mot den felles
tolkingen), og siden viser resultatet og en kort sjekkliste. De er laget for en
senere, godkjent testutrulling og er **ikke** publisert nå. Måleskriptene tar
også en egen lenke uten kodeendring og skriver aldri ekte delingsnøkler eller
sesjonsparametre til innsjekkede resultater.

##### Video – kan avgjøres nå: en begrenset Drive-leverandør er lovende

Anbefalt oppsett: Drives egen spiller (`/file/d/ID/preview`) i en ramme direkte
i appen, med `sandbox="allow-scripts allow-same-origin"`, `allow="fullscreen"`
og `referrerpolicy="no-referrer"`.

- Reelt verifisert **samlet i dette oppsettet**, på en /s-lignende side med
  `no-referrer` og blokkerte tredjeparts informasjonskapsler: spilleren laster
  og spiller etter ett klikk uten Google-innlogging; pause, spill, +10 s,
  lyd av/på og fullskjerm er faktisk prøvd og virker; ingen avsender og intet
  delingstoken når Google; ingen informasjonskapsler lagres; når rammen
  fjernes, stopper lyd og trafikk; ny innsetting starter fra plakatbildet.
  Øvrige kontroller (tidslinje, −10 s, volum, teksting, hastighet,
  innstillinger) var bare synlige, ikke prøvd.
- Minste tillatelser (reelt verifisert): `allow="fullscreen"` alene er nok;
  uten den mister man bare fullskjerm. Uten `allow-popups` virker alt unntatt
  Drives «Pop-out»-knapp, som Slaids' egen «Åpne i Google Drive» erstatter.
  Bare `allow-scripts` (uten `allow-same-origin`) spiller ikke.
- Drive har ingen dokumentert spiller-API. Slaids kan ikke styre start, slutt,
  automatisk start eller lyd, og får ingen hendelser eller feilmeldinger; disse
  valgene skal ikke vises for Drive. En fil som ikke finnes, gir Googles egen
  feilside i rammen, og appen kan ikke oppdage det; status er «ukjent».
- Drives indre spiller var 320 × 300 CSS-piksler i den prøvde versjonen.
  Mindre rammer (en liten sone, telefon på høykant) spiller, men klipper
  kontrollene. Det er en observasjon, ikke en garanti; små soner bør bruke
  «Spill av større».
- Selve videofilen kan ikke spilles i et eget `<video>`-element (Google svarer
  403 på forespørsler nettleseren merker som fra et annet nettsted). Ingen
  strømmeproxy og ingen serverhenting av `/preview`.
- Personvern: allerede innlasting av rammen kontakter rundt ti Google-verter,
  og det finnes ingen personvernforbedret modus. Samtykke for «Google Drive»
  før første kontakt, som for YouTube og Vimeo.
- Gjenbruk: referanseunionen og leverandørreglene, dialogen, plassholderen,
  samtykke per leverandør, statisk visning/PDF-plassholder og agent-API-et.
  Den isolerte avspillingsverten trengs ikke, fordi ingen Google-kode kjører i
  appens dokument (dagens CSP i `video-player.html` ville dessuten blokkert
  Drive).
- **Manuell kontroll av Peder 1.12.2026** (egen fil, kontrollsiden i en
  midlertidig, beskyttet forhåndsvisning): i Chrome på Windows, innlogget og
  i privat vindu, virket alt over, og en fil satt til «Begrenset» ga Googles
  melding i rammen. **På Android (Chrome) var spilleren blokkert når Peder
  var innlogget i Google** («Dette innholdet er blokkert»); i inkognito
  spilte den, men Drives kontroller dekket det meste av videoen, og fullskjerm
  på tvers var ubrukelig. Årsaken til blokkeringen er trolig innloggingen,
  men ikke bekreftet. Se `docs/GOOGLE_DRIVE_VIDEO.md`.
- **Justert anbefaling:** bygg inn Drives spiller bare på større skjermer. På
  telefon (smal flate eller berøringsskjerm) viser Slaids plassholderen med
  «Åpne i Google Drive». Plassholderen er også reserven når rammen blir
  blokkert, og forfatteren får vite at Drive-video bare spilles inne i Slaids
  på større skjermer.
- **Gjenstående akseptanse før produksjon:** Safari på iPhone og Mac,
  Firefox, slettet fil, nedlasting slått av, `resourcekey` og stor fil.

##### Bilder – valget av produksjonsløsning er åpent

To reelle kandidater, ingen er valgt:

- **lh3** (`lh3.googleusercontent.com/d/ID=wBREDDE`): reelt verifisert at den
  virker i de prøvde tilfellene uten nøkkel – vanlig `<img>`, anonym CORS med
  `no-referrer`, lesbart lerret, og bildet kommer korrekt med gjennom en tro
  gjengivelse av appens PDF-vei (kontrollert mot forventede piksler, med
  negative kontroller som skal feile og feiler). Men adressen er
  **udokumentert**, og tilgang, ekte `resourcekey`, fjernet tilgang, «Hindre
  nedlasting», ekte gjennomsiktighet, EXIF og store bilder er ikke avklart.
  Den er derfor ikke vurdert som robust nok ennå. En manglende fil gir et
  svar uten CORS-hode, så nettleseren kan ikke skille «finnes ikke» fra
  «ingen tilgang» eller nettfeil; slikt vises som «ukjent», aldri «mangler».
- **Drive API med begrenset API-nøkkel**: dokumentert av Google for anonym
  tilgang til filer delt med «Alle med lenken»
  ([Create access credentials](https://developers.google.com/workspace/guides/create-credentials),
  kontrollert 1.12.2026), mens referansen for `files.get` bare lister
  OAuth-scopes. Reell, **uprøvd** kandidat. Anbefalt neste steg er en
  avgrenset test med et eget godkjent Google Cloud-prosjekt og en nøkkel
  begrenset til Drive API: metadata, `alt=media`, `X-Goog-Drive-Resource-Keys`,
  CORS også ved feil, og forholdet mellom nettstedsbegrensning og
  `no-referrer`. Ingen nøkkel er opprettet eller lagt i repoet.

`uc?export=view`, `drive.usercontent.google.com` og `drive.google.com/thumbnail`
er forkastet (403 fra andre nettsteder, eller manglende CORS som ødelegger
PDF-eksporten). Serverhenting for å gå rundt tilgangs- eller
nedlastingsbegrensninger eller 403 anbefales ikke; eventuell serverhenting
krever en egen beslutning.

Uavhengig av kandidat kan dette avgjøres nå: bare `provider`, `fileId`,
eventuell `resourceKey` og målt bredde, høyde og filtype lagres, aldri en
Google-adresse eller bytes; adressen bygges på ett sted fra en validert
referanse; ønsket bildebredde regnes med den eksisterende geometrien i
`src/domain/imageOptimization.ts` (`requiredSize`, både for sone og PDF, med
en dokumentert øvre grense), og miniatyrer og scene kan trenge forskjellige
adresser; lagrede mål er autoritative, og blir Drive-filen byttet med et
annet aspekt, får **eieren** en advarsel og bekrefter selv – Slaids skriver
aldri nye dokumentmetadata fordi en seer åpner et dekk.

**Manuell kontroll av Peder 1.12.2026** (Chrome på Windows, eget stort
mobilbilde tatt på høykant): via lh3 ble bildet vist både innlogget og i
inkognito, riktig vei; satt til «Begrenset» ble det **ikke** vist i inkognito.
Se `docs/GOOGLE_DRIVE_IMAGES.md`.

**Beslutningsporter for bilder** (se rapporten for detaljer): 1) Peder velger
kandidat etter port 2 og 3; 2) manuell kontroll av lh3 med `images/kontroll.html`
og egne filer – **delvis gjort**: stort mobilbilde (retning) og fil uten
offentlig tilgang er bestått; Safari/Firefox, telefon, ekte `resourcekey`,
fjernet tilgang over tid, «Hindre nedlasting», byttet fil og ekte
gjennomsiktighet gjenstår – ignorerer lh3 «Hindre nedlasting», kan den ikke
brukes; 3) avgrenset test av Drive API med nøkkel;
4) produktvilkår (brukeren informeres om ekstern henting, synlig lenke og at
funksjonen kan slutte å virke; dekk må tåle at funksjonen slås av); 5)
eventuell serverhenting som egen beslutning.

**Kostnad og kvoter.** `/preview` og lh3 har ingen nøkkel, kvote eller trafikk
gjennom Slaids; Google kan midlertidig sperre populære filer. Drive API er
gratis innenfor kvoter, med endrede vilkår fra 1.4.2027 (se rapportene).

### Etappe 3: Google Drive i produksjon

Hvis avklaringen gir en tilstrekkelig robust løsning, utvid videodialogen
med Drive-lenker. Bruk «Alle med linken» som forutsetning for
uautentisert tilgang i første versjon, ikke som en garanti for at Googles spiller faktisk
virker; informer om begrensninger og vis bare støttede avspillingsvalg.

For bilder skal «Fra Google Drive» være et alternativ til opplasting.
Bruk samme bildesoner, kort med tittel og bilde og, når det er teknisk
forsvarlig, innlinjebilder i tekstfelt. Bevar eksisterende beskjæring,
utsnitt, bildetekster, størrelse og geometriregler. Et eksternt bilde er
en referanse, ikke en lokalt lagret fil som asset-opprydding, deduplisering
eller bildeoptimalisering skal forsøke å slette eller omskrive. Håndter
alle eksisterende bildereferanseveier konsekvent. Bruk eksisterende
rendering og persisteringsmodell der det er mulig, men velg endelig
referanseformat først etter avklaringen. Oppdater § 26, § 33.1 og relevante
agentkontrakter ved implementering.

Vurder en enkel «Kontroller eksterne medier»-handling for hele dekket
før et foredrag. Den skal skille bekreftet tilgjengelighet, bekreftet
feil og ukjent/ikke kontrollerbar status; ikke love en sikker
tilgjengelighetskontroll for leverandører som ikke tilbyr det.

Hver produksjonsetappe skal inkludere nødvendige endringer i REST/MCP
for de funksjonene som introduseres, og rapportere om den installerte
Slaids Dev MCP-pluginen må oppdateres. Personlig Google Drive-integrasjon
med Google Picker og begrenset filtilgang kan vurderes senere som en
egen oppgave.

#### Etappe 3 – Drive-video (bygget)

Bygget etter anbefalingen i `docs/GOOGLE_DRIVE_VIDEO.md`, justert etter
Peders manuelle kontroll:

- **Lenker og lagring:** Google Drive er tredje videoleverandør
  (`src/domain/googleDrive.ts`). Det som lagres, er fil-id og eventuell
  `resourcekey`; adressene bygges fra referansen. Skjemaversjon v22 (bare
  versjonsnummeret, som v20 og v21).
- **Bare støttede valg:** Drive har ikke noe spiller-API. Start, slutt,
  automatisk start og lyd av avvises for Drive overalt – dialog, import,
  delte dekk og REST/MCP – og dialogen skjuler dem med en forklaring. Et
  bytte fra en YouTube- eller Vimeo-video til Drive setter valgene til
  standard.
- **Avspilling:** Drives egen spiller (`/preview`) i en ramme rett i Slaids
  (`DriveVideoFrame.tsx`), med `sandbox="allow-scripts allow-same-origin"`,
  `allow="fullscreen"` og uten avsender. Ikke gjennom avspillingsverten.
- **Bare på større skjermer:** på telefon (berøring og en skjerm med korteste
  side under 600 CSS-piksler) tilbys bare «Åpne i Google Drive», med en
  forklaring (`ui/video/videoPlayers.ts`). Minste flate for Drives spiller er
  320 × 300 CSS-piksler pluss Slaids' linje under den; ellers «Spill av
  større» eller bare «Åpne i Google Drive».
- **Samtykke og livssyklus:** egen tillatelse for «Google Drive» per seer,
  som for YouTube og Vimeo. Rammen fjernes når sliden forlates, når en stor
  visning åpnes og når fanen skjules (Slaids kan ikke pause Drive).
- **REST/MCP:** de samme tre videoverktøyene; beskrivelsene nevner Drives
  lenkeformer og at valgene ikke støttes. Slaids Dev-appen i ChatGPT bør få
  verktøylisten oppfrisket etter utrulling (README).
- **Reservevei:** Slaids får ingen feilmelding fra Drive. Derfor står
  «Lukk spilleren» og «Åpne i Google Drive» i en egen linje under spilleren
  (aldri oppå den); linjens høyde regnes med i minste flate (320 × 340).
- **Delingsadvarsel:** dialogen sier for alle Drive-lenker, med eller uten
  nøkkel, at lenken gir tilgang til filen og følger med presentasjonen, og at
  Slaids ikke endrer delingen i Google Drive.
- **Akseptanseporten:** ikke oppfylt i sin helhet; avviket og begrunnelsen
  står i `docs/GOOGLE_DRIVE_VIDEO.md`, «Akseptanseporten for etappe 3». Ekte
  avspilling i appen er prøvd i Chromium fra skymiljøet; Peder prøver den
  beskyttede forhåndsvisningen før sammenslåing.
- **Ikke gjort:** «Kontroller eksterne medier», Safari/iPhone-kontroll og
  kontroll av en ekte `resourcekey`-fil og en stor fil.

---

## 27\. Intern clipboard

Skill mellom:

1. tekst-clipboard inne i RichDoc;
2. Slaids-strukturell clipboard i sonemodus.

I sonemodus kan Ctrl/Cmd+C/X/V kopiere/flytte én `ZoneContent`-enhet.

Internt format må:

- ha en MIME-/formatversjon;
- valideres med Zod;
- ikke tillate korrupte node-ID-referanser;
- generere nye IDs ved kopi når nødvendig;
- bevare asset-referanser.

---

## 28\. Referanser og citations

Referanser identifiseres med stabile interne IDs.

Citation-node lagrer:

```ts
type CitationAttrs = {
  referenceIds: string[]
}
```

Den lagrer **ikke synlige tall**.

En derived pass gjennom presentasjonen bestemmer nummerering etter første forekomst.

Eksempel:

```text
reference A → 1
reference B → 2
reference C → 3
```

Flyttes slides, beregnes mappingen på nytt.

### Komprimering

Sekvenser på minst 3 kan komprimeres:

```text
1, 2, 3, 5, 6, 8, 9, 10
→ 1–3, 5, 6, 8–10
```

To tall på rad beholdes som `5, 6`.

### Forfatter og år

Hver presentasjon velger selv mellom nummerert visning og «Forfatter, år», i
presentasjonens referansevindu (`DeckSource.citationStyle`, påkrevd fra
schemaVersion 30). Brukerinnstillingen «Referanser» bestemmer bare hva en ny
presentasjon starter med, og endrer ingen presentasjon som finnes. Det samme
valget gjelder i editoren, i presentasjonsmodus, i PDF-eksport og for publikum
som åpner en delt lenke: delingssnapshotet skriver alltid valget ut. Valget
endrer visningen og innholdsmålingen. Presentasjonen lagrer fortsatt
referanse-ID-er. Kan standardvalget ikke hentes når en presentasjon lages,
lages den ikke; brukeren får en feilmelding og kan prøve igjen.

**Overgangen fra valg per bruker.** Før v30 hørte stilen til brukeren, og et
dokument fra den tiden har ikke feltet. Hver presentasjon og deling skal
beholde stilen den viste, og et senere skifte av standardvalget skal ikke endre
noen av dem (`src/domain/citationStyle.ts`):

- **Supabase:** migrasjonen `20261204200000_slaids_citation_style_per_deck`
  skriver eierens valg inn i alle dokumenter og delte øyeblikksbilder (også i
  papirkurven og i delte mapper) og står over et dokument som har eget valg.
  Den kan kjøres flere ganger. Et endret dokument får nytt versjonsnummer, så en
  åpen editor får en konflikt i stedet for å skrive over; «sist endret» står.
  Triggeren `slaids_presentations_citation_style` setter feltet inn igjen når en
  eldre app lagrer uten det, gir en ny rad uten feltet eierens standardvalg, og
  gir et øyeblikksbilde uten feltet dokumentets stil. Ingen privat tekst
  publiseres: bare et øyeblikksbilde som finnes, får feltet.
- **Eldre app:** v30-dokumenter avvises av en Slaids fra før (nyere format), i
  stedet for å bli lest, miste feltet og lagret uten det.
- **Lese et dokument uten feltet:** appen bruker eierens valg
  (`legacyCitationStyle`), så appen kan publiseres før eller etter migrasjonen.
- **Lokal modus (Dexie):** databaseversjon 5 skriver den lokale innstillingen
  inn i hver lagret presentasjon før noe leses.
- **Sikkerhetskopi fra før:** importeres med valget til den som importerer.
- **Delingsfunksjonen** (`slaids-share`) bruker snapshotets valg og faller
  tilbake til eierens innstilling bare for et snapshot uten feltet.

Utrulling, i denne rekkefølgen, og den er et krav: (1) databasemigrasjonen,
(2) ny `slaids-share`, (3) appen. `main` publiseres automatisk av Vercel når
PR-en flettes, så (1) og (2) gjøres og kontrolleres **før** fletting. Begge
virker med appen fra før: triggeren legger bare til feltet, og den nye
delingsfunksjonen gir samme stil som den gamle for alle snapshot som finnes.
Omvendt rekkefølge er ikke trygg. Får den nye appen gå før migrasjonen, kan en
bruker endre «Referanser» mens gamle dokumenter mangler feltet, og de leses (og
fryses senere) med den nye verdien. Går den gamle delingsfunksjonen etter den nye
appen, overstyrer den presentasjonens eget valg med brukerens standardvalg.
Produksjonsdata endres bare med eierens godkjenning.

Skriving, inspeksjon, validering og forhåndsvisning i agentinngangen bruker
presentasjonens valg, også når referansesidene avledes. Agenten bytter med
`set_citation_style`, og `create_presentation` bruker brukerens standardvalg når
agenten ikke velger selv. En persons bytte og manuelle rettelse av forfatter
eller år går gjennom `HUMAN_EDIT` og kan føre til forminsket visning. Agentens
bytte og rettelser må bestå fit-kontrollen.

I forfatter–år-visningen brukes første forfatter og «et al.» ved flere.
Kilder som ellers ville fått samme henvisning får en bokstav etter året.
Referanseslidene bruker de samme etikettene og sorteres alfabetisk etter dem.
Manglende forfatter erstattes av tittelen hvis den finnes. Mangler året, er
forfatteren hele henvisningen (for eksempel «Hansen»); like henvisninger uten
år skilles med en bokstav etter navnet («Hansen a», «Hansen b»).

### Referanseslides

Referanseslides skal være **derived**, ikke manuelt lagret som vanlige slides.

Hvis referanselisten ikke får plass ved definert minimumsfont:

- generer flere referenceslides;
- ikke krymp teksten vilkårlig.

### Oppslag med DOI eller PubMed-ID

Innliming av en DOI eller PubMed-ID i oppslagsfeltet i referansedialogen henter
tittel, forfattere, år og lenke som et redigerbart utkast. Oppslaget bruker
Crossref og DataCite for DOI, og Europe PMC for PubMed-ID. Oppslagstjenesten får
identifikatoren uten resten av referanseutkastet. Feltene kan også fylles ut manuelt.
Referansen opprettes først når brukeren lagrer utkastet.

Et PubMed-oppslag lagrer artikkelens DOI-lenke når Europe PMC kjenner DOI-en, og
ellers lenken til PubMed-posten.

### DOI- og PubMed-lenker i teksten

En DOI-lenke (`doi.org/…`) eller PubMed-lenke (`pubmed.ncbi.nlm.nih.gov/…`,
`ncbi.nlm.nih.gov/pubmed/…`), med eller uten `https://`, som limes inn i et felt
som kan sitere, eller skrives og avsluttes med mellomrom eller linjeskift, blir
straks en citation. Løse identifikatorer i teksten blir stående som tekst.

- Referansen opprettes med lenken alene, og citation-nummeret settes inn der
  lenken stod, festet til ordet foran. Tegnsetting etter lenken blir stående.
  Flere lenker limt inn samtidig, skilt med mellomrom, komma eller semikolon,
  blir én citation.
- En lenke til en referanse som finnes fra før, gjenbruker den. Viser oppslaget
  at verket allerede er en referanse (en PubMed-lenke til en artikkel som ligger
  inne med DOI-lenken), slås de to sammen, så samme kilde aldri får to numre.
- Referansen og citation-nummeret er ett angresteg.
- Tittel, forfattere og år hentes i bakgrunnen med samme oppslag som dialogen.
  Skrivingen venter aldri. Mens oppslaget pågår, viser citation-nummeret en
  indikator i editoren; indikatoren tar ikke plass i teksten.
- Svaret fylles inn uten eget angresteg, også i angrehistorikken, og bare så
  lenge referansen er urørt. Finnes ingenting, eller feiler oppslaget, beholdes
  referansen med lenken, og brukeren får et varsel.

---

## 29\. Layout templates

Templates inneholder kun layoutstruktur, aldri slideinnhold.

Krav:

- lagre gjeldende layout som template;
- templates finnes på tvers av presentasjoner;
- opprett slide fra template;
- delete;
- edit via egen layout-only editor/modal;
- ingen RichDoc/assets i template.

Templates persisteres separat fra presentasjoner.

---

## 30\. Ideas

Idévinduet **er** mdeditz' idévindu. Det ble først portert konseptuelt, med egen
modell, farger og dnd-kit; det er nå en tro port av atferden i `peohol/mdeditz`
(`public/js/ideas.js`). Dette er en bevisst reversering: panelet finnes for det
man kommer på mens man jobber, og der er det gesten som avgjør om notatet blir
skrevet ned eller ikke.

Modellen:

- **én ordnet liste**, ett nivå dypt. En kategori er en rad ved siden av de løse
  idéene og holder idéer, aldri andre kategorier. At kategorien ligger *i* lista
  er hele poenget: en løs idé kan stå mellom to kategorier, ikke bare over dem;
- en idé er én linje, klippet på `MAX_IDEA_LENGTH`; lista tar `MAX_IDEAS` rader,
  kategorier medregnet;
- en kategori er en overskrift, ikke en beholder som eier det den står over:
  sletter man den, blir idéene liggende der overskriften stod;
- alt som kommer utenfra repareres ned til ettnivåsregelen i stedet for å
  avvises, så en liste som er blitt til noe annet ikke tar vinduet med seg;
- innholdsdata eies av presentasjonen; vindusgeometri/posisjon er lokal UI-state.

Atferden:

- **inline redigering**: klikk på teksten åpner et felt som vokser med den.
  Enter lagrer, Escape avbryter, klikk et annet sted lagrer. Tom tekst er ingen
  endring;
- **dra og slipp er håndskrevet, ikke dnd-kit**: trykk-og-hold på berøring, noen
  piksler med knappen nede på mus, placeholder som viser gapet, løftet kort som
  følger pekeren fritt (og derfor `position: fixed`), kantrulling og Escape som
  avbryter. Et fullført drag svelger klikket som ellers ville åpnet redigereren;
- **tastatur**: `Alt` + pil opp/ned flytter raden i beholderen sin, `Alt` +
  høyre/venstre tar en idé inn i og ut av kategorien over den;
- **vinduet** flyttes i overskriften og strekkes i åtte håndtak, holder seg
  innenfor `.editor__body` og skiller mellom ønsket og mulig størrelse, slik at
  en midlertidig klemt flate ikke overskriver valget.

Fargekoding er beholdt, og er det ene stedet Slaids går ut over mdeditz. Farge
gir mening her fordi lista skal leses på skrå mens man bygger, og den må da
koste ingenting i draget. Derfor:

- fargen ligger på **kategorien**, aldri på idéene. En idé hører til en liste,
  og lista eier fargen; å farge om en liste er én skriving som ikke rører et
  eneste notat;
- den arves ned som en CSS-variabel på kategoriraden. Idéene får den uten å
  bære den, og et løftet kort beholder den i lufta – `position: fixed` flytter
  hvor en rad **tegnes**, aldri hvor den står i treet;
- den males med `::before`, ikke med `background`, `border-color` eller
  `box-shadow`. Dra-tilstandene setter nettopp de tre på kortet, og en farge
  båret av noen av dem ville blitt visket ut i det man tok kortet opp – altså
  akkurat når det betyr noe å se hvor det kom fra;
- fargebrikka i overskriften er både fargen og måten å endre den på, og står i
  dra-sonens unntaksliste, slik at et trykk på den åpner paletten i stedet for
  å løfte kategorien.

Nye kategorier får den første fargen ingen andre bruker, i en rekkefølge som går
rundt fargesirkelen i sprang – ellers ville de tre første lista blitt rød,
oransje og gul: forskjellige, men ikke til å skille.

Avkryssing (`done`) er borte, som i mdeditz. En idé er et notat som står der til
det er brukt, og da slettes det.

Arkitekturen er fortsatt Slaids': modellen er rene funksjoner i
`src/domain/ideas.ts`, endringene går gjennom typed kommandoer i
`src/domain/commands/ideas.ts`, og `schemaVersion` 7 folder det gamle paret
`ideas`/`ideaCategories` sammen til den ene lista – med fargene i behold.

---

## 31\. Tabeller

Tabeller bør bygges som en kontrollert Tiptap-extension senere i første store PR dersom kapasitet.

Krav:

- ikke fri HTML;
- kontrollert theme/styling;
- tabellen må respektere `canFit()`;
- paste av tabeller normaliseres til native struktur.

---

## 32\. Mapper

Presentation folders er nyttig, men ikke en tidlig blokkering.

Kan implementeres etter:

- editor;
- persistence;
- references/templates/Ideas hvis kapasitet.

Hold foldermodellen enkel og uavhengig av layoutdomenet.

---

## 33\. Backup/import før Supabase

Lokal nettleserlagring kan gå tapt.

Implementer derfor relativt tidlig et lokalt `.slaids`-format.

Forslag:

- zip/container eller JSON + assets;
- manifest med formatversjon;
- presentation data;
- nødvendige assets;
- Zod-validering ved import;
- migrer ved behov.

Forsøk også:

```ts
navigator.storage.persist()
```

når dette er hensiktsmessig, men backup må fortsatt eksistere.

### 33.1 PDF-eksport

«Eksporter til PDF» ligger i presentasjonskortets «Flere handlinger»-meny.
Eksporten laster ned hele presentasjonen som én PDF, med én 16:9-side per
slide og genererte referansesider i dekkets rekkefølge. Den følger brukerens
henvisningsformat og valg for fremdriftslinjen. Miniapper vises som forsider
og kjøres aldri. En delingslenke publiseres ikke som del av eksporten.

PDF-en lages i nettleseren gjennom samme `DeckPageView`, tema, geometri og
innholdstilpasning som den vanlige visningen. Bildefiler leses gjennom
`SlaidsRepository`, og webfonter bygges inn før hver side rasteriseres. Ingen
eksportdata sendes til en egen PDF-tjeneste. Én side tegnes om gangen;
fremdriften vises, og manglende filer eller webfonter gir en synlig feil.
PDF-sidene er bilder, så teksten kan ikke markeres eller søkes i. Den
redigerbare sikkerhetskopien beholder det eksisterende `.slaids`-formatet.

Denne eksporten er fortsatt standard og reserve. § 33.2 beskriver en
prøveversjon med søkbar tekst.

### 33.2 PDF med søkbar tekst fra serveren (prøveversjon, etappe 1)

Mål: en PDF der tekst er tekst (kan markeres, kopieres og søkes i), fonter er
bygget inn, og vektorgrafikk forblir vektorer, uten en egen renderer. Etappe 1
skal avgjøre om løsningen er god nok til å erstatte rastereksporten, ikke innføre
den. Status, testresultater, avvik og ressursbehov står i `docs/PDF_EXPORT.md`.

Normative regler:

- PDF-en lages av den samme kjeden som agentens rendrede preview (§ 44, fase 5):
  `DeckPageView` under appens egne stilark, de samme webfontene, de samme
  filene og den samme innholdstilpasningen i Chromium, men skrevet ut med
  Chromiums egen PDF-utskrift i stedet for et skjermbilde. Hele dekket er ett
  dokument med én `section` per side i `deckPages`-rekkefølge
  (`src/render/document.tsx`, `deckDocument`). Ingen endring i
  presentasjonsrenderingen skal trenge en endring i PDF-veien.
- Sidene skrives ut med skjermens CSS (`emulateMediaType('screen')`), med
  bakgrunner og nøyaktige farger, i slidens mål uten marger eller skalering:
  1600 × 900 CSS-piksler er 1200 × 675 punkter. Chromiums avrunding av
  papirstørrelsen rettes i etterkant ved å sette `MediaBox` (`pdfPageBox.ts`);
  ingenting tegnes om.
- Webfonter hentes som statiske instanser, så Chromium bygger dem inn som
  ordinære fonter med `ToUnicode`-tabell. Variable fonter ville blitt Type 3.
- Fonter, bilder og innholdstilpasning er ferdige før utskriften, som i
  previewet. `backdrop-filter`, som Chromium ikke kan skrive til PDF, tegnes inn
  som et bilde bak elementet; teksten forblir tekst.
- Rasterbilder tegnes i høyst to enhetspiksler per CSS-piksel av den største
  størrelsen de vises i. Opake bilder som allerede var tapskomprimert (WEBP,
  AVIF, JPEG), lagres som JPEG; PNG og GIF forblir tapsfrie (`pdfImages.ts`).
- Serveradressen er `POST /api/agent/v1/export/pdf` med `{ presentationId }`
  (`src/server/export/pdf.ts`). Den tar bare imot den vanlige innloggingen i
  appen (som administrasjonen), krever en aktiv Slaids-bruker og leser bare
  kallerens egne presentasjoner. Den er ikke en agentoperasjon og finnes ikke i
  MCP. Svaret strømmes (Vercels grense på 4,5 MB gjelder bufrede svar), og bare
  én eksport tegnes og sendes om gangen per serverinstans (`PDF_BUSY` med
  `Retry-After` ellers). Plassen holdes så lenge arbeidet faktisk pågår, og
  ingen klokke frigjør den mens det skjer: tegningen avbrytes ved en frist
  eller når mottakeren går, og plassen gis fra seg når fanen er lukket. En
  ferdig PDF holdes til den er sendt, avbrutt eller har stått ulest en fast tid.
- PDF-er og agentenes forhåndsvisninger deler nettleser, men gjør aldri tungt
  arbeid samtidig (`src/render/gate.ts`): en PDF arbeider alene, previews side
  om side opp til en grense. Plassen tas før filer hentes og dokumentet bygges,
  køen går i rekkefølge og er kort, og den som ikke får plass i tide, får
  «prøv igjen» før noe tungt er gjort.
- Hver eksport har et ressursbudsjett (`SERVER_PDF_LIMITS`): sider,
  bildeareal og filstørrelse sjekkes mot dekkets egne filoppføringer før noe
  hentes, filstørrelsen igjen mens filene leses, bildearealet fra hver fil selv
  før nettleseren får den (også rasterbilder innebygd i SVG), dokumentets
  størrelse før nettleseren får det, og
  bildearealet en gang til slik bildene ble dekodet. Filene bakes ikke inn i
  dokumentet: hver fil får én kort adresse og sendes nettleseren én gang, så
  dokumentet er markupet pluss hver fil én gang, uansett hvor ofte den vises.
  Over en grense gir `PDF_TOO_LARGE`, uansett sidetall. Grensene er satt fra
  målt minne og skal justeres etter måling på Vercel.
- Ingen PDF med hull: et bilde som mangler, ikke kan dekodes eller er tomt, gir
  `PDF_ASSET_MISSING`, kontrollert i nettleseren før og etter at bildene
  krympes. Forhåndsvisningen beholder sin tolerante oppførsel.
- I appen finnes valget «Eksporter til PDF med søkbar tekst (prøve)» bare med
  Supabase-lagring. Svikter serveren av hvilken som helst grunn, lages vanlig
  PDF i nettleseren i stedet, og brukeren får vite hvorfor. Rastereksporten er
  standard til en senere etappe har bestemt noe annet.
- Utseendet kontrolleres mot skjermbilder av den vanlige renderingen
  (`src/render/pdfParity.test.ts`): PDF-sidene rasteriseres bare i testen, og
  forskjeller som er kantutjevning skilles fra forskjeller i geometri,
  linjebryting, tekststørrelse, plassering og farge. Strukturen (tekst, fonter,
  vektorer, bilder, sidemål) kontrolleres i samme test.

Ikke i etappe 1: å gjøre den nye eksporten til standard, eksport av
presentasjoner i delte mapper som eies av andre (de får vanlig PDF), og lokal
lagring uten server.

---

## 34\. Domain commands

All strukturendring skal gå gjennom eksplisitte domenekommandoer.

Eksempler:

```ts
splitLeaf(...)
updateSplit(...)
deleteLayoutNode(...)
clearLayoutNode(...)
setZoneContent(...)
moveZoneContentToSandbox(...)
placeSandboxItem(...)
insertCitation(...)
```

UI skal ikke gjøre direkte dyp mutasjon.

Kommandoer validerer state og returnerer typed errors, f.eks.:

```text
NODE_NOT_LEAF
NODE_NOT_SPLIT
INVALID_WEIGHTS
ZONE_TOO_SMALL
CONTENT_DOES_NOT_FIT
TARGET_OCCUPIED
ROOT_CANNOT_BE_DELETED
INVALID_CONTENT
```

Dette er fundamentet for senere agent-API.

---

## 35\. Undo/redo

Undo/redo er svært nyttig i en editor og bør innføres tidlig nok til at destruktive operasjoner ikke blir frustrerende.

Anbefaling:

- command-/transaction-orientert historikk;
- gruppér teksttyping på en fornuftig måte;
- strukturelle operasjoner som split/delete/move skal være atomiske undo-trinn;
- persistence lagrer aktuell state, ikke hele undo-historikken;
- et angre- eller gjør om-steg som endrer en annen slide enn den som vises, navigerer først dit og gjør endringen `HISTORY_REVEAL_DELAY_MS` (300 ms) senere, så brukeren ser hva som skjer. Hvilken slide steget gjelder, avledes av dokumentet før og etter (`src/domain/slideChanges.ts`), ikke av kommandoen. Nye trykk i ventetiden køes i rekkefølge, og en ny redigering i ventetiden venter til køen er gjort.

Hvis full undo/redo blir for stort i første pass, skal modell- og kommandolaget i det minste ikke gjøre senere implementasjon vanskelig.

---

## 36\. Golden-path slide

Denne sliden er hovedtesten for produktets kjerne:

```text
┌──────────────────────── title ────────────────────────┐
│                                                       │
└───────────────────────────────────────────────────────┘
                         G
┌───────────────────┐ G ┌──────────────────────────────┐
│                   │   │            SVG               │
│   titled card     │   │                              │
│                   │   └──────────────────────────────┘
│ heading/body      │                  G
│ ─────────────     │   ┌──────────────────────────────┐
│ heading/body      │   │       untitled card          │
│                   │   │       description            │
└───────────────────┘   └──────────────────────────────┘
        2                         3
```

Struktur:

- title;
- main x-split `2:3`;
- høyre leaf y-split `1:2`;
- venstre titled card;
- to subfields i venstre body;
- fritekst i transparent top-right container;
- untitled bottom-right card.

Automatiserte geometriasserts:

```text
slide edge → content              == G
title → main                      == G
left → right                      == G
top-right → bottom-right          == G
```

I tillegg:

- nesting introduserer aldri ekstra gap;
- ingen leaf går utenfor slide;
- ingen ferdig content overflow-er.

Dette skal være både unit-/geometry-testet og, når funksjonene finnes, en Playwright golden path.

---

## 37\. Første operative vertikale slice – obligatorisk minimum

Claude Code skal først få dette helt operativt:

1. React + TypeScript strict + Vite.
2. Scripts for dev/build/typecheck/lint/test.
3. Zod schema v1 og migrationsramme.
4. Domainmodell.
5. Pure geometry engine.
6. Omfattende geometry unit tests.
7. Dexie/IndexedDB repository.
8. Autosave og save-status.
9. Presentation library/startside.
10. New-presentation modal.
11. Editor shell.
12. 1600×900 stage med uniform scaling.
13. Slide create/delete/duplicate/reorder.
14. Title/no-title.
15. Sonemodus.
16. Geometry-basert hover/hit-testing.
17. Hierarkinavigering med keyboard.
18. Split leaf 2–10.
19. Ratio inputs.
20. Live preview.
21. Minimumsstørrelsesvalidering.
22. Redigering av eksisterende split.
23. Delete/clear.
24. Tree normalization.
25. Container.
26. Untitled card.
27. Titled card.
28. Grunnleggende Tiptap RichDoc.
29. Body-subfields.
30. Reload persistence.
31. Presentasjonsmodus.
32. Representative Playwright E2E-tester.
33. Golden-path geometri for funksjonene som er tilgjengelige.

Dette er minimumsgrensen for at appen kan kalles «operativ».

---

## 38\. Ikke stopp ved minimum – prioritert fortsettelsesbacklog

Når minimum er nådd, fortsett i denne rekkefølgen:

1. strict content fit / overflow engine;
2. Sandbox;
3. DnD og fit-aware targets;
4. raster/SVG assets;
5. structural clipboard + ekstern plain/native paste;
6. references/citations + derived reference slides;
7. layout templates;
8. Ideas;
9. tables;
10. folders;
11. lokal `.slaids` backup/import;
12. font-polish;
13. direct ratio drag handles;
14. undo/redo dersom ikke allerede implementert;
15. mer E2E/geometri/visuell regresjon;
16. generell UX-polish.

Punktene over står. Etter dem – og etter Supabase (§ 43) – er deling bygget som
en komplett vertikal skive: domene, migrasjon, repository, Edge Function, rute,
renderer og UI (§ 43.5).

«Simple shapes» stod på denne listen og er tatt ut igjen etter fysisk
testing: en figur er ikke det denne editoren er til for – et bilde settes
inn som et bilde – og verktøyet kostet mer i modell, migrasjon og UI enn det
ga. Skulle det komme tilbake, kommer det som en asset-type, ikke som en egen
payload og en egen inline-node.

Agenten skal bare stoppe når:

- denne listen er reelt fullført; eller
- videre arbeid er blokkert av eksterne credentials/tjenester; eller
- det kreves en reell produktbeslutning planen ikke avgjør; eller
- videre endringer i samme PR objektivt vil øke risikoen mer enn verdien.

«Kan gjøres senere» er ikke en gyldig stopgrunn for arbeid som fortsatt er konkret gjennomførbart innen backlogen.

---

## 39\. Self-verification

En UI-feature er ikke ferdig bare fordi JSX/CSS ser plausibel ut. Agenten
prøver selv de berørte brukerflytene i nettleseren, i aktuelle skjermstørrelser,
og sjekker at det som vises stemmer med faktisk resultat – også etter omlasting
og i destruktive flyter når de berøres. Omfanget følger risikoen, som beskrevet
i `AGENTS.md` («Verifikasjon»).

---

## 40\. Tester

### Unit

Minst:

- splitgeometri;
- nested splitgeometri;
- weights;
- floating-point edge cases;
- min size;
- tree normalization;
- delete/collapse;
- domain command errors;
- schema validation;
- migrations;
- sanitert delingssnapshot: bare publiserbart innhold, ingen private arbeidsdata,
  bare nødvendige asset-metadata;
- sidemodellen: QR-siden kommer etter referansesidene og bare når deling er
  aktiv, og er avledet/skrivebeskyttet;
- delings-repositoryet: lese status, aktivere med nytt token, deaktivere med
  nullet snapshot og rotert token, reaktivere med et annet token, at lagring av
  en delt presentasjon oppdaterer snapshotet, at en ren delingsendring ikke rører
  dokumentversjonen, og at en Supabase-feil bobler opp i stedet for å bli en
  lokal antakelse;
- reglene i den offentlige lesefunksjonen: gyldig token og publisert fil gir
  tilgang, ugyldig token, deaktivert deling og en fil utenfor snapshotet gir det
  ikke;
- SVG-sanitiseringen: gyldig markup overlever reserialisering, skript,
  hendelsesattributter, eksterne referanser, CSS-escapes, CSS-funksjoner som
  henter noe, og egne entiteter avvises, ukjente elementer og attributter
  fjernes og rapporteres;
- bildevalidering: hvert støttet format som en ekte, dekodbar fil med riktig
  størrelse, og avvist når den samme filen er avkortet eller endret – med ekte
  bildefiler som testdata, ikke håndlagde filhoder;
- Agent Core: se testlisten i §44. Asset-kontraktene kjøres mot et ekte
  repository, ikke en stubb – kontrakten er at filen faktisk er lagret og at
  dokumentet peker på den;
- interaktive slider: døren for filen, kommandoene, rammedokumentet som data,
  forsiden uten aktivering, flaten og spilleren med – se «Tester» i § 8.7.

### E2E

Minst:

- opprett presentasjon;
- opprett slide;
- title toggle;
- split;
- nested split;
- rediger ratio;
- legg inn kort;
- skriv tekst;
- slide navigation;
- reload persistence;
- presentasjonsmodus;
- `/s/<token>` går utenom `AuthGate`, mens arbeidsområdet fortsatt er portet;
- delt visning uten editor-UI;
- `Del`-bryterens tilstander, kopiering av lenken, og at den avledede QR-siden
  kommer og går sammen med delingen;
- interaktiv slide: hele løpet fra fil til kjørende app og tilbake, og
  isolasjonen målt utenfra med en fiendtlig app (§ 8.7).

Listen over er også PR-kontrollen i GitHub Actions (tag `@pr`); hele suiten
kjøres hver natt. Se `docs/E2E_CI.md`.

### Visuell regresjon

Bruk Playwright screenshots selektivt for representative states. Hold baselines i konsistent miljø.

---

## 41\. Før PR

Hvilke kontroller som kjøres før en PR leveres og slås sammen, avgjøres av
risikoen og står i `AGENTS.md` («Verifikasjon»), `REVIEW.md` og
`docs/E2E_CI.md`. Ingen fast sjekkliste gjelder for hver PR. Oppdater README
når endringen gjør den utdatert.

---

## 42\. Agentinstrukser

De varige agentinstruksene står i `AGENTS.md`, som Claude Code leser
automatisk. Repoet har ingen `CLAUDE.md`. Hvordan filen holdes kort og
oppdatert, står i filen selv.

---

## 43\. Supabase

Supabase er primær persistens i konfigurert produksjon. Byttet skjedde bak
repository-abstraksjonen, uten endringer i domenemodellen:

```text
UI/domain
   ↓
SlaidsRepository
   ├─ Dexie      (lokal/test – ingen Supabase-konfigurasjon)
   └─ Supabase   (produksjon – konfigurert og innlogget)
```

Slaids har **flere selvstendige brukere**, hver med sitt eget private bibliotek.
Det er flerbrukerstøtte, ikke samarbeid: ingen delte arbeidsområder, ingen
samtidig redigering av den samme presentasjonen, og ingen delingsrettigheter
utover publisering (§ 43.5). Hvem som er Slaids-bruker, i hvilken rolle og om
kontoen er aktiv, står i Slaids' egen tilgangsliste (§ 43.1).

Supabase-prosjektet deles med mdeditz, som ikke bruker Supabase Auth. Prosjektet
står åpent for registrering, og det endrer ikke Slaids: en Auth-konto alene gir
ingenting her. Slaids håndhever sin egen liste uavhengig av hva andre apper i
prosjektet gjør.

Krav som gjelder:

- bruk Supabase Auth, ikke et hjemmelaget passord- eller kodesystem;
- app-gaten skal bare slippe gjennom aktive brukere i Slaids' tilgangsliste;
- browser-eksponerte tabeller beskyttes med RLS som både håndhever eierskap og
  at kalleren er en aktiv Slaids-bruker;
- service-role/secret keys skal aldri ligge i frontend – bare
  `VITE_SUPABASE_PUBLISHABLE_KEY`;
- assets legges i private Storage buckets med policies som håndhever det samme.

### Datamodell

Tabellene i `public` har alle `owner_id uuid → auth.users`. RLS gir en aktiv
Slaids-bruker tilgang til rader der `owner_id` er brukerens egen UUID, og ingen
andre noe som helst – med ett unntak: en delt temamal kan leses (men ikke endres
eller slettes) av alle aktive brukere:

| Tabell                  | Innhold                                                  |
| ----------------------- | -------------------------------------------------------- |
| `slaids_folders`        | mapper                                                    |
| `slaids_presentations`  | hele `Presentation` som `document jsonb`, pluss `title`, `folder_id`, `slide_count`, `byte_size`, `version` og `deleted_at` (søppelkassen, § 21) |
| `slaids_templates`      | hele `LayoutTemplate` som `template jsonb`                |
| `slaids_assets`         | hele `AssetRef` som `ref jsonb` + `object_path` i Storage  |
| `slaids_user_settings`  | én rad per bruker (`owner_id` er nøkkelen): brukerens egne innstillinger, nå `autocorrect jsonb` (§ «Autoerstatning mens man skriver») og `default_theme_template_id` (§ 15.4) |
| `slaids_theme_templates` | temamaler (§ 15.4): innholdet som `template jsonb`, `visibility` (`private`/`shared`) og `logo_path` i Storage. Den eneste tabellen der andre aktive brukere kan lese rader: de delte malene |
| `slaids_gradients`      | brukerens egne gradienter (§ 14.1, biblioteket): `name` og definisjonen som `gradient jsonb`. Bare eieren; migrasjonen er `20261202120000_slaids_gradients.sql` |
| `slaids_work_positions` | én rad per bruker (`owner_id` er nøkkelen): arbeidsposisjonen (§ 21) – `surface` (`library`/`presentation`), `presentation_id` og `slide_id`. Ingen fremmednøkkel til presentasjonen: en som er borte, gir biblioteket. Migrasjonen er `20261213200000_slaids_work_positions.sql` |

Slides, soner og referanser normaliseres **ikke** ut i egne tabeller. Dokumentet
er domenemodellen Slaids allerede validerer og migrerer; en oppsplitting ville
lagt en andre, svakere kopi av de invariantene i databasen. De indekserbare
kolonnene finnes bare for at biblioteket skal kunne listes uten å laste ned hvert
dokument.

Binærdata ligger i den private bucketen `slaids-assets`, med sti
`<owner_id>/<presentation_id>/<asset_id>`. Storage-policyene krever både at første
ledd er den innloggede brukerens UUID og at brukeren er en aktiv Slaids-bruker.
`slaids_assets.object_path` er bundet til nøyaktig denne stien med en
`check`-constraint, så en filrad aldri kan peke på en annen brukers fil – det
betyr noe fordi serveren og delingsfunksjonen laster ned filer med
service-rollen. Sletting av en presentasjon må også rydde Storage:
DB-metadata følger med via fremmednøkkelen, men Storage-objekter gjør det ikke.

Rekkefølgen er ikke likegyldig. Raden slettes først, filene etterpå. Motsatt vei
ville en feilet radsletting etterlatt en presentasjon som fortsatt vises og
fortsatt åpnes, men med bildene borte for godt. Å miste data noe fortsatt peker
på er verre enn å la ligge data ingenting peker på – og det siste ryddes av
`deleteOrphanAssets()`, som sammenligner presentasjonsmappene i bucketen mot
presentasjonene som finnes.

`owner_id` settes alltid fra den autentiserte sesjonen (eller, i agent-API-et,
fra den autentiserte prinsipalen), aldri fra brukerinput. Fremmednøklene er
sammensatte – `(folder_id, owner_id)` og `(presentation_id, owner_id)` – slik at
eieren følger med referansen: en rad eller referanse kan aldri flyttes til en
annen bruker, og RLS' `with check` stopper en bruker som prøver å skrive en
annen `owner_id` på sin egen rad.

### Samtidighet

`slaids_presentations.version` økes av en trigger ved hver `UPDATE`. Repositoryet
skriver mot den versjonen det leste, slik at en fane med en gammel kopi får en
tydelig konfliktfeil i stedet for å overskrive en nyere versjon i stillhet.

En konflikt gjør aldri at repositoryet glemmer raden. «Vet ingenting om den» betyr
«ny», og en ny presentasjon settes inn – så å glemme den etter et tapt kappløp
ville gjort neste autosave-forsøk til et `INSERT` og gjenopprettet en presentasjon
en annen fane nettopp slettet, med referanser til filer slettingen tok med seg.
Etter at en rad én gang er sett som eksisterende, er det bare en ny lesing av
dokumentet som løser konflikten, og bare en sletting herfra som gjør den ny igjen.

I editoren er en konflikt en egen lagringsstatus («Endret et annet sted»), ikke
en lagringsfeil. Autosave prøver ikke igjen, heller ikke ved nye endringer eller
når fanen skjules, og «Tilbake» slipper ikke ut før brukeren har valgt mellom to
veier, som ingen av dem skriver over den andre versjonen:

- **Behold mine endringer som kopi:** editorens dokument lagres som en ny
  presentasjon med samme duplisering som i biblioteket (filene kopieres), og
  kopien åpnes. Den lagrede versjonen blir stående uendret.
- **Åpne nyeste versjon:** den lagrede versjonen leses og åpnes på samme side
  (når den finnes der), og de ulagrede
  endringene forkastes. Kan den ikke leses (slettet for godt), står valget igjen.
- **Ikke nå:** valget lukkes, så brukeren kan se over og kopiere ut innhold.
  Ingenting lagres i mellomtiden, statusen står som konflikt, og «Tilbake» gir
  valget igjen i stedet for å gå ut.

Autosave skriver i tillegg en **nødkopi** av det ventende snapshotet til
IndexedDB (egen database, aldri `localStorage`) når en endring skal lagres, også
mens et tidligere forsøk pågår. Hver editor har sin egen kopi og holder en Web
Lock mens den lever, så en annen fane med samme presentasjon verken skriver
over, sletter eller tilbyr den. Kopien lagres med revisjonen til det lagrede
dokumentet endringene bygger på, og slettes når lagringen har gått gjennom, når
konflikten er løst, når brukeren selv logger ut (også via «Logg inn som en annen
bruker», som forkaster det ulagrede; kopier som en levende editor i en annen fane
eier, står, fordi den fanen selv lagrer dem eller tilbyr dem på nytt), når en
annen bruker logger inn, og når den er eldre enn 30 dager. Etter utlogging
skriver ingen editor i fanen nye kopier for brukeren før hen logger inn igjen. Nødkopien er ingen
lagringsvei: den leses bare når presentasjonen åpnes, og bare kopier uten en
levende editor regnes med (den nyeste tilbys). Bygger den på den lagrede
versjonen, tilbys den gjenopprettet, og
gjenopprettingen er en vanlig endring som autosave lagrer. Ellers er det en
konflikt, med de samme to valgene som over.

Endringene glemmes først når det valgte steget har lyktes. Varsel om en nyere
versjon før editoren selv prøver å lagre, hører til del B i
`docs/NEXT_MULTI_DEVICE_REALTIME.md` og skal bygge på den samme konfliktvisningen.

### Migrasjoner

SQL-en for skjemaet ligger i `supabase/migrations/`, slik at en tom Supabase kan
gjenskape dagens skjema fra bunnen. En anvendt migrasjon skrives aldri om:
endringer kommer som en ny fil.

Prosjektet deles med mdeditz, og det avgjør hvordan migrasjoner deployes.
Supabases egen historikk, `supabase_migrations.schema_migrations`, er
**prosjektglobal**: den inneholder mdeditz' migrasjon også, og den bor i et annet
repo. `supabase db push` leser den som om den var historikken til repoet den
kjøres fra, og stopper derfor herfra med «Remote migration versions not found in
local migrations directory» – med to forslag som begge er feil for dette
oppsettet: `migration repair` skriver om en annen apps historikk, og `db pull`
drar en annen apps skjema inn i Slaids. Ingen flagg avgrenser `db push` til én
app.

Slaids fører derfor sin egen historikk, i sin egen tabell,
`public.slaids_migrations`, og `scripts/deploy-migrations.sh` er hele
mekanismen: hver ukjørte migrasjon, i filnavnrekkefølge, hver i én transaksjon
sammen med sin egen historikkrad. Den prosjektglobale tabellen leses aldri og
skrives aldri, og en migrasjon som nevner den avvises før noe kjøres.

`--dry-run` er read-only i streng forstand: den sender ingen setning som endrer
noe. Historikktabellen bootstrappes først når kjøringen faktisk skal mutere,
rett før den første migrasjonen – ikke mens den svarer på hva som ville skjedd.
Finnes den ikke, regnes Slaids-historikken som tom, og alt gjenstår. En
tørrkjøring som måtte opprette en tabell for å kunne svare, ville ikke vært en
tørrkjøring.

Det er trygt for de andre appene fordi ingenting i Slaids' deploy er globalt:

- historikken Slaids skriver er `slaids_`-prefikset og bare Slaids';
- migrasjonene lager bare `slaids_`-prefiksede objekter;
- Edge Function-deploy rører ingen migrasjonshistorikk – men må kjøres **uten**
  `--prune`, som ville slettet de andre appenes funksjoner.

Migrasjonene skal være idempotente. Det er dét som gjør at en fil kan kjøres på
nytt – i SQL Editor, eller mot en base der Slaids' historikk ikke er komplett –
uten å gjøre skade.

### Verifisert mot ekte backend

Supabase-oppsettet er testet manuelt mot det ekte prosjektet, ikke bare mot
stubber: innlogging, reload/session-persistens, filer, mapper, import/eksport,
sletting, utlogging, samtidighetskonflikt mellom faner og enheter, nettverksbrudd
og en InPrivate-sesjon. Alt fungerte.

Den ene deploy-fella var Vercel-variablene, ikke koden: `VITE_SUPABASE_URL` og
`VITE_SUPABASE_PUBLISHABLE_KEY` må være slått på for **både Production og
Preview**. Er de bare satt for Production, får hver PR-preview ingen av dem – og
det er ikke en feil, det er lokal modus. Previewen kjører da mot en tom
Dexie-base og ser tom ut. Se § 18 for regelen: ingen variabler = bevisst lokal
modus, begge = Supabase-modus, nøyaktig én = hard konfigurasjonsfeil.

## 43.1\. Brukere, roller og innlogging

Slaids har flere brukere, opprettet av en administrator. Det finnes ingen
offentlig registrering og ingen selvbetjent opprettelse av Slaids-kontoer.
Arbeidsplan og kartlegging: `docs/MULTI_USER_PLAN.md`.

### Identitet og tilgangsliste

Supabase Auth er den eneste autentiseringstjenesten og eier identiteten.
Slaids eier **tilgangen**, i tabellen `public.slaids_users`:

| Kolonne      | Betydning                                                     |
| ------------ | ------------------------------------------------------------- |
| `user_id`    | Auth-brukerens stabile UUID – identiteten, aldri e-posten      |
| `role`       | `user` eller `admin`                                          |
| `active`     | `false` = deaktivert; data beholdes, tilgang stenges          |
| `created_at`, `created_by` | når og av hvilken administrator brukeren ble lagt til |

Regler:

1. **Én sannhetskilde.** RLS (`public.slaids_is_active_user()`), app-gaten og
   agent-API-et spør alle den samme tabellen. Rolle og status leses aldri fra
   JWT-claims, `user_metadata` eller noe annet en bruker kan påvirke.
2. **Bare serveren skriver.** `authenticated` kan lese sin egen rad og ingenting
   annet, og kan ikke skrive til tabellen. Endringer går gjennom
   administrasjonsserveren med service-rollen etter at den har kontrollert at
   kalleren er aktiv administrator.
3. **Deaktivering virker umiddelbart.** Fordi hver policy spør tilgangslisten,
   stenges en deaktivert bruker ute på neste databaseforespørsel, også med en
   økt som allerede finnes. Agenttokens og OAuth-tokens avvises på samme måte
   (§ 44). Kontoen og dataene slettes ikke; reaktivering gir alt tilbake.
4. **Det finnes alltid en aktiv administrator.** En trigger i databasen avviser
   enhver endring – rolle, status eller sletting, også via sletting av
   Auth-kontoen – som ville fjerne den siste aktive administratoren
   (`SLAIDS_LAST_ACTIVE_ADMIN`). Regelen ligger i databasen fordi alle veier går
   gjennom den.
5. **Administrator er en administrasjonsrett, ikke en lesetilgang.** En
   administrator ser andres e-post, rolle og status, aldri deres presentasjoner,
   filer eller tokens. RLS skiller ikke på rolle.
6. **Bootstrap.** Den eksisterende kontoen `peder.holman@gmail.com`
   (`dab4f04f-cc4c-46b1-854e-3c8b17341966`) ble første administrator i
   migrasjonen, og bare hvis både UUID og e-post stemte. Eksisterende data
   tilhørte allerede denne UUID-en og ble ikke flyttet.

### Opprette brukere

En administrator oppgir e-post og rolle i Administrasjon → Brukere. Serveren
gjenbruker en eksisterende Auth-konto med samme e-post (også en fra en annen app
i prosjektet – én person, én identitet), og oppretter ellers en ny Auth-bruker
uten passord og uten å sende e-post. Deretter legges brukeren i
`slaids_users`. Det finnes ingen invitasjon: den nye brukeren logger inn med
engangskode, og biblioteket er tomt.

### Innlogging med engangskode

1. Brukeren oppgir e-post.
2. Slaids kaller `signInWithOtp` med `shouldCreateUser: false` – en ukjent
   adresse gir aldri en ny Auth-konto.
3. Supabase sender en sekssifret kode (e-postmalen inneholder `{{ .Token }}`).
4. Brukeren skriver koden; `verifyOtp` gir en økt.
5. App-gaten slipper bare inn en aktiv rad i tilgangslisten. En Auth-konto uten
   rad får «ingen tilgang», en deaktivert får «kontoen er deaktivert» – begge
   med utlogging, ingen av dem med data.

Slaids genererer ingen koder selv og har ingen passorddatabase. Feil kode,
utløpt kode, ny kode, ventetid mellom forespørsler og grensen for
e-postutsending skal gi forståelige meldinger og mulighet for nytt forsøk.

### Vedvarende innlogging

«Hold meg innlogget på denne enheten» velger hvor den ene Supabase-klienten
lagrer økten:

- **valgt** – `localStorage`: økten overlever lukking av nettleseren og fornyes
  med Supabases refresh-token så lenge den brukes, uten forhåndsbestemt
  sluttdato. Den kan likevel utløpe eller tilbakekalles av sikkerhetsgrunner;
  Slaids lover ikke evig innlogging;
- **ikke valgt** – `sessionStorage`: økten gjelder nettleserøkten i denne fanen.

Innlogging tømmer den andre lagringen, og utlogging tømmer begge, så en ny
innlogging aldri arver en tidligere brukers økt. Utlogging gjelder denne
enheten (`scope: 'local'`), ikke brukerens andre enheter. Det finnes én
Supabase-klient i nettleseren, ikke én per lagringsvalg.

Forsvinner økten uten at brukeren logget ut i denne fanen (oppfriskingen
avvises, innloggingen utløper, eller brukeren logger ut i en annen fane), blir
det som er åpent stående: øktstatusen er `expired`, og ny innlogging skjer i en
heldekkende dialog over editoren med adressen låst til samme bruker. Etter ny
innlogging som samme bruker lagres det som ventet, med den vanlige
versjonsvakten. «Logg inn som en annen bruker» er en vanlig utlogging, som
forkaster det ulagrede i fanen, sletter brukerens nødkopier og tømmer alt fra
forrige bruker før noe vises for den neste.

### Administrasjon

Administrasjon → Brukere er bare synlig for administratorer, men synligheten er
ikke sikkerheten: hver administrasjonshandling går til serveren, som

- verifiserer brukerens vanlige innloggingstoken mot Supabase Auth;
- avviser agenttokens og OAuth-delegasjoner (et token med `client_id`) –
  administrasjon er aldri en agentoperasjon eller et MCP-verktøy;
- krever at kalleren er aktiv administrator i `slaids_users`.

En administrator kan se brukere (e-post, rolle, status), legge til en bruker som
`user` eller `admin`, gi og fjerne administratorrollen, og deaktivere og
reaktivere kontoer – men ikke fjerne den siste aktive administratoren.

### Andre apper i prosjektet

Slaids endrer ikke globale Auth-innstillinger uten å dokumentere konsekvensene
for de andre appene, og rører aldri deres tabeller, policyer eller buckets.
E-postmalen, SMTP-oppsettet og kodelengden er prosjektglobale. De ble endret for
Slaids etter at det var kontrollert at ingen annen app i prosjektet bruker
Supabase Auth: e-post sendes via Resend fra `innlogging@slaids.no` (Peders
beslutning 2026-11-09; Supabases innebygde e-post leverer bare til medlemmer av
Supabase-organisasjonen, så en ny Slaids-bruker ville ikke fått koden), og malen
inneholder bare koden – en innloggingslenke ved siden av ville blitt brukt opp
av e-postskannere som åpner lenker, og gjort koden ugyldig. Tar en annen app i
bruk Supabase Auth i dette prosjektet, må malen vurderes på nytt.

### Tester

`supabase/tests/access.test.ts` kjører alle migrasjonene i en ekte Postgres
(PGlite) og prøver hver Slaids-tabell og bucketen som administrator, vanlig
bruker, Auth-konto fra en annen app, deaktivert bruker og `anon`. Den sjekker
også at ingen policy er festet til en fast UUID, at alle krever en aktiv
Slaids-bruker, at siste administrator er beskyttet, at andre appers objekter er
urørt, og at tilbakerullingen i `supabase/rollback/` gjenoppretter de gamle
policyene.

---

## 43.5\. Deling

Deling er **publisering, ikke samarbeid**. Det er skillet hele modellen hviler
på, og det er verdt å si eksplisitt hva det utelukker: ingen invitasjoner, ingen
roller, ingen skrivetilgang for andre, og ingen offentlig katalog. Man må kjenne
den ugjettbare lenken.

Det er også det som holder deling adskilt fra brukerkontoene (§ 43.1): en delt
lenke gir ingen konto, ingen Auth-bruker og ingen tilgang til noe som helst
annet – bare lesetilgang til én publisert kopi. Bare eieren kan endre noe.
Publiseringer fra en deaktivert konto svarer den samme generelle 404-en som en
ukjent lenke så lenge kontoen er deaktivert, og virker igjen ved reaktivering.

### To dokumenter

| Dokument                       | Hvem ser det    | Hva det inneholder                                       |
| ------------------------------ | --------------- | -------------------------------------------------------- |
| `document` (arbeidskopien)     | bare eieren     | hele `Presentation`: sandkasse, idéer, mappe, alle filer  |
| `shared_document` (snapshotet) | alle med lenken | tittel, tema, slides, siterte referanser, viste filer     |

`SharedPresentationSnapshot` bygges i `src/domain/sharing.ts` ved å **liste opp
hva som skal med**, aldri ved å slette felter fra arbeidskopien. Retningen er
poenget: et nytt felt på `Presentation` er privat helt til noen med vilje
publiserer det, i stedet for offentlig til noen husker å fjerne det.

Ut av snapshotet holdes `sandbox`, `ideas`, `folderId`, `owner_id`, editorstate,
maler, ubrukte assets og usiterte referanser. Traverseringen som avgjør hva som
er «i bruk» er den samme som resten av appen bruker – `splitReferences` for
siterte referanser, `slideAssetIds` for viste filer – ikke en andre
implementasjon som kan drive fra den første.

### Delingsstatus er ikke en del av domeneobjektet

Den bor på raden i databasen. Det er dét som gjør at den ikke kan angres med
Ctrl+Z, ikke er med i autosave-payloaden, ikke følger med `.slaids`-eksport eller
-import, og ikke arves av en duplisering. En kopi starter alltid som ikke delt,
og det følger av hvor tilstanden ligger – ikke av en regel noen må huske.

### Kolonner og invariant

`slaids_presentations` har `is_shared`, `share_token` og `shared_document`, med
en CHECK som binder dem sammen:

```text
is_shared = true   →  shared_document finnes
is_shared = false  →  shared_document er null
```

Delt og publisert er samme tilstand. Tilbakekalling er derfor én UPDATE, ikke en
opprydding som kan bli avbrutt halvveis.

`share_token` er en v4 UUID og roteres **både** ved aktivering og ved
deaktivering. En lenke som er trukket tilbake blir aldri gyldig igjen, og en ny
deling er alltid en ny adresse.

### Version-triggeren

`version` økes bare når selve det redigerbare dokumentet endres – `document`,
`title`, `folder_id` eller `slide_count`. En ren endring av delingsmetadata rører
verken `version` eller `updated_at`.

Uten det ville publisering gjort den åpne editorens kjente versjon utdatert, og
neste autosave ville meldt en samtidighetskonflikt for en endring brukeren nettopp
gjorde selv, i samme fane. Den ekte optimistiske låsen står uendret for
dokumentendringer.

### Snapshotet følger lagringen

Når en delt presentasjon lagres, skrives den private kopien og den saniterte
kopien i **samme** UPDATE. En vellykket lagring kan derfor ikke etterlate
publikum på en eldre versjon enn eieren nettopp skrev, og det finnes ikke noe
sekundært autosave-system som kan komme ut av takt.

Aktivering er et lagringspunkt: ventende autosave flushes først, og hvis den ikke
går igjennom publiseres ingenting. Snapshotet bygges fra det som faktisk ble
lagret, tokenet er nytt, og alt aktiveres i én skriving.

### Offentlig lesetilgang

`anon` har fortsatt **ingen** tilgang til `slaids_presentations`. Den eneste
offentlige inngangen er Edge Function-en `slaids-share`, som kjører med service
role på serversiden og svarer på nøyaktig to spørsmål:

```text
GET .../slaids-share?token=<token>              → det saniterte snapshotet
GET .../slaids-share?token=<token>&asset=<id>   → én fil dekket faktisk viser
```

pluss de tre tilsvarende spørsmålene for en delt mappe (se «Delte mapper»
under).

Det finnes ingen skriveoperasjon, og ingen listeform utover en delt mappes egen
liste, med mappens eksakte token. Ugyldig token, tilbakekalt
deling, slettet presentasjon og en fil som ikke er i snapshotet gir alle den
samme generelle 404-en – ellers ville endepunktet vært en informasjonskanal om
hvilke tokens som er ekte. Det samme gjelder alt en **deaktivert** konto har
publisert (§ 43.1): funksjonen leser eierens rad i `slaids_users` ved hvert
oppslag, og så lenge kontoen ikke er aktiv, svarer lenkene 404. Ingenting
avpubliseres; ved reaktivering virker de samme lenkene igjen. Eierens id leses
bare for å stille det spørsmålet og sendes aldri ut. Svarene har `Cache-Control: no-store` og
`X-Robots-Tag: noindex, nofollow`; en cachet kopi ville overlevd tilbakekallingen
som skulle fjerne den.

Filene forblir private. Bucketen gjøres ikke offentlig, og det lages ingen
offentlig kopi: funksjonen henter fila selv, og bare når nøyaktig det publiserte
snapshotet lister den. Service-role-nøkkelen finnes bare i funksjonens eget miljø
– aldri i Vite, Vercel eller nettleseren.

Reglene som avgjør tilgang ligger i `supabase/functions/slaids-share/access.ts`,
adskilt fra Deno-inngangspunktet, slik at de kan testes som det de er.

### Ruter

```text
/                     → AuthGate → bibliotek/editor        (privat)
/s/<token>            → SharedPresentationView             (offentlig)
/s/f/<token>          → SharedFolderView                   (offentlig)
```

`src/Root.tsx` velger én gang, **over** `AuthGate`. Den delte visningen «hopper
over» derfor ikke porten – den rendres av et tre porten aldri var med i. Ingen
React Router: én grense er ikke nok til å rettferdiggjøre en ruter, men den er
nok til å rettferdiggjøre én ren, testet funksjon (`src/routing.ts`).

Grensen er **stien, ikke tokenet**. Alt under `/s/` blir på den offentlige siden,
også når tokenet er ødelagt: en lenke som ble avkortet i en chat, eller skrevet
av med et tegn for lite, tilhører den som fikk den, og de skal møte «Denne
delingslenken er ikke aktiv» – ikke eierens innloggingsskjerm, som de uansett
ikke kan komme forbi. Et token som umulig kan være riktig besvares lokalt, så en
skrivefeil aldri blir en forespørsel som ser ut som en gjetning på noens lenke.

`vercel.json` gjør to ting for den ruten: en SPA-rewrite, så en direkte
forespørsel til `/s/<token>` ikke gir 404, og `X-Robots-Tag: noindex, nofollow`
pluss `Referrer-Policy: no-referrer` som svarhoder. Hodene er poenget her:
`<meta>`-taggene visningen setter selv virker først etter at JavaScript har
kjørt, mens en crawler kan nøye seg med det første HTML-svaret.

### Sidene i et dekk

```text
authored slides (forsiden først) → avledede referansesider → avledet QR-side
```

De to første er lagret, de to siste ikke. QR-siden er ikke en `Slide` og ligger
aldri i `presentation.slides`; den er et eget medlem av `DeckPage`-unionen i
`src/domain/pages.ts`. Det authored slide-formatet forurenses ikke for å få plass
til den, og ingen kommando kan nå den – derfor kan den verken slettes, flyttes,
dupliseres eller redigeres. Den finnes så lenge delingen er på, og ikke lenger.

QR-siden viser overskriften og koden, ikke adressen som tekst: den er lang,
uleselig på avstand og står uansett i koden. Den er valgfri per presentasjon:
`Presentation.shareQrPage` (fraværende = vis, bare `false` lagres) settes med
`setShareQrPage` fra Presentasjon-menyen («QR-kodeside til slutt ved deling»),
fra QR-sidens egen inspektør og fra agentene (`set_share_qr_page`;
`get_presentation` viser `shareQrPage`). Valget er en vanlig, angrebar
dokumentendring og publiseres med snapshotet, slik at den delte visningen
slutter der forfatteren har valgt.

Forsiden er lagret og redigerbar, men er heller ikke en `Slide`: den er et felt
på presentasjonen og et eget medlem av den samme unionen, alltid først. Se
§8.5. Snapshotet publiserer den – den er en side publikum ser – men fortsatt
ved å liste den opp, ikke ved at noe arves.

I editoren vises den i filmstripen som en avledet, skrivebeskyttet side på samme
måte som referansesidene, med en forklaring om at den styres av `Del`.

### Én renderer

```text
PresentationPlayer          samme geometri, samme sidemodell
├─ PresentView              lokalt, med «Avslutt»
└─ SharedPresentationView   offentlig, uten vei tilbake
```

Den offentlige varianten skiller seg ved hva den *ikke* får: ingen `onExit`, og
ingenting rundt seg. Editorkrom er ikke skjult der – det er aldri importert.

Bilder løses gjennom `AssetSourceProvider`: privat editor og lokal visning bruker
repositoryet, delt visning bruker det offentlige endepunktet. Valget tas av hvor
komponenten er montert, ikke av en gren inne i rendereren, og en delt visning
forsøker derfor aldri den autentiserte veien.

### Delte mapper

En mappe kan deles på samme måte som en presentasjon, ett nivå opp. Det er
fortsatt publisering, ikke samarbeid: lenken gir lesetilgang i
presentasjonsmodus og ingenting annet.

`slaids_folders` har `is_shared` og `share_token`, og tokenet roteres ved både
aktivering og deaktivering, som for en presentasjon. `slaids_presentations` har
i tillegg `is_published`, som **utledes av triggeren** og aldri tas fra en
klient: delt alene, *eller* arkivert i en delt mappe med samme eier. Invarianten
er nå

```text
is_shared = true       →  is_published, og shared_document finnes
is_published = false   →  shared_document er null
```

Det publikum ser er dekkets egen `shared_document`, det samme snapshotet som en
presentasjon delt alene har – én sannhetskilde for hva «publisert» betyr.
Lagring sender snapshotet når raden er publisert (`is_published`, ikke
`is_shared`), og raden har siste ord: en lagring som flytter et dekk inn i en
delt mappe, publiserer det i etterkant, på samme måte som når delingen ble slått
på i en annen fane.

Databasen gjør resten i samme transaksjon som endringen som utløste den. Å slå
av mappen, slette den, flytte et dekk ut av den eller legge det i søppelkassen
tar dekket av lenken med én gang; en mappe-trigger sørger for at en endring på
mappen når dekkene i den. Det eneste databasen ikke kan gjøre alene er å
*aktivere*, fordi et sanitert snapshot bare kan bygges i klienten: mappen slås
på først (tokenet er fortsatt ukjent for alle), hvert dekks kopi skrives mot
versjonen den ble skåret fra, og først når alt er inne gis lenken ut. Feiler noe,
slås mappen av igjen med nytt token.

Å legge et dekk i en delt mappe er å publisere det – også for en agent med
`presentations:write`. Det er mappens deling som er beslutningen, tatt av eieren;
flyttingen er bare arkivering.

Det offentlige endepunktet:

```text
GET .../slaids-share?folder=<token>                               → mappens navn og publiserte dekk
GET .../slaids-share?folder=<token>&presentation=<id>             → ett av dem
GET .../slaids-share?folder=<token>&presentation=<id>&asset=<id>  → én fil det dekket viser
```

Listen bærer mappens navn og, per publisert dekk, id, publisert tittel og antall
slides – ingen eier, ingen datoer, ingen mappe-id, og ingenting om et dekk uten
publisert kopi. En presentasjons-id åpner ingenting alene: den slås bare opp
inne i mappen tokenet peker på. Et dekk åpnet fra en mappe har ingen QR-side;
den hører til et dekk som er delt alene. Navnet leses fra mapperaden ved hvert
oppslag: gir eieren mappen nytt navn, viser lenken det nye navnet med en gang,
og tokenet og delingen er de samme.

`SharedFolderView` viser navnet og ett kort per dekk. Et trykk åpner dekket i
`SharedDeck`, den samme komponenten `/s/<token>` bruker, med `onExit` tilbake
til mappen. Å åpne et dekk er et steg i nettleserhistorikken, så tilbakeknappen
avslutter presentasjonen i stedet for å forlate mappen.

### Sikkerhetsinvariants

1. `anon` får aldri generell `SELECT` på `slaids_presentations` eller
   `slaids_folders`.
2. Et share-token gir eksakt lesetilgang til én presentasjon, eller til de
   publiserte dekkene i én mappe.
3. Det finnes ikke noe API for å liste delte presentasjoner eller delte mapper;
   den eneste listen er én delt mappes egen, med mappens token.
4. Privat `document` returneres aldri til `anon`.
5. `sandbox`, `ideas`, mapper og annet privat finnes ikke i snapshotet. En delt
   mappe publiserer sitt eget navn, og ingenting annet om seg selv.
6. Asset-endepunktet serverer bare filer som er i akkurat det publiserte snapshotet.
7. Deling gir aldri skrivetilgang.
8. En deaktivert eller slettet presentasjon kan ikke leses via et gammelt token,
   og heller ikke en som ligger i søppelkassen – den virker igjen først når den
   gjenopprettes. Det samme gjelder et dekk som er flyttet ut av en delt mappe,
   og alle dekkene i en mappe som er slått av eller slettet.
9. Reaktivering gir nytt token; det gamle forblir dødt.
10. Delingsmetadata utløser aldri en falsk dokumentversjonskonflikt.
11. Import og duplisering arver aldri delingsstatus eller token.
12. Ingen service-role-verdi havner i frontend-bundelen eller i Vercel.

---

## 44\. REST/MCP-agent-API

Slaids skal kunne styres programmatisk av KI-agenter. En agent skal kunne opprette og redigere presentasjoner med de samme mulighetene og de samme begrensningene som en bruker i editoren, uten å simulere museklikk eller kjenne den interne React-staten.

Målet er at en agent blant annet skal kunne:

- opprette en presentasjon;
- bygge slides;
- velge og endre layout;
- fylle soner med passe mengde tekst;
- bruke kort og containere;
- legge inn og sitere referanser;
- legge inn eksisterende bilder;
- lage SVG-figurer direkte;
- inspisere resultatet;
- oppdage overflow og andre ugyldige tilstander;
- korrigere presentasjonen iterativt.

### Arkitektur

Agent-API-et bygges **oppå de samme domenekommandoene som UI-et**:

```text
                    React UI
                       │
                       ▼
                Domain commands
                  ▲         ▲
                  │         │
             Agent Core     │
               ▲    ▲       │
               │    │       │
             REST  MCP      │
               ▲    ▲       │
               │    │       │
             KI-agenter ────┘
```

Mer presist:

```text
KI-agent
   ↓
REST eller MCP
   ↓
Agent Core
   ↓
domain/commands
   ↓
SlaidsRepository
   ↓
Supabase / Storage
```

Transportlagene REST og MCP skal være tynne. De skal ikke inneholde egne regler for layout, innhold eller persistens.

`Agent Core` skal være:

- React-uavhengig;
- transportuavhengig;
- modell-/leverandøruavhengig;
- bygget på `SlaidsRepository`;
- bygget på `src/domain/commands/`;
- testbart uten browser eller nettverk.

OpenAI-, Anthropic- eller andre leverandørspesifikke konsepter skal ikke inn i domenet eller Agent Core.

### Samme invariants som editoren

En agent får aldri en svakere eller alternativ versjon av Slaids' regler.

Dette gjelder blant annet:

- innholdsspesifikk minimumsstørrelse på soner (§7);
- split-invariants;
- layoutnormalisering;
- innhold som må få plass;
- titteltekst som må få plass;
- citation-nummerering og dens effekt på fit;
- asset-invariants;
- referanseintegritet;
- destruktive operasjoner;
- schema-validering;
- optimistisk samtidighet.

Alle mutasjoner skal gå gjennom eksisterende domenekommandoer eller nye domenekommandoer som også kan brukes av UI-et.

Det skal **ikke** finnes en generell operasjon som:

```text
write_arbitrary_json
```

eller tilsvarende.

Agenten skal heller ikke måtte sende eller forstå intern `Presentation`-, `LayoutNode`- eller ProseMirror/Tiptap-JSON for vanlige arbeidsoperasjoner.

### Semantisk Agent Core

Agent Core eksponerer semantiske operasjoner som beskriver **hva agenten ønsker å gjøre**, ikke hvordan den interne datamodellen skal muteres.

Eksempler:

```text
list_presentations
get_presentation
create_presentation
set_presentation_title
set_image_context
plan_deck_images
get_image_brief
move_presentation
duplicate_presentation
delete_presentation

list_folders
create_folder
rename_folder
delete_folder

set_theme
set_theme_logo
list_theme_templates
apply_theme_template

list_gradients
save_gradient
update_gradient
delete_gradient

add_section
set_section
set_section_colors

inspect_slide
add_slide
move_slide
duplicate_slide
delete_slide
set_slide_title
set_slide_has_title

split_zone
adjust_split
reorder_zone
delete_zone

set_zone_text
set_zone_card
adjust_subfields
set_zone_asset
set_image_focus
set_image_caption
set_vertical_alignment

list_sandbox_items
place_sandbox_item
duplicate_sandbox_item
delete_sandbox_item

add_reference
update_reference
delete_reference

upload_asset
create_svg_asset

validate_slide
validate_presentation
```

Dette er en konseptuell liste, ikke et krav om at alle navn må bli nøyaktig slik. Den endelige kontrakten skal være liten, ortogonal og stabil.

Agent Core skal ikke gjenskape handlinger som allerede uttrykkes godt gjennom én eksisterende domenekommando bare for å gjøre API-listen større.

### Agentvennlig tekstformat

Vanlig tekstinnhold skal ikke kreve at agenten konstruerer `RichDoc` manuelt.

Agentkontrakten skal tilby et enkelt format for eksempelvis:

- avsnitt;
- punktlister;
- nummererte lister;
- fet/kursiv der dette støttes;
- citations koblet til reference-ID;
- bilder som står mellom avsnittene, med `assetId` til en fil dekket allerede har.

Agent Core oversetter dette til Slaids' interne rich-text-format.

Intern editorrepresentasjon er en implementasjonsdetalj. En senere endring av rich-text-editor skal så langt mulig ikke være en breaking change i agent-API-et.

### Identifikatorer og inspeksjon

Alle objekter en agent må kunne referere til senere, skal returnere stabile ID-er.

For eksempel skal `inspect_slide` gjøre det mulig å oppdage:

- slide-ID;
- tittelstatus;
- hele layouttreet;
- node-/sone-ID-er;
- hvilken innholdstype hver leaf har;
- beregnet geometri for hver sone;
- relevante subfield-ID-er;
- assets og referanser som brukes;
- fit-status der den kan beregnes.

En agent skal kunne:

```text
inspect_slide
→ velge zoneId
→ split_zone(zoneId)
→ inspect_slide
→ velge ny zoneId
→ set_zone_text(zoneId, ...)
```

uten å kjenne React-state eller DOM-elementer.

### Fit og innholdsmengde

Fit-reglene er en sentral del av agent-API-et.

En agent skal ikke måtte gjette om tekst får plass.

Headless agentkall skal bruke de eksisterende deterministiske fit-checkerne som domenekommandoene støtter. Dersom en operasjon gjør at innhold ikke lenger får plass, skal hele operasjonen avvises atomisk.

Ingen delvis mutasjon skal lagres.

Fit-feil skal være maskinlesbare og så langt mulig opplyse om:

- feilkode;
- slide-ID;
- zone-/node-ID;
- hva som ikke får plass;
- beregnet overflow;
- eventuelt andre relevante diagnostiske data.

Dette gjør iterative arbeidsflyter mulig:

```text
set_zone_text
→ CONTENT_DOES_NOT_FIT
→ agenten forkorter teksten
→ set_zone_text
→ OK
```

### Tema

> Ny tema-/agentkontrakt skal samordnes etter § 15.6 B–G.

Temaet er globalt: font for titler, font for brødtekst, luft og skriftstørrelse
gjelder hele presentasjonen, og en enkelt slide kan ikke avvike. Farger er ikke
en del av det – de er en seksjons, og settes med `set_section_colors`.
En agent som ikke kan styre det, kan bare lage innhold i standardtemaet – og da
er «lag en gjennomført presentasjon» ikke en oppgave den kan gjøre ferdig.

Kontrakten er derfor:

- **Lesing hører hjemme i `get_presentation`.** Temaet er lite, globalt og noe
  enhver plan for en slide avhenger av, så en agent som har lest presentasjonen
  har lest temaet. Ingen egen `get_theme`; API-flaten skal være liten og
  ortogonal.
- **Skriving er én operasjon**, `set_theme`, over den eksisterende
  `setTheme`-kommandoen. Ingen validering, ingen klamping og ingen temalogikk i
  agentlaget – det som avgjør er kommandoen editoren også bruker.
- **Fonter navngis med id fra fontkatalogen**, og det publiserte JSON
  Schema-et er et enum generert fra `src/domain/fonts.ts`. Det gjør de gyldige
  valgene oppdagbare i `tools/list`, og det finnes ingen andre liste som kan
  havne bak katalogen. Enumet er katalogens **garanterte** halvdel – se
  «Webfonter, hodeløs fit-måling og hva et preview kan love» under.
- **Skalaene publiseres med domenets eget intervall.** Editorens fire trinn er
  navn en agent kan bruke for å si «normal», ikke grensene den må holde seg til;
  de siteres i beskrivelsen fra `SPACING_PRESETS` og `FONT_SCALE_PRESETS`. En
  agent som ber om 1.12 har bedt om noe lovlig, og fit-guarden avgjør resten.
- **Skygger og kortutseende er med.** `boxShadows` måles aldri; et nytt
  `titledCardStyle` måles som en font, fordi en fane gir tittelen litt mindre
  bredde og en svevende tittel gir innholdet ett gap mindre høyde. Det samme
  gjelder `slideTitleStyle`: en tittelpille gir tittelen polstringen mindre
  bredde og hovedsonen en høyere tittelsone over seg (§ 8).
- **Fargene ligger ikke i temaet**, de settes per seksjon med
  `set_section_colors`. Editorens
  palett er en måte å klikke en farge på, ikke en begrensning domenet har.
- **Endringen er atomisk.** En temaendring måler hele dekket på nytt mot det
  prospektive temaet, og en endring som ville skjult innhold avvises med
  `CONTENT_DOES_NOT_FIT` – hele endringen, også feltene som i seg selv var
  harmløse. Ingenting lagres. `expectedRevision` virker som ved enhver annen
  mutasjon.
- **Luft og skriftstørrelse er to spørsmål, ikke ett.** De flytter geometrien
  selv – gapet mellom soner, høyden på tittelsonen og kromet et kort bruker – og
  fit-guarden måler om teksten er synlig: et større gap kan presse en sju-delt
  slide under minstemålet for kortene som står der uten at ett tegn forsvinner.
  `setTheme` spør derfor først om geometrien (`findGeometryRegression`, som
  bruker den samme `validateSlideGeometry` som `validate_presentation`) og
  svarer `ZONE_TOO_SMALL` med slide og sone. Et tema guarden slipper gjennom kan
  dermed ikke være et valideringen avviser. Begge guardene er regresjonssjekker:
  et dekk som allerede er for trangt – en import, eller et dokument fra før en
  token endret seg – må fortsatt kunne repareres.
- **Rektangelet en avvisning bærer er det prospektive.** `guardFit` legger ved
  rektangelet fra dokumentet som ble avvist, ikke fra det som fortsatt står:
  målingen feilet mot gapet og tittelhøyden det *nye* temaet gir, og rommet en
  sone hadde før ville sendt agenten på å korte ned med feil mengde.

#### Webfonter, hodeløs fit-måling og hva et preview kan love

En font avgjør hvor mye tekst som får plass, så «hvilken font ble dette godkjent
mot?» må ha ett svar – og bildet agenten deretter ser på må være i den samme
fonten. Tre mekanismer, og de er bare enige fordi inndataene er begrenset:

- **I nettleseren** måler fit-gaten den ekte DOM-en, altså den fonten som er
  lastet i det øyeblikket. Derfor venter temaflatens skriftvelger på `ensureWebFonts` før
  den kaller `setTheme`: måles endringen midt i nedlastingen, godkjennes den mot
  reservefonten og tegnes i noe annet et øyeblikk senere.
- **Hodeløst – som er hvert eneste agentkall** – måles ingenting. Estimatoren
  leser `advanceRatioFor(stack)`, et tall katalogen oppgir for *den* fonten, og
  det er det samme tallet enten fontens bytes noen gang kommer eller ikke. Et
  fit-svar beskriver derfor alltid fonten som ble navngitt.
- **Et rendret preview** tegnes av en hodeløs Chromium, som har de fontene
  Slaids ga den og ingen andre.

Det siste punktet er grunnen til at katalogen skiller eksplisitt mellom to
slags fonter, og at agenten bare får den ene:

- en **webfont** navngir en Google Fonts-familie, så Slaids henter ansiktene
  selv – nettleseren gjennom `ui/fonts.ts`, rendreren gjennom
  `render/fonts.ts`. Den kan gis til hvem som helst som skal tegne dekket, og
  en henting som feiler *rapporteres* i stedet for å byttes ut i stillhet;
- en **lokal font** er en maskinen enten har eller ikke har: Calibri, Segoe UI,
  Times New Roman. Den hører hjemme i editoren, der forfatteren ser resultatet
  på sin egen maskin og Slaids måler nettopp den DOM-en. Den kan ikke sendes
  noe sted, og en serverless Linux-container har ingen av dem.

En lokal font var derfor det ene tilfellet der de tre kunne bli uenige uten at
noen merket det: det finnes ingenting å hente, så hentingen lykkes trivielt,
rasterizeren har ingen familie å vente på – og «ingenting å vente på» svarte
`fontsReady: true` mens containeren tegnet noe annet. Fit-svaret beskrev
Calibri, bildet viste en reservefont, og API-et sa at alt var i orden.

Kontrakten er derfor:

- `set_theme` publiserer `GUARANTEED_FONT_IDS`, ikke hele katalogen. En agent
  kan ikke velge en font previewet ville byttet ut. Listen genereres fra
  katalogen (`isGuaranteedFont`), aldri skrevet ut på nytt.
- Et dekk kan fortsatt *inneholde* en lokal font, fordi et menneske kan velge
  den i editoren. `get_presentation` leser den som før, og markerer den med
  `guaranteed: false` – så agenten vet både at `set_theme` ikke tar den tilbake
  og at et preview ikke er tegnet i den.
- `fontsReady: true` betyr at bildet er i dekkets egen skrift. Den er `false`
  av begge grunner den kan være det: en webfont som ikke kom fram, og en font
  som aldri kunne komme fram. `warnings` sier hvilken.
- Editoren er uendret og tilbyr fortsatt hele katalogen.

### Validering

Agent Core skal tilby eksplisitte read-only valideringsoperasjoner.

`validate_slide` og `validate_presentation` skal aldri reparere eller mutere noe automatisk.

De skal kunne rapportere blant annet:

- ugyldig struktur;
- innhold som ikke får plass;
- tittel som ikke får plass;
- manglende asset;
- ugyldig reference-ID;
- andre brudd på domenets invariants.

Et vellykket mutasjonskall erstatter ikke validering av helheten. En agent skal kunne be om en eksplisitt sluttkontroll etter at en presentasjon er bygget.

#### Anmerkninger er ikke feil

Begge operasjonene svarer med to lister. `issues` er brudd på invariants, og
`valid` sier om det finnes noen. `advice` er komposisjonsmønstre som er lovlige,
men sjelden det som var ment — og de gjør aldri `valid` falsk.

Skillet er med vilje, og går begge veier. En agent som bevisst har valgt et
mønster skal ikke sitte igjen med et dekk som aldri kan bli rent; et mønster den
ikke valgte skal ikke være usynlig bare fordi dokumentet er gyldig. En
anmerkning er derfor et funn: den navngir én struktur, sier hva den vanlige
reparasjonen er, og sier når det å beholde den er et reelt valg.

Anmerkningene er strukturelle, aldri språklige. De ser hvor en blokk står, hva
slags blokk det er og hva som omgir den — ikke hva teksten betyr. Den første er
`ACCENT_AS_CARD_TITLE`: et `untitled-card` der kortets eneste aksent står øverst
med brødtekst under gjør aksenten til en hjemmelaget korttittel, og det er
`titled-card` som har et sted for den overskriften. «Under» leses langs
`body.axis`, den samme aksen rendereren legger subfeltene langs: stablede felter
er én leserekkefølge, mens felter ved siden av hverandre er parallelle, og da er
ingenting i det ene feltet over noe i det neste. Reglene den håndhever står i
`src/agent/design.ts` (`PRIMARY_TEXT_RULE`, `ACCENT_RULE`); selve kontrollen står
i `src/domain/designAdvice.ts`, atskilt fra `src/domain/validation.ts` nettopp
fordi den ikke svarer på om dokumentet er ødelagt.

### Visuell feedback

Strukturell validering er nødvendig, men ikke tilstrekkelig for gode slides.

Agentarkitekturen skal derfor kunne utvides med rendret preview av én slide eller hele presentasjonen.

Målet er at en multimodal agent senere skal kunne:

```text
bygg slide
→ validate_slide
→ render_slide_preview
→ se preview
→ vurdere komposisjon
→ justere
```

Preview skal bruke Slaids' virkelige renderer og geometri, ikke en separat agentrenderer.

Dette trenger ikke implementeres i første Agent Core-versjon. Kontrakten skal imidlertid ikke utformes slik at visuell feedback senere blir vanskelig.

Bygget. Se «Status: hva som er bygget» → «Fase 5: rendret preview».

### Assets

Slaids skal lagre agent-assets på samme måte som assets lagt inn via editoren.

Binærdata skal fortsatt ligge utenfor `Presentation`-JSON og registreres gjennom vanlig `AssetRef`.

Agent Core skal bruke `SlaidsRepository` for assetlagring og eksisterende domenekommandoer for registrering og plassering.

Agenten skal kunne:

```text
upload_asset
→ assetId

set_zone_asset(zoneId, assetId)
set_image_focus(zoneId, x, y)
set_image_caption(zoneId, position, spans, color)
```

Assetopplasting og plassering er separate operasjoner. Et opplastet asset skal derfor kunne gjenbrukes og inspiseres før det plasseres.

En fil med nøyaktig samme bytes som en presentasjonen alt har, lagres ikke igjen:
`upload_asset` og `create_svg_asset` svarer med den eksisterende filens `assetId`
og `deduplicated: true` (se §26, «Bildeoptimalisering»). Identiteten er bytene,
aldri navnet.

`set_zone_asset` plasserer bildet som §13.4 beskriver det: det fyller sonen helt
og beskjæres. Utsnittet er derfor en redigering i seg selv, og den ene en agent
ikke kan gjøre ved å velge en annen fil — derav `set_image_focus`. En sone som
allerede *har* et bildepanel uten fil i seg er en sone som venter på en, ikke
opptatt innhold: å fylle den beholder kortets tittel, utsnittet og bildeteksten,
og `replace` har ingenting å beskytte. Et panel som allerede viser en fil er
vanlig innhold og går gjennom den vanlige regelen.

`inspect_slide` og `list_sandbox_items` leser bildet tilbake gjennom det samme
`image`-feltet: filen, utsnittet som to tall, og bildeteksten som spans — nøyaktig
det `set_image_focus` og `set_image_caption` tar imot igjen.

### Rasterbilder

**Slaids skal ikke generere rasterbilder selv og skal ikke integreres med en ekstern betalt KI-bildetjeneste.**

Det skal ikke finnes noen Slaids-operasjon av typen:

```text
generate_image(prompt)
```

som sender prompten videre til OpenAI, Anthropic eller en annen bildeleverandør.

Hvis en KI-agent allerede kan generere et bilde i sitt eget miljø — for eksempel direkte i en chat — kan agenten sende den ferdige bildefilen til Slaids med `upload_asset`.

Flyten er:

```text
agenten genererer eller skaffer bildet
              ↓
         upload_asset
              ↓
           assetId
              ↓
       set_zone_asset
```

Slaids er dermed **mottaker, validerer, lagrer og renderer** bildet, men er ikke bildeleverandør.

Første støttede rasterformater bør være:

- PNG;
- JPEG;
- WebP.

Andre formater legges bare til ved et konkret behov.

Ingen ekstern bilde-URL skal være den permanente representasjonen av et slide-asset. Hvis et bilde skal inngå i presentasjonen, skal Slaids eie en lagret kopi.

### Transport av rasterassets

Agent Core skal arbeide med binærdata, ikke med transportformatet.

Transportlagene kan representere samme operasjon forskjellig:

- REST bør bruke vanlig binær-/multipart-upload;
- MCP kan bruke en støttet fil/resource-mekanisme eller base64 når det er nødvendig og størrelsen er rimelig.

Agent Core skal ikke være bundet til base64.

Størrelsesgrenser og tillatte MIME-typer skal valideres serverside.

### SVG som førsteklasses agentformat

SVG er et spesielt viktig format for KI-agenter fordi en agent kan lage en presis figur direkte som tekst uten en separat bildegenerator.

Agent Core skal derfor ha en eksplisitt operasjon tilsvarende:

```text
create_svg_asset
```

med minst:

```text
name
svgMarkup
```

Resultatet er et vanlig `assetId`.

Typiske bruksområder:

- skjematiske figurer;
- prosessdiagrammer;
- piler og relasjoner;
- tidslinjer;
- molekyl-/farmakologiske prinsippskisser;
- enkle anatomiske forklaringsfigurer;
- graflignende forklaringsfigurer;
- andre skjematiske vektorfigurer der poenget er struktur, ikke naturtro gjengivelse.

SVG er ikke en generell erstatning for illustrasjonsbilder eller for Slaids' egne innholdstyper (slide, overskrift, tekstblokk, kort); den kvalitetsregelen bor i `src/agent/design.ts` (`VECTOR_POLICY`, `RASTER_POLICY`, `NATIVE_COMPOSITION_RULE`) og gjentas ikke her.

SVG skal ikke få en egen parallell presentasjonsmodell. Etter opprettelse er det et vanlig Slaids-asset med `isVector = true`.

### SVG-sikkerhet

SVG er aktivt XML-innhold og skal behandles som potensielt utrygt input.

`create_svg_asset` skal derfor validere og sanitere SVG før lagring – og det
gjelder hver eneste inngang, ikke bare den. Editorens opplastingsdialog,
`upload_asset` og `.slaids`-import går gjennom den samme døren
(`src/domain/assetIngress.ts` → `src/domain/svg.ts`), så hvilken vei en SVG kom
inn påvirker verken hva Slaids godtar eller hvilke bytes som lagres. Se «Én dør
inn til assetlageret» i §44.

Minst følgende skal ikke tillates:

- `<script>`;
- event-handler-attributter som `onclick`;
- vilkårlig JavaScript;
- `javascript:`-URL-er;
- utrygge eksterne ressurser;
- mekanismer som kan brukes til å laste eller kjøre fremmed aktivt innhold.

SVG-en som lagres og senere rendres, skal være den saniterte versjonen.

Sanitisering skal ha eksplisitte tester med ondsinnede eksempler. Regex alene skal ikke brukes som komplett SVG-sanitizer.

### Persistens og atomisitet

En agentoperasjon skal oppføre seg som en brukerhandling:

```text
load
→ domain command
→ validation
→ save
```

Hvis domenekommandoen eller lagringen feiler:

- skal ikke en delvis ny presentasjon bli stående;
- skal feilen returneres maskinlesbart;
- skal agenten kunne bestemme neste handling.

Komplekse semantiske agentoperasjoner som internt krever flere domenesteg skal enten:

1. gjennomføres atomisk; eller
2. uttrykkelig eksponeres som flere separate agentoperasjoner.

Agent Core skal ikke skjule en halvferdig mutasjon bak én operasjon som ser atomisk ut.

### Samtidighet

Agent-API-et skal bevare den optimistiske samtidighetskontrollen fra repository-laget.

En agent må kunne oppdage at presentasjonen er endret siden den sist ble lest.

Nettverkskontrakten skal derfor ha en revisjons-/versjonsmekanisme som gjør stale writes eksplisitte.

Ved konflikt:

- nyere data skal aldri overskrives automatisk;
- agenten skal få en maskinlesbar konfliktfeil;
- agenten skal lese presentasjonen på nytt før den forsøker en ny mutasjon.

### REST

REST er det generelle programmatisk tilgjengelige grensesnittet.

REST-laget skal:

- autentisere agenten;
- validere input;
- konvertere transport-DTO til Agent Core-input;
- kalle Agent Core;
- konvertere resultatet til stabilt API-format.

Det skal ikke duplisere domeneregler.

REST skal være versjonert fra starten, for eksempel under:

```text
/api/agent/v1/
```

Breaking changes skal gi ny API-versjon eller eksplisitt migreringsstrategi.

### MCP

MCP-laget skal eksponere de samme semantiske operasjonene som tools.

For eksempel:

```text
slaids_list_presentations
slaids_get_presentation
slaids_create_presentation
slaids_add_section
slaids_set_section
slaids_set_section_colors
slaids_inspect_slide
slaids_add_slide
slaids_split_zone
slaids_adjust_split
slaids_set_zone_text
slaids_set_zone_asset
slaids_set_image_focus
slaids_set_image_caption
slaids_add_reference
slaids_upload_asset
slaids_create_svg_asset
slaids_validate_slide
slaids_validate_presentation
```

MCP skal være en adapter over Agent Core, ikke en separat implementasjon.

Det skal være mulig å sammenligne samme operasjon via REST og MCP og få semantisk samme resultat.

### Autentisering av agenter

Agent-API-et skal ikke bruke brukerens innloggingspassord som API-hemmelighet.

Agenter skal bruke separate, revokerbare tokens.

Tokenmodellen skal støtte:

- tilfeldig, kryptografisk sterkt token;
- bare hash av token lagres serverside;
- navn/beskrivelse, slik at brukeren ser hva tokenet brukes til;
- opprettelsestid;
- eventuell utløpstid;
- tidspunkt for siste bruk;
- eksplisitt tilbakekalling;
- scopes.

Aktuelle scopes kan være:

```text
presentations:read
presentations:write
assets:write
sharing:write
```

Vanlig presentasjonsredigering skal **ikke** automatisk gi rett til å publisere/dele presentasjoner.

Slaids har flere selvstendige brukere (§ 43.1). Et agenttoken er en delegasjon
fra **én** bruker og gir bare tilgang til den brukerens egne data – aldri til en
annen brukers, heller ikke for en administrator. Hver bruker lager og
tilbakekaller sine egne tokens i biblioteket.

**Bare aktive Slaids-brukere.** Etter at legitimasjonen er godkjent – for begge
familiene under – spør serveren Slaids' tilgangsliste (`slaids_users`, via
`readUserAccess`) om eieren er en aktiv Slaids-bruker. Det spørres ved hvert
kall, uten mellomlagring, slik at deaktivering virker på neste kall og
reaktivering gir tilgangen tilbake uten at noe må lages på nytt. Svaret utad er
den vanlige `401`; eierens egen logg får `OWNER_INACTIVE`. En eier som ikke står
på listen i det hele tatt (en bruker av en annen app i samme Supabase-prosjekt),
får ingen rad i noens logg. Kan listen ikke leses, avvises kallet.

**Administrasjon er ikke en agentoperasjon.** Brukeradministrasjon (§ 43.1)
finnes verken som REST-operasjon eller MCP-verktøy, og et agenttoken eller
OAuth-token gir aldri adgang til den – heller ikke for en administrator. Det
samme gjelder agenttokens: de lages og tilbakekalles bare i appen.

#### Klienter som ikke tar imot et token

Noen klienter tilbyr ingen måte å oppgi en fast API-nøkkel på. En egendefinert
MCP-app i ChatGPT har to valg – ingen legitimasjon, eller OAuth – og ingenting
imellom. Agent-API-et skal derfor ta imot **to legitimasjonsfamilier**:

- et agenttoken, som over;
- et OAuth 2.1 access token utstedt av Slaids' egen autorisasjonsserver.

Autorisasjonsserveren skal være **Supabase Auth**, det samme prosjektet
innloggingen allerede bruker. Slaids skal ikke bygge en egen: en andre
brukerkatalog og en andre samtykkeflyt for de samme personene er nøyaktig det
Supabase Auth-regelen (§ 43.1) finnes for å unngå. Slaids er en OAuth
*ressursserver* og ikke noe mer.

Kravene til den halvdelen:

- **Metadata.** MCP-endepunktet skal publisere protected resource metadata
  (RFC 9728) med den kanoniske adressen sin som `resource` og
  autorisasjonsserveren i `authorization_servers`. Dokumentet er offentlig – det
  er dét en klient leser fordi den ikke har en legitimasjon ennå.
- **Utfordring.** En 401 skal bære `WWW-Authenticate: Bearer …` med
  `resource_metadata` som peker på dokumentet, slik RFC 9728 §5.1 definerer, og
  bare når dokumentet finnes.
- **Verifisering.** Signaturen skal verifiseres mot autorisasjonsserverens
  nøkkelsett, med en lukket liste over asymmetriske algoritmer. Ingen påstand i
  et token skal leses før signaturen er verifisert. Utsteder, mottaker og utløp
  skal sjekkes, og et token uten `client_id` – altså et vanlig
  innloggingstoken fra nettleseren – skal avvises: det er ikke en delegasjon.
- **Hvem som slipper inn.** Prosjektet deles med andre apper, og
  autorisasjonsserveren utsteder tokens til alle brukerne der. Et gyldig token
  sier derfor ingenting om Slaids: bare aktive Slaids-brukere i tilgangslisten
  slipper inn, med samme sjekk som for agenttokens (over). En OAuth-tilgang
  hos autorisasjonsserveren kan ikke trekkes tilbake derfra av Slaids, men hvert
  token den gir avvises så lenge kontoen er deaktivert.
- **På-bryter.** OAuth er av til installasjonen slår det på med
  `SLAIDS_AGENT_OAUTH=on`. Den eldre `SLAIDS_AGENT_OAUTH_OWNERS` godtas fortsatt
  som på-bryter, slik at en eksisterende installasjon virker uendret, men
  innholdet i den leses ikke lenger – det er tilgangslisten som avgjør hvem som
  slipper inn. En eksplisitt `SLAIDS_AGENT_OAUTH` med en annen verdi enn `on`
  slår OAuth av.
- **Scopes.** Samme fire scopes. Navngir tokenet dem, er tokenet det som
  gjelder; navngir det ingen – som er tilfellet så lenge autorisasjonsserveren
  ikke støtter egendefinerte scopes – gjelder installasjonens standard, og den
  skal ikke inneholde `sharing:write`.
- **Én autorisasjon.** Begge familiene skal ende som det samme prinsipalet, og
  alt etter autentisering – scopekontroll, repository, audit – skal være den
  samme koden. To autorisasjonssystemer bak ett API er det denne regelen
  finnes for å hindre.
- **Samtykke.** Supabase sender brukeren til en samtykkeside appen selv eier.
  Den siden skal navngi hvem som spør, ligge bak den vanlige innloggingen, og
  ikke gi noe som helst ved å bli åpnet.

Verktøykatalogen skal si hvilke verktøy som krever legitimasjon og hvilke
scopes de krever, utledet av operasjonens eget `scopes`-felt – aldri av en
håndskrevet liste.

### Audit

Agentmutasjoner skal kunne skilles fra vanlige UI-mutasjoner i relevante serverlogger/auditdata.

Minst følgende bør kunne spores:

- hvilken legitimasjonsfamilie kallet kom fra;
- token/agent-identitet uten å lagre selve tokenet, eller – for OAuth – hvilken
  klient eieren godkjente. Et OAuth-kall skal aldri få en oppdiktet tokenrad;
- tidspunkt;
- operasjon;
- presentation-ID;
- suksess/feil;
- relevante feilkoder.

Sensitive slideinnhold, binærfiler og komplette API-payloads skal ikke logges ukritisk.

### API-resultater

Agentresultater skal være stabile og maskinlesbare.

Prinsipp:

```text
success
data
revision/version
```

eller:

```text
error
code
message
details
```

Domenets eksisterende typed feilkoder skal gjenbrukes der de beskriver feilen korrekt.

Menneskelesbar `message` er nyttig, men agenten skal kunne reagere korrekt kun fra `code` og strukturerte `details`.

### Implementeringsrekkefølge

Agent-API-et bygges trinnvis.

#### Fase 1 — Agent Core

Bygg og test det headless, transportuavhengige laget.

Minst:

- lese/liste presentasjoner;
- opprette presentasjon;
- inspisere slides;
- grunnleggende slideoperasjoner;
- layoutoperasjoner;
- tekstinnhold;
- referanser;
- plassere eksisterende assets;
- validering.

Ingen REST/MCP er nødvendig for å bevise dette laget.

#### Fase 2 — Assets

Legg til:

- raster-upload;
- `create_svg_asset`;
- sanitization;
- assetplassering og inspeksjon.

Ingen ekstern bildegenerering.

#### Fase 3 — REST og agentautentisering

Legg til:

- versjonert REST;
- revokerbare scoped tokens;
- concurrency;
- audit;
- binær asset-upload.

#### Fase 4 — MCP

Eksponer Agent Core gjennom MCP-tools.

Ingen domenelogikk flyttes til MCP-laget.

Bygget. Se «Status: hva som er bygget» → «Fase 4: MCP over den samme
inngangen».

#### Fase 5 — Visuell feedback

Legg til en måte å rendere en slide til et bilde/preview som agenten kan inspisere.

Bruk den virkelige Slaids-rendereren.

Bygget. Se «Status: hva som er bygget» → «Fase 5: rendret preview».

### Tester

Agent Core skal ha egne unit-/integrasjonstester.

Minst:

- opprett presentasjon uten React;
- bygg en enkel slide programmatisk;
- split og nested split;
- tekst som får plass godtas;
- tekst som ikke får plass avvises uten delvis mutasjon;
- tittel som ikke får plass avvises;
- ugyldig/stale ID gir maskinlesbar feil;
- inspeksjon returnerer ID-er og geometri som kan brukes i neste kall;
- domenets minimumsstørrelser kan ikke omgås;
- citation-endringer kan ikke omgå fit-guard;
- stale write overskriver aldri nyere versjon;
- rasterasset kan lastes opp og plasseres;
- gyldig SVG kan opprettes og plasseres;
- utrygg SVG avvises eller sanitiseres deterministisk;
- SVG med script/event handlers kan aldri rendres som aktivt innhold;
- ugyldig assetreferanse avvises;
- REST og MCP gir semantisk samme Agent Core-resultat for samme operasjon;
- scopes håndheves serverside.

For fase 5 i tillegg:

- en enkel slide kan rendres;
- en slide med flere soner og tekst gjengis, med sonene på nøyaktig de rect-ene
  geometrimotoren gir editoren;
- bilder og SVG-assets inngår korrekt, som den samme `<img>` editoren tegner;
- en fil lageret ikke har rapporteres framfor å mangle stille;
- ukjent presentasjon og ukjent side gir den eksisterende, handlingsbare
  feilsemantikken (`PRESENTATION_NOT_FOUND`, `SLIDE_NOT_FOUND` med sidene som
  finnes);
- `presentations:read` alene holder, og et ugyldig eller manglende token avvises
  fortsatt med det samme 401-et;
- REST og MCP peker på den samme underliggende previewfunksjonen, og svarer med
  de samme bytene og det samme strukturerte resultatet;
- MCP-resultatet valideres mot den offisielle SDK-en og inneholder faktisk
  visuelt innhold en agent kan konsumere – en `ImageContent`-blokk, ikke base64
  i en tekstblokk;
- preview-generering muterer aldri presentasjonen eller revisjonen;
- deployment-testen følger et binært previewsvar gjennom den kompilerte
  `vercel.json`-rutingen, og håndhever at nettleserbinærene er pakket med
  funksjonen;
- bundeltesten laster den deployede filen i vanlig Node, med
  `react-dom/server`, `puppeteer-core` og `@sparticuz/chromium` som eksterne
  importer Node må klare å løse, og sjekker at appens eget stilark faktisk ligger
  i den.

Og minst én integrasjonstest som kjører den ekte løkken: bygg en slide gjennom
MCP med den offisielle klienten over en ekte socket, legg inn tekst og en SVG,
hent previewet, og verifiser at det er en gyldig, ikke-tom PNG på 1600 × 900 med
mer enn én farge der innholdet ligger – og at bildet endrer seg når dekket gjør
det.

For fase 6, sandkassen, i tillegg – som ett sammenhengende livsløp, ikke bare
isolerte kall:

- bygg innhold på en slide, utfør en strukturendring som sender det til
  sandkassen, les sandkassen igjen og finn elementet med `list_sandbox_items`,
  i samme tekstformat `inspect_slide` bruker;
- plasser elementet i en ny sone med `place_sandbox_item`, og verifiser at det
  er borte fra sandkassen og riktig til stede på sliden, begge veier lest
  tilbake;
- dupliser og slett et sandkasseelement;
- en utdatert `expectedRevision` gir `CONFLICT` på `place_sandbox_item`, uten å
  skrive noe;
- en ukjent `itemId` gir `SANDBOX_ITEM_NOT_FOUND` på alle tre mutasjonene, uten
  å skrive noe;
- et element som ikke får plass i målsonen avvises med `CONTENT_DOES_NOT_FIT`,
  atomisk – sandkassen og målsonen er uendret etterpå;
- en tilbakeplassering som endrer citation-nummereringen på en helt annen slide
  må gjennom den samme globale fit-guarden (`guardFit`) som enhver annen
  citation-bærende endring, og avvises der innholdet selv ikke endret et
  eneste tegn;
- REST og MCP er enige om sandkassen, id for id, og den offisielle
  MCP-klienten godtar `list_sandbox_items`- og `place_sandbox_item`-verktøyene.

For bilder inne i teksten, i tillegg – tekstformatets egen retning inn og ut, og
livsløpet rundt filen:

- agentformat → `RichDoc` skriver editorens egen node, med filens proporsjoner
  fra `AssetRef` og ingen bytes noe sted;
- `RichDoc` → agentformat leser den samme blokken tilbake, og en roundtrip
  bevarer `assetId`, bredden, alt-teksten og justeringen;
- tekst før og etter bildet, og et bilde sammen med citations og formattert
  tekst, overlever begge veier;
- en node uten fil bak seg er fortsatt `unsupported`, og en tabell, en kodeblokk
  og en nøstet liste er det fremdeles;
- `set_zone_text` gjennom den ekte operasjonen skriver bildet, og
  `inspect_slide` viser det;
- en figur fyller feltet uten å flyte over, uansett hvor høy filen er, i enhver
  subfeltlayout – og det er teksten over en fylt figur som avvises;
- estimatet og en ekte Chromium er enige om alle tre: portrettfiguren som fyller
  feltet, linjen over den som ikke får plass, og banneret som er lavere enn
  feltet;
- en ukjent `assetId`, og en `assetId` som tilhører en annen presentasjon, gir
  `ASSET_NOT_FOUND` uten at noe skrives – og REST og MCP svarer det samme;
- et bilde som ikke får plass gir `CONTENT_DOES_NOT_FIT` atomisk, og et smalere
  bilde lykkes på neste forsøk;
- `delete_asset` ser inline-referansen som bruk, og slipper filen når teksten
  skrives om uten den;
- en duplisering remapper bildet, og kopien viser sin egen fil også etter at
  originalen er slettet;
- `set_zone_text` krever fortsatt bare `presentations:write`.

For fase 6, oppryddingen, i tillegg – og her er avvisningene viktigere enn
suksessene, fordi de er de eneste som kan ødelegge et dekk:

- et ubrukt asset slettes: `AssetRef`-en forlater dokumentet *og* bytene
  forlater lagringen, og revisjonen i kvitteringen er den lagrede;
- et asset som er innholdet i en sone avvises med `ASSET_IN_USE`;
- et asset som bare ligger inline i rik tekst avvises på samme måte – det er
  tilfellet en sjekk på soneinnhold alene ville sluppet gjennom;
- et asset som bare vises fra innhold i sandkassen avvises også;
- etter hver avvisning er både dokumentet og assetlageret nøyaktig som før,
  sammenlignet mot lagret tilstand og ikke mot et kall på en stubb;
- avvisningen navngir aldri en slide, en sone eller et sandkasseelement, bare
  hvor mange steder av hvert slag filen vises;
- en fil som ikke lot seg slette fra lagringen etter at dokumentet var skrevet
  rapporteres som `fileRemoved: false` – aldri som en feil, og aldri ved å
  legge referansen tilbake;
- `delete_unused_references` rydder én ubrukt referanse, flere ubrukte
  referanser, og lar de siterte stå – også når de tre tilfellene er i det samme
  dekket, og også når det som siterer er en slidetittel eller innhold i
  sandkassen;
- et andre kall er en no-op som fjerner ingenting og ikke flytter revisjonen;
- en utdatert `expectedRevision` gir `CONFLICT` på begge, uten å rydde noe;
- et token med bare `assets:write` kan slette en fil uten å kunne lese dekket,
  og et token med bare `presentations:write` kan rydde referanser uten at
  kvitteringen bærer en eneste tittel, forfatter eller lenke;
- REST og MCP svarer med den samme kvitteringen, den samme feilkoden, de samme
  tallene og den samme MCP-konvolutten.

For bibliotekets livsløp i tillegg:

- mappene listes, også når det ikke finnes noen;
- en mappe opprettes, navnet trimmes, og et tomt navn avvises uten at noe
  skrives – to mapper med samme navn er to mapper, som i biblioteket;
- mappen som nettopp ble laget listes, tar imot et nytt dekk (`create_presentation`)
  og et som fantes fra før (`move_presentation`);
- en tom mappe slettes, og en mappe med flere presentasjoner slettes uten at én
  eneste av dem forsvinner: alle finnes etterpå med `folderId: null`, både i
  dokumentet og i kolonnen oversikten filtrerer på, og en annen mappe og det som
  ligger i den er urørt;
- en mappe som ikke finnes avvises med `FOLDER_NOT_FOUND` – både på flytting og
  på sletting, og på det andre slettekallet – før noe skrives, og avvisningen
  bærer aldri et mappenavn;
- de to mappeoperasjonene virker med `presentations:write` alene, uten lesescope,
  og verken kvitteringen eller avvisningen bærer et mappenavn eller en dekktittel;
- lengdegrensen er den samme fra begge dører: det lengste lovlige navnet godtas
  og ett tegn mer avvises, i `createFolder` og i det publiserte skjemaet;
- slettingen er ett kall og ikke en sekvens setninger (ingen listing, ingen
  rad-for-rad-oppdatering, ingen egen `DELETE`), den tar imot de nye versjonene
  så en åpen editor ikke taper et kappløp den ikke var i, og en manglende
  migrasjon sier at migrasjonen mangler i stedet for at mappen ikke kan slettes;
- SQL-en selv låser mapperaden først, tømmer begge stedene i den samme setningen,
  fjerner mappen etterpå, filtrerer hver setning på eier og er ikke
  `security definer`;
- en lagringsfeil i `saveFolder` eller `deleteFolder` er `STORAGE_FAILED`, og
  lar biblioteket stå som det sto;
- en flytting til mappen dekket allerede ligger i er en no-op som ikke flytter
  revisjonen;
- en duplisering tar med innhold, referanser, citations og filer, og kopien får
  nye id-er hele veien – slides, soner, innhold, subfelt, sandkasse og filer;
- originalen står bit for bit uendret etter at kopien er redigert, og kopiens
  filer overlever at originalen slettes;
- en duplisering som ikke gikk igjennom etterlater ingen halv kopi – når en
  filskriving feiler, når en kildefil forsvinner fra lagringen etter at
  revisjonen er sjekket, og når selve kopiraden ble skrevet mens svaret forsvant;
- tilbakerullingen fjerner kopien også når filoppryddingen i lagringen er ødelagt;
- en vanlig presentasjon slettes – til søppelkassen; en med filer beholder
  radene og bytene til søppelkassen tømmes, og da går de med; en publisert
  slettes uten `sharing:write`; en presentasjon i søppelkassen er
  `PRESENTATION_NOT_FOUND` for hver operasjon, denne inkludert;
- en sletting av noe som ikke finnes er `PRESENTATION_NOT_FOUND`, ikke et stille
  `ok`;
- en utdatert `expectedRevision` gir `CONFLICT` på flytting, duplisering og
  sletting, uten å endre noe – og slettingen vaktes mot lesingen operasjonen selv
  tok, også når kalleren ikke oppga en;
- en sletting krever begge skriveautoritetene, en duplisering krever lesescopet,
  og et token uten lesescope kan flytte og slette uten at kvitteringen bærer en
  tittel eller et mappenavn;
- REST og MCP svarer med den samme kvitteringen, den samme feilkoden og den
  samme MCP-konvolutten.

### Ferdigkriterium

Agentfunksjonen er ikke ferdig bare fordi en agent kan lage gyldig JSON.

En komplett agentarbeidsflyt skal til slutt kunne:

```text
opprette presentasjon
→ bygge slides
→ inspisere struktur og geometri
→ fylle innhold
→ legge inn referanser
→ laste opp bilde eller lage SVG
→ korrigere fit-feil
→ validere hele presentasjonen
→ inspisere rendret resultat
```

uten:

- React;
- museklikk;
- direkte databasetilgang;
- direkte mutasjon av intern JSON;
- leverandørspesifikk KI-kode i Slaids;
- ekstern betalt bildegenerering.

Hele løkken er nåbar, siste linje inkludert. `src/render/agentLoop.test.ts`
kjører den: den offisielle MCP-klienten over en ekte socket, mot en ekte
Chromium, og leser pikslene tilbake for å slå fast at bildet faktisk viser
sliden – og endrer seg når dekket gjør det.

### Status: hva som er bygget

Fase 1, 2, 3, 4 og 5 er på plass, og flaten er siden utvidet i to runder (se
«Fase 6» og «Fase 7» nedenfor):

- `src/agent/` – Agent Core. `registry.ts` er katalogen og den ene veien inn
  (`runOperation` kaster aldri); `types.ts` er konteksten, konvolutten og
  feilkodene; `presentation.ts` er load → revisjonssjekk → domenekommandoer →
  save, med fit-sjekkerne som aldri utelates; `text.ts` er det agentvennlige
  tekstformatet; `assetStore.ts` er den ene veien et asset kommer inn;
  `operations/` er selve operasjonene.
- Lesing: `list_presentations`, `list_folders`, `get_presentation` (som også
  bærer temaet, `sandboxCount` og den felles bildekonteksten), `get_image_brief`
  (bildeplanen slik den står, kontrollene mot sonene, og den ferdige
  seriebriefen — leveransen agenten gir brukeren ordrett), `inspect_slide`,
  `list_assets`, `list_sandbox_items`, `validate_slide`,
  `validate_presentation`.
- Lesing (forts.): `get_sharing`, `render_slide_preview`.
- Skriving: `create_presentation`, `set_presentation_title`,
  `set_image_context`, `set_share_qr_page`, `plan_deck_images`, `create_folder`, `rename_folder`,
  `delete_folder`, `move_presentation`, `duplicate_presentation`, `delete_presentation`,
  `set_theme`, `add_section`, `set_section`, `set_section_colors`, `add_slide`,
  `duplicate_slide`, `move_slide`,
  `delete_slide`, `set_slide_title`, `set_slide_has_title`, `split_zone`,
  `adjust_split`, `reorder_zone`, `delete_zone`,
  `clear_zone`, `move_zone_content`, `copy_zone_content`, `set_zone_text`,
  `set_zone_card`, `adjust_subfields`,
  `set_image_focus`, `set_image_caption`, `set_vertical_alignment`,
  `place_sandbox_item`, `duplicate_sandbox_item`, `delete_sandbox_item`,
  `add_reference`, `update_reference`, `delete_reference`, `upload_asset`,
  `create_svg_asset`, `set_zone_asset`, `add_interactive_slide`,
  `set_interactive_slide`, `set_transition`, `set_presentation_steps`
  (§ 24.1 J).
- En interaktiv slide (§ 8.7) listes og inspiseres med navn, filnavn og
  `htmlByteSize`, aldri med kilden; de to operasjonene tar kilden inn gjennom
  den samme døren som opplastingsdialogen, og `render_slide_preview` tegner
  forsiden.
- Ingen av dem inneholder domenelogikk. Manglet det en kommando, ble den laget i
  `src/domain/` og brukes av begge: `src/domain/validation.ts` (read-only
  invariantsjekk) og `src/domain/revision.ts` (revisjonen).
- Inndataskjemaene er strenge (`z.strictObject`). Et felt som ikke finnes er en
  feil, ikke noe som stille forsvinner – en skrivefeil i `expectedRevision` ville
  ellers vært en samtidighetssjekk som stille ikke skjedde.
- `src/domain/svg.ts` – en ekte parser, ikke regex, mot en allowlist, med
  reserialisering fra det parsede treet: det som lagres er bare det Slaids
  faktisk forsto. `UNSAFE_SVG` for det som prøver å kjøre eller hente noe,
  `INVALID_SVG` for det som ikke er en brukbar SVG.
- `src/domain/imageBytes.ts` og `src/domain/imageFile.ts` – to trinn, ikke ett:
  det første sniffer format ut av bytene, det andre går gjennom hele filen.
- `src/domain/assetIngress.ts` – den ene døren som setter de tre sammen, og som
  hver inngang kaller. Se under.

#### Én dør inn til assetlageret

En fil blir et asset gjennom flere innganger – editorens opplastingsdialog,
`upload_asset`, `create_svg_asset`, en `.slaids`-backup – og alle ender med de
samme bytene i det samme lageret, tegnet av den samme rendereren. Hvilken vei en
fil kom, skal derfor ikke avgjøre hva Slaids godtar eller hvilke bytes som
lagres. `acceptAsset` i `src/domain/assetIngress.ts` avgjør det, én gang, for
alle sammen.

Invarianten, sagt rett ut: **en SVG som kommer utenfra Slaids kan aldri nå
assetlageret uten først å ha blitt tolket og sanitisert av `src/domain/svg.ts`.**
Ingenting kan lagres som `image/svg+xml` som ikke kom ut av `sanitizeSvg`.

Døren svarer på to spørsmål:

1. **Hva er dette, egentlig?** Formatet leses av bytene (`imageBytes.ts`), aldri
   av et filnavn, en `File.type` eller kallerens ord. En `.png` som inneholder
   `<svg>`-markup *er* en SVG, og en `.svg` som inneholder PNG-bytes *er* en
   PNG – og den andre veien betyr like mye som den første: det er MIME-typen en
   lagret fil serveres med som gjør den til aktivt innhold, så den typen er
   alltid snifferens svar.
2. **Hva får lagres?** To validatorer, én per innholdstype: raster går gjennom
   `imageFile.ts`, SVG gjennom `domain/svg.ts`. Det som kommer tilbake i `bytes`
   er det som skal lagres – for en SVG er det reserialiseringen og aldri
   inndataen. Derfor er dette en funksjon som returnerer bytes og ikke et
   predikat som returnerer en dom: en kaller kan ikke glemme å bruke den rene
   versjonen når den rene versjonen er den eneste den får.

Størrelsesgrensen (`MAX_ASSET_BYTES`) hører hjemme her av samme grunn, og måles
to ganger for en SVG: på det som kom inn, og på det som faktisk lagres.
Reserialisering kan vokse en fil – hver `&` kommer tilbake som `&amp;`.

**En SVG leses i tegnkodingen den selv oppgir.** SVG er XML, og XML sier hvordan
det er skrevet: en byte order mark, eller `encoding="…"` i deklarasjonen.
`declaredTextEncoding` i `imageBytes.ts` er den ene lesingen av det, delt av
snifferen – som ellers ikke ville kjent igjen en UTF-16-fil, der hver andre byte
er null – og av døren. Å lese alt som UTF-8 er riktig for nesten hver fil og
stille galt for resten: hvert aksenttegn i en Windows-1252-eksport fra
Illustrator kommer tilbake som U+FFFD, og det som lagres er en figur med ødelagt
tekst i seg. Det er verre enn en avvisning, fordi ingen får vite det. En
tegnkoding `TextDecoder` ikke tar imot avvises ved navn i stedet for å gjettes
på. Det som lagres er alltid UTF-8, og ingen trenger å huske det:
reserialiseringen bygges av det parsede treet og dropper XML-deklarasjonen
sammen med alle andre prosesseringsinstruksjoner, og et dokument uten
deklarasjon er UTF-8 per definisjon.

Det eneste som varierer mellom dørene, er hvordan *raster* måles, og det er
nettleserens dekoder og ikke en andre policy:

- `raster: 'bitstream'` – `imageFile.ts` går gjennom hele filen og størrelsen tas
  ut av den. Hodeløse dører: `upload_asset`, `create_svg_asset`.
- `raster: 'caller'` – bytene beholdes som de er, og størrelsen kommer fra en
  kilde døren allerede har. To dører kvalifiserer, av samme grunn: noen har
  allerede dekodet dette bildet. Editoren har nettleseren, som er den ene
  kjøretiden som kan lese størrelsen på en AVIF – derfor tar editoren imot AVIF
  og agentveien ikke – og en `.slaids`-backup bærer størrelsen som ble lest den
  gangen filen først ble lagret, ved en av disse dørene.

Ingen av modusene slipper en byte usanitert SVG forbi, og begge bruker den samme
listen over formater.

**En avvist fil etterlater ingenting.** Valideringen skjer før den første
skrivingen, ikke som en angring etterpå: ingen blob i IndexedDB eller Supabase
Storage, ingen `AssetRef` i dokumentet, ingen halvplassert figur i en sone.
Editorens dør er `src/state/assetUpload.ts` – lagt der og ikke i komponenten
fordi en sikkerhetsgrense begravd i en event handler bare kan testes ved å kjøre
en komponent.

**`.slaids`-import er ekstern input.** En backup er nøyaktig like troverdig som
en `.svg` noen sender deg, og åpnes av den samme parseren. Rasterfiler beholdes
byte for byte med størrelsen arkivet husket (`raster: 'caller'`): å utlede den på
nytt ville gjort et bilde som har ligget i et dekk i et år uimporterbart av en
grunn eieren ikke kan gjøre noe med. SVG får ingen slik tvil til gode. En figur
som avvises rapporteres ved navn og hoppes over – dekket importeres fortsatt,
akkurat som når fildata mangler.

«Hoppes over» gjelder dokumentet også. En fil som ikke blir lagret – avvist,
uten bytes i arkivet, eller uten oppføring i registeret – fjernes med
`dropAssetIds` (`src/domain/docs.ts`, speilbildet av `remapAssetIds`) fra
assetlisten *og* fra hvert sted som viste den: sonen, bildet inne i teksten,
sandkassen. Ellers ville importen svart `ok` med et dekk som peker på bytes
ingen kommer til å skrive – nøyaktig det `unknownAssetIds` kaller ødelagt – og
med en id-remapping på toppen ville pekeren til og med vært *ny*. En bildesone
blir stående som en sone som venter på en fil (`assetId: null`) og beholder
utsnitt, bildetekst og tittel; et bilde inne i teksten er en blokk som ikke kan
tegnes uten fil, og tas ut, med et tomt avsnitt igjen hvis feltet ikke hadde
annet. En SVG uten `viewBox` eller `width`/`height`
avvises også her, og det er med vilje: Slaids plasserer bilder etter
størrelsesforholdet, og forholdet arkivet husket for en slik fil var nettleserens
egen 300 × 150-gjetning – altså nøyaktig gjetningen §44 nekter å plassere etter.

**Interne kopier er unntaket, og de er ikke et hull.** Innliming på tvers av
presentasjoner (`state/pasteAssets.ts`) og duplisering (`persistence/library.ts`)
flytter bytes som allerede kom gjennom døren, fra ett Slaids-lager til et annet.
Å validere dem på nytt ville dømt en lagret fil etter dagens regler i stedet for
reglene den ble lagret under. Regelen døren håndhever gjelder hva som får
*komme inn* i lageret, og den håndheves én gang, ved inngangen. Clipboard-
payloaden navngir bare asset-id-er og bærer aldri bytes, så fremmed tekst kan
ikke nå hit i det hele tatt.

To tester håndhever dette mekanisk, fordi feilen ellers er stille:
`src/domain/assetIngress.test.ts` leser kildetreet og krever at hver fil som
kaller `putAsset` enten går gjennom `assetIngress.ts` eller står på den
navngitte listen over interne kopier, og at `sanitizeSvg` har nøyaktig én
kaller. En andre kaller ville stått fritt til å lese resultatet annerledes, og de
to dørene ville glidd fra hverandre uten at noe feilet.

#### Validering er to spørsmål, ikke ett

Et filhode sier hva noe vil kalles. Det sier ingenting om at resten finnes: en
avbrutt nedlasting og åtte bytes PNG-signatur sniffer begge som bilder, og
lagrer man en av dem, får man en slide som viser et ødelagt bilde akkurat idet
noen presenterer. Derfor er sniffing (`imageBytes.ts`) skilt fra validering
(`imageFile.ts`), og et rasterasset lagres bare når hele filen er gått gjennom:

- **PNG** – chunk-kjeden med CRC per chunk, IHDR først, IDAT til stede, IEND
  sist, og ingenting etter.
- **JPEG** – markørkjeden, med entropidata skannet til neste ekte markør, SOF og
  SOS til stede og EOI på plass.
- **GIF** – blokk-kjeden med underblokker, minst én bilderamme, og
  avslutningsmerket.
- **WEBP** – RIFF-lengden mot filens faktiske lengde, chunkene gått gjennom
  (bildedataene er ikke første chunk i en fil med fargeprofil), og en chunk som
  faktisk bærer bildet: `VP8X` beskriver bare lerretet.

Størrelsen tas alltid fra bitstrømmen. Den er aldri en parameter kalleren
sender: en påstand om størrelse er ikke en verifikasjon av at filen er et
bilde, og et rasterasset med ukjent størrelse lagres ikke i det hele tatt.

Tre bevisste avvik fra teksten over, med begrunnelse:

- Rasterformatene er PNG, JPEG, GIF og WEBP. GIF er med for paritet med
  editorens opplastingsdialog og `.slaids`-import; to dører inn til det samme
  assetlageret skal ikke ha hver sin liste over hva som er lov.
- **AVIF gjenkjennes, men lagres ikke i agentveien.** Størrelsen ligger i en
  `ispe`-boks som hører til ett av flere items i containeren, og velger man feil
  item, får man feil størrelsesforhold. Til det er parset ordentlig, er nei
  bedre enn et bilde vi har gjettet formen på. Editoren tar fortsatt imot AVIF,
  fordi nettleseren dekoder det der.
- SVG saneres uansett hvilken dør den kom inn gjennom, ikke bare i
  `create_svg_asset`. En SVG lastet opp som fil er den samme filen som en SVG
  postet som markup, og skal møte de samme reglene. Det er `assetIngress.ts` som
  gjør det sant for editoren og `.slaids`-import også – se «Én dør inn til
  assetlageret».

#### CSS i SVG

`<style>` lagres ikke. Et CSS-dokument kan ikke valideres til den standarden
resten av sanitiseringen holder uten en ekte CSS-parser: `url` kan skrives med
escapes slik at bokstavene aldri står der, og funksjoner som `image-set()` tar
en URL som en ren streng uten `url()` rundt. Å etterligne en CSS-parser med
mønstre er hvordan det forrige hullet oppsto.

Elementet fjernes og rapporteres, slik alt annet denne filen ikke kan gå god
for behandles – ikke avvises. Illustrator, Inkscape, matplotlib og D3 legger
alle ved en `<style>`-blokk, og en fil fra verden skal fortsatt kunne lagres.
Prisen er at stilingen som lå der ikke overlever, og `report.removedElements`
er det som sier fra, slik at en figur som kommer tilbake ustylet aldri er en
stille overraskelse.

`style`-attributtet lever videre, med en verdikontrakt som kan håndheves: ingen
CSS-escapes, og bare funksjoner fra en allowlist – `url()` inn i samme dokument,
farge-, `calc`-, transform-, basisform- og filterfunksjoner. Alt annet avvises.
Attributter som holder tekst (`aria-label`, `id`, `class`, `lang`) leses ikke
som CSS i det hele tatt: «Figur f(x)» er en etikett, ikke et funksjonskall.
Vanlige figurer – fill, stroke, opacity, font, transform, interne gradients,
filters og clipPaths – er uberørt.

#### Registrering er to skrivinger

Filen lagres først, dokumentet som peker på den etterpå. En feilet andre
skriving er ikke bevis for at serveren ikke skrev: Supabase kan committe raden
og miste svaret på veien tilbake, og en tilbakerulling som stoler på feilen
sletter da bytes den lagrede presentasjonen allerede peker på.

Svaret leses, ikke antas: står assetet i den lagrede presentasjonen, landet
skrivingen, og filen blir stående; står det ikke der, er filen ubrukt og kan
fjernes; er presentasjonen borte, kan ingenting peke på filen; kan basen ikke
leses heller, beholdes filen, og id-en kommer tilbake i
`details.retainedAssetId`. En ubrukt fil koster lagring, en manglende fil som en
slide peker på koster sliden. Filen slettes uansett sammen med presentasjonen.

#### Transportkontrakten er ikke runtime-skjemaet

`upload_asset` tar imot base64, tekst, `Uint8Array` og `Blob` in-process. Bare
de to første kan ligge i en JSON-forespørsel, så det publiserte JSON Schema-et
beskriver bare dem; REST oversetter sin egen binære form til bytes før den
kaller inn. Skjemaet genereres med `unrepresentable: 'throw'`, slik at en type
som ikke lar seg uttrykke i JSON Schema stopper genereringen i stedet for å bli
publisert som et tomt `{}` som lover ingenting og godtar alt.

#### Tekstformatet er en grense, ikke en oversettelse

`src/agent/text.ts` er det eneste stedet ProseMirror/Tiptap-JSON møter
agentkontrakten. En agent sender navngitte blokker – `paragraph`, `heading`,
`quote`, `bullets`, `numbered` – med spans som er tekst, et linjeskift eller en
citation med reference-ID-er. Alt er Zod-validert, og objektene er strenge, så
en feilskrevet nøkkel er en avvisning og ikke et felt som ikke gjør noe.

Bevisst ikke markdown: en markdown-parser er en andre, uformell grammatikk med
egne kanttilfeller, og feilene den gjør er stille – feil struktur, ikke en feil.

Et bilde som står inne i teksten er en blokk til: `image`, med `assetId` til en
fil presentasjonen allerede har. Se «Bilder inne i teksten» under.

To ting formatet ikke kan uttrykke, og hva som skjer med dem:

- **Struktur editoren kan lage og formatet ikke kan** – tabell, kodeblokk,
  nøstet liste. Lesing gir en `unsupported`-blokk som navngir
  noden og bærer teksten dens, slik at en agent ser at noe er der og at det ville
  bli erstattet. Den er ikke en del av det en agent kan *sende*: å finne på en
  skrivevei for en form formatet ikke modellerer er der stille ødeleggelse
  begynner.
- **Nummeret på en citation.** Citationen lagrer ID-er; nummeret utledes av
  første forekomst gjennom hele dekket ved rendring. En agent skriver ID-er og
  leser ID-er tilbake. Citationer som havner inntil hverandre slås sammen på vei
  inn, akkurat som i editoren, slik at det som måles er det som tegnes.

`href` er protokollbegrenset i selve skjemaet (http, https, mailto). Den statiske
rendereren lager en ekte `<a href>` av en link-mark, så en `javascript:`-lenke må
avvises før den blir et dokument – ikke etterpå.

Justering hører til linja, ikke til teksten, og følger derfor blokken: `align` på
et avsnitt, en overskrift eller et bilde, og `align`/`titleAlign` på operasjonene
som setter en tittel. Utelates den, beholdes justeringen tittelen allerede hadde –
en agent som er bedt om å endre ordene har ikke bedt om å midtstille dem tilbake
til venstre.

#### Bilder inne i teksten

Et bilde kan stå på to steder, og de er to forskjellige ting. Det ene er hele
sonens innhold: `set_zone_asset`, der bildet fyller sonen ut til kantene og
beskjæres, og `set_image_focus`/`set_image_caption` bestemmer utsnittet og
teksten over det. Det andre er en figur som står mellom avsnittene i et
tekstfelt, og *den* er en blokk i tekstformatet:

```json
{ "type": "image", "assetId": "as_…", "alt": "Figur 1", "widthPercent": 60, "align": "center" }
```

Fire ting gjør dette til én modell og ikke to:

- **Det er editorens egen node.** Blokken oversettes til `slaidsImage` med de
  samme attributtene editorens innsettingsknapp skriver, og
  `src/domain/richdoc.ts` er det ene stedet de attributtene leses – av den
  statiske rendereren, av den hodeløse fit-estimatoren og av tekstformatet.
  Det er dét som gjør at `delete_asset` teller bildet som bruk, at en
  duplisering peker kopien på kopiens egen fil, og at import og paste
  remapper den, uten at noen av dem trengte å lære en agentspesifikk
  referanse å kjenne.
- **Aldri bytes i tekstformatet.** Blokken navngir en fil som allerede ligger i
  presentasjonen; `upload_asset` og `create_svg_asset` er fortsatt de to eneste
  dørene bytes kommer inn gjennom. Derfor krever det ingen `assets:write` å vise
  en fil som allerede finnes: ingenting skrives til, leses fra eller fjernes fra
  fillageret, og en referanse til en fil er en helt vanlig redigering av
  dokumentet. Å legge filscopet på `set_zone_text` ville gitt hver eneste
  tekstendring rett til å fylle lageret.
- **Filen må være dekkets egen.** `assetId` slås opp i presentasjonens egen
  filliste (`unknownAssetIds`, samme utledning som `set_zone_asset` og
  `setImageAsset` bruker) *før* noen kommando kjører, så en id fra en annen
  presentasjon er `ASSET_NOT_FOUND` og ingenting lagres. Assets tilhører én
  presentasjon, så det finnes ingen egen regel for «en fil fra et annet dekk» –
  det er den samme sjekken.
- **Proporsjonene er filens, ikke kallerens.** Skjemaet har ingen `aspect`:
  høyden følger av `AssetRef`-ens `width`/`height`, som ble lest ut av
  bitstrømmen da filen ble lagret. Et forholdstall en kaller oppga ville vært en
  påstand, og en påstand er nøyaktig det som ville fått fit-målingen og den
  tegnede sliden til å være uenige. `widthPercent` er andelen av kolonnen –
  `INLINE_IMAGE_MIN_WIDTH_PERCENT`–100, standard 50 – så et bilde kan aldri bli
  bredere enn feltet rundt det.
- **Og en figur er alltid innelukket av feltet sitt.** `.rd-image-wrapper` er
  `max-height: 100%` i et felt med en bestemt høyde, så nettleseren tegner den
  aldri høyere enn feltet: «a figure can never be the cause of an overflow», som
  `slide.css` sier det. Estimatoren måler derfor `min(bredde / aspect,
  felthøyde)`. Bare det første leddet ville avvist et portrettfotografi ved
  *enhver* bredde – taket er det samme ved enhver bredde – for innhold den ekte
  rendereren tegner helt fint. Taket er hele feltets høyde og ikke plassen som
  er igjen under blokkene over, fordi det er dét en prosentandel regnes mot: en
  linje over en fylt figur flyter over med nøyaktig sin egen høyde. Inne i et
  listepunkt eller et sitat finnes taket ikke, fordi prosenten der regnes mot en
  `auto`-høyde, og figuren er da så høy som proporsjonene gjør den.
  Det som avvises er altså teksten rundt figuren, ikke figuren:
  `CONTENT_DOES_NOT_FIT` med sonens rect og overflow, akkurat som for mye tekst,
  og løkken agenten kjører er den samme – bare med bredden som ett av det som
  kan kortes ned.
- **To målinger av det samme spørsmålet må sjekkes mot hverandre, ikke
  resonneres om.** Den hodeløse estimatoren gater hvert agentkall og
  DOM-målingen gater editoren; der de er uenige blir en slide enten avvist selv
  om den tegnes perfekt, eller godtatt selv om den klippes – og ingen av delene
  sier fra. Figuren var nettopp et slikt sted. `src/render/fitParity.test.ts`
  sammenligner derfor estimatet med `scrollHeight - clientHeight` i en ekte
  Chromium, på den samme markupen `DeckPageView` tegner.

#### Revisjon er ikke en ny lås

`src/domain/revision.ts` er en kort digest av dokumentet. `get_presentation`,
`inspect_slide` og enhver mutasjon svarer med den, og enhver mutasjon kan ta imot
den som `expectedRevision`.

Den erstatter ikke den optimistiske låsen i repository-laget og er ikke en andre
lås ved siden av den. De dekker to forskjellige vinduer:

- repositoryets `version`-guard dekker øyeblikket mellom lasting og skriving inne
  i én operasjon. Det er den som avgjør om en skriving lander.
- revisjonen dekker det mye lengre vinduet mellom at en agent *leser* og
  *bestemmer seg*. En agent kan inspisere en slide, tenke, og komme tilbake et
  minutt senere; dokumentet den resonnerte om kan være borte da, og ingen
  skrivetidssjekk kan se det, fordi selve skrivingen er utledet av en helt fersk
  lesing.

Derfor sammenlignes en oppgitt revisjon mot dokumentet som nettopp ble lastet,
før noen kommando kjøres, og en mismatch er `CONFLICT` framfor en overskriving.
Digesten regnes over dokumentet slik det *lagres* – nøkkelrekkefølge ignoreres,
og `undefined` behandles som JSON behandler det – slik at revisjonen en mutasjon
svarer med er den samme som neste lesing gir.

Selve skrivingen er i tillegg alltid låst mot revisjonen operasjonen leste, ikke
bare når kalleren ba om det: to samtidige agentkall kan begge passere sin egen
forhåndssjekk, og da er det skrivingen som må hindre at den andre lander oppå den
første. `SlaidsRepository.savePresentation` tar derfor en valgfri `SaveGuard`,
og begge implementasjonene måtte gjøre noe for å holde den:

- **Dexie** har ingen versjon å låse mot og sammenligner i stedet mot det lagrede
  dokumentet inne i den samme `rw`-transaksjonen som skriver. Uten transaksjonen
  er det ingen lås: begge kan lese, begge kan bli enige om at dokumentet er det
  de lastet, og den andre `put`-en vinner likevel.
- **Supabase** har en versjon, men *hvilken* versjon er hele poenget. Raden har
  én versjon, og `knownVersions` flytter seg framover på hver skriving. Det er
  riktig for editorens autolagring, som eier dokumentet og alltid lagrer det
  nyeste den har – og feil for en vaktet lagring: to operasjoner leser versjon 1,
  den første lagrer og etterlater kartet på 2, og den andre ville da voktet sitt
  versjon-1-dokument med versjon 2 og overskrevet den første. Guarden slås derfor
  opp mot versjonen *den navngitte lesingen* kom fra. En vakt en senere skriving
  kan friske opp, er ingen vakt.

Begge veier er den samme atomiske betingede skrivingen i basen – `.eq('version',
…)` i UPDATE-en, eller sammenligningen inne i IndexedDB-transaksjonen – aldri en
ubevoktet les-så-skriv.

Editorens autosave sender ingen `SaveGuard`, men skriver likevel ikke ubetinget:
den er låst mot det *dette lageret sist så* – `knownVersions` i Supabase,
`knownRevisions` i Dexie – og hver av dens egne skrivinger flytter betingelsen
framover. Én fane lagrer derfor så ofte den vil, mens en fane som sitter på en
eldre kopi blir avvist og må lese på nytt. Det er ikke bare tekst som står på
spill: en nyere lagret versjon kan ha *slettet* filer den eldre kopien fortsatt
peker på (bildeoptimalisering erstatter filer og fjerner det ingenting viser),
og en stale skriving ville dermed etterlatt et lagret dokument som navngir filer
som er borte. Betingelsen er lagerets egen nettopp derfor: den kan ikke være
avhengig av at hver kaller husker å be om den.

#### Fit-feil er handlingsbare

En avvisning bærer `slideId`, `nodeId`, `overflow`, sonens `rect` og `subject`
(`zone-content` eller `slide-title`). Kommandoene fyller inn det de vet;
agentlaget fyller inn det bare kalleren visste, og overstyrer aldri en `rect`
kommandoen selv oppga: målte den mot en subsone som ikke finnes i dokumentet
ennå, er det den som gjelder, ikke sonen slik den står nå. Det er dét som gjør løkken
`set_zone_text → CONTENT_DOES_NOT_FIT → kortere tekst → set_zone_text` mulig uten
gjetting: overflow sier hvor mye som ikke fikk plass, rect hvor mye plass det var.

#### Atomisitet uten transaksjon

Domenekommandoer er rene: de tar en presentasjon og returnerer en ny. En
sammensatt operasjon som `set_zone_card` (konverter, del i subfelt, sett
korttittel, sett farge) kjeder dem i minnet med `applySteps` og lagrer én gang.
Feiler et hvilket som helst steg, ble ingenting lagret – ikke fordi det rulles
tilbake, men fordi det aldri ble skrevet.

`applySteps` gjør *lagringen* atomisk, ikke *målingen*: hvert steg er fortsatt
en egen kommando med sin egen fit-guard, så en mellomtilstand blir målt på egne
premisser. Det er som regel riktig, og nøyaktig én gang er det galt – når to
spørsmål gjelder det samme rektangelet. Retning, forholdstall og antall subfelt
er et slikt tilfelle: to subfelt over hverandre kan være for lave for en figur
to subfelt ved siden av hverandre bærer fint, så «sett antallet» etterfulgt av
«sett retningen» kommer aldri fram – det første steget avvises på veien, og
måltilstanden er ikke bare tungvint, den er uoppnåelig. Svaret er ikke å slå av
guarden for mellomtilstanden, men å la kommandoen dekke hele spørsmålet:
`setBodyLayout` tar alle tre og måler én gang, slik `updateSplit` alltid har
gjort for en splitting. `setSubfieldCount`, `setBodyAxis` og `setBodyWeights` er
den samme kommandoen med ett av feltene fylt ut, og editoren – som endrer én
ting av gangen – bruker dem uendret.

#### Fase 3: REST, tokens, scopes og audit

`src/server/agent/` er transportlaget, og `api/agent/v1.ts` er Vercel-inngangen
til det – seks linjer som leser `process.env` og kaller inn. Alt som *bestemmer*
ligger i `src/server/agent/`, injisert inn i `handleAgentRequest`, slik at «REST
er tynt» er en egenskap ved koden: filen kan ikke nå en database, en klokke
eller en miljøvariabel på egen hånd.

```
GET  /api/agent/v1                    hva dette er, og hvor katalogen ligger
GET  /api/agent/v1/operations         katalogen, fra describeOperations()
POST /api/agent/v1/operations/<navn>  én operasjon
```

**Hvordan de tre adressene finner fram.** Filnavnet er hele ruten: én statisk
funksjon på `/api/agent/v1`, og alt under den kommer inn gjennom en eksplisitt
rewrite i `vercel.json` (`/api/agent/v1/:__slaidsPath*`). Det er ikke en
stilpreferanse. En `[...path]`-catch-all ble utvidet av plattformen, utenfor
repoets syn, og det den faktisk dekket var ett ledd: katalogen svarte, mens
`/api/agent/v1/operations/<navn>` fikk Vercels egen tekst-404 og aldri nådde
`serveAgentApi`. Ruting som står skrevet i repoet kan testes; ruting som utledes
av et filnavn kan bare observeres i produksjon.

En rewrite kan ikke bære ekstra ledd inn i en statisk funksjon, så den bærer dem
som en query-parameter – plattformens egen oppførsel for en `:param*`-kilde.
`agentApiUrl` i `src/routing.ts` setter adressen sammen igjen *og fjerner
parameteren* før ruting: query-strengen er operasjonsinput for en råopplasting,
og et felt plattformen la til ville blitt avvist av et strengt skjema.
`src/server/agent/deployment.test.ts` går den veien en adresse med to ledd
faktisk går –
`vercel.json` kompilert med Vercels egen `convertRewrites`, videre inn i
funksjonens URL, gjennom ruteren og ut som operasjonens eget svar.

Katalogen er ikke en andre, håndholdt kopi av kontrakten: navn, summary, JSON
Schema og `requiredScopes` kommer alle ut av operasjonene selv. Alt er `POST`,
også lesingene – argumentene er ett objekt med ett strengt skjema, og å dele dem
mellom query-streng og kropp ville gjort kontrakten til to kontrakter.

**Scopes ligger på operasjonen, ikke i transporten.** `defineOperation` krever
feltet, så en operasjon lagt til senere kan ikke arve «det minst privilegerte
tokenet har» ved å tie. `registry.test.ts` holder den andre halvdelen: en
mutasjon må be om et skrivescope, en lesing må ikke, og `sharing:write` tilhører
nøyaktig én operasjon. `handler.test.ts` genererer én test per operasjon per
påkrevd scope, så flaten er dekket den dagen den vokser.

`set_sharing` og `get_sharing` finnes fordi et scope som ikke gjelder noe ikke
er håndhevet. Publisering går gjennom den samme `SharingRepository` editoren
bruker, med den samme sanerte snapshotbyggeren, og publiserer dokumentet slik
det er *lagret* – en agentmutasjon er lagret før den svarer, så det finnes ingen
ulagret editor å komme foran. Uten en offentlig backend er svaret
`SHARING_UNAVAILABLE`, aldri en lenke som ser levende ut.

De to retningene er bevisst asymmetriske, og asymmetrien *er* sikkerheten.
Publisering er vaktet, fordi et snapshot er et bilde av én bestemt versjon.
Tilbaketrekking er det ikke: den leser ingenting og sjekker ingen revisjon, fordi
verken en `expectedRevision` som er blitt gammel mens agenten tenkte, eller et
dokument som ikke lar seg lese, skal kunne holde en offentlig lenke i live.
Repositoryet tar det samme valget, av den samme grunnen.

**Tokens.** 32 bytes fra plattformens CSPRNG, generert i eierens egen nettleser
og vist én gang; det som lagres er SHA-256. Ingen server holder noen gang et
brukbart token, heller ikke den som laget det. Oppslaget er en indeksert likhet
på hashen, så det finnes ingen hemmelighetssammenligning i JavaScript å lese
timing ut av — og ingen grunn til salt eller work factor, siden inndataene er
256 bit uniform tilfeldighet. Modellen ligger i `src/persistence/agentTokens.ts`,
delt mellom nettleseren som lager tokens og serveren som sjekker dem, fordi to
kopier av «hva er et token» er én kopi for mye.

Manglende, feilformet, ukjent, tilbakekalt og utløpt gir alle det samme 401-et
med den samme setningen. «Dette tokenet finnes, det er bare trukket tilbake» er
noe bare eieren skal få vite, og et endepunkt som sier det svarer på spørsmål på
vegne av den som stjal tokenet. Eieren får det i auditen i stedet.

**Auditen** er én rad per autentisert kall – alle, ikke bare operasjonene:
katalogoppslag (`index`, `catalogue`) og forespørsler til en ukjent adresse
(`unknown_route`) også, fordi et stjålet tokens første trekk er å spørre hva det
får lov til. Formen er lukket: `audit.ts` bygger raden, og hvert felt er en
skalar. Det finnes ingen vei fra en forespørselskropp til en
lagret rad, fordi ingenting her tar imot en. Tabellen har ingen kolonne
slideinnhold, filbytes eller payloads kan havne i – §44 ber om den
tilbakeholdenheten, og et skjema uten et sted å putte dem er hvordan den
overlever at noen har dårlig tid. Et *gjenkjent* token som avvises skrives ned
med grunnen (`TOKEN_REVOKED`, `TOKEN_EXPIRED`, `OWNER_INACTIVE`); et token ingen
har sett før gjør det ikke, og heller ikke et token for noen som ikke er
Slaids-bruker, siden det ikke er noen å tilskrive raden og en uautentisert
skriving er en måte å fylle noen andres tabell på.

**Binærtransport.** `multipart/form-data` parses av plattformens egen parser
(kroppen pakkes tilbake i en `Response` og `formData()` gjør jobben – en
håndskrevet multipart-parser er et format med flere kanttilfeller enn det ser
ut), og alt som ikke er JSON eller multipart er selve filen, med feltene i
query-strengen. Begge ender i `{ encoding: 'bytes' }` før Agent Core kalles.
Transportlaget har ingen liste over hvilke operasjoner som tar imot en fil:
sender du bytes til en operasjon uten `content`-felt, er det det strenge skjemaet
som sier nei.

**Statuskodene** er en total `Record` over hver eneste feilkode. En ny kode
stopper byggingen her til noen har bestemt hva den betyr over HTTP; en
default-gren ville stille svart `500` på en ny fit-feil, som en agent leser som
«serveren er ødelagt» i stedet for «forkort teksten». Skillet mellom `400` og
`422` er dét den er til for: «du sendte tull» mot «Slaids sa nei».

**Serverklienten holder en secret key og går forbi row level security.** Derfor
gjør `SupabaseSlaidsRepository` to ting når den er pinnet til en eier: `owner_id`
kommer fra pinnen i stedet for fra `auth.getSession()`, og hver spørring
filtreres på den. Filteret RLS ville lagt på må skrives ned når RLS er omgått,
ikke antas. I nettleseren finnes ingen pin, ingen filter legges til, og RLS er
fortsatt det eneste som bestemmer. Pinnen er alltid prinsipalets eier, fra en
verifisert legitimasjon – aldri et felt i forespørselen – og
`src/server/agent/multiUser.test.ts` kjører hele produksjonskoblingen
(`wireAgentApi`) mot én felles database med flere brukere og bekrefter at én
bruker verken kan lese, endre eller slette en annens presentasjoner, mapper eller
filer over REST eller MCP.

`readAgentApiConfig` nekter å starte hvis nøkkelen også finnes under et
`VITE_`-navn. Da ligger den allerede i nettleserbundelen, og det eneste riktige
svaret er å rotere den – ikke å starte som om den ikke gjorde det. Uten
konfigurasjon svarer API-et `503` og navngir variabelen som mangler: en server
har ingen IndexedDB å falle tilbake på, så det finnes ingen lokal modus å velge
stille.

#### Funksjonen deployes som én fil, ikke som kildetreet

Vercel kompilerer hver `.ts`-fil for seg og lar Node løse importene mellom dem.
TypeScript skriver modulnavn ut ordrett – det har aldri skrevet dem om – og
Nodes ESM-resolver har verken filtypegjetting eller index-oppslag. En
`api/`-fil som importerer `src/server/agent` direkte er derfor en fil som
typechecker, linter, består alle testene, deployer grønt, og svarer
`ERR_UNSUPPORTED_DIR_IMPORT` på hver eneste forespørsel. Å stave ut filnavnet
flytter bare feilen én import dypere ned, siden hele `src/` er skrevet
ekstensjonsløst.

`vite.agent-api.config.ts` bygger derfor Agent Core og REST-laget til én fil
uten en eneste relativ import igjen; bare `zod` og `@supabase/supabase-js` står
igjen som bare specifiers, som Node og avhengighetssporingen håndterer.
`scripts/check-agent-bundle.mjs` importerer resultatet i vanlig Node og kaller
det som en del av byggingen – nøyaktig den veien som var brutt – så feilen
stopper i byggingen i stedet for i produksjon.

`src/server/` importeres aldri fra resten av `src/`, og `boundary.test.ts`
håndhever det. Feilen ville vært stille: en import fra en UI-fil ville kompilert,
bestått hver test, og dratt hele operasjonsregisteret og statustabellen inn i
bundelen alle besøkende laster ned.

#### Fase 4: MCP over den samme inngangen

MCP ligger på `POST /api/agent/v1/mcp` – i den samme Vercel-funksjonen, med det
samme tokenet og den samme auditen. Ikke som en besparelse, men fordi alt rundt
det faktisk *er* det samme; det som skiller ligger i `src/server/mcp/`.

**Transporten er Streamable HTTP i revisjonen `2025-06-18`, tilstandsløs.** Én
JSON-RPC-melding per POST, svaret som `application/json` på den samme responsen.
Det som er utelatt er utelatt med vilje, ikke uferdig:

- **ingen SSE-strøm.** En server åpner en for notifikasjoner, progresjon og
  spørsmål den selv stiller. Slaids sender ingen av delene – hver operasjon er
  ett kall med ett svar – så en strøm ville vært en åpen forbindelse uten noe å
  si. `GET` svarer `405`, som er nøyaktig det spesifikasjonen ber om fra en
  server uten strøm.
- **ingen sesjon.** Ingen `Mcp-Session-Id` deles ut, så det er ingen å gjenoppta
  og ingen å avslutte (`DELETE` er `405` av samme grunn). Tokenet er identiteten
  på hver melding, og den eneste tilstanden mellom to kall – hvilken lesing en
  skriving er gjort mot – ligger allerede i presentasjonens `revision`. Det er
  dét som gjør endepunktet riktig på en plattform som kan svare på to meldinger
  fra to kalde instanser.
- **ingen batcher.** Fjernet fra protokollen i 2025-06-18-revisjonen. En array er
  derfor ikke en batch vi avslår, det er en meldingsform som ikke finnes lenger,
  og å si det er mer nyttig enn å kjøre det første elementet i den.

**Bare én revisjon annonseres, og det er den som er implementert.** Listen var en
stund lengre, og det var en feil snarere enn raushet: `2025-03-26` ville lovet en
klient at endepunktet tar imot JSON-RPC-batcher, som det avviser, og `2024-11-05`
ville lovet den gamle HTTP+SSE-transporten med et eget SSE-endepunkt og et eget
POST-endepunkt, som ingen av delene finnes her. En klient tror på det den får, og
går i gang med å bruke det. Så `negotiateProtocolVersion` svarer aldri med noe som
ikke står i `SUPPORTED_MCP_PROTOCOL_VERSIONS`, `MCP-Protocol-Version` valideres mot
den samme listen, og en manglende header leses som den ene revisjonen serveren har –
ikke som spesifikasjonens `2025-03-26`-fallback, som ville vært den samme løgnen én
gang til. En nyere klient forhandler seg ned; `interop.test.ts` viser den offisielle
klienten gjøre nøyaktig det.

**`Origin` valideres**, som Streamable HTTP krever mot DNS rebinding, og
valideringen er å avvise enhver forespørsel som bærer en.

Den nærliggende sjekken – sammenlign `Origin` med forespørselens egen vert – er
verdiløs her, og verre enn verdiløs fordi den ser ut som beskyttelse. I angrepet den
skal stoppe er *begge* sider angriperens: siden serveres fra `evil.example`, DNS-en
for `evil.example` peker om til denne serveren, og nettleseren sender da
`Host: evil.example` sammen med `Origin: https://evil.example`. De matcher, og
forespørselen slipper gjennom. En sjekk som sammenligner en forespørsel med seg selv
beviser ingenting om den; det betrodde settet må komme fra et sted angriperen ikke
styrer.

Det stedet er vanligvis en konfigurert liste. Slaids trenger ingen, fordi det ikke
finnes en browser-origin å betro: **en MCP-klient er et program, ikke en side.** Den
offisielle SDK-en over Node, Claude Desktop, en editor, et skript – ingen av dem
sender `Origin`, og ingenting i Slaids' egen nettleserapp snakker med dette
endepunktet i det hele tatt. Den ærlige listen er den tomme, og å avvise enhver
`Origin` er den listen håndhevet. Det er dessuten den ene formen uten en
konfigurasjon en deploy kan glemme å sette og dermed åpne hullet igjen. Sjekken
kjører før kroppen leses, så en side aldri når en operasjon, langt mindre en som
skriver.

**MCP discovery er offentlig; Slaids-operasjoner er autentiserte og
scope-gatede.** Dette er den ene adressen i API-et der de to halvdelene møtes, og
derfor den ene adressen som autentiserer for seg selv. Hver REST-rute svarer
fortsatt `401` før den ruter noe som helst, og `tools/call` krever nøyaktig det
tokenet og de scopene et REST-kall krever – det som er åpent, er at en klient kan
håndhilse og lese verktøykatalogen *før* en eier har gitt den et token.

Det er ikke en høflighet, det er rekkefølgen en klient bygges i. En egendefinert
MCP-app i ChatGPT skanner serveren for verktøy når appen opprettes, og lagrer den
katalogen med appen – før, og uavhengig av, at en sluttbruker kobler på kontoen
sin. En server som svarte `401` på `initialize` fikk dermed publisert en app med
tom verktøyliste: integrasjonen koblet seg opp og tilbød ingenting. Den samme
rekkefølgen finnes i enhver «skann serveren, koble på kontoen etterpå»-klient og i
inspektørverktøyene folk feilsøker med.

MCP-spesifikasjonen står ikke i veien for dette. Autorisasjon er **valgfritt** der
(«Authorization is OPTIONAL for MCP implementations») og ligger på
*transportnivå*, så en server kan beskytte noen forespørsler og ikke andre. Det
spesifikasjonen låser, er *svaret* når en forespørsel trenger et token og ikke har
et: `401` for «authorization required or token invalid», `403` for manglende
scopes. Slaids svarer nøyaktig det – `401` med `WWW-Authenticate` på transporten,
ikke en JSON-RPC-feil inne i en `200`, for det er 401-et en klient med et utløpt
token trenger å se for å gå og hente et nytt. Slaids implementerer ikke OAuth, og
`WWW-Authenticate` bærer derfor ingen `resource_metadata`: et agenttoken er en
delegasjon eieren lager i biblioteket og limer inn i klienten, ikke noe en klient
kan gå og skaffe seg.

To ting gjør at dette ikke er et hull, og begge er egenskaper ved koden:

1. **Bare meldinger som ikke kan nå et dekk er offentlige.** `METHOD_ACCESS` i
   `src/server/mcp/server.ts` er en total avbildning over metodene serveren
   implementerer, og dispatch-switchen er uttømmende over nøklene dens – så en
   metode kan ikke implementeres uten å bli klassifisert, og ikke klassifiseres
   uten å bli implementert. En håndholdt liste over «offentlige metoder» ved
   siden av en switch er nøyaktig den andre kontrakten dette laget er bygget for
   å unngå, og den ville gått galt den stille veien: en metode lagt til i
   switchen og glemt her, født offentlig.

   `tools/call` er den eneste metoden som når `invoke.ts`, og altså den eneste
   som kan lese eller endre noe. `initialize`, `ping` og `tools/list` svarer ut
   av registeret alene: katalogen kompileres av operasjonsdefinisjonene i
   bundelen – navn, beskrivelse, JSON Schema, påkrevde scopes – så den er de
   samme bytene for hver kaller og for ingen. En notifikasjon, et løst svar og en
   ødelagt konvolutt er offentlige *ved konstruksjon* og ikke ved oppramsing:
   `dispatchMcpMessage` kvitterer for hver av dem uten å dispatche noe i det hele
   tatt. En metode serveren ikke har svarer fortsatt `-32601` til hvem som helst,
   fordi listen i avvisningen er de fire navnene spesifikasjonen alt publiserer –
   og fordi klienter spør etter `resources/list` uansett hva serveren annonserte,
   der et `401` ville lest som «hele denne serveren er stengt».

2. **Et token som *er* sendt, verifiseres alltid** – uansett metode. At discovery
   er åpent handler om en klient som ennå ikke har fått et token, aldri om en
   klient hvis token er trukket tilbake eller utløpt; ellers ville en
   tilbaketrekking i stillhet blitt en nedgradering til anonym tilgang. Et dårlig
   token er derfor `401` på `initialize` også, og det revideres nøyaktig som REST
   reviderer det. En anonym melding skriver ingen auditrad i det hele tatt, av
   samme grunn som REST ikke skriver en for et token ingen har sett før: auditen
   er eierens, nøklet på tokenet som handlet, og her finnes ingen av delene.

At katalogen *kan* være offentlig er en påstand om innhold, ikke om tilgang, så
den holdes på plass som en påstand om innhold: `tools.test.ts` sjekker at verken
et navn, en beskrivelse, et skjema, en default eller et eksempel inneholder en
adresse, en e-post, en uuid, et tokenprefiks, et miljøvariabelnavn, et tabellnavn
eller en eier-id – og at `describeOperations()` og `mcpTools()` ikke tar
argumenter, så de ikke *kan* svare forskjellig for to kallere.
`discovery.test.ts` holder tilgangshalvdelen, og gjør det ved å ta repositoryet
bort: en installasjon der `contextFor` kaster svarer fortsatt på alle tre
offentlige metodene, og telleren viser at ingen av dem så mye som spurte etter
et. Broen mellom de to er at en anonym kaller og et token får nøyaktig de samme
bytene tilbake fra `tools/list`.

**Verktøykatalogen er operasjonskatalogen.** `mcpTools()` bygger den av
`describeOperations()`, den samme funksjonen REST-katalogen kaller: navn,
beskrivelse, JSON Schema og scopes er operasjonens egne. Prefikset `slaids_` er
et navnerom, ikke en del av navnet – en klient holder alle serveres verktøy i én
flat liste – og det bare navnet løses opp like godt, siden det er registeret som
avgjør hva som finnes. Annotasjonene utledes: `readOnlyHint` er `!mutates`, og
`openWorldHint` er usann fordi hver operasjon rører eierens egne dekk og ingenting
annet. `destructiveHint` er bevisst utelatt: å skille en sletting fra en
innsetting ville krevd et felt som ikke finnes på operasjonene, og å finne det opp
her som en liste over navn er nøyaktig den andre kontrakten dette laget er bygget
for å unngå.

Testen som bærer det er ikke at listene stemmer i dag, men at det ikke **finnes
ett eneste operasjonsnavn som streng** i `src/server/mcp/`. En håndskrevet liste
ville bestått den første testen og strøket på denne – og den ville uansett blitt
oppdaget først den dagen den manglet en ny operasjon.

**Paritet er én funksjon, ikke to nøye skrevne adaptere.**
`src/server/agent/invoke.ts` holder alt som skjer mellom «en kaller navnga en
operasjon» og «Agent Core svarte»: `authorizeOperation` (finnes den, og har
tokenet scopene den krever) og `performOperation` (kjør, og løft revisjonen ut av
svaret). Begge transportene kaller de to, i den rekkefølgen. Delingen i to er ikke
ryddighet: REST sjekker scopes *før* den leser kroppen, slik at en uautorisert
kaller ikke kan få serveren til å bufre megabyte for seg, mens MCP allerede har
argumentene når den kjenner verktøynavnet – de kom i den samme meldingen.
`parity.test.ts` går gjennom hver eneste operasjon over begge veier og
sammenligner svarene.

**En avvisning et verktøy kom fram til, er et resultat.** Manglende scope, stale
revisjon, noe som ikke finnes og innhold som ikke får plass kommer tilbake som et
verktøyresultat med `isError: true` og hele feilobjektet i
`structuredContent.error`, med den samme koden REST ville gitt. Det er dét som gjør
at modellen ser `CONTENT_DOES_NOT_FIT` og hvor mye som ble til overs, og kan korte
ned teksten – der en JSON-RPC-feil i de fleste klienter blir «verktøykallet feilet»
med det nyttige i et hjørne.

Streken går ved **om et ekte verktøy fikk bestemme**, ikke ved hvor alvorlig feilen
er. Et verktøy som ikke finnes (`UNKNOWN_OPERATION`) og argumenter som ikke passer
verktøyets publiserte skjema (`INVALID_INPUT`) er ikke noe Slaids veide og avslo –
ingenting kjørte, og ingenting kunne ha kjørt – så de er JSON-RPC-feil, sammen med
uparsbar JSON, en ukjent metode, en batch og `id: null`. Referanseimplementasjonen
klassifiserer nøyaktig de to første som `InvalidParams`, og å trekke streken et annet
sted ville gjort et skjemabrudd til noe som så ut som en vurdering. Feilobjektet er
det samme uansett – i `structuredContent.error` eller i `error.data` – så koden en
agent forgrener på er den samme begge veier og over begge transportene.
`NEVER_A_VALID_CALL` i `src/server/mcp/server.ts` er den ene listen som avgjør det.

**Konvolutten og metodenes parametre valideres hver for seg.** `jsonrpc.ts` svarer på
«er dette en velformet melding?», som er alt JSON-RPC har en mening om; MCP har mer.
`initialize` uten `clientInfo` er en gyldig JSON-RPC-forespørsel og en ugyldig
MCP-håndhilsning, og en `cursor` som er et tall er en klient som ber om side to og
ville fått side én av en server som bare ignorerte den. Så `requests.ts` leser hver
metodes parametre før noe dispatches, og en refusjon er en verdi der også.
`requests.test.ts` bruker spesifikasjonens egne skjemaer som orakel: alt leserne
godtar, godtar `@modelcontextprotocol/sdk` også.

**Auditen skiller ikke på transport.** Et `tools/call` skrives ned under
operasjonens eget navn, med statusen feilkoden ville hatt over HTTP – en
`CONFLICT` er 409 i auditen uansett hvilken vei den kom – så begge transportene
kan leses i én spørring, uten en ny kolonne og uten en migrasjon. Bare
protokolltrafikken har egne navn (`mcp:initialize`, `mcp:tools/list`).

**Protokollen er skrevet for hånd, og SDK-en er testens orakel.**
`@modelcontextprotocol/sdk` er en devDependency, aldri en runtime-avhengighet:
serversiden av den bygger på Nodes `IncomingMessage`/`ServerResponse`, mens
plattformen her gir en web-`Request` og venter en `Response`, og en tilstandsløs
Streamable HTTP-server er noen få titalls linjer uansett. Men en protokoll skrevet
for hånd er en protokoll validert mot vår egen lesing av spesifikasjonen, og det
er nøyaktig det som kan være galt. Så `interop.test.ts` starter en ekte
HTTP-server og kjører den offisielle klienten mot den: den validerer hver melding
mot spesifikasjonens egne skjemaer, så et feilformet `initialize`-svar eller et
verktøyskjema som ikke er et objekt stopper der i stedet for i den første
klienten noen prøver.

Til slutt: `scripts/check-agent-bundle.mjs` bygger verktøykatalogen inne i den
deployede bundelen, i vanlig Node, som en del av byggingen. Katalogen genereres
først når en klient spør, med `unrepresentable: 'throw'` – så en operasjon hvis
input ikke lar seg uttrykke i JSON Schema ville typechecket, deployet grønt og
svart 500 på den aller første `tools/list`. Nå stopper den i byggingen.

#### Fase 5: rendret preview

`render_slide_preview` gir en agent et PNG av én side i dekket, tegnet slik et
publikum ser den. Det er den ene tingen strukturell validering ikke kan svare
på: `validate_slide` sier om en slide er *lovlig*, ikke om den er god – om
blikket lander riktig, om et kort er knøttlite ved siden av nabokortet, om en
figur er beskåret på en måte tallene er helt fornøyde med. Løkken §44 ber om er
derfor `bygg → validate_slide → render_slide_preview → se → juster → rendre på
nytt`, og den er nå kjørbar.

**Det er den virkelige rendereren, ikke en til.** Markupen kommer fra
`DeckPageView` – den samme komponenten presentasjonsmodus, den delte visningen
og filmstripen tegner – inne i den samme `SlideRenderProvider`
`PresentationPlayer` bygger, under appens egne stilark, importert med `?inline`
fra `src/styles/`. Det finnes ingen geometri, ingen typografi, ingen fit-regel og
ingen layout i previewlaget: en regel som legges til i `slide.css` i morgen er i
previewet i morgen, uten at noen husker å oppdatere noe. `src/render/document.tsx`
eier bare *siden rundt* sliden, altså det nettleseren ellers får fra `index.html`
og `main.tsx`.

**Rasteriseringen er en ekte Chromium**, og alternativene ble vurdert og forkastet
med samme begrunnelse hver gang. En vektorrasterizer (resvg) kan ikke tegne HTML
i det hele tatt. En HTML-til-SVG-layoutmotor (satori, og dermed `@vercel/og`)
forstår et utsnitt av flexbox og ingen stilark, så previewet måtte uttrykkes på
nytt som inline-stiler den kjenner – som er nøyaktig den «separate
agentrendereren» §44 forbyr, og nøyaktig den som stille slutter å stemme med
editoren. Og å måle tekst uten en shaper er hvordan et preview ender med å være
uenig med fit-reglene det skal illustrere. Nettleseren er prisen for ekte visuell
paritet.

**`puppeteer-core` + `@sparticuz/chromium`, som vanlige avhengigheter.** Ingen
nedlasting ved kjøring, og ingen konfigurasjon på Vercel: pakken bærer sin egen
Chromium og pakker den ut i funksjonens `/tmp`. Binærene er brotli-blober som
leses via en sti utledet av `import.meta.url`, så *ingen importgraf nevner dem* –
`@vercel/nft` pakker JavaScript-en og ikke nettleseren, og resultatet ville
typechecket, bygget, deployet grønt og svart «the input directory does not exist»
på hver eneste preview. Derfor står de eksplisitt i `vercel.json`
(`includeFiles`), og `deployment.test.ts` håndhever det. Nettleseren gjenbrukes
per varm instans og startes på nytt hvis den er borte; å starte en per
forespørsel ville vært det meste av forespørselen.

**Driveren og nettleseren er pinnet sammen.** `puppeteer-core` er bygget mot én
bestemt Chrome-build, og `@sparticuz/chromium` *er* Chromium-versjonen – og følger
uttrykkelig ikke semver, så breaking changes kommer på patch-nivå. Ingen av pakkene
sjekker den andre, og et avvik feiler verken ved install, bygg eller oppstart: det
feiler på den CDP-kommandoen de to versjonene er uenige om, i produksjon, på én
kodevei. Det skjedde her én gang – `puppeteer-core@25.10.0` (Chrome 152) mot
Chromium 149, tre majorer fra hverandre, med alle tester grønne. Begge er derfor
pinnet uten `^`, og `browserVersions.test.ts` følger kjeden hele veien:
`package.json` → driverens eget mål → den installerte pakken → binæren, som blir
spurt hva den er. Den siste lenken er den som ikke kan diskuteres.

**Fontene hentes her, ikke i nettleseren.** Det opplagte – legge appens eget
`<link rel="stylesheet">` i dokumentet – virket, og kostet **tolv sekunder per
bilde**: en headless Chromium i en serverless-container henter stilarket og hvert
subset over en kald forbindelse, på hver side, fordi en sides HTTP-cache ikke er
noe neste invokasjon kan regne med. `src/render/fonts.ts` henter dem i stedet i
denne prosessen, én gang per varm instans, og baker dem inn som `data:`-URL-er.
Det tok tiden ned til rundt en tiendedels sekund – og gjorde en rendring
uavhengig av om en fontjeneste er nåbar i det øyeblikket. Bare
`fonts.gstatic.com` hentes fra: stilarket er et svar utenfra som navngir URL-er å
hente, som er formen på en request forgery, og en allowlist er svaret som ikke
er avhengig av at svaret oppfører seg. En familie som ikke kan hentes lenkes i
stedet, og `fontsReady: false` sier hva som skjedde framfor å fotografere
reservefonten i stillhet.

**Dokumentet henter ingenting og kjører ingenting.** Ingen script-tagg, statisk
markup, innbakte fonter, og en lagret SVG tegnet gjennom en `<img>` fra en
`data:`-URL – nøyaktig som i appen, så den kan ikke kjøre der heller. Bildene er
hentet *før* markupen bygges, fordi `renderToStaticMarkup` ikke kjører effekter:
en `useEffect`-basert URL-oppslag ville gitt et preview med «Laster figur …» der
figuren skulle vært. Det er dét `AssetUrlSource.resolveSync` er til for, og
`src/state/assetSources.ts` finnes fordi de to kildene nettleseren bruker drar
inn hver sin lagringsmekanisme – som ikke har noe å gjøre i modulgrafen til en
renderer som bare tegner en slide.

**Agent Core er fortsatt React-fritt.** Rendereren injiseres, på samme måte som
repositoryet og fit-sjekkerne: `src/agent/preview.ts` sier hva et preview *er*,
`AgentContext.preview` er der det kommer inn, og `src/render/` er
implementasjonen. En installasjon uten renderer svarer `PREVIEW_UNAVAILABLE` –
aldri et bilde av ingenting, og aldri en nest beste renderer som var lettere å
lenke. `PREVIEW_FAILED` er den andre halvdelen: nettleseren finnes, og dette
forsøket gikk galt. To koder fordi det er to forskjellige neste trekk.

**`src/server/` importerer `src/render/` fra nøyaktig én fil** –
`src/server/agent/index.ts`, deployment-sømmen der alle de andre injeksjonene
også blir virkelige. Hullet i veggen er med vilje, og `boundary.test.ts` spikrer
det til én fil og én retning: appen importerer aldri `src/render/`, og
`puppeteer-core` finnes ingen andre steder i `src/`. Klientbundelen er byte for
byte den samme som før fase 5.

**Bildet på ledningen er én verdi og to serialiseringer.** Operasjonen svarer med
et `AgentImage` – bytes, media-type og pikselstørrelse – og
`detachImage` i `src/agent/image.ts` deler svaret i «det JSON kan bære» og
«bildet». Den kalles fra `performOperation`, altså den ene funksjonen begge
transportene deler, så «det ligger et bilde i dette svaret» avgjøres én gang for
begge:

- **REST** svarer med bildet: `200`, `Content-Type: image/png`, bytene som
  kropp, og operasjonen og revisjonen i `X-Slaids-*`. Et par hundre kilobyte
  base64 inne i en konvolutt kalleren må pakke opp igjen er ikke en tjeneste. Hele
  det strukturerte svaret er ett `Accept: application/json` unna, med bildet som
  base64 i feltet operasjonen la det i – så ingenting en agent kan lese over MCP
  er utilgjengelig over REST.
- **MCP** svarer med en `ImageContent`-blokk, som er base64 pluss en media-type.
  Det er *den* blokken en klient gir videre til en multimodal modell; de samme
  bytene limt inn i en tekstblokk er en halv megabyte tegn den leser som tegn.
  `structuredContent` beskriver bildet og gjentar det ikke: bytes der ville vært
  en andre kopi i alt som logger JSON. `interop.test.ts` kjører den offisielle
  SDK-en mot en ekte socket, så blokkens form valideres mot spesifikasjonens eget
  skjema framfor mot vår lesning av den.

**Previewet er en lesing.** `presentations:read` alene holder, ingenting lagres,
og revisjonen svaret bærer er den lesingen bildet viser – så en agent kan rendre,
tenke, og skrive mot den samme revisjonen uten å bli fortalt av sitt eget
skjermbilde at den er utdatert. Auditen får én rad under operasjonens eget navn,
og radformen er fortsatt lukket: det finnes ingen kolonne bildet kunne havnet i.

**Adresseringen er `presentationId` + `slideId`**, der `slideId` er en slide,
en seksjon (forsiden er den første), eller id-en til en avledet referanseside – oppslaget
går mot `deckPages`, den samme sidemodellen presentasjonsmodus blar gjennom. En
id som ikke finnes gir `SLIDE_NOT_FOUND` med id-ene som *finnes*, slik
`inspect_slide` gjør. QR-siden er ikke med: den finnes bare mens delingen er på,
og `get_sharing` er det som svarer på om den gjør det.

**`scale`** er piksler per logisk enhet, `1` som standard (1600 × 900, det
publikum ser). Lavere er knappen som betyr noe for en agent, fordi et bilde er
tokens; hele skaleringen er rasterizerens `deviceScaleFactor`, så layouten skjer
alltid i det designrommet Slaids er definert i og bare samplingen endrer seg. En
CSS-transform ville i stedet lagt ut sliden i én størrelse og strukket resultatet,
som ikke er det noen ser.

Assetlageret har nå én dør, `src/domain/assetIngress.ts` – se «Én dør inn til
assetlageret» over. Editorens opplastingsdialog, `upload_asset`,
`create_svg_asset` og `.slaids`-import går alle gjennom den.

#### Fase 6: temaet, og hva som fortsatt mangler mot editoren

Temaet er nå agentstyrt: `get_presentation` bærer det, `set_theme` setter det, og
begge går gjennom de samme kommandoene og den samme fit-guarden som modalen. Se
«Tema» over for kontrakten. Sammen med det kom to hull som var i veien for at en
agent kunne *vedlikeholde* et dekk den hadde laget: `set_slide_has_title` (en
tittelsone kunne bare bestemmes idet sliden ble laget) og
`set_presentation_title` (navnet i biblioteket kunne bare settes ved
opprettelse). Begge retninger av `setSlideHasTitle` er fit-gatet: å fjerne
tittelsonen gir *denne* sliden mer plass, men en tittel kan sitere, og en
citation som forsvinner tar en referanses første forekomst med seg – da
renummereres citations på slides ingen har rørt. Se kommandolisten i
`fitGuard.ts`.

Sandkassen var det eneste stedet i flaten der en operasjons egen standardverdi
(`disposition: 'sandbox'`) la innhold et sted API-et ikke nådde: en agent kunne
sende innhold dit, men verken se det, hente det tilbake, kopiere det eller
kaste det. Fire operasjoner lukker det hullet, og ingen av dem legger
sandkasse-, fit- eller layoutlogikk i agentlaget – alt av det bor fortsatt i
domenekommandoene. `list_sandbox_items` leser hvert element med en stabil
`itemId` og innholdet i den samme vokabularen `inspect_slide` bruker for en
sone (`inspectContent`, delt av begge – én funksjon, ikke to som kan gli fra
hverandre); telling alene bor i `get_presentation` som `sandboxCount`, av samme
grunn `assetCount` gjør det. `place_sandbox_item`, `duplicate_sandbox_item` og
`delete_sandbox_item` er tynne innpakninger over `placeSandboxItem`,
`duplicateSandboxItem` og `deleteSandboxItem`: fit-gating (både den absolutte
plasseringssjekken og den globale citation-guarden), håndtering av en opptatt
målsone, atomisitet og `expectedRevision` er alt sammen kommandoenes egne,
uendret. De strukturelle operasjonene som allerede sendte innhold til
sandkassen (`split_zone`, `adjust_split`, `delete_zone`, `clear_zone`,
`set_zone_asset`) svarer nå også med `sandboxItemIds` – og `place_sandbox_item`
med `displacedSandboxItemId` – så en agent som nettopp forårsaket en
sandkasseplassering kan fortsette direkte i stedet for å lese sandkassen på
nytt bare for å finne id-en sitt eget kall utløste. Id-ene regnes ut ved å
sammenligne dokumentets `sandbox`-liste før og etter kallet
(`sandboxIdsAdded` i `src/agent/presentation.ts`), aldri ved at en
domenekommando begynner å returnere noe den ikke returnerte før.

Subfeltlayouten var det siste stedet der editoren kunne uttrykke en komposisjon
agenten ikke kunne: `set_zone_card` tok `subfieldCount`, men retningen var
alltid `y` og vektene alltid like, så to tekstkolonner *inne i* det samme kortet
måtte erstattes med to soner og et gap – som er en annen komposisjon, med to
bakgrunner i stedet for én. `adjust_subfields` lukker det, og gjør det med én
operasjon i stedet for to fordi retning, forholdstall og antall er ett spørsmål
mot det samme rektangelet: se «Atomisitet uten transaksjon» over for hvorfor
`setBodyLayout` måtte bli én kommando i domenet, og hvorfor det er den samme
kommandoen editorens tre knapper kaller. Agentlaget er en ren adapter: ingen
layout-, normaliserings- eller fit-logikk, bare `expectedRevision` inn og
`revision` ut. Paret er det samme ett nivå opp – `split_zone` lager
oppdelingen, `adjust_split` former den; `set_zone_card` lager kortet,
`adjust_subfields` former innmaten – og `inspect_slide` rapporterer begge nivåer
med hvert sitt navn (`axis`/`weights` for en splitting, `subfieldAxis`/
`subfieldWeights` for et kort), slik at ingen leser det ene som det andre.

Flytting av innhold var det siste hullet der agenten kunne nå målet, men ikke
uten å ødelegge noe på veien: `moveZoneContent` har alltid ligget i domenet, men
uten en operasjon over den måtte en agent tømme sonen og bygge innholdet opp
igjen et annet sted. Resultatet ser likt ut og er noe annet – content-id-en,
subfelt-id-ene, citationene og filreferansen er alle nye, så hver id agenten
holdt, inkludert de den nettopp hadde bestemt seg for å skrive inn i, peker på
noe som ikke finnes lenger. `move_zone_content` flytter i stedet selve
`ZoneContent`-objektet, og det er hele poenget: id-ene følger med, og en agent
kan skrive videre gjennom dem uten en ny `inspect_slide`. Svaret bærer derfor
målsonens identitet og subfelt-id-ene – og ingenting mer. Det siste er en
scope-grense og ikke bare en konvensjon: `presentations:read` og
`presentations:write` er uavhengige avkryssinger på et token, og domenet regner
en flytting til den sonen innholdet allerede står i som en lovlig no-op, så et
svar som *beskrev* innholdet ville gjort denne operasjonen til et
`inspect_slide` uten lesescopet. Å beskrive hva en sone inneholder hører hjemme
i lesingene; en mutasjon kvitterer med id-er, slik `set_zone_card` og
`adjust_subfields` allerede gjør.

Kilde og mål er to soner, og det avgjør kontrakten: `fromSlideId`/`fromNodeId`
og `toSlideId`/`toNodeId`, aldri et enslig `slideId` som leseren må gjette
tilhørigheten til. `toSlideId` er valgfri fordi «samme slide» er det vanlige,
men den er alltid utfylt i svaret. Av samme grunn sender agentlaget ingen
`slideId`/`nodeId` inn i `mutatePresentation`: de feltene er fallbacken for en
kommando som ikke sa hvilken sone den avviste, og med to soner i spill ville en
fallback merket en kildefeil med målsonen. `moveZoneContent` navngir i stedet
siden selv på hver eneste avvisning, og skiller nå «finnes ikke»
(`NODE_NOT_FOUND`) fra «finnes, men er delt» (`NODE_NOT_LEAF`) på begge sider –
en kaller som fikk den første som den andre ville lett etter en oppdeling som
ikke er der. Alt annet er kommandoens eget, uendret: målet må være en tom
bladsone, plasseringen måles absolutt mot målsonens rektangel, og en flytting
mellom slides som endrer hvilken referanse som forekommer først går gjennom den
globale fit-guarden – den kan gjøre en citation-pille bredere på en slide ingen
rørte.

Kopiering er den samme adresseringen med det motsatte løftet, og derfor en egen
operasjon. `copy_zone_content` tar de samme fire id-ene, kvitterer med den samme
kontrakten og møter de samme reglene: målet må være en tom bladsone, kopien
måles absolutt mot målsonens rektangel, og en kopi som gir en referanse en
tidligere første forekomst må gjennom den globale fit-guarden. Det siste gjelder
selv om kilden blir stående – en kopi *legger til* en citation-forekomst i
stedet for å flytte en, og en tidligere forekomst renummererer alt etter seg.

Forskjellen er id-ene, og den er hele grunnen til at dette ikke er et flagg på
`move_zone_content`: en flytting lover at content-id-en og subfelt-id-ene
overlever, en kopi må lage nye – to bladsoner med samme content-id er et ødelagt
dokument, og et subfelt skrevet fra to adresser er ett felt. `cloneContentWithNewIds`
spør derfor `bodyOf`/`withBody` om hvor kroppen ligger i stedet for å liste
innholdstypene som har en: en ren tekstsone er en `container` hvis payload *er*
en `CardBody`, så en liste over «de to korttypene» lot nettopp den dele
subfelt-id-er med kilden sin – i en kopi *og* i en duplisert slide. En operasjon som
noen ganger gjør det ene og noen ganger det andre er to operasjoner med ett
navn, slik `duplicate_slide` og `move_slide` er to, og `duplicate_sandbox_item`
og `place_sandbox_item` er det. Kilden blir stående bit for bit som den var,
assetreferansen fornyes ikke (en fil dupliseres ikke av å vises to steder), og
kopiens subfelt-id-er er de eneste id-ene agenten umulig kunne kjent på
forhånd – derfor står de i svaret, og en `inspect_slide` etterpå er valgfri.
Kvitteringen er fortsatt id-er og ingenting mer, og det betyr mer her enn i en
flytting: en kopi er den ene mutasjonen som kunne hatt en unnskyldning for å
beskrive innholdet sitt, og et skrivetoken skal fortsatt ikke kunne lese med
den.

Domenet fikk den samme behandlingen. `moveZoneContent` og `copyZoneContent` er
to eksporterte navn over én implementasjon (`transferZoneContent`) i stedet for
én kommando med et `copy`-flagg, og den ene semantiske forskjellen mellom dem
bor der: en flytting til sonen innholdet allerede står i er en lovlig no-op
(dokumentet er allerede i den tilstanden), mens en kopi dit er
`TARGET_OCCUPIED` – å svare `ok` på en kopi som aldri ble laget ville sendt
kalleren på leting etter et innholdsobjekt som ikke finnes. Agentlaget har ingen
gren mellom de to: én innpakningsfunksjon bygger begge operasjonene og får
domenekommandoen inn som argument, så det finnes ikke noe sted der en kopi kunne
få en flyttings semantikk.

Opprydding var det siste hullet der agenten kunne *lage* noe den ikke kunne
fjerne igjen. En agent som lastet opp en figur, plasserte den og senere byttet
den ut, etterlot en foreldreløs fil for alltid: `list_assets` viste den, og
ingen operasjon kunne ta den bort. Det samme gjaldt en referanse som ble lagt
inn og aldri sitert. `delete_asset` og `delete_unused_references` lukker begge,
og begge er tynne innpakninger over kommandoer domenet allerede hadde
(`removeAsset` og `deleteUnusedReferences`) – ingen ny opprydningslogikk i
agentlaget.

Det interessante er avvisningene, ikke slettingene. `delete_asset` skal aldri
kunne etterlate dokumentet med en referanse til en fil som ikke finnes, så
domenet nekter så lenge dekket viser filen – og «viser» betyr alle fire
måtene: som innholdet i en sone, inline i rik tekst, og hver av de to fra
innhold som ligger parkert i sandkassen. En sjekk på soneinnhold alene ville
sluppet gjennom nettopp den varianten editoren lager oftest. Sandkassen teller
med av samme grunn som den teller med i `deleteUnusedReferences`: parkert
innhold er uferdig arbeid, ikke slettet arbeid, og en fil slettet under det
ville brutt elementet i det øyeblikket det ble satt tilbake på en slide.

Feilen er `ASSET_IN_USE` (422 – forespørselen var forstått, og reglene sa nei),
og den bærer hvor mange steder filen vises, delt på slide/sandkasse og
soneinnhold/inline. Den navngir *ikke* sliden eller sonen, og det er en
scope-grense: `delete_asset` krever `assets:write` – speilbildet av
`upload_asset`, siden det er den samme autoriteten over den samme listen – og
det holder nettopp fordi operasjonen er innelukket i fillisten og aldri kan
fjerne noe fra en slide. Et token som bare får lagre filer skal ikke kunne
kartlegge et dekk det ikke har lesetilgang til ved å prøve å slette hver fil.
Tallene gjør avvisningen handlingsbar; adressene finner en agent med
`list_assets` og `inspect_slide`, som krever `presentations:read`.

Atomisiteten er to spørsmål, fordi det er to lagre. En avvisning rører ingen av
dem: `mutatePresentation` returnerer før dokumentet skrives, og filen berøres
først etterpå – så «verken presentasjonen eller assetlageret er endret» er sant
ved konstruksjon og ikke ved opprydding. En godkjent sletting skriver dokumentet
først og bytene etterpå, og det er den samme asymmetrien `storeAsset` snur den
andre veien: bytes ingen peker på koster lagring til presentasjonen slettes,
mens et dokument som peker på bytes som er borte koster sliden. Går den siste
skrivingen galt, står slettingen likevel – `fileRemoved: false` sier at det ble
liggende igjen en foreldreløs fil, aldri at referansen kom tilbake.

Flagget må komme fra lagringen selv, og det er skarpere enn det ser ut. I
Supabase er en filsletting to fjerninger – raden, så objektet – og en feilet
objektfjerning feller med vilje ikke kallet: raden er borte, som er det kalleren
ba om, og stien huskes for opprydningssveipet. «Husket» er et svakere løfte enn
det høres ut som på serveren: `agentContextFor` bygger et nytt repository per
forespørsel, så settet overlever ikke kallet, og sveipet rydder bare mapper til
presentasjoner som er slettet. Derfor returnerer `SlaidsRepository.deleteAsset`
en `boolean` i stedet for `void`, og `deleteAssetFile` leser den i stedet for å
utlede `true` av at kallet ikke kastet – ellers ville `fileRemoved: true` vært
en påstand om lagringen ingen har sjekket.

Delingen tåler dette uten et eneste ekstra kall, og det er verdt å si hvorfor:
`buildSharedSnapshot` tar bare med filer slidene faktisk viser, og en delt
presentasjon publiseres på nytt av den samme skrivingen som lagrer den. Et
asset som er slettbart er derfor per definisjon et asset det publiserte
snapshotet ikke lister, og en sletting kan ikke gjøre en delt lenke ødelagt.

`delete_unused_references` krever `presentations:write`, som `delete_reference`:
en referanse bor i dokumentet, ikke i fillageret. Kvitteringen er id-ene som
faktisk ble fjernet og ingenting mer – samme grense som for `move_zone_content`,
og den biter her: et svar som listet titler og forfattere ville vært en lesing
av dekket utført av en skriving. Et dekk uten noe å rydde svarer med en tom
liste og den samme revisjonen som før, så operasjonen kan kalles på rutine uten
å gjøre noen andres `expectedRevision` utdatert.

#### Fase 7: bibliotekets livsløp

Alt annet i agentflaten arbeider *inne i* ett dekk. Seks operasjoner arbeider på
dekket utenfra – `list_folders`, `create_folder`, `delete_folder`,
`move_presentation`, `duplicate_presentation` og `delete_presentation` – og de
lukker det siste hullet der en agent kunne lage noe den ikke kunne rydde opp i
eller organisere.

Ingen av dem er en ny implementasjon av biblioteket. Mappemodellen er
repositoryets egen (`listFolders`), flyttingen er domenekommandoen `setFolder`
som editoren nå også bruker, dupliseringen er den funksjonen bibliotekrutenettet
kaller, og begge slettingene er ett repository-kall hver. Det som *var* i veien
var at dupliseringen lå i `src/state/` og importerte nettleserens repository
direkte: den ble flyttet ned til `src/persistence/library.ts` og tar repositoryet
som argument, slik at editoren og agenten kaller den samme funksjonen med hvert
sitt. Den rene halvdelen – hva en kopi *er* – ligger i
`domain/presentation.ts` (`duplicatePresentationDocument`).

Det samme skjedde med *opprettelsen* av en mappe. Å lagre en mappe var alltid ett
repository-kall, men **hva en ny mappe er** – et trimmet navn som ikke kan være
tomt, en id fra domenets egen generator, tidspunktet den ble laget – sto inne i
`LibraryView`, der bare editoren kunne nå det. Det ligger nå i `createFolder` i
`src/persistence/library.ts`, ved siden av dupliseringen og av samme grunn: en
agent som skrev regelen om ville vært et andre svar på det samme spørsmålet, og
måten det går galt på er ikke at den ene knekker, men at den ene stille begynner
å godta `"   "` som mappenavn. `src/persistence/library.test.ts` håndhever det
mekanisk: `newFolderId` har nøyaktig én kaller i hele `src/`.

**Scope-grensen er tegnet per operasjon, og de seks er ikke like.**

- `list_folders` er `presentations:read`. `list_presentations` sier allerede
  hvilken mappe hvert dekk ligger i, så navnene er den manglende halvdelen av en
  lesing et lesetoken allerede har.
- `create_folder` er `presentations:write`, som er det minst privilegerte
  **eksisterende** scopet som faktisk dekker mutasjonen. En mappe er ikke en fil,
  så `assets:write` ville vært feil autoritet og delt ut filstoret på kjøpet;
  ingenting publiseres, så `sharing:write` er feil to ganger; og
  `presentations:read` er ikke en skriving i det hele tatt. En ny mappe er heller
  ikke en ny *slags* ting: det er beholderen `move_presentation` allerede
  arkiverer dekk i med nøyaktig dette scopet, så et token som får omorganisere
  biblioteket får nå også lage et sted å legge noe. Et eget mappescope ville vært
  en femte autoritet for én rad med et navn på, og hvert eneste token som finnes
  måtte utstedes på nytt for å bruke den. Kvitteringen er mappen selv, og den
  koster ingen leseautoritet: id-en er en Slaids nettopp laget, navnet er
  kallerens eget (trimmet), og tidspunktet er kallets. Ingenting i den lå i
  biblioteket før kallet, så det er ingenting i den å ha lest.
- `delete_folder` er `presentations:write`, og der er scopet ikke en høflighet,
  men en beskrivelse: å slette en mappe *skriver om hver presentasjon i den* og
  fjerner `folderId`-en som pekte på den. Det er en presentasjonsskriving, på så
  mange dokumenter som mappen holder. Det er også *bare* det – ingen bytes lagres
  eller hentes tilbake, så `assets:write` ville vært autoritet handlingen ikke
  bruker, og ingenting publiseres eller avpubliseres. Kvitteringen er id-en
  kalleren sendte og `deleted: true`: ikke mappens navn, og ikke hva som lå i
  den, fordi operasjonen ikke kan lese.
- `move_presentation` er `presentations:write` alene. Den skriver ett felt og
  svarer med de to id-ene kalleren selv sendte. En mappes *navn* er en lesing, og
  operasjonen returnerer aldri et – heller ikke i avvisningen for en mappe som
  ikke finnes, som bare bærer id-en kalleren oppga. En liste over de ekte mappene
  ville vært `list_folders` besvart uten scopet sitt.
- `duplicate_presentation` krever alle tre: `presentations:read`, fordi en kopi
  er en lesing av hele dokumentet og svarer med kopien slik `get_presentation`
  ville lest den – et token som får skrive, men ikke lese, skal ikke kunne lære
  et dekks tittel, slidetall eller struktur ved å kopiere det;
  `presentations:write`, fordi den lagrer et nytt dokument; og `assets:write`,
  fordi den lagrer en ny *fil* for hver fil kilden har. Det siste er speilbildet
  av regelen under og ikke et tillegg: er autoriteten som tar en fil ut av
  lageret `assets:write`, er det den samme som legger en inn, og en kopi legger
  inn like mange som kilden har. Uten det kunne et token nektet `upload_asset`
  likevel fylle lageret, én duplisering av et bildetungt dekk om gangen. Kravet
  er ubetinget, også for et dekk uten filer: scopes håndheves av transporten før
  operasjonen kjører, og Agent Core får aldri vite hvilke kalleren har, så et
  krav som var avhengig av kildens innhold ville vært et krav ingen katalog kunne
  publisere og ingen kaller kunne forutse.
- `delete_presentation` krever `presentations:write` **og** `assets:write`, fordi
  det er nøyaktig de to tingene den setter på klokken: dokumentet, og hver eneste
  fil lagret under det. Slettingen er bibliotekets egen – til søppelkassen (§ 21),
  der dekket kan gjenopprettes i `TRASH_RETENTION_DAYS` dager før det slettes for
  godt med filene – og scopene er dem den endelige slettingen bruker, deklarert
  på forhånd heller enn i det øyeblikket søppelkassen tømmes av et sveip ingen
  token holder. `delete_asset` trekker allerede den linjen – autoriteten som
  legger en fil inn er autoriteten som tar den ut – og å kaste et dekk er det som
  tar ut alle sammen, tretti dager senere.

`sharing:write` er bevisst ikke med i noen av dem. Det scopet finnes for at
vanlig redigering ikke skal kunne publisere et dekk til internett, og ingen av
disse publiserer noe: en sletting tar en publisert kopi *ned*, som er den trygge
retningen, og en kopi er aldri delt – delingsstatus bor på raden og arves aldri.
Å kreve det ville betydd at et token som får slette hvert dekk ikke får slette
det ene som tilfeldigvis er delt, og det er ingen beskyttelse, bare et dekk ingen
kan rydde bort.

**Slettesemantikken.** Operasjonen er ett kall til
`SlaidsRepository.trashPresentation`, vaktet mot lesingen den selv tok, og
ingenting går tapt i det kallet. Det som til slutt skal bort – når søppelkassen
tømmes – er dokumentet, slidene, filradene, bytene i objektlageret og en
eventuell publisert kopi. Alt det gjør `SlaidsRepository.deletePresentation`
allerede, og det er hele grunnen til at tømmingen er ett kall per dekk og ikke
en sekvens: Dexie tar dokumentet og
filradene i én `rw`-transaksjon, og Supabase sletter raden – filradene henger på
den gjennom en fremmednøkkel, og `is_shared`, `share_token` og `shared_document`
er kolonner *på* den, så den delte lenken dør i den samme setningen. En andre
slettesekvens skrevet i agentlaget ville vært en andre sjanse til å etterlate en
halv presentasjon. Rekkefølgen er den samme som overalt ellers: raden først,
bytene etterpå, fordi data ingen peker på koster lagring mens en peker uten mål
koster sliden.

To ting operasjonen legger til på egen hånd, og begge er om det som *ikke* skjer:

- **En rad som ikke finnes er `PRESENTATION_NOT_FOUND`.** Uten lesingen først
  kunne en sletting av noe som aldri fantes svart `ok`, og en agent må kunne
  skille «den er borte nå» fra «den var aldri der». En rad som ligger i
  søppelkassen er *også* `PRESENTATION_NOT_FOUND` – `loadPresentation` avviser
  den – så et dekk kan ikke kastes to ganger, og klokken startes aldri på nytt
  fra agentflaten.
- **Slettingen er vaktet.** `SlaidsRepository.deletePresentation` tar den samme
  `SaveGuard` som `savePresentation`, og agentoperasjonen sender alltid med
  revisjonen den nettopp leste – ikke bare når kalleren oppga en. Det er de to
  samme vinduene som for enhver annen skriving, av en sterkere grunn. Dexie
  sammenligner inne i transaksjonen som sletter; Supabase legger versjonen
  *lesingen kom fra* i `WHERE`-klausulen, slik den vaktede lagringen gjør. En rad
  som allerede er borte er ikke en konflikt for en uvaktet sletting – kalleren
  ville at den ikke skulle være der.

Kvitteringen er `{ presentationId, deleted: true }` og ikke noe mer. Særlig ingen
`revision`: hver annen mutasjon svarer med lesingen den produserte slik at neste
kall kan skrives mot den, og her finnes det verken et neste kall eller et
dokument å ha en lesing av. Og ingen tittel, sidetall eller delingsstatus – dette
er en operasjon uten `presentations:read`, og en kvittering er et dårlig sted å
dele ut det tokenet ikke får spørre om.

**Dupliseringssemantikken.** Kopien er selvstendig i to forskjellige
betydninger, og de har hver sin begrunnelse:

- **Filene kopieres, de deles ikke.** En asset-rad er nøklet på id-en alene,
  uansett hvilken presentasjon den hører til, og filer slettes sammen med dekket
  som eier dem. En kopi som pekte på originalens filer ville vært én sletting
  unna et dekk fullt av manglende bilder. Derfor får hver fil en ny id, bytene
  skrives på nytt, og dokumentet remappes med `remapAssetIds` – den samme
  funksjonen import og lim inn bruker, som også når sandkassen og innfelte bilder
  i rik tekst.
- **Hver id inne i dokumentet er ny.** Slides, soner, innhold, subfelt og
  sandkasse-elementer. Det er strengere enn lagringen krever – de id-ene slås
  bare opp innenfor ett dokument – og strengheten er poenget: «ingen identitet er
  delt med originalen» er en egenskap som kan sjekkes, mens «delt, men bare der
  det tilfeldigvis ikke betyr noe» må argumenteres på nytt hver gang en av sidene
  får en ny funksjon.

Referanse- og idé-id-ene er det bevisste unntaket. En citation navngir referansen
sin med id inne i rik tekst, så å fornye en betyr å skrive om hver citation som
peker på den: kopien blir identisk uansett, og det eneste man vinner er et
navnebytte som kan gå galt.

Rekkefølgen er dokumentet først, filene etterpå – motsatt av `storeAsset`, og av
samme grunn: en fil uten en presentasjon å høre til kan aldri ryddes bort av
sveipet, som arbeider ved å sammenligne filer mot presentasjonene som fortsatt
finnes. Kommer ikke alle filene fram, tas kopien ut igjen – med **ett** kall,
`deletePresentation`, som tar dokumentet og filradene sammen. En egen
filopprydding foran den var overflødig og svakere: feilet den, kjørte aldri
dokumentslettingen, og tilbakerullingen endte i nøyaktig den tilstanden den
finnes for å hindre. Det er den samme regelen `delete_presentation` bygger på –
en andre slettesekvens ved siden av lagringens egen er en andre sjanse til å
etterlate en halv presentasjon – og den gjaldt like fullt her. En kopi
som mangler bilder er verre enn ingen kopi: kalleren får vite at dupliseringen
feilet, mens et halvkopiert dekk dukker opp i biblioteket ved neste oppfriskning.

«Kom ikke fram» dekker tre ting, og bare den første er åpenbar.

En skriving som feiler underveis er den enkle. Den **første** skrivingen –
dokumentet – er ikke like enkel, fordi en feilet respons ikke er bevis for at
serveren ikke skrev: Supabase kan committe raden og miste svaret på veien
tilbake, og da finnes kopien, med et dokument som allerede peker på asset-id-er
ingenting har lagret ennå, siden filløkken aldri kjørte. Det er nøyaktig den
samme tvetydigheten `resolveAmbiguousRegistration` resonnerer om den andre
veien. Derfor fjernes kopi-id-en i stedet for å antas fraværende, og det er
trygt uten å lese noe tilbake først: id-en ble laget noen linjer før, den er
ikke gitt til noen, og en uvaktet sletting av en rad som ikke er der er en
no-op – så slettingen kan bare fjerne en kopi som ikke skulle finnes. Unntaket
er en `RepositoryConflictError`, som er lagringen som sier at id-en allerede er
tatt, av en rad dupliseringen ikke laget: den raden er noens ekte presentasjon.
Unntaket gjelder bare den første skrivingen – en konflikt fra `putAsset` er en
*asset*-id som er tatt, og presentasjonen den skulle hørt til er fortsatt vår og
skal fortsatt bort.

En **kildefil lagringen ikke har** er den tredje: løkken ber om bytene til hver fil dokumentet lister, og et svar som ikke
finnes måtte enten hoppes over eller feile. Å hoppe over den er stille
ødeleggelse – kopiens dokument lister allerede filen under sin nye id og peker
slides på den, så svaret ville vært `ok` med et dekk som viser et bilde som
aldri kan lastes. Det er heller ikke et hypotetisk kappløp: kilden kan ha vært
helt konsistent da revisjonen ble sjekket, og en samtidig `delete_asset` eller
`delete_presentation` kan ha tatt filen mellom lesingen og kopieringen. Derfor
er det en avvisning som utløser den samme tilbakerullingen, og feilen navngir
filen fra dokumentet – den ene siden som fortsatt har et navn på den. Prisen er
at et dekk som allerede *er* inkonsistent ikke kan dupliseres før pekeren uten
mål er fjernet, og det er riktig vei: `delete_asset` kan fjerne den, så dekket
står ikke fast.

`duplicate_presentation` tar imot et navn på kopien, slik at en variant er ett
kall og ikke en duplisering fulgt av en omdøping, og svarer med den samme
`PresentationView` som `create_presentation`: en agent som nettopp har laget et
dekk har slide-id-ene og revisjonen sin uten en ny lesing, uansett hvilken av de
to veiene den laget det.

`expectedRevision` gjelder kilden, og vakter ikke en skriving – den nye raden er
en insert som ingen kan tape et kappløp mot. Den betyr «kopier nøyaktig den
lesingen jeg så», som er den samme formen publisering har, av den samme grunnen:
et snapshot er et bilde av én bestemt versjon. Derfor tar
`persistence/library.ts` imot dokumentet i stedet for en id – en id ville
betydd at revisjonen ble sjekket på én lesing og kopien laget av en annen.

**Mappe-/flyttesemantikken.** `folderId` er påkrevd og nullbar. Å utelate det
måtte betydd «la den ligge der den ligger», som ikke er en flytting; `null` er
måten å si «ut av alle mapper». Mappen valideres mot bibliotekets egen liste før
noe leses eller skrives, fordi et dekk i en mappe som ikke finnes vises *ingen
steder* – verken på rotnivå eller i noen mappe – og det er en feil som ellers
ville vært helt stille. Slaids lager ikke mappen; `FOLDER_NOT_FOUND` (404) sier
at den ikke finnes. Sjekken ligger i `agent/presentation.ts` og ikke i
operasjonen, fordi `create_presentation` også kan navngi en mappe: «en `folderId`
som når et dokument er en mappe biblioteket har» er verdt å være en egenskap ved
flaten framfor noe hver dør husker for seg.

**Å lage og slette en mappe.** `create_folder` tar `name` og ingenting mer:
id-en mintes av Slaids, ikke av kalleren, fordi `saveFolder` er en `put` og en id
kalleren navnga ville vært en id den kunne overskrive en eksisterende mappe med.
Navnet trimmes, og et tomt eller for langt navn avvises – både av det publiserte
skjemaet, så en kaller kan se det på forhånd, og av `createFolder`, som er der
reglene bestemmes. Lengdegrensen er `FOLDER_NAME_MAX_LENGTH`, og
`folderNameSchema` **importerer** den i stedet for å gjenta tallet: en grense
bare agentdøren håndhevet ville betydd at editoren lagrer navn agenten avviser,
som er nøyaktig den driften det delte laget finnes for å hindre. Retningen er
verdt å merke seg – et skjema strengere enn biblioteket ville avvist navn
editoren lagrer uten videre; et bibliotek strengere enn skjemaet ville lovet en
kaller noe det så nekter.
Svaret er mappen (`{ id, name, createdAt }`), som ikke koster leseautoritet:
ingenting i den fantes før kallet. Ingen `revision`, fordi en mappe ikke er et
dokument og ikke har en lesing å være utdatert mot – den samme grunnen
`create_presentation` ikke har en.

`delete_folder` tar `folderId` og lover nøyaktig det biblioteket allerede lover
brukeren: **«Mappen slettes. Presentasjonene i den blir liggende, men uten
mappe.»** Det er ikke en sekvens agentlaget setter sammen, men kontrakten på
`SlaidsRepository.deleteFolder` – som nå står skrevet der, i grensesnittet, i
stedet for som en kommentar i hver av de to implementasjonene. Begge holder den,
og de holder den forskjellig fordi lagrene er forskjellige:

- **Dexie** gjør begge halvdelene i én `rw`-transaksjon over `folders` og
  `presentations`. Feiler noe, skjer ingenting.
- **Supabase** har ingen transaksjon å gi klienten, og det er nettopp derfor
  slettingen ikke *er* en klientoperasjon der. Den er én databasefunksjon,
  `public.slaids_delete_folder`, og den eneste RPC-en Slaids har.

  Den første versjonen var en klientsekvens: list medlemmene, flytt hver av dem
  ut med en vaktet skriving, slett mapperaden til slutt. Rekkefølgen er riktig og
  likevel ikke nok, fordi den bare dekker rader som *allerede var* i mappen. Et
  konkret kappløp:

  1. klienten lister mappens medlemmer og tømmer dem;
  2. en annen skriver arkiverer en presentasjon **inn i** mappen – raden finnes
     fortsatt, så fremmednøkkelen godtar det;
  3. klienten sletter mapperaden;
  4. `on delete set null (folder_id)` tømmer den radens *kolonne*, mens
     `document.folderId` blir stående og navngir en mappe som er borte.

  Steg 4 er skaden, og den er verre enn den ser ut: biblioteket filtrerer på
  kolonnen og viser dekket på rotnivå, men neste lagring skriver `folder_id`
  tilbake fra dokumentet og blir avvist av fremmednøkkelen. Dekket blir umulig å
  lagre, og kallet som forårsaket det svarte `ok`. Ingen ekstra lesing lukker
  det: det finnes alltid et gap mellom siste tomhetssjekk og `DELETE`.

  Funksjonen tar derfor `for update` på mapperaden **før** den rører noe. En
  fremmednøkkelsjekk tar `FOR KEY SHARE` på foreldreraden den refererer, og
  `FOR UPDATE` er i konflikt med den, så en samtidig flytting inn i mappen må
  vente – og når den slipper til, er mappen borte og fremmednøkkelen avviser
  den. Enten kommer flyttingen med i slettetransaksjonen, eller så avvises den.
  Det finnes ikke et tredje utfall, og det var akkurat det klientversjonen ikke
  kunne si. Den er dermed også alt-eller-ingenting, som klientversjonen ikke var:
  den tømte mappen én vaktet skriving om gangen, og en rad som tapte kappløpet
  etterlot noen presentasjoner på rotnivå med mappen fortsatt stående.

  Funksjonen returnerer id-ene og de nye versjonene til radene den flyttet.
  Repositoryet er det en åpen editor spør om versjonen neste lagring vaktes mot,
  og uten dem ville den autolagringen blitt avvist som et tapt kappløp – for en
  endring ingen gjorde for hånd.

  Fordi korrektheten nå ligger i SQL, sjekkes SQL-en:
  `src/persistence/migrations.test.ts` håndhever `for update` først, at begge
  stedene tømmes i den samme setningen, rekkefølgen, eierfilteret på hver
  setning, og at funksjonen ikke er `security definer`. En migrasjon redigert til
  tre løse setninger ville ellers bestått hver eneste andre test i repoet og
  stille gjeninnført kappløpet.

En mappe som ikke finnes er `FOLDER_NOT_FOUND` (404), ikke et stille `ok` – begge
lagrene sletter på id og bryr seg ikke om at id-en ikke er der, så et `ok` ville
fortalt en agent at den fjernet noe som aldri fantes. Sjekken er den samme
`missingFolder` som `move_presentation` og `create_presentation` bruker, så de
tre dørene som navngir en mappe ikke kan bli uenige om hvorvidt den er der.
Slettingen tar ingen `expectedRevision`: en mappe har ingen revisjon, og én
revisjon kunne uansett ikke vaktet de N dokumentene den rører.

En flytting til mappen dekket allerede ligger i er en lovlig no-op som ikke
flytter revisjonen. Det gjøres ved at operasjonen gir dokumentet uendret
tilbake, og `mutatePresentation` lagrer da ingenting – en generell regel, ikke en
gren for denne operasjonen: en kommando som returnerer objektet den fikk, har
bestemt at det ikke er noe å endre. `deleteUnusedReferences` gjorde allerede det
på et dekk uten noe å rydde, og lovet i teksten at revisjonen sto stille; i
Supabase gjorde den det ikke, fordi en `UPDATE` med identisk innhold likevel
flytter radens `version` og dermed gjør en annens `expectedRevision` utdatert.
Nå står den virkelig stille.

Inline bilder i rik tekst var det tredje hullet her, og er lukket: tekstformatet
har en `image`-blokk, og den skriver editorens egen node (se «Bilder inne i
teksten» over). En systematisk sammenligning mot editorens handlinger etterlater
disse hullene. Ingen av dem er en mangel ved denne fasen; de står her fordi de er
de neste tingene som faktisk stopper en agent, og fordi flaten skal vokse med
vilje og ikke mekanisk:

- **Å gi en mappe nytt navn** er det som står igjen av mappeflaten.
  `create_folder` og `delete_folder` lukket hullet som faktisk stoppet noen – en
  agent kan nå lage stedet den arkiverer i, og rydde det bort igjen – mens et
  nytt navn er den ene tingen en agent kan komme utenom: den lager en mappe med
  det navnet den vil ha og flytter dekkene dit. Det er en operasjon til over den
  samme `saveFolder`, og den legges til når noen faktisk trenger den heller enn
  mekanisk.
- **Layoutmaler og idéer** er bevisst utenfor: den første er en snarvei for et
  menneske som bygger med musen, den andre en notatflate som aldri forlater
  arbeidskopien.

---

## 44.5\. Kompakt arbeidsflate

Slaids er desktop-først og ikke desktop-eksklusivt. Den samme presentasjonen
skal kunne åpnes, rettes, bygges videre på og vises fram fra en telefon eller
et smalt vindu, uten at det finnes en «mobilversjon» av noe som helst under
overflaten.

### 44.5.1 Hva som er felles, og derfor aldri kopieres

Det er én presentasjonsmodell. Compact og desktop deler **domenemodell,
layouttre, geometri (`domain/geometry.ts`), rendering, fit-regler, typede
domenekommandoer, autosave, undo/redo, assets og persistens**. En presentasjon
redigert på telefon skal se identisk ut på desktop.

Følgelig:

- det finnes ingen «mobile slides», mobile temaer eller mobilspesifikke
  layoutverdier i dokumentet;
- viewportens størrelse, orientering og eventuell zoom lagres aldri som
  presentasjonsdata;
- et skjult eller nedskalert UI brukes aldri som målegrunnlag for fit.

### 44.5.2 To uavhengige egenskaper, aldri user-agent

Hvilket UI som brukes avgjøres av to uavhengige fakta om flaten, aldri av en
user-agent-streng:

- **compact** – vinduet er for smalt eller for lavt til permanent filmstripe,
  stage og inspector samtidig;
- **coarse** – pekeren er en finger, så treffflater må være fingerstore og
  ingen viktig funksjon kan kreve hover eller presis dragging.

De er ortogonale med vilje: et smalt desktopvindu er compact med mus, og et
stort nettbrett er romslig med finger. Begge avgjøres ett sted
(`ui/workspace/`), som også publiserer dem på `<html>` slik at CSS og React
leser nøyaktig samme beslutning. Et breakpoint skrevet to steder er et
breakpoint som før eller siden er uenig med seg selv.

Orientering er et layoutsignal, ikke apptilstand. Rotasjon, og et skjermtastatur
som åpnes eller lukkes, skal aldri nullstille valgt slide, valgt sone, åpent
panel, ulagret kladd eller undo/redo-historikk.

Et skjermtastatur kan i tillegg aldri endre *hvilket* skall som gjelder:
`compact` leses fra layout-viewporten, som tastaturet ikke gjør mindre. Derfor
remounter ingenting når det åpnes, og markøren blir stående.

Rotasjon som **krysser** compact-terskelen er det ene tilfellet der selve
oppsettet bygges om — et nettbrett er romslig på langs og kompakt på tvers, og
de to skallene er to forskjellige arrangementer, ikke to tilstander av ett.
Listen over gjelder like fullt: ingenting av dokumentet, utvalget, historikken
eller brukerens valg av arbeidsflate ligger i skallet, nettopp fordi skallet kan
byttes. Det som ikke overlever en slik kryssing er markørposisjonen i et felt
som skrives i; rotasjon *innenfor* samme arbeidsflate — altså enhver telefon —
remounter ingenting og beholder også den.

### 44.5.3 Ett skall om gangen

`EditorView` eier lasting, autosave, kommandoer, dialoger og de tre store
flatene. Plasseringen – og bare plasseringen – ligger i to skall
(`ui/editor/shell/`). **Nøyaktig ett av dem er mountet.** To komplette
editortrær der det ene skjules med CSS er forbudt: en skjult Tiptap-instans
måler innholdet sitt til null, og det er det ene svaret fit-regelen aldri må få.

På compact vises én stor flate om gangen – slides, tekst, sone eller verktøy.
Å lukke panelet er «fokuser sliden»; det finnes ingen egen kontroll for det.

### 44.5.4 Valg først, og ingen sentral funksjon krever dragging

Et trykk på en sone **velger** den. Det starter ikke flytting, resizing eller
tekstredigering – på en nedskalert slide er det ikke mulig å sikte på et ord.

Alle dragbaserte operasjoner har en diskret tvilling som ender i **samme
domenekommando**:

| Gest | Diskret vei |
| --- | --- |
| dra sliden i filmstripen | «Flytt opp»/«Flytt ned» → `moveSlide` |
| dra en sonegrense | større/mindre og eksplisitte forholdstall → `setSplitWeights` |
| dra innhold til en annen sone | «Flytt innholdet …» → velg målsone → `moveZoneContent` |
| dra fra sandkassen | «Plasser» → velg målsone → `placeSandboxItem` |

Hvilke soner som kan ta imot innholdet avgjøres **ved å tørrkjøre den
kommandoen som ville gjort jobben** og lese `Result`-en. Alt i domenet er rene
funksjoner fra presentasjon til `Result`, så det endrer ingenting, og svaret kan
ikke være uenig med commiten fordi det *er* commiten med resultatet kastet.

Det er ikke pedanteri. En flytting og en kopi er forskjellige overganger: en
sjekk som legger innholdet i målsonen mens kilden beholder sitt, måler et
dokument flyttingen aldri produserer — og innhold som bærer en citation er
nettopp der de to kommer fra hverandre, fordi first-occurrence-rekkefølgen, og
dermed etikettbredden, avhenger av at kilden faktisk tømmes. Trykk og drag
stiller det samme spørsmålet gjennom den samme funksjonen.

Dragging beholdes som rask snarvei der den fungerer.

**To tilstander, og editoren er alltid i nøyaktig én av dem:**

1. **hele siden** – ingenting er fokusert, og et kort trykk velger en sone;
2. **fokusert felt** – ett felt fyller stagen, og bærer feltet tekst, *er* det
   samtidig skriveflaten.

Veien inn er **ett langtrykk** rett på feltet: det identifiserer feltet under
fingeren, velger sonen, fyller stagen med den og setter caret-en i den, i én
operasjon. Bærer feltet ingen tekst – et bilde uten bildetekst – fokuseres det
likevel, og det finnes da ikke noe å skrive i. Veien ut er **én ×** øverst til
høyre, som avslutter redigering, fokus og en eventuell pinch samtidig. Det
finnes ingen mellomtrinn, ingen «fokuser sonen»-kontroll og ingen «rediger
tekst»-kontroll; å nå fokus fra tekstlista er den samme operasjonen, ikke en
annen vei.

Et **felt** er ikke alltid en sone. Slidetittelen og en seksjons to linjer
tegnes utenfor layouttreet, men er tekst på siden på samme måte, og adresseres
med de samme syntetiske node-id-ene geometrimotoren allerede gir dem
(`TITLE_NODE_ID`, `SECTION_TITLE_NODE_ID`, `SECTION_SUBTITLE_NODE_ID`). Det er
det som holder compact til **én** tekstmodell: hvert felt på hver sidetype
redigeres der det er tegnet, og ingenting redigeres noe annet sted.

Fokuset er transient editor-state: det eies høyt nok til å overleve rotasjon og
skallbytte, og leses alltid derivert mot det som faktisk er på skjermen, aldri
synkronisert med en effekt. En angring som fjerner sonen, en tittel som slås av
eller et sidebytte faller dermed av seg selv tilbake til hele siden.

**Langtrykket er en ekte gest, ikke en timer.** Det ligger i den samme
pointer-gjenkjenneren som sveip og pinch (`stageGestures.ts`) og er gjensidig
utelukkende med dem ved konstruksjon: bevegelse forbi toleransen avslutter det,
en annen finger avslutter det og sveipen, og et langtrykk som utløses avslutter
sveipen. `pointerup`, `pointercancel` og `blur` forkaster et ventende
langtrykk. En knapp, en lenke, et felt som skrives i og en kjørende miniapp
eier fortsatt sine egne gester, og en layoutgest som faktisk har tatt hånda –
et sonedrag som har begynt å bevege seg – er ikke en hvilende finger. Et
langtrykk skal aldri etterlate nettleserens tekstmarkering eller callout på
skrivebeskyttet slideinnhold; se § 44.5.9.

**Én view-transform-modell.** Hel slide, fokusert sone og pinch er ikke tre
transformer, men det samme spørsmålet med tre svar: *hvilket rektangel av sliden
fyller stagen?* Rektangelet er alltid i det logiske 1600 × 900-rommet og skaleres
uniformt inn i stagen, så et pekerpunkt konverteres tilbake til samme
slidekoordinat uansett hvilket av de tre som gjelder. Det finnes ingen parallell
geometri, og fokusert sone og pinch komponerer: pinchen forstørrer det
rektangelet fokuseringen valgte.

For pinch gjelder:

- en pinch som starter i slideområdet endrer bare denne view-transformen;
  toppmeny, paneler og resten av UI-et beholder størrelse og posisjon;
- forstørrelsen er forankret om pinchens sentrum, så innholdet under fingrene
  blir liggende;
- visningen klampes inni basisrektangelet, og en pinch tilbake lander nøyaktig
  på det igjen;
- panorering skjer med to fingre under pinchen og med én finger når visningen
  er forstørret;
- dette gjelder **alle sidetyper som vises i slideområdet** — en vanlig slide,
  en seksjon, en miniapps forside og en generert side. De deler én stage-ramme,
  så det er den samme transformen i alle fire tilfellene og ikke fire av dem;
  utenfor slideområdet beholder nettleseren sin egen pinch;
- ingen del av den lagres, ingen kommando ser den, og den **kastes** når
  trinnet eller sliden den hørte til ikke lenger gjelder. Det samme gjelder
  trinnet på stigen: en tilstand som bare var skjult ville blitt gyldig igjen
  neste gang det samme utvalget eller den samme sliden kom tilbake, og satt
  editoren i en visning ingen ba om.

**Sveip bytter slide.** På slideområdet på en kompakt arbeidsflate:

- sveip mot venstre er neste slide, mot høyre er forrige — altså samme retning
  som presentasjonsmodus og som enhver karusell: å dra siden mot venstre henter
  den neste inn fra høyre;
- én tydelig gest flytter nøyaktig én slide, avgjort når fingeren slippes;
- små bevegelser er vanlige trykk, og vertikale bevegelser er ikke sveip;
- gesten gjelder bare slideområdet: en knapp, en lenke, et felt som skrives i og
  en kjørende miniapp eier sine egne gester, og et sonedrag som allerede er i
  gang tar pekeren;
- sveip er av mens visningen er forstørret (da panorerer fingeren) og mens et
  felt er fokusert, der siden er en skriveflate og et drag er en markering;
- sveip bruker **den samme dekknavigasjonen** som piltastene og hjulet — samme
  funksjon, som også lukker en avledet side på veien. Det finnes ingen egen
  mobil navigasjonsmodell.

Alle gester er pointer events. Det finnes ikke ett kodeløp for touch og ett for
mus, og derfor heller ingen user-agent-deteksjon: et smalt desktopvindu oppfører
seg som en telefon fordi det er den samme koden.

To gjenkjennere er festet til det samme slideområdet — én for sveipen, én for
visningen og langtrykket — og den indre kan slå av den ytre midt i et trykk ved
å fokusere et felt. En gjenkjenner som blir slått av mens en gest pågår skal
derfor **forkaste** gesten der den er, ikke fullføre den når fingeren slippes.
Ellers ville et drag sideveis etter et langtrykk, altså måten man utvider en
markering på, bladd bort fra feltet som nettopp ble åpnet.

Slideoversikten er navigasjon, ikke et sidepanel: på compact dekker den hele
høyden under toppmenyen, og miniatyrene er så store som flaten tillater.
Hvor mange som får plass ved siden av hverandre er regnestykke på boksen, ikke
et breakpoint. Den bruker de samme entry-ene og de samme kommandoene som
desktopstripen, inkludert de diskrete flyttekontrollene.

### 44.5.5 Tekstredigering: flaten er ikke målet

På compact skrives tekst **i det fokuserte feltet, på sliden selv**. Det finnes
ikke en annen skriveflate ved siden av, og ingen egen mobil tekstmodell: samme
`RichTextEditor`, samme ProseMirror-dokument, samme formatteringskommandoer,
samme undo/redo, samme citation-regler og samme fit-måling som på desktop. Det
eneste som skiller flatene er hvor stort feltet er tegnet, og hvordan man kommer
inn i det.

Tekstlista (`CompactContentList`) er **navigasjon**, ikke en andre skriveflate.
En smal skjerm gjør det upraktisk å sikte på et felt inne i en nedskalert slide,
så lista navngir hvert felt på siden; å velge et av dem fokuserer feltet på
stagen, slik langtrykket gjør. `textTarget.ts` er derfor bare adressering og
oppramsing; det leser og skriver ingen dokumenter.

**Caret-en plasseres, den overlates ikke til trykket som avslutter gesten.**
Begge veier inn setter den, med ulik presisjon: tekstlista navngir ett felt
blant flere i samme sone og sier nøyaktig hvilket; et langtrykk kan bare navngi
sonen og tar dens første felt. Fokuset bærer adressen (`ActiveField`, den samme
butikkens `activeField` bruker), og nøyaktig den ene editoren tar caret-en — en
sone med korttittel og to bunnfelt svarer ellers identisk på tre
listeoppføringer.

At langtrykket også må gjøre det er målt, ikke antatt: feltet tegnes flere
ganger større i det øyeblikket det fokuseres, så trykket som avslutter gesten
lander der fingertuppen tilfeldigvis er *etterpå* — noen ganger i teksten, noen
ganger i lufta ved siden av. En vei inn som virker fra ett sted i en sone og
ikke fra et annet er ingen vei inn.

Følgelig: **mens ett felt er skriveflaten, tar ikke et trykk ved siden av det
caret-en bort.** Nettleseren flytter fokus på `mousedown`, og på touch er det
trykket det *samme* som åpnet feltet. Et trykk *i* teksten flytter caret-en som
vanlig.

**En sone uten tekst har ingen verktøylinje.** Et bilde uten bildetekst fyller
stagen som enhver annen sone og har ingenting å skrive i; en verktøylinje der
ville pekt på det som sist ble redigert. Og en editor som ikke lenger er
redigerbar er ikke lenger noe verktøys mål: på compact blir editorene stående
mountet og bare skrivebeskyttet, så regelen står ett sted — der `editable`
faktisk endres — og gjelder verktøylinja, referansedialogen og bildedialogen
likt.

**Fit-regelen er uendret.** Om teksten passer avgjøres av den virkelige sonen i
det logiske 1600 × 900-rommet, med dekkets typografi og citation-nummerering,
gjennom den samme offscreen-måleren kommandoene bruker. At det fokuserte feltet
er tegnet større endrer ingenting: visningen er en transform, og målingen skjer
i layout, ikke på skjermen. Mer tekst enn sonen rommer tas imot og tegnes
forminsket, som på stagen (§17, «Skriving i en sone»), også i en slidetittel.

**Konsekvens som må kjennes:** en sone som er bred i det logiske rommet tegnes
ikke stor på en smal skjerm, fordi fokuseringen er en uniform skalering av den
samme geometrien og ikke en ny ombrekking. På en stående telefon er en
slidebred sone derfor bare marginalt større enn hele sliden. Pinchen er svaret
der det trengs, og den komponerer med fokuseringen (§ 44.5.4).

### 44.5.6 Skjermtastatur og synlig viewport

Skjermtastatur er en egen layouttilstand, lest fra `window.visualViewport` med
robust fallback. Kompakte flater måler seg mot den *synlige* høyden, slik at
primærhandlingen – «Ferdig», bunnlinjen, dialogens knapper – aldri havner bak
tastaturet. Safe-area-insets respekteres. En endret viewport er aldri en ny
presentasjonstilstand.

### 44.5.7 Presentasjonsmodus og miniapper

Presentasjonsmodus kan styres og avsluttes uten fysisk tastatur: forrige, neste
og avslutt er trykkbare kontroller som kan skjule seg og hentes tilbake med et
trykk. Med mus er et klikk på sliden fortsatt «neste»; med finger viser det
kontrollene i stedet. Lenker, valgbar tekst og en kjørende miniapp tolkes aldri
som navigasjon.

Miniappkontrakten er uendret på 1600 × 900. Det som gjelder her er bare at en
interaktiv slide kan aktiveres og avsluttes med trykk, at avsluttkontrollen er
en fingerstor treffflate rundt en liten synlig «×» tegnet i skjermpiksler
uansett skala (§ 8.7), og at en kjørende app eier pointer, touch, wheel og
tastatur inne på sin egen flate – låsen i `state/interactiveRuntime.ts` er
fortsatt det ene stedet det avgjøres.

### 44.5.8 Tilgjengelighet

Desktopens tastaturbetjening skal ikke svekkes. Ikonknapper har tilgjengelig
navn, aktive tilstander er semantiske og ikke bare visuelle, drawers og dialoger
bruker de eksisterende Radix-primitivene for fokusfelle og fokusretur, og
reduced motion respekteres.

### 44.5.9 Tekstmarkering er en redigeringsaffordans

Et trykk, et langt trykk eller et drag på en sone skal **aldri** starte
nettleserens tekstmarkering. En markering som oppstår av en slik gest gjør de
gestene upålitelige etterpå, fordi neste trykk går med til å oppheve den.

Regelen er derfor snudd og uttrykt positivt, ett sted: **den eneste teksten i
appen som kan markeres, er tekst som kan redigeres.** Et ekte felt – en
Tiptap-flate, en `input`, et `contenteditable` – har full markering, caret,
callout og copy/paste, fordi det er der brukeren faktisk har bedt om et caret.
Presentasjonsmodus er det ene bevisste unntaket: publikum kopierer sitater ut av
en slide, og spilleren skiller allerede mellom et trykk som etterlot en
markering og et som ikke gjorde det.

Dette er en UI-invariant, ikke en `preventDefault()` per komponent. En gest som
må undertrykkes fem steder er en gest som kommer tilbake gjennom det sjette.

### 44.5.10 Testing

Compact-flyten testes som flyt, ikke som media queries. Playwright kjører den
samme suiten over stående telefon, liggende telefon og et smalt desktopvindu med
mus – det siste er beviset på at compact avgjøres av vinduet og ikke av en
user-agent. Desktopsuiten er regresjonsnettet for den romslige flaten og kjører
uendret.

Gester testes som gester, med nettleserens egen input: mus der kjøringen har
mus, Chromiums touch-pipeline der den har finger. En test som sendte
syntetiske events ville bevise at handleren virker, ikke at nettleseren lar den
få hendelsene – og det siste er halve poenget med `touch-action` inne i
slideområdet.

`docs/MOBILE_WORKSPACE.md` er implementasjonsdokumentet for dette delsystemet:
UX-begrunnelser, konkrete flyter og de fysiske røyktestene som ikke kan
automatiseres. Denne planen er fortsatt den normative.

---

## 44.6\. UX-arkitektur, farge og handlingshierarki

> Temaredigering er et uttrykkelig unntak fra modalregelen nedenfor etter § 15.6 A; øvrige dialoger beholder felles DialogPreview.

Den faseinndelte handlings- og designplanen ligger i
[docs/UX_IMPROVEMENT_PLAN.md](docs/UX_IMPROVEMENT_PLAN.md). Denne paragrafen
fastsetter varige produktkrav; dokumentet har begrunnelser, kodefunn,
arbeidspakker, sjekklister, oppgavetester og fremdriftslogg.

Slaids' redigeringsgrensesnitt skal prioritere **det brukeren arbeider med
akkurat nå**, fremfor å vise flest mulig handlinger samtidig. Det betyr:

- **Handlingsnivå er eksplisitt:** presentasjon, slide, valgt sone, valgt
  innhold og aktivt tekstfelt har gjenkjennelige og stabile handlingsflater.
  Vanlige handlinger skal være lett tilgjengelige; sjeldne kan samles i
  navngitte og tilgjengelige menyer.
- **Samme kommando, samme svar:** navn, ikon, valgt/aktiv tilstand,
  tilgjengelighet, feilbegrunnelse og resultat må være samordnet mellom
  verktøylinjer, inspektør, kontekstmenyer og kompakt arbeidsflate. Ingen
  UI-komponent skal innføre en egen regel for hva domenet kan utføre.
- **Funksjonsfarger er begrensede og meningsbærende:** kategorier av verktøy
  kan få distinkte ikonfarger, men aktiv tilstand, primærhandling og
  feil/destruktiv handling er egne semantiske signaler. Farge alene er aldri
  eneste indikator. Kontroller skal forbli forståelige ved redusert
  fargesyn, tastaturbruk og høy kontrast.
- **Valgt objekt skal kunne identifiseres:** den relevante sone- og
  innholdstypen og gjeldende formateringsverdier skal fremgå der brukeren
  handler; et valg som ikke kan utføres skal ha en forståelig grunn.
- **App-chrome er forskjellig fra slideinnhold:** UI-farge, ikoner og
  komponentstil skal ikke endre presentasjonenes egne tema, geometri,
  renderer eller eksport/publikumsvisning.
- **Likeverdig betjening:** ingen nødvendig kommando får bli avhengig av
  hover, høyreklikk eller dragging alene. Alle invariantene for compact og
  berøring i § 44.5 gjelder uendret, inklusive lagring og redigeringstilstand.
- **Forhåndsvisningen står fast i innstillingsdialoger:** en dialog som viser
  resultatet av innstillingene sine (tema, gradient, mesh, deling, maler), har
  forhåndsvisningen i et eget felt som ikke ruller – over innstillingene, eller
  ved siden av dem i en bred dialog der bildet er arbeidsflaten – og bare
  innstillingene ruller. Bildet følger hver endring, beholder proporsjonene og
  tar høyst en fast andel av den synlige høyden (mindre i et lavt vindu), så
  innstillingene og dialogens knapper alltid kan nås med rulling, tastatur og
  berøring. Alle slike dialoger bruker den felles løsningen i `Modal`
  (`DialogPreview`), ikke egne varianter. Feltet ruller aldri selv. Mesh-
  editorens arbeidsflate står i feltet når dens korteste side der får minst
  100 px (punktene må kunne treffes med en finger); ellers – en høy flate, et
  lavt felt på en telefon på siden – står fyllet slik det blir, helt og
  nedskalert, i feltet, og arbeidsflaten står i det som rulles. Unntak:
  videodialogens forhåndsvisning, som trenger leverandørens minste
  spillerflate.
- **Arbeidet er trygt:** det brukeren gjør, lagres automatisk og skal ikke gå
  tapt ved navigasjon, nettbrudd, utløpt innlogging, lukking av fanen eller en
  feilet lagring. Ulagrede endringer vises i lagringsstatusen, og nettleseren
  spør før en fane med ulagrede endringer lukkes. En eldre kopi eller en
  samtidig skriver (en annen fane, enhet eller agent) gir konflikt, aldri stille
  overskriving. Angre og gjør om dekker redigeringen (§ 35).
- **Vis faktisk tilstand:** lagret og ulagret, privat arbeidskopi og delt
  presentasjon skal ikke kunne forveksles. En delt presentasjon publiseres på
  nytt ved hver lagring, og delingskontrollene sier det. Et resultat vises ikke
  som fullført eller gyldig før det er det, og «ukjent» (for eksempel en
  delingsstatus som ikke er lest ennå) vises ikke som «av» eller «finnes ikke».
  Det som ikke gjengis likt ved fremvisning eller eksport, sies der brukeren
  velger det.
- **Rask respons og kontinuitet:** handlinger gir straks synlig respons. Valg,
  markeringer, åpne paneler og visningstilstand bevares når brukeren kommer
  tilbake, tidligere innlastede data vises mens nye hentes når det er
  forsvarlig, og resten av grensesnittet er tilgjengelig mens én del
  oppdateres. Ingen unødvendig blinking eller omlasting. Tung behandling, som
  bildeoptimalisering, skjer utenfor hovedtråden.

Implementeringen skal starte med målbare arbeidsflyter og en visuell baseline,
deretter et avgrenset designsystem og trinnvis forenkling av desktopeditor,
inspektør, tekstverktøy, bibliotek og kompakt arbeidsflate. Endringer skal
leveres i små, kontrollerbare PR-er med regresjonstester. Dette er et
UI-/UX-arbeid; REST-/MCP-agent-API-et endres ikke uten en separat beslutning.

---


## 45\. Arkivering av original visjon

Når denne planen legges inn i repoet:

```text
VISION.md
  ↓
docs/archive/VISION.original-2026-08-20.md

+ IMPLEMENTATION_PLAN.md
```

Originalen skal bevares som historisk produktdokument, men ikke lenger være normativ.

---

## 46\. Kilder som informerte tekniske valg

Disse ble brukt i researchen som lå til grunn for planen:

- MDN – IndexedDB: https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API
- MDN – Storage quotas/eviction: https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria
- MDN – Web Storage: https://developer.mozilla.org/en-US/docs/Web/API/Web_Storage_API
- MDN – CSS scale(): https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Values/transform-function/scale
- MDN – SVG as an image: https://developer.mozilla.org/en-US/docs/Web/SVG/Guides/SVG_as_an_image
- Dexie docs: https://dexie.org/docs/
- Radix Primitives: https://www.radix-ui.com/primitives/docs/components
- Tiptap custom nodes / node views: https://tiptap.dev/docs/editor/extensions/custom-extensions/create-new/node
- dnd-kit DragOverlay: https://docs.dndkit.com/api-documentation/draggable/drag-overlay
- Playwright snapshots: https://playwright.dev/docs/next/test-snapshots
- WCAG 2.2: https://www.w3.org/TR/WCAG22/
- Supabase docs: https://supabase.com/docs
- MCP tools spec: https://modelcontextprotocol.io/specification/2025-06-18/server/tools
- MCP authorization spec (valgfri, transportnivå, 401/403-tabellen):
  https://modelcontextprotocol.io/specification/2025-06-18/basic/authorization
- MCP TypeScript SDK: https://ts.sdk.modelcontextprotocol.io/
- Egendefinerte MCP-apper i ChatGPT (skanning av verktøy når appen opprettes):
  https://help.openai.com/en/articles/12584461-developer-mode-and-mcp-apps-in-chatgpt
- Claude Code best practices: https://code.claude.com/docs/en/best-practices

---

## 47\. Definisjon av suksess for første fase

Første fase er vellykket når Slaids er noe brukeren faktisk kan åpne og arbeide i, ikke bare et teknisk fundament.

Det skal være mulig å lage en reell presentasjon med flere slides og komplekse nestede layouts, skrive innhold, reloade uten å miste data og presentere resultatet – mens geometry engine garanterer at den sentrale «samme gap overalt»-ideen holder.

Supabase-persistens og personlig innlogging er nå på plass. REST/MCP-agent-API kommer etter at selve editorparadigmet er bevist i praksis.

> **Oppdatert:** første fase er nådd, og flere skiver er lagt oppå den uten at
> domenemodellen ble skrevet om: Supabase som primær persistens (§ 43), deling
> som publisering av en skrivebeskyttet kopi (§ 43.5), og agent-API-et (§ 44) i
> sin helhet – Agent Core, REST med tokens og scopes, MCP over den samme
> inngangen, og rendret preview en agent kan se på, tegnet av Slaids' egen
> renderer.
