export function isSecret(category: string, key: string): boolean;
export function encryptionKey(): Buffer;
export function encryptSecret(value: string, context: string): string;
export function decryptSecret(value: string, context: string): string;
