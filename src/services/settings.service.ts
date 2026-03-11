import { app } from "electron";
import * as fs from "fs";
import * as path from "path";
import { encryptionService } from "./encryption.service";

/**
 * Service for managing user settings and preferences
 */
export class SettingsService {
	private settingsPath: string;
	private settings: {
		keywords: string;
		engagementCount: number;
		feedSource: string;
		loginDetails: {
			email: string;
			username: string;
			encryptedPassword: string | null;
		};
		autoLoginMode?: boolean;
		// Add DM settings
		dmKeywords: string;
		dmCount: number;
		dmMessage: string;
		// Add Giveaway settings
		giveawayPostUrl: string;
		giveawayReplyTemplate: string;
		giveawayFollowUpMessage: string;
		giveawayTargetCount: number;
	};

	constructor() {
		this.settingsPath = path.join(
			app.getPath("userData"),
			"user-settings.json"
		);
		this.settings = {
			keywords: "",
			engagementCount: 100, // Default value
			feedSource: "home", // Default feed source
			loginDetails: {
				email: "",
				username: "",
				encryptedPassword: null,
			},
			// Default values for DM settings
			dmKeywords: "",
			dmCount: 20, // Default value
			dmMessage: "",
			// Default values for Giveaway settings
			giveawayPostUrl: "",
			giveawayReplyTemplate: "Great post! Thanks for sharing.",
			giveawayFollowUpMessage: "Hello! I saw your comment and wanted to connect.",
			giveawayTargetCount: 50, // Default value
		};
		this.loadSettings();
	}

	/**
	 * Load settings from disk
	 */
	private loadSettings(): void {
		try {
			if (fs.existsSync(this.settingsPath)) {
				const data = fs.readFileSync(this.settingsPath, "utf8");
				const savedSettings = JSON.parse(data);
				this.settings = {
					...this.settings, // Keep defaults for any missing properties
					...savedSettings, // Overwrite with saved values
				};
				console.log("Settings loaded from disk");
			} else {
				console.log("No settings file found, using defaults");
			}
		} catch (error) {
			console.error("Error loading settings:", error);
		}
	}

	/**
	 * Save settings to disk
	 */
	private saveSettings(): boolean {
		try {
			fs.writeFileSync(
				this.settingsPath,
				JSON.stringify(this.settings, null, 2)
			);
			console.log("Settings saved to disk");
			return true;
		} catch (error) {
			console.error("Error saving settings:", error);
			return false;
		}
	}

	/**
	 * Save keywords to settings
	 */
	saveKeywords(keywords: string): boolean {
		this.settings.keywords = keywords;
		return this.saveSettings();
	}

	/**
	 * Get saved keywords
	 */
	getKeywords(): string {
		return this.settings.keywords;
	}

	/**
	 * Save engagement count to settings
	 */
	saveEngagementCount(count: number): boolean {
		this.settings.engagementCount = count;
		return this.saveSettings();
	}

	/**
	 * Get saved engagement count
	 */
	getEngagementCount(): number {
		return this.settings.engagementCount;
	}

	/**
	 * Save feed source to settings
	 */
	saveFeedSource(source: string): boolean {
		this.settings.feedSource = source;
		return this.saveSettings();
	}

	/**
	 * Get saved feed source
	 */
	getFeedSource(): string {
		return this.settings.feedSource || "home";
	}

	/**
	 * Save login details to settings
	 */
	saveLoginDetails(
		email: string,
		username: string,
		password: string | null
	): boolean {
		try {
			this.settings.loginDetails.email = email;
			this.settings.loginDetails.username = username;

			// Encrypt password if provided
			if (password) {
				this.settings.loginDetails.encryptedPassword =
					encryptionService.encrypt(password);
			} else {
				this.settings.loginDetails.encryptedPassword = null;
			}

			return this.saveSettings();
		} catch (error) {
			console.error("Error saving login details:", error);
			return false;
		}
	}

