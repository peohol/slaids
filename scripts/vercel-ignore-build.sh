#!/bin/sh
# Vercels «Ignored Build Step», koblet inn som `ignoreCommand` i vercel.json.
# Avslutter med 0 når bygget hoppes over, 1 når det kjøres. Hver avgjørelse
# skrives som én linje i byggeloggen hos Vercel.
#
# Regelen følger PRINSIPPER.md § 8 i peohol/app-prinsipper: Vercel bygger bare
# det som skal vurderes av et menneske eller ut i den kjørende appen.
#
# Forhåndsvisning (preview) bygges bare for en commit som har
# «[forhåndsvisning]» i commitmeldingen. Den brukes når et menneske må vurdere
# en UI-endring før sammenslåing: sett merket på commiten som er klar til
# vurdering, ikke på hver mellomliggende commit. Se README, «Deploy til Vercel».
#
# Produksjon bygges når commiten er nyere enn forrige vellykkede
# produksjonsbygg (VERCEL_GIT_PREVIOUS_SHA) OG endringene siden da har
# driftseffekt. Hva som har driftseffekt avgjøres av den samme regeltabellen
# som styrer CI (`node scripts/ci-plan.mjs driftseffekt`), ikke av en egen
# liste her. Grunnlaget er alt som er endret siden forrige produksjonsbygg, så
# en kodeendring etter noen hoppede dokumentasjonscommiter blir alltid med.
#
# Vakten mot eldre bygg: Vercel tar i bruk hvert ferdige produksjonsbygg i den
# rekkefølgen byggene blir ferdige. Når GitHubs varsler kommer sent fram, kan en
# eldre commit bygges etter en nyere og erstatte den på de offentlige domenene.
# Derfor bygges aldri en commit som er eldre enn forrige produksjonsbygg:
#   - forrige bygg er en forfar til denne commiten  -> nyere, se driftseffekt
#   - denne commiten er en forfar til forrige bygg  -> eldre, hopp over
#   - ellers (forrige bygg mangler, eller ingen av dem er forfar til den
#     andre: sidelinje eller omskrevet gren) -> slektskapet
#     er ukjent; hopp over, så produksjonen aldri flyttes bakover
#
# Vercels klone er grunn (de siste 10 commitene). Når mange commiter uten
# driftseffekt er hoppet over, kan forrige produksjonsbygg ligge lenger tilbake
# enn klonen rekker. Skriptet henter da hele historikken (bare commiter og
# trær, ingen filinnhold; under ett sekund) fra GitHub før det avgjør, så
# slektskapet blir sikkert. Det FORUTSETTER AT REPOET ER OFFENTLIG: Vercels
# bygg har ingen Git-tilgang. Feiler hentingen, står det i loggen, og bygget
# hoppes over; da gjelder overstyringen under.
#
# Er driftseffekten uklar (kommandoen feiler, node mangler), bygges det: et
# bygg for mye er billig, et manglende bygg er det ikke.
#
# Første bygg på en gren bygges alltid, og det samme gjør et nytt bygg av samme
# commit. Tilbakerulling påvirkes ikke: Vercels Instant Rollback gjenbruker et
# eksisterende bygg og kjører aldri dette steget.
#
# Overstyring: sett SLAIDS_ALLOW_OLDER_BUILD=1 i Vercel-prosjektet for ett bygg
# (f.eks. etter en omskrevet main), og fjern den etterpå. Da bygges produksjon
# uansett.

MARKER='[forhåndsvisning]'

build() {
  echo "Bygger: $1"
  exit 1
}

skip() {
  echo "Hopper over: $1"
  exit 0
}

has_commit() {
  git cat-file -e "$1^{commit}" 2>/dev/null
}

# Commitmeldingen til commiten som bygges.
commit_message() {
  git log -1 --format=%B "${VERCEL_GIT_COMMIT_SHA:-HEAD}" 2>/dev/null || printf '%s\n' "$VERCEL_GIT_COMMIT_MESSAGE"
}

# Adressene historikk kan hentes fra, én per linje: det offentlige
# GitHub-repoet bygget kommer fra, og klonens egen `origin` om den finnes.
history_sources() {
  if [ "${VERCEL_GIT_PROVIDER:-github}" = "github" ] && [ -n "$VERCEL_GIT_REPO_OWNER" ] && [ -n "$VERCEL_GIT_REPO_SLUG" ]; then
    echo "https://github.com/$VERCEL_GIT_REPO_OWNER/$VERCEL_GIT_REPO_SLUG.git"
  fi
  git remote get-url origin 2>/dev/null
}

