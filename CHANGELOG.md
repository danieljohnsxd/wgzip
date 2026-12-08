# Changelog

## 0.3.0

Initial public release, versioned alongside wzstd 0.3.0.

- `compress`, `Compress` (with `flush()`) and `compressStream`: one tuned
  encoder with zlib-style lazy matching, no levels. Smaller than fflate L9 and
  zlib -6 on the synthetic and Silesia corpora; deterministic output.
- `decompress`, `Decompress` and `decompressStream`: strict like `node:zlib`,
  CRC32 and ISIZE verified by default, concatenated members joined, output
  capped at 32 MiB by default (`maxSize`).
- The root export is the whole codec; `wgzip/compress`, `wgzip/decompress`
  and `wgzip/decompressStream` load one side only, for unbundled code.
