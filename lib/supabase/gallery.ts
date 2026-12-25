import 'server-only';
import { unstable_cache } from 'next/cache';
import { createAdminClient } from '@/lib/supabase/admin';

export interface PublicGalleryImage {
  id: string;
  src: string;
  alt_pl: string;
  alt_en: string;
}

const GALLERY_URL_TTL_SECONDS = 14400; // 4 hours — safely longer than the 30-min ISR/cache TTL

function isFrameworkControlFlowError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const digest = (err as { digest?: unknown }).digest;
  return (
    typeof digest === 'string' &&
    (digest === 'DYNAMIC_SERVER_USAGE' ||
      digest.startsWith('NEXT_REDIRECT') ||
      digest.startsWith('NEXT_NOT_FOUND') ||
      digest.startsWith('NEXT_HTTP_ERROR_FALLBACK'))
  );
}

const fetchCachedGalleryImages = unstable_cache(
  async (): Promise<PublicGalleryImage[]> => {
    try {
      const adminClient = createAdminClient();
      const { data: assets, error } = await adminClient
        .from('media_assets')
        .select('id, file_path, alt_text_pl, alt_text_en')
        .eq('bucket', 'gallery-images')
        .eq('is_public', true)
        .eq('is_approved', true)
        .order('created_at', { ascending: false })
        .limit(120);

      if (error || !assets || assets.length === 0) {
        if (error) {
          console.error('[Public Gallery] Failed to query media_assets:', error.message);
        }
        return [];
      }

      const paths = assets.map((a) => a.file_path).filter(Boolean);
      if (paths.length === 0) return [];

      const { data: signedList, error: signError } = await adminClient.storage
        .from('gallery-images')
        .createSignedUrls(paths, GALLERY_URL_TTL_SECONDS);

      if (signError) {
        console.error('[Public Gallery] Failed to batch-sign gallery URLs:', signError.message);
        return [];
      }

      const urlByPath = new Map<string, string>();
      for (const entry of signedList || []) {
        if (entry.path && entry.signedUrl) {
          urlByPath.set(entry.path, entry.signedUrl);
        }
      }

      return assets
        .map((asset) => {
          const url = urlByPath.get(asset.file_path);
          if (!url) return null;
          return {
            id: asset.id,
            src: url,
            alt_pl: asset.alt_text_pl || 'Galeria Delhi Delicious',
            alt_en: asset.alt_text_en || 'Delhi Delicious Gallery',
          };
        })
        .filter((item): item is PublicGalleryImage => item !== null);
    } catch (err) {
      if (isFrameworkControlFlowError(err)) {
        throw err;
      }
      console.error('[Public Gallery] Unexpected error loading gallery:', err);
      return [];
    }
  },
  ['public-gallery-images-v1'],
  {
    tags: ['public-gallery'],
    revalidate: 1800, // Refresh at least every 30 minutes (well within the 4-hour signed URL window)
  }
);

export async function getPublicGalleryImages(): Promise<PublicGalleryImage[]> {
  return fetchCachedGalleryImages();
}
