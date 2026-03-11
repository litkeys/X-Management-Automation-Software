import { app, BrowserWindow, session, ipcMain } from "electron";
import * as path from "path";
import * as fs from "fs";
import { ipcService } from "./services/ipc.service";
import { browserService } from "./services/browser.service";

// Add diagnostic logging function
const logDiagnostic = (message: string, data?: any) => {
	const timestamp = new Date().toISOString();
	console.log(`[DIAGNOSTIC ${timestamp}] ${message}`);
	if (data) console.log(JSON.stringify(data, null, 2));
};

// Log basic startup info
logDiagnostic("Application starting");

let mainWindow: BrowserWindow | null = null;

// Configure Playwright browser path for packaged app
const configurePlaywrightBrowserPath = () => {
	// Check if we're in a packaged app
	const isPackaged = app.isPackaged;
	
	if (isPackaged) {
		// In packaged app, browsers should be in the resources folder
		// First check if browsers are in extraResources (for newer versions)
		const extraResourcesPath = path.join(process.resourcesPath, '.local-browsers');
		const extraResourcesPath2 = path.join(process.resourcesPath, 'browser-cache');
		const msPlaywrightPath = path.join(process.resourcesPath, 'ms-playwright');
		
		if (fs.existsSync(extraResourcesPath)) {
			process.env.PLAYWRIGHT_BROWSERS_PATH = extraResourcesPath;
		} else if (fs.existsSync(extraResourcesPath2)) {
			process.env.PLAYWRIGHT_BROWSERS_PATH = extraResourcesPath2;
		} else if (fs.existsSync(msPlaywrightPath)) {
			process.env.PLAYWRIGHT_BROWSERS_PATH = msPlaywrightPath;
		} else {
			// Fallback paths to check - using array to try multiple possible locations
			const possibleBrowserPaths = [
				path.join(process.resourcesPath, 'app.asar.unpacked', 'node_modules', 'playwright-core', '.local-browsers'),
				path.join(app.getAppPath(), 'node_modules', 'playwright-core', '.local-browsers'),
				path.join(app.getPath("userData"), ".cache", "ms-playwright")
			];
			
			// Check each path and use the first one found
			for (const browserPath of possibleBrowserPaths) {
				if (fs.existsSync(browserPath)) {
					process.env.PLAYWRIGHT_BROWSERS_PATH = browserPath;
					break;
				}
			}
		}
	}
};

// Check for Playwright availability early
const checkPlaywrightDependencies = () => {
	try {
		// Check if core Playwright modules are installed
		const modulesToCheck = [
			'playwright',
			'playwright-core',
			'@playwright/test'
		];
		
		for (const moduleToCheck of modulesToCheck) {
			try {
				require.resolve(moduleToCheck);
			} catch (err: any) {
				console.error(`Failed to find module ${moduleToCheck}: ${err.message}`);
			}
		}
		
		// Configure browser paths first before checking locations
		configurePlaywrightBrowserPath();
		
		// Check for actual browser executable
		const possibleBrowserPaths = [
			// Path based on environment variable if set
			process.env.PLAYWRIGHT_BROWSERS_PATH ? path.join(process.env.PLAYWRIGHT_BROWSERS_PATH, 'chromium-*') : null,
			// Windows paths
			path.join(app.getPath("userData"), ".cache", "ms-playwright"),
			path.join(process.env.USERPROFILE || '', ".cache", "ms-playwright"),
			// Linux paths
			path.join(process.env.HOME || '', ".cache", "ms-playwright"),
			// Check inside app resources
			path.join(app.getAppPath(), "node_modules", "playwright-core", ".local-browsers"),
			// Check in resources folder for packaged app
			path.join(process.resourcesPath, '.local-browsers')
		].filter(Boolean) as string[]; // Remove null entries
		
		// Look for browser directories
		for (const browserPath of possibleBrowserPaths) {
			if (fs.existsSync(browserPath)) {
				try {
					// Check if the directory has content
					const files = fs.readdirSync(browserPath);
					
					// Look for chromium browser specifically
					const chromiumDirs = files.filter(f => f.startsWith('chromium-'));
					if (chromiumDirs.length > 0) {
						const chromiumPath = path.join(browserPath, chromiumDirs[0]);
						
						// On Windows, look for the actual executable
						if (process.platform === 'win32') {
							const chromiumExePath = path.join(chromiumPath, 'chrome-win', 'chrome.exe');
							if (fs.existsSync(chromiumExePath)) {
								// Set environment variable for browser service
								process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH = chromiumExePath;
							}
						}
					}
				} catch (readError) {
					console.error(`Error reading browser directory ${browserPath}:`, readError);
				}
			}
		}
		
	} catch (error) {
		console.error("Error checking Playwright dependencies", error);
	}
};

