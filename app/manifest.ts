import { restaurant } from "@/config/restaurant";
import { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: restaurant.name,
    short_name: 'Delhi Delicious',
    description: 'Delhi Delicious Management & KDS Panel',
    id: '/admin',
    start_url: '/admin/orders',
    scope: '/',
    display: 'standalone',
    background_color: '#040815',
    theme_color: '#d4af37',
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
