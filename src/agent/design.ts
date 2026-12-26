/**
 * The design contract an agent composes slides against.
 *
 * Slaids will accept any tree that fits. That is a *validity* rule, and it is
 * the only one the domain can enforce — whether a slide communicates well is
 * not something a validator can decide, and Slaids deliberately does not try.
 * So the quality rules live here instead, as text that reaches the agent while
 * it is still deciding: the ones it must have before its first call are woven
 * into the MCP instructions, and the ones that only matter once it is choosing
 * a particular content kind or a particular kind of picture ride along on the
 * contract of the tool that does that.
 *
 * One rule, one constant, one surface. A rule stated in the instructions is not
 * restated on a tool, and a rule on a tool is not restated in the instructions:
 * two copies of a normative sentence is how the two come to disagree, and an
 * agent reading a contradiction has been told nothing. `docs/AGENT_PRESENTATION_DESIGN.md`
 * is the same thinking at length, for a reader rather than a prompt; it explains
 * and exemplifies these rules, and never states a different one.
 *
 * The failure this exists to prevent is specific and was observed: an agent
 * given free rein produces slide after slide of one big container with a
 * heading and a bullet list. Every one of them is valid, and the deck is flat.
 * The cause is not that the agent prefers bullet lists — it is that it never
 * asked what the material was *made of* before it reached for geometry.
 *
 * A deck about human evolution showed the same failure twice more, and both
 * times the rule existed while the *mechanism* did not. The named species came
 * back as sentences inside transparent containers, because a container is what
 * a zone becomes when text is written into it and nobody chose otherwise; and
 * the deck planned almost no pictures, because «consider whether a picture
 * would help» is cheapest to answer no when nothing names the pictures worth
 * looking for. Hence `CARD_FRAMING_RULE` and `IMPLICIT_CONTAINER_RULE` on the
 * one side, and named subjects and picture roles on the other.
 *
 * A later deck on the same subject failed in the opposite direction: given a
 * looser vector policy, an agent that had just been told to plan pictures drew
 * each slide — heading, cards, paragraphs, illustrations and all — as one large
 * SVG, and drew its bibliography the same way. Nothing was invalid; the tree
 * Slaids can inspect had almost nothing in it, because the slide was a picture
 * of a slide rather than one. `NATIVE_COMPOSITION_RULE` exists because a rule
 * that only tightens *which* motifs get to be SVG does not stop an agent from
 * using SVG to skip the zone tree altogether — that has to be said as its own,
 * prior rule. `REFERENCE_SYSTEM_RULE` exists for the same reason on the
 * bibliography: Slaids already had a citation system nothing pointed the agent
 * at, so it built one from scratch, out of exactly the material a citation
 * cannot fit inside — the SVG text a validator does not read.
 *
 * The version after that failed twice more, and both failures were about a
 * default rather than a missing rule.
 *
 *  - **Text.** «A container is a legitimate choice» left the agent a sentence
 *    to quote every time a slide was hard to decompose, and the deck came back
 *    as one big transparent field per slide. So the default is stated the other
 *    way round now: primary text content is a `titled-card` unless there is a
 *    reason it is not — `PRIMARY_TEXT_RULE` — and a container is named for what
 *    it is actually good at, which is small supporting text that must *not*
 *    read as a unit of its own.
 *  - **Pictures.** The note workflow asked an agent to park a prompt in a zone
 *    and write a separate «shared style» brief, and the two drifted apart: wide
 *    prompts for near-square zones, motifs described in one place and shape in
 *    another, and a brief nobody could paste anywhere. Notes are gone. A picture
 *    is planned as a real picture zone plus an entry in `domain/imagePlan.ts`,
 *    the aspect ratio is measured off the zone rather than described, and the
 *    deck's one brief is generated from the plan — see `IMAGE_PLACEHOLDER_POLICY`
 *    and `IMAGE_BRIEF_RULE`.
 *
 * `ZONE_SELF_CHECK` and `DECK_SELF_CHECK` are the other half of that, and they
 * end deliberately: a checklist with no stopping point is a revision loop, and
 * an agent in one never delivers.
 */

/*
 * The two lists below are the domain's, not this module's. They are what the
 * deck's own `workflow` status reports back after a plan is written, and the
 * standing instruction and that answer have to be the same list — see
 * `IMAGE_WORKFLOW_CONTINUATION_RULE`.
 */
import {
  IMAGE_WORKFLOW_COMPLETION_CRITERIA,
  IMAGE_WORKFLOW_FORBIDDEN_CLOSINGS,
} from '../domain/imageWorkflow'
import { surfaceStepList } from '../domain/surfaceEffect'
import { TRANSITION_DEFAULT_MS } from '../domain/transitions'

/**
 * The units a slide's material decomposes into.
 *
 * Not a menu of layouts and not a taxonomy of slides: a list of the things
 * worth *looking for* in the source material, before any zone exists. Each one
 * is a question — are there several of these here? — and a yes is what makes a
 * relation available to express visually.
 */
export const SEMANTIC_UNITS: readonly string[] = [
  'kategorier',
  'aktører',
  'faser',
  'alternativer',
  'årsaker og virkninger',
  'parallelle dimensjoner',
  'tidssekvenser',
  'sammenlignbare objekter',
  'hovedpåstand + evidens',
  'ett objekt med interne underdeler',
]

/** The step that has to happen before geometry, said as an instruction. */
export const SEMANTIC_DECOMPOSITION = `Før du velger geometri: finn ut hvilke semantiske enheter sliden faktisk består av. Let aktivt etter ${SEMANTIC_UNITS.slice(
  0,
  -1,
).join(', ')} og ${SEMANTIC_UNITS[SEMANTIC_UNITS.length - 1]}. Uttrykk deretter relasjonen mellom enhetene visuelt.`

/**
 * The rule a model has to have before it draws anything at all.
 *
 * Every other rule in this module assumes the agent is building with Slaids'
 * own zone tree and content kinds. This is the one that says so directly,
 * because the failure it answers was not a bad choice of motif — it was
 * building the slide *outside* the tree that a raster or an SVG file is
 * supposed to fill one zone of. Stated first and before `SEMANTIC_DECOMPOSITION`
 * would put it before the agent has any material to decompose; stated here,
 * right after, it is the answer to the question decomposition produces —
 * *express these units with*, and the answer is Slaids' own tree, not markup
 * that reimplements one.
 */
