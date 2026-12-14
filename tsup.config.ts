import { defineConfig } from 'tsup';

export default defineConfig({
  entry: {
    index: 'src/index.ts',
    'core/index': 'src/core/index.ts',
    'web/index': 'src/web/index.ts',
    'uniapp/index': 'src/uniapp/index.ts',
    'rn/index': 'src/rn/index.ts',
  },
  format: ['esm', 'cjs'],
  dts: true,
  sourcemap: true,
  clean: true,
  splitting: false,
  external: ['hls.js', 'mpegts.js'],
});
