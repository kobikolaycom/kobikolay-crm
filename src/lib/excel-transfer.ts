const mib = 1024 * 1024;

export function importByteLimit(env: Record<string, string | undefined>) {
  return (env.VERCEL === "1" && env.VERCEL_SUPPORT_LARGE_REQUEST_BODY !== "1" ? 4 : 10) * mib;
}

export function importSizeMessage(limit: number) {
  return `Bu ortamda bir Excel dosyası en fazla ${limit / mib} MB olabilir. Dosyayı aynı sütunlarla daha küçük dosyalara bölüp ayrı ayrı yükleyin.`;
}

export function excelDownloadStream(bytes: Uint8Array) {
  let offset = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (offset === bytes.length) {
        controller.close();
        return;
      }
      const end = Math.min(offset + 65536, bytes.length);
      controller.enqueue(bytes.subarray(offset, end));
      offset = end;
    },
  });
}
