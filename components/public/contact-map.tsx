'use client';

import React, { useEffect, useRef } from 'react';
import PremiumButton from '../ui/premium-button';
import GoldFrame from '../ui/gold-frame';

type ContactMapProps = {
  address: string;
  phone: string;
  coordinates?: {
    status: string;
    latitude: number | null;
    longitude: number | null;
  };
  locale: string;
};

export default function ContactMap({ address, phone, coordinates, locale }: ContactMapProps) {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<any>(null);

  const status = coordinates?.status || 'unverified';
  const latitude = coordinates?.latitude;
  const longitude = coordinates?.longitude;

  const isVerified = status === 'verified' && latitude !== null && latitude !== undefined && longitude !== null && longitude !== undefined;

  // External Map Links
  const googleMapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
  const openStreetMapUrl = `https://www.openstreetmap.org/search?query=${encodeURIComponent(address)}`;

  useEffect(() => {
    const container = mapContainerRef.current;
    if (!isVerified || !container) return;

    // Prevent duplicate map initialization
    if (mapInstanceRef.current) return;

    let cancelled = false;
    let loadScriptEl: HTMLScriptElement | null = null;
    let loadHandler: (() => void) | null = null;
    let resizeObserver: ResizeObserver | null = null;

    const mountLeaflet = () => {
      if (cancelled || mapInstanceRef.current) return;

      // 1. Inject Leaflet CSS
      const linkId = 'leaflet-css-cdn';
      if (!document.getElementById(linkId)) {
        const link = document.createElement('link');
        link.id = linkId;
        link.rel = 'stylesheet';
        link.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
        document.head.appendChild(link);
      }

      // 2. Inject Leaflet Script
      const scriptId = 'leaflet-js-cdn';
      let script = document.getElementById(scriptId) as HTMLScriptElement | null;
      if (!script) {
        script = document.createElement('script');
        script.id = scriptId;
        script.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
        script.async = true;
        document.body.appendChild(script);
      }
      loadScriptEl = script;

      const initMap = () => {
        if (cancelled || mapInstanceRef.current) return;
        const L = (window as any).L;
        if (L && mapContainerRef.current) {
          try {
            const map = L.map(mapContainerRef.current, {
              scrollWheelZoom: false,
              zoomControl: false,
            }).setView([latitude, longitude], 16);

            L.control.zoom({ position: 'bottomright' }).addTo(map);

            L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
              attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
            }).addTo(map);

            // Custom marker icon using safe DOM nodes to avoid raw HTML injection in Leaflet popup
            const marker = L.marker([latitude, longitude]).addTo(map);
            const popupEl = document.createElement('div');
            popupEl.style.fontFamily = 'var(--font-outfit, system-ui, sans-serif)';
            popupEl.style.fontSize = '13px';
            popupEl.style.lineHeight = '1.45';
            popupEl.style.color = '#2d1a10';
            const titleEl = document.createElement('strong');
            titleEl.style.display = 'block';
            titleEl.style.fontSize = '14px';
            titleEl.style.marginBottom = '2px';
            titleEl.textContent = 'Delhi Delicious';
            const addressNode = document.createTextNode(address);
            popupEl.appendChild(titleEl);
            popupEl.appendChild(addressNode);
            marker.bindPopup(popupEl, { maxWidth: 230, autoPan: false, closeButton: true }).openPopup();

            map.panBy([0, -28], { animate: false });
            requestAnimationFrame(() => map.invalidateSize());

            if (typeof ResizeObserver !== 'undefined') {
              resizeObserver = new ResizeObserver(() => map.invalidateSize());
              resizeObserver.observe(mapContainerRef.current);
            }

            mapInstanceRef.current = map;
          } catch (err) {
            console.error('Leaflet Map Initialization error:', err);
          }
        }
      };

      loadHandler = initMap;
      if ((window as any).L) {
        initMap();
      } else {
        script.addEventListener('load', initMap);
      }
    };

    let observer: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting)) {
            observer?.disconnect();
            observer = null;
            mountLeaflet();
          }
        },
        { rootMargin: '250px' }
      );
      observer.observe(container);
    } else {
      mountLeaflet();
    }

    return () => {
      cancelled = true;
      observer?.disconnect();
      resizeObserver?.disconnect();
      if (loadScriptEl && loadHandler) {
        loadScriptEl.removeEventListener('load', loadHandler);
      }
      // Clean up Leaflet Map instance on unmount
      if (mapInstanceRef.current) {
        try {
          mapInstanceRef.current.remove();
          mapInstanceRef.current = null;
        } catch (err) {
          console.error('Error removing map instance:', err);
        }
      }
    };
  }, [isVerified, address, latitude, longitude]);

  if (!isVerified) {
    // Fallback View when coordinates are unverified/null
    return (
      <GoldFrame className="w-full">
        <div className="p-6 text-center space-y-6">
          <div className="w-12 h-12 rounded-full border border-primary/30 flex items-center justify-center text-primary bg-primary/5 mx-auto animate-pulse">
            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
            </svg>
          </div>

          <div className="space-y-2">
            <h4 className="font-serif font-bold text-foreground text-sm uppercase tracking-wider">
              {locale === 'pl' ? 'Podgląd Mapy (Lokalizacja)' : 'Map Preview (Location)'}
            </h4>
            <p className="text-muted-foreground text-xs leading-relaxed max-w-sm mx-auto">
              {locale === 'pl'
                ? 'Współrzędne geograficzne restauracji oczekują na zatwierdzenie. Możesz otworzyć lokalizację bezpośrednio w zewnętrznych serwisach mapowych:'
                : 'Restaurant geographic coordinates are pending validation. You can open our location directly in external map services:'}
            </p>
          </div>

          <div className="flex flex-col sm:flex-row justify-center gap-3 pt-2">
            <a href={googleMapsUrl} target="_blank" rel="noopener noreferrer" className="w-full sm:w-auto">
              <PremiumButton variant="primary" size="sm" className="w-full">
                Google Maps
              </PremiumButton>
            </a>
            <a href={openStreetMapUrl} target="_blank" rel="noopener noreferrer" className="w-full sm:w-auto">
              <PremiumButton variant="outline" size="sm" className="w-full">
                OpenStreetMap
              </PremiumButton>
            </a>
          </div>

          <div className="text-[10px] text-muted-foreground/60 italic font-mono pt-2">
            {locale === 'pl'
              ? 'Współrzędne zostaną zweryfikowane w bazie danych. / Coordinates validation pending in settings.'
              : 'Coordinates validation pending in database system settings.'}
          </div>
        </div>
      </GoldFrame>
    );
  }

  // Interactive Map View if verified
  return (
    <div className="w-full space-y-3">
      <div 
        ref={mapContainerRef} 
        className="w-full h-80 sm:h-[360px] rounded-2xl border border-[#e3d1bd] overflow-hidden relative bg-[#f7efe6]"
        aria-label="Map location of Delhi Delicious"
        role="application"
      />
      <div className="flex flex-wrap justify-between items-center gap-x-4 gap-y-1 text-xs text-muted-foreground px-1">
        <span>&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer" className="hover:underline">OpenStreetMap</a> contributors</span>
        <a href={googleMapsUrl} target="_blank" rel="noopener noreferrer" className="text-[#983a0b] hover:underline font-semibold">
          {locale === 'pl' ? 'Otwórz w Google Maps ↗' : 'Open in Google Maps ↗'}
        </a>
      </div>
    </div>
  );
}
