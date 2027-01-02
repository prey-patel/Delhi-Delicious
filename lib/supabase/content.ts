import "server-only";
import { cache } from 'react';
import { unstable_cache } from 'next/cache';
import { createAnonClient } from './anon';

async function fetchSiteContent(key: string): Promise<{ value_pl: any; value_en: any } | null> {
    const supabase = createAnonClient();
    const { data, error } = await supabase
      .from('site_content')
      .select('value_pl, value_en')
      .eq('key', key)
      .maybeSingle();

    if(error)throw error;
    if (!data) {
      return null;
    }

    return data as { value_pl: any; value_en: any };
}

/**
 * Server-only cached helper to load public localized content from site_content without opt-in cookies().
 */
export const getSiteContent = cache(async (key: string): Promise<{ value_pl: any; value_en: any } | null> => {
  return unstable_cache(
    async () => fetchSiteContent(key),
    ['site-content', key],
    {
      revalidate: 600,
      tags: ['site-content', 'public-system-settings']
    }
  )().catch(()=>{console.error('Public content unavailable',key);return null});
});
