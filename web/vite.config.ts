import { reactRouter } from '@react-router/dev/vite';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, loadEnv } from 'vite';
import tsconfigPaths from 'vite-tsconfig-paths';
export default defineConfig(({ mode }) => {
  const configured = loadEnv(mode, process.cwd(), '');
  for (const key of ['API_PUBLIC_URL', 'PUBLIC_API_URL']) {
    if (process.env[key] === undefined && configured[key] !== undefined)
      process.env[key] = configured[key];
  }
  return { plugins: [tailwindcss(), reactRouter(), tsconfigPaths()] };
});
