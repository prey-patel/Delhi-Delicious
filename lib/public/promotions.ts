import 'server-only';
import { unstable_cache } from 'next/cache';
import { createAdminClient } from '@/lib/supabase/admin';
import { getPublicGalleryImages } from '@/lib/supabase/gallery';
import type { Campaign, Promo } from '@/lib/promotions';

export type PublicOfferCard = Pick<
  Promo,
  'en' | 'pl' | 'descEn' | 'descPl' | 'badge' | 'channels' | 'until' | 'minimum' | 'kind' | 'value' | 'first' | 'cap'
> & {
  id: string;
  photo?: string;
  dish?: string;
  codeRequired: boolean;
};

export async function fetchActivePromotionCardsUncached(): Promise<PublicOfferCard[]> {
  try {
    const { data, error } = await createAdminClient().rpc('available_promotions');
    if (error || !data?.length) return [];

    const photos = await getPublicGalleryImages();
    return (data as Campaign[]).map(({ id, spec: s }) => ({
      id,
      en: s.en,
      pl: s.pl,
      descEn: s.descEn,
      descPl: s.descPl,
      badge: s.badge,
      channels: s.channels,
      until: s.until,
      photo: photos.find((p) => p.id === s.photo)?.src,
      dish: s.dishes[0],
      codeRequired: !!s.code,
      minimum: s.minimum,
      cap: s.cap,
      kind: s.kind,
      value: s.value,
      first: s.first,
    }));
  } catch {
    return [];
  }
}

export const getPublicPromotions = unstable_cache(
  async () => fetchActivePromotionCardsUncached(),
  ['public-promotions-v1'],
  { revalidate: 60, tags: ['public-promotions'] }
);