export const NATIVE_COMPOSITION_RULE =
  'Slidegeometrien er alltid Slaids sitt sonetre. Slideoverskriften er Slaids sin slide-tittel, brødtekst er Slaids-tekst, og kort og korttitler er Slaids sine egne innholdstyper; farger, grupperinger og sammenligninger bygges med Slaids sine egne mekanismer – splitter, vekter, kort og fargevalg – ikke ved å tegne dem opp. Et bilde eller en SVG fyller bare den visuelle rollen til sonen den ligger i. En SVG skal aldri brukes for å omgå sonetreet eller gjenskape noe Slaids allerede har som egen innholdstype – det gjelder slideoverskriften, vanlige tekstblokker, kort, korttitler og hele layoutgrid. Anti-mønsteret er én stor SVG som tegner flere kort, overskrifter, avsnitt og illustrasjoner som eneste innhold på en slide: det er en alternativ slide-motor, ikke en figur i en sone.'

/**
 * What «simplest» means here.
 *
 * The earlier wording — build the simplest tree — was read as «build the
 * fewest zones», which is one big container every time. Simplicity is a
 * constraint on the tree that expresses the relations, not an alternative to
 * expressing them.
 */
export const SIMPLEST_TREE =
  'Bygg det enkleste sonetreet som gjør de viktige semantiske relasjonene visuelt eksplisitte.'

/**
 * The default for primary text, said as a default rather than as a preference.
 *
 * The rule this replaces listed three kinds and left the choice open, and an
 * open choice with one cheap answer is not a choice: the cheap answer is
 * whatever a zone becomes when text is written into it, which is a container.
 * So the order is fixed here — a framed card with a title is what primary text
 * *is*, and the other two kinds are each named by the narrow case they answer.
 *
 * «Primary text» is the deliberate limit: the material the audience is there to
 * read. A running head, a source line, a unit label, a caveat under a figure is
 * not primary text, and that is exactly what a container is for.
 */
export const PRIMARY_TEXT_RULE =
  'Primært tekstinnhold skal som hovedregel være `titled-card`: et kort med en kort korttittel som sier hva innholdet er. Korttittelen er kortets hovedoverskrift, og den gir publikum noe å skanne etter i stedet for en setningsstart inne i en tekstblokk. `untitled-card` er unntaket, og bare der selve utsagnet er budskapet og en tittel ville vært støy – ett tall, én formulering, ett sitat. `container` er nesten aldri riktig for primært tekstinnhold: den er et tydelig sekundært format for små støttefelt, bildeforklaringer, fotnotepregede felt, kildehenvisninger og annet som bevisst ikke skal fremstå som en selvstendig enhet. Velger du `container` eller `untitled-card` til hovedinnholdet på en slide, skal du kunne si hvorfor en korttittel ville gjort sliden dårligere.'

/**
 * What the rich-text accent is, and what it is not.
 *
 * The stored node is still a heading — it is the same ProseMirror node it
 * always was, and renaming it would be a migration for nothing. What was wrong
 * was the *word*: an agent told it had a «heading» available inside a text
 * field uses it as the heading of the thing, and then the card it sits in needs
 * no title, and the deck loses its framing all over again. Calling it an accent
 * puts it where it belongs — one level below the card title — and makes the
 * card title the only heading a card has.
 */
export const ACCENT_RULE =
  'Inne i et tekstfelt er den fremhevede tekstblokken en *aksent*: en underoverskrift, et fremhevet poeng eller en intern oppdeling av et kort. Den er ikke kortets hovedoverskrift. Kortets hovedoverskrift er korttittelen på et `titled-card`, og et kort som trenger en overskrift skal ha korttittel – ikke en aksent som later som den er én. Bruk aksenter til å dele opp et kort som rommer flere navngitte delpoenger, og til å løfte frem det ene som bærer resten.'

/**
 * The units that arrive with a name of their own.
 *
 * A subset of `SEMANTIC_UNITS`, and a deliberate one: these are the units a
 * reader can point at and call something. That is exactly the test for whether
 * a card title has anything to say — and therefore the test that decides
 * between a framed card and a transparent container.
 */
export const NAMED_UNITS: readonly string[] = [
  'arter',
  'kategorier',
  'aktører',
  'faser',
  'alternativer',
  'sammenligningsobjekter',
]

/**
 * Whether a named unit gets a frame, and which frame.
 *
 * In the instructions rather than on `set_zone_card`, unlike the rest of the
 * content-kind detail, because it is not a detail — it is the decision the
 * decomposition step feeds directly into, and an agent that has not made it
 * before it starts writing text has already made it by default. The observed
 * failure is precisely that: a deck about named species in which every species
 * is a sentence inside a transparent container, because a container is what a
 * zone becomes when nobody chooses.
 *
 * Stated by *role* rather than by content kind, because the two are not the
 * same question. Framing a named peer is the rule; whether that peer's body is
 * text or a picture is what picks `titled-card` or `titled-image-card`. Said
 * only about text, the rule would collide with the picture rules on exactly the
 * decks it exists for — three named species, which are both named peers and a
 * subject where pictures belong — and an agent reading a collision falls back
 * to the kind that needs no decision.
 */
export const CARD_FRAMING_RULE = `Består sliden av flere navngitte, parallelle enheter – ${NAMED_UNITS.slice(
  0,
  -1,
).join(', ')} eller ${
  NAMED_UNITS[NAMED_UNITS.length - 1]
} – skal hver enhet normalt rammes inn med enhetens navn som korttittel: \`titled-card\` når enheten bæres av tekst, og \`titled-image-card\` når det er bildet som bærer den. Da ser publikum at enhetene er likeverdige, og navnet blir noe å skanne etter i stedet for en setningsstart inne i en tekstblokk. Korttittelen står på én linje og brytes ikke: får det fulle navnet ikke plass, kort ned tittelen og la den fulle formen stå i teksten – en avvist korttittel er aldri en grunn til å droppe rammen. Et bart \`image\` hører hjemme der bildet står alene og bærer sitt eget budskap, ikke der det er ett navngitt medlem blant flere. \`container\` er aldri svaret på en navngitt enhet: den er det sekundære formatet for støttetekst, ikke en måte å slippe å navngi enhetene på.`

/** Audience-visible content belongs to the subject, never to the authoring process. */
export const AUDIENCE_CONTENT_RULE =
  'Alt publikum ser skal tjene presentasjonens tema og kommunikative mål. Ikke legg inn kommentarer om Slaids, layoutvalg, designprosessen, testhensikten eller agentarbeidet i selve presentasjonen med mindre brukeren uttrykkelig har bedt om en presentasjon om nettopp dette.'

/** The distinction that decides between a list and several zones. */
export const BULLET_RULE =
  'En punktliste hører hjemme der punktene er underordnede utsagn om det samme objektet eller den samme påstanden. Representerer punktene derimot flere navngivbare konsepter, kategorier, faser eller sammenligningsenheter, skal du normalt vurdere separate soner eller kort i stedet.'

