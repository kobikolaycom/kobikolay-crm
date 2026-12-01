const { test } = require("node:test");
const assert = require("node:assert/strict");
require("tsx/cjs");
const { importByteLimit, importSizeMessage, excelDownloadStream } = require("../src/lib/excel-transfer.ts");

test("multipart budget follows the deployment and explains how to split an oversized workbook", () => {
  const mib = 1024 * 1024;
  assert.equal(importByteLimit({}), 10*mib);
  assert.equal(importByteLimit({VERCEL:"1"}), 4*mib);
  assert.equal(importByteLimit({VERCEL:"1",VERCEL_SUPPORT_LARGE_REQUEST_BODY:"1"}), 10*mib);
  assert.match(importSizeMessage(4*mib), /4 MB.*bölüp/);
});

test("larger Excel downloads reach the client in bounded chunks without byte loss", async () => {
  const bytes = require("node:crypto").randomBytes(5 * 1024 * 1024 + 13);
  const reader = excelDownloadStream(bytes).getReader();
  let offset = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    assert.ok(value.length <= 65536);
    assert.deepEqual(value, bytes.subarray(offset, offset + value.length));
    offset += value.length;
  }
  assert.equal(offset, bytes.length);
});