// Create necessary directories for cache
function ensureCacheDirectoriesExist() {
	const userDataPath = app.getPath("userData");
	const cachePath = path.join(userDataPath, "Cache");

	if (!fs.existsSync(cachePath)) {
		try {
			fs.mkdirSync(cachePath, { recursive: true });
			console.log("Cache directory created:", cachePath);
		} catch (error) {
			console.error("Error creating cache directory:", error);
		}
	}
}

function createWindow() {
	// Create the browser window.
	mainWindow = new BrowserWindow({
		width: 1280,
		height: 800,
		webPreferences: {
			preload: path.join(__dirname, "preload.js"),
			nodeIntegration: false,
			contextIsolation: true,
			//devTools: false // Remove access to dev tools option 1
			// Note: devtools defaults to true
		},
		icon: path.join(app.getAppPath(), 'assets/icons/icon.ico'),
		// Set window properties
		title: "X Automation App",
		show: false, // Hide until ready-to-show
		backgroundColor: "#FFFFFF"
	});

	// Remove access to dev tools option 2
	//mainWindow.setMenu(null);

	// Show window when ready to avoid blank flash
	mainWindow.once('ready-to-show', () => {
		if (mainWindow) {
			mainWindow.show();
		}
	});

	// Load the index.html file, handling both development and packaged paths
	const indexPath = path.join(app.getAppPath(), 'index.html');
	console.log('Loading index.html from:', indexPath);
	mainWindow.loadFile(indexPath);

	// Comment out DevTools opening for production use
	//mainWindow.webContents.openDevTools();

	// Log the preload path to verify it's correct
	console.log("Preload script path:", path.join(__dirname, "preload.js"));

	// Set application icon with native APIs for better resolution management
	if (process.platform === 'win32') {
		try {
			// For Windows systems, explicitly set the app icon using setIcon method
			const iconPath = path.join(app.getAppPath(), 'assets/icons/icon.ico');
			mainWindow.setIcon(iconPath);
			console.log('Set custom application icon for Windows');
		} catch (error) {
			console.error('Failed to set application icon:', error);
		}
	}
}

// Initialize services and create window when Electron is ready
app.whenReady().then(async () => {
	// Configure Playwright browser path first
	configurePlaywrightBrowserPath();
	
	// Then check dependencies with the configured paths
	checkPlaywrightDependencies();
	
	// Ensure cache directories exist
	ensureCacheDirectoriesExist();

	// Configure cache paths
	const userDataPath = app.getPath("userData");
	const cachePath = path.join(userDataPath, "Cache");

	// Set custom cache path
	app.setPath("sessionData", userDataPath);
	app.setPath("userData", userDataPath);
	app.setPath("cache", cachePath);

	// Register IPC handlers
	ipcService.register();

	// Register IPC handlers for browser functions
	registerIpcHandlers();

	// Create the main application window
	createWindow();

	app.on("activate", () => {
		// On macOS it's common to re-create a window when the
		// dock icon is clicked and there are no other windows open.
		if (BrowserWindow.getAllWindows().length === 0) {
			createWindow();
		}
	});
});

// Close browser when all windows are closed, except on macOS
app.on("window-all-closed", async () => {
	try {
		// Try to save browser session and close browser, but don't fail if it's already closed
		await browserService.saveSession().catch((err) => {
			console.warn("Failed to save session when closing windows:", err);
		});
		await browserService.close().catch((err) => {
			console.warn("Failed to close browser when closing windows:", err);
		});
	} catch (error) {
		console.error("Error during app window-all-closed cleanup:", error);
	}

	if (process.platform !== "darwin") {
		app.quit();
	}
});

// Properly clean up resources when app is quitting
app.on("quit", async () => {
	try {
		// Unregister IPC handlers
		ipcService.unregister();

		// Close browser instance if it's still open
		await browserService.close().catch((err) => {
			console.warn("Failed to close browser during app quit:", err);
		});
	} catch (error) {
		console.error("Error during app quit cleanup:", error);
	}
});

// Register IPC handlers for browser functions
function registerIpcHandlers() {
	// Add handler to get secret key from renderer
	ipcMain.handle("settings:getSecretKey", async () => {
		// This will be called from the main process to get the secret key from the renderer
		// The actual retrieval will happen in the renderer process
		return true;
	});
}
