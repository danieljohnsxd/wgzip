/**
 * wgzip — pure TypeScript GZIP codec (ES2022 ESM).
 *
 * The root export is **decode-only**: {@link decompress}, {@link Decompress},
 * {@link decompressStream}. The encoder lives on `wgzip/compress`
 * (`compress`, `Compress`, `compressStream`), so importing the decoder never
 * loads the matcher.
 */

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
