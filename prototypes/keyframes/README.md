# Prototype: redigering av nøkkelbilder

En frittstående prøveside for redigeringsflaten i `IMPLEMENTATION_PLAN.md` § 24.2 J. Den finnes for at
eieren skal kunne prøve og vurdere opplevelsen før den endelige flaten bygges.

- Slidene tegnes av appens egne komponenter (`DeckPageView`). Nøkkelbildet legges på etterpå
  (`src/render/painter.ts` og `src/keyframes.css`), uten å endre geometri eller DOM.
- Alt ligger i minnet. Ingenting lagres, og en ny innlasting begynner på nytt.
- Typene i `src/model/types.ts` er prototypens egne. Datakontrakten står i planen.
- Ingenting i appen importerer herfra.

## Kjøre

```bash
npm ci                                    # i roten
cd prototypes/keyframes && npx vite       # http://localhost:5182
npx vitest run prototypes/keyframes       # fra roten
```

Siden publiseres som et eget Vercel-prosjekt, adskilt fra appen.
