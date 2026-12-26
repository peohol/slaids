/*
 * Skrifter til navnet. Bokstavene er omriss, så verken verkstedet eller de
 * eksporterte filene trenger skriften. `tracking` er bokstavavstanden vi starter
 * med, i tusendeler av versalhøyden: store ord i en logo tåler tettere sats.
 *
 * @typedef {{ glyphs: Record<string, string>, words: Record<string, number[]> }} Outline
 * @typedef {{ id: string, name: string, idea: string, tracking: number, weights: Outline[] }} Typeface
 */
import { drawnOutlines } from './drawn-letters.mjs'
import { outlines } from './glyphs.mjs'

/** @type {Typeface[]} */
export const typefaces = [
  { id: 'T01', name: 'Inter', idea: 'Skriften i Slaids’ eget grensesnitt. Nøytral, tydelig og kjent.', tracking: -25, weights: outlines.inter },
  { id: 'T02', name: 'Plus Jakarta Sans', idea: 'Vennlig og moderne, med runde former som svarer på hjørnene i symbolet.', tracking: -25, weights: outlines['plus-jakarta-sans'] },
  { id: 'T03', name: 'Schibsted Grotesk', idea: 'Laget for norske nettaviser. Fast og saklig, med litt egenart i a-en.', tracking: -25, weights: outlines['schibsted-grotesk'] },
  { id: 'T04', name: 'Instrument Sans', idea: 'Litt smal og presis. Kjennes som et verktøy, ikke som reklame.', tracking: -20, weights: outlines['instrument-sans'] },
  { id: 'T05', name: 'Archivo', idea: 'Kraftig og tett, i slekt med avisoverskrifter. Gir navnet mest tyngde.', tracking: -15, weights: outlines.archivo },
  { id: 'T06', name: 'Outfit', idea: 'Tegnet av sirkler og rette streker. Enkel a og enkel d gir et rolig ordbilde.', tracking: -10, weights: outlines.outfit },
  { id: 'T07', name: 'Sora', idea: 'Bred og teknisk, med firkantede svinger som ligner på symbolet.', tracking: -40, weights: outlines.sora },
  { id: 'T08', name: 'Bricolage Grotesque', idea: 'Skarpe innsnitt og uventede detaljer. Den som tydeligst har en stemme.', tracking: -15, weights: outlines['bricolage-grotesque'] },
  { id: 'T09', name: 'Unbounded', idea: 'Svært bred og rund. Navnet blir nesten et symbol selv.', tracking: -30, weights: outlines.unbounded },
  { id: 'T10', name: 'Fraunces', idea: 'Myk antikva med store kontraster. Varm motvekt til den strenge geometrien.', tracking: -15, weights: outlines.fraunces },
  { id: 'T11', name: 'Tegnet til G14', idea: 'Egne bokstaver etter regelen i symbolet: rette kanter, og ett rundet hjørne på hver form.', tracking: 0, weights: drawnOutlines },
]

export const LETTERINGS = [['Slaids', 'Slaids'], ['slaids', 'slaids']]
export const WEIGHTS = [[0, 'Lettere'], [1, 'Standard'], [2, 'Tyngre']]
export const typefaceById = (id) => typefaces.find((typeface) => typeface.id === id)
