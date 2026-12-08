/**
 * wgzip — pure TypeScript GZIP codec (ES2022 ESM).
 *
 * The root export is the whole codec:
 * {@link compress} / {@link Compress} / {@link compressStream} and
 * {@link decompress} / {@link Decompress} / {@link decompressStream}.
 * `wgzip/compress` and `wgzip/decompress` load one side only, for unbundled
 * code that wants the smaller import.
 */

export { Compress, compress, compressStream } from "./compress.ts";

export {
	Decompress,
	decompress,
	GzipError,
	GzipErrorCode,
	type GzipDecodeOptions,
	type GzipErrorCodeValue,
	type GzipStreamHandler,
} from "./decompress.ts";

export { decompressStream } from "./stream.ts";
