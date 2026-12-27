// Leave space for multipart headers and Next.js Server Action fields under the default/proxy caps.
export const UPLOAD_REQUEST_BUDGET_BYTES = 900 * 1024;
const DEFAULT_MAX_INPUT_BYTES = 5 * 1024 * 1024;
const PASSTHROUGH_FALLBACK_BYTES = 3.5 * 1024 * 1024;

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

const EXT_TO_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

function resolveMimeType(file: File): string {
  const declared = (file.type || '').toLowerCase().trim();
  if (ALLOWED_MIME_TYPES.has(declared)) {
    return declared === 'image/jpg' ? 'image/jpeg' : declared;
  }
  if (!declared) {
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    if (EXT_TO_MIME[ext]) return EXT_TO_MIME[ext];
  }
  return declared;
}

/**
 * Validates and compresses large PNG/JPEG/WebP photos client-side before sending
 * them through Next.js Server Actions, preventing 1 MB Server Action / 4.5 MB proxy limits.
 */
export async function prepareUploadPhoto(
  file: File,
  options: { maxInputBytes?: number } = {}
): Promise<File> {
  const maxInputBytes = options.maxInputBytes ?? DEFAULT_MAX_INPUT_BYTES;
  const maxMb = Math.round(maxInputBytes / (1024 * 1024));
  const mime = resolveMimeType(file);

  if (!ALLOWED_MIME_TYPES.has(mime)) {
    throw new Error('Choose a PNG, JPEG, or WebP photo.');
  }
  if (!file.size) {
    throw new Error('The selected file is empty.');
  }
  if (file.size > maxInputBytes) {
    throw new Error(`The photo exceeds ${maxMb} MB.`);
  }

  const normalizedInput =
    file.type === mime ? file : new File([file], file.name, { type: mime });

  if (normalizedInput.size <= UPLOAD_REQUEST_BUDGET_BYTES) {
    return normalizedInput;
  }

  let image: ImageBitmap;
  try {
    image = await createImageBitmap(normalizedInput);
  } catch {
    if (normalizedInput.size <= PASSTHROUGH_FALLBACK_BYTES) {
      return normalizedInput;
    }
    throw new Error('Cannot optimize this photo. Try exporting it as JPEG or PNG.');
  }

  const canvas = document.createElement('canvas');
  try {
    const context = canvas.getContext('2d');
    if (!context) {
      if (normalizedInput.size <= PASSTHROUGH_FALLBACK_BYTES) {
        return normalizedInput;
      }
      throw new Error('Cannot optimize this image.');
    }

    for (const edge of [2560, 2048, 1600, 1280, 960, 640, 384]) {
      const scale = Math.min(1, edge / Math.max(image.width, image.height));
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/webp', 0.88)
      );
      if (blob && blob.size > 0 && blob.size <= UPLOAD_REQUEST_BUDGET_BYTES) {
        // Browsers without WebP encoding support return a PNG.
        const ext = blob.type === 'image/webp' ? 'webp' : 'png';
        const baseName = file.name.replace(/\.[^.]+$/, '') || 'photo';
        return new File([blob], `${baseName}.${ext}`, { type: blob.type });
      }
    }

    if (normalizedInput.size <= PASSTHROUGH_FALLBACK_BYTES) {
      return normalizedInput;
    }
    throw new Error('Cannot optimize this image.');
  } finally {
    image.close();
    canvas.width = 0;
    canvas.height = 0;
  }
}