/** Quotes are evidence or voice, not decorative typography. */
export const QUOTE_RULE =
  'Bruk sitater sparsomt. En quote-blokk skal være en faktisk, etterprøvbar formulering fra en identifiserbar kilde der den eksakte ordlyden tilfører noe; ikke gjør egne oppsummeringer, parafraser eller slagord om til sitater for visuell effekt.'

/** Give short prose room to breathe when the geometry already provides it. */
export const TEXT_RHYTHM_RULE =
  'Når et kort eller en container har god plass i høyden og teksten består av flere tydelige delpoenger, bruk separate avsnitt eller bevisste linjeskift for å gi dem lesbar avstand i stedet for å presse alt sammen i én tett tekstblokk. Ikke legg inn tomme linjer bare for å fylle høyden.'

/** Same role, same treatment. */
export const PARALLEL_RULE =
  'Parallelle konsepter skal normalt ha parallell visuell behandling: samme innholdstype, samme nivå i treet og like eller nesten like vekter.'

/** Color can clarify grouping or contrast, but may not become random decoration. */
export const COLOR_SEMANTICS_RULE =
  'Bruk farge semantisk. Samme farge kan samle elementer som tilhører samme gruppe; ulike, harmoniske headerfarger kan skille tydelig forskjellige eller kontrasterende peers. Varier farge bare når variasjonen hjelper publikum å forstå strukturen, ikke for tilfeldig dekorasjon.'

/** En gradient er et fyll som en farge, og følger de samme reglene – brukt nøkternt (§ 14.1). */
export const GRADIENT_RULE =
  'Hvert fargefelt tar også en gradient: en hex-farge eller en full definisjon (`type`, `stops`, eventuelt `angle`, `center`, `midpoints`, `aspectRatio`). Bruk gradienter nøkternt og med samme betydning som en farge – typisk forsiden, en inndelingsbakgrunn eller én fremhevet flate, ikke hvert kort – og hold samme uttrykk i hele dekket. Velg gjerne fra list_gradients og send `gradient` som den er; presentasjonen får en egen kopi. Tekstfargen utledes av kontrasten over hele flaten, så hold fargene i en gradient omtrent like lyse eller like mørke: en gradient der verken svart eller hvit tekst er lett å lese overalt, gir et varsel i editoren.'

/**
 * Mesh-gradientene er en tredje gradienttype (§ 14.2): samme felt og samme
 * regler, men mer uttrykksfulle – og animerte kan ta oppmerksomhet fra teksten.
 */
export const MESH_GRADIENT_RULE =
  'En gradient kan også være en mesh-gradient (`type: "mesh"`): et rutenett av fargede knutepunkter (2 × 2 til 6 × 6) med myke overganger, gjerne fra en av de innebygde i list_gradients. Bruk dem enda mer nøkternt enn andre gradienter: én mesh-bakgrunn på forsiden eller en inndeling, ikke bak hvert kort. En animert mesh-gradient (`animation`, høyst 3 × 3) beveger seg i presentasjonsmodus; bruk den sjelden, særlig bak tekst – helst på en forside eller en overgangsside med lite tekst, med små fargeavvik og rolig hastighet – og aldri bare for å pynte. Eksport og miniatyrer viser stillbildet.'

/**
 * Gjennomsiktige og uskarpe kort (§ 14.3): et designvirkemiddel som henger
 * sammen med bakgrunnen, ikke en standard. Uskarphet synes bare over en
 * bakgrunn med variasjon, og lesbarheten er det som står på spill.
 */
export const CARD_EFFECTS_RULE =
  `Kortene kan gjøres gjennomsiktige (opacity ${surfaceStepList('opacity')}), få bakgrunnen uskarp bak seg (blur ${surfaceStepList('blur')} px) og bakgrunnen lysere bak seg (brightness ${surfaceStepList('brightness')}, der 1 er nøytral; multiplikativt, så en fargerik mesh-gradient kan gløde gjennom). Et nytt valg må være ett av disse trinnene; et annet tall godtas bare når det er verdien flaten allerede viser (en eldre verdi som beholdes), ellers avvises kallet. Effektene settes for kortbakgrunnen og korttittelen hver for seg: i temaet (\`cardEffects\`, med én fellesverdi per egenskap i \`shared\` som alle grupper følger til de frikobles; å endre \`shared\` endrer bare det som er koblet), og per kort bare når ett kort skal skille seg ut (\`surfaceEffects\`, der null går tilbake til temaet). Standard er heldekkende kort uten effekt, og det er riktig for de fleste dekk. Bruk effektene som et bevisst designgrep som henger sammen med bakgrunnen: over en gradient eller mesh-gradient kan en svak gjennomsiktighet med litt uskarphet (for eksempel opacity 0.7–0.9, blur 8–16) la bakgrunnen skimte gjennom og samtidig holde teksten rolig; over en ensfarget bakgrunn gjør uskarphet ingenting, og gjennomsiktighet bare blander fargene. Hold lesbarheten: lav opacity over en urolig eller animert bakgrunn gjør teksten vanskelig å lese, og et funn i \`contrast\` fra valideringen (kontrastmerket i editoren) betyr at du skal øke opacity eller roe bakgrunnen – mer uskarphet løser det ikke. Når verken svart eller hvit tekst holder, tegnes teksten hvit med tynn svart kontur og skygge; det er en nødløsning for lesbarheten, ikke en grunn til å la funnet stå. Bruk samme effekt på alle kort i dekket eller i en inndeling, ikke ulik effekt kort for kort uten grunn, og sjekk resultatet med en rendret forhåndsvisning. Still helst fellesverdien, så alle flatene henger sammen, og frikoble en gruppe bare med en grunn. Tittelpillene (forside, inndelinger og slidetitler som pille) og aksentformateringen i teksten (overskrifter som pille) er egne grupper i temaet (\`cardEffects.titlePill\` og \`cardEffects.accent\`); som kortgruppene følger de fellesverdien til du frikobler en egenskap med et tall, og null kobler den til igjen. En pille i et gjennomsiktig kort ser kortet bak seg, så lysstyrkene ganges sammen: hold dem nær 1 når både kortet og pillene har lysstyrke.`

/**
 * Slidetittelen som tittelpille (§ 8, § 15): et temavalg for hele dekket,
 * ikke et virkemiddel per slide.
 */
