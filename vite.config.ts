import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { localDevAuthPlugin } from './scripts/localDevAuthPlugin.mjs';

export default defineConfig(({ command }) => ({
  plugins: [
    react(),
    tailwindcss(),
    ...(command === 'serve' ? [localDevAuthPlugin()] : []),
  ],
  css: {
    postcss: './postcss.config.js', // Explicitly point to your PostCSS config
  },
  base: '/library/', // Set base path for GitHub Pages
}));
