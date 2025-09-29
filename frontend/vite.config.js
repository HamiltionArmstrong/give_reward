import { defineConfig } from 'vite';

export default defineConfig({
  base: process.env.BASE_PATH !== undefined ? process.env.BASE_PATH : '/',
  server: {
    port: 5173
  }
});


