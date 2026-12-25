import { pageMetadata } from '@/lib/seo/metadata';
import { setRequestLocale } from 'next-intl/server';
import { getPublicGalleryImages } from '@/lib/supabase/gallery';
import GalleryClient from '@/components/public/gallery/gallery-client';

export const revalidate = 1800;

type Props = {
  params: Promise<{ locale: string }>;
};

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  return pageMetadata((await params).locale, 'gallery');
}

export default async function GalleryPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);

  const images = await getPublicGalleryImages();
  const dbImages = images.map((img) => ({
    id: img.id,
    url: img.src,
    bucket: 'gallery-images',
    alt_text_pl: img.alt_pl,
    alt_text_en: img.alt_en,
  }));

  return <GalleryClient locale={locale} dbImages={dbImages} />;
}
