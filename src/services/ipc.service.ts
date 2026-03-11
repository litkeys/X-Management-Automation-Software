import { ipcMain, app } from "electron";
import { browserService } from "./browser.service";
import { settingsService } from "./settings.service";
import path from "path";
import fs from "fs";

/**
 * Service for handling IPC (Inter-Process Communication) between main and renderer processes
 */
export class IpcService {
	private registered = false;

	/**
	 * Register all IPC handlers
	 */
	register(): void {
		if (this.registered) {
			console.log("IPC handlers already registered");
			return;
		}

		// Browser navigation handlers
		ipcMain.handle("browser:initialize", this.handleBrowserInitialize);
		ipcMain.handle("browser:navigateTo", this.handleBrowserNavigateTo);
		ipcMain.handle(
			"browser:navigateToXLogin",
			this.handleBrowserNavigateToXLogin
		);
		ipcMain.handle(
			"browser:isLoggedInToX",
			this.handleBrowserIsLoggedInToX
		);
		ipcMain.handle(
			"browser:isAtVerificationOrHome",
			this.handleBrowserIsAtVerificationOrHome
		);
		ipcMain.handle(
			"browser:getCurrentLoginStep",
			this.handleBrowserGetCurrentLoginStep
		);
		ipcMain.handle("browser:saveSession", this.handleBrowserSaveSession);
		ipcMain.handle("browser:closeBrowser", this.handleCloseBrowser);
		ipcMain.handle(
			"browser:isBrowserOpen",
			this.handleBrowserIsBrowserOpen
		);
		ipcMain.handle("browser:setAutoLoginMode", this.handleSetAutoLoginMode);
		ipcMain.handle("browser:setDmWorkflowMode", this.handleSetDmWorkflowMode);
		ipcMain.handle("browser:setGiveawayWorkflowMode", this.handleSetGiveawayWorkflowMode);
		ipcMain.handle("browser:setPersonaWorkflowMode", this.handleSetPersonaWorkflowMode);

		// Session management handlers
		ipcMain.handle("browser:getSessionInfo", this.handleGetSessionInfo);
		ipcMain.handle("browser:clearSession", this.handleClearSession);

		// Settings handlers
		ipcMain.handle("settings:saveKeywords", this.handleSaveKeywords);
		ipcMain.handle("settings:getKeywords", this.handleGetKeywords);
		ipcMain.handle(
			"settings:saveEngagementCount",
			this.handleSaveEngagementCount
		);
		ipcMain.handle(
			"settings:getEngagementCount",
			this.handleGetEngagementCount
		);
		ipcMain.handle(
			"settings:saveFeedSource",
			this.handleSaveFeedSource
		);
		ipcMain.handle(
			"settings:getFeedSource",
			this.handleGetFeedSource
		);
		ipcMain.handle(
			"settings:saveLoginDetails",
			this.handleSaveLoginDetails
		);
		ipcMain.handle("settings:getLoginDetails", this.handleGetLoginDetails);
		ipcMain.handle(
			"settings:saveAutoLoginMode",
			this.handleSaveAutoLoginMode
		);
		ipcMain.handle(
			"settings:getAutoLoginMode",
			this.handleGetAutoLoginMode
		);

		// DM settings handlers
		ipcMain.handle("settings:saveDmKeywords", this.handleSaveDmKeywords);
		ipcMain.handle("settings:getDmKeywords", this.handleGetDmKeywords);
		ipcMain.handle("settings:saveDmCount", this.handleSaveDmCount);
		ipcMain.handle("settings:getDmCount", this.handleGetDmCount);
		ipcMain.handle("settings:saveDmMessage", this.handleSaveDmMessage);
		ipcMain.handle("settings:getDmMessage", this.handleGetDmMessage);

		// Giveaway settings handlers
		ipcMain.handle("settings:saveGiveawayPostUrl", this.handleSaveGiveawayPostUrl);
		ipcMain.handle("settings:getGiveawayPostUrl", this.handleGetGiveawayPostUrl);
		ipcMain.handle("settings:saveGiveawayReplyTemplate", this.handleSaveGiveawayReplyTemplate);
		ipcMain.handle("settings:getGiveawayReplyTemplate", this.handleGetGiveawayReplyTemplate);
		ipcMain.handle("settings:saveGiveawayFollowUpMessage", this.handleSaveGiveawayFollowUpMessage);
		ipcMain.handle("settings:getGiveawayFollowUpMessage", this.handleGetGiveawayFollowUpMessage);
		ipcMain.handle("settings:saveGiveawayTargetCount", this.handleSaveGiveawayTargetCount);
		ipcMain.handle("settings:getGiveawayTargetCount", this.handleGetGiveawayTargetCount);

		// Processed posts handlers
		ipcMain.handle(
			"posts:getProcessed",
			this.handleGetProcessedPosts
		);
		ipcMain.handle(
			"posts:clearProcessed",
			this.handleClearProcessedPosts
		);

		// DMed users handlers
		ipcMain.handle(
			"posts:getDmedUsers",
			this.handleGetDmedUsers
		);
		ipcMain.handle(
			"posts:clearDmedUsers",
			this.handleClearDmedUsers
		);

		this.registered = true;
		console.log("All IPC handlers registered");
	}

