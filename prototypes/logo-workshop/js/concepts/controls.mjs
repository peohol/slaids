/*
 * Kortform for justeringene et forslag tilbyr. `value` er originalens verdi og
 * endres aldri; en justert variant lagrer bare avvikene fra den.
 *
 * @typedef {{ key: string, label: string, value: number, min: number, max: number, step: number, unit: string }} Control
 */
export const control = (key, label, value, min, max, step = 1, unit = '') => ({ key, label, value, min, max, step, unit })

/** Avstanden mellom flatene. Heter det samme overalt, fordi den er Slaids' faste mellomrom. */
export const gap = (value, min = 4, max = 36) => control('g', 'Mellomrom', value, min, max)