export const SLIDE_TITLE_STYLE_RULE =
  'Slidetittelen tegnes som ren tekst (standard) eller som en tittelpille i aksentfargen (`slideTitleStyle` i `set_theme`). Valget gjelder alle vanlige slides i dekket og gir slidetitlene samme form som inndelingspillene. Velg pille når dekket har tydelige aksentfarger og korte titler; den gjør tittelsonen litt høyere og gir teksten litt mindre bredde, så hold titlene korte. Plasseringen følger tittelens justering, og tekstfargen følger kontrasten mot aksenten – velg en aksent med god kontrast. Kantforankret pille (`edge-pill`) er et tydeligere grep: venstre- eller høyrejusterte titler får pillen helt ut til slidekanten; bruk samme justering på titlene i dekket så kantene står likt. En logo øverst i et hjørne kan stå på tittelens rad (`slides.titleRow` i `set_theme_logo`); den spares for plass over hovedsonen, men kan ikke dele rad med en kantpille på samme side.'

/**
 * Overganger mellom slides (§ 24.1 B): én rolig standard for hele dekket, ikke
 * effekter slide for slide.
 */
export const TRANSITION_RULE = `Overganger mellom slides er standard av: sidene skifter momentant. En rolig overgang kan gjøre skiftene mykere – \`crossfade\` (${TRANSITION_DEFAULT_MS.crossfade} ms) eller \`fade-through\` via mørk bakgrunn (${TRANSITION_DEFAULT_MS['fade-through']} ms). Velg én standard for hele dekket, eventuelt en annen inn til inndelingene for å markere en ny del, og bruk standardvarighetene. Ikke gi slides ulike overganger for effektens skyld; en overgang skal ikke legges merke til. Slides med video skifter alltid momentant.`

/**
 * Nøkkelbilder (§ 24.2 M): få, laget med hurtigkommandoene, og bevegelse bare
 * når den hjelper publikum.
 */
export const KEYFRAMES_RULE =
  'Bruk nøkkelbilder bare der rekkefølgen hjelper publikum: når de ellers leser foran det du sier, eller når én del av en kompleks slide skal diskuteres. De fleste slides trenger ingen. Hold sekvensen kort, og la standardvarigheten stå. Bevegelse – forskyvning, sprett, skriveeffekt og titler som flytter seg – skal vise noe, for eksempel at to ting hører sammen, og aldri være pynt. Et skjult element beholder plassen sin, så sliden må fortsatt være komponert som en helhet. Rendre de viktigste nøkkelbildene og se på dem før du leverer.'

/**
 * The self-check, which is about noticing a pattern rather than avoiding one.
 *
 * It asks the agent to re-examine the material, not to make the next slide look
 * different from the last. A deck of genuinely single-idea slides is allowed to
 * look like one; a deck that looks like one because nobody decomposed anything
 * is the thing being caught.
 */
export const REPEATED_FALLBACK_RULE =
  'Ender flere slides på rad som «én stor tekstsone med overskrift og tekst eller punktliste», har du sannsynligvis oversett semantisk struktur: dekomponer de slidene på nytt, del innholdet i mindre enheter, og gi hver enhet sin egen korttittel. Én udelt tekstsone som hele slidens innhold er sjelden riktig svar mer enn én eller to ganger i et dekk. Dette er en kvalitetsregel, ikke et krav om kunstig layoutvariasjon.'

/**
 * The default nobody chose.
 *
 * Writing text into an empty zone has to put it *somewhere*, and the lightest
 * thing that can hold text is a transparent container — so the cheapest route
 * through the API, split and write, produces containers without the agent ever
 * opening the contract of the call that picks a content kind. That is the
 * mechanism behind the flat deck, and this is the one place it can be said:
 * on the call that applies the default.
 */
export const IMPLICIT_CONTAINER_RULE =
  'Beholderen du får når du skriver tekst i en tom sone er utgangspunktet Slaids må velge for å ha et sted å legge teksten – den er ikke et designvalg du har tatt, og den er ikke standardformatet for primært tekstinnhold. Sett innholdstypen først og skriv teksten etterpå. Gjør du ikke det, ender dekket som en rekke gjennomsiktige containere ingen har bestemt seg for.'

/**
 * Which content kind a semantic role asks for.
 *
 * Detail rather than doctrine, so it rides on `set_zone_card` — the call where
 * the choice is actually made — instead of taking up room in the instructions.
 */
export const CONTENT_KIND_RULE =
  'Velg innholdstype etter semantisk rolle, ikke etter hvor mye tekst sonen har. `titled-card` er hovedvalget for primært tekstinnhold: korttittelen er navnet på enheten kortet viser, er kortets hovedoverskrift og skal være kort nok til å skannes. `untitled-card` er unntaket, der innholdet selv er budskapet og en etikett bare ville vært støy. `container` er det sekundære formatet: små støttefelt, fotnotepregede felt og deler som bevisst ikke skal fremstå som selvstendige enheter. `image` er bildet som står alene og bærer sitt eget budskap; `titled-image-card` er det samme bildet som ett navngitt medlem i en serie eller katalog. Begge bildetypene kan opprettes tomme og venter da på filen – det er slik en bildesone planlegges.'

/**
 * Air, which is a composition decision and not a spacer.
 *
 * Its own constant rather than the tail of `CONTENT_KIND_RULE`: the two answer
 * different questions — which kind this zone is, and whether a zone should draw
 * nothing at all — and a reader who needed the first had to read past four
 * sentences about the second to find it.
 */
export const NEGATIVE_SPACE_RULE =
  'Bruk `negative-space` konservativt og bare når den tomme flaten forbedrer komposisjonen. Det vanligste gode tilfellet er luft over og/eller under et synlig kort med lite innhold, slik at kortet ikke blir unødvendig høyt og tittel og brødtekst holdes visuelt samlet. Ikke legg negativt rom mellom parallelle kort bare for å skape avstand eller demonstrere luft; Slaids har allerede faste mellomrom, og horisontal luft som bare gjør innholdssonene smalere er vanligvis et tilbakeskritt. Denne høyde-trimmingen gjelder synlige kort, ikke transparente containere. Hvis å fjerne det negative rommet bare gir innholdet mer nyttig plass uten å svekke fokus, hierarki eller rytme, skal det bort.'

/** What a split has to be able to justify. */
export const SPLIT_RULE =
  'En splitt skal uttrykke en relasjon du har identifisert i innholdet — sammenligning, sekvens, hierarki, katalog eller fokus. Del aldri en sone for å få plass til mer tekst.'

/* ------------------------------------------------------------------ *
 * Pictures: raster or vector
 * ------------------------------------------------------------------ */

/**
 * The subjects where a picture is part of the answer rather than a bonus.
 *
 * Named, for the same reason `SEMANTIC_UNITS` are named: «consider whether a
 * picture would help» is advice an agent can honestly answer «no» to on every
 * slide without ever having looked. A list of subjects is a question it has to
 * answer about *this* deck.
 */