	/**
	 * Unregister all IPC handlers
	 */
	unregister(): void {
		// Browser handlers
		ipcMain.removeHandler("browser:initialize");
		ipcMain.removeHandler("browser:navigateTo");
		ipcMain.removeHandler("browser:navigateToXLogin");
		ipcMain.removeHandler("browser:isLoggedInToX");
		ipcMain.removeHandler("browser:isAtVerificationOrHome");
		ipcMain.removeHandler("browser:getCurrentLoginStep");
		ipcMain.removeHandler("browser:saveSession");
		ipcMain.removeHandler("browser:getSessionInfo");
		ipcMain.removeHandler("browser:clearSession");
		ipcMain.removeHandler("browser:closeBrowser");
		ipcMain.removeHandler("browser:isBrowserOpen");
		ipcMain.removeHandler("browser:setAutoLoginMode");
		ipcMain.removeHandler("browser:setDmWorkflowMode");
		ipcMain.removeHandler("browser:setPersonaWorkflowMode");

		// Remove settings handlers
		ipcMain.removeHandler("settings:saveKeywords");
		ipcMain.removeHandler("settings:getKeywords");
		ipcMain.removeHandler("settings:saveEngagementCount");
		ipcMain.removeHandler("settings:getEngagementCount");
		ipcMain.removeHandler("settings:saveFeedSource");
		ipcMain.removeHandler("settings:getFeedSource");
		ipcMain.removeHandler("settings:saveLoginDetails");
		ipcMain.removeHandler("settings:getLoginDetails");
		ipcMain.removeHandler("settings:saveAutoLoginMode");
		ipcMain.removeHandler("settings:getAutoLoginMode");

		// Remove DM settings handlers
		ipcMain.removeHandler("settings:saveDmKeywords");
		ipcMain.removeHandler("settings:getDmKeywords");
		ipcMain.removeHandler("settings:saveDmCount");
		ipcMain.removeHandler("settings:getDmCount");
		ipcMain.removeHandler("settings:saveDmMessage");
		ipcMain.removeHandler("settings:getDmMessage");

		// Remove processed posts handlers
		ipcMain.removeHandler("posts:getProcessed");
		ipcMain.removeHandler("posts:clearProcessed");

		// Remove DMed users handlers
		ipcMain.removeHandler("posts:getDmedUsers");
		ipcMain.removeHandler("posts:clearDmedUsers");

		this.registered = false;
		console.log("All IPC handlers unregistered");
	}

