import { NextResponse } from 'next/server';
import { restaurant } from '@/config/restaurant';

export const dynamic = 'force-static';

export function GET() {
  return NextResponse.json(
    {
      name: `${restaurant.name} Admin`,
      short_name: 'DD Admin',
      description: 'Delhi Delicious Management, KDS & Delivery Panel',
      id: '/admin',
      start_url: '/admin',
      scope: '/admin',
      display: 'standalone',
      background_color: '#FAF9F5',
      theme_color: '#963d14',
      icons: [
        {
          src: '/icon-192.png',
          sizes: '192x192',
          type: 'image/png',
          purpose: 'any',
        },
        {
          src: '/icon-512.png',
          sizes: '512x512',
          type: 'image/png',
          purpose: 'any',
        },
      ],
    },
    {
      headers: {
        'Content-Type': 'application/manifest+json; charset=utf-8',
        'Cache-Control': 'public, max-age=3600',
      },
    }
  );
}
