import {getStoreMenu} from '@/lib/store-menu';
import PublicOrderPage from '../order/page';
import { getTranslations } from 'next-intl/server';
export const dynamic = 'force-dynamic';
export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'seo' });
  return {
    title: t('menuTitle'),
    description: t('menuDesc'),
    alternates: {
      canonical: `${process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000'}/${locale}/menu`,
    },
    openGraph: {
      title: t('menuTitle'),
      description: t('menuDesc'),
      locale: locale === 'pl' ? 'pl_PL' : 'en_US',
      type: 'website',
      url: `${process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000'}/${locale}/menu`,
    },
  };
}

export default async function MenuPage(props: {params:Promise<{locale:string}>}){
  const {locale}=await props.params;
  const {items,categories,preview}=await getStoreMenu();
  const data={
    '@context':'https://schema.org','@type':'Menu',name:'Delhi Delicious',
    hasMenuSection:categories.map(c=>({
      '@type':'MenuSection',name:locale==='pl'?c.name_pl:c.name_en,
      hasMenuItem:items.filter(i=>i.category_id===c.id).map(i=>({
        '@type':'MenuItem',name:locale==='pl'?i.name_pl:i.name_en,
        offers:{'@type':'Offer',price:i.price,priceCurrency:'PLN'}
      }))
    }))
  }
  return <>{!preview && <script type="application/ld+json" dangerouslySetInnerHTML={{__html:JSON.stringify(data).replace(/</g,'\\u003c')}}/>}
    <PublicOrderPage params={props.params}/></>
}
