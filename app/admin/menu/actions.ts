'use server';

import { revalidatePath, revalidateTag } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { categoryFormSchema, menuItemFormSchema } from '@/lib/validation/admin-menu';
import { z } from 'zod';
import crypto from 'crypto';
import { getImageSignedUrl } from '@/lib/supabase/menu';
import { validateAdminAccess } from '@/lib/auth/guards';

// Helper to revalidate all menu pages and tags
function revalidateMenu() {
  revalidatePath('/[locale]/menu', 'layout');
  revalidatePath('/[locale]/order', 'layout');
  revalidatePath('/admin/menu', 'layout');
  revalidateTag('public-menu');
  revalidateTag('public-menu-images');
}

function detectValidatedMenuImageExt(mimeType: string, buf: Buffer): 'png' | 'jpg' | 'webp' | null {
  if (
    mimeType === 'image/png' &&
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  ) {
    return 'png';
  }
  if (
    (mimeType === 'image/jpeg' || mimeType === 'image/jpg') &&
    buf.length >= 3 &&
    buf[0] === 0xff &&
    buf[1] === 0xd8 &&
    buf[2] === 0xff
  ) {
    return 'jpg';
  }
  if (
    mimeType === 'image/webp' &&
    buf.length >= 12 &&
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

// ==========================================
// CATEGORY ACTIONS
// ==========================================

export async function createCategoryAction(rawData: z.infer<typeof categoryFormSchema>) {
  try {
    const adminId = await validateAdminAccess();
    const data = categoryFormSchema.parse(rawData);

    const supabase = await createClient();
    const { error } = await supabase
      .from('categories')
      .insert({
        name_pl: data.name_pl,
        name_en: data.name_en,
        slug: data.slug,
        display_order: data.display_order,
        is_active: data.is_active,
        is_deleted: false,
      });

    if (error) {
      console.error('Database error in createCategoryAction:', error);
      return { success: false, error: 'Database write failed' };
    }

    revalidateMenu();
    return { success: true };
  } catch (err: any) {
    console.error('Failed to create category:', err);
    return { success: false, error: err.message || 'Server error' };
  }
}

export async function updateCategoryAction(id: string, rawData: Partial<z.infer<typeof categoryFormSchema>>) {
  try {
    await validateAdminAccess();
    
    // Partial parse
    const data = categoryFormSchema.partial().parse(rawData);

    const supabase = await createClient();
    const { error } = await supabase
      .from('categories')
      .update(data)
      .eq('id', id);

    if (error) {
      console.error('Database error in updateCategoryAction:', error);
      return { success: false, error: 'Database update failed' };
    }

    revalidateMenu();
    return { success: true };
  } catch (err: any) {
    console.error('Failed to update category:', err);
    return { success: false, error: err.message || 'Server error' };
  }
}

export async function deleteCategoryAction(id: string) {
  try {
    const adminId = await validateAdminAccess();

    const supabase = await createClient();
    
    // Perform soft delete
    const { error } = await supabase
      .from('categories')
      .update({
        is_deleted: true,
        deleted_at: new Date().toISOString(),
        deleted_by: adminId,
      })
      .eq('id', id);

    if (error) {
      console.error('Database error in deleteCategoryAction:', error);
      return { success: false, error: 'Database deletion failed' };
    }

    revalidateMenu();
    return { success: true };
  } catch (err: any) {
    console.error('Failed to delete category:', err);
    return { success: false, error: err.message || 'Server error' };
  }
}

// ==========================================
// MENU ITEM ACTIONS
// ==========================================

export async function createMenuItemAction(rawData: z.infer<typeof menuItemFormSchema>, packagingRules?: { ruleId: string; quantity: number }[]) {
  try {
    await validateAdminAccess();
    const data = menuItemFormSchema.parse(rawData);

    const itemPayload = {
      category_id: data.category_id,
      name_pl: data.name_pl,
      name_en: data.name_en,
      description_pl: data.description_pl,
      description_en: data.description_en,
      price: data.price,
      display_order: data.display_order,
      spiciness: data.spiciness,
      allergens: data.allergens,
      is_vegetarian: data.is_vegetarian,
      is_vegan: data.is_vegan,
      is_gluten_free: data.is_gluten_free,
      is_chef_special: data.is_chef_special,
      is_popular: data.is_popular,
      is_new: data.is_new,
      image_url: data.image_url,
      is_available: data.is_available ?? true,
      is_active: data.is_active ?? true,
    };

    const adminClient = createAdminClient();
    const { error: rpcErr } = await adminClient.rpc('save_menu_item_with_packaging', {
      p_item_id: null,
      p_item: itemPayload,
      p_packaging_rules: packagingRules ?? [],
    });

    if (rpcErr) {
      if (rpcErr.code === 'PGRST202' || rpcErr.message?.includes('save_menu_item_with_packaging')) {
        const supabase = await createClient();
        const { data: newItem, error } = await supabase
          .from('menu_items')
          .insert({ ...itemPayload, is_deleted: false })
          .select('id')
          .single();

        if (error || !newItem) {
          console.error('Database error in createMenuItemAction:', error);
          return { success: false, error: 'Database write failed' };
        }

        if (packagingRules && packagingRules.length > 0) {
          const mappings = packagingRules.map(rule => ({
            menu_item_id: newItem.id,
            packaging_fee_rule_id: rule.ruleId,
            default_quantity: rule.quantity,
            is_required: true
          }));

          const { error: mappingErr } = await supabase
            .from('menu_item_packaging_rules')
            .insert(mappings);

          if (mappingErr) {
            console.error('Database error saving packaging rules:', mappingErr);
            await supabase.from('menu_items').delete().eq('id', newItem.id);
            return { success: false, error: 'Failed to assign packaging rules: ' + mappingErr.message };
          }
        }
      } else {
        console.error('RPC error in createMenuItemAction:', rpcErr);
        return { success: false, error: rpcErr.message || 'Database write failed' };
      }
    }

    revalidateMenu();
    return { success: true };
  } catch (err: any) {
    console.error('Failed to create menu item:', err);
    return { success: false, error: err.message || 'Server error' };
  }
}

export async function updateMenuItemAction(
  id: string,
  rawData: Partial<z.infer<typeof menuItemFormSchema>> & { is_available?: boolean; is_active?: boolean },
  packagingRules?: { ruleId: string; quantity: number }[]
) {
  try {
    await validateAdminAccess();

    const updatePayload = menuItemFormSchema.partial().parse(rawData);
    const supabase = await createClient();

    // If full item payload is provided along with packaging rules, prefer transactional RPC
    const canUseRpc =
      updatePayload.category_id &&
      updatePayload.name_pl &&
      updatePayload.name_en &&
      updatePayload.price !== undefined;

    let rpcHandled = false;
    if (canUseRpc) {
      const adminClient = createAdminClient();
      const { error: rpcErr } = await adminClient.rpc('save_menu_item_with_packaging', {
        p_item_id: id,
        p_item: updatePayload,
        p_packaging_rules: packagingRules ?? null,
      });

      if (!rpcErr) {
        rpcHandled = true;
      } else if (rpcErr.code !== 'PGRST202' && !rpcErr.message?.includes('save_menu_item_with_packaging')) {
        console.error('RPC error in updateMenuItemAction:', rpcErr);
        return { success: false, error: rpcErr.message || 'Database update failed' };
      }
    }

    if (!rpcHandled) {
      const { data: prevItem } = await supabase
        .from('menu_items')
        .select('category_id, name_pl, name_en, description_pl, description_en, price, image_url, is_available, is_active, is_vegetarian, is_vegan, is_gluten_free, spiciness, allergens, display_order, is_chef_special, is_popular, is_new')
        .eq('id', id)
        .maybeSingle();

      const { error } = await supabase
        .from('menu_items')
        .update(updatePayload)
        .eq('id', id);

      if (error) {
        console.error('Database error in updateMenuItemAction:', error);
        return { success: false, error: 'Database update failed' };
      }

      if (packagingRules) {
        const { data: previousMappings } = await supabase
          .from('menu_item_packaging_rules')
          .select('menu_item_id, packaging_fee_rule_id, default_quantity, is_required')
          .eq('menu_item_id', id);

        const { error: deleteErr } = await supabase
          .from('menu_item_packaging_rules')
          .delete()
          .eq('menu_item_id', id);

        if (deleteErr) {
          console.error('Database error deleting packaging rules:', deleteErr);
          if (prevItem) await supabase.from('menu_items').update(prevItem).eq('id', id);
          return { success: false, error: 'Failed to update packaging rules mappings' };
        }

        if (packagingRules.length > 0) {
          const mappings = packagingRules.map(rule => ({
            menu_item_id: id,
            packaging_fee_rule_id: rule.ruleId,
            default_quantity: rule.quantity,
            is_required: true
          }));

          const { error: mappingErr } = await supabase
            .from('menu_item_packaging_rules')
            .insert(mappings);

          if (mappingErr) {
            console.error('Database error inserting packaging rules:', mappingErr);
            if (previousMappings && previousMappings.length > 0) {
              await supabase.from('menu_item_packaging_rules').insert(previousMappings);
            }
            if (prevItem) await supabase.from('menu_items').update(prevItem).eq('id', id);
            return { success: false, error: 'Failed to assign packaging rules' };
          }
        }
      }
    }

    revalidateMenu();
    return { success: true };
  } catch (err: any) {
    console.error('Failed to update menu item:', err);
    return { success: false, error: err.message || 'Server error' };
  }
}

export async function deleteMenuItemAction(id: string) {
  try {
    const adminId = await validateAdminAccess();

    const supabase = await createClient();
    
    // Perform soft delete
    const { error } = await supabase
      .from('menu_items')
      .update({
        is_deleted: true,
        deleted_at: new Date().toISOString(),
        deleted_by: adminId,
      })
      .eq('id', id);

    if (error) {
      console.error('Database error in deleteMenuItemAction:', error);
      return { success: false, error: 'Database deletion failed' };
    }

    revalidateMenu();
    return { success: true };
  } catch (err: any) {
    console.error('Failed to delete menu item:', err);
    return { success: false, error: err.message || 'Server error' };
  }
}

// ==========================================
// MEDIA & UPLOAD ACTIONS
// ==========================================

export async function uploadMenuImageAction(formData: FormData) {
  try {
    const adminId = await validateAdminAccess();
    
    const file = formData.get('file') as File;
    if (!file) {
      return { success: false, error: 'No file uploaded' };
    }

    // 1. File type and size validations
    const allowedTypes = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'];
    if (!allowedTypes.includes(file.type)) {
      return { success: false, error: 'Invalid file type. Only PNG, JPEG, JPG, and WEBP are allowed.' };
    }

    const maxSize = 5 * 1024 * 1024; // 5 MB
    if (file.size <= 0 || file.size > maxSize) {
      return { success: false, error: 'File size must be between 1 byte and 5MB.' };
    }

    // Convert file to buffer and verify image magic bytes against declared MIME type
    const bytes = await file.arrayBuffer();
    const buffer = Buffer.from(bytes);
    const fileExt = detectValidatedMenuImageExt(file.type, buffer);
    if (!fileExt) {
      return { success: false, error: 'File header does not match declared PNG, JPEG, or WebP format.' };
    }

    // 2. Generate a secure, unique path using verified signature extension (not client filename)
    const safeUuid = crypto.randomUUID();
    const safePath = `items/${safeUuid}/${Date.now()}.${fileExt}`;
    const canonicalContentType = fileExt === 'jpg' ? 'image/jpeg' : `image/${fileExt}`;

    const supabase = await createClient();

    // 3. Upload to private 'menu-images' bucket using the authenticated user's client
    const { error: uploadError } = await supabase.storage
      .from('menu-images')
      .upload(safePath, buffer, {
        contentType: canonicalContentType,
        duplex: 'half',
      });

    if (uploadError) {
      console.error('Storage upload error in uploadMenuImageAction:', uploadError);
      return { success: false, error: 'Failed to upload to storage bucket' };
    }

    // 4. Log the uploaded asset inside 'media_assets' table (sets as approved & public)
    const { data: assetRecord, error: assetError } = await supabase
      .from('media_assets')
      .insert({
        bucket: 'menu-images',
        file_path: safePath,
        file_type: canonicalContentType,
        file_size: buffer.length,
        is_public: true,
        is_approved: true,
        uploaded_by: adminId,
      })
      .select('id, file_path')
      .single();

    if (assetError) {
      console.error('Media asset logging error in uploadMenuImageAction:', assetError);
      
      // Attempt to clean up orphaned storage object
      await supabase.storage.from('menu-images').remove([safePath]);
      return { success: false, error: 'Failed to log media asset metadata' };
    }

    revalidateTag('public-menu-images');
    return { success: true, filePath: assetRecord.file_path };
  } catch (err: any) {
    console.error('Failed to upload menu image:', err);
    return { success: false, error: err.message || 'Server error' };
  }
}

export async function getAvailableMenuImages() {
  try {
    await validateAdminAccess();

    const supabase = await createClient();
    const { data, error } = await supabase
      .from('media_assets')
      .select('id, file_path, alt_text_pl, alt_text_en')
      .eq('bucket', 'menu-images')
      .eq('is_public', true)
      .eq('is_approved', true)
      .order('created_at', { ascending: false });

    if (error) {
      console.error('Error fetching available menu images:', error);
      return [];
    }

    return data || [];
  } catch (err) {
    console.error('Failed to load menu images library:', err);
    return [];
  }
}

export async function getSingleSignedUrlAction(filePath: string) {
  try {
    await validateAdminAccess();
    return await getImageSignedUrl(filePath);
  } catch (err) {
    console.error('Failed to sign URL:', err);
    return null;
  }
}