export const VISUAL_SUBJECTS: readonly string[] = [
  'mennesker',
  'dyr og arter',
  'anatomi',
  'steder og landskap',
  'gjenstander og redskaper',
  'historiske miljøer',
  'geografi og utbredelse',
]

/** The pictures worth looking for, the way `SEMANTIC_UNITS` are units. */
export const IMAGE_ROLES: readonly string[] = [
  'rekonstruksjon av en art, organisme eller person',
  'utsnitt av et viktig anatomisk trekk',
  'sammenlignende morfologi',
  'kart',
  'foto eller rekonstruksjon av et miljø',
  'faglig figur',
  'illustrasjon av en mekanisme eller prosess',
]

/**
 * Pictures must be considered before a deck can be called visually planned.
 *
 * The earlier wording asked the agent to «consider actively», which a deck
 * about human evolution answered with one picture: a question with no named
 * candidates is a question that is cheapest to answer no. So the subjects and
 * the picture roles are enumerated here, and the deck-level consequence — a
 * visually concrete subject with nothing planned at all is normally wrong — is
 * stated rather than implied.
 */
export const IMAGE_USAGE_RULE = `Still bildespørsmålet på hver enkelt slide: kan et relevant bilde, en figur eller et utsnitt av et viktig visuelt trekk forklare stoffet bedre enn mer tekst? I visuelt konkrete emner – ${VISUAL_SUBJECTS.join(
  ', ',
)} – er svaret normalt ja på flere slides, og et slikt dekk som ender uten et eneste planlagt bilde er som regel feil. Let konkret etter ${IMAGE_ROLES.slice(
  0,
  -1,
).join(', ')} og ${
  IMAGE_ROLES[IMAGE_ROLES.length - 1]
}. Relevante rasterbilder skal planlegges som ekte bildesoner og legges inn i dekkets bildeplan; skriv dekkets felles bildekontekst så snart minst ett rasterbilde er planlagt – også om det bare er ett.`

/**
 * The short form, for the agent that has not yet decided it needs a picture.
 *
 * Long enough to make the choice, short enough for a system instruction; the
 * halves below carry the rest, each on the tool that stores or plans that kind.
 */
export const IMAGE_POLICY_SUMMARY =
  'Vektor og raster er ikke samme verktøy, og SVG er aldri en alternativ slide-motor. Ikoner, grafer, plott, diagrammer, flytskjemaer, kart der vektor passer og enkle skjematiske forklaringsfigurer skal være SVG, og skal forbli SVG. Illustrasjonsbilder er normalvalget rasterbilder – mennesker, dyr, natur, bygninger, miljøer, gjenstander, historiske scener og andre motiver som først og fremst skal illustrere, ikke diagrammatisere – og skal ikke erstattes av SVG bare fordi SVG kan produseres direkte.'

/** The fixed raster planning and hand-off contract. */
export const RASTER_WORKFLOW_RULE =
  'Slaids-agent-API-et lager ikke rasterbilder; det er et bevisst arkitekturvalg, ikke en manglende funksjon som skal oppdages. Ikke undersøk om Slaids eller vertsklienten «har en bildegenerator» før du planlegger. Rasterflyten er alltid: reserver ekte bildesoner, skriv bildeplan og felles bildekontekst, og la Slaids sette sammen den ferdige seriebriefen for hele dekket. Dette er standardflyten, ikke en fallback eller nødløsning. Har dekket planlagte rasterbilder, skal de bestilles – det gjelder alltid når brukerbestillingen forutsetter bilder for å være oppfylt, også formuleringer som «med bilder», «bruk bilder» eller «bilder i hvert steg», men planlagte bildesoner er i seg selv nok. Et planlagt rastermotiv blir ikke noe annet av at filen lages utenfor Slaids: det skal fortsatt være raster, og ikke erstattes av en hjemmelaget erstatning eller et abstrakt diagram. Selve bildene lages i en egen samtale som fra det punktet bare er en bildegenereringsoppgave – briefen er det brukeren limer inn der – og filene kommer inn i dekket gjennom brukerens bildedeponering i nettleseren. Du genererer ingen bilder selv, og du veksler aldri mellom presentasjonsarbeid og bildegenerering. Briefen skal vente til presentasjonstilstanden er endelig: en bildeplan lest mens det fortsatt gjenstår citations, innholdsendringer, validering eller reparasjoner, eller visuell QA som kan endre bildesonene, er foreløpig, og briefen fra den er feil. Når de stegene er ferdige og bildesonene er stabile, les bildeplanen på nytt fra den endelige presentasjonstilstanden, og gi brukeren `brief` ordrett som én sammenhengende tekst. At planen finnes i verktøyresponsen er ikke en overlevering; leveransen er først gjort når briefen faktisk står i svaret til brukeren, sammen med hva hun skal gjøre med den. Ikke endre bildeplanen etterpå; skjer det likevel, hent briefen på nytt og gi den oppdaterte teksten.'

/**
 * Unntaket fra den faste rasterflyten, mens den direkte overføringen prøves ut.
 *
 * Standardflyten over gjelder til overføringen er bekreftet i en reell test
 * (`IMPLEMENTATION_PLAN.md` §44, «Direkte bildeoverføring»). Regelen er derfor
 * bundet til at brukeren ber om det, og sier hvilke av de andre reglene som da
 * ikke gjelder – ellers ville agenten hatt to motstridende ordrer.
 */
export const DIRECT_IMAGE_UPLOAD_RULE =
  'Ber brukeren uttrykkelig om at du selv lager bildene og laster dem opp i denne samtalen, gjelder det foran seriebriefen og bildedeponeringen, og bare da. Lag ett bilde om gangen med klientens eget bildeverktøy, tilpasset sonens aspect ratio og dekkets felles bildekontekst, og last det opp direkte til sonen med verktøyet som har et eget filfelt, før du går videre til neste. Legg ved selve filen; skriv aldri base64, en filsti eller en adresse. Et bilde er på plass når svaret sier `placed: true`, ikke før. Feiler et kall, send det samme på nytt, og lag ikke bildet på nytt når filen fortsatt finnes. Brukeren skal da verken få `brief` eller bes om å deponere filer, og `workflow` i bildeplanen gjelder den andre flyten. Klarer ikke klienten å levere filen, si det som det er og bruk standardflyten for bildene som gjenstår.'