	/**
	 * Handle browser initialization request
	 */
	private handleBrowserInitialize = async (
		_: any,
		config?: { secretKey?: string }
	): Promise<boolean> => {
		try {
			// Skip session verification on initial load to avoid navigation errors
			await browserService.initialize(true, config);
			return true;
		} catch (error) {
			console.error("Error in handleBrowserInitialize:", error);
			return false;
		}
	};

	/**
	 * Handle navigation request
	 */
	private handleBrowserNavigateTo = async (
		_: any,
		url: string
	): Promise<boolean> => {
		try {
			await browserService.navigateTo(url);
			return true;
		} catch (error) {
			console.error("Error in handleBrowserNavigateTo:", error);
			return false;
		}
	};

	/**
	 * Handle X login navigation request
	 */
	private handleBrowserNavigateToXLogin = async (): Promise<boolean> => {
		try {
			await browserService.navigateToXLogin();
			return true;
		} catch (error) {
			console.error("Error in handleBrowserNavigateToXLogin:", error);
			return false;
		}
	};

	/**
	 * Handle login status check request
	 */
	private handleBrowserIsLoggedInToX = async (
		_: any,
		skipNavigation: boolean = false
	): Promise<boolean> => {
		try {
			return await browserService.isLoggedInToX(skipNavigation);
		} catch (error) {
			console.error("Error in handleBrowserIsLoggedInToX:", error);
			return false;
		}
	};

	/**
	 * Handle session save request
	 */
	private handleBrowserSaveSession = async (): Promise<boolean> => {
		try {
			return await browserService.saveSession();
		} catch (error) {
			console.error("Error in handleBrowserSaveSession:", error);
			return false;
		}
	};

	/**
	 * Handle get session info request
	 */
	private handleGetSessionInfo = async (): Promise<{
		hasSession: boolean;
		lastSaved: Date | null;
		errorMessage: string | null;
	}> => {
		return browserService.getSessionInfo();
	};

	/**
	 * Handle clear session request
	 */
	private handleClearSession = async (): Promise<boolean> => {
		try {
			return browserService.clearSavedSession();
		} catch (error) {
			console.error("Error in handleClearSession:", error);
			return false;
		}
	};

	/**
	 * Handle close browser request
	 */
	private handleCloseBrowser = async (): Promise<boolean> => {
		try {
			return browserService.closeBrowser();
		} catch (error) {
			console.error("Error in handleCloseBrowser:", error);
			return false;
		}
	};

	/**
	 * Handle is browser open request
	 */
	private handleBrowserIsBrowserOpen = async (): Promise<boolean> => {
		try {
			return await browserService.isBrowserOpen();
		} catch (error) {
			console.error("Error in handleBrowserIsBrowserOpen:", error);
			return false;
		}
	};

	/**
	 * Handle setting auto login mode
	 */
	private handleSetAutoLoginMode = async (
		_: any,
		enabled: boolean
	): Promise<void> => {
		try {
			browserService.setAutoLoginMode(enabled);
		} catch (error) {
			console.error("Error in handleSetAutoLoginMode:", error);
		}
	};

	/**
	 * Handle setting DM workflow mode
	 */
	private handleSetDmWorkflowMode = async (
		_: any,
		enabled: boolean
	): Promise<void> => {
		try {
			console.log(`Setting DM workflow mode: ${enabled ? "enabled" : "disabled"}`);
			browserService.setDmWorkflowMode(enabled);
		} catch (error) {
			console.error("Error in handleSetDmWorkflowMode:", error);
		}
	};

	/**
	 * Handle setting Giveaway workflow mode
	 */
	private handleSetGiveawayWorkflowMode = async (
		_: any,
		enabled: boolean
	): Promise<void> => {
		try {
			console.log(`Setting Giveaway workflow mode: ${enabled ? "enabled" : "disabled"}`);
			browserService.setGiveawayWorkflowMode(enabled);
		} catch (error) {
			console.error("Error in handleSetGiveawayWorkflowMode:", error);
		}
	};

