const { createCipheriv, createDecipheriv, randomBytes } = require("node:crypto");

const secretKeys = {
  whatsapp: ["token", "webhookSecret"],
  meta: ["appSecret", "pageToken", "webhookVerifyToken"],
  meta_capi: ["accessToken"],
  google_places: ["apiKey"],
};
function isSecret(category, key) {
  return Object.hasOwn(secretKeys, category) && secretKeys[category].includes(key);
}
function encryptionKey() {
  const value = process.env.INTEGRATIONS_ENCRYPTION_KEY || "";
  const key = Buffer.from(value, "base64");
  if (key.length !== 32 || key.toString("base64") !== value) {
    throw new Error("Entegrasyon şifreleme anahtarı yapılandırılmamış.");
  }
  return key;
}
function encryptSecret(value, context) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  cipher.setAAD(Buffer.from(context));
  const body = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return ["enc1", iv.toString("base64"), cipher.getAuthTag().toString("base64"), body.toString("base64")].join(":");
}
function decryptSecret(value, context) {
  const [version, iv, tag, data, extra] = value.split(":");
  if (version !== "enc1" || !iv || !tag || !data || extra !== undefined) throw new Error("Entegrasyon bilgisi çözülemedi.");
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(iv, "base64"));
  decipher.setAAD(Buffer.from(context));
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64")), decipher.final()]).toString("utf8");
}
module.exports = { isSecret, encryptionKey, encryptSecret, decryptSecret };
