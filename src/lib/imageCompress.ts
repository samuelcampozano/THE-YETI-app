const MAX_EDGE = 1200
const MAX_BYTES = 250 * 1024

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

function canvasBlob(canvas: HTMLCanvasElement, type: string, quality: number) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Photo compression failed.'))),
      type,
      quality,
    )
  })
}

/** Resize and encode a selected photo for a fast, mobile-friendly upload. */
export async function compressImage(file: File): Promise<File> {
  if (!file.type.startsWith('image/')) throw new Error('Choose an image to continue.')

  const image = await loadImage(file)
  let scale = Math.min(1, MAX_EDGE / Math.max(image.naturalWidth, image.naturalHeight))

  for (let resizeAttempt = 0; resizeAttempt < 4; resizeAttempt += 1) {
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Photo compression is not available in this browser.')
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(image, 0, 0, canvas.width, canvas.height)

    for (let quality = 0.84; quality >= 0.4; quality -= 0.11) {
      const blob = await canvasBlob(canvas, 'image/jpeg', quality)
      if (blob.size <= MAX_BYTES) {
        const name = file.name.replace(/\.[^.]+$/, '') || 'yeti-purity'
        return new File([blob], `${name}.jpg`, { type: 'image/jpeg', lastModified: Date.now() })
      }
    }
    scale *= 0.78
  }

  throw new Error('This photo is too large to upload. Try a smaller image.')
}

export default compressImage
