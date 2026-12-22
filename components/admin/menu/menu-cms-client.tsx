'use client';

import {menuName} from '@/lib/admin/menu-name';
import React, { useState } from 'react';
import Link from 'next/link';
import { useTranslations, useLocale } from 'next-intl';
import { getLocalizedText } from '@/lib/utils';
import { useRouter } from 'next/navigation';
import { deleteMenuItemAction } from '@/app/admin/menu/actions';
import { Button } from '@/components/ui/button';
import {Pencil,Trash2} from 'lucide-react';
import {QuietState} from '../service-art';

import GoldSpinner from '@/components/ui/gold-spinner';

type Category = {
  id: string;
  name_pl: string;
  name_en: string;
  slug: string;
  display_order: number;
  is_active: boolean;
};

type MenuItem = {
  id: string;
  category_id: string;
  name_pl: string;
  name_en: string;
  price: number;
  display_order: number;
  is_available: boolean;
  is_active: boolean;
  is_chef_special?: boolean;
  description_pl?: string | null;
  description_en?: string | null;
};

type MenuCmsClientProps = {
  categories: Category[];
  items: MenuItem[];
};

export default function MenuCmsClient({ categories, items }: MenuCmsClientProps) {
  const router = useRouter();
  const t = useTranslations('adminMenu');
  const locale = useLocale();
  const l = (text: string) => getLocalizedText(text, locale);

  // Filter States
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all'); // all, visible, hidden
  const [availFilter, setAvailFilter] = useState('all'); // all, available, unavailable

  // Delete modal state
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const getCategoryName = (id: string) => {
    const cat = categories.find((c) => c.id === id);
    return cat ? (menuName(locale, cat.name_en, cat.name_pl)) : (locale === 'en' ? 'Unknown' : 'Nieznana');
  };

  // Filter items
  const filteredItems = items.filter((item) => {
    // 1. Search text
    const searchLower = search.toLowerCase();
    const matchesSearch =
      item.name_pl.toLowerCase().includes(searchLower) ||
      item.name_en.toLowerCase().includes(searchLower) ||
      (item.description_pl && item.description_pl.toLowerCase().includes(searchLower)) ||
      (item.description_en && item.description_en.toLowerCase().includes(searchLower));

    // 2. Category Filter
    const matchesCat = catFilter === 'all' || item.category_id === catFilter;

    // 3. Status (visibility)
    const matchesStatus =
      statusFilter === 'all' ||
      (statusFilter === 'visible' && item.is_active) ||
      (statusFilter === 'hidden' && !item.is_active);

    // 4. Availability
    const matchesAvail =
      availFilter === 'all' ||
      (availFilter === 'available' && item.is_available) ||
      (availFilter === 'unavailable' && !item.is_available);

    return matchesSearch && matchesCat && matchesStatus && matchesAvail;
  });

  const handleDelete = async () => {
    if (!deletingId) return;
    setIsDeleting(true);
    setDeleteError(null);

    try {
      const res = await deleteMenuItemAction(deletingId);
      if (res.success) {
        setDeletingId(null);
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
          <h2 className="text-2xl font-serif font-bold text-primary">{t('title')}</h2>
          <p className="text-xs text-muted-foreground mt-1">
            {locale === 'en'
              ? 'Manage menu items, prices, availability and categories.'
              : 'Zarządzaj potrawami, cenami, dostępnością i kategoriami menu.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <Link href="/admin/menu/categories">
            <Button variant="outline" className="border-primary/25 hover:bg-primary/5 text-primary text-xs uppercase tracking-wider font-bold">
              {t('categoriesTab')}
            </Button>
          </Link>
          <Link href="/admin/menu/items/new">
            <Button className="bg-primary hover:bg-primary/90 text-white text-xs uppercase tracking-wider font-bold">
              {t('createItem')}
            </Button>
          </Link>
        </div>
      </div>

      <div className="folio catalog">
        <aside><nav className="folio-index" aria-label={t('filterCategory')}>
        <button aria-pressed={catFilter==='all'} onClick={()=>setCatFilter('all')}>{t('all')} <b>{items.length}</b></button>
        {categories.map(category=><button key={category.id} aria-pressed={catFilter===category.id} onClick={()=>setCatFilter(category.id)}>
          {menuName(locale, category.name_en, category.name_pl)}<b>{items.filter(item=>item.category_id===category.id).length}</b>
        </button>)}
      </nav>
      </aside>
        <section>{/* Filter panel */}
      <div className="filter-line">
        
        {/* Search */}
        <div className="space-y-1">
          <label htmlFor="search" className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">
            {l('Szukaj / Search')}
          </label>
          <input
            id="search"
            type="text"
            placeholder={t('searchPlaceholder')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full bg-background border border-border rounded px-3 py-2 text-xs text-foreground placeholder-muted-foreground/60 focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary"
          />
        </div>

        {/* Category Filter */}
        {/* Visibility Filter */}
        <div className="space-y-1">
          <label htmlFor="statusFilter" className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">
            {t('filterStatus')}
          </label>
          <select
            id="statusFilter"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="w-full bg-background border border-border rounded px-3 py-2 text-xs text-foreground focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary"
          >
            <option value="all">{t('all')}</option>
            <option value="visible">{t('visibleOnly')}</option>
            <option value="hidden">{t('hiddenOnly')}</option>
          </select>
        </div>

        {/* Availability Filter */}
        <div className="space-y-1">
          <label htmlFor="availFilter" className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">
            {t('filterAvailability')}
          </label>
          <select
            id="availFilter"
            value={availFilter}
            onChange={(e) => setAvailFilter(e.target.value)}
            className="w-full bg-background border border-border rounded px-3 py-2 text-xs text-foreground focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary"
          >
            <option value="all">{t('all')}</option>
            <option value="available">{t('availableOnly')}</option>
            <option value="unavailable">{t('unavailableOnly')}</option>
          </select>
        </div>

      </div>

      
          {filteredItems.length===0?<QuietState scene="menu" title={locale==='en'?'No matching dishes':'Brak pasujących dań'}>
            <button onClick={()=>{setSearch('');setCatFilter('all');setStatusFilter('all');setAvailFilter('all')}}>{locale==='en'?'Clear filters':'Wyczyść filtry'}</button>
          </QuietState>:filteredItems.map(item=><article className="dish-line" key={item.id}>
            <span className="dish-index" title={locale==='en'?'Sort order':'Kolejność'}>{item.display_order}</span>
            <Link href={`/admin/menu/items/${item.id}/edit`}>
              <strong>{menuName(locale, item.name_en, item.name_pl)}</strong>
              <small>{getCategoryName(item.category_id)}{item.is_chef_special?' · ✦ Signature':''}</small>
            </Link>
            <b>{item.price.toFixed(2)} zł</b>
            <div className="dish-flags">
              <span data-off={!item.is_active}>{t(item.is_active?'visibleOnly':'hiddenOnly')}</span>
              <span data-off={!item.is_available}>{t(item.is_available?'availableOnly':'unavailableOnly')}</span>
            </div>
            <div className="dish-actions">
              <Link href={`/admin/menu/items/${item.id}/edit`} aria-label={l('Edytuj / Edit')+' '+menuName(locale, item.name_en, item.name_pl)}><Pencil size={17}/></Link>
              <button onClick={()=>setDeletingId(item.id)} aria-label={t('deleteButton')+' '+menuName(locale, item.name_en, item.name_pl)}><Trash2 size={17}/></button>
            </div>
          </article>)}
        </section>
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
