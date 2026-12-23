export const galleryBatchSize = 30;

// Leave space for the multipart headers and React's Server Action fields.
const requestBudget = 900 * 1024;
const allowedTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];

export async function prepareGalleryPhoto(file: File): Promise<File> {
  if (!allowedTypes.includes(file.type)) throw new Error('Choose a PNG, JPEG or WebP photo.');
  if (!file.size) throw new Error('The file is empty.');
  if (file.size > 5 * 1024 * 1024) throw new Error('The photo exceeds 5 MB.');
  if (file.size <= requestBudget) return file;

  const image = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  try {
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Cannot optimize this image.');
    for (const edge of [2560, 2048, 1600, 1280, 960, 640, 384]) {
      const scale = Math.min(1, edge / Math.max(image.width, image.height));
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', 0.88));
      if (blob && blob.size > 0 && blob.size <= requestBudget) {
        // Browsers without WebP encoding support return a PNG.
        const ext = blob.type === 'image/webp' ? 'webp' : 'png';
        return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.' + ext, { type: blob.type });
      }
    }
    throw new Error('Cannot optimize this image.');
  } finally {
    image.close();
    canvas.width = canvas.height = 0;
  }
}
