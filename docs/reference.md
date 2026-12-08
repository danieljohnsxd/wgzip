# wgzip reference

Decode options, error codes, the threat model, and how correctness is tested. The README has the short version; the type declarations document every option.

## Why not `CompressionStream("gzip")`?

The platform streams are the right default when they fit. Reach for wgzip when one of these matters:

| Need                                               | Platform streams        | wgzip                                                      |
| -------------------------------------------------- | ----------------------- | ---------------------------------------------------------- |
| Synchronous one-shot `Uint8Array → Uint8Array`     | No — async, stream-only | `compress` / `decompress`                                  |
| Refuse a decompression bomb before it expands      | No size cap             | `maxSize` (default 32 MiB) — throws `OutputTooLarge`       |
| Deterministic bytes (same input → same output)     | Runtime-dependent       | Yes — mtime 0, no OS-specific header fields, fixed matcher |
| Runtimes / sandboxes without `CompressionStream`   | Unavailable             | Only needs typed arrays                                    |
| Force a block boundary mid-stream (logs, SSE, RPC) | No                      | `flush()` on the push encoders (Z_SYNC_FLUSH equivalent)   |
| Decode into a caller-owned buffer                  | No                      | `decompress(gz, { out })`                                  |
| Skip trailer verification for speed, explicitly    | No                      | `{ checksum: false }` — never a silent default             |

