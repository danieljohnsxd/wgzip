# wgzip

**gzip that checks its work, for every JavaScript runtime.** Compress and
decompress gzip in pure TypeScript, one-shot or streaming, in Cloudflare
Workers, browsers, Deno, Bun and Node. Decode verifies CRC32 and size by
default and refuses decompression bombs; encode compresses smaller than
fflate's best level. No WASM, no native bindings.

```bash
pnpm add wgzip
```

## Why wgzip

`CompressionStream("gzip")` and fflate are the usual pure-JS answers, and each
leaves a gap:

- **`CompressionStream`** is async-only, has no output cap, gives no control
  over the encoder, and is missing in some sandboxes.
- **fflate**'s `gunzipSync` never checks the gzip trailer: flip a CRC32 byte
  and it returns the corrupted payload. It has no output cap either.

wgzip closes both:

- **Verified by default.** CRC32 and ISIZE are checked on every member; only an
  explicit `{ checksum: false }` skips them.
- **Bounded on untrusted input.** Output is capped at 32 MiB by default
  (configurable with `maxSize`), enforced inside the inflate loop, so a bomb
  throws before it expands, even in a 64 MiB Convex isolate.
- **Strict like `node:zlib`.** Whatever zlib rejects, wgzip rejects, so a proxy
  and an origin agree on what a valid stream is.
- **One tuned encoder, no levels.** zlib-style lazy matching: smaller than
  fflate L9 and zlib -6 on both test corpora, and faster than fflate L9 on the
  synthetic one.
- **Deterministic.** Same input, same bytes, on every runtime.

## Streaming

Both directions stream with a 32 KiB window, so memory stays flat however much
data passes through.

```ts
import { decompressStream } from "wgzip";
import { compressStream } from "wgzip/compress";

// Decode a .gz download as it arrives.
const res = await fetch("https://example.com/export.ndjson.gz");
const lines = res
	.body!.pipeThrough(decompressStream())
	.pipeThrough(new TextDecoderStream());

// Compress a response on the fly.
return new Response(body.pipeThrough(compressStream()), {
	headers: { "Content-Encoding": "gzip" },
});
```

- `compressStream()` emits a DEFLATE block for every 32 KiB of input; nothing
  waits for the end.
- `Compress#flush()` forces a block boundary mid-stream (Z_SYNC_FLUSH), for logs,
  server-sent events and RPC.
- `decompressStream()` parses headers incrementally and joins concatenated
  members. Without Web Streams, `Compress` and `Decompress` take chunks through
  `push()` and hand output to a callback.

## One-shot

```ts
import { decompress } from "wgzip";
import { compress } from "wgzip/compress";

const gz = compress(bytes);
const back = decompress(gz); // CRC32 + size verified, output capped at 32 MiB
```

| Import                   | Exports                                                                      |
| ------------------------ | ---------------------------------------------------------------------------- |
| `wgzip`                  | `decompress`, `Decompress`, `decompressStream`, `GzipError`, `GzipErrorCode` |
| `wgzip/decompress`       | the same, minus `decompressStream`                                           |
| `wgzip/decompressStream` | `decompressStream`                                                           |
| `wgzip/compress`         | `compress`, `Compress`, `compressStream`                                     |

The root is decode-only, so importing it never loads the encoder. Decode into
your own buffer with `{ out }`. Every option and error code is documented in
the types and in [`docs/reference.md`](docs/reference.md).

## Benchmarks

Node 24, Apple Silicon, ratio is uncompressed ÷ compressed over whole files
(higher is better), speed is median encode MB/s. In-repo synthetic corpus and
a [Silesia](https://sun.aei.polsl.pl/~sdeor/index.php?page=silesia) subset.

| Encoder            | Synthetic ratio | MB/s | Silesia ratio | MB/s |
| ------------------ | --------------: | ---: | ------------: | ---: |
| **wgzip**          |       **4.930** | 71.8 |     **2.404** | 49.0 |
| fflate L6 (JS)     |           4.892 | 65.4 |         2.366 | 61.9 |
| fflate L9 (JS)     |           4.910 | 63.7 |         2.367 | 61.3 |
| `node:zlib` -6 (C) |           4.917 |  177 |         2.360 | 90.7 |
| `node:zlib` -9 (C) |           4.990 | 77.1 |         2.365 | 83.5 |

Decode verifies by default at 428 MB/s (synthetic) and 260 MB/s (Silesia);
with `{ checksum: false }` it beats fflate, which never verifies (596 vs 544,
311 vs 267). Native zlib -6 encodes about 2× faster and decodes 2–4× faster. Full tables and how the encoder
was chosen: [`docs/bench_ledger.md`](docs/bench_ledger.md).

## When to use something else

- **Node only?** `node:zlib` is native and faster.
- **Trusted data, async is fine?** `CompressionStream` is built in.
- **`fetch` with `Content-Encoding: gzip`?** The runtime already decodes it.
- **zstd?** [wzstd](https://github.com/danieljohnsxd/wzstd). **Images?**
  [wimages](https://github.com/danieljohnsxd/wimages).

## Development

```bash
pnpm install
pnpm build && pnpm check   # oxfmt, oxlint, tsc
pnpm test                  # node:test; every frame cross-checked with node:zlib and fflate
pnpm bench:encode          # synthetic + Silesia against fflate and node:zlib
```

Maintainer notes: [`HANDOFF.md`](HANDOFF.md).

## License

MIT. The DEFLATE core started from [fflate](https://github.com/101arrowz/fflate)
by Arjun Barrett, whose copyright notice stays in [`LICENSE`](LICENSE).
