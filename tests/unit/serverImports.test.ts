// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// The api/ functions run on Vercel as plain Node ES modules ("type": "module"), not through Vite. Node needs the file
// ending on a relative import, so `from './http'` crashes the function before it runs (live error 500 on Register,
// 2026-11-23), while the local dev server and the tests resolve it fine. Every relative import in api/ and lib/ must end in .js.
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : path.endsWith('.ts') ? [path] : [];
  });
}

describe('server imports', () => {
  it('give every relative import in api/ and lib/ a .js ending, as Node on Vercel needs', () => {
    const bad = [...files('api'), ...files('lib')].flatMap((path) =>
      [...readFileSync(path, 'utf8').matchAll(/\bfrom\s+'(\.{1,2}\/[^']+)'/g)]
        .map((m) => m[1])
        .filter((spec) => !spec.endsWith('.js'))
        .map((spec) => `${path}: ${spec}`),
    );
    expect(bad).toEqual([]);
  });
});
