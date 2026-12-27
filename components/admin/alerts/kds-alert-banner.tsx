'use client';

import {useLocale} from 'next-intl';
import { ChefHat, Check } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface Props {
  unseenCount: number;
  onMarkSeen: () => void;
}

export default function KdsAlertBanner({ unseenCount, onMarkSeen }: Props) {
  const pl=useLocale()==='pl';
  if (unseenCount === 0) return null;

  return (
    <div className="kitchen-alert" role="status">
      <div className="flex items-center space-x-3">
        <ChefHat className="w-5 h-5 text-primary shrink-0" />
        <div>
          <h3>{pl?'Nowe zam\u00f3wienia do przygotowania':'New tickets to prepare'} ({unseenCount})</h3>
        </div>
      </div>
      <Button
        onClick={onMarkSeen}
        className="bg-primary hover:bg-primary/90 text-black text-xs font-bold px-4 py-2 flex items-center gap-1.5 shrink-0"
      >
        <Check className="w-4 h-4" />
        {pl?'Wycisz na 30 s':'Snooze 30s'}
      </Button>
    </div>
  );
}
