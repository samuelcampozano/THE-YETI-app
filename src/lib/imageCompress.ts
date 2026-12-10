const IMAGE_MAX_EDGE = 1200
const IMAGE_MAX_BYTES = 250 * 1024
const THUMBNAIL_MAX_EDGE = 512
const THUMBNAIL_MAX_BYTES = 45 * 1024

export type PreparedPurityMedia = {
  imageFile: File
  imageBase64: string
  thumbnailBase64: string
}

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file)
    const image = new Image()
    image.onload = () => {
      URL.revokeObjectURL(objectUrl)
      resolve(image)
    }
    image.onerror = () => {
      URL.revokeObjectURL(objectUrl)
      reject(new Error('This photo could not be opened. Try another one.'))
    }
    image.src = objectUrl
  })
}

function canvasBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Photo compression failed.'))),
      'image/jpeg',
      quality,
    )
  })
}

function makeCanvas(image: HTMLImageElement, maxEdge: number, scale = 1) {
  const factor = Math.min(1, maxEdge / Math.max(image.naturalWidth, image.naturalHeight)) * scale
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(image.naturalWidth * factor))
  canvas.height = Math.max(1, Math.round(image.naturalHeight * factor))
  const context = canvas.getContext('2d', { alpha: false })
  if (!context) throw new Error('Photo compression is not available in this browser.')
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  return canvas
}

async function dataUri(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ''
  const chunkSize = 8192
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize))
  }
  return `data:image/jpeg;base64,${btoa(binary)}`
}

async function prepareFullImage(image: HTMLImageElement, fileName: string): Promise<{ file: File; base64: string }> {
  for (let resizeAttempt = 0; resizeAttempt < 6; resizeAttempt += 1) {
    const canvas = makeCanvas(image, IMAGE_MAX_EDGE, 0.9 ** resizeAttempt)
    for (const quality of [0.84, 0.76, 0.68, 0.60, 0.52]) {
      const blob = await canvasBlob(canvas, quality)
      if (blob.size <= IMAGE_MAX_BYTES) {
        const name = fileName.replace(/\.[^.]+$/, '') || 'yeti-purity'
        const file = new File([blob], `${name}.jpg`, { type: 'image/jpeg', lastModified: Date.now() })
        return { file, base64: await dataUri(blob) }
      }
    }
  }
  throw new Error('This photo is too large to upload. Try a smaller image.')
}

async function prepareThumbnail(image: HTMLImageElement): Promise<string> {
  for (let resizeAttempt = 0; resizeAttempt < 7; resizeAttempt += 1) {
    const canvas = makeCanvas(image, THUMBNAIL_MAX_EDGE, 0.88 ** resizeAttempt)
    const blob = await canvasBlob(canvas, 0.72)
    if (blob.size <= THUMBNAIL_MAX_BYTES) return dataUri(blob)
  }
  throw new Error('This photo could not be prepared. Try another one.')
}

/** Creates a compact publish JPEG and an inexpensive preview JPEG from one image decode. */
export async function preparePurityMedia(file: File): Promise<PreparedPurityMedia> {
  if (!file.type.startsWith('image/')) throw new Error('Choose an image to continue.')

  const image = await loadImage(file)
  const [full, thumbnailBase64] = await Promise.all([
    prepareFullImage(image, file.name),
    prepareThumbnail(image),
  ])
  return { imageFile: full.file, imageBase64: full.base64, thumbnailBase64 }
}

/** Backwards-compatible helper for callers that only need the full JPEG. */
export async function compressImage(file: File): Promise<File> {
  return (await preparePurityMedia(file)).imageFile
}

export default compressImage
