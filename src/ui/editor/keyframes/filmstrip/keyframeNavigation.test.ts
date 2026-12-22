import { describe, expect, it } from 'vitest'
import { keyframeTestDeck } from '../../../../domain/keyframes/testSlide'
import type { Keyframe } from '../../../../domain/keyframes/types'
import { arrivalKeyframe, neighbouringKeyframe } from './keyframeNavigation'

const three: Keyframe[] = ['a', 'b', 'c'].map((id) => ({ id, elements: {} }))
const { slide } = keyframeTestDeck(three)
const { slide: bare } = keyframeTestDeck()

describe('veien gjennom nøkkelbildene', () => {
  it('går ett steg om gangen', () => {
    expect(neighbouringKeyframe(slide, 'a', 1)).toBe('b')
    expect(neighbouringKeyframe(slide, 'c', -1)).toBe('b')
  })

  it('går ut av sliden etter det siste og før det første', () => {
    expect(neighbouringKeyframe(slide, 'c', 1)).toBeNull()
    expect(neighbouringKeyframe(slide, 'a', -1)).toBeNull()
    expect(neighbouringKeyframe(bare, null, 1)).toBeNull()
  })

  it('regner fra det første når det valgte ikke finnes', () => {
    expect(neighbouringKeyframe(slide, null, 1)).toBe('b')
    expect(neighbouringKeyframe(slide, 'borte', -1)).toBeNull()
  })

  it('åpner en slide på det første nøkkelbildet forfra og det siste bakfra', () => {
    expect(arrivalKeyframe(slide, 1)).toBe('a')
    expect(arrivalKeyframe(slide, -1)).toBe('c')
    expect(arrivalKeyframe(bare, -1)).toBeNull()
  })
})
