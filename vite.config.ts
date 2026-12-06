import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

// `npm run build` gera a versão padrão (dist/ com assets separados).
// `npm run build:single` gera um único index.html autocontido (útil para hospedar como página estática).
export default defineConfig(({ mode }) => ({
  // Caminhos relativos: funciona em https://<usuario>.github.io/<repo>/ e em qualquer subpasta.
  base: './',
  plugins: mode === 'single' ? [react(), viteSingleFile()] : [react()],
  build: { outDir: mode === 'single' ? 'dist-single' : 'dist' },
}));
