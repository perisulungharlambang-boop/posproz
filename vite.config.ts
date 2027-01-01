import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig, type UserConfig} from 'vite';

const viteConfig: UserConfig = {
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    // HMR is disabled in AI Studio via DISABLE_HMR env var.
    // Do not modify — file watching is disabled to prevent flickering during agent edits.
    hmr: process.env.DISABLE_HMR !== 'true',
    // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
    watch: process.env.DISABLE_HMR === 'true' ? null : {},
  },
  build: {
    // 🔒 Produksi: matikan sourcemap agar kode .tsx asli TIDAK bisa dibaca
    // dari tab "Sources" di DevTools (menyembunyikan source code dari inspect).
    // Catatan: LOG aplikasi (console.log status sync, error, dst) TETAP
    // ditampilkan karena tidak dilakukan drop console — hanya source yang disembunyikan.
    sourcemap: false,
    // 🔒 Minify produksi via esbuild (kode jadi satu baris, sulit dianalisis manual).
    minify: 'esbuild' as const,
    rollupOptions: {
      output: {
        // Manual chunk agar kode sensitif/service terkelompokkan (opsional, untuk kejelasan).
        manualChunks: {
          sync: ['@/services/sync/SyncService', '@/lib/syncQueue'],
          supabase: ['@/lib/supabaseClient'],
        },
      },
    },
  },
};

export default defineConfig(({ mode }) => ({
  ...viteConfig,
  base: mode === 'capacitor' ? './' : '/',
}));
