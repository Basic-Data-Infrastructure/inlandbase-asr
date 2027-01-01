import { readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { dirname, extname, join, relative, resolve } from 'node:path'
import { inflateSync } from 'node:zlib'

import { describe, expect, it } from 'vitest'

import { declaredThemeValue, TOKENS_CSS } from '@/__tests__/tailwindCss'
import { SHARED } from '@/__tests__/designFeedback'
import { brandScale } from '@/theme/brandScale'

/**
 * The portals, the PrimeVue preset and the Keycloak login read the brand block in tokens.css. An e-mail client or a
 * favicon never sees the portal's CSS, so each of those files holds the hex itself. This spec fails a brand change
 * until every such copy follows, naming it.
 */
const REPO = resolve(process.cwd(), '../../../..')
const tokensCss = readFileSync(TOKENS_CSS, 'utf8')
const brand = brandScale(tokensCss)
const brandColour = brand[600]

/** Every text file that holds the brand colour itself, and how many times; a count catches a half-updated file. */
const TEXT_COPIES: readonly { file: string; copies: number; why: string }[] = [
  { file: 'asr-participant-portal/src/main/webui/public/favicon.svg', copies: 1, why: 'the brand mark as tab icon' },
  { file: 'asr-admin-portal/src/main/webui/public/favicon.svg', copies: 1, why: 'the brand mark as tab icon' },
  { file: 'keycloak-theme/src/email/html/template.ftl', copies: 1, why: 'the brand diamond in Keycloak e-mails' },
  {
    file: 'asr-service/src/main/resources/templates/marketplace/email/layout.html',
    copies: 3,
    why: 'brand diamond, button and fallback link in ASR e-mails',
  },
  {
    file: 'asr-service/src/main/resources/templates/marketplace/email/fragments/status-tone.html',
    copies: 1,
    why: 'the In progress status tone in ASR e-mails',
  },
  {
    file: 'asr-service/src/main/resources/templates/marketplace/email/onboarding-confirm-application.html',
    copies: 1,
    why: 'the tone of the application-received e-mail',
  },
]

/** Raster icons: each is the brand mark, rasterised from favicon.svg, so its centre pixel is the brand colour. */
const RASTER_COPIES = ['asr-participant-portal', 'asr-admin-portal'].flatMap((portal) => [
  `${portal}/src/main/webui/public/favicon.ico`,
  `${portal}/src/main/webui/public/apple-touch-icon.png`,
])

/** Where a brand colour could be copied into something the portals, the login or the e-mails ship. */
const SHIPPED_ROOTS = [
  // core-ui, as this portal installs it (its source is not in the application repository after the split).
  relative(REPO, join(SHARED, 'src')),
  'asr-participant-portal/src/main/webui/src',
  'asr-participant-portal/src/main/webui/public',
  'asr-participant-portal/src/main/webui/design-sync',
  'asr-participant-portal/src/main/webui/index.html',
  'asr-admin-portal/src/main/webui/src',
  'asr-admin-portal/src/main/webui/public',
  'asr-admin-portal/src/main/webui/index.html',
  'keycloak-theme/src',
  'asr-service/src/main/resources',
]
const TEXT_EXTENSIONS = new Set(['.css', '.scss', '.ts', '.tsx', '.vue', '.html', '.ftl', '.svg', '.json', '.properties'])

function filesUnder(path: string): string[] {
  if (!statSync(path).isDirectory()) return [path]
  return readdirSync(path, { withFileTypes: true })
    .filter((entry) => entry.name !== 'node_modules' && entry.name !== '__tests__')
    .flatMap((entry) => filesUnder(join(path, entry.name)))
}

const count = (text: string, hex: string) => text.toLowerCase().split(hex.toLowerCase()).length - 1

/** `#rrggbb` as the `r, g, b` triple an `rgba()` writes. */
function rgbOf(hex: string): [number, number, number] {
  const channel = (at: number) => Number.parseInt(hex.slice(at, at + 2), 16)
  return [channel(1), channel(3), channel(5)]
}

/** The Paeth predictor of the image format: whichever neighbour is nearest `left + up - upLeft`, ties going left, then up. */
function paeth(left: number, up: number, upLeft: number): number {
  const estimate = left + up - upLeft
  const [toLeft, toUp, toUpLeft] = [left, up, upLeft].map((value) => Math.abs(estimate - value))
  if (toLeft! <= toUp! && toLeft! <= toUpLeft!) return left
  return toUp! <= toUpLeft! ? up : upLeft
}

/**
 * The red, green, blue and alpha of the centre pixel of an 8-bit, four-channel, non-interlaced image — the only kind
 * the icons are.
 *
 * @throws Error when the image is of another kind, so a re-exported icon in a new format fails loudly, not silently
 */
function centrePixel(png: Buffer): [number, number, number, number] {
  let offset = 8
  let width = 0
  let height = 0
  const data: Buffer[] = []
  while (offset < png.length) {
    const length = png.readUInt32BE(offset)
    const type = png.toString('latin1', offset + 4, offset + 8)
    const body = png.subarray(offset + 8, offset + 8 + length)
    if (type === 'IHDR') {
      width = body.readUInt32BE(0)
      height = body.readUInt32BE(4)
      if (body[8] !== 8 || body[9] !== 6 || body[12] !== 0) throw new Error('expected an 8-bit RGBA, non-interlaced PNG')
    }
    if (type === 'IDAT') data.push(body)
    offset += 12 + length
  }
  const raw = inflateSync(Buffer.concat(data))
  const stride = width * 4
  let previous: Buffer = Buffer.alloc(stride)
  let row: Buffer = previous
  for (let y = 0; y <= height >> 1; y++) {
    const filter = raw[y * (stride + 1)]!
    row = Buffer.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)))
    for (let x = 0; x < stride; x++) {
      const left = x >= 4 ? row[x - 4]! : 0
      const up = previous[x]!
      const upLeft = x >= 4 ? previous[x - 4]! : 0
      const predictor = [
        0,
        left,
        up,
        (left + up) >> 1,
        paeth(left, up, upLeft),
      ][filter]
      if (predictor === undefined) throw new Error(`unknown PNG filter ${filter}`)
      row[x] = (row[x]! + predictor) & 0xff
    }
    previous = row
  }
  const at = (width >> 1) * 4
  return [row[at]!, row[at + 1]!, row[at + 2]!, row[at + 3]!]
}