	/**
	 * Handle setting Persona workflow mode
	 */
	private handleSetPersonaWorkflowMode = async (
		_: any,
		enabled: boolean,
		settings?: { profileLink?: string; postsCount?: number }
	): Promise<void> => {
		try {
			console.log(`Setting Persona workflow mode: ${enabled ? "enabled" : "disabled"}`);
			browserService.setPersonaWorkflowMode(enabled, settings);
		} catch (error) {
			console.error("Error in handleSetPersonaWorkflowMode:", error);
		}
	};

	/**
	 * Handle save keywords request
	 */
	private handleSaveKeywords = async (
		_: any,
		keywords: string
	): Promise<boolean> => {
		try {
			return settingsService.saveKeywords(keywords);
		} catch (error) {
			console.error("Error in handleSaveKeywords:", error);
			return false;
		}
	};

	/**
	 * Handle get keywords request
	 */
	private handleGetKeywords = async (): Promise<string> => {
		try {
			return settingsService.getKeywords();
		} catch (error) {
			console.error("Error in handleGetKeywords:", error);
			return "";
		}
	};

	/**
	 * Handle save engagement count request
	 */
	private handleSaveEngagementCount = async (
		_: any,
		count: number
	): Promise<boolean> => {
		try {
			return settingsService.saveEngagementCount(count);
		} catch (error) {
			console.error("Error in handleSaveEngagementCount:", error);
			return false;
		}
	};

	/**
	 * Handle get engagement count request
	 */
	private handleGetEngagementCount = async (): Promise<number> => {
		try {
			return settingsService.getEngagementCount();
		} catch (error) {
			console.error("Error in handleGetEngagementCount:", error);
			return 100; // Default value
		}
	};

	/**
	 * Handle check for verification page or past login screen
	 */
	private handleBrowserIsAtVerificationOrHome =
		async (): Promise<boolean> => {
			try {
				return await browserService.isAtVerificationOrHome();
			} catch (error) {
				console.error(
					"Error in handleBrowserIsAtVerificationOrHome:",
					error
				);
				return false;
			}
		};

	/**
	 * Handle current login step detection request
	 */
	private handleBrowserGetCurrentLoginStep = async (): Promise<number> => {
		try {
			return await browserService.getCurrentLoginStep();
		} catch (error) {
			console.error("Error in handleBrowserGetCurrentLoginStep:", error);
			return 1; // Default to browser launched on error
		}
	};

	/**
	 * Handle save login details request
	 */
	private handleSaveLoginDetails = async (
		_: any,
		{
			email,
			username,
			password,
		}: { email: string; username: string; password: string | null }
	): Promise<boolean> => {
		try {
			return settingsService.saveLoginDetails(email, username, password);
		} catch (error) {
			console.error("Error in handleSaveLoginDetails:", error);
			return false;
		}
	};

	/**
	 * Handle get login details request
	 */
	private handleGetLoginDetails = async (): Promise<{
		email: string;
		username: string;
		password: string | null;
	}> => {
		try {
			return settingsService.getLoginDetails();
		} catch (error) {
			console.error("Error in handleGetLoginDetails:", error);
			return { email: "", username: "", password: null };
		}
	};

	/**
	 * Handle saving auto login mode preference
	 */
	private handleSaveAutoLoginMode = async (
		_: Electron.IpcMainInvokeEvent,
		enabled: boolean
	): Promise<boolean> => {
		return settingsService.saveAutoLoginMode(enabled);
	};

	/**
	 * Handle getting auto login mode preference
	 */
	private handleGetAutoLoginMode = async (
		_: Electron.IpcMainInvokeEvent
	): Promise<boolean> => {
		return settingsService.getAutoLoginMode();
	};

