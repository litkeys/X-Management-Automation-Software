/**
 * Interface for renderer API exposed by preload script
 */
interface IElectronAPI {
	// App version information
	node: () => string;
	chrome: () => string;
	electron: () => string;

	// Browser control
	browser: {
		initialize: () => Promise<boolean>;
		navigateTo: (url: string) => Promise<boolean>;
		navigateToXLogin: () => Promise<boolean>;
		isLoggedInToX: (skipNavigation?: boolean) => Promise<boolean>;
		isAtVerificationOrHome: () => Promise<boolean>;
		saveSession: () => Promise<boolean>;
	};
}

interface Window {
	electronAPI: IElectronAPI;
}
