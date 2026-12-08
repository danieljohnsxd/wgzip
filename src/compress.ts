/**
 * `wgzip/compress` — the encoder: one tuned DEFLATE strategy, no levels.
 *
 * One-shot {@link compress}, push {@link Compress}, and the `TransformStream`
 * adapter {@link compressStream}. Every member carries CRC32 + ISIZE.
 */

import type { GzipStreamHandler } from "./decompress.ts";
import {
	type DeflateConfig,
	EncodeStream,
	compressWithConfig,
} from "./compress/shared.ts";

/**
 * The single matcher configuration: zlib-style lazy matching over fflate's
 * hash chains. Chosen by sweeping nice × chain × lazy × good against fflate
 * and node:zlib on the in-repo synthetic corpus and the Silesia subset (see
 * `docs/bench_ledger.md`). Smaller than zlib -6 on both corpora and than
 * zlib -9 on Silesia, at the encode speed of the old Strong tier.
 */
const CONFIG: DeflateConfig = {
	nice: 64,
	chain: 128,
	hashBits: 18,
	lazy: 16,
	good: 8,
};

/** XFL = 0: neither "fastest" nor "maximum" (RFC 1952), as zlib's default level writes. */
const XFL = 0;

/**
 * Compress `data` into one GZIP member.
 * Streaming: {@link Compress}, {@link compressStream}.
 *
 * ```ts
 * import { compress } from "wgzip/compress";
 *
 * const gz = compress(new TextEncoder().encode(json));
 * ```
 */
export function compress(data: Uint8Array): Uint8Array {
	return compressWithConfig(data, CONFIG, XFL);
}

/**
 * Push encoder. One GZIP member per instance; a DEFLATE block is emitted as
 * each 32 KiB of input arrives. See {@link compressStream}.
 */
export class Compress {
	private readonly inner: EncodeStream;

	constructor(ondata?: GzipStreamHandler) {
		this.inner = new EncodeStream(CONFIG, XFL, ondata);
	}

	get ondata(): GzipStreamHandler {
		return this.inner.ondata;
	}

	set ondata(handler: GzipStreamHandler) {
		this.inner.ondata = handler;
	}

	/**
	 * Push uncompressed bytes. Pass `final: true` on the last chunk (or an
	 * empty final push) to emit the last DEFLATE block and the GZIP trailer.
	 * Throws `TypeError` if called after final.
	 */
	push(chunk: Uint8Array, final?: boolean): void {
		this.inner.push(chunk, final);
	}

	/**
	 * Z_SYNC_FLUSH equivalent. Push-API only (Web Streams have no mid-stream
	 * flush signal). Emits buffered input plus an empty stored sync block;
	 * match history is kept. Throws `TypeError` if called after final.
	 */
	flush(): void {
		this.inner.flush();
	}
}

/**
 * `TransformStream` adapter for {@link Compress}. The host API is referenced
 * lazily inside the factory, so importing this module works where it is
 * absent. {@link Compress.flush} is push-API only.
 *
 * ```ts
 * import { compressStream } from "wgzip/compress";
 *
 * const gz = file.stream().pipeThrough(compressStream());
 * ```
 */
export function compressStream(): TransformStream<Uint8Array, Uint8Array> {
	let enc: Compress | undefined;
	return new TransformStream<Uint8Array, Uint8Array>({
		start(controller) {
			enc = new Compress((chunk) => {
				if (chunk.length > 0) controller.enqueue(chunk);
			});
		},
		transform(chunk) {
			enc?.push(chunk);
		},
		flush() {
			enc?.push(new Uint8Array(0), true);
		},
	});
}

export type { GzipStreamHandler };
