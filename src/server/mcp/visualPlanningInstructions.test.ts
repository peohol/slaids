import { describe, expect, it } from 'vitest'
import { RASTER_POLICY, SELF_CHECK_STOP } from '../../agent/design'
import {
  IMAGE_WORKFLOW_COMPLETION_CRITERIA,
  IMAGE_WORKFLOW_FORBIDDEN_CLOSINGS,
} from '../../domain/imageWorkflow'
import { MCP_INSTRUCTIONS } from './instructions'

describe('visual media planning instructions', () => {
  it('requires a deck-level visual pass before assets are produced', () => {
    expect(MCP_INSTRUCTIONS).toMatch(/på dekknivå før du produserer visuelle filer/i)
    expect(MCP_INSTRUCTIONS).toMatch(/før du lager den første visuelle filen/i)
    expect(MCP_INSTRUCTIONS).toMatch(
      /navngitte personer, virkelige steder, bygninger, gjenstander eller historiske scener/i,
    )
    expect(MCP_INSTRUCTIONS).toMatch(/velg medietype ut fra hva publikum trenger å se/i)
  })

  it('does not let an easy SVG replace a useful concrete image', () => {
    expect(MCP_INSTRUCTIONS).toMatch(/et diagram er ikke en erstatning for et konkret motiv/i)
    expect(MCP_INSTRUCTIONS).toMatch(
      /skal ikke erstatte rasterbildet bare fordi SVG kan produseres direkte/i,
    )
    expect(RASTER_POLICY.join(' ')).toMatch(/hjemmelaget SVG eller et abstrakt diagram/i)
  })

  it('lager bildene når bildesonene er stabile, og leverer ikke uten dem', () => {
    expect(MCP_INSTRUCTIONS).toMatch(/med bilder.*bruk bilder.*bilder i hvert steg/i)
    expect(MCP_INSTRUCTIONS).toMatch(
      /innhold, citations, validering og reparasjoner er ferdige og bildesonene er stabile, les bildeplanen på nytt/i,
    )
    expect(MCP_INSTRUCTIONS).toMatch(/pulje for pulje, med ditt eget bildeverktøy/i)
    expect(MCP_INSTRUCTIONS).toMatch(/last det opp rett i sonen sin/i)
    expect(MCP_INSTRUCTIONS).toMatch(/Render slidene med bilder/i)
  })

  it('leaves no trace of the per-picture loop on the surface an agent reads', () => {
    // A surface that still names a job queue, a binding check, a manifest or a
    // digest is a surface that invites an agent back into the loop.
    expect(MCP_INSTRUCTIONS).not.toMatch(/get_next_image_job|verify_image_handoff/)
    expect(MCP_INSTRUCTIONS).not.toMatch(/imagePlanItemId|contentHash|slaids-bilder\.json/)
    expect(MCP_INSTRUCTIONS).not.toMatch(/koblingskontroll/i)
    expect(MCP_INSTRUCTIONS).not.toMatch(/bildejobb/i)
    expect(MCP_INSTRUCTIONS).not.toMatch(/ett kall per planlagt bilde|én jobb om gangen/i)
    expect(MCP_INSTRUCTIONS).not.toMatch(/awaiting-generation|awaiting-deposit|all-reported/)
    expect(MCP_INSTRUCTIONS).not.toMatch(/SHA-256|avtrykk/i)
  })

  it('forces explicit reassessment of a visually concrete deck with zero raster images', () => {
    expect(MCP_INSTRUCTIONS).toMatch(/0 planlagte rasterbilder/i)
    expect(MCP_INSTRUCTIONS).toMatch(/SVG var enklere å lage/i)
    expect(MCP_INSTRUCTIONS).toMatch(/felles bildekontekst uten noen planlagte rasterbilder/i)
  })

  describe('bildeplanen er arbeidsgrunnlaget, ikke leveransen', () => {
    /*
     * The regression, in the plainest form it took: the user asked for an
     * illustrated talk, the agent built the deck, wrote the image plan, and
     * closed the turn with «the presentation is created, the pictures are not
     * inserted yet». Everything asserted here makes that ending visible as the
     * failure it is.
     */

    it('gjør dekkets egen status til stoppkriteriet', () => {
      expect(MCP_INSTRUCTIONS).toMatch(/Bildeplanen er arbeidsgrunnlaget, ikke leveransen/i)
      expect(MCP_INSTRUCTIONS).toMatch(/uten å vente på en ny brukerbeskjed/i)
      expect(MCP_INSTRUCTIONS).toMatch(/`complete` blir true når hvert planlagte bilde er på plass/i)
      expect(MCP_INSTRUCTIONS).toMatch(/`plan-needs-repair`/)
      expect(MCP_INSTRUCTIONS).toMatch(/`awaiting-images`/)
      expect(SELF_CHECK_STOP).toMatch(/`workflow\.remainingSteps` er tom/i)
      expect(SELF_CHECK_STOP).toMatch(/presentasjonen er ikke ferdig/i)
    })

    it('lister fullføringskriteriene og de gale avslutningene, alle sammen', () => {
      for (const line of [...IMAGE_WORKFLOW_COMPLETION_CRITERIA, ...IMAGE_WORKFLOW_FORBIDDEN_CLOSINGS]) {
        expect(MCP_INSTRUCTIONS).toContain(line)
      }
      // And a block has to be nameable, so «blocked» cannot be a feeling.
      expect(MCP_INSTRUCTIONS).toMatch(/navngi blokkeringen konkret/i)
    })
  })
})