/** The vector half, on the tool that writes markup. */
export const VECTOR_POLICY: readonly string[] = [
  'Bruk SVG til grafikk som faktisk bør være vektor: grafer, plott, ekte diagrammer, flytskjemaer, kart der vektor er hensiktsmessig, geometriske forklaringsfigurer, enkel ikonografi og enkle skjematiske illustrasjoner der poenget er struktur, ikke naturtro gjengivelse.',
  'SVG skal beholdes som SVG. Ikke rasteriser en SVG bare for å gjøre den om til «et bilde».',
  'Ikke etterlign fotografiske, naturtro eller organiske motiver med hjemmelaget SVG, og ikke bruk SVG som en generell erstatning for illustrasjonsbilder.',
  'En SVG skal aldri erstatte selve sliden, slideoverskriften, en vanlig tekstblokk, et kort eller en korttittel, eller tegne opp et layoutgrid Slaids selv kan bygge. Det gjelder også litteraturlister og teksttunge infografikker som i praksis erstatter Slaids-innhold – anti-mønsteret er én stor SVG med flere tegnede kort, overskrifter, avsnitt og illustrasjoner som eneste innhold på en slide.',
  'Tekst inne i en SVG skal normalt bare være korte etiketter som er en integrert del av selve figuren – akseetiketter, diagramnoder, kartetiketter eller navn på deler i en skjematisk figur – aldri løpende brødtekst eller faktapåstander som burde hatt en citation.',
]

/** The raster half, on the tool that takes a finished file. */
export const RASTER_POLICY: readonly string[] = [
  'Illustrasjonsbilder er normalvalget rasterbilder, ikke SVG: mennesker, dyr, natur, bygninger, arkitektur, miljøer og interiører, mat, gjenstander, produkter, historiske scener, rekonstruerte situasjoner og andre motiver som skal illustrere rikt eller stemningsbærende, ikke diagrammatisere.',
  'Fotografiske, naturtro, kunstneriske eller visuelt komplekse illustrasjoner skal normalt være rasterbilder laget av en egnet bildegenerator.',
  'Ikke lever en hjemmelaget, rasterisert SVG i stedet for et slikt bilde. En enkel vektortegning er ikke en akseptabel erstatning for et illustrasjonsbilde, uansett om motivet er et menneske, et bygg, et produkt, en historisk scene eller et annet konkret motiv.',
  'Hvor rasterfilen senere produseres endrer ikke medievalget: et planlagt rastermotiv skal fortsatt være raster og skal ikke erstattes av en hjemmelaget SVG eller et abstrakt diagram bare fordi rasterfilen produseres utenfor Slaids.',
]

/* ------------------------------------------------------------------ *
 * Planning the pictures that will be made somewhere else
 * ------------------------------------------------------------------ */

/**
 * How an agent plans a picture without pretending to have made one.
 *
 * The concrete answer to the last line of `RASTER_POLICY`. What this replaces
 * was a note parked in the zone with a prompt in it, and it failed in a way
 * worth naming: the note drew nothing and had no minimum size, so the zone kept
 * shrinking under it; the prompt described a shape in prose while the zone had
 * a shape of its own; and the deck's «brief» was a style paragraph the author
 * could not paste anywhere on its own.
 *
 * So the reservation is now a real picture zone — `image` or
 * `titled-image-card` with no file in it — which has a picture's minimum size
 * and a picture's rectangle, and everything about *what* the picture shows goes
 * into the deck's image plan, addressed by that zone. The shape is never
 * described: it is measured off the zone and printed into the brief.
 */
export const IMAGE_PLACEHOLDER_POLICY: readonly string[] = [
  'Avgjør først om sliden trenger bilde i det hele tatt, og hva bildet skal gjøre. Planlegg deretter sonetreet slik at bildesonen faktisk passer motivet: et stående motiv trenger en høy sone, en vid scene en bred sone. Passer ikke sonens format til motivet, skal sonene planlegges på nytt – ikke motivet presses inn i feil rektangel.',
  'Reserver sonen ved å sette innholdstypen til `image` eller `titled-image-card` uten fil. Sonen venter da på bildet, har en bildesones minstestørrelse, og `reservedImageKinds` i inspeksjonen sier hvilke bildetyper rektangelet faktisk rommer. En tom liste betyr at sonen er blitt for liten til noe bilde.',
  'Bruk `titled-image-card` når bildet er ett navngitt medlem i en serie eller katalog, og `image` når bildet står alene og bærer sitt eget budskap.',
  'Selve motivet skriver du ikke inn i sonen. Det hører hjemme i dekkets bildeplan, én oppføring per bildesone, og planen er det Slaids bygger den ferdige seriebriefen fra.',
  'Når bildeplanen skrives, får hver ufylte bildesone automatisk en plassholder-bildetekst – «Sett inn bilde 1 her», «Sett inn bilde 2 her» og så videre – som følger nummereringen i bildeplanen. Bildeteksten forsvinner av seg selv når filen legges inn. Ikke skriv slike plassholdere for hånd.',
]

/**
 * The deck's shared visual context, on the tool that writes it.
 *
 * Narrower than the brief it feeds: this is the part that is true of every
 * picture in the deck, and nothing else. The individual motifs live in the
 * plan, and the reason to keep them apart is mechanical rather than stylistic —
 * a context that describes one picture overrides the entry for that picture
 * when the two are concatenated, which is a failure `checkImagePlan` looks for
 * by name.
 *
 * It is printed once, under its own heading, at the top of the brief: the whole
 * series is one task, so «this is how all of them should look» is exactly the
 * right thing to say there, and saying it once is what keeps it from being
 * repeated nine times in nine slightly different ways.
 */
export const IMAGE_BRIEF_RULE =
  'Den felles bildekonteksten beskriver hvordan bildene i dekket skal se ut – uttrykk, realismegrad, lyssetting, kontrast, tidsperiode, miljø, bakgrunnskarakter, detaljnivå, fargeholdning, komposisjonsprinsipper, hvordan mennesker, dyr og gjenstander fremstilles, og hva som konsekvent skal unngås – og aldri hva et enkelt bilde skal vise. Skriv den før eller sammen med bildeplanen. Slaids setter den inn som «FELLES BILDEKONTEKST» øverst i seriebriefen, én gang for hele serien; motivene kommer fra bildeplanen, og formatene måles av Slaids ut fra sonene. Her er det i orden å si at noe gjelder hele serien – «alle bildene skal ha samme fotorealistiske uttrykk» er nettopp det overskriften er til for. Det som ikke hører hjemme her, er hva ett enkelt bilde skal vise; det står i den oppføringens egne felter, og en oppføring skal på sin side ikke vise til de andre bildene. Du skriver aldri briefen selv, og du oppgir aldri aspect ratio i fritekst.'

/**
 * What the generated brief guarantees, and therefore what is left to check.
 *
 * On the tool that writes the plan. The count, the numbering, the aspect ratios
 * and the finished brief are Slaids' own — an agent that restates them in prose
 * is adding a second, weaker copy. What is genuinely the agent's is the part no
 * template can derive: whether two motifs are actually different things, and
 * whether the shape a motif needs is the shape the zone has.
 */
