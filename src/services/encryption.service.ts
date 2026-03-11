import { app } from "electron";
import * as crypto from "crypto";
import * as path from "path";
import * as fs from "fs";

/**
 * Service for handling encryption and decryption of sensitive data
 */
export class EncryptionService {
	private keyPath: string;
	private algorithm = "aes-256-gcm";
	private keyLength = 32; // 256 bits
	private saltLength = 64; // 512 bits for extra security
	private ivLength = 16; // 128 bits
	private tagLength = 16; // 128 bits

	constructor() {
		this.keyPath = path.join(app.getPath("userData"), ".encryption-key");
		this.ensureKeyExists();
	}

	/**
	 * Ensure encryption key exists, create if it doesn't
	 */
	private ensureKeyExists(): void {
		if (!fs.existsSync(this.keyPath)) {
			// Generate a secure random key
			const key = crypto.randomBytes(this.keyLength);
			fs.writeFileSync(this.keyPath, key);
			console.log("New encryption key generated");
		}
	}

	/**
	 * Get the encryption key
	 */
	private getKey(): Buffer {
		return fs.readFileSync(this.keyPath);
	}

	/**
	 * Encrypt a string value
	 */
	encrypt(text: string): string {
		try {
			// Generate salt and IV
			const salt = crypto.randomBytes(this.saltLength);
			const iv = crypto.randomBytes(this.ivLength);

			// Create key derivation using PBKDF2
			const key = crypto.pbkdf2Sync(
				this.getKey(),
				salt,
				100000, // High iteration count for security
				this.keyLength,
				"sha512"
			);

			// Create cipher with proper type
			const cipher = crypto.createCipheriv(
				this.algorithm,
				key,
				iv
			) as crypto.CipherGCM;

			// Encrypt the text
			let encrypted = cipher.update(text, "utf8", "hex");
			encrypted += cipher.final("hex");

			// Get the auth tag
			const tag = cipher.getAuthTag();

			// Combine all components into a single string
			// Format: salt:iv:tag:encrypted
			const result = [
				salt.toString("hex"),
				iv.toString("hex"),
				tag.toString("hex"),
				encrypted,
			].join(":");

			return result;
		} catch (error) {
			console.error("Encryption error:", error);
			throw new Error("Failed to encrypt data");
		}
	}

	/**
	 * Decrypt an encrypted string value
	 */
	decrypt(encryptedData: string): string {
		try {
			// Split the encrypted data into components
			const [saltHex, ivHex, tagHex, encrypted] =
				encryptedData.split(":");

			// Convert hex strings back to buffers
			const salt = Buffer.from(saltHex, "hex");
			const iv = Buffer.from(ivHex, "hex");
			const tag = Buffer.from(tagHex, "hex");

			// Derive the key using the same parameters
			const key = crypto.pbkdf2Sync(
				this.getKey(),
				salt,
				100000,
				this.keyLength,
				"sha512"
			);

			// Create decipher with proper type
			const decipher = crypto.createDecipheriv(
				this.algorithm,
				key,
				iv
			) as crypto.DecipherGCM;
			decipher.setAuthTag(tag);

			// Decrypt the data
			let decrypted = decipher.update(encrypted, "hex", "utf8");
			decrypted += decipher.final("utf8");

			return decrypted;
		} catch (error) {
			console.error("Decryption error:", error);
			throw new Error("Failed to decrypt data");
		}
	}
}

// Export a singleton instance
export const encryptionService = new EncryptionService();
