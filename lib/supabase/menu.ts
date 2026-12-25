import "server-only";
import { cache } from 'react';
import { unstable_cache } from 'next/cache';

import { createAnonClient } from './anon';
import { createAdminClient } from './admin';

export type PublicCategory = {
  id: string;
  name_pl: string;
  name_en: string;
  slug: string;
  display_order: number;
};

export type PublicMenuItem = {
  id: string;
  category_id: string;
  name_pl: string;
  name_en: string;
  description_pl: string | null;
  description_en: string | null;
  price: number;
  image_url: string | null;
  spiciness: number;
  allergens: string[];
  is_vegetarian: boolean;
  is_vegan: boolean;
  is_gluten_free: boolean;
  is_chef_special: boolean;
  is_popular: boolean;
  is_new: boolean;
  display_order: number;
  signed_image_url?: string | null;
  is_available: boolean;
};

/**
 * Fetches active, non-deleted categories from the database using public/anon client.
 */
async function fetchPublicCategories(): Promise<PublicCategory[]> {
  try {
    const supabase = createAnonClient();
    const { data, error } = await supabase
      .from('categories')
      .select('id, name_pl, name_en, slug, display_order')
      .eq('is_active', true)
      .eq('is_deleted', false)
      .order('display_order', { ascending: true });

    if (error) {
      console.error('Error loading public categories:', error);
      return [];
    }

    return data || [];
  } catch (err) {
    console.error('Database connection error in getPublicCategories:', err);
    return [];
  }
}

const getCachedPublicCategories = unstable_cache(
  async () => fetchPublicCategories(),
  ['public-categories'],
  {
    revalidate: 300, // 5 minutes
    tags: ['public-menu']
  }
);

export const getPublicCategories = cache(async () => {
  return getCachedPublicCategories();
});

/**
 * Fetches active, available, non-deleted menu items using public/anon client.
 */
async function fetchPublicMenuItems(): Promise<PublicMenuItem[]> {
  try {
    const supabase = createAnonClient();
    const { data, error } = await supabase
      .from('menu_items')
      .select(`
        id,
        category_id,
        name_pl,
        name_en,
        description_pl,
        description_en,
        price,
        image_url,
        spiciness,
        allergens,
        is_vegetarian,
        is_vegan,
        is_gluten_free,
        is_chef_special,
        is_popular,
        is_new,
        display_order,
        is_available
      `)
      .eq('is_active', true)
      .eq('is_deleted', false)
      .order('display_order', { ascending: true });

    if (error) {
      console.error('Error loading public menu items:', error);
      return [];
    }

    // Convert price to number just in case pg returns it as string (numeric type)
    const formattedData = (data || []).map(item => ({
      ...item,
      price: typeof item.price === 'string' ? parseFloat(item.price) : item.price,
    }));

    return formattedData;
  } catch (err) {
    console.error('Database connection error in getPublicMenuItems:', err);
    return [];
  }
}

const getCachedPublicMenuItems = unstable_cache(
  async () => fetchPublicMenuItems(),
  ['public-menu-items'],
  {
    revalidate: 300, // 5 minutes
    tags: ['public-menu']
  }
);

export const getPublicMenuItems = cache(async () => {
  return getCachedPublicMenuItems();
});

/**
 * Batch-resolves verified temporary signed URLs for multiple approved public menu images in 2 queries total
 * instead of N+1 sequential requests. Signed URL lifetime (4h) safely exceeds cache revalidation (30 min).
 */
async function fetchBatchMenuImageSignedUrls(sortedPaths: string[]): Promise<Record<string, string>> {
  if (sortedPaths.length === 0) return {};

  try {
    const supabase = createAnonClient();
    const { data: approvedAssets, error: assetError } = await supabase
      .from('media_assets')
      .select('file_path')
      .in('file_path', sortedPaths)
      .eq('bucket', 'menu-images')
      .eq('is_public', true)
      .eq('is_approved', true);

    if (assetError || !approvedAssets || approvedAssets.length === 0) {
      return {};
    }

    const approvedPaths = Array.from(new Set(approvedAssets.map((a) => a.file_path).filter(Boolean)));
    if (approvedPaths.length === 0) return {};

    const adminClient = createAdminClient();
    const { data: signedLinks, error: signError } = await adminClient.storage
      .from('menu-images')
      .createSignedUrls(approvedPaths, 14400); // 4h TTL > 30m cache

    if (signError || !signedLinks) {
      console.error('Failed to batch-sign menu images:', signError);
      return {};
    }

    const result: Record<string, string> = {};
    for (const entry of signedLinks) {
      if (entry.path && entry.signedUrl) {
        result[entry.path] = entry.signedUrl;
      }
    }
    return result;
  } catch (err) {
    console.error('Error batch-resolving menu signed URLs:', err);
    return {};
  }
}

const getCachedBatchMenuImageSignedUrls = (pathsKey: string, sortedPaths: string[]) =>
  unstable_cache(
    async () => fetchBatchMenuImageSignedUrls(sortedPaths),
    ['public-menu-images-batch', pathsKey],
    {
      revalidate: 1800, // 30 minutes (< 4 hour signed URL expiration)
      tags: ['public-menu-images'],
    }
  )();

const getBatchMenuImageSignedUrls = cache(async (paths: string[]): Promise<Record<string, string>> => {
  const uniqueSorted = Array.from(new Set(paths.filter(Boolean))).sort();
  if (uniqueSorted.length === 0) return {};
  return getCachedBatchMenuImageSignedUrls(uniqueSorted.join('|'), uniqueSorted);
});

export const getImageSignedUrl = cache(async (filePath: string): Promise<string | null> => {
  if (!filePath) return null;
  const map = await getBatchMenuImageSignedUrls([filePath]);
  return map[filePath] ?? null;
});

/**
 * High-level server loader: fetches categories, items, and batch-resolves verified signed image URLs.
 */
export const getPublicMenuData = cache(async (): Promise<{
  categories: PublicCategory[];
  items: PublicMenuItem[];
}> => {
  const [categories, items] = await Promise.all([
    getPublicCategories(),
    getPublicMenuItems(),
  ]);

  const imagePaths = items
    .map((item) => item.image_url)
    .filter((p): p is string => typeof p === 'string' && p.length > 0);

  const signedUrlMap = await getBatchMenuImageSignedUrls(imagePaths);

  const resolvedItems = items.map((item) => ({
    ...item,
    signed_image_url: item.image_url ? signedUrlMap[item.image_url] ?? null : null,
  }));

  return {
    categories,
    items: resolvedItems,
  };
});

/**
 * Fetches signature dishes (is_chef_special = true) for the home page.
 * Returns up to 4 items with resolved signed image URLs.
 */
export const getSignatureDishes = cache(async (): Promise<PublicMenuItem[]> => {
  const { items } = await getPublicMenuData();

  // 1. Filter items flagged as chef special and active/available
  const specials = items.filter(item => item.is_chef_special && item.is_available);

  // 2. If we have at least 4 specials, return top 4 sorted by display order
  if (specials.length >= 4) {
    return specials.slice(0, 4);
  }

  // 3. Fallback: blend in popular items or available items to maintain a complete 4-dish showcase
  const populars = items.filter(item => !specials.includes(item) && item.is_popular && item.is_available);
  const others = items.filter(item => !specials.includes(item) && !populars.includes(item) && item.is_available);

  const combined = [...specials, ...populars, ...others];
  return combined.slice(0, 4);
});

