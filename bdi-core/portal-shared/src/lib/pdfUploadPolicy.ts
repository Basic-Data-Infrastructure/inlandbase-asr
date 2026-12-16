/** Leave multipart overhead below the service's 10 MB request-body limit. */
export const MAX_PDF_BYTES = 10 * 1024 * 1024 - 64 * 1024

/** The screenshot types an upload that takes images accepts besides a PDF. */
const IMAGE_TYPES = ['image/png', 'image/jpeg']
const IMAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg']

/** The file input's `accept`: a PDF, or with `images` also a PNG or JPG screenshot. */
export function uploadAccept(images = false): string {
  return images ? ['application/pdf', '.pdf', ...IMAGE_TYPES, ...IMAGE_EXTENSIONS].join(',') : 'application/pdf,.pdf'
}

export function pdfUploadRejection(
  file: Pick<File, 'name' | 'type' | 'size'>,
  images = false,
): 'notPdf' | 'tooLarge' | undefined {
  const name = file.name.toLowerCase()
  const pdf = file.type === 'application/pdf' || name.endsWith('.pdf')
  const image = images && (IMAGE_TYPES.includes(file.type) || IMAGE_EXTENSIONS.some((extension) => name.endsWith(extension)))
  if (!pdf && !image) return 'notPdf'
  return file.size > MAX_PDF_BYTES ? 'tooLarge' : undefined
}