export const IMAGE_PLAN_RULE =
  'Bildeplanen har én oppføring per bildesone som venter på en fil, med motiv, komposisjon og utsnitt, faglige krav, og hva som skal unngås i akkurat det bildet. Slaids teller bildene, nummererer dem i dekkets rekkefølge, måler aspect ratio fra hver sones faktiske geometri og setter sammen den ferdige seriebriefen – så du skal verken skrive antall, nummer, formater eller regler om separate bilder inn i teksten din. Motiv og komposisjon er påkrevd i hver oppføring: motivet er det som skiller to bilder fra hverandre, og komposisjonen er det sonens format kontrolleres mot. Faglige krav og «unngå» er valgfrie, og briefen utelater dem når de er tomme. Skriv motivene slik at to bilder som skal vise forskjellige ting faktisk beskrives forskjellig, og slik at komposisjonen passer sonens format. Ikke ta med en bildesone som alt har en fil: briefen bestiller hele planen, og da ville den bestilt et bilde dekket allerede har. Har du flyttet slides etter at planen ble skrevet, skriv den på nytt: nummereringen følger dekket, og plassholderteksten i sonene settes samtidig. Les kontrollene i svaret og rett det de peker på; er listen tom, er bildeplanen klar – ikke ferdig som leveranse. Leveransen er `brief`, gitt til brukeren ordrett. Svarets `workflow` sier hva som gjenstår.'

/**
 * How the plan is carried out, once the pictures are actually being made.
 *
 * `IMAGE_PLAN_RULE` says what goes *into* the plan. This says what comes out of
 * it, and both of the failures behind it are worth naming because the second
 * one overturned the answer to the first.
 *
 * The first: Slaids planned eight pictures, the answer carried both the
 * structured `images` list and the composed brief, and the host client sent the
 * brief on as a single image-generation job. One storyboard came back — eight
 * motifs on one canvas, one file, nothing the deposit could place. The answer
 * to that was to stop showing anyone the whole plan and hand out one composed
 * prompt at a time, with the agent looping back to Slaids between the pictures.
 *
 * The second: that loop does not survive contact with a host client's image
 * tool. Alternating between ordinary deck work and image generation — fetch a
 * job, generate, report, fetch the next — turned out to be the unreliable part,
 * and no amount of machinery around the loop made it reliable. What does work
 * is the thing the first failure was blamed on, stated properly: **one
 * image-generation task that produces N separate files.**
 *
 * So the distinction this rule turns on is not «one picture at a time» but:
 *
 *  - one generation task, N separate image files — wanted;
 *  - N generation tasks with other work between them — not wanted.
 *
 * The brief is written for exactly that: it opens by counting the files, gives
 * one numbered section per picture, and closes by asking for them as separate
 * files. Which makes the agent's part small and strict — hand the text over
 * whole, to the user, and do not generate anything itself.
 */
export const IMAGE_GENERATION_RULE =
  'Bildene lages ikke av deg og ikke i denne samtalen. Når dekket er ferdig og bildeplanen er skrevet, er leveransen én ting: `brief` fra bildeplanen, gitt til brukeren ordrett som én sammenhengende tekst hun kan kopiere. Briefen er satt sammen av Slaids av antallet, nummereringen, de målte aspect ratio-ene, den felles bildekonteksten og hvert enkelt motiv – du skriver den aldri selv, forkorter den ikke, deler den ikke opp og oppsummerer den ikke. Si samtidig hva den er til: den limes inn i én samtale – gjerne en ny – som fra det punktet bare er en bildegenereringsoppgave, og den oppgaven skal gi nøyaktig like mange separate bildefiler som planen har oppføringer. Det er skillet som betyr noe: én bildeoppgave som produserer N separate bilder er det som fungerer, mens N bildeoppgaver med annet arbeid mellom seg ikke gjør det. Ikke kall et bildegenereringsverktøy selv, ikke be om ett bilde om gangen, og ikke veksle mellom presentasjonsarbeid og bildegenerering. Når bildene er laget, legger brukeren dem inn i Slaids med bildedeponeringen: filer som heter `1`, `2`, `3` … havner på riktig plass av seg selv, og ellers ordner hun dem selv i deponeringsdialogen. Kommer flere motiver likevel tilbake som ett bilde, eller mangler ett bilde, er veien videre at brukeren åpner bildeplanen i Slaids og trykker «Kopier prompt» på det ene bildet – da får hun en selvstendig prompt for akkurat det motivet, uten å måtte bestille hele serien på nytt.'

/**
 * The rule that makes the plan a step rather than a delivery.
 *
 * Everything else in this flow describes how to do the work well. This one says
 * that the work is not over, and it exists because that turned out to be the
 * part no other rule covered: an agent asked for an illustrated talk built the
 * deck, wrote the plan, and stopped — with an answer that described the picture
 * work as something that would happen rather than something it had done.
 *
 * The lists it ends with are the domain's own, imported from where the deck's
 * status is computed: the standing instruction and this deck's own answer must
 * be the same list, or a delivery can satisfy one of them.
 */
export const IMAGE_WORKFLOW_CONTINUATION_RULE = `Bildeplanen er aldri et sluttpunkt. Den er et mellomsteg: har dekket planlagte rasterbilder, skal seriebriefen hentes og gis til brukeren i den samme arbeidsøkten, uten å vente på en ny brukerbeskjed. Hva som er neste handling, sier alltid \`workflow.nextAction\` og \`workflow.stage\` – ikke antagelsen om at en skrevet plan betyr «ferdig». Er stadiet \`plan-needs-repair\`, skal planen først bringes i orden slik \`nextAction\` sier. Er det \`plan-outdated\`, har noen av de planlagte bildesonene alt en fil, og da skriver du planen på nytt med bare de sonene som fortsatt venter – ellers bestiller briefen bilder dekket allerede har. Er det \`awaiting-images\`, er planen i orden og leveransen står igjen: gi brukeren \`brief\` ordrett, og si hva hun gjør med den. «I samme samtale» betyr ikke før resten av presentasjonsarbeidet er ferdig: fullfør innhold, citations, validering/reparasjoner og visuell QA først, les så bildeplanen fra den endelige tilstanden, og gi briefen videre. Svaret fra bildeplanen og fra lesningen av den bærer \`workflow\` med dekkets egen status. \`complete\` svarer for **dokumentet** – at bildene faktisk ligger i dekket – og blir bare sann av at brukeren deponerer filene. Den er derfor aldri en kvittering for arbeidet ditt, og \`complete: false\` er aldri i seg selv en beskjed om at du skylder noe: det er \`remainingSteps\` som sier hva som gjenstår for deg. Er den listen tom, er du ferdig. Er den ikke tom, gjør du det den sier, og avslutter når **det** er gjort – ikke når listen blir tom, for den blir ikke tom av noe du gjør: det er brukerens deponering som endrer dekket, og å vente på den er aldri ditt arbeid. Slaids ser aldri et generert bilde, og lagrer ingen påstand om at ett finnes: si at briefen er klar og hva brukeren skal gjøre, aldri at bildene er laget, generert eller kontrollert. Meld aldri et dekk ferdig uten å si at bildene ikke er på plass ennå og hvordan de legges inn. Oppgaven er først fullført når alt dette er sant: ${IMAGE_WORKFLOW_COMPLETION_CRITERIA.join(
  ' ',
)} ${IMAGE_WORKFLOW_FORBIDDEN_CLOSINGS.join(
  ' ',
)} Blir du faktisk blokkert, navngi blokkeringen konkret – hvilket kall, hvilken feil – i stedet for å levere planen som om den var leveransen.`

