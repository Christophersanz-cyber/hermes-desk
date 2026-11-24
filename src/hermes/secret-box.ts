export type Cipher = {
  encrypt: (plain: string) => string;
  decrypt: (stored: string) => string;
};

export function memoryCipher(): Cipher {
  const values = new Map<string, string>();
  let next = 0;
  return {
    encrypt(plain: string) {
      const id = `sealed-${next}`;
      next += 1;
      values.set(id, plain);
      return id;
    },
    decrypt(stored: string) {
      const value = values.get(stored);
      if (value === undefined) throw new Error("The saved secret could not be read.");
      return value;
    },
  };
}

export function electronCipher(safeStorage: {
  isEncryptionAvailable: () => boolean;
  encryptString: (value: string) => Buffer;
  decryptString: (value: Buffer) => string;
}): Cipher {
  return {
    encrypt(plain: string) {
      if (!safeStorage.isEncryptionAvailable()) throw new Error("This computer cannot encrypt secrets.");
      return safeStorage.encryptString(plain).toString("base64");
    },
    decrypt(stored: string) {
      return safeStorage.decryptString(Buffer.from(stored, "base64"));
    },
  };
}
