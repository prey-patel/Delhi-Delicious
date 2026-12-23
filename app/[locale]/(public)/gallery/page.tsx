import { getTranslations, setRequestLocale } from 'next-intl/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import GalleryClient from '@/components/public/gallery/gallery-client';

type Props = {
  params: Promise<{ locale: string }>;
};

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'seo' });
  return {
    title: t('galleryTitle'),
    description: t('galleryDesc'),
    openGraph: {
      title: t('galleryTitle'),
      description: t('galleryDesc'),
      locale: locale === 'pl' ? 'pl_PL' : 'en_US',
      type: 'website',
    },
  };
}

export default async function GalleryPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);

  const dbImages: {
    id: string;
    url: string;
    bucket: string;
    alt_text_pl: string | null;
    alt_text_en: string | null;
  }[] = [];

  // Query database-managed approved media gallery assets
  try {
    const supabase = await createClient();
    const { data: assets } = await supabase
      .from('media_assets')
      .select('id, bucket, file_path, alt_text_pl, alt_text_en')
      .eq('is_approved', true)
      .eq('is_public', true)
      .eq('bucket', 'gallery-images')
      .order('created_at', { ascending: false });

    if (assets && assets.length > 0) {
      const adminClient = createAdminClient();
      const { data: links, error } = await adminClient.storage
        .from('gallery-images')
        .createSignedUrls(assets.map(asset => asset.file_path), 3600);
      if (error) throw error;
      const urls = new Map(links.map(link => [link.path, link.signedUrl]));
      for (const asset of assets) {
        const url = urls.get(asset.file_path);
        if (url) dbImages.push({ ...asset, url });
      }
    }
  } catch (err) {
    console.error('Gallery images unavailable:', err);
  }

  return <GalleryClient locale={locale} dbImages={dbImages} />;
}
