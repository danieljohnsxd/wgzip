import assert from "node:assert/strict";
import { test } from "node:test";
import { Compress, compress, compressStream } from "../dist/compress.js";
import { decompress } from "../dist/decompress.js";
import * as root from "../dist/index.js";

test("compress output decodes through every decode entry", () => {
	const data = new TextEncoder().encode("subpath");
	const gz = compress(data);
	// Deterministic encode: same input → same bytes.
	assert.deepEqual(compress(data), gz);
	assert.deepEqual(decompress(gz), data);
	assert.deepEqual(root.decompress(gz), data);
});

test("gzip magic, CM=8 and XFL=0 (default compression)", () => {
	const gz = compress(new TextEncoder().encode("xfl"));
	assert.equal(gz[0], 0x1f);
	assert.equal(gz[1], 0x8b);
	assert.equal(gz[2], 8);
	assert.equal(gz[8], 0, "XFL");
});

test("the root export is the whole codec", () => {
	assert.deepEqual(
		new Set(Object.keys(root)),
		new Set([
			"Compress",
			"Decompress",
			"GzipError",
			"GzipErrorCode",
			"compress",
			"compressStream",
			"decompress",
			"decompressStream",
		]),
	);
	assert.equal(root.compress, compress);
});

test("wgzip/compress exports exactly compress, Compress and compressStream", async () => {
	const mod = await import("../dist/compress.js");
	assert.deepEqual(
		new Set(Object.keys(mod)),
		new Set(["Compress", "compress", "compressStream"]),
	);
	assert.equal(typeof Compress, "function");
	assert.equal(typeof compressStream, "function");
});
