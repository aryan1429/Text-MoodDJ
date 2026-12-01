/**
 * Stateless mix ids (codec v1): "1" + base64url(deflate-raw(JSON(compact tuple))).
 *
 * The id carries the whole mix, so sharing works with no database. Decoding
 * treats the id as untrusted input: shape check, length cap, a bounded
 * inflate (no zip bombs), JSON parse and a zod validation of the tuple and of
 * the expanded MixState.
 */
import { deflateRawSync, inflateRawSync, constants as zlibConstants } from 'node:zlib';
import {
  MIX_CODEC_VERSION,
  STATELESS_MIX_ID_RE,
  fromCompactMix,
  toCompactMix,
  type MixState,
} from '../../shared/mix.js';

/** Inflated JSON may not exceed this (a full 2,000-character text is ~3 KB of JSON). */
export const MAX_INFLATED_BYTES = 24 * 1024;

export class MixCodecError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MixCodecError';
  }
}

export function encodeMixId(state: MixState): string {
  const json = JSON.stringify(toCompactMix(state));
  const packed = deflateRawSync(Buffer.from(json, 'utf8'), { level: zlibConstants.Z_BEST_COMPRESSION });
  return MIX_CODEC_VERSION + packed.toString('base64url');
}

export function decodeMixId(id: string): MixState {
  if (!STATELESS_MIX_ID_RE.test(id)) throw new MixCodecError('Not a stateless mix id.');
  let inflated: Buffer;
  try {
    inflated = inflateRawSync(Buffer.from(id.slice(MIX_CODEC_VERSION.length), 'base64url'), {
      maxOutputLength: MAX_INFLATED_BYTES,
    });
  } catch {
    throw new MixCodecError('The mix link is damaged (it does not decompress).');
  }
  let raw: unknown;
  try {
    raw = JSON.parse(inflated.toString('utf8'));
  } catch {
    throw new MixCodecError('The mix link is damaged (not JSON).');
  }
  try {
    return fromCompactMix(raw);
  } catch {
    throw new MixCodecError('The mix link does not describe a valid mix.');
  }
}
