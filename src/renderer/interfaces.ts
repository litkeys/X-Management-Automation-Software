export interface IElectronAPI {
	node: {
		versions: () => Promise<NodeJS.ProcessVersions>;
	};
	chrome: {
		versions: () => Promise<string>;
	};
	electron: {
		versions: () => Promise<string>;
	};
	browser: {
		initialize?: (config?: { secretKey?: string }) => Promise<boolean>;
		navigateTo?: (url: string) => Promise<boolean>;
		navigateToXLogin?: () => Promise<boolean>;
		isLoggedInToX: (skipNavigation?: boolean) => Promise<boolean>;
		isAtVerificationOrHome?: () => Promise<boolean>;
		getCurrentLoginStep?: () => Promise<number>;
		saveSession: () => Promise<boolean>;
		getSessionInfo: () => Promise<{
			hasSession: boolean;
			lastSaved: Date | null;
			errorMessage: string | null;
		}>;
		clearSession: () => Promise<boolean>;
		closeBrowser: () => Promise<boolean>;
		isBrowserOpen: () => Promise<boolean>;
		onBrowserClosed?: (callback: () => void) => void;
		onPersonaPromptGenerated?: (callback: (personaPrompt: string) => void) => void;
		setAutoLoginMode?: (enabled: boolean) => Promise<void>;
		setDmWorkflowMode?: (enabled: boolean) => Promise<void>;
		setGiveawayWorkflowMode?: (enabled: boolean) => Promise<void>;
		setPersonaWorkflowMode?: (enabled: boolean, settings?: { profileLink?: string; postsCount?: number }) => Promise<void>;
	};
	settings?: {
		saveKeywords: (keywords: string) => Promise<boolean>;
		getKeywords: () => Promise<string>;
		saveEngagementCount: (count: number) => Promise<boolean>;
		getEngagementCount: () => Promise<number>;
		saveFeedSource: (source: string) => Promise<boolean>;
		getFeedSource: () => Promise<string>;
		saveLoginDetails: (details: {
			email: string;
			username: string;
			password: string | null;
		}) => Promise<boolean>;
		getLoginDetails: () => Promise<{
			email: string;
			username: string;
			password: string | null;
		}>;
		saveAutoLoginMode: (enabled: boolean) => Promise<boolean>;
		getAutoLoginMode: () => Promise<boolean>;
		getSecretKey: () => string | null;
		// DM settings methods
		saveDmKeywords: (keywords: string) => Promise<boolean>;
		getDmKeywords: () => Promise<string>;
		saveDmCount: (count: number) => Promise<boolean>;
		getDmCount: () => Promise<number>;
		saveDmMessage: (message: string) => Promise<boolean>;
		getDmMessage: () => Promise<string>;
		// Giveaway settings methods
		saveGiveawayPostUrl: (url: string) => Promise<boolean>;
		getGiveawayPostUrl: () => Promise<string>;
		saveGiveawayReplyTemplate: (template: string) => Promise<boolean>;
		getGiveawayReplyTemplate: () => Promise<string>;
		saveGiveawayFollowUpMessage: (message: string) => Promise<boolean>;
		getGiveawayFollowUpMessage: () => Promise<string>;
		saveGiveawayTargetCount: (count: number) => Promise<boolean>;
		getGiveawayTargetCount: () => Promise<number>;
	};
	posts?: {
		getProcessed: () => Promise<Array<{url: string; date: string}>>;
		clearProcessed: () => Promise<void>;
		getDmedUsers: () => Promise<Array<{url: string; date: string}>>;
		clearDmedUsers: () => Promise<void>;
	};
}

export interface KeywordSettings {
	keywords: string;
	engagementCount: number;
	feedSource: string;
}

declare global {
	interface Window {
		electronAPI: IElectronAPI;
	}
}