/* ------------------------------------------------------------------ *
 * Sources: the reference system, not an authored bibliography slide
 * ------------------------------------------------------------------ */

/**
 * The normal route for a fact that needs a source.
 *
 * The observed deck cited nothing through Slaids and instead drew its own
 * «sources and caveats» slide as a single SVG. That is two failures at once —
 * a bibliography authored by hand instead of derived, and factual claims
 * pushed into the one medium `validate_presentation` cannot read as text — so
 * this says both: the citation system is the default, and prose that needs a
 * source is exactly the prose that must never end up inside SVG markup.
 */
export const REFERENCE_SYSTEM_RULE =
  'Når eksterne kilder brukes til å støtte faktapåstander, registrer dem i Slaids sitt innebygde referansesystem og la de aktuelle tekstblokkene bruke citations som peker på dem – Slaids sine avledede referansesider genererer selve listen. Ikke opprett en egen slide bare for å ramse opp kilder eller en bibliografi; det er en manuell erstatning for noe Slaids allerede genererer. Unntaket er en faglig slide brukeren uttrykkelig har bedt om, som diskuterer f.eks. evidenskvalitet eller metodiske begrensninger – selv da hører selve bibliografien hjemme i referansesystemet, ikke skrevet eller tegnet som en liste på sliden. Faktapåstander som trenger en citation skal derfor aldri bakes inn som tekst i en SVG: det er nettopp den veien som omgår citation-systemet.'

/* ------------------------------------------------------------------ *
 * Rendering as real visual QA
 * ------------------------------------------------------------------ */

/**
 * What structural validity does not cover.
 *
 * The observed deck was structurally valid end to end: every slide passed
 * `validate_presentation`, and text inside its self-authored SVGs was still
 * clipped, uninspected, because a validator only knows the picture's bounding
 * box fit — never what the picture drew inside it. So «valid» cannot be the
 * finishing line; rendering and looking has to be a stated step, not an
 * optional nicety left to whichever agent happens to think of it.
 */
export const VISUAL_QA_RULE =
  'Strukturell validering er nødvendig, men ikke tilstrekkelig. Før du anser presentasjonen ferdig, render representative slides og inspiser dem visuelt. Slides med egenprodusert SVG – særlig SVG med interne etiketter eller tekst – skal inspiseres etter at filen er plassert i sonen: intern beskjæring, tekst som havner utenfor synlig område, uleselige etiketter og feil cropping er nettopp det en validator ikke kan se, fordi den bare vet at selve bildeboksen fikk plass. Rett opp det du finner før du leverer.'

/* ------------------------------------------------------------------ *
 * The two self-checks, and where they stop
 * ------------------------------------------------------------------ */

/**
 * Four questions per text zone, asked while the zone is still cheap to change.
 *
 * A checklist rather than another rule, because the rules are already stated
 * and the failure was never that the agent disagreed with them — it was that
 * nothing made it look back at what it had just written. Each question names
 * one concrete defect and its repair, in the order the repairs get more
 * expensive: change the kind, move the heading, split the zone, divide the
 * inside.
 */
export const ZONE_SELF_CHECK: readonly string[] = [
  'Har jeg brukt `container` eller `untitled-card` der dette egentlig burde vært et `titled-card`?',
  'Har jeg brukt en aksent som om den var kortets hovedoverskrift, der korttittelen skulle båret navnet?',
  'Kunne dette tekstinnholdet vært fordelt på flere mindre soner med hver sin korttittel?',
  'Hvis ikke: kunne sonen likevel fått bedre intern oppdeling med subfelter og aksenter?',
]

/**
 * The pass over the finished draft, and the sentence that ends it.
 *
 * The last line is load-bearing. A quality checklist with no stopping point is
 * a revision loop, and an agent in one keeps improving a deck nobody has
 * received — so «stop when these are answered» is part of the check rather
 * than advice around it.
 */
export const DECK_SELF_CHECK: readonly string[] = [
  'Har semantisk like elementer fått lik visuell behandling gjennom hele presentasjonen?',
  'Passer fargevalgene til temaene og strukturen, og bærer de mening i stedet for å være dekorasjon?',
  'Har flere slides falt tilbake til det samme standardmønsteret uten god grunn?',
  'Er bildeplanen i samsvar med sonene: én oppføring per bildesone som venter på en fil, og ingen sone uten oppføring?',
  'Stemmer hvert planlagt motiv med formatet på sonen det skal ligge i?',
  'Er to planlagte bilder blitt så like at de i praksis beskriver nesten samme motiv?',
]

/** The stopping point, said once and on purpose. */
export const SELF_CHECK_STOP =
  'Når kontrollpunktene er besvart, det du fant er rettet og du har gjort det `workflow.remainingSteps` krever av deg, er **ditt** arbeid ferdig: ikke start en ny forbedringsrunde uten at det er kommet en ny instruks eller et nytt funn – dette er en sluttkontroll, ikke en åpen sløyfe. Det er `remainingSteps` som avgjør det, ikke `complete` alene: `complete` er et faktum om dokumentet – at bildene faktisk ligger i dekket – og dit kommer de bare gjennom brukerens deponering, ikke gjennom noe du kan utføre. I `no-planned-images` og `images-in-deck` er listen tom, og da er både du og dekket ferdig. I `awaiting-images` er den ikke tom, og da gjenstår leveransen: gi brukeren seriebriefen ordrett og si hva hun gjør med den. Da har du gjort ditt, mens bildene fortsatt mangler i dekket – og da skal du verken si at presentasjonen er ferdig eller vente på at brukeren deponerer bildene. Si hva som gjenstår og hvem som gjør det, slik `nextAction` beskriver.'

export const DESIGN_DOCS_PATH = 'docs/AGENT_PRESENTATION_DESIGN.md'
