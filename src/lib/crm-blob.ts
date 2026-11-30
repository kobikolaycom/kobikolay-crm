export function crmBlobToken() {
  if (!process.env.CRM_YENI_DATABASE_URL) return process.env.BLOB_READ_WRITE_TOKEN;
  const token = process.env.CRM_YENI_BLOB_READ_WRITE_TOKEN;
  if (!token) throw new Error("Yeni CRM dosya deposu yapılandırılmamış");
  return token;
}