	/**
	 * Handle get processed posts request
	 */
	private handleGetProcessedPosts = async (): Promise<Array<{ url: string; date: string }>> => {
		try {
			const userDataPath = app.getPath("userData");
			const postsPath = path.join(userDataPath, "playwright-data", "processed-posts.json");
			
			if (!fs.existsSync(postsPath)) {
				return [];
			}
			
			const data = await fs.promises.readFile(postsPath, 'utf-8');
			const posts = JSON.parse(data);
			return posts;
		} catch (error) {
			console.error("Error in handleGetProcessedPosts:", error);
			return [];
		}
	};

	/**
	 * Handle clear processed posts request
	 */
	private handleClearProcessedPosts = async (): Promise<void> => {
		try {
			const userDataPath = app.getPath("userData");
			const postsPath = path.join(userDataPath, "playwright-data", "processed-posts.json");
			
			if (fs.existsSync(postsPath)) {
				await fs.promises.writeFile(postsPath, JSON.stringify([]), 'utf-8');
			}
		} catch (error) {
			console.error("Error in handleClearProcessedPosts:", error);
			throw error;
		}
	};

	/**
	 * Handle get DMed users request
	 */
	private handleGetDmedUsers = async (): Promise<Array<{ url: string; date: string }>> => {
		try {
			const userDataPath = app.getPath("userData");
			const dmedUsersPath = path.join(userDataPath, "playwright-data", "dmed-users.json");
			
			if (!fs.existsSync(dmedUsersPath)) {
				return [];
			}
			
			const data = await fs.promises.readFile(dmedUsersPath, 'utf-8');
			const users = JSON.parse(data);
			return users;
		} catch (error) {
			console.error("Error in handleGetDmedUsers:", error);
			return [];
		}
	};

	/**
	 * Handle clear DMed users request
	 */
	private handleClearDmedUsers = async (): Promise<void> => {
		try {
			const userDataPath = app.getPath("userData");
			const dmedUsersPath = path.join(userDataPath, "playwright-data", "dmed-users.json");
			
			if (fs.existsSync(dmedUsersPath)) {
				await fs.promises.writeFile(dmedUsersPath, JSON.stringify([]), 'utf-8');
			}
		} catch (error) {
			console.error("Error in handleClearDmedUsers:", error);
			throw error;
		}
	};

	/**
	 * Handle save feed source request
	 */
	private handleSaveFeedSource = async (
		_: any,
		source: string
	): Promise<boolean> => {
		try {
			console.log(`Saving feed source: ${source}`);
			await settingsService.saveFeedSource(source);
			return true;
		} catch (error) {
			console.error("Error in handleSaveFeedSource:", error);
			return false;
		}
	};

	/**
	 * Handle get feed source request
	 */
	private handleGetFeedSource = async (): Promise<string> => {
		try {
			const source = await settingsService.getFeedSource();
			console.log(`Retrieved feed source: ${source}`);
			return source;
		} catch (error) {
			console.error("Error in handleGetFeedSource:", error);
			return "home"; // Default to home feed if there's an error
		}
	};

	/**
	 * Handle save DM keywords request
	 */
	private handleSaveDmKeywords = async (
		_: any,
		keywords: string
	): Promise<boolean> => {
		try {
			console.log("Saving DM keywords:", keywords);
			return settingsService.saveDmKeywords(keywords);
		} catch (error) {
			console.error("Error in handleSaveDmKeywords:", error);
			return false;
		}
	};

	/**
	 * Handle get DM keywords request
	 */
	private handleGetDmKeywords = async (): Promise<string> => {
		try {
			return settingsService.getDmKeywords();
		} catch (error) {
			console.error("Error in handleGetDmKeywords:", error);
			return "";
		}
	};

	/**
	 * Handle save DM count request
	 */
	private handleSaveDmCount = async (
		_: any,
		count: number
	): Promise<boolean> => {
		try {
			console.log("Saving DM count:", count);
			return settingsService.saveDmCount(count);
		} catch (error) {
			console.error("Error in handleSaveDmCount:", error);
			return false;
		}
	};

