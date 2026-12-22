'use client';

import { restaurant } from "@/config/restaurant";
import React, { useState } from 'react';
import { useLocale } from 'next-intl';
import { 
  ShieldAlert, Power, Wrench, Clock, Phone, Globe, 
  CheckCircle2, AlertTriangle, ChevronDown, ChevronUp, ExternalLink, RefreshCw 
} from 'lucide-react';
import { MaintenanceModeSetting } from '@/lib/supabase/settings';
import { updateMaintenanceModeAction } from '@/app/admin/users/actions';

interface Props {
  initialSettings?: MaintenanceModeSetting;
}

export default function OwnerMaintenanceCard({ initialSettings }: Props) {
  const locale = useLocale();
  const isPl = locale === 'pl';

  const [settings, setSettings] = useState<MaintenanceModeSetting>({
    enabled: Boolean(initialSettings?.enabled),
    headline_pl: initialSettings?.headline_pl || 'Przerwa Techniczna',
    headline_en: initialSettings?.headline_en || 'Scheduled Maintenance',
    message_pl: initialSettings?.message_pl || 'Nasza strona internetowa przechodzi obecnie zaplanowaną przerwę techniczną. Wkrótce wrócimy! W sprawach pilnych prosimy o kontakt telefoniczny.',
    message_en: initialSettings?.message_en || 'Our website is temporarily undergoing scheduled maintenance. We will be back online shortly! For immediate phone orders or inquiries, please call us.',
    phone: initialSettings?.phone || restaurant.phone,
    estimated_return: initialSettings?.estimated_return || '',
    updated_at: initialSettings?.updated_at,
    updated_by: initialSettings?.updated_by,
  });

  const [isExpanded, setIsExpanded] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [pendingState, setPendingState] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const isMaintenanceOn = settings.enabled;

  const handleToggleClick = () => {
    setPendingState(!isMaintenanceOn);
    setShowConfirmModal(true);
  };

  const handleConfirmToggle = async () => {
    setShowConfirmModal(false);
    setIsSaving(true);
    setFeedback(null);

    const updated = {
      ...settings,
      enabled: pendingState,
    };

    const res = await updateMaintenanceModeAction(updated);
    setIsSaving(false);

    if (res.success && res.data) {
      setSettings(res.data);
      setFeedback({
        type: 'success',
        message: pendingState 
          ? (isPl 
              ? 'Przerwa techniczna została WŁĄCZONA. Klienci widzą stronę serwisową.' 
              : 'Maintenance mode ENABLED. Public visitors now see the maintenance screen.')
          : (isPl 
              ? 'Przerwa techniczna została WYŁĄCZONA. Witryna jest publicznie dostępna online.' 
              : 'Maintenance mode DISABLED. Website is now fully live to the public.')
      });
    } else {
      setFeedback({
        type: 'error',
        message: res.error || (isPl ? 'Nie udało się zmienić trybu przerwy technicznej.' : 'Failed to update maintenance mode.')
      });
    }
  };

  const handleSaveDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setFeedback(null);

    const res = await updateMaintenanceModeAction(settings);
    setIsSaving(false);

    if (res.success && res.data) {
      setSettings(res.data);
      setFeedback({
        type: 'success',
        message: isPl 
          ? 'Ustawienia komunikatu przerwy technicznej zostały zaktualizowane.'
          : 'Maintenance notice messages have been saved successfully.'
      });
    } else {
      setFeedback({
        type: 'error',
        message: res.error || (isPl ? 'Błąd podczas zapisywania ustawień.' : 'Error while saving settings.')
      });
    }
  };

  return (
    <div className={`rounded-xl border transition-all duration-300 shadow-sm ${
      isMaintenanceOn 
        ? 'bg-gradient-to-br from-red-950/30 via-[#0A192F] to-red-950/20 border-red-500/50 ring-1 ring-red-500/30' 
        : 'bg-[#0A192F]/90 border-[#C5A880]/30 hover:border-[#C5A880]/60'
    } p-6 mb-8 text-[#FAF9F5]`}>
      
      {/* Header Row */}
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className={`w-12 h-12 rounded-xl flex items-center justify-center flex-shrink-0 transition-colors shadow-inner ${
            isMaintenanceOn ? 'bg-red-500/20 text-red-400 border border-red-500/40' : 'bg-[#C5A880]/15 text-[#C5A880] border border-[#C5A880]/30'
          }`}>
            <ShieldAlert className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2 className="text-lg font-serif font-bold text-white tracking-wide">
                {isPl 
                  ? 'Główny Wyłącznik Witryny (Przerwa Techniczna)' 
                  : 'Website Master Switch (Maintenance Mode)'}
              </h2>
              <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                isMaintenanceOn 
                  ? 'bg-red-500/20 text-red-300 border border-red-500/40' 
                  : 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
              }`}>
                <span className={`w-2 h-2 rounded-full ${isMaintenanceOn ? 'bg-red-500 animate-pulse' : 'bg-emerald-400'}`} />
                {isMaintenanceOn 
                  ? (isPl ? 'Aktywna (Strona Wstrzymana)' : 'Active (Site Suspended)') 
                  : (isPl ? 'Online (Strona Działa)' : 'Online (Site is Live)')}
              </span>
              <span className="text-[10px] font-mono uppercase bg-[#C5A880]/15 text-[#C5A880] px-2 py-0.5 rounded border border-[#C5A880]/30 font-semibold">
                {isPl ? 'Tylko Właściciel' : 'Owner Only'}
              </span>
            </div>
            <p className="text-xs text-[#9CA3AF] mt-1 max-w-2xl font-light">
              {isPl
                ? 'Pozwala natychmiast zawiesić publiczną stronę dla gości i wyświetlić elegancki komunikat o pracach technicznych z telefonem do restauracji. Panel administracyjny pozostaje w pełni dostępny.'
                : 'Instantly pause public visitor access and display a luxury maintenance screen with your restaurant phone number. The admin management portal remains fully accessible.'}
            </p>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-3 w-full md:w-auto justify-end">
          <a
            href={isPl ? '/pl' : '/en'}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs text-[#9CA3AF] hover:text-[#C5A880] transition-colors px-3 py-2 rounded-lg border border-white/10 hover:border-[#C5A880]/30"
            title={isPl ? 'Zobacz jak wygląda strona publiczna' : 'Preview how the public website appears'}
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{isPl ? 'Podgląd strony' : 'Preview Site'}</span>
          </a>

          <button
            type="button"
            onClick={handleToggleClick}
            disabled={isSaving}
            className={`inline-flex items-center gap-2.5 px-5 py-2.5 rounded-lg text-xs font-bold uppercase tracking-wider transition-all shadow-md active:scale-95 ${
              isMaintenanceOn
                ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-emerald-950/40'
                : 'bg-red-600 hover:bg-red-500 text-white shadow-red-950/40'
            }`}
          >
            <Power className="w-4 h-4" />
            <span>
              {isSaving 
                ? (isPl ? 'Zapisywanie...' : 'Saving...') 
                : isMaintenanceOn 
                  ? (isPl ? 'Wyłącz Przerwę (Włącz Stronę)' : 'Disable Maintenance (Go Live)') 
                  : (isPl ? 'Włącz Przerwę Techniczną' : 'Enable Maintenance Mode')}
            </span>
          </button>
        </div>
      </div>

      {/* Feedback Alert */}
      {feedback && (
        <div className={`mt-4 p-3 rounded-lg text-xs flex items-center gap-2 border ${
          feedback.type === 'success' 
            ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-200' 
            : 'bg-red-950/40 border-red-500/40 text-red-200'
        }`}>
          {feedback.type === 'success' ? <CheckCircle2 className="w-4 h-4 flex-shrink-0" /> : <AlertTriangle className="w-4 h-4 flex-shrink-0" />}
          <span>{feedback.message}</span>
        </div>
      )}

      {/* Customization Accordion Toggle */}
      <div className="mt-5 pt-4 border-t border-white/10 flex items-center justify-between text-xs text-[#9CA3AF]">
        <button
          type="button"
          onClick={() => setIsExpanded(!isExpanded)}
          className="inline-flex items-center gap-1.5 text-[#C5A880] hover:text-[#DFCAAA] transition-colors font-medium"
        >
          <Wrench className="w-3.5 h-3.5" />
          <span>
            {isExpanded 
              ? (isPl ? 'Ukryj treść komunikatu i czas powrotu' : 'Hide notice message & reopening time') 
              : (isPl ? 'Dostosuj treść komunikatu i przewidywany czas otwarcia' : 'Customize notice message & estimated reopening time')}
          </span>
          {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>

        {settings.updated_at && (
          <span className="text-[11px] font-mono text-[#6B7280]">
            {isPl ? 'Ostatnia zmiana:' : 'Last modified:'} {new Date(settings.updated_at).toLocaleString(isPl ? 'pl-PL' : 'en-US', { timeZone: 'Europe/Warsaw' })}
          </span>
        )}
      </div>

      {/* Customization Drawer */}
      {isExpanded && (
        <form onSubmit={handleSaveDetails} className="mt-5 pt-4 border-t border-white/5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-[#C5A880] mb-1">
                {isPl ? 'Przewidywany czas powrotu (opcjonalnie)' : 'Estimated Reopening Time (Optional)'}
              </label>
              <div className="relative">
                <Clock className="w-3.5 h-3.5 absolute left-3 top-3 text-[#9CA3AF]" />
                <input
                  type="text"
                  value={settings.estimated_return || ''}
                  onChange={e => setSettings({ ...settings, estimated_return: e.target.value })}
                  placeholder={isPl ? 'np. Dzisiaj o 17:00' : 'e.g. Today at 17:00'}
                  className="w-full bg-[#07111F] border border-white/10 rounded-lg pl-9 pr-3 py-2 text-xs text-white placeholder-[#4B5563] focus:border-[#C5A880] outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-[#C5A880] mb-1">
                {isPl ? 'Telefon do kontaktu podczas przerwy' : 'Emergency Contact Phone'}
              </label>
              <div className="relative">
                <Phone className="w-3.5 h-3.5 absolute left-3 top-3 text-[#9CA3AF]" />
                <input
                  type="text"
                  value={settings.phone || ''}
                  onChange={e => setSettings({ ...settings, phone: e.target.value })}
                  placeholder={restaurant.phone}
                  className="w-full bg-[#07111F] border border-white/10 rounded-lg pl-9 pr-3 py-2 text-xs text-white placeholder-[#4B5563] focus:border-[#C5A880] outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-[#C5A880] mb-1">
                {isPl ? 'Tytuł komunikatu (Polski)' : 'Notice Headline (Polish)'}
              </label>
              <input
                type="text"
                value={settings.headline_pl || ''}
                onChange={e => setSettings({ ...settings, headline_pl: e.target.value })}
                className="w-full bg-[#07111F] border border-white/10 rounded-lg px-3 py-2 text-xs text-white placeholder-[#4B5563] focus:border-[#C5A880] outline-none"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-[#C5A880] mb-1">
                {isPl ? 'Tytuł komunikatu (Angielski)' : 'Notice Headline (English)'}
              </label>
              <input
                type="text"
                value={settings.headline_en || ''}
                onChange={e => setSettings({ ...settings, headline_en: e.target.value })}
                className="w-full bg-[#07111F] border border-white/10 rounded-lg px-3 py-2 text-xs text-white placeholder-[#4B5563] focus:border-[#C5A880] outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-[#C5A880] mb-1">
                {isPl ? 'Treść wiadomości (Polski)' : 'Message Content (Polish)'}
              </label>
              <textarea
                rows={2}
                value={settings.message_pl || ''}
                onChange={e => setSettings({ ...settings, message_pl: e.target.value })}
                className="w-full bg-[#07111F] border border-white/10 rounded-lg px-3 py-2 text-xs text-white placeholder-[#4B5563] focus:border-[#C5A880] outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-[#C5A880] mb-1">
                {isPl ? 'Treść wiadomości (Angielski)' : 'Message Content (English)'}
              </label>
              <textarea
                rows={2}
                value={settings.message_en || ''}
                onChange={e => setSettings({ ...settings, message_en: e.target.value })}
                className="w-full bg-[#07111F] border border-white/10 rounded-lg px-3 py-2 text-xs text-white placeholder-[#4B5563] focus:border-[#C5A880] outline-none"
              />
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={isSaving}
              className="inline-flex items-center gap-2 bg-[#C5A880] hover:bg-[#DFCAAA] text-[#07111F] px-4 py-2 rounded-lg text-xs font-bold uppercase tracking-wider transition-all"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSaving ? 'animate-spin' : ''}`} />
              <span>{isSaving ? (isPl ? 'Zapisywanie...' : 'Saving...') : (isPl ? 'Zapisz Teksty Komunikatu' : 'Save Notice Messages')}</span>
            </button>
          </div>
        </form>
      )}

      {/* Confirmation Modal */}
      {showConfirmModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#0A192F] border border-[#C5A880]/40 rounded-2xl max-w-md w-full p-6 text-white shadow-2xl">
            <div className="w-12 h-12 rounded-full bg-amber-500/20 text-amber-400 flex items-center justify-center mb-4 border border-amber-500/30">
              <AlertTriangle className="w-6 h-6" />
            </div>

            <h3 className="text-lg font-serif font-bold text-white mb-2">
              {pendingState 
                ? (isPl ? 'Czy na pewno chcesz WŁĄCZYĆ przerwę techniczną?' : 'Are you sure you want to ENABLE maintenance mode?') 
                : (isPl ? 'Czy na pewno chcesz WYŁĄCZYĆ przerwę techniczną?' : 'Are you sure you want to DISABLE maintenance mode?')}
            </h3>

            <p className="text-xs text-[#9CA3AF] mb-6 leading-relaxed">
              {pendingState 
                ? (isPl 
                    ? 'Wszyscy odwiedzający stronę główną, menu, zamówienia i rezerwacje zostaną natychmiast przekierowani na ekran informacyjny z telefonem do restauracji. Panel administracyjny pozostaje dla Ciebie dostępny.' 
                    : 'All visitors to the homepage, menu, online ordering, and reservations will immediately see the maintenance screen. The admin panel remains accessible.')
                : (isPl 
                    ? 'Publiczna strona restauracji, menu oraz składanie zamówień i rezerwacji zostaną natychmiast przywrócone dla wszystkich gości.' 
                    : 'The public restaurant website, menu, ordering, and reservations will be restored immediately for all customers.')}
            </p>

            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setShowConfirmModal(false)}
                className="px-4 py-2 rounded-lg text-xs font-medium text-[#9CA3AF] hover:text-white border border-white/10 hover:border-white/20 transition-all"
              >
                {isPl ? 'Anuluj' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={handleConfirmToggle}
                className={`px-5 py-2 rounded-lg text-xs font-bold uppercase tracking-wider transition-all ${
                  pendingState
                    ? 'bg-red-600 hover:bg-red-500 text-white'
                    : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                }`}
              >
                {pendingState 
                  ? (isPl ? 'Tak, Włącz Przerwę' : 'Yes, Enable Maintenance') 
                  : (isPl ? 'Tak, Przywróć Witrynę' : 'Yes, Restore Website')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