If you are on Node and can take a native dependency, `node:zlib` is faster than any pure-JS codec (see [Benchmarks](#benchmarks)). wgzip is for when you can't, or when you want the same bytes everywhere.

## Why not fflate?

fflate is excellent and wgzip's DEFLATE core descends from it (MIT, Arjun Barrett). Two measured differences:

**1. fflate's sync `gunzipSync` never verifies the GZIP trailer.** Flip one CRC32 or ISIZE byte on a valid member:

| Decoder                          | CRC32 checked | ISIZE checked | Corrupt trailer →                          |
| -------------------------------- | ------------- | ------------- | ------------------------------------------ |
| **wgzip** `decompress` (default) | **Yes**       | **Yes**       | throws `ChecksumMismatch` / `SizeMismatch` |
| wgzip `{ checksum: false }`      | No            | No            | returns payload (explicit opt-out)         |
| **node:zlib** `gunzipSync`       | Yes           | Yes           | `Z_DATA_ERROR`                             |
| **fflate** `gunzipSync`          | **No**        | **No**        | **returns payload**                        |

fflate writes the trailer on compress, but its sync decoder only strips it and uses ISIZE as a buffer-size hint. If the bytes came over a network, that check is the whole point of GZIP's trailer.

**2. Bounded decode.** fflate has no output cap either. wgzip's `maxSize` is enforced inside the inflate loop, so a 65 KB member that claims to expand to 64 MiB throws before the allocation happens, not after.

On speed, wgzip's non-verifying decode is at or slightly ahead of fflate on both corpora, and the verifying (default) decode pays for CRC32 on top — numbers below. Encode: wgzip's lazy matcher compresses smaller than fflate L9 on both corpora.

## Decode options

```ts
type GzipDecodeOptions = {
	/** Cap on TOTAL decompressed bytes (all members). Default 32 MiB; Infinity opts out. */
	maxSize?: number;
	/** Verify CRC32 + ISIZE per member. Default true. Only an explicit false skips. */
	checksum?: boolean;
	/** One-shot only: decode into this buffer. Single member; never truncates. */
	out?: Uint8Array;
};
```

- **`maxSize` defaults to 32 MiB** (`32 * 1024 * 1024`) on every decode entry. A 65 KB member can legally expand to 64 MiB (DEFLATE's ratio ceiling is ~1032:1) and a decoder cannot know before inflating, so the cap is on unless you pass `maxSize: Infinity` (only for data you produced). With `{ out }` and no `maxSize`, `out.length` is the cap. `maxSize` must be `Infinity` or a non-negative safe integer; anything else (`NaN`, `-1`, `1.5`, `"10"`) throws `TypeError` at call time.
- `{ out }`: the member must fit exactly or with room to spare; undersized `out` throws `SizeMismatch` (never truncates). Same buffer identity is returned when sizes match exactly, otherwise a subarray view.
- `{ checksum: false }` skips the trailer check and the optional header CRC (FHCRC). It never disables `maxSize`, other header validation, or the trailing-garbage rule.

## Errors

Every data error is a `GzipError` with a numeric `code`. Programmer errors (push after final, bad option types or values) are `TypeError`.

```ts
import { decompress, GzipError, GzipErrorCode } from "wgzip";

try {
	decompress(untrusted, { maxSize: 8 << 20 });
} catch (e) {
	if (e instanceof GzipError && e.code === GzipErrorCode.OutputTooLarge) {
		return new Response("payload too large", { status: 413 });
	}
	throw e;
}
```

| Code                   | Value | Raised when                                                                              |
| ---------------------- | ----: | ---------------------------------------------------------------------------------------- |
| `UnexpectedEOF`        |     0 | Input ends inside a header, block, or trailer                                            |
| `InvalidBlockType`     |     1 | DEFLATE block type 3, or stored block with NLEN ≠ ~LEN                                   |
| `InvalidLengthLiteral` |     2 | Undecodable length/literal symbol, or invalid code-length / literal code set             |
| `InvalidDistance`      |     3 | Distance before the start of output, or invalid distance code set                        |
| `InvalidHeader`        |     6 | Bad magic / CM, reserved FLG bits, header CRC, FNAME+FCOMMENT > 64 KiB, trailing garbage |
| `ChecksumMismatch`     |    15 | CRC32 trailer mismatch                                                                   |
| `SizeMismatch`         |    16 | ISIZE trailer mismatch, or `out` too small                                               |
| `OutputTooLarge`       |    17 | Decompressed size would exceed `maxSize`                                                 |

Codes 0–6 match fflate's numbering; 15–17 are wgzip's own (fflate has no trailer or limit checks). `err.name === "GzipError"` and `instanceof GzipError` are stable across the minified build; `err.constructor.name` is not.

## Limits and threat model

wgzip's parser is **strict, matching `node:zlib`**. Where fflate is more lenient, wgzip follows node, so a proxy and origin using wgzip and zlib agree on what is a valid stream.

| Input                                           | wgzip                                            | node:zlib | fflate           |
| ----------------------------------------------- | ------------------------------------------------ | --------- | ---------------- |
| Reserved FLG bits (0xE0) set                    | `InvalidHeader`                                  | rejects   | accepts          |
| Bytes after the last member that aren't `1f 8b` | `InvalidHeader` (all entry points)               | rejects   | ignores          |
| Concatenated members                            | joined                                           | joined    | first only       |
| Truncated member                                | `UnexpectedEOF`                                  | rejects   | rejects          |
| Corrupt CRC32 / ISIZE                           | throws (unless `checksum:false`)                 | rejects   | **accepts**      |
| Output larger than `maxSize`                    | `OutputTooLarge`, before expansion               | no cap    | no cap           |
| FHCRC header CRC16 mismatch                     | `InvalidHeader` (unless `checksum:false`)        | rejects   | accepts          |
| Stored block with NLEN ≠ ~LEN                   | `InvalidBlockType`                               | rejects   | accepts          |
| Over-subscribed / incomplete Huffman code set   | rejected (zlib's lone-1-bit-code exception kept) | rejects   | accepts          |
| Fixed-code symbols 286/287, distances 30/31     | rejected                                         | rejects   | 286/287 accepted |
| FNAME + FCOMMENT over 64 KiB                    | `InvalidHeader`                                  | accepts   | accepts          |

Other things to know:

- **ISIZE is mod 2³²** per RFC 1952. Members over 4 GiB verify their size modulo 2³²; use `maxSize` if that matters to you.
- **Header cap (the one deviation from zlib)**: FNAME + FCOMMENT together may not exceed 64 KiB. zlib scans them without limit; wgzip refuses, because an unterminated name never produces output and so `maxSize` would never stop it. 64 KiB matches FEXTRA's own 16-bit bound.
- **Memory**: one-shot decode preallocates from ISIZE, capped by `maxSize` and by 1032× the input (DEFLATE's ceiling), and grows from there; multi-member decode is linear in total input. The push decoder holds a 32 KiB window plus at most one input chunk, parses headers incrementally, and copies stored blocks as they arrive, so byte-by-byte input stays linear. Encoders hold a 32 KiB window plus the current block.
- **Not covered**: the zlib (RFC 1950) wrapper, preset dictionaries, ZIP containers. Encode is a single member per instance.
- Header is deterministic: MTIME 0, OS 3, no FNAME/FEXTRA/FCOMMENT.

## Correctness

- Every benchmarked frame round-trips through node:zlib **and** fflate before its timing is accepted; `tests/cross_gunzip_test.ts` pins the same on a synthetic set plus Silesia prefixes.
- Tests sweep push chunk sizes 1 … 64 KiB, block seams, scratch-buffer aliasing (emitted slices survive later window writes), `{ out }` sizing, forged trailers, forged ISIZE, reserved header bits, trailing garbage (asserted against node's verdict), multi-member scaling, and `maxSize` on all three decode entries.
- `tests/zlib_parity_test.ts` crafts streams for every zlib rejection rule above and runs a seeded mutation sweep (4000 variants) against `inflateRawSync`: same verdict, same bytes, same bytes consumed. Decoder DoS regressions live in `tests/hardening_test.ts`.
- Strict TypeScript + type-aware oxlint; `src/**` bans host globals so the library stays runtime-neutral.
- CI runs the suite on Node 24 and 26 and a smoke round-trip of the built package on Node 22. Releases publish through npm trusted publishing with provenance.
