'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useTranslations, useLocale } from 'next-intl';
import { getLocalizedText } from '@/lib/utils';
import { useRouter } from 'next/navigation';
import { deleteCategoryAction } from '@/app/admin/menu/actions';
import { Button } from '@/components/ui/button';
import StatusPill from '@/components/ui/status-pill';

import GoldSpinner from '@/components/ui/gold-spinner';
import CategoryForm from './category-form';

type Category = {
  id: string;
  name_pl: string;
  name_en: string;
  slug: string;
  display_order: number;
  is_active: boolean;
};

type CategoriesCmsClientProps = {
  categories: Category[];
};

export default function CategoriesCmsClient({ categories }: CategoriesCmsClientProps) {
  const router = useRouter();
  const t = useTranslations('adminMenu');
  const locale = useLocale();
  const l = (text: string) => getLocalizedText(text, locale);

  const [editingCategory, setEditingCategory] = useState<Category | undefined>(undefined);

  // Delete modal state
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const handleDelete = async () => {
    if (!deletingId) return;
    setIsDeleting(true);
    setDeleteError(null);

    try {
      const res = await deleteCategoryAction(deletingId);
      if (res.success) {
        setDeletingId(null);
        if (editingCategory?.id === deletingId) {
          setEditingCategory(undefined);
        }
        router.refresh();
      } else {
        setDeleteError(res.error || t('errorDelete'));
      }
    } catch (err: any) {
      setDeleteError(err.message || t('errorDelete'));
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-6 font-sans">
      
      {/* Header bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-primary/10 pb-4">
        <div>
          <h2 className="text-2xl font-serif font-bold text-primary">{t('categoriesTab')}</h2>
          <p className="text-xs text-muted-foreground mt-1">
            {locale === 'en'
              ? 'Manage menu card sections. Display order determines the position on the main menu page.'
              : 'Zarządzaj sekcjami karty dań. Kolejność określa pozycję na stronie głównej menu.'}
          </p>
        </div>
        <Link href="/admin/menu">
          <Button variant="outline" className="border-primary/25 hover:bg-primary/5 text-primary text-xs uppercase tracking-wider font-bold">
            {l('← Wróć do Menu / Back to CMS')}
          </Button>
        </Link>
      </div>

      <div className="edit-canvas">
        
        {/* Categories Table (Left Column) */}
        <div className="space-y-4">
          <div className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="dd-records min-w-full divide-y divide-border text-left">
                <thead className="bg-muted/50 text-[10px] uppercase tracking-wider text-primary font-bold">
                  <tr>
                    <th className="px-6 py-4">{l('Nazwa / Name')}</th>
                    <th className="px-6 py-4">Slug</th>
                    <th className="px-6 py-4">{l('Widoczność / Active')}</th>
                    <th className="px-6 py-4">Sort</th>
                    <th className="px-6 py-4 text-right">{l('Akcje / Actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border bg-card/40 text-xs">
                  {categories.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-6 py-8 text-center text-muted-foreground">
                        {t('noCategories')}
                      </td>
                    </tr>
                  ) : (
                    categories.map((cat) => (
                      <tr
                        key={cat.id}
                        className={`hover:bg-muted/50 transition-colors ${
                          editingCategory?.id === cat.id ? 'bg-primary/10' : ''
                        }`}
                      >
                        <td data-label={l('Nazwa / Name')} className="px-6 py-4 font-medium text-foreground">
                          <span>{locale === 'en' ? cat.name_en : cat.name_pl}</span>
                        </td>
                        <td data-label="Slug" className="px-6 py-4 font-mono text-muted-foreground">
                          {cat.slug}
                        </td>
                        <td data-label={l('Widoczność / Active')} className="px-6 py-4">
                          {cat.is_active ? (
                            <StatusPill status="success" label={t('visibleOnly')} />
                          ) : (
                            <StatusPill status="neutral" label={t('hiddenOnly')} />
                          )}
                        </td>
                        <td data-label="Sort" className="px-6 py-4 text-muted-foreground font-mono">
                          {cat.display_order}
                        </td>
                        <td data-label={l('Akcje / Actions')} className="px-6 py-4 text-right space-x-2.5">
                          <button
                            onClick={()=>{setEditingCategory(cat);if(window.innerWidth<901)document.getElementById('category-editor')?.scrollIntoView({block:'start'})}}
                            className="text-primary hover:opacity-80 font-bold uppercase tracking-wider text-[10px]"
                          >
                            {l('Edytuj / Edit')}
                          </button>
                          <button
                            onClick={() => setDeletingId(cat.id)}
                            className="text-red-600 [.admin-theme_&]:text-red-700 hover:opacity-80 dark:text-red-400 font-bold uppercase tracking-wider text-[10px]"
                          >
                            {t('deleteButton')}
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Category Form (Right Column) */}
        <div id="category-editor" className="editor-preview space-y-4">
          <CategoryForm
            key={editingCategory?.id || 'new'}
            initialData={editingCategory}
            onSuccess={() => {
              setEditingCategory(undefined);
              router.refresh();
            }}
          />
          {editingCategory && (
            <Button
              variant="ghost"
              onClick={() => setEditingCategory(undefined)}
              className="w-full text-xs uppercase tracking-wider hover:bg-primary/5 text-muted-foreground hover:text-foreground"
            >
              {l('Anuluj Edycję / Cancel Editing')}
            </Button>
          )}
        </div>

      </div>

      {/* Confirmation Modal */}
      {deletingId && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="bg-card border border-red-500/30 [.admin-theme_&]:border-red-200 p-6 rounded-lg max-w-sm w-full space-y-4 text-foreground">
            <h3 className="text-lg font-serif font-bold text-red-600 [.admin-theme_&]:text-red-800 dark:text-red-400">
              {t('confirmDeleteTitle')}
            </h3>
            <p className="text-xs text-muted-foreground leading-relaxed">
              {t('confirmDeleteDesc')}
            </p>
            {deleteError && (
              <p className="text-xs text-red-600 [.admin-theme_&]:text-red-800 dark:text-red-400 bg-red-500/10 p-2 rounded text-center">
                {deleteError}
              </p>
            )}
            <div className="flex space-x-3 pt-2">
              <Button
                variant="destructive"
                disabled={isDeleting}
                onClick={handleDelete}
                className="flex-1 bg-red-600 hover:bg-red-700 text-white font-medium text-xs uppercase tracking-wider"
              >
                {isDeleting ? <GoldSpinner size="sm" /> : t('deleteButton')}
              </Button>
              <Button
                variant="outline"
                disabled={isDeleting}
                onClick={() => {
                  setDeletingId(null);
                  setDeleteError(null);
                }}
                className="flex-1 border-border hover:bg-muted text-muted-foreground hover:text-foreground text-xs uppercase tracking-wider"
              >
                {t('cancelButton')}
              </Button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
