// Starts a fresh dist/ with the static files. `tsc` then adds the compiled scripts.
import { cpSync, rmSync } from 'node:fs';

rmSync('dist', { recursive: true, force: true });
cpSync('public', 'dist', { recursive: true });
