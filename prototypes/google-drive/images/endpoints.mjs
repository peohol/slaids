/**
 * PROTOTYPE – testfilene og adressevariantene sondene prøver.
 *
 * Testfilene er offentlige filer andre har delt med «Alle med linken» og
 * omtalt på offentlige nettsider (kilde i `source`). Slaids eier dem ikke og kan
 * ikke styre tilgangen; de kan forsvinne når som helst. Ingen av dem krever
 * resource key, så den delen kan bare testes med en falsk nøkkel.
 *
 * Udokumenterte adresser er merket `documented: false`: de er observert i bruk,
 * men Google har ikke lovet at de består. Drive API (`documented: true`) krever
 * en API-nøkkel eller OAuth og prøves her med vilje uten.
 */

export const FILES = [
  {
    key: 'jpeg',
    label: 'Offentlig JPEG',
    id: '19Fx6pTBdS-ZkoucTCId2QZ0zVgmvOCom',
    expect: 'image',
    source: 'https://justin.poehnelt.com/posts/google-drive-embed-images-403/',
  },
  {
    key: 'png',
    label: 'Offentlig PNG',
    id: '18onwpszLRsc62P92f7biat6ORbXtL7u4',
    expect: 'image',
    source: 'https://dev.to/googleworkspace/embed-images-from-google-drive-in-your-website-11k6',
  },
  {
    key: 'video',
    label: 'Offentlig video (ikke et bilde)',
    id: '1ecsvqBpKI-YoILtv2bd0MmzQLj7ulyqu',
    expect: 'not-image',
    source: 'Testfil fra arbeidsstrøm A (video)',
  },
  {
    key: 'missing',
    label: 'Gyldig form, finnes ikke',
    id: '1AbCdEfGhIjKlMnOpQrStUvWxYz012345',
    expect: 'missing',
    source: 'Oppdiktet id med Drives format (33 URL-sikre tegn)',
  },
]

/** En oppdiktet delingsnøkkel i Drives form, for å se om en unødvendig nøkkel skader. */
export const FAKE_RESOURCE_KEY = '0-AbCdEfGhIjKlMnOpQrStUv'

export function endpointsFor(file) {
  const id = file.id
  const list = [
    { name: 'view-page', documented: true, url: `https://drive.google.com/file/d/${id}/view?usp=sharing` },
    { name: 'uc-export-view', documented: false, url: `https://drive.google.com/uc?export=view&id=${id}` },
    { name: 'usercontent-view', documented: false, url: `https://drive.usercontent.google.com/download?id=${id}&export=view` },
    { name: 'usercontent-download', documented: false, url: `https://drive.usercontent.google.com/download?id=${id}&export=download` },
    { name: 'thumbnail-default', documented: false, url: `https://drive.google.com/thumbnail?id=${id}` },
    { name: 'thumbnail-w1000', documented: false, url: `https://drive.google.com/thumbnail?id=${id}&sz=w1000` },
    { name: 'lh3-plain', documented: false, url: `https://lh3.googleusercontent.com/d/${id}` },
    { name: 'lh3-w400', documented: false, url: `https://lh3.googleusercontent.com/d/${id}=w400` },
    { name: 'lh3-w1600', documented: false, url: `https://lh3.googleusercontent.com/d/${id}=w1600` },
    { name: 'lh3-w4000', documented: false, url: `https://lh3.googleusercontent.com/d/${id}=w4000` },
    { name: 'lh3-s0', documented: false, url: `https://lh3.googleusercontent.com/d/${id}=s0` },
    { name: 'api-media-nokey', documented: true, url: `https://www.googleapis.com/drive/v3/files/${id}?alt=media` },
    {
      name: 'api-meta-nokey',
      documented: true,
      url: `https://www.googleapis.com/drive/v3/files/${id}?fields=id,name,mimeType,size,imageMediaMetadata(width,height,rotation),thumbnailLink`,
    },
  ]
  if (file.key === 'jpeg') {
    list.push(
      {
        name: 'usercontent-view+fakekey',
        documented: false,
        url: `https://drive.usercontent.google.com/download?id=${id}&export=view&resourcekey=${FAKE_RESOURCE_KEY}`,
      },
      {
        name: 'thumbnail-w1000+fakekey',
        documented: false,
        url: `https://drive.google.com/thumbnail?id=${id}&sz=w1000&resourcekey=${FAKE_RESOURCE_KEY}`,
      },
      {
        name: 'lh3-w1600+fakekey',
        documented: false,
        url: `https://lh3.googleusercontent.com/d/${id}=w1600?resourcekey=${FAKE_RESOURCE_KEY}`,
      },
      {
        name: 'api-media-nokey+keyheader',
        documented: true,
        url: `https://www.googleapis.com/drive/v3/files/${id}?alt=media`,
        init: { headers: { 'X-Goog-Drive-Resource-Keys': `${id}/${FAKE_RESOURCE_KEY}` } },
      },
    )
  }
  return list
}
