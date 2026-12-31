/**
 * Cho `node --test` chạy thẳng mã nguồn trong src/: hiểu đường dẫn `@/...`, import không ghi đuôi, cú pháp TypeScript.
 * `@/lib/db` luôn được thay bằng CSDL giả (support/db.mjs) → kiểm thử KHÔNG BAO GIỜ chạm SQL Server thật.
 */
import { createRequire, registerHooks } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import ts from 'typescript';

const SRC = path.resolve(import.meta.dirname, '../../src');
const FAKE_DB = pathToFileURL(path.join(import.meta.dirname, 'db.mjs')).href;
const FAKE_MSSQL = pathToFileURL(path.join(import.meta.dirname, 'mssql.mjs')).href;
const REAL_DB = path.join(SRC, 'lib', 'db');
const EXTS = ['.ts', '.tsx', '/index.ts', ''];

function sourceFile(specifier, parentURL) {
  let base;
  if (specifier.startsWith('@/')) base = path.join(SRC, specifier.slice(2));
  else if (specifier.startsWith('.') && parentURL?.startsWith('file:')) base = path.resolve(path.dirname(fileURLToPath(parentURL)), specifier);
  if (!base || !base.toLowerCase().startsWith(SRC.toLowerCase())) return null;
  if (base.replace(/\.ts$/, '').toLowerCase() === REAL_DB.toLowerCase()) return FAKE_DB;
  const ext = EXTS.find((e) => path.extname(base + e) && existsSync(base + e));
  return ext === undefined ? null : pathToFileURL(base + ext).href;
}

// Vài tệp nguồn (vd lib/imageCompress.ts) dùng `require` có sẵn lúc chạy
globalThis.require ??= createRequire(import.meta.url);

registerHooks({
  resolve(specifier, context, next) {
    // Riêng tests/db.test.mjs kiểm tra lớp đọc CSDL thật, chạy trên mssql giả
    if (specifier === '#db-that') return { url: pathToFileURL(`${REAL_DB}.ts`).href, shortCircuit: true };
    if (specifier === 'mssql' && context.parentURL === pathToFileURL(`${REAL_DB}.ts`).href) return { url: FAKE_MSSQL, shortCircuit: true };
    if (specifier === 'mssql') throw new Error('Kiểm thử không được dùng mssql trực tiếp');
    const url = sourceFile(specifier, context.parentURL);
    if (url) return { url, shortCircuit: true };
    try {
      return next(specifier, context);
    } catch (e) {
      // next/server... không khai báo exports nên ESM đòi đuôi .js
      if (/^next\//.test(specifier)) return next(`${specifier}.js`, context);
      throw e;
    }
  },
  load(url, context, next) {
    if (!/\.tsx?$/.test(url)) return next(url, context);
    const file = fileURLToPath(url);
    const { outputText } = ts.transpileModule(readFileSync(file, 'utf8'), {
      fileName: file,
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, inlineSourceMap: true },
    });
    return { format: 'module', source: outputText, shortCircuit: true };
  },
});
