import { randomBytes } from 'node:crypto';

/** nanoid's URL-safe alphabet (64 symbols, so `byte & 63` is unbiased). */
const ALPHABET = 'useandom-26T198340PX75pxJACKVERYMINDBUSHWOLF_GQZbfghjklqvwyzrict';

/** A random, URL-safe id (nanoid-compatible, 8 characters = 48 bits by default). */
export function newMixId(size = 8): string {
  const bytes = randomBytes(size);
  let id = '';
  for (let i = 0; i < size; i++) id += ALPHABET[bytes[i] & 63];
  return id;
}
