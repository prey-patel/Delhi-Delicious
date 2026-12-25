import { restaurant } from '@/config/restaurant';
import { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: restaurant.name,
    short_name: 'Delhi Delicious',
    description: 'Autentyczna Kuchnia Indyjska w Ząbkach · Authentic Indian Restaurant',
    id: '/pl',
    start_url: '/pl',
    scope: '/',
    display: 'standalone',
    background_color: '#fffdfa',
    theme_color: '#ff962f',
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
  };
}
