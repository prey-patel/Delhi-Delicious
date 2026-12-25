import { pageMetadata } from '@/lib/seo/metadata';
import ChefFeature from '@/components/public/chef-feature';
import { setRequestLocale } from 'next-intl/server';
import PageTransition from '@/components/ui/page-transition';

export const revalidate = 3600;

type Props = {
  params: Promise<{ locale: string }>;
};

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  return pageMetadata((await params).locale, 'story');
}

export default async function OurStoryPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);

  return <PageTransition><ChefFeature full pl={locale==='pl'}/></PageTransition>
}