/** Every image a raster icon file holds: the `.png` itself, or each compressed image inside a `.ico`. */
function pngImages(path: string): Buffer[] {
  const file = readFileSync(path)
  if (extname(path) === '.png') return [file]
  return Array.from({ length: file.readUInt16LE(4) }, (_, index) => {
    const entry = 6 + 16 * index
    const image = file.subarray(file.readUInt32LE(entry + 12), file.readUInt32LE(entry + 12) + file.readUInt32LE(entry + 8))
    if (image.toString('latin1', 1, 4) !== 'PNG') throw new Error(`${path} image ${index} is not PNG-compressed`)
    return image
  })
}

describe('the brand block', () => {
  it('is what the accent names read, so the views follow it', () => {
    expect(declaredThemeValue('--color-accent')).toBe(brandColour)
    expect(declaredThemeValue('--color-accent-soft')).toBe(brand[50])
  })

  it('writes the focus ring in the brand colour', () => {
    const ring = /^rgba\((\d+),\s*(\d+),\s*(\d+),\s*0\.08\)$/.exec(declaredThemeValue('--color-accent-ring'))

    expect(ring?.slice(1, 4).map(Number), '--color-accent-ring must be --color-brand-600 at 0.08').toEqual(rgbOf(brandColour))
  })

  it('is imported by the Keycloak login theme, which therefore follows it on its next build', () => {
    const loginCssPath = join(REPO, 'keycloak-theme/src/login/main.css')
    const imported = /@import "([^"]+\/theme\/tokens\.css)";/.exec(readFileSync(loginCssPath, 'utf8'))?.[1]

    expect(imported, 'the login stylesheet imports a tokens.css').toBeDefined()
    expect(realpathSync(resolve(dirname(loginCssPath), imported!))).toBe(realpathSync(TOKENS_CSS))
  })
})

describe('copies of the brand colour that cannot read tokens.css', () => {
  it.each(TEXT_COPIES)('$file holds --color-brand-600 $copies time(s): $why', ({ file, copies }) => {
    const text = readFileSync(join(REPO, file), 'utf8')

    expect(count(text, brandColour), `${file} must carry --color-brand-600 (${brandColour}) ${copies} time(s)`).toBe(copies)
  })

  it.each(RASTER_COPIES)('%s has the brand colour at the centre of every size', (file) => {
    for (const image of pngImages(join(REPO, file))) {
      expect(centrePixel(image), `${file}: re-export it from favicon.svg in --color-brand-600 (${brandColour})`).toEqual([
        ...rgbOf(brandColour),
        255,
      ])
    }
  })

  it('are all listed above, so a new copy cannot go unnoticed by the next brand change', () => {
    const listed = new Set([TOKENS_CSS, ...TEXT_COPIES.map(({ file }) => join(REPO, file))])
    const brandValues = [
      ...Object.values(brand),
      declaredThemeValue('--color-accent-dark'),
      declaredThemeValue('--color-accent-raised'),
    ]
    // rgb()/rgba() in either syntax: `47, 62, 224` or `47 62 224`.
    const asRgb = new RegExp(`\\b${rgbOf(brandColour).join('[\\s,]+')}\\b`)

    const unlisted = SHIPPED_ROOTS.flatMap((root) => filesUnder(join(REPO, root)))
      .filter((path) => TEXT_EXTENSIONS.has(extname(path)) && !listed.has(path))
      .filter((path) => {
        const text = readFileSync(path, 'utf8')
        return brandValues.some((hex) => count(text, hex) > 0) || asRgb.test(text)
      })
      .map((path) => relative(REPO, path))

    expect(unlisted, 'read the colour from tokens.css, or list the file in TEXT_COPIES').toEqual([])
  })
})