	/**
	 * Get saved login details
	 */
	getLoginDetails(): {
		email: string;
		username: string;
		password: string | null;
	} {
		try {
			const { email, username, encryptedPassword } =
				this.settings.loginDetails;
			let password: string | null = null;

			// Decrypt password if it exists
			if (encryptedPassword) {
				try {
					password = encryptionService.decrypt(encryptedPassword);
				} catch (error) {
					console.error("Error decrypting password:", error);
				}
			}

			return { email, username, password };
		} catch (error) {
			console.error("Error getting login details:", error);
			return { email: "", username: "", password: null };
		}
	}

	/**
	 * Save auto login mode preference
	 */
	saveAutoLoginMode(enabled: boolean): boolean {
		try {
			this.settings.autoLoginMode = enabled;
			return this.saveSettings();
		} catch (error) {
			console.error("Error saving auto login mode:", error);
			return false;
		}
	}

	/**
	 * Get auto login mode preference
	 */
	getAutoLoginMode(): boolean {
		return this.settings.autoLoginMode ?? false;
	}

	/**
	 * Save DM keywords to settings
	 */
	saveDmKeywords(keywords: string): boolean {
		try {
			this.settings.dmKeywords = keywords;
			return this.saveSettings();
		} catch (error) {
			console.error("Error saving DM keywords:", error);
			return false;
		}
	}

	/**
	 * Get saved DM keywords
	 */
	getDmKeywords(): string {
		return this.settings.dmKeywords || "";
	}

	/**
	 * Save DM count to settings
	 */
	saveDmCount(count: number): boolean {
		try {
			this.settings.dmCount = count;
			return this.saveSettings();
		} catch (error) {
			console.error("Error saving DM count:", error);
			return false;
		}
	}

	/**
	 * Get saved DM count
	 */
	getDmCount(): number {
		return this.settings.dmCount || 20;
	}

	/**
	 * Save DM message template to settings
	 */
	saveDmMessage(message: string): boolean {
		try {
			this.settings.dmMessage = message;
			return this.saveSettings();
		} catch (error) {
			console.error("Error saving DM message template:", error);
			return false;
		}
	}

	/**
	 * Get saved DM message template
	 */
	getDmMessage(): string {
		return this.settings.dmMessage || "";
	}

	/**
	 * Save giveaway post URL to settings
	 */
	saveGiveawayPostUrl(url: string): boolean {
		try {
			this.settings.giveawayPostUrl = url;
			return this.saveSettings();
		} catch (error) {
			console.error("Error saving giveaway post URL:", error);
			return false;
		}
	}

	/**
	 * Get saved giveaway post URL
	 */
	getGiveawayPostUrl(): string {
		return this.settings.giveawayPostUrl || "";
	}

	/**
	 * Save giveaway reply template to settings
	 */
	saveGiveawayReplyTemplate(template: string): boolean {
		try {
			this.settings.giveawayReplyTemplate = template;
			return this.saveSettings();
		} catch (error) {
			console.error("Error saving giveaway reply template:", error);
			return false;
		}
	}

	/**
	 * Get saved giveaway reply template
	 */
	getGiveawayReplyTemplate(): string {
		return this.settings.giveawayReplyTemplate || "Great post! Thanks for sharing.";
	}

	/**
	 * Save giveaway follow-up message to settings
	 */
	saveGiveawayFollowUpMessage(message: string): boolean {
		try {
			this.settings.giveawayFollowUpMessage = message;
			return this.saveSettings();
		} catch (error) {
			console.error("Error saving giveaway follow-up message:", error);
			return false;
		}
	}

	/**
	 * Get saved giveaway follow-up message
	 */
	getGiveawayFollowUpMessage(): string {
		return this.settings.giveawayFollowUpMessage || "Hello! I saw your comment and wanted to connect.";
	}

	/**
	 * Save giveaway target count to settings
	 */
	saveGiveawayTargetCount(count: number): boolean {
		try {
			this.settings.giveawayTargetCount = count;
			return this.saveSettings();
		} catch (error) {
			console.error("Error saving giveaway target count:", error);
			return false;
		}
	}

	/**
	 * Get saved giveaway target count
	 */
	getGiveawayTargetCount(): number {
		return this.settings.giveawayTargetCount || 50;
	}
}

// Export a singleton instance
export const settingsService = new SettingsService();
