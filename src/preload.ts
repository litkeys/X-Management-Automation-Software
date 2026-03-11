const { contextBridge, ipcRenderer } = require("electron");

// Add debug logging function that appears in renderer console
const debug = (message: string, ...args: any[]) => {
	const timestamp = new Date().toISOString();
	console.log(`[DEBUG ${timestamp}] ${message}`, ...args);
};

// Detect if we're running in a packaged app
// const isPackaged = !process.env.NODE_ENV || process.env.NODE_ENV === 'production';
// debug(`Running in ${isPackaged ? 'packaged' : 'development'} mode`);

// Environment information
const env: Record<string, any> = {
	platform: process.platform,
	arch: process.arch,
	versions: {
		node: process.versions.node,
		chrome: process.versions.chrome,
		electron: process.versions.electron
	}
};

// Add resourcesPath if it exists in process
if ('resourcesPath' in process) {
	env.resourcesPath = (process as any).resourcesPath;
}

// IPC API that matches the IElectronAPI interface
const electronAPI = {
	node: {
		versions: async () => {
			return process.versions;
		},
	},
	chrome: {
		versions: async () => {
			return process.versions.chrome;
		},
	},
	electron: {
		versions: async () => {
			return process.versions.electron;
		},
	},
	browser: {
		initialize: (config?: { secretKey?: string }) => {
			return ipcRenderer.invoke("browser:initialize", config)
				.then((result: any) => {
					return result;
				})
				.catch((error: Error) => {
					console.error("Browser initialize error:", error);
					throw error;
				});
		},
		navigateTo: (url: string) => {
			return ipcRenderer.invoke("browser:navigateTo", url);
		},
		navigateToXLogin: () => {
			return ipcRenderer.invoke("browser:navigateToXLogin");
		},
		isLoggedInToX: (skipNavigation: boolean = false) => {
			return ipcRenderer.invoke("browser:isLoggedInToX", skipNavigation);
		},
		isAtVerificationOrHome: () => {
			return ipcRenderer.invoke("browser:isAtVerificationOrHome");
		},
		getCurrentLoginStep: () => {
			return ipcRenderer.invoke("browser:getCurrentLoginStep");
		},
		saveSession: () => {
			return ipcRenderer.invoke("browser:saveSession");
		},
		getSessionInfo: () => {
			return ipcRenderer.invoke("browser:getSessionInfo");
		},
		clearSession: () => {
			return ipcRenderer.invoke("browser:clearSession");
		},
		closeBrowser: () => {
			return ipcRenderer.invoke("browser:closeBrowser");
		},
		isBrowserOpen: () => {
			return ipcRenderer.invoke("browser:isBrowserOpen");
		},
		onBrowserClosed: (callback: () => void) => {
			const wrappedCallback = () => {
				callback();
			};
			ipcRenderer.on("browser-closed", wrappedCallback);
		},
		onPersonaPromptGenerated: (callback: (personaPrompt: string) => void) => {
			const wrappedCallback = (_: any, personaPrompt: string) => {
				callback(personaPrompt);
			};
			ipcRenderer.on("persona-prompt-generated", wrappedCallback);
		},
		setAutoLoginMode: (enabled: boolean) => {
			return ipcRenderer.invoke("browser:setAutoLoginMode", enabled);
		},
		setDmWorkflowMode: (enabled: boolean) => {
			return ipcRenderer.invoke("browser:setDmWorkflowMode", enabled);
		},
		setGiveawayWorkflowMode: (enabled: boolean) => {
			return ipcRenderer.invoke("browser:setGiveawayWorkflowMode", enabled);
		},
		setPersonaWorkflowMode: (enabled: boolean, settings?: { profileLink?: string; postsCount?: number }) => {
			return ipcRenderer.invoke("browser:setPersonaWorkflowMode", enabled, settings);
		},
	},
	settings: {
		saveKeywords: (keywords: string) => {
			return ipcRenderer.invoke("settings:saveKeywords", keywords);
		},
		getKeywords: () => {
			return ipcRenderer.invoke("settings:getKeywords");
		},
		saveEngagementCount: (count: number) => {
			return ipcRenderer.invoke("settings:saveEngagementCount", count);
		},
		getEngagementCount: () => {
			return ipcRenderer.invoke("settings:getEngagementCount");
		},
		saveFeedSource: (source: string) => {
			return ipcRenderer.invoke("settings:saveFeedSource", source);
		},
		getFeedSource: () => {
			return ipcRenderer.invoke("settings:getFeedSource");
		},
		saveLoginDetails: (details: {
			email: string;
			username: string;
			password: string | null;
		}) => {
			return ipcRenderer.invoke("settings:saveLoginDetails", details);
		},
		getLoginDetails: () => {
			return ipcRenderer.invoke("settings:getLoginDetails");
		},
		saveAutoLoginMode: (enabled: boolean) => {
			return ipcRenderer.invoke("settings:saveAutoLoginMode", enabled);
		},
		getAutoLoginMode: () => {
			return ipcRenderer.invoke("settings:getAutoLoginMode");
		},
		getSecretKey: () => {
			// Retrieve secret key from localStorage
			try {
				const key = localStorage.getItem('x_secret_key');
				return key;
			} catch (error) {
				console.error("Error retrieving secret key:", error);
				return null;
			}
		},
		// DM settings methods
		saveDmKeywords: (keywords: string) => {
			return ipcRenderer.invoke("settings:saveDmKeywords", keywords);
		},
		getDmKeywords: () => {
			return ipcRenderer.invoke("settings:getDmKeywords");
		},
		saveDmCount: (count: number) => {
			return ipcRenderer.invoke("settings:saveDmCount", count);
		},
		getDmCount: () => {
			return ipcRenderer.invoke("settings:getDmCount");
		},
		saveDmMessage: (message: string) => {
			return ipcRenderer.invoke("settings:saveDmMessage", message);
		},
		getDmMessage: () => {
			return ipcRenderer.invoke("settings:getDmMessage");
		},
		// Giveaway settings methods
		saveGiveawayPostUrl: (url: string) => {
			return ipcRenderer.invoke("settings:saveGiveawayPostUrl", url);
		},
		getGiveawayPostUrl: () => {
			return ipcRenderer.invoke("settings:getGiveawayPostUrl");
		},
		saveGiveawayReplyTemplate: (template: string) => {
			return ipcRenderer.invoke("settings:saveGiveawayReplyTemplate", template);
		},
		getGiveawayReplyTemplate: () => {
			return ipcRenderer.invoke("settings:getGiveawayReplyTemplate");
		},
		saveGiveawayFollowUpMessage: (message: string) => {
			return ipcRenderer.invoke("settings:saveGiveawayFollowUpMessage", message);
		},
		getGiveawayFollowUpMessage: () => {
			return ipcRenderer.invoke("settings:getGiveawayFollowUpMessage");
		},
		saveGiveawayTargetCount: (count: number) => {
			return ipcRenderer.invoke("settings:saveGiveawayTargetCount", count);
		},
		getGiveawayTargetCount: () => {
			return ipcRenderer.invoke("settings:getGiveawayTargetCount");
		},
	},
	posts: {
		getProcessed: () => {
			return ipcRenderer.invoke("posts:getProcessed");
		},
		clearProcessed: () => {
			return ipcRenderer.invoke("posts:clearProcessed");
		},
		getDmedUsers: () => {
			return ipcRenderer.invoke("posts:getDmedUsers");
		},
		clearDmedUsers: () => {
			return ipcRenderer.invoke("posts:clearDmedUsers");
		},
	},
};

// Expose the API to the renderer process
contextBridge.exposeInMainWorld("electronAPI", electronAPI);

// Expose SUPABASE_URL and SUPABASE_ANON_KEY to renderer
contextBridge.exposeInMainWorld("env", {
	SUPABASE_URL: "https://jliatlqovqdgqpolasdj.supabase.co",
	SUPABASE_ANON_KEY: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImpsaWF0bHFvdnFkZ3Fwb2xhc2RqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NDUxODgzMDUsImV4cCI6MjA2MDc2NDMwNX0.6VrcB1mFVzQNxPQrwtADu_X5VMYdcb55zFnD-WeM0NE",
});

// Verify IPC handlers are registered
ipcRenderer.invoke("browser:isBrowserOpen").then(
	(result: boolean) => {},
	(error: Error) => { console.error("IPC connection test failed:", error); }
);

// Log that preload script has completed
console.log("Preload script executed - API exposed as window.electronAPI");