# Henter hele historikken bak denne commiten og forrige produksjonsbygg, uten
# filinnhold, fra første adresse som har forrige produksjonsbygg. Hver commit
# hentes for seg, så en forrige commit som ikke lenger finnes (omskrevet gren)
# ikke stopper hentingen av denne. Setter fetched=yes når noe ble hentet.
fetched=no
fetch_history() {
  for source in $(history_sources); do
    for sha in "$head" "$previous"; do
      unshallow=
      [ "$(git rev-parse --is-shallow-repository 2>/dev/null)" = true ] && unshallow=--unshallow
      # shellcheck disable=SC2086 # $unshallow er tom eller ett ord.
      if GIT_TERMINAL_PROMPT=0 GIT_HTTP_LOW_SPEED_LIMIT=1000 GIT_HTTP_LOW_SPEED_TIME=20 \
        git fetch --quiet --no-tags --filter=blob:none $unshallow "$source" "$sha" 2>/dev/null; then
        fetched=yes
      fi
    done
    has_commit "$previous" && return 0
  done
  return 0
}

# Hvordan denne commiten forholder seg til forrige produksjonsbygg: newer,
# older, missing (forrige finnes ikke her) eller unrelated (ingen av dem er
# forfar til den andre: sidelinje, omskrevet gren, eller historikken mellom
# dem mangler i klonen).
relation() {
  has_commit "$previous" || { echo missing; return; }
  if git merge-base --is-ancestor "$previous" "$head" 2>/dev/null; then echo newer; return; fi
  if git merge-base --is-ancestor "$head" "$previous" 2>/dev/null; then echo older; return; fi
  echo unrelated
}

case "$VERCEL_ENV" in
  production) ;;
  preview)
    if commit_message | grep -qiF "$MARKER"; then
      build "commiten er merket $MARKER, så et menneske skal vurdere den før sammenslåing."
    fi
    skip "forhåndsvisning lages bare for en commit merket $MARKER (README, «Deploy til Vercel»)."
    ;;
  *) build "miljøet ${VERCEL_ENV:-(ukjent)} styres ikke av denne regelen." ;;
esac

[ "$SLAIDS_ALLOW_OLDER_BUILD" = "1" ] && build "SLAIDS_ALLOW_OLDER_BUILD=1 er satt i Vercel-prosjektet. Fjern den etter dette bygget."

head=${VERCEL_GIT_COMMIT_SHA:-$(git rev-parse HEAD)}
previous=$VERCEL_GIT_PREVIOUS_SHA

[ -n "$previous" ] || build "grenen har ikke noe tidligere produksjonsbygg."
[ "$previous" = "$head" ] && build "samme commit som forrige produksjonsbygg (nytt bygg av den)."

found=$(relation)
if [ "$found" = missing ] || [ "$found" = unrelated ]; then
  fetch_history
  found=$(relation)
fi

case "$found" in
  newer)
    if node "$(dirname "$0")/ci-plan.mjs" driftseffekt "$previous" "$head"; then
      skip "ingenting endret siden forrige produksjonsbygg (${previous}) har driftseffekt."
    fi
    build "${head} er nyere enn forrige produksjonsbygg (${previous}), og endringene har driftseffekt eller kunne ikke vurderes."
    ;;
  older)
    skip "${head} er eldre enn forrige produksjonsbygg (${previous})."
    ;;
esac

override="Skal den likevel bygges, sett SLAIDS_ALLOW_OLDER_BUILD=1 i Vercel-prosjektet for ett bygg."
if [ "$fetched" != yes ]; then
  skip "kunne ikke hente historikk fra GitHub (er repoet fortsatt offentlig?), så det kan ikke avgjøres om ${head} er nyere enn forrige produksjonsbygg (${previous}). Produksjonen flyttes aldri bakover på usikkert grunnlag. ${override}"
fi
if [ "$found" = missing ]; then
  skip "forrige produksjonsbygg (${previous}) finnes ikke i historikken, heller ikke på GitHub (omskrevet gren?), så det kan ikke avgjøres om ${head} er nyere. ${override}"
fi
skip "verken ${head} eller forrige produksjonsbygg (${previous}) er forfar til den andre (sidelinje eller omskrevet gren?), så det kan ikke avgjøres hvilken som er nyest. ${override}"
