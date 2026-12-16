import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    include: ['src/**/*.test.ts'],
    // Vitest runs test files in parallel worker threads by default.
    bail: process.env.CI ? 1 : 0,
  },
});
