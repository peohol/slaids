import { describe, expect, it } from 'vitest'
import { driveApiMediaUrl, drivePreviewUrl, driveResourceKeyHeader, driveViewUrl, parseDriveLink } from './driveLink'

const ID = '1ecsvqBpKI-YoILtv2bd0MmzQLj7ulyqu'

function idOf(text: string): string | undefined {
  const result = parseDriveLink(text)
  return result.ok ? result.value.fileId : undefined
}

describe('parseDriveLink (prototype)', () => {
  it.each([
    `https://drive.google.com/file/d/${ID}/view?usp=sharing`,
    `https://drive.google.com/file/d/${ID}/view?usp=drive_link`,
    `https://drive.google.com/file/d/${ID}/preview`,
    `https://drive.google.com/file/d/${ID}/edit`,
    `https://drive.google.com/file/d/${ID}`,
    `https://drive.google.com/file/d/${ID}/`,
    `https://drive.google.com/file/u/0/d/${ID}/view`,
    `https://drive.google.com/open?id=${ID}`,
    `https://drive.google.com/uc?id=${ID}&export=download`,
    `https://docs.google.com/file/d/${ID}/edit`,
    `https://drive.usercontent.google.com/download?id=${ID}&export=view`,
    `  https://DRIVE.GOOGLE.COM/file/d/${ID}/view  `,
  ])('godtar %s', (text) => {
    expect(idOf(text)).toBe(ID)
  })

  it.each([
    `http://drive.google.com/file/d/${ID}/view`,
    `https://user@drive.google.com/file/d/${ID}/view`,
    `https://drive.google.com:8443/file/d/${ID}/view`,
    `https://drive.google.com.evil.example/file/d/${ID}/view`,
    `https://evil-drive.google.com/file/d/${ID}/view`,
    `https://drive.google.com/drive/folders/${ID}`,
    `https://docs.google.com/document/d/${ID}/edit`,
    `https://docs.google.com/presentation/d/${ID}/edit`,
    `https://drive.google.com/file/d/${ID}/view/extra`,
    `https://drive.google.com/file/d/${ID}/copy`,
    `https://drive.google.com/file/d//view`,
    `https://drive.google.com/open`,
    `https://drive.google.com/open?id=kort`,
    `https://drive.google.com/open?id=${ID}&id=${ID.replace('1', '2')}`,
    `https://drive.google.com/file/d/${ID}/view?id=${ID.replace('1', '2')}`,
    `https://drive.google.com/file/d/${ID}/view?resourcekey=a&resourcekey=b`,
    `https://drive.google.com/file/d/${ID}/view?resourcekey=ikke%20gyldig`,
    `<iframe src="https://drive.google.com/file/d/${ID}/preview"></iframe>`,
    'ikke en lenke',
  ])('avviser %s', (text) => {
    expect(parseDriveLink(text).ok).toBe(false)
  })

  it('beholder delingsnøkkelen og bygger adresser bare fra referansen', () => {
    const result = parseDriveLink(`https://drive.google.com/file/d/${ID}/view?usp=sharing&resourcekey=0-AbC_d-123`)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const source = result.value
    expect(source).toEqual({ provider: 'google-drive', fileId: ID, resourceKey: '0-AbC_d-123' })
    expect(driveViewUrl(source)).toBe(`https://drive.google.com/file/d/${ID}/view?resourcekey=0-AbC_d-123`)
    expect(drivePreviewUrl(source)).toBe(`https://drive.google.com/file/d/${ID}/preview?resourcekey=0-AbC_d-123`)
    expect(driveResourceKeyHeader(source)).toBe(`${ID}/0-AbC_d-123`)
    expect(driveApiMediaUrl(source, 'NØKKEL')).toContain(`/drive/v3/files/${ID}?alt=media&key=`)
  })

  it('lagrer ikke delingsstøy', () => {
    const result = parseDriveLink(`https://drive.google.com/file/d/${ID}/view?usp=sharing&ts=123`)
    expect(result.ok && result.value).toEqual({ provider: 'google-drive', fileId: ID })
  })
})
