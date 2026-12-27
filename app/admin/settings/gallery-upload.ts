import { prepareUploadPhoto } from '@/lib/admin/image-upload';

export const galleryBatchSize = 30;

export async function prepareGalleryPhoto(file: File): Promise<File> {
  return prepareUploadPhoto(file, { maxInputBytes: 5 * 1024 * 1024 });
}
