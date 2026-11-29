import { build } from 'esbuild';

await build({
  entryPoints: ['src/main.tsx'],
  outfile: '../myshell/ui/myshell-ui.mjs',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  minify: true,
  jsx: 'automatic',
  alias: { 'react-devtools-core': './stubs/devtools.js' },
  define: { 'process.env.NODE_ENV': '"production"' },
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  logLevel: 'info',
});
