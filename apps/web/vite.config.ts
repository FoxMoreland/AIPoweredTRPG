import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const webPort = Number(process.env.AIPOWERED_TRPG_WEB_PORT ?? 5173);
const serverPort = Number(process.env.AIPOWERED_TRPG_SERVER_PORT ?? 3001);

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          const moduleId = id.replaceAll('\\', '/');
          if (!moduleId.includes('/node_modules/')) return undefined;
          if (/\/node_modules\/(react|react-dom|scheduler)\//u.test(moduleId))
            return 'react-vendor';
          if (moduleId.includes('/node_modules/@tanstack/')) return 'query-vendor';
          if (moduleId.includes('/node_modules/motion/')) return 'motion-vendor';
          if (
            moduleId.includes('/node_modules/@radix-ui/') ||
            moduleId.includes('/node_modules/cmdk/') ||
            moduleId.includes('/node_modules/sonner/')
          )
            return 'ui-vendor';
          if (moduleId.includes('/node_modules/zustand/')) return 'state-vendor';
          return undefined;
        },
      },
    },
  },
  server: {
    host: '127.0.0.1',
    port: webPort,
    strictPort: true,
    proxy: {
      '/api': `http://127.0.0.1:${serverPort}`,
    },
  },
});
