import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// While developing, requests to the API are forwarded to the server in /server (npm run server).
const API = ['/auth', '/config', '/restaurants', '/services', '/posts', '/users', '/orders', '/payments', '/partner', '/admin', '/health'];

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const brand = env.VITE_BRAND_NAME || 'Nearby';
  const description = env.VITE_DESCRIPTION || `Order food, book home services and connect with your neighbourhood on ${brand}.`;
  return {
    plugins: [
      react(),
      // Fills the brand name and description into index.html from .env
      { name: 'brand-html', transformIndexHtml: (html) => html.replaceAll('{{BRAND}}', brand).replaceAll('{{DESCRIPTION}}', description) },
    ],
    server: { proxy: Object.fromEntries(API.map((p) => [p, { target: env.VITE_DEV_API || 'http://localhost:4000', changeOrigin: false }])) },
  };
});