	/**
	 * Handle get DM count request
	 */
	private handleGetDmCount = async (): Promise<number> => {
		try {
			return settingsService.getDmCount();
		} catch (error) {
			console.error("Error in handleGetDmCount:", error);
			return 20; // Default value
		}
	};

	/**
	 * Handle save DM message template request
	 */
	private handleSaveDmMessage = async (
		_: any,
		message: string
	): Promise<boolean> => {
		try {
			console.log("Saving DM message template");
			return settingsService.saveDmMessage(message);
		} catch (error) {
			console.error("Error in handleSaveDmMessage:", error);
			return false;
		}
	};

	/**
	 * Handle get DM message template request
	 */
	private handleGetDmMessage = async (): Promise<string> => {
		try {
			return settingsService.getDmMessage();
		} catch (error) {
			console.error("Error in handleGetDmMessage:", error);
			return "";
		}
	};

	/**
	 * Handle save giveaway post URL request
	 */
	private handleSaveGiveawayPostUrl = async (
		_: any,
		url: string
	): Promise<boolean> => {
		try {
			console.log("Saving giveaway post URL:", url);
			return settingsService.saveGiveawayPostUrl(url);
		} catch (error) {
			console.error("Error in handleSaveGiveawayPostUrl:", error);
			return false;
		}
	};

	/**
	 * Handle get giveaway post URL request
	 */
	private handleGetGiveawayPostUrl = async (): Promise<string> => {
		try {
			return settingsService.getGiveawayPostUrl();
		} catch (error) {
			console.error("Error in handleGetGiveawayPostUrl:", error);
			return "";
		}
	};

	/**
	 * Handle save giveaway reply template request
	 */
	private handleSaveGiveawayReplyTemplate = async (
		_: any,
		template: string
	): Promise<boolean> => {
		try {
			console.log("Saving giveaway reply template:", template);
			return settingsService.saveGiveawayReplyTemplate(template);
		} catch (error) {
			console.error("Error in handleSaveGiveawayReplyTemplate:", error);
			return false;
		}
	};

	/**
	 * Handle get giveaway reply template request
	 */
	private handleGetGiveawayReplyTemplate = async (): Promise<string> => {
		try {
			return settingsService.getGiveawayReplyTemplate();
		} catch (error) {
			console.error("Error in handleGetGiveawayReplyTemplate:", error);
			return "Great post! Thanks for sharing."; // Default value
		}
	};

	/**
	 * Handle save giveaway follow-up message request
	 */
	private handleSaveGiveawayFollowUpMessage = async (
		_: any,
		message: string
	): Promise<boolean> => {
		try {
			console.log("Saving giveaway follow-up message:", message);
			return settingsService.saveGiveawayFollowUpMessage(message);
		} catch (error) {
			console.error("Error in handleSaveGiveawayFollowUpMessage:", error);
			return false;
		}
	};

	/**
	 * Handle get giveaway follow-up message request
	 */
	private handleGetGiveawayFollowUpMessage = async (): Promise<string> => {
		try {
			return settingsService.getGiveawayFollowUpMessage();
		} catch (error) {
			console.error("Error in handleGetGiveawayFollowUpMessage:", error);
			return "Hello! I saw your comment and wanted to connect."; // Default value
		}
	};

	/**
	 * Handle save giveaway target count request
	 */
	private handleSaveGiveawayTargetCount = async (
		_: any,
		count: number
	): Promise<boolean> => {
		try {
			console.log("Saving giveaway target count:", count);
			return settingsService.saveGiveawayTargetCount(count);
		} catch (error) {
			console.error("Error in handleSaveGiveawayTargetCount:", error);
			return false;
		}
	};

	/**
	 * Handle get giveaway target count request
	 */
	private handleGetGiveawayTargetCount = async (): Promise<number> => {
		try {
			return settingsService.getGiveawayTargetCount();
		} catch (error) {
			console.error("Error in handleGetGiveawayTargetCount:", error);
			return 50; // Default value
		}
	};
}

// Export a singleton instance
export const ipcService = new IpcService();
