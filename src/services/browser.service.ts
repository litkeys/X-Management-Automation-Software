import { chromium, Browser, BrowserContext, Page } from "playwright";
import path from "path";
import fs from "fs";
import { app, BrowserWindow } from "electron";
import { settingsService } from "./settings.service";

/**
 * Interface for the storage state saved to disk
 */
interface StorageState {
	cookies: any[];
	origins: any[];
}

/**
 * Service for managing browser automation via Playwright
 */
export class BrowserService {
	private browser: Browser | null = null;
	private context: BrowserContext | null = null;
	private page: Page | null = null;
	private isInitialized = false;
	private readonly userDataDir: string;
	private readonly storageStatePath: string;
	private readonly processedPostsPath: string;
	private readonly dmedUsersPath: string; // Path to store DMed users
	private lastSessionSave: Date | null = null;
	private sessionLoadError: string | null = null;
	private browserHeartbeatInterval: NodeJS.Timeout | null = null;
	private readonly HEARTBEAT_INTERVAL_MS = 1000; // Check every 1000ms for closure detection
	private heartbeatFailureCount = 0;
	private readonly MAX_HEARTBEAT_FAILURES = 2; // Require multiple failures before assuming browser is closed
	private isAutoLoginEnabled = false;
	private postProcessingQueue: string[] = []; // Array to store post URLs
	private processedPosts: Set<string> = new Set(); // Set to track processed posts
	private dmedUsers: Set<string> = new Set(); // Set to track DMed users
	private isProcessingPosts = false;
	private postsProcessed = 0;
	private readonly POST_VIEW_DURATION_MS = 1000; // 1 second
	private readonly HEARTBEAT_CHECK_TIMEOUT = 2000; // 2 seconds for heartbeat check
	private isPostTabActive = false; // Flag to track if we're viewing a post
	private isGatheringPosts = false;
	private shouldStopGathering = false;
	private recentScrollAttemptsWithNoNewPosts = 0;
	private readonly POST_EXPIRY_DAYS = 2;
	private serviceStorage: Map<string, any> = new Map(); // Simple key-value storage for service
	private userIdentityLink: string | null = null; // Store the user's identity link
	
	// DM workflow properties
	private isDmWorkflowActive = false; // Flag to track if DM workflow is active
	private dmProcessedPosts: Set<string> = new Set(); // Set to track processed posts in DM workflow
	private dmPostsProcessed = 0; // Counter for DM posts processed
	private sentDmCount = 0; // Counter for successfully sent DMs
	private readonly DM_POST_VIEW_DURATION_MS = 3000; // 3 seconds for DM post view (Legacy - maintained for backward compatibility)
	private isRedirecting = false; // Flag to prevent multiple redirections
	// Set of accounts already visited to avoid duplicate DMs - Now using dmedUsers instead

	// Giveaway workflow properties
	private isGiveawayWorkflowActive = false; // Flag to track if Giveaway workflow is active
	private giveawayVisitedAccounts: Set<string> = new Set(); // Set to track visited accounts in current session
	private giveawayCommentsProcessed = 0; // Counter for giveaway comments processed
	private sentGiveawayDmCount = 0; // Counter for successfully sent giveaway DMs
	private isProcessingGiveawayComment = false; // Flag to track if processing a giveaway comment
	private giveawayConsecutiveFailedScrolls = 0; // Counter for consecutive failed scroll attempts in giveaway workflow

	// Persona workflow properties
	private isPersonaWorkflowActive = false; // Flag to track if Persona workflow is active
	private personaProcessedPosts: Set<string> = new Set(); // Set to track processed posts in Persona workflow
	private personaPostsProcessed = 0; // Counter for Persona posts processed
	private personaPostContent: string[] = []; // Array to store post content for persona analysis
	private readonly PERSONA_POST_VIEW_DURATION_MS = 2000; // 2 seconds for persona post view
	private readonly PERSONA_MAX_CONTENT_LENGTH = 600; // Maximum 600 characters per post content
	private isCheckingPersonaPosts = false; // Semaphore to prevent multiple parallel executions

	constructor() {
		// Create a directory to store browser session data
		this.userDataDir = path.join(
			app.getPath("userData"),
			"playwright-data"
		);
		this.storageStatePath = path.join(
			this.userDataDir,
			"storage-state.json"
		);
		this.processedPostsPath = path.join(
			this.userDataDir,
			"processed-posts.json"
		);
		this.dmedUsersPath = path.join(
			this.userDataDir,
			"dmed-users.json"
		);

		if (!fs.existsSync(this.userDataDir)) {
			fs.mkdirSync(this.userDataDir, { recursive: true });
		}

		// Initialize processed posts from storage
		this.initializeProcessedPosts();
		
		// Initialize DMed users from storage
		this.initializeDmedUsers();
	}

	/**
	 * Initialize processed posts from storage and clean up expired entries
	 */
	private initializeProcessedPosts(): void {
		try {
			// Load existing data if available
			if (fs.existsSync(this.processedPostsPath)) {
				const data = fs.readFileSync(this.processedPostsPath, 'utf-8');
				const processedPosts = JSON.parse(data) as { url: string; date: string }[];
				const now = new Date();
				const validPosts = processedPosts.filter(post => {
					const postDate = new Date(post.date);
					const daysDiff = (now.getTime() - postDate.getTime()) / (1000 * 60 * 60 * 24);
					return daysDiff <= this.POST_EXPIRY_DAYS;
				});

				// Update storage with only valid posts
				if (validPosts.length !== processedPosts.length) {
					fs.writeFileSync(this.processedPostsPath, JSON.stringify(validPosts, null, 2));
				}

				// Add valid posts to the processed set
				validPosts.forEach(post => this.processedPosts.add(post.url));
				console.log(`Loaded ${validPosts.length} valid processed posts from storage`);
			} else {
				console.log('No processed posts storage file found, starting fresh');
				// Create empty storage file
				fs.writeFileSync(this.processedPostsPath, JSON.stringify([], null, 2));
			}
		} catch (error) {
			console.error('Error initializing processed posts:', error);
			// Create empty storage file if there was an error
			try {
				fs.writeFileSync(this.processedPostsPath, JSON.stringify([], null, 2));
			} catch (writeError) {
				console.error('Error creating empty processed posts storage:', writeError);
			}
		}
	}

	/**
	 * Save a processed post URL to storage
	 * @param postUrl The URL of the processed post
	 */
	private saveProcessedPost(postUrl: string): void {
		try {
			let processedPosts: { url: string; date: string }[] = [];
			
			// Load existing data if available
			if (fs.existsSync(this.processedPostsPath)) {
				const data = fs.readFileSync(this.processedPostsPath, 'utf-8');
				processedPosts = JSON.parse(data);
			}
			
			// Add new post with current date
			processedPosts.push({
				url: postUrl,
				date: new Date().toISOString()
			});

			// Save updated list
			fs.writeFileSync(this.processedPostsPath, JSON.stringify(processedPosts, null, 2));
			console.log(`Saved processed post to storage: ${postUrl}`);
		} catch (error) {
			console.error('Error saving processed post:', error);
		}
	}

	/**
	 * Check if a post URL has been processed recently
	 * @param postUrl The URL to check
	 * @returns boolean indicating if the post was processed recently
	 */
	private isPostProcessedRecently(postUrl: string): boolean {
		return this.processedPosts.has(postUrl);
	}

	/**
	 * Store a value in the service's storage
	 * @param key The key to store the value under
	 * @param value The value to store
	 */
	setStorageValue(key: string, value: any): void {
		this.serviceStorage.set(key, value);
	}

	/**
	 * Get a value from the service's storage
	 * @param key The key to retrieve the value for
	 * @returns The stored value, or null if not found
	 */
	getStorageValue(key: string): any {
		return this.serviceStorage.get(key) || null;
	}

	/**
	 * Initialize the browser with additional configuration
	 * @param skipSessionVerify Whether to skip session verification
	 * @param config Additional configuration options
	 */
	async initialize(skipSessionVerify: boolean = false, config?: { secretKey?: string }): Promise<void> {
		if (this.isInitialized) {
			console.log("Browser already initialized");
			return;
		}

		// Store the secret key if provided
		if (config?.secretKey) {
			this.setStorageValue('secretKey', config.secretKey);
		}

		try {
			console.log("Initializing browser...");
			console.log("User data directory:", this.userDataDir);

			try {
				// Check if Playwright modules are accessible
				try {
					const playwrightVersion = require('playwright/package.json').version;
					console.log(`Playwright version: ${playwrightVersion}`);
				} catch (error: any) {
					console.error("Error loading Playwright module:", error);
					throw new Error(`Failed to load Playwright module: ${error.message}`);
				}

				// Launch the browser in non-headless mode
				console.log("Launching browser with Playwright...");
				console.log("Using Chromium executable path:", process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || 'Default system Chrome');
				
				try {
					// Try to find browser executable path from various sources
					let executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
					
					// Attempt to detect if we have the browser in our packaged app
					if (!executablePath && process.env.PLAYWRIGHT_BROWSERS_PATH) {
						try {
							const browsersPath = process.env.PLAYWRIGHT_BROWSERS_PATH;
							
							// List files to find chromium directory
							const files = fs.readdirSync(browsersPath);
							
							// Look for chromium directory
							const chromiumDirs = files.filter(f => f.startsWith('chromium-'));
							if (chromiumDirs.length > 0) {
								// On Windows, chrome.exe is in the chrome-win subdirectory
								if (process.platform === 'win32') {
									const possiblePath = path.join(browsersPath, chromiumDirs[0], 'chrome-win', 'chrome.exe');
									if (fs.existsSync(possiblePath)) {
										executablePath = possiblePath;
									}
								} else if (process.platform === 'darwin') {
									// On Mac, Chromium.app is in the mac subdirectory
									const possiblePath = path.join(browsersPath, chromiumDirs[0], 'mac', 'Chromium.app', 'Contents', 'MacOS', 'Chromium');
									if (fs.existsSync(possiblePath)) {
										executablePath = possiblePath;
									}
								} else if (process.platform === 'linux') {
									// On Linux, chrome is in the linux subdirectory
									const possiblePath = path.join(browsersPath, chromiumDirs[0], 'linux', 'chrome');
									if (fs.existsSync(possiblePath)) {
										executablePath = possiblePath;
									}
								}
							}
						} catch (pathError) {
							console.error("Error looking for browser in packaged app:", pathError);
						}
					}
					
					// Browser launch options
					const launchOptions = {
						headless: false,
						slowMo: 50, // Add slight delay between actions
						args: [
							"--no-sandbox", 
							"--disable-setuid-sandbox", 
							"--devtools=false",
						],
						devtools: false, // Prevent developer tools from opening automatically
					};
					
					// Add executablePath if available
					if (executablePath) {
						Object.assign(launchOptions, { executablePath });
					}
					
					// Launch browser with these options
					this.browser = await chromium.launch(launchOptions);
					console.log("Browser launched successfully");
				} catch (launchError: any) {
					console.error("Browser launch error details:", launchError);
					
					if (launchError.message?.includes('Could not find browser')) {
						console.error("Playwright could not find a browser to use. This could happen if Chrome is not installed on the system or if the browser binaries were not properly installed with Playwright.");
						throw new Error("Browser launch failed: Could not find browser. Please make sure Chrome is installed on your system or reinstall the application to include browser binaries.");
					} else if (launchError.message?.includes('Failed to launch browser')) {
						console.error("Failed to launch browser. This might be due to permission issues, antivirus blocking, or missing system dependencies.");
						throw new Error("Browser launch failed: Could not start the browser. Please check your system permissions and antivirus settings.");
					} else if (launchError.message?.includes('not found')) {
						console.error("Browser executable not found. This indicates the browser binaries were not properly included in the package.");
						throw new Error("Browser launch failed: Browser executable not found. Please reinstall the application to fix this issue.");
					}
					
					// If we got here, it's an unknown error
					throw new Error(`Browser launch failed with unknown error: ${launchError.message}`);
				}

				// Set up disconnected event listener to detect when browser is closed externally
				this.browser.on("disconnected", () => {
					console.log(
						"Browser was closed manually (disconnected event)"
					);

					// Stop the heartbeat first
					this.stopBrowserHeartbeat();

					// Only proceed if we're still initialized
					if (!this.isInitialized) {
						console.log(
							"Browser already marked as closed, skipping duplicate notification"
						);
						return;
					}

					// Clean up resources
					this.page = null;
					this.context = null;
					this.browser = null;
					this.isInitialized = false;

					// Notify renderer about browser closure
					this.notifyBrowserClosed();
				});

				// Create a persistent context to maintain session between app launches
				const hasSession = this.hasValidSessionFile();
				const storageState = hasSession
					? this.storageStatePath
					: undefined;

				console.log("Creating browser context...");
				try {
					this.context = await this.browser.newContext({
						viewport: { width: 1280, height: 720 },
						userAgent:
							"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/94.0.4606.81 Safari/537.36",
						storageState,
						ignoreHTTPSErrors: true, // Prevents some security-related dev tools popups
					});
					console.log("Browser context created");
				} catch (contextError: any) {
					console.error("Browser context creation error:", contextError);
					throw new Error(`Failed to create browser context: ${contextError.message}`);
				}

				// Create a new page
				console.log("Creating new page...");
				try {
					this.page = await this.context.newPage();
					
					// Add page-level script to disable dev tools via JavaScript
					await this.page.addInitScript(() => {
						// Attempt to disable dev tools shortcuts and other triggers
						Object.defineProperty(window, 'devtools', {
							get: function() { return undefined; },
							set: function() {}
						});
					});
					
					console.log("New page created");
				} catch (pageError: any) {
					console.error("Page creation error:", pageError);
					throw new Error(`Failed to create browser page: ${pageError.message}`);
				}

				this.isInitialized = true;
				console.log("Browser initialized successfully");

				// Reset all workflow states when browser initializes
				this.resetAllWorkflowStates();

				// Start browser heartbeat to detect external closure
				this.startBrowserHeartbeat();

				// Only verify the session if we have one and verification is not skipped
				if (hasSession && !skipSessionVerify) {
					try {
						await this.verifySession();
					} catch (verifyError) {
						console.warn(
							"Session verification failed, but browser initialization was successful:",
							verifyError
						);
						// Don't rethrow - browser is still initialized
					}
				}
			} catch (playwrightError: any) {
				console.error("Playwright error details:", playwrightError);
				throw new Error(
					`Playwright error: ${
						playwrightError.message || "Unknown error"
					}`
				);
			}
		} catch (error) {
			console.error("Failed to initialize browser:", error);
			this.sessionLoadError =
				error instanceof Error ? error.message : String(error);
			throw error;
		}
	}

	/**
	 * Reset all workflow states to their initial values
	 */
	private resetAllWorkflowStates(): void {
		console.log("Resetting all workflow states...");
		
		// Reset DM workflow state
		this.isDmWorkflowActive = false;
		this.dmProcessedPosts.clear();
		this.dmPostsProcessed = 0;
		this.sentDmCount = 0;
		
		// Reset Giveaway workflow state
		this.isGiveawayWorkflowActive = false;
		this.giveawayVisitedAccounts.clear();
		this.giveawayCommentsProcessed = 0;
		this.sentGiveawayDmCount = 0;
		this.isProcessingGiveawayComment = false;
		this.giveawayConsecutiveFailedScrolls = 0;
		
		// Reset Persona workflow state
		this.isPersonaWorkflowActive = false;
		this.personaProcessedPosts.clear();
		this.personaPostsProcessed = 0;
		this.personaPostContent = [];
		this.isCheckingPersonaPosts = false;
		
		// Reset general workflow state
		this.isRedirecting = false;
		this.isPostTabActive = false;
		this.isGatheringPosts = false;
		this.shouldStopGathering = false;
		this.isProcessingPosts = false;
		this.postsProcessed = 0;
		this.postProcessingQueue = [];
		this.processedPosts.clear();
		this.recentScrollAttemptsWithNoNewPosts = 0;
		this.visitedAccounts.clear();
		
		console.log("All workflow states reset successfully");
	}

	/**
	 * Check browser health more reliably using CDP
	 */
	private async checkBrowserHealth(): Promise<boolean> {
		if (!this.browser || !this.context) return false;

		try {
			// First try to use CDP for a more reliable check that works even with background tabs
			if (this.page) {
				try {
					// Get CDP session
					const cdpSession = await this.page.context().newCDPSession(this.page);
					
					// Use a lightweight CDP command to check if browser is responsive
					await cdpSession.send('Runtime.evaluate', { 
						expression: '1',
						awaitPromise: false
					});
					
					// If we get here, CDP check succeeded, reset failure count
					this.heartbeatFailureCount = 0;
					return true;
				} catch (cdpError) {
					// Increment the failure count since CDP check failed
					this.heartbeatFailureCount++;
					
					console.log(
						`CDP health check failed (${this.heartbeatFailureCount}/${this.MAX_HEARTBEAT_FAILURES}), falling back to context check:`,
						cdpError
					);
					
					// If we've reached the threshold, handle browser closure
					if (this.heartbeatFailureCount >= this.MAX_HEARTBEAT_FAILURES) {
						console.log(
							`CDP check failed ${this.MAX_HEARTBEAT_FAILURES} times in a row - considering browser closed`
						);
						
						// We need to return from this function before calling handleBrowserClosedExternally
						// because it sets isInitialized to false, which would affect the outer function
						// Instead, schedule it to run after this function returns
						setTimeout(() => this.handleBrowserClosedExternally(), 0);
						return false;
					}
				}
			}

			// If CDP check fails, check if the browser context is still responsive
			const pages = await this.context.pages();
			if (pages.length > 0) {
				// Try to evaluate on any open page
				for (const page of pages) {
					try {
						await page.evaluate("1");
						// Successfully evaluated, reset failure count
						this.heartbeatFailureCount = 0;
						return true;
					} catch {
						continue;
					}
				}
			}

			// If we get here, all health checks have failed
			this.heartbeatFailureCount++;
			
			// If we've reached the threshold, handle browser closure
			if (this.heartbeatFailureCount >= this.MAX_HEARTBEAT_FAILURES) {
				console.log(
					`All health checks failed ${this.MAX_HEARTBEAT_FAILURES} times in a row - considering browser closed`
				);
				
				// Schedule handleBrowserClosedExternally to run after this function returns
				setTimeout(() => this.handleBrowserClosedExternally(), 0);
			}
			
			return false;
		} catch (error) {
			console.error("Browser health check failed:", error);
			
			// Increment failure count for uncaught errors
			this.heartbeatFailureCount++;
			
			// If we've reached the threshold, handle browser closure
			if (this.heartbeatFailureCount >= this.MAX_HEARTBEAT_FAILURES) {
				console.log(
					`Health check errors ${this.MAX_HEARTBEAT_FAILURES} times in a row - considering browser closed`
				);
				
				// Schedule handleBrowserClosedExternally to run after this function returns
				setTimeout(() => this.handleBrowserClosedExternally(), 0);
			}
			
			return false;
		}
	}

	/**
	 * Starts a heartbeat to periodically check if the browser is still open
	 */
	private startBrowserHeartbeat(): void {
		// Clear any existing interval first
		this.stopBrowserHeartbeat();

		// Reset failure count
		this.heartbeatFailureCount = 0;
		
		// Add a navigation lock to prevent duplicate redirections
		let isNavigating = false;

		console.log(
			`Starting browser heartbeat (${this.HEARTBEAT_INTERVAL_MS}ms intervals)`
		);
		this.browserHeartbeatInterval = setInterval(async () => {
			if (!this.isInitialized) {
				console.log("Browser is already closed, stopping heartbeat");
				this.stopBrowserHeartbeat();
				return;
			}

			try {
				console.log("Checking browser heartbeat...");

				// Use Promise.race with longer timeout and more comprehensive check
				const isHealthy = await Promise.race([
					this.checkBrowserHealth(),
					new Promise<boolean>((_, reject) =>
						setTimeout(
							() => reject(new Error("Timeout")),
							this.HEARTBEAT_CHECK_TIMEOUT
						)
					),
				]).catch(() => false);

				// Check again if browser has been closed during the health check
				if (!this.isInitialized) {
					console.log("Browser was closed during health check, stopping heartbeat");
					this.stopBrowserHeartbeat();
					return;
				}

				if (isHealthy) {
					console.log(`Browser heartbeat: OK`);
					this.heartbeatFailureCount = 0;

					// Only perform additional checks if browser is still initialized, not viewing a post, and not currently navigating or redirecting
					if (this.isInitialized && !this.isPostTabActive && !isNavigating && !this.isRedirecting) {
						// Always redirect after login to ensure we're on the right page
						try {
							// Check if we need to redirect - simplified to always redirect once after login
							if (await this.shouldRedirectFromCurrentPage()) {
								// Set navigating lock to prevent duplicate redirections
								isNavigating = true;
								
								// Get current URL for better logging
								const currentUrl = await this.page?.url() || "unknown";
								console.log(
									`Detected need for redirection (URL: ${currentUrl}), redirecting...`
								);
								
								try {
									// Handle different workflow redirections
									if (this.isGiveawayWorkflowActive) {
										await this.redirectToGiveawayPost();
									} else if (this.isPersonaWorkflowActive) {
										await this.redirectToPersonaProfile();
									} else {
										await this.redirectToFeed();
									}
								} finally {
									// Always release the navigation lock, even if redirection fails
									isNavigating = false;
								}
							} else {
								// If we're on the search page, check for new posts
								const url = await this.page?.url();
								
								// Check again if browser has been closed
								if (!this.isInitialized) {
									console.log("Browser was closed during URL check, stopping heartbeat");
									this.stopBrowserHeartbeat();
									return;
								}
								
								if (url?.includes("/search?q=")) {
									// Only check for new posts if we don't already have enough in the queue
									// Handle different workflows appropriately
									if (this.isDmWorkflowActive) {
										// DM workflow immediate processing
										const DM_MAX_POSTS = 500; // Hard limit for DM workflow
										
										// Only check for posts if we're not already processing a post,
										// we're not redirecting, and we haven't reached the limit
										if (this.dmPostsProcessed < DM_MAX_POSTS && !this.isPostTabActive && !this.isRedirecting) {
											console.log("On search page in DM workflow, checking for posts to process immediately...");
											await this.checkForDmPosts();
										} else if (this.isPostTabActive) {
											console.log("Already processing a post in DM workflow, skipping check");
										} else if (this.isRedirecting) {
											console.log("Currently redirecting in DM workflow, skipping post check");
										} else {
											console.log(`Already processed ${this.dmPostsProcessed}/${DM_MAX_POSTS} DM posts, limit reached`);
										}
									} else {
										// Regular workflow post checking
										const defaultEngagementCount = 100;
										const maxPosts = settingsService.getEngagementCount() ?? defaultEngagementCount;
										
										if (this.postProcessingQueue.length < maxPosts && !this.isGatheringPosts) {
											console.log("On search page, checking for new posts...");
											await this.checkForNewPosts();
										} else {
											console.log(`Already have ${this.postProcessingQueue.length}/${maxPosts} posts in queue or already gathering, skipping post check`);
										}
									}
								} else if (this.isGiveawayWorkflowActive) {
									// For giveaway workflow, check if we're on a giveaway post (not search page)
									// Giveaway posts are individual tweet pages, not search pages
									const GIVEAWAY_MAX_COMMENTS = 500; // Hard limit for giveaway workflow
									
									// Only check for comments if we're not already processing a comment,
									// we're not redirecting, and we haven't reached the limit
									if (this.giveawayCommentsProcessed < GIVEAWAY_MAX_COMMENTS && !this.isProcessingGiveawayComment && !this.isRedirecting) {
										console.log("On giveaway post page, checking for comments to process...");
										await this.checkForGiveawayComments();
									} else if (this.isProcessingGiveawayComment) {
										console.log("Already processing a giveaway comment, skipping check");
									} else if (this.isRedirecting) {
										console.log("Currently redirecting in giveaway workflow, skipping comment check");
									} else {
										console.log(`Already processed ${this.giveawayCommentsProcessed}/${GIVEAWAY_MAX_COMMENTS} giveaway comments, limit reached`);
									}
								} else if (this.isPersonaWorkflowActive) {
									// For persona workflow, check if we're on the persona profile page
									const targetPersonaPosts = this.getPersonaPostsCount();
									
									// Only check for posts if we're not redirecting, not processing a post tab, and haven't reached the limit
									if (this.personaPostsProcessed < targetPersonaPosts && !this.isRedirecting && !this.isPostTabActive) {
										console.log("On persona profile page, checking for posts to extract content from...");
										await this.checkForPersonaPosts();
									} else if (this.isPostTabActive) {
										console.log("Already processing a persona post tab, skipping check");
									} else if (this.isRedirecting) {
										console.log("Currently redirecting in persona workflow, skipping post check");
									} else {
										console.log(`Already processed ${this.personaPostsProcessed}/${targetPersonaPosts} persona posts, limit reached`);
									}
								} else {
									console.log(`Already on the appropriate page (URL: ${url || "unknown"}), skipping redirection`);									
								}
							}
						} catch (pageError: any) {
							// If the error is about the browser being closed, stop the heartbeat
							if (pageError.message?.includes("closed") && this.isInitialized) {
								console.log("Browser closure detected during page checks, stopping heartbeat");
								this.handleBrowserClosedExternally();
								return;
							}
							console.log("Error during page checks in heartbeat:", pageError);
						} finally {
							// Always release navigation lock in case of errors
							isNavigating = false;
						}

						// If auto-login is enabled, check for input fields
						if (this.isInitialized && this.isAutoLoginEnabled && this.page) {
							console.log(
								"Auto-login enabled, checking for input fields..."
							);
							await this.checkForLoginElementsWithCDP();
						} else {
							console.log(
								"Auto-login disabled, skipping input field checks"
							);
						}
					}
				}
			} catch (error) {
				this.heartbeatFailureCount++;
				console.log(
					`Browser heartbeat error (${this.heartbeatFailureCount}/${this.MAX_HEARTBEAT_FAILURES}):`,
					error
				);

				if (this.heartbeatFailureCount >= this.MAX_HEARTBEAT_FAILURES) {
					console.log(
						`Browser heartbeat failed ${this.MAX_HEARTBEAT_FAILURES} times in a row - considering browser closed`
					);
					this.handleBrowserClosedExternally();
				}
			}
		}, this.HEARTBEAT_INTERVAL_MS);
	}

	/**
	 * Stops the browser heartbeat check
	 */
	private stopBrowserHeartbeat(): void {
		if (this.browserHeartbeatInterval) {
			clearInterval(this.browserHeartbeatInterval);
			this.browserHeartbeatInterval = null;
			console.log("Browser heartbeat stopped");
		}
		// Reset failure count when stopping
		this.heartbeatFailureCount = 0;
	}

	/**
	 * Handles cleanup when browser is detected as closed externally
	 */
	private handleBrowserClosedExternally(): void {
		console.log("Detected browser closed externally");

		// Stop the heartbeat
		this.stopBrowserHeartbeat();

		// Only proceed if we're still initialized
		if (!this.isInitialized) {
			return;
		}

		// Clear resources
		this.page = null;
		this.context = null;
		this.browser = null;
		this.isInitialized = false;

		// Notify renderer
		this.notifyBrowserClosed();
	}

	/**
	 * Navigate to a URL
	 * @param url The URL to navigate to
	 */
	async navigateTo(url: string): Promise<void> {
		try {
			if (!this.isInitialized || !this.page) {
				console.log("Browser not initialized, initializing now...");
				await this.initialize();
			}

			if (this.page) {
				console.log(`Navigating to ${url}...`);
				// Use a shorter timeout and different wait strategy
				try {
					await this.page.goto(url, {
						timeout: 60000, // Increase timeout to 60 seconds
						waitUntil: "domcontentloaded", // Use a less strict wait condition
					});
					console.log(`Successfully navigated to ${url}`);
				} catch (navigationError) {
					console.warn(
						`Navigation to ${url} was interrupted, but continuing anyway:`,
						navigationError
					);
					// Don't rethrow this error - just log it and continue
				}
			} else {
				console.error("Page is still null after initialization");
			}
		} catch (error) {
			console.error(`Error in navigateTo for ${url}:`, error);
			// Don't rethrow here to prevent cascading failures
		}
	}

	/**
	 * Navigate to X login page
	 */
	async navigateToXLogin(): Promise<void> {
		await this.navigateTo("https://twitter.com/login");
	}

	/**
	 * Save browser session to disk
	 * @returns true if successful, false otherwise
	 */
	async saveSession(): Promise<boolean> {
		try {
			if (!this.context) {
				console.warn("No browser context to save session from");
				return false;
			}

			// Check if the context is still accessible
			try {
				await this.context.storageState({
					path: this.storageStatePath,
				});

				this.lastSessionSave = new Date();
				console.log(
					"Browser session saved at",
					this.lastSessionSave.toISOString()
				);
				return true;
			} catch (storageError) {
				// Specific error handling for context that's no longer available
				console.log(
					"Browser context already closed, skipping session save (this is normal if browser was closed manually)"
				);
				return false;
			}
		} catch (error) {
			console.error("Error saving browser session:", error);
			return false;
		}
	}

	/**
	 * Check if user is logged in to X
	 * @param skipNavigation If true, won't navigate to home page before checking login state
	 */
	async isLoggedInToX(skipNavigation: boolean = false): Promise<boolean> {
		if (!this.page) return false;

		try {
			// Only navigate if not explicitly skipped
			if (!skipNavigation) {
				try {
					await this.navigateTo("https://twitter.com/home");
				} catch (navError) {
					console.warn(
						"Navigation error during login check, continuing with checks anyway"
					);
					// Continue with the checks anyway
				}
			} else {
				console.log(
					"Skipping navigation for login check, checking current page state"
				);
			}

			// Check for specific UI elements that only exist when logged in
			const loggedInSelectors = [
				'div[data-testid="primaryColumn"]',
				'a[data-testid="AppTabBar_Profile_Link"]',
				'a[data-testid="AppTabBar_Home_Link"]',
				'header[role="banner"] div[data-testid="SideNav"]',
				'div[aria-label="Home timeline"]',
			];

			// Use Promise.race to check for any logged-in indicator with a short timeout
			const isLoggedIn = await Promise.race([
				Promise.all(
					loggedInSelectors.map((selector) =>
						this.page!
							.waitForSelector(selector, { timeout: 500 })
							.then(() => true)
							.catch(() => false)
					)
				).then((results) => results.some((result) => result)),
				new Promise<boolean>((_, reject) =>
					setTimeout(() => reject(new Error("Timeout")), 1000)
				),
			]).catch(() => false);

			console.log(
				"X login status check:",
				isLoggedIn ? "Logged in ✅" : "Not logged in ❌"
			);
			
			// If we've successfully logged in and DM workflow was active, redirect to DM search
			// Use a static variable to prevent multiple redirections
			if (isLoggedIn && this.isDmWorkflowActive && !this.isRedirecting) {
				console.log("Successfully logged in with DM workflow active, redirecting to DM search");
				this.isRedirecting = true;
				setTimeout(() => {
					this.redirectToDmSearch().finally(() => {
						this.isRedirecting = false;
					});
				}, 1000); // Use timeout to avoid interfering with the current operation
			}

			// If we've successfully logged in and Giveaway workflow was active, redirect to giveaway post
			if (isLoggedIn && this.isGiveawayWorkflowActive && !this.isRedirecting) {
				console.log("Successfully logged in with Giveaway workflow active, redirecting to giveaway post");
				this.isRedirecting = true;
				setTimeout(() => {
					this.redirectToGiveawayPost().finally(() => {
						this.isRedirecting = false;
					});
				}, 1000); // Use timeout to avoid interfering with the current operation
			}

			return isLoggedIn;
		} catch (error) {
			console.error("Error checking login status:", error);
			return false;
		}
	}

	/**
	 * Verify that the current session is valid
	 * This helps catch cases where cookies have expired
	 */
	private async verifySession(): Promise<boolean> {
		try {
			const isLoggedIn = await this.isLoggedInToX();

			// If not logged in, the session might be invalid
			if (!isLoggedIn) {
				console.warn("Loaded session appears to be invalid or expired");
				return false;
			}

			console.log("Session verified successfully");
			return true;
		} catch (error) {
			console.error("Error verifying session:", error);
			return false;
		}
	}

	/**
	 * Get session information
	 * @returns Object with session information
	 */
	getSessionInfo(): {
		hasSession: boolean;
		lastSaved: Date | null;
		errorMessage: string | null;
	} {
		return {
			hasSession: this.hasValidSessionFile(),
			lastSaved: this.lastSessionSave,
			errorMessage: this.sessionLoadError,
		};
	}

	/**
	 * Clear the saved session
	 * @returns true if successfully cleared, false otherwise
	 */
	clearSavedSession(): boolean {
		try {
			// Check if the file exists before trying to delete it
			if (fs.existsSync(this.storageStatePath)) {
				fs.unlinkSync(this.storageStatePath);
				console.log("Session file deleted");
				return true;
			}
			return false;
		} catch (error) {
			console.error("Error clearing session:", error);
			return false;
		}
	}

	/**
	 * Check if a valid session file exists
	 */
	private hasValidSessionFile(): boolean {
		try {
			// Check if the file exists
			if (!fs.existsSync(this.storageStatePath)) {
				return false;
			}

			// Check if the file is readable and has the expected structure
			const data = fs.readFileSync(this.storageStatePath, "utf8");
			const parsedData = JSON.parse(data) as StorageState;

			return (
				Array.isArray(parsedData.cookies) &&
				Array.isArray(parsedData.origins)
			);
		} catch (error) {
			console.error("Error checking session file:", error);
			return false;
		}
	}

	/**
	 * Get the browser page object
	 */
	getPage(): Page | null {
		return this.page;
	}

	/**
	 * Explicitly close the browser (for UI button)
	 * @returns true if successfully closed, false if already closed
	 */
	async closeBrowser(): Promise<boolean> {
		try {
			console.log("Explicitly closing browser from UI...");

			if (!this.browser) {
				console.log("Browser is already null, nothing to close");
				return false;
			}

			// Stop the heartbeat to prevent false detections during closure
			this.stopBrowserHeartbeat();

			// First save the session if possible
			if (this.context) {
				try {
					await this.saveSession();
				} catch (sessionError) {
					console.log(
						"Skipping session save during UI browser close (browser may have been closed manually)"
					);
					// Continue with closing resources
				}
			} else {
				console.log(
					"Browser context already closed, skipping session save"
				);
			}

			// Set a flag to avoid duplicate notification from disconnected event
			// We'll handle the notification ourselves here
			const wasInitialized = this.isInitialized;
			this.isInitialized = false;
			
			// Reset post processing and gathering state to prevent further activity
			this.isGatheringPosts = false;
			this.shouldStopGathering = true;
			this.isProcessingPosts = false;
			this.postProcessingQueue = [];
			
			// Reset all workflow states
			this.isDmWorkflowActive = false;
			this.isGiveawayWorkflowActive = false;
			this.isPersonaWorkflowActive = false;
			this.dmProcessedPosts.clear();
			this.dmPostsProcessed = 0;
			this.sentDmCount = 0;
			this.giveawayVisitedAccounts.clear();
			this.giveawayCommentsProcessed = 0;
			this.sentGiveawayDmCount = 0;
			this.isProcessingGiveawayComment = false;
			this.giveawayConsecutiveFailedScrolls = 0;
			this.personaProcessedPosts.clear();
			this.personaPostsProcessed = 0;
			this.personaPostContent = [];
			this.isCheckingPersonaPosts = false;

			// Close all resources with error handling for each
			if (this.page) {
				try {
					await this.page.close();
				} catch (pageError) {
					console.warn(
						"Error closing page (may already be closed):",
						pageError
					);
				}
				this.page = null;
			}

			if (this.context) {
				try {
					await this.context.close();
				} catch (contextError) {
					console.warn(
						"Error closing context (may already be closed):",
						contextError
					);
				}
				this.context = null;
			}

			if (this.browser) {
				try {
					await this.browser.close();
				} catch (browserError) {
					console.warn(
						"Error closing browser (may already be closed):",
						browserError
					);
				}
				this.browser = null;
			}

			console.log("Browser explicitly closed successfully from UI");

			// Notify renderer about browser closure via IPC
			// Only notify if we were previously initialized
			if (wasInitialized) {
				this.notifyBrowserClosed();
			}

			return true;
		} catch (error) {
			console.error("Error explicitly closing browser from UI:", error);
			return false;
		}
	}

	/**
	 * Close the browser
	 */
	async close(): Promise<void> {
		try {
			// Clear all processing state
			this.postProcessingQueue = [];
			this.processedPosts.clear();
			this.postsProcessed = 0;
			this.isProcessingPosts = false;
			this.isGatheringPosts = false;
			this.shouldStopGathering = true;
			this.isPostTabActive = false;
			
			// Reset all workflow states
			this.isDmWorkflowActive = false;
			this.isGiveawayWorkflowActive = false;
			this.isPersonaWorkflowActive = false;
			this.dmProcessedPosts.clear();
			this.dmPostsProcessed = 0;
			this.sentDmCount = 0;
			this.giveawayVisitedAccounts.clear();
			this.giveawayCommentsProcessed = 0;
			this.sentGiveawayDmCount = 0;
			this.isProcessingGiveawayComment = false;
			this.giveawayConsecutiveFailedScrolls = 0;
			this.personaProcessedPosts.clear();
			this.personaPostsProcessed = 0;
			this.personaPostContent = [];
			this.isCheckingPersonaPosts = false;

			if (!this.browser) {
				console.log("Browser is already null, nothing to close");
				return;
			}

			// Stop the heartbeat to prevent false detections during closure
			this.stopBrowserHeartbeat();

			// Check if browser resources still exist before trying to save session
			if (this.context) {
				try {
					// Save session before closing
					await this.saveSession();
				} catch (sessionError) {
					console.log(
						"Skipping session save during app close (browser may have been closed manually)"
					);
					// Continue with closing resources
				}
			} else {
				console.log(
					"Browser context already closed, skipping session save"
				);
			}

			// Set a flag to avoid duplicate notification from disconnected event
			// We'll handle the notification ourselves here
			const wasInitialized = this.isInitialized;
			this.isInitialized = false;

			// Check each resource before closing to prevent errors
			if (this.page) {
				try {
					await this.page.close();
				} catch (pageError) {
					console.warn(
						"Error closing page (may already be closed):",
						pageError
					);
				}
				this.page = null;
			}

			if (this.context) {
				try {
					await this.context.close();
				} catch (contextError) {
					console.warn(
						"Error closing context (may already be closed):",
						contextError
					);
				}
				this.context = null;
			}

			if (this.browser) {
				try {
					await this.browser.close();
				} catch (browserError) {
					console.warn(
						"Error closing browser (may already be closed):",
						browserError
					);
				}
				this.browser = null;
			}

			console.log("Browser resources cleaned up successfully");

			// Notify renderer about browser closure via IPC
			// Only notify if we were previously initialized
			if (wasInitialized) {
				this.notifyBrowserClosed();
			}
		} catch (error) {
			console.error("Error during browser closure:", error);
		}
	}

	/**
	 * Notify renderer process that the browser has been closed
	 */
	private notifyBrowserClosed(): void {
		try {
			// Get all browser windows
			const windows = BrowserWindow.getAllWindows();

			// Send event to all open windows
			for (const win of windows) {
				if (!win.isDestroyed()) {
					win.webContents.send("browser-closed");
					console.log("Sent browser-closed event to renderer");
				}
			}
		} catch (error) {
			console.error("Failed to send browser-closed event:", error);
		}
	}

	/**
	 * Notify renderer process that a persona prompt has been generated
	 */
	private notifyPersonaPromptGenerated(personaPrompt: string): void {
		try {
			// Get all browser windows
			const windows = BrowserWindow.getAllWindows();

			// Send event to all open windows
			for (const win of windows) {
				if (!win.isDestroyed()) {
					win.webContents.send("persona-prompt-generated", personaPrompt);
					console.log("Sent persona-prompt-generated event to renderer");
				}
			}
		} catch (error) {
			console.error("Failed to send persona-prompt-generated event:", error);
		}
	}

	/**
	 * Check if the browser is open and accessible using CDP
	 * @returns true if browser is open, false otherwise
	 */
	async isBrowserOpen(): Promise<boolean> {
		try {
			// If not initialized, the browser is not open
			if (!this.isInitialized || !this.page || !this.browser) {
				console.log("Browser is not initialized, so it's not open");
				return false;
			}

			// Try to perform a browser health check using CDP
			try {
				// Use a shorter timeout for the quick check
				const isHealthy = await Promise.race([
					this.checkBrowserHealth(), // This now uses CDP
					new Promise<boolean>((_, reject) =>
						setTimeout(() => reject(new Error("Timeout")), 500)
					),
				]).catch(() => false);

				if (isHealthy) {
					console.log("Browser is open and responsive (CDP check)");
					return true;
				} else {
					console.log("Browser is not responding to CDP checks");
					
					// If browser is initialized but health check fails, consider it closed
					if (this.isInitialized) {
						console.log("Handling browser closure due to failed health check");
						this.handleBrowserClosedExternally();
					}
					
					return false;
				}
			} catch (error) {
				console.log("Browser is not responsive:", error);
				
				// If browser is initialized but throws an error, consider it closed
				if (this.isInitialized) {
					console.log("Handling browser closure due to health check error");
					this.handleBrowserClosedExternally();
				}
				
				return false;
			}
		} catch (error) {
			console.error("Error checking if browser is open:", error);
			
			// Handle any uncaught errors as browser closure as well
			if (this.isInitialized) {
				console.log("Handling browser closure due to unhandled error in isBrowserOpen");
				this.handleBrowserClosedExternally();
			}
			
			return false;
		}
	}

	/**
	 * Check if the browser is at a verification page or home page (past the initial login)
	 * This helps detect when a user has entered their credentials but may be at a verification step
	 * Uses CDP for reliable operation even when browser is in background
	 */
	async isAtVerificationOrHome(): Promise<boolean> {
		if (!this.page) return false;

		try {
			// Use CDP to check for verification elements, which works even in background tabs
			const selectors = [
				'input[name="password"]', 
				'div[data-testid="confirmationSheetDialog"]', 
				'div[data-testid="primaryColumn"]'
			];
			
			// Check each selector with CDP
			for (const selector of selectors) {
				const elementExists = await this.detectElementWithCDP(selector, 1000);
				if (elementExists) {
					console.log(`Found verification/home element via CDP: ${selector}`);
					return true;
				}
			}
			
			return false;
		} catch (error) {
			console.error("Error checking verification page with CDP:", error);
			return false;
		}
	}

	/**
	 * Get the current login step based on the page content
	 */
	async getCurrentLoginStep(): Promise<number> {
		if (!this.page || !this.browser || !this.isInitialized) {
			console.log("Browser or page not available for login step check");
			return 1; // Browser not launched yet
		}

		try {
			// Quick check for browser health before proceeding
			const isHealthy = await Promise.race([
				this.checkBrowserHealth(),
				new Promise<boolean>((_, reject) =>
					setTimeout(() => reject(new Error("Timeout")), 500)
				),
			]).catch(() => false);

			if (!isHealthy) {
				console.log(
					"Browser health check failed, skipping login step check"
				);
				return 1;
			}

			// At this point, this.page is guaranteed to be non-null and healthy
			const page = this.page;

			// Fast check for login status based on URL and UI elements
			let url = "";
			try {
				url = await page.url();
			} catch {
				console.log("Could not get page URL, browser may be closing");
				return 1;
			}

			// Quick check for logged-in state - fastest detection for step 5
			if (
				url.toLowerCase().includes("/home") ||
				url.toLowerCase().includes("/explore")
			) {
				// Check for specific UI elements that only exist when logged in
				const loggedInSelectors = [
					'div[data-testid="primaryColumn"]',
					'a[data-testid="AppTabBar_Profile_Link"]',
					'a[data-testid="AppTabBar_Home_Link"]',
					'header[role="banner"] div[data-testid="SideNav"]',
					'div[aria-label="Home timeline"]',
				];

				// Use Promise.race to check for any logged-in indicator with a short timeout
				const isLoggedIn = await Promise.race([
					Promise.all(
						loggedInSelectors.map((selector) =>
							page
								.waitForSelector(selector, { timeout: 500 })
								.then(() => true)
								.catch(() => false)
						)
					).then((results) => results.some((result) => result)),
					new Promise<boolean>((_, reject) =>
						setTimeout(() => reject(new Error("Timeout")), 1000)
					),
				]).catch(() => false);

				if (isLoggedIn) {
					console.log(
						"Login step check: Found logged-in UI elements (step 5)"
					);
					return 5;
				}
			}

			// Helper function to check for text content with timeout
			const hasText = async (text: string): Promise<boolean> => {
				try {
					return await Promise.race([
						page.evaluate((searchText) => {
							const elements = document.querySelectorAll("*");
							return Array.from(elements).some((el) =>
								el.textContent?.includes(searchText)
							);
						}, text),
						new Promise<boolean>((_, reject) =>
							setTimeout(() => reject(new Error("Timeout")), 500)
						),
					]).catch(() => false);
				} catch {
					return false;
				}
			};

			// Check for specific text content that indicates the current step
			// Use Promise.all to run these checks in parallel with a timeout
			const [isPasswordScreen, isVerificationScreen, isEmailScreen] =
				await Promise.race([
					Promise.all([
						hasText("Enter your password"),
						hasText("Enter your phone number or username"),
						hasText("Sign in to X"),
					]),
					new Promise<boolean[]>((_, reject) =>
						setTimeout(() => reject(new Error("Timeout")), 1000)
					),
				]).catch(() => [false, false, false]);

			if (isPasswordScreen) {
				console.log("Login step check: At password screen (step 4)");
				await this.attemptAutoLogin(4);
				return 4;
			}

			if (isVerificationScreen) {
				console.log(
					"Login step check: At verification screen (step 3)"
				);
				await this.attemptAutoLogin(3);
				return 3;
			}

			if (isEmailScreen) {
				console.log("Login step check: At email entry screen (step 2)");
				await this.attemptAutoLogin(2);
				return 2;
			}

			// Default to browser launched if we can't determine the step
			return 1;
		} catch (error) {
			// Only log error if browser is still initialized
			if (this.isInitialized) {
				console.log(
					"Error determining login step, defaulting to step 1"
				);
			}
			return 1;
		}
	}

	/**
	 * Attempt automatic login entry based on current step using CDP for better background operation
	 * @param currentStep The current login step (2=email, 3=username, 4=password)
	 */
	private async attemptAutoLogin(currentStep: number): Promise<void> {
		if (!this.isAutoLoginEnabled) {
			console.log("Auto login is disabled - skipping automatic entry");
			return;
		}

		if (!this.page) {
			console.log("No page available for auto login");
			return;
		}

		try {
			const loginDetails = settingsService.getLoginDetails();

			if (
				!loginDetails.email ||
				!loginDetails.username ||
				!loginDetails.password
			) {
				console.log("Auto login failed: Missing login details", {
					hasEmail: !!loginDetails.email,
					hasUsername: !!loginDetails.username,
					hasPassword: !!loginDetails.password,
				});
				return;
			}

			console.log(`Attempting auto login for step ${currentStep}`);

			// Create a CDP session for more reliable interaction
			let cdpSession;
			try {
				cdpSession = await this.page.context().newCDPSession(this.page);
			} catch (error) {
				console.error("Failed to create CDP session:", error);
				return;
			}

			switch (currentStep) {
				case 2: // Email Entry
					try {
						console.log('Looking for email input field with autocomplete="username"...');
						
						// First verify the element exists with CDP
						const emailInputExists = await this.detectElementWithCDP('input[autocomplete="username"]');
						
						if (emailInputExists) {
							console.log("✅ Found email input field via CDP, filling with saved email");
							
							// Use traditional Playwright for the input filling as it's more reliable for this
							try {
								const emailInput = await this.page.waitForSelector(
									'input[autocomplete="username"]',
									{ timeout: 3000 }
								);
								
								if (emailInput) {
									await emailInput.fill(loginDetails.email);
									await emailInput.press("Enter");
									console.log("Successfully entered email and pressed Enter");
								}
							} catch (inputError) {
								console.error("❌ Error filling email input:", inputError);
								
								// Fall back to CDP for input if Playwright fails
								try {
									// Use CDP to evaluate JS in the page to fill the form
									await cdpSession.send('Runtime.evaluate', {
										expression: `
											(function() {
												const input = document.querySelector('input[autocomplete="username"]');
												if (input) {
													input.value = "${loginDetails.email}";
													input.dispatchEvent(new Event('input', { bubbles: true }));
													input.dispatchEvent(new Event('change', { bubbles: true }));
													
													// Submit the form
													const form = input.closest('form');
													if (form) form.submit();
													return true;
												}
												return false;
											})()
										`
									});
									
									console.log("Attempted email entry via CDP fallback");
								} catch (cdpError) {
									console.error("❌ CDP fallback for email entry failed:", cdpError);
								}
							}
						} else {
							console.log("❌ Email input field not found via CDP");
						}
					} catch (error) {
						console.error("❌ Error during email entry:", error);
					}
					break;

				case 3: // Verification (Username)
					try {
						console.log('Looking for username input field with data-testid="ocfEnterTextTextInput"...');
						
						// First verify the element exists with CDP
						const usernameInputExists = await this.detectElementWithCDP('input[data-testid="ocfEnterTextTextInput"]');
						
						if (usernameInputExists) {
							console.log("✅ Found username input field via CDP, filling with saved username");
							
							// Use traditional Playwright for the input filling as it's more reliable for this
							try {
								const usernameInput = await this.page.waitForSelector(
									'input[data-testid="ocfEnterTextTextInput"]',
									{ timeout: 3000 }
								);
								
								if (usernameInput) {
									await usernameInput.fill(loginDetails.username);
									await usernameInput.press("Enter");
									console.log("Successfully entered username and pressed Enter");
								}
							} catch (inputError) {
								console.error("❌ Error filling username input:", inputError);
								
								// Fall back to CDP for input if Playwright fails
								try {
									// Use CDP to evaluate JS in the page to fill the form
									await cdpSession.send('Runtime.evaluate', {
										expression: `
											(function() {
												const input = document.querySelector('input[data-testid="ocfEnterTextTextInput"]');
												if (input) {
													input.value = "${loginDetails.username}";
													input.dispatchEvent(new Event('input', { bubbles: true }));
													input.dispatchEvent(new Event('change', { bubbles: true }));
													
													// Submit the form
													const form = input.closest('form');
													if (form) form.submit();
													return true;
												}
												return false;
											})()
										`
									});
									
									console.log("Attempted username entry via CDP fallback");
								} catch (cdpError) {
									console.error("❌ CDP fallback for username entry failed:", cdpError);
								}
							}
						} else {
							console.log("❌ Username input field not found via CDP");
						}
					} catch (error) {
						console.error("❌ Error during username entry:", error);
					}
					break;

				case 4: // Password Entry
					try {
						console.log('Looking for password input field with autocomplete="current-password"...');
						
						// First verify the element exists with CDP
						const passwordInputExists = await this.detectElementWithCDP('input[autocomplete="current-password"]');
						
						if (passwordInputExists) {
							console.log("✅ Found password input field via CDP, filling with saved password");
							
							// Use traditional Playwright for the input filling as it's more reliable for this
							try {
								const passwordInput = await this.page.waitForSelector(
									'input[autocomplete="current-password"]',
									{ timeout: 3000 }
								);
								
								if (passwordInput) {
									await passwordInput.fill(loginDetails.password);
									await passwordInput.press("Enter");
									console.log("Successfully entered password and pressed Enter");
								}
							} catch (inputError) {
								console.error("❌ Error filling password input:", inputError);
								
								// Fall back to CDP for input if Playwright fails
								try {
									// Use CDP to evaluate JS in the page to fill the form
									await cdpSession.send('Runtime.evaluate', {
										expression: `
											(function() {
												const input = document.querySelector('input[autocomplete="current-password"]');
												if (input) {
													input.value = "${loginDetails.password}";
													input.dispatchEvent(new Event('input', { bubbles: true }));
													input.dispatchEvent(new Event('change', { bubbles: true }));
													
													// Submit the form
													const form = input.closest('form');
													if (form) form.submit();
													return true;
												}
												return false;
											})()
										`
									});
									
									console.log("Attempted password entry via CDP fallback");
								} catch (cdpError) {
									console.error("❌ CDP fallback for password entry failed:", cdpError);
								}
							}
						} else {
							console.log("❌ Password input field not found via CDP");
						}
					} catch (error) {
						console.error("❌ Error during password entry:", error);
					}
					break;
			}
		} catch (error) {
			console.error("Error in automatic login attempt:", error);
		}
	}

	/**
	 * Set automatic login mode
	 */
	setAutoLoginMode(enabled: boolean): void {
		this.isAutoLoginEnabled = enabled;
		console.log(`Auto login mode ${enabled ? "enabled" : "disabled"}`);
	}



	/**
	 * Check if currently on search page using CDP for background operation
	 * @returns boolean indicating if we're on a search page
	 */
	private async isOnSearchPage(): Promise<boolean> {
		if (!this.page) return false;
		try {
			// First check URL which doesn't require CDP
			const url = await this.page.url();
			const isSearchUrl = url.includes("/search?q=");
			
			// If DM workflow is active, we only care if we're on a search page
			if (this.isDmWorkflowActive) {
				if (isSearchUrl) {
					// Verify page elements are present using CDP
					const pageElement = 'div[data-testid="primaryColumn"] section[role="region"]';
					const hasPageElements = await this.detectElementWithCDP(pageElement, 2000);
					
					// Check if there are tweets on the page
					const hasTweets = await this.detectElementWithCDP('article[data-testid="tweet"]', 2000);
					
					if (hasPageElements && hasTweets) {
						console.log("Found search page elements for DM workflow via CDP");
						return true;
					}
				}
				return false;
			}
			
			// For regular workflow, check against feed source
			const feedSource = settingsService.getFeedSource();
			const isHomeUrl = (url.includes("twitter.com/home") || url.includes("x.com/home"));
			
			// For home/following feeds, we need to be on the home page
			if ((feedSource === "home" || feedSource === "following") && !isHomeUrl) {
				console.log(`Not on home page for ${feedSource} feed (URL: ${url})`);
				return false;
			}
			
			// For search feed, we need to be on a search page
			if (feedSource === "search" && !isSearchUrl) {
				console.log(`Not on search page for search feed (URL: ${url})`);
				return false;
			}
			
			// Wait for page to stabilize
			await this.page.waitForTimeout(2000);
			
			// Verify page elements are present using CDP - works for both search and timeline
			const pageElement = 'div[data-testid="primaryColumn"] section[role="region"]';
			const hasPageElements = await this.detectElementWithCDP(pageElement, 2000);
			
			// Check if there are tweets on the page
			const hasTweets = await this.detectElementWithCDP('article[data-testid="tweet"]', 2000);
			
			if (isSearchUrl && hasPageElements && hasTweets) {
				console.log("Found search page elements via CDP");
				return true;
			} else if (isHomeUrl && hasTweets) {
				// For home/following feeds, check if we're on the correct tab
				try {
					if (feedSource === "following") {
						const followingTab = await this.page.$('a[href="/home"] span:has-text("Following")');
						if (followingTab) {
							console.log("Found following feed with tweets via CDP");
							return true;
						}
					} else if (feedSource === "home") {
						const forYouTab = await this.page.$('a[href="/home"] span:has-text("For you")');
						if (forYouTab) {
							console.log("Found home feed with tweets via CDP");
							return true;
						}
					}
				} catch (error) {
					console.log("Error checking feed tabs:", error);
					// If we can't check tabs but have tweets, assume we're on the right page
					if (hasTweets) {
						console.log("Found tweets but couldn't verify tab, assuming correct page");
						return true;
					}
				}
			}
			return false;
		} catch (error) {
			console.error("Error checking if on search or home page:", error);
			return false;
		}
	}

	/**
	 * Wait for page with posts to load completely
	 * @param maxWaitTime Maximum time to wait in milliseconds
	 * @returns boolean indicating if page loaded successfully with posts
	 */
	private async waitForPageWithPostsToLoad(
		maxWaitTime: number = 30000
	): Promise<boolean> {
		if (!this.page) return false;

		const startTime = Date.now();
		const checkInterval = 1000; // Check every second

		try {
			const url = await this.page.url();
			const feedSource = settingsService.getFeedSource();
			console.log(`Waiting for page to load with ${feedSource} feed (URL: ${url})...`);

			while (Date.now() - startTime < maxWaitTime) {
				// Check if we're on the appropriate page based on feed source
				if (await this.isOnSearchPage()) {
					// Wait for the tweet feed to be present and have content
					const hasTweets = await this.page
						.waitForSelector('article[data-testid="tweet"]', {
							timeout: 5000,
						})
						.then(() => true)
						.catch(() => false);

					if (hasTweets) {
						console.log(
							`${feedSource} feed loaded successfully with tweets`
						);
						return true;
					}
				}

				// Wait before next check
				await this.page.waitForTimeout(checkInterval);
			}

			console.log("Page load timeout exceeded");
			return false;
		} catch (error) {
			console.error("Error waiting for page with posts to load:", error);
			return false;
		}
	}

	/**
	 * Waits for a profile page to load completely
	 */
	private async waitForProfilePageToLoad(
		maxWaitTime: number = 30000
	): Promise<boolean> {
		if (!this.page) return false;

		try {
			console.log("Waiting for profile page to load...");
			
			// Wait for basic page elements to be present
			await this.page.waitForSelector('main', { timeout: maxWaitTime });
			
			// Wait a bit more for dynamic content to load
			await this.page.waitForTimeout(2000);
			
			console.log("Profile page loaded successfully");
			return true;
		} catch (error) {
			console.error("Error waiting for profile page to load:", error);
			return false;
		}
	}

	/**
	 * Wait for giveaway post page to load completely
	 * @param maxWaitTime Maximum time to wait in milliseconds
	 * @returns boolean indicating if giveaway post page loaded successfully
	 */
	private async waitForGiveawayPostToLoad(
		maxWaitTime: number = 30000
	): Promise<boolean> {
		if (!this.page) return false;

		const startTime = Date.now();
		const checkInterval = 1000; // Check every second

		try {
			const url = await this.page.url();
			console.log(`Waiting for giveaway post page to load (URL: ${url})...`);

			while (Date.now() - startTime < maxWaitTime) {
				// Wait for the giveaway post and its comments to be present
				const hasGiveawayPost = await this.page
					.waitForSelector('article[data-testid="tweet"]', {
						timeout: 5000,
					})
					.then(() => true)
					.catch(() => false);

				if (hasGiveawayPost) {
					console.log("Giveaway post loaded successfully with comments");
					return true;
				}

				// Wait before next check
				await this.page.waitForTimeout(checkInterval);
			}

			console.log("Giveaway post page load timeout exceeded");
			return false;
		} catch (error) {
			console.error("Error waiting for giveaway post page to load:", error);
			return false;
		}
	}

	/**
	 * Redirect based on saved feed source
	 */
	private async redirectToFeed(): Promise<void> {
		try {
			// Check if DM workflow is active and should handle redirection
			if (this.isDmWorkflowActive) {
				// Only redirect if we're not already in the process of redirecting
				if (!this.isRedirecting) {
					console.log("DM workflow is active, redirecting to DM search");
					this.isRedirecting = true;
					try {
						await this.redirectToDmSearch();
					} finally {
						this.isRedirecting = false;
					}
					return;
				} else {
					console.log("Already redirecting in DM workflow, skipping additional redirection");
					return;
				}
			}
			
			// Extract user identity link before redirection
			await this.extractUserIdentityLink();

			// Reset post processing state before navigation
			this.stopGatheringPosts();
			this.postProcessingQueue = [];
			this.postsProcessed = 0;
			this.isProcessingPosts = false;
			this.isGatheringPosts = false;
			this.shouldStopGathering = false;
			this.recentScrollAttemptsWithNoNewPosts = 0; // Reset failed attempts counter
			this.processedPosts.clear();

			// Get the saved feed source
			const feedSource = settingsService.getFeedSource();
			console.log(`Redirecting based on feed source: ${feedSource}`);

			switch (feedSource) {
				case "home":
					// Navigate to home page and select "For you" tab
					console.log("Navigating to home feed (For you)...");
					await this.navigateTo("https://x.com/home");
					
					// Wait for navigation to complete and tabs to appear
					await this.page?.waitForTimeout(2000);
					
					// Click on "For you" tab if it's not already selected
					try {
						// Look for the "For you" tab and click it if found
						const forYouTab = await this.page?.$('a[href="/home"] span:has-text("For you")');
						if (forYouTab) {
							console.log("Clicking 'For you' tab...");
							await forYouTab.click();
							// Wait for content to load after tab selection
							await this.page?.waitForTimeout(1000);
						} else {
							console.log("'For you' tab not found, may already be selected");
						}
					} catch (error) {
						console.error("Error selecting 'For you' tab:", error);
					}
					break;

				case "following":
					// Navigate to home page and select "Following" tab
					console.log("Navigating to following feed...");
					await this.navigateTo("https://x.com/home");
					
					// Wait for navigation to complete and tabs to appear
					await this.page?.waitForTimeout(2000);
					
					// Click on "Following" tab
					try {
						// Look for the "Following" tab and click it
						const followingTab = await this.page?.$('a[href="/home"] span:has-text("Following")');
						if (followingTab) {
							console.log("Clicking 'Following' tab...");
							await followingTab.click();
							// Wait for content to load after tab selection
							await this.page?.waitForTimeout(1000);
						} else {
							console.log("'Following' tab not found, trying alternative selector");
							// Try another approach if the tab isn't found
							const allTabs = await this.page?.$$('a[href="/home"]');
							if (allTabs && allTabs.length > 1) {
								console.log(`Found ${allTabs.length} tabs, trying to click the second one`);
								await allTabs[1].click();
								await this.page?.waitForTimeout(1000);
							}
						}
					} catch (error) {
						console.error("Error selecting 'Following' tab:", error);
					}
					break;

				case "search":
				default:
					// Handle search feed or default to search if unknown feed source
					const keyword = settingsService.getKeywords();
					if (!keyword) {
						console.log("No saved keyword found for search redirection");
						// Default to a general search if no keyword is available
						const defaultKeyword = "the";
						console.log(`Using default keyword "${defaultKeyword}" for search`);
						
						const encodedKeyword = encodeURIComponent(defaultKeyword);
						const searchUrl = `https://x.com/search?q=${encodedKeyword}%20lang%3Aen%20-filter%3Areplies&f=live&src=typed_query`;

						console.log(`Redirecting to search page with default keyword`);
						await this.navigateTo(searchUrl);
					} else {
						const encodedKeyword = encodeURIComponent(keyword);
						const searchUrl = `https://x.com/search?q=${encodedKeyword}%20lang%3Aen%20-filter%3Areplies&f=live&src=typed_query`;

						console.log(`Redirecting to search page for keyword: ${keyword}`);
						await this.navigateTo(searchUrl);
					}
					break;
			}

			// Wait for content to load
			await this.page?.waitForTimeout(2000);
			
			// Check for new posts after navigation completes
			console.log("Checking for new posts after redirection...");
			if (this.isInitialized && this.page) {
				await this.checkForNewPosts();
			}
		} catch (error) {
			console.error("Error redirecting to feed:", error);
			
			// Fallback redirect to ensure the user at least lands on X
			try {
				console.log("Attempting fallback redirect to X home page");
				await this.navigateTo("https://x.com/home");
			} catch (fallbackError) {
				console.error("Even fallback navigation failed:", fallbackError);
			}
		}
	}

	// redirectToSearch method removed as part of redirection logic refactoring

	/**
	 * Check if a post URL has been engaged with (either in current session or stored)
	 * @param postUrl The URL to check
	 * @returns boolean indicating if the post was engaged with
	 */
	private async isPostEngagedWith(postUrl: string): Promise<boolean> {
		// First check the in-memory set
		if (this.processedPosts.has(postUrl)) {
			return true;
		}

		try {
			// Then check the storage file
			if (fs.existsSync(this.processedPostsPath)) {
				const data = fs.readFileSync(this.processedPostsPath, 'utf-8');
				const processedPosts = JSON.parse(data) as { url: string; date: string }[];
				return processedPosts.some(post => post.url === postUrl);
			}
		} catch (error) {
			console.error('Error checking post engagement status:', error);
		}

		return false;
	}

	/**
	 * Check for new posts and add them to processing queue using CDP for background operation
	 * @param isScrollCheck Whether this check is part of a scroll operation
	 */
	private async checkForNewPosts(
		isScrollCheck: boolean = false
	): Promise<void> {
		if (!this.page) return;

		// If we're not doing a scroll check, and we're already gathering posts, skip
		if (!isScrollCheck && this.isGatheringPosts) {
			console.log("Already gathering posts, skipping check");
			return;
		}
		
		// Get engagement count setting with default value
		const defaultEngagementCount = 100;
		const maxPosts = settingsService.getEngagementCount() ?? defaultEngagementCount;
		
		// If we already have enough posts in the queue, skip gathering more
		if (this.postProcessingQueue.length >= maxPosts) {
			console.log(`Already have ${this.postProcessingQueue.length}/${maxPosts} posts in queue, skipping check for new posts`);
			return;
		}

		// Check if we've already reached the engagement target or browser is closed
		if (this.postsProcessed >= maxPosts) {
			console.log(`Already reached engagement target of ${maxPosts} posts, skipping post gathering`);
			return;
		}
		
		// Verify browser is still open and initialized before gathering posts
		if (!this.isInitialized || !this.browser) {
			console.log("Browser is closed or not initialized, skipping post gathering");
			return;
		}
		
		try {
			// Verify we're on the appropriate page before proceeding
			if (!(await this.isOnSearchPage())) {
				// Get current URL for better error logging
				const url = await this.page.url();
				const feedSource = settingsService.getFeedSource();
				console.log(`Not on appropriate page for feed source '${feedSource}' (URL: ${url}), skipping post check`);
				return;
			}

			// If we already have posts in the queue and we're processing, don't add more unless this is a scroll check
			if (!isScrollCheck && this.postProcessingQueue.length > 0 && this.isProcessingPosts) {
				console.log(
					`Already processing posts (${this.postProcessingQueue.length} in queue), skipping check for new posts`
				);
				return;
			}
			
			// Calculate how many more posts we need to reach the target
			const remainingPostsNeeded = maxPosts - this.postsProcessed - this.postProcessingQueue.length;
			console.log(`Need ${remainingPostsNeeded} more posts to reach target of ${maxPosts}`);
			
			// If we already have enough posts queued to reach our target, start processing
			if (remainingPostsNeeded <= 0 && !this.isProcessingPosts && this.postProcessingQueue.length > 0) {
				console.log(`Have enough posts queued to reach target, starting processing`);
				await this.processNextPost();
				return;
			}

			try {
				// Create a CDP session for reliable tweet detection
				const cdpSession = await this.page.context().newCDPSession(this.page);
				
				console.log("Extracting tweet URLs and author information using CDP...");
				
				// Use a direct JavaScript evaluation approach with CDP for more reliable operation
				const tweetData = await cdpSession.send('Runtime.evaluate', {
					expression: `
						(function() {
							// Find all tweet articles
							const tweetArticles = document.querySelectorAll('article[data-testid="tweet"]');
							console.log("Found " + tweetArticles.length + " tweet articles");
							
							// Extract URLs and author information from tweet articles
							const tweetData = [];
							tweetArticles.forEach(article => {
								// Look for the time element, which is always present in tweets
								const timeElement = article.querySelector('time');
								if (timeElement) {
									// The parent of the time element is the permalink anchor
									const anchorElement = timeElement.closest('a');
									if (anchorElement && anchorElement.href) {
										// Get the author's identity link
										const authorDiv = article.querySelector('div[data-testid="User-Name"]');
										const authorLink = authorDiv ? authorDiv.querySelector('a')?.getAttribute('href') : null;
										
										tweetData.push({
											url: anchorElement.href,
											authorLink: authorLink
										});
									}
								}
							});
							
							console.log("Extracted " + tweetData.length + " tweet data entries");
							return tweetData;
						})()
					`,
					returnByValue: true,
					awaitPromise: false
				});
				
				// Extract tweets from result
				const newPosts: { url: string; authorLink: string | null }[] = tweetData.result.value || [];
				
				console.log(`Extracted ${newPosts.length} tweet data entries using CDP script`);

				// Get user's identity link for comparison
				const userIdentityLink = this.getUserIdentityLink();
				console.log("Current user identity link:", userIdentityLink);

				// Add new unique posts to the queue if they haven't been processed
				for (const post of newPosts) {
					// Skip if we couldn't get the author link
					if (!post.authorLink) {
						console.log("Skipping post - could not determine author:", post.url);
						continue;
					}

					// Skip if the post is from the current user
					if (post.authorLink === userIdentityLink) {
						console.log("Skipping post - authored by current user:", post.url);
						continue;
					}

					// Check if post has been engaged with before
					const isEngaged = await this.isPostEngagedWith(post.url);
					if (!isEngaged && !this.postProcessingQueue.includes(post.url)) {
						console.log(
							"Adding new unprocessed post to queue:",
							post.url
						);
						this.postProcessingQueue.push(post.url);

						// If we have enough posts, stop adding more
						if (this.postProcessingQueue.length >= maxPosts) {
							console.log(
								`Reached target of ${maxPosts} posts in queue`
							);
							this.shouldStopGathering = true;
							
							// Start processing if we have posts and aren't already processing
							if (!this.isProcessingPosts && this.postProcessingQueue.length > 0) {
								await this.processNextPost();
							}
							break;
						}
					} else {
						console.log("Skipping already engaged or queued post:", post.url);
					}
				}

				// Only initiate scrolling if this is not a scroll check and we need more posts
				if (!isScrollCheck && this.postProcessingQueue.length < maxPosts) {
					// Verify browser is still open and we have not reached the engagement limit before starting post gathering
					const isOpen = await this.isBrowserOpen().catch(() => false);
					if (!isOpen || !this.isInitialized || !this.browser || this.postsProcessed >= maxPosts) {
						console.log("Browser closed or engagement limit reached, skipping post gathering");
						return;
					}

					console.log(
						`Need more posts (${this.postProcessingQueue.length}/${maxPosts}), initiating scroll gathering...`
					);
					await this.startGatheringPosts(maxPosts);
				}
			} catch (error) {
				console.error("Error checking for new posts with CDP:", error);
			}
		} catch (error) {
			console.error("Error checking for new posts:", error);
		}
	}

	/**
	 * Start the post gathering process
	 * @param targetPostCount The number of posts we want to gather
	 */
	private async startGatheringPosts(targetPostCount: number): Promise<void> {
		// Single check for browser closure or processing completion 
		if (!this.isInitialized || !this.browser) {
			console.log("Browser closed, cannot start gathering posts");
			return;
		}

		if (this.isGatheringPosts) {
			console.log("Already gathering posts, skipping");
			return;
		}
		
		// Calculate how many more posts we need to reach the target
		const remainingPostsNeeded = targetPostCount - this.postsProcessed - this.postProcessingQueue.length;
		
		if (remainingPostsNeeded <= 0) {
			console.log(`Already have enough posts to reach the target of ${targetPostCount}, starting processing`);
			if (!this.isProcessingPosts && this.postProcessingQueue.length > 0) {
				await this.processNextPost();
			}
			return;
		}
		
		console.log(`Starting to gather ${remainingPostsNeeded} more posts to reach target of ${targetPostCount}`);

		try {
			this.isGatheringPosts = true;
			this.shouldStopGathering = false;
			this.recentScrollAttemptsWithNoNewPosts = 0; // Reset failed attempts counter when starting fresh
			await this.scrollForPosts(targetPostCount);
		} catch (error) {
			console.error("Error in post gathering process:", error);
		} finally {
			this.isGatheringPosts = false;
			this.shouldStopGathering = false;

			// Start processing if we have posts and aren't already processing
			if (this.isInitialized && !this.isProcessingPosts && this.postProcessingQueue.length > 0) {
				await this.processNextPost();
			}
		}
	}

	/**
	 * Scroll the page to gather more posts
	 * @param targetPostCount The number of posts we want to gather
	 */
	private async scrollForPosts(targetPostCount: number): Promise<void> {
		if (!this.page || !this.isInitialized) {
			console.log("Browser closed or not initialized, cannot scroll for posts");
			return;
		}

		try {
			const maxScrollAttempts = 100; // Prevent infinite scrolling
			let scrollAttempts = 0;
			let lastPostCount = this.postProcessingQueue.length;
			let noNewPostsCount = 0;

			// Calculate how many more posts we actually need based on processed count
			const postsNeeded = targetPostCount - this.postsProcessed - this.postProcessingQueue.length;
			const adjustedTarget = this.postProcessingQueue.length + Math.max(0, postsNeeded);
			
			console.log(`Need ${postsNeeded} more posts to reach target of ${targetPostCount} (adjusted queue target: ${adjustedTarget})`);

			while (
				!this.shouldStopGathering &&
				scrollAttempts < maxScrollAttempts &&
				this.isInitialized &&
				this.postProcessingQueue.length < adjustedTarget
			) {
				console.log(
					`Scrolling for more posts (${this.postProcessingQueue.length}/${adjustedTarget})`
				);

				// Scroll down
				await this.page.evaluate(() => {
					window.scrollBy(0, window.innerHeight);
				});

				// Wait for potential new posts to load
				await this.page.waitForTimeout(1000);

				// Check for new posts after scrolling
				await this.checkForNewPosts(true);

				// Check if we found any new posts
				if (this.postProcessingQueue.length === lastPostCount) {
					noNewPostsCount++;
					// If we haven't found new posts in 3 consecutive attempts, stop scrolling
					if (noNewPostsCount >= 3) {
						console.log(
							"No new posts found after 3 scroll attempts, stopping scroll"
						);
						// Update the class-level counter for tracking consecutive failed attempts
						this.recentScrollAttemptsWithNoNewPosts = 3;
						break;
					}
				} else {
					noNewPostsCount = 0;
					// Reset the class-level counter when we find new posts
					this.recentScrollAttemptsWithNoNewPosts = 0;
				}

				lastPostCount = this.postProcessingQueue.length;
				scrollAttempts++;
			}

			if (scrollAttempts >= maxScrollAttempts) {
				console.log(
					`Reached maximum scroll attempts (${maxScrollAttempts})`
				);
			} else if (noNewPostsCount >= 3) {
				console.log("Scroll stopped due to no new posts after 3 consecutive attempts");
				// Terminate workflow if we can't find any new posts after 3 consecutive attempts
				if (this.postProcessingQueue.length === 0) {
					// Get engagement count setting with default value
					const defaultEngagementCount = 100;
					const maxPosts = settingsService.getEngagementCount() ?? defaultEngagementCount;
					
					console.log(`No new posts found after 3 consecutive scroll attempts. Processed ${this.postsProcessed}/${maxPosts} posts before terminating.`);
					console.log("Terminating workflow due to lack of new content.");
					
					// Even if we haven't reached our target, close the browser
					await this.closeBrowser();
					return;
				} else {
					console.log("Starting post processing with available posts");
				}
			}

			// Start processing if we have posts and aren't already processing
			if (this.isInitialized && !this.isProcessingPosts && this.postProcessingQueue.length > 0) {
				await this.processNextPost();
			} else if (this.postProcessingQueue.length === 0) {
				// Get engagement count setting with default value
				const defaultEngagementCount = 100;
				const maxPosts = settingsService.getEngagementCount() ?? defaultEngagementCount;
				
				// Only close browser if we've reached our target
				if (this.postsProcessed >= maxPosts) {
					console.log(`No posts found to process after scrolling, target reached (${this.postsProcessed}/${maxPosts}), treating as completion`);
					await this.closeBrowser();
				} else {
					console.log(`No new posts found after scrolling but only processed ${this.postsProcessed}/${maxPosts} posts`);
					console.log("Redirecting to feed to try finding more posts...");
					// Reset gathering state
					this.shouldStopGathering = false;
					this.isGatheringPosts = false;
					// Redirect to feed to find fresh posts
					await this.redirectToFeed();
				}
			}
		} catch (error) {
			console.error("Error scrolling for posts:", error);
		}
	}

	/**
	 * Stop the post gathering process
	 */
	private stopGatheringPosts(): void {
		if (this.isGatheringPosts) {
			console.log("Stopping post gathering process");
			this.shouldStopGathering = true;
		}
	}

	/**
	 * Read post content from tweet text container
	 * @param page The page to read content from
	 * @returns The post content as a string
	 */
	private async readPostContent(page: Page): Promise<string> {
		try {
			// Get all text content from spans within the tweet text container
			const content = await page.evaluate(() => {
				const tweetContainer = document.querySelector(
					'[data-testid="tweetText"]'
				);
				if (!tweetContainer) return "";

							// Get all span elements within the container
			const spans = tweetContainer.querySelectorAll("span");
			let text = "";
			let wordCount = 0;
			let charCount = 0;

			// Helper function to decode text properly
			const decodeText = (text: string): string => {
				// First decode HTML entities
				const textarea = document.createElement("textarea");
				textarea.innerHTML = text;
				let decoded = textarea.value;

				// Then handle specific Unicode characters
				decoded = decoded
					// Handle apostrophes and quotes
					.replace(/[\u2018\u2019\u201A\u201B\u2032\u2035]/g, "'")
					.replace(/[\u201C\u201D\u201E\u201F\u2033\u2036]/g, '"')
					// Handle dashes and hyphens
					.replace(/[\u2013\u2014]/g, "-")
					// Handle ellipsis
					.replace(/\u2026/g, "...")
					// Handle pound sign
					.replace(/[\u00A3]/g, "£")
					// Handle other special characters
					.replace(/[\u00A0]/g, " ") // non-breaking space
					.replace(/[\u00AD]/g, "-") // soft hyphen
					// Handle any other non-ASCII characters that should be preserved
					.replace(/[^\x20-\x7E\u00A3£$€¥]/g, (ch) => {
						// Preserve common currency symbols and some special characters
						if (/[£$€¥]/.test(ch)) return ch;
						// Replace other non-ASCII with closest ASCII equivalent or remove
						return " ";
					});

				return decoded;
			};

			// Concatenate text from spans until we reach 50 words or 300 characters
			for (const span of spans) {
				// Skip if the span is within a link
				if (span.closest("a")) continue;

				// Get the text and decode it
				const spanText = span.textContent || "";
				const decodedText = decodeText(spanText);

				// Split into words and filter out empty strings
				const words = decodedText
					.trim()
					.split(/\s+/)
					.filter(
						(word) =>
							word &&
							!word.startsWith("http") &&
							!word.startsWith("https")
					);

				// Add words until we reach the word limit or character limit
				for (const word of words) {
					if (wordCount >= 50 || charCount >= 300) break;
					// Only add the word if it's not a URL
					if (!word.includes("://")) {
						const wordWithSpace = word + " ";
						// Check if adding this word would exceed the character limit
						if (charCount + wordWithSpace.length > 300) break;
						
						text += wordWithSpace;
						wordCount++;
						charCount += wordWithSpace.length;
					}
				}

				if (wordCount >= 50 || charCount >= 300) break;
			}

				return text.trim();
			});

			return content;
		} catch (error) {
			console.error("Error reading post content:", error);
			return "";
		}
	}

	/**
	 * Generate a comment using the Supabase edge function
	 * @param postContent The content of the post to generate a comment for
	 * @returns The generated comment
	 */
	private async generateComment(postContent: string): Promise<string> {
		try {
			// Use hardcoded Supabase credentials instead of environment variables
			const supabaseUrl = "https://jliatlqovqdgqpolasdj.supabase.co";
			const supabaseAnonKey = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImpsaWF0bHFvdnFkZ3Fwb2xhc2RqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NDUxODgzMDUsImV4cCI6MjA2MDc2NDMwNX0.6VrcB1mFVzQNxPQrwtADu_X5VMYdcb55zFnD-WeM0NE";

			// Get the secret key from storage
			const secretKey = this.getSecretKeyFromStorage();
			if (!secretKey) {
				throw new Error("Secret key not found in storage");
			}

			// Get comment style from localStorage if available
			let commentStyle = null;
			try {
				// Use BrowserWindow to access localStorage from the main process
				const { BrowserWindow } = require('electron');
				const windows = BrowserWindow.getAllWindows();
				
				if (windows.length > 0) {
					// Get the comment style from localStorage in the renderer process
					commentStyle = await windows[0].webContents.executeJavaScript(
						"localStorage.getItem('x_comment_style')"
					);
					console.log("Retrieved comment style from localStorage:", commentStyle);
				}
			} catch (storageError) {
				console.error("Error getting comment style from localStorage:", storageError);
			}

			console.log("Calling comment generation function...");
			
			// Create temporary supabase client
			const { createClient } = await import('@supabase/supabase-js');
			const supabase = createClient("https://jliatlqovqdgqpolasdj.supabase.co", "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImpsaWF0bHFvdnFkZ3Fwb2xhc2RqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NDUxODgzMDUsImV4cCI6MjA2MDc2NDMwNX0.6VrcB1mFVzQNxPQrwtADu_X5VMYdcb55zFnD-WeM0NE");
			
			// Prepare request body with optional style_text
			const requestBody: { 
				secret_key: string; 
				post_text: string; 
				style_text?: string 
			} = {
				secret_key: secretKey,
				post_text: postContent,
			};
			
			// Add style_text if it exists
			if (commentStyle) {
				requestBody.style_text = commentStyle;
			}
			
			// Call the edge function to generate a comment
			const { data, error } = await supabase.functions.invoke(
				"comment-generation",
				{
					body: requestBody,
				}
			);

			if (error) {
				// Check if error is related to no credits left
				if (error.message && error.message.includes("credits") || 
				    error.message && error.message.includes("non-2xx status code")) {
					console.error("Credits exhausted or subscription issue detected");
					throw new Error(`Credits exhausted: ${error.message}`);
				}
				throw new Error(`Comment generation failed: ${error.message}`);
			}

			if (!data || !data.comment) {
				throw new Error("No comment data received from the server");
			}

			// Extract the generated comment
			const generatedComment = data.comment;
			console.log("Generated comment:", generatedComment);
			
			// Emit event to update remaining credits in the UI
			this.notifyCreditsUpdate(secretKey);
			
			return generatedComment;
		} catch (error) {
			console.error("Error generating comment:", error);
			throw error;
		}
	}

	/**
	 * Get the secret key from storage
	 */
	private getSecretKeyFromStorage(): string | null {
		// First try to get it from our service storage
		const secretKey = this.getStorageValue('secretKey');
		if (secretKey) {
			return secretKey;
		}
		
		// If not found, return null
		console.warn('Secret key not found in service storage');
		return null;
	}
	
	/**
	 * Notify the renderer process to update the remaining persona credits display
	 */
	private notifyPersonaCreditsUpdate(secretKey: string): void {
		try {
			// Use BrowserWindow instead of page.evaluate to dispatch the event in the main window
			const { BrowserWindow } = require('electron');
			const windows = BrowserWindow.getAllWindows();
			
			if (windows.length > 0) {
				// Send to the main window
				const mainWindow = windows[0];
				// Use a more reliable approach without string interpolation for the secretKey
				mainWindow.webContents.executeJavaScript(`
					(function() {
						const secretKey = ${JSON.stringify(secretKey)};
						console.log("Updating persona credits with key:", secretKey.substring(0, 5) + "...");
						
						// Force a validateAndDisplaySecretKey call directly - this handles updating persona credits
						if (typeof validateAndDisplaySecretKey === 'function') {
							console.log("Calling validateAndDisplaySecretKey to update persona credits");
							validateAndDisplaySecretKey(secretKey);
							return true;
						} else {
							console.warn("validateAndDisplaySecretKey function not found");
							return false;
						}
					})();
				`).then((result: boolean) => {
					console.log("Persona credits update status:", result ? "Success" : "Failed");
				}).catch((err: Error) => {
					console.error("Error executing persona credits update script:", err);
				});
			} else {
				console.warn("No windows found to notify about persona credits update");
			}
		} catch (error) {
			console.error("Error notifying persona credits update:", error);
		}
	}

	/**
	 * Notify the renderer process to update the remaining credits display for both comments and DMs
	 */
	private notifyCreditsUpdate(secretKey: string): void {
		try {
			// Use BrowserWindow instead of page.evaluate to dispatch the event in the main window
			const { BrowserWindow } = require('electron');
			const windows = BrowserWindow.getAllWindows();
			
			if (windows.length > 0) {
				// Send to the main window
				const mainWindow = windows[0];
				// Use a more reliable approach without string interpolation for the secretKey
				mainWindow.webContents.executeJavaScript(`
					(function() {
						const secretKey = ${JSON.stringify(secretKey)};
						console.log("Updating credits with key:", secretKey.substring(0, 5) + "...");
						
						// Force a validateAndDisplaySecretKey call directly - this handles updating both comment and DM credits
						if (typeof validateAndDisplaySecretKey === 'function') {
							console.log("Calling validateAndDisplaySecretKey to update credits");
							validateAndDisplaySecretKey(secretKey);
							return true;
						} else {
							console.warn("validateAndDisplaySecretKey function not found");
							return false;
						}
					})();
				`).then((result: boolean) => {
					console.log("Credits update status:", result ? "Success" : "Failed");
				}).catch((err: Error) => {
					console.error("Error executing credits update script:", err);
				});
			} else {
				console.warn("No windows found to notify about credits update");
			}
		} catch (error) {
			console.error("Error notifying credits update:", error);
		}
	}

	/**
	 * Process the next post in the queue
	 */
	private async processNextPost(): Promise<void> {
		if (!this.browser || !this.context) {
			this.isProcessingPosts = false;
			return;
		}

		// If queue is empty, check if we've reached our target
		if (this.postProcessingQueue.length === 0) {
			// Get engagement count setting with default value
			const defaultEngagementCount = 100;
			const maxPosts = settingsService.getEngagementCount() ?? defaultEngagementCount;
			
			// If we've reached our target, treat as completion
			if (this.postsProcessed >= maxPosts) {
				console.log(`Post processing queue is empty and target reached (${this.postsProcessed}/${maxPosts}), treating as completion`);
				this.isProcessingPosts = false;
				await this.closeBrowser();
				return;
			} else {
				console.log(`Post processing queue is empty but only processed ${this.postsProcessed}/${maxPosts} posts. Gathering more...`);
				this.isProcessingPosts = false;
				// Reset gathering state to allow more posts to be gathered
				this.shouldStopGathering = false;
				this.isGatheringPosts = false;
				// Start gathering new posts
				await this.checkForNewPosts();
				return;
			}
		}

		this.isProcessingPosts = true;

		try {
			// Explicitly check if browser is still open and accessible before proceeding
			const isBrowserStillOpen = await this.isBrowserOpen();
			if (!isBrowserStillOpen) {
				console.log("Browser appears to be closed, stopping post processing");
				this.isProcessingPosts = false;
				this.isPostTabActive = false;
				return;
			}

			// Get engagement count setting with default value
			const defaultEngagementCount = 100;
			const maxPosts =
				settingsService.getEngagementCount() ?? defaultEngagementCount;

			// Get next post URL
			const postUrl = this.postProcessingQueue.shift();
			if (!postUrl) {
				this.isProcessingPosts = false;
				return;
			}

			console.log(
				`Processing post ${this.postsProcessed + 1}/${maxPosts}:`,
				postUrl
			);

			// Set flag that we're viewing a post
			this.isPostTabActive = true;

			// Open post in new tab with additional error handling
			let newPage;
			try {
				// Double-check browser is still open right before creating a new tab
				if (!this.browser || !this.context || !await this.isBrowserOpen()) {
					console.log("Browser closed detection during tab creation");
					this.isProcessingPosts = false;
					this.isPostTabActive = false;
					return;
				}
				
				newPage = await this.context.newPage();
			} catch (tabError) {
				console.error("Failed to create new tab - browser may be closed:", tabError);
				this.isProcessingPosts = false;
				this.isPostTabActive = false;
				return;
			}

			// Proceed with navigation and processing with robust error handling
			try {
				await newPage.goto(postUrl);

				// Variable to store post content
				let postContent = "";

				// Wait for post content to load and read it
				try {
					await newPage.waitForSelector('[data-testid="tweetText"]', {
						timeout: 5000,
					});
					postContent = await this.readPostContent(newPage);
					console.log("Processed post content:", postContent);

					// Skip posts with less than 5 words
					const wordCount = postContent.trim().split(/\s+/).length;
					if (wordCount < 5) {
						console.log(`Skipping post - content too short (${wordCount} words):`, postUrl);
						// Close the tab safely
						try {
							if (newPage) {
								await newPage.close();
							}
						} catch (closeError) {
							console.log("Error closing tab - browser may already be closed:", closeError);
						}
						
						// Mark this post as processed in storage to avoid re-processing it
						this.processedPosts.add(postUrl);
						this.saveProcessedPost(postUrl);
						
						// Don't increment the processed counter for skipped posts
						console.log(`Posts processed: ${this.postsProcessed}/${maxPosts} (skipped short post not counted)`);
						
						// Reset post tab flag
						this.isPostTabActive = false;
						
						// Process next post if any left in queue
						if (this.postProcessingQueue.length > 0) {
							await this.processNextPost();
						} else {
							// If queue is empty but we haven't reached our target, start gathering more posts
							if (this.postsProcessed < maxPosts) {
								console.log(`Queue empty but only processed ${this.postsProcessed}/${maxPosts} posts. Gathering more...`);
								this.isProcessingPosts = false;
								// Reset gathering state to allow more posts to be gathered
								this.shouldStopGathering = false;
								this.isGatheringPosts = false;
								// Start gathering new posts
								await this.checkForNewPosts();
							} else {
								this.isProcessingPosts = false;
							}
						}
						return;
					}
				} catch (contentError) {
					console.log(
						"Post content not found or reading failed:",
						contentError
					);
					// We'll still continue with an empty post content
				}

				// Wait for comment box and enter generated comment text
				try {
					// Wait for comment box to appear
					const commentBox = await newPage.waitForSelector(
						'div[data-testid="tweetTextarea_0"]',
						{ timeout: 5000 }
					);
					
					if (commentBox) {
						// Generate comment using Supabase edge function
						try {
							// Generate a comment
							const generatedComment = await this.generateComment(postContent);
							
							// Fill the comment box with the generated comment
							await commentBox.fill(generatedComment);
							console.log("Comment entered successfully");
							
							// Submit the comment by either pressing Enter or clicking the reply button
							try {
								console.log("Attempting to submit the comment...");
								
								// First try to click the reply button using CDP for reliability
								const cdpSession = await newPage.context().newCDPSession(newPage);
								
								// Execute script to find and click the reply button using CDP
								await cdpSession.send('Runtime.evaluate', {
									expression: `
										(function() {
											// Try to find the reply button
											const replyButton = document.querySelector('[data-testid="tweetButtonInline"]');
											if (replyButton) {
												console.log("Found reply button via CDP, clicking it...");
												replyButton.click();
												return true;
											}
											
											// If button not found, try to press Enter on the comment box
											const commentBox = document.querySelector('div[data-testid="tweetTextarea_0"]');
											if (commentBox) {
												console.log("Reply button not found, attempting to press Enter via CDP...");
												// Create and dispatch an Enter key event
												const enterEvent = new KeyboardEvent('keydown', {
													bubbles: true,
													cancelable: true,
													key: 'Enter',
													code: 'Enter',
													keyCode: 13
												});
												commentBox.dispatchEvent(enterEvent);
												return true;
											}
											
											return false;
										})()
									`
								});								
								
								// Wait for 1 second for the comment to be submitted
								await newPage.waitForTimeout(1000);
								
								// Since CDP method didn't throw an error, assume success
								console.log("Comment submitted successfully via CDP method");
							} catch (submitError) {
								console.error("Error submitting comment:", submitError);
								
								// Try fallback methods only if CDP method failed
								console.log("CDP submission failed, trying fallback methods");
								try {
									// Try pressing Enter directly as a fallback
									// await commentBox.press('Enter');
									
									// Also try clicking the reply button directly as a last resort
									const replyButton = await newPage.waitForSelector(
										'[data-testid="tweetButtonInline"]',
										{ timeout: 3000 }
									);
									if (!replyButton) {
										throw new Error("Reply button not found");
									}
									await replyButton.click();
								} catch (fallbackError) {
									console.log("Fallback submission methods failed:", fallbackError);
								}
							}
						} catch (generationError) {
							// Check if the error is related to credits being exhausted
							const errorMsg = generationError instanceof Error ? generationError.message : String(generationError);
							console.error("Error generating comment:", generationError);
							
							// Close tab if it's still open
							try {
								if (newPage) {
									await newPage.close().catch(() => {}); // Ignore errors during close
								}
							} catch {
								// Ignore any errors during cleanup
							}
							
							// Reset processing flags
							this.isProcessingPosts = false;
							this.isPostTabActive = false;
							
							// Close the browser
							await this.closeBrowser();
							return;
						}
					}
				} catch (commentError) {
					console.log(
						"Comment box not found or interaction failed:",
						commentError
					);
				}

				// Wait for specified duration
				await new Promise((resolve) =>
					setTimeout(resolve, this.POST_VIEW_DURATION_MS)
				);

				// Close the tab safely
				try {
					if (newPage) {
						await newPage.close();
					}
				} catch (closeError) {
					console.log("Error closing tab - browser may already be closed:", closeError);
					// Don't throw since we're already in cleanup mode
				}

				// Reset post tab flag
				this.isPostTabActive = false;

				// Now that we've successfully engaged with the post, mark it as processed
				this.processedPosts.add(postUrl);
				this.saveProcessedPost(postUrl);

				// Increment counter for successfully processed post
				this.postsProcessed++;
				console.log(`Posts successfully processed: ${this.postsProcessed}/${maxPosts}`);

				// Check if we've reached the target
				if (this.postsProcessed >= maxPosts) {
					console.log(
						`Reached engagement target of ${maxPosts} posts. Closing browser...`
					);
					await this.closeBrowser();
					return;
				}

				// Verify browser is still open before processing the next post
				if (!await this.isBrowserOpen()) {
					console.log("Browser closed during post processing, stopping further processing");
					this.isProcessingPosts = false;
					return;
				}

				// Process next post if any left in queue
				if (this.postProcessingQueue.length > 0) {
					await this.processNextPost();
				} else {
					// Get engagement count setting with default value
					const defaultEngagementCount = 100;
					const maxPosts = settingsService.getEngagementCount() ?? defaultEngagementCount;
					
					// Only treat as completion if target reached
					if (this.postsProcessed >= maxPosts) {
						console.log(`Post processing queue is empty and target reached (${this.postsProcessed}/${maxPosts}), treating as completion`);
						this.isProcessingPosts = false;
						await this.closeBrowser();
						return;
					} else {
						// Check if we had 3 consecutive no-new-posts scrolls recently
						if (this.recentScrollAttemptsWithNoNewPosts >= 3) {
							console.log(`Post processing queue is empty and recent scroll attempts found no new posts (${this.postsProcessed}/${maxPosts} posts processed)`);
							console.log("Terminating workflow due to lack of new content after multiple attempts.");
							this.isProcessingPosts = false;
							await this.closeBrowser();
							return;
						} else {
							console.log(`Post processing queue is empty but only processed ${this.postsProcessed}/${maxPosts} posts. Starting post gathering again...`);
							this.isProcessingPosts = false;
							// Reset gathering state to allow more posts to be gathered
							this.shouldStopGathering = false;
							this.isGatheringPosts = false;
							// Start gathering new posts
							await this.checkForNewPosts();
							return;
						}
					}
				}
			} catch (error) {
				console.error("Error processing post:", error);
				
				// Try to close the tab if it's still open
				try {
					if (newPage) {
						await newPage.close().catch(() => {}); // Ignore errors during close
					}
				} catch {
					// Ignore any errors during cleanup
				}
				
				this.isProcessingPosts = false;
				this.isPostTabActive = false; // Reset flag on error
			}
		} catch (error) {
			console.error("Unhandled error in post processing:", error);
			this.isProcessingPosts = false;
			this.isPostTabActive = false; // Reset flag on error
		}
	}

	/**
	 * Detect DOM elements using CDP, which works even when the browser is in the background
	 * @param selector The CSS selector to find
	 * @param timeout Optional timeout in milliseconds
	 * @returns True if element exists, false otherwise
	 */
	private async detectElementWithCDP(selector: string, timeout: number = 3000): Promise<boolean> {
		if (!this.page) return false;
		
		try {
			// Set up a timeout
			const timeoutPromise = new Promise<boolean>((_, reject) => {
				setTimeout(() => reject(new Error("CDP detection timeout")), timeout);
			});
			
			// CDP detection
			const detectionPromise = async (): Promise<boolean> => {
				try {
					// Create CDP session
					const cdpSession = await this.page!.context().newCDPSession(this.page!);
					
					// Get document node
					const {root} = await cdpSession.send('DOM.getDocument', {
						depth: 1  // Just get the document root
					});
					
					// Find element by selector
					const {nodeId} = await cdpSession.send('DOM.querySelector', {
						nodeId: root.nodeId,
						selector: selector
					});
					
					// If nodeId is 0, element wasn't found
					return nodeId !== 0;
				} catch (error) {
					console.error("CDP element detection error:", error);
					return false;
				}
			};
			
			// Race the detection against timeout
			return await Promise.race([
				detectionPromise(),
				timeoutPromise
			]);
		} catch (error) {
			console.error(`Error detecting element '${selector}' with CDP:`, error);
			return false;
		}
	}

	/**
	 * Check for login form elements using CDP
	 * This is used by the heartbeat to check for login elements even when the browser is in background
	 */
	private async checkForLoginElementsWithCDP(): Promise<void> {
		if (!this.isAutoLoginEnabled || !this.page) return;
		
		try {
			console.log("Auto-login enabled, checking for input fields with CDP...");
			
			// Get current URL for context
			let url = "";
			try {
				url = await this.page.url();
				console.log("Current page URL:", url);
			} catch (error) {
				console.log("Could not get page URL, browser may be closing");
				return;
			}
			
			// Check for email input field
			const emailInput = await this.detectElementWithCDP('input[autocomplete="username"]');
			console.log("Email input field present (CDP):", emailInput);
			
			// Check for username verification input 
			const usernameInput = await this.detectElementWithCDP('input[data-testid="ocfEnterTextTextInput"]');
			console.log("Username verification input present (CDP):", usernameInput);
			
			// Check for password input
			const passwordInput = await this.detectElementWithCDP('input[autocomplete="current-password"]');
			console.log("Password input field present (CDP):", passwordInput);
			
			// Attempt login based on detected fields
			if (emailInput) {
				console.log("🔍 Found email input field via CDP - attempting auto-fill");
				await this.attemptAutoLogin(2);
			} else if (usernameInput) {
				console.log("🔍 Found username verification input via CDP - attempting auto-fill");
				await this.attemptAutoLogin(3);
			} else if (passwordInput) {
				console.log("🔍 Found password input field via CDP - attempting auto-fill");
				await this.attemptAutoLogin(4);
			} else {
				console.log("No input fields found for auto-fill (CDP check)");
			}
		} catch (error) {
			console.log("CDP auto-login check error:", error);
		}
	}

	/**
	 * Get the user's identity link
	 * @returns The user's identity link or null if not found
	 */
	getUserIdentityLink(): string | null {
		return this.userIdentityLink;
	}

	/**
	 * Get the saved giveaway post URL
	 * @returns The saved giveaway post URL or null if not found
	 */
	private getGiveawayPostUrl(): string | null {
		const url = settingsService.getGiveawayPostUrl();
		return url || null;
	}

	/**
	 * Get the saved giveaway reply template
	 * @returns The saved reply template
	 */
	private getGiveawayReplyTemplate(): string {
		return settingsService.getGiveawayReplyTemplate();
	}

	/**
	 * Get the saved giveaway follow-up message template
	 * @returns The saved follow-up message template
	 */
	private getGiveawayFollowUpMessage(): string {
		return settingsService.getGiveawayFollowUpMessage();
	}

	/**
	 * Get the saved giveaway target count
	 * @returns The target number of giveaway DMs to send
	 */
	private getGiveawayTargetCount(): number {
		return settingsService.getGiveawayTargetCount();
	}

	/**
	 * Get the persona profile link from storage service
	 */
	private getPersonaProfileLink(): string | null {
		try {
			// Try to get from browser storage if available
			const storedValue = this.getStorageValue('persona_profile_link');
			return storedValue || null;
		} catch (error) {
			console.error("Error getting persona profile link:", error);
			return null;
		}
	}

	/**
	 * Get the persona posts count from storage service
	 */
	private getPersonaPostsCount(): number {
		try {
			// Try to get from browser storage, default to 20
			const storedValue = this.getStorageValue('persona_posts_count');
			return storedValue ? parseInt(storedValue.toString()) : 20;
		} catch (error) {
			console.error("Error getting persona posts count:", error);
			return 20;
		}
	}

	/**
	 * Extract and save the user's identity link from the profile link
	 */
	private async extractUserIdentityLink(): Promise<void> {
		if (!this.page) return;

		try {
			// Wait for the profile link to be present
			const profileLink = await this.page.waitForSelector('[data-testid="AppTabBar_Profile_Link"]', {
				timeout: 5000
			});

			if (profileLink) {
				// Get the href attribute
				const href = await profileLink.getAttribute('href');
				if (href) {
					this.userIdentityLink = href;
					console.log('User identity link extracted:', this.userIdentityLink);
				}
			}
		} catch (error) {
			console.error('Error extracting user identity link:', error);
		}
	}

	/**
	 * Check if we should redirect from the current page based on desired feed settings
	 * @returns true if redirection is needed, false otherwise
	 */
	private async shouldRedirectFromCurrentPage(): Promise<boolean> {
		if (!this.page) return false;
		
		try {
			// Don't redirect if already in the process of redirecting
			if (this.isRedirecting) {
				console.log("Already redirecting, skipping additional redirection");
				return false;
			}
			
			// For DM workflow, only redirect if we're not on a search page
			if (this.isDmWorkflowActive) {
				// Check if we're already on a search page
				const url = await this.page.url();
				if (url?.includes("/search?q=")) {
					// If we're already on a search page, no need to redirect
					console.log("Already on search page for DM workflow, no redirection needed");
					return false;
				}
				// Only redirect if not on search page
				console.log("Not on search page for DM workflow, redirection needed");
				return true;
			}
			
			// For Giveaway workflow, check if we're on the correct giveaway post
			if (this.isGiveawayWorkflowActive) {
				const currentUrl = await this.page.url();
				const giveawayPostUrl = this.getGiveawayPostUrl();
				
				if (giveawayPostUrl && currentUrl === giveawayPostUrl) {
					// Already on the correct giveaway post, no redirection needed
					return false;
				}
				
				// Need to redirect to the giveaway post
				return true;
			}
			
			// For Persona workflow, check if we're on the correct profile page
			if (this.isPersonaWorkflowActive) {
				const currentUrl = await this.page.url();
				const personaProfileLink = this.getPersonaProfileLink();
				
				if (personaProfileLink && currentUrl.includes(personaProfileLink.replace('https://x.com', '').replace('https://twitter.com', ''))) {
					// Already on the correct profile page, no redirection needed
					return false;
				}
				
				// Need to redirect to the persona profile
				return true;
			}
			
			// For regular workflow, always redirect to ensure consistent state
			return true;
		} catch (error) {
			console.error("Error checking if redirection is needed:", error);
			return false;
		}
	}

	/**
	 * Enable DM workflow mode
	 * @param enabled Whether to enable DM workflow mode
	 */
	setDmWorkflowMode(enabled: boolean): void {
		this.isDmWorkflowActive = enabled;
		console.log(`DM workflow mode ${enabled ? "enabled" : "disabled"}`);
		
		// Reset DM workflow state when changing mode
		if (enabled) {
			// Clear existing DM state when enabling
			this.dmProcessedPosts.clear();
			this.dmPostsProcessed = 0;
			this.sentDmCount = 0; // Reset sent DM counter
		}
	}

	/**
	 * Enable Giveaway workflow mode
	 * @param enabled Whether to enable Giveaway workflow mode
	 */
	setGiveawayWorkflowMode(enabled: boolean): void {
		this.isGiveawayWorkflowActive = enabled;
		console.log(`Giveaway workflow mode ${enabled ? "enabled" : "disabled"}`);
		
		// Reset Giveaway workflow state when changing mode
		if (enabled) {
			// Clear existing Giveaway state when enabling
			this.giveawayVisitedAccounts.clear();
			this.giveawayCommentsProcessed = 0;
			this.sentGiveawayDmCount = 0; // Reset sent giveaway DM counter
			this.isProcessingGiveawayComment = false;
			this.giveawayConsecutiveFailedScrolls = 0; // Reset consecutive failed scrolls counter
			
			// Extract user identity link when enabling giveaway workflow
			if (this.page) {
				this.extractUserIdentityLink().catch(error => {
					console.log("Could not extract user identity link during giveaway workflow setup:", error);
				});
			}
		}
	}

	/**
	 * Enable Persona workflow mode
	 * @param enabled Whether to enable Persona workflow mode
	 * @param settings Optional persona settings to use
	 */
	setPersonaWorkflowMode(enabled: boolean, settings?: { profileLink?: string; postsCount?: number }): void {
		this.isPersonaWorkflowActive = enabled;
		console.log(`Persona workflow mode ${enabled ? "enabled" : "disabled"}`);
		
		// Reset Persona workflow state when changing mode
		if (enabled) {
			// Clear existing Persona state when enabling
			this.personaProcessedPosts.clear();
			this.personaPostsProcessed = 0;
			this.personaPostContent = []; // Reset post content array
			
			// Store settings if provided
			if (settings) {
				if (settings.profileLink) {
					this.setStorageValue('persona_profile_link', settings.profileLink);
				}
				if (settings.postsCount) {
					this.setStorageValue('persona_posts_count', settings.postsCount);
				}
			}
		}
	}



	/**
	 * Redirect to DM search based on saved DM keyword
	 */
	private async redirectToDmSearch(): Promise<void> {
		// This function is called with redirecting flag already set, but we'll check anyway
		if (this.isRedirecting && this !== this) { // This condition is intentionally false but kept for clarity
			// This shouldn't happen as we've protected this case elsewhere, but this is an extra safety check
			console.log("Already in the process of redirecting to DM search, skipping duplicate redirect");
			return;
		}
		
		// Set redirecting flag
		this.isRedirecting = true;
		
		try {
			// First check if we're already on a search page to prevent circular redirections
			if (this.page) {
				const currentUrl = await this.page.url();
				if (currentUrl.includes("/search?q=")) {
					console.log("Already on a search page, skipping redirection to avoid circular redirects");
					return;
				}
			}
			
			// Get the saved DM keyword
			const dmKeyword = settingsService.getDmKeywords();
			if (!dmKeyword) {
				console.log("No saved DM keyword found for search redirection");
				// Default to a general search if no keyword is available
				// This ensures we still redirect even without specific keywords
				const defaultKeyword = "the";
				console.log(`Using default keyword "${defaultKeyword}" for DM search`);
				
				// Reset DM post processing state before navigation
				this.dmProcessedPosts.clear();
				this.dmPostsProcessed = 0;

				const encodedKeyword = encodeURIComponent(defaultKeyword);
				const searchUrl = `https://x.com/search?q=${encodedKeyword}%20lang%3Aen%20-filter%3Areplies&src=typed_query`;

				console.log(`Redirecting to DM search page with default keyword`);
				await this.navigateTo(searchUrl);
				return;
			}

			// Reset DM post processing state before navigation
			this.dmProcessedPosts.clear();
			this.dmPostsProcessed = 0;

			const encodedKeyword = encodeURIComponent(dmKeyword);
			const searchUrl = `https://x.com/search?q=${encodedKeyword}%20lang%3Aen%20-filter%3Areplies&src=typed_query`;

			console.log(`Redirecting to DM search page for keyword: ${dmKeyword}`);
			await this.navigateTo(searchUrl);

			// Wait for search page to load completely
			const searchPageLoaded = await this.waitForPageWithPostsToLoad();
			if (!searchPageLoaded) {
				console.log(
					"Failed to load DM search page, skipping post processing"
				);
				return;
			}

			// Initial check for posts after confirmed page load
			await this.checkForDmPosts();
		} catch (error) {
			console.error("Error redirecting to DM search:", error);
			
			// Fallback redirect to ensure the user at least lands on a search page
			try {
				console.log("Attempting fallback redirect to general search page");
				await this.navigateTo("https://x.com/explore");
			} catch (fallbackError) {
				console.error("Even fallback navigation failed:", fallbackError);
			}
		} finally {
			// Always reset redirecting flag when done
			this.isRedirecting = false;
		}
	}

	/**
	 * Redirect to persona profile based on saved persona profile link
	 */
	private async redirectToPersonaProfile(): Promise<void> {
		// This function is called with redirecting flag already set, but we'll check anyway
		if (this.isRedirecting && this !== this) { // This condition is intentionally false but kept for clarity
			// This shouldn't happen as we've protected this case elsewhere, but this is an extra safety check
			console.log("Already in the process of redirecting to persona profile, skipping duplicate redirect");
			return;
		}
		
		// Set redirecting flag
		this.isRedirecting = true;
		
		try {
			// First check if we're already on the persona profile to prevent circular redirections
			if (this.page) {
				const currentUrl = await this.page.url();
				const personaProfileLink = this.getPersonaProfileLink();
				if (personaProfileLink && currentUrl.includes(personaProfileLink.replace('https://x.com', '').replace('https://twitter.com', ''))) {
					console.log("Already on the persona profile, skipping redirection to avoid circular redirects");
					return;
				}
			}
			
			// Get the saved persona profile URL
			const personaProfileLink = this.getPersonaProfileLink();
			if (!personaProfileLink) {
				console.log("No saved persona profile URL found for redirection");
				// Fallback to home page
				console.log("Redirecting to home page as fallback");
				await this.navigateTo("https://x.com/home");
				return;
			}

			// Reset persona workflow state before navigation
			this.personaProcessedPosts.clear();
			this.personaPostsProcessed = 0;
			this.personaPostContent = [];

			console.log(`Redirecting to persona profile: ${personaProfileLink}`);
			await this.navigateTo(personaProfileLink);

			// Wait for profile page to load completely
			const profilePageLoaded = await this.waitForProfilePageToLoad();
			if (!profilePageLoaded) {
				console.log(
					"Failed to load persona profile page, skipping post processing"
				);
				return;
			}

			console.log("Persona profile loaded successfully, starting post content extraction...");
			
			// Reset redirecting flag before initial post check
			this.isRedirecting = false;
			
			// Initial check for posts after confirmed page load
			await this.checkForPersonaPosts();
		} catch (error) {
			console.error("Error redirecting to persona profile:", error);
			
			// Fallback redirect to ensure the user at least lands on X
			try {
				console.log("Attempting fallback redirect to X home page");
				await this.navigateTo("https://x.com/home");
			} catch (fallbackError) {
				console.error("Even fallback navigation failed:", fallbackError);
			}
		} finally {
			// Always reset redirecting flag when done
			this.isRedirecting = false;
		}
	}

	/**
	 * Redirect to giveaway post based on saved giveaway post link
	 */
	private async redirectToGiveawayPost(): Promise<void> {
		// This function is called with redirecting flag already set, but we'll check anyway
		if (this.isRedirecting && this !== this) { // This condition is intentionally false but kept for clarity
			// This shouldn't happen as we've protected this case elsewhere, but this is an extra safety check
			console.log("Already in the process of redirecting to giveaway post, skipping duplicate redirect");
			return;
		}
		
		// Set redirecting flag
		this.isRedirecting = true;
		
		try {
			// First check if we're already on a giveaway post to prevent circular redirections
			if (this.page) {
				const currentUrl = await this.page.url();
				const giveawayPostUrl = this.getGiveawayPostUrl();
				if (giveawayPostUrl && currentUrl === giveawayPostUrl) {
					console.log("Already on the giveaway post, skipping redirection to avoid circular redirects");
					return;
				}
			}
			
			// Get the saved giveaway post URL
			const giveawayPostUrl = this.getGiveawayPostUrl();
			if (!giveawayPostUrl) {
				console.log("No saved giveaway post URL found for redirection");
				// Fallback to home page
				console.log("Redirecting to home page as fallback");
				await this.navigateTo("https://x.com/home");
				return;
			}

			// Reset giveaway workflow state before navigation
			this.giveawayVisitedAccounts.clear();
			this.giveawayCommentsProcessed = 0;
			this.sentGiveawayDmCount = 0;
			this.isProcessingGiveawayComment = false;

			console.log(`Redirecting to giveaway post: ${giveawayPostUrl}`);
			await this.navigateTo(giveawayPostUrl);

			// Wait for giveaway post page to load completely
			const giveawayPageLoaded = await this.waitForGiveawayPostToLoad();
			if (!giveawayPageLoaded) {
				console.log(
					"Failed to load giveaway post page, skipping comment processing"
				);
				return;
			}

			console.log("Giveaway post loaded successfully, starting comment processing...");
			
			// Extract user identity link before starting comment processing
			await this.extractUserIdentityLink();
			
			// Reset redirecting flag before initial comment check
			this.isRedirecting = false;
			
			// Initial check for comments after confirmed page load
			await this.checkForGiveawayComments();
		} catch (error) {
			console.error("Error redirecting to giveaway post:", error);
			
			// Fallback redirect to ensure the user at least lands on X
			try {
				console.log("Attempting fallback redirect to X home page");
				await this.navigateTo("https://x.com/home");
			} catch (fallbackError) {
				console.error("Even fallback navigation failed:", fallbackError);
			}
		} finally {
			// Always reset redirecting flag when done
			this.isRedirecting = false;
		}
	}

	/**
	 * Stop gathering posts for the DM workflow
	 */
	private stopDmGatheringPosts(): void {
		// This method is kept for compatibility but no longer has any functionality
		console.log("DM workflow now uses on-the-fly processing, no gathering to stop");
	}

	/**
	 * Check for posts to process in the DM workflow and process them immediately
	 * @param isScrollCheck Whether this check is part of a scroll operation
	 */
	private async checkForDmPosts(
		isScrollCheck: boolean = false
	): Promise<void> {
		// Multiple safety checks to prevent duplicate processes
		if (!this.page || !this.isDmWorkflowActive) return;
		if (!this.isInitialized || !this.browser) {
			console.log("Browser is closed or not initialized, skipping DM post processing");
			return;
		}

		// If we're already processing a post or redirecting, skip this check
		if (this.isPostTabActive) {
			console.log("Already viewing a post in DM workflow, skipping check");
			return;
		}
		
		// Don't check for posts during redirection
		if (this.isRedirecting) {
			console.log("Currently redirecting in DM workflow, skipping post check");
			return;
		}
		
		// Get target DM count from settings
		const targetDmCount = settingsService.getDmCount();
		
		// If we've reached the target number of sent DMs, stop and close browser
		if (this.sentDmCount >= targetDmCount) {
			console.log(`Already sent ${this.sentDmCount}/${targetDmCount} DMs, stopping workflow`);
			// Close browser when we've reached the target
			await this.closeBrowser();
			return;
		}
		
		// Use a hard limit of 500 posts for DM workflow to avoid infinite loops
		const DM_MAX_POSTS = 500;
		
		// If we've already reached the processing limit, skip
		if (this.dmPostsProcessed >= DM_MAX_POSTS) {
			console.log(`Already processed ${this.dmPostsProcessed}/${DM_MAX_POSTS} DM posts, skipping further processing`);
			// Close browser when we've reached the limit
			await this.closeBrowser();
			return;
		}

		// Verify browser is still open and initialized
		if (!this.isInitialized || !this.browser) {
			console.log("Browser is closed or not initialized, skipping DM post processing");
			return;
		}
		
		try {
			// Verify we're on the appropriate page
			if (!(await this.isOnSearchPage())) {
				// Get current URL for better error logging
				const url = await this.page.url();
				console.log(`Not on search page for DM workflow (URL: ${url}), skipping post check`);
				return;
			}

			// Create a CDP session for reliable tweet detection
			const cdpSession = await this.page.context().newCDPSession(this.page);
			
			console.log("Finding posts to process for DM workflow using CDP...");
			
			// Use a direct JavaScript evaluation approach with CDP for more reliable operation
			const tweetData = await cdpSession.send('Runtime.evaluate', {
				expression: `
					(function() {
						// Find all tweet articles
						const tweetArticles = document.querySelectorAll('article[data-testid="tweet"]');
						console.log("Found " + tweetArticles.length + " tweet articles");
						
						// Extract URLs and author information from tweet articles
						const tweetData = [];
						tweetArticles.forEach(article => {
							// Look for the time element, which is always present in tweets
							const timeElement = article.querySelector('time');
							if (timeElement) {
								// The parent of the time element is the permalink anchor
								const anchorElement = timeElement.closest('a');
								if (anchorElement && anchorElement.href) {
									// Get the author's identity link
									const authorDiv = article.querySelector('div[data-testid="User-Name"]');
									const authorLink = authorDiv ? authorDiv.querySelector('a')?.getAttribute('href') : null;
									
									tweetData.push({
										url: anchorElement.href,
										authorLink: authorLink
									});
								}
							}
						});
						
						console.log("Extracted " + tweetData.length + " tweet data entries");
						return tweetData;
					})()
				`,
				returnByValue: true,
				awaitPromise: false
			});
			
			// Extract tweets from result
			const newPosts: { url: string; authorLink: string | null }[] = tweetData.result.value || [];
			
			console.log(`Found ${newPosts.length} potential posts for DM workflow`);

			// Get user's identity link for comparison
			const userIdentityLink = this.getUserIdentityLink();
			console.log("Current user identity link:", userIdentityLink);

			// Find first unprocessed post
			let foundUnprocessedPost = false;
			
			for (const post of newPosts) {
				// Skip if we couldn't get the author link
				if (!post.authorLink) {
					console.log("Skipping post - could not determine author:", post.url);
					continue;
				}

				// Skip if the post is from the current user
				if (post.authorLink === userIdentityLink) {
					console.log("Skipping post - authored by current user:", post.url);
					continue;
				}

				// Check if post has been processed already
				if (!this.dmProcessedPosts.has(post.url)) {
					console.log("Found unprocessed post for immediate processing:", post.url);
					// Process this post immediately
					await this.processSingleDmPost(post.url);
					foundUnprocessedPost = true;
					break; // Only process one post at a time
				} else {
					console.log("Skipping already processed post:", post.url);
				}
			}

			// If we didn't find any unprocessed posts, scroll to load more
			if (!foundUnprocessedPost && !isScrollCheck) {
				console.log("No unprocessed posts found in current view, scrolling to find more...");
				await this.scrollToLoadMoreDmPosts();
			}
		} catch (error) {
			console.error("Error checking for DM posts with CDP:", error);
		}
	}
	
	/**
	 * Set of accounts already visited to avoid duplicate DMs
	 */
	private visitedAccounts: Set<string> = new Set();

	/**
	 * Process a single post in the DM workflow
	 * @param postUrl The URL of the post to process
	 */
	private async processSingleDmPost(postUrl: string): Promise<void> {
		if (!this.browser || !this.context || !this.isDmWorkflowActive) {
			return;
		}
		
		// Get target DM count from settings
		const targetDmCount = settingsService.getDmCount();
		
		// If we've reached the target number of sent DMs, stop processing
		if (this.sentDmCount >= targetDmCount) {
			console.log(`Already sent ${this.sentDmCount}/${targetDmCount} DMs, not processing more posts`);
			await this.closeBrowser();
			return;
		}
		
		// Use a hard limit of 500 posts for DM workflow
		const DM_MAX_POSTS = 500;
		
		// If we've already reached the limit, don't process more
		if (this.dmPostsProcessed >= DM_MAX_POSTS) {
			console.log(`Already reached limit of ${DM_MAX_POSTS} DM posts, not processing more`);
			return;
		}

		try {
			// Set flag that we're viewing a post
			this.isPostTabActive = true;

			// Open post in new tab
			let postPage;
			try {
				// Double-check browser is still open
				if (!this.browser || !this.context || !await this.isBrowserOpen()) {
					console.log("Browser closed detection during tab creation for DM workflow");
					this.isPostTabActive = false;
					return;
				}
				
				postPage = await this.context.newPage();
			} catch (tabError) {
				console.error("Failed to create new tab for DM workflow:", tabError);
				this.isPostTabActive = false;
				return;
			}

			try {
				await postPage.goto(postUrl);
				console.log("Post page loaded, processing comments...");
				
				// Process comments on the post
				await this.processCommentsOnPost(postPage);

				// Now that we've processed the post, mark it as processed
				this.dmProcessedPosts.add(postUrl);

				// Increment counter
				this.dmPostsProcessed++;
				console.log(`DM posts processed: ${this.dmPostsProcessed}/${DM_MAX_POSTS}`);

				// Check if we've reached the limit
				if (this.dmPostsProcessed >= DM_MAX_POSTS) {
					console.log(`Reached limit of ${DM_MAX_POSTS} DM posts. Closing browser...`);
					await this.closeBrowser();
				}
			} catch (error) {
				console.error("Error processing DM post:", error);
				
				// Try to close the tab if it's still open
				try {
					if (postPage) {
						await postPage.close().catch(() => {}); // Ignore errors during close
					}
				} catch {
					// Ignore any errors during cleanup
				}
			} finally {
				// Always reset post tab flag
				this.isPostTabActive = false;
			}
		} catch (error) {
			console.error("Unhandled error in DM post processing:", error);
			this.isPostTabActive = false;
		}
	}
	
	/**
	 * Process comments on a post, scrolling down to load more
	 * @param postPage The page with the post open
	 */
	private async processCommentsOnPost(postPage: Page): Promise<void> {
		if (!this.browser || !this.context || !this.isDmWorkflowActive) {
			return;
		}
		
		try {
			// Get user's identity link for comparison
			const userIdentityLink = this.getUserIdentityLink();
			console.log("Current user identity link:", userIdentityLink);
			
			// Wait for comments to load initially
			try {
				await postPage.waitForSelector('article[data-testid="tweet"]', { timeout: 5000 });
			} catch (error) {
				console.log("No comments found on post, closing tab");
				await postPage.close();
				return;
			}
			
			// Track processed comments to avoid duplicates within this post
			const processedCommentAuthors: Set<string> = new Set();
			let noNewCommentsCount = 0;
			let lastCommentCount = 0;
			
			// Process comments in batches, scrolling to load more
			while (noNewCommentsCount < 3) {
				// Check if browser is still open
				if (!this.browser || !this.context || !this.isInitialized) {
					console.log("Browser closed, stopping comment processing");
					return;
				}
				
				// Create a CDP session for reliable comment detection
				const cdpSession = await postPage.context().newCDPSession(postPage);
				
				// Extract comments using CDP
				const commentData = await cdpSession.send('Runtime.evaluate', {
					expression: `
						(function() {
							// Find all comment articles
							const commentArticles = document.querySelectorAll('article[data-testid="tweet"]');
							console.log("Found " + commentArticles.length + " comment articles");
							
							// Extract author information from comment articles
							const commentData = [];
							commentArticles.forEach(article => {
								// Get the author's identity link
								const authorDiv = article.querySelector('div[data-testid="User-Name"]');
								const authorLink = authorDiv ? authorDiv.querySelector('a')?.getAttribute('href') : null;
								
								if (authorLink) {
									commentData.push({
										authorLink: authorLink
									});
								}
							});
							
							console.log("Extracted " + commentData.length + " comment data entries");
							return commentData;
						})()
					`,
					returnByValue: true,
					awaitPromise: false
				});
				
				// Extract comments from result
				const comments: { authorLink: string }[] = commentData.result.value || [];
				console.log(`Found ${comments.length} comments on post`);
				
				// Check if we found any new comments
				if (comments.length <= lastCommentCount) {
					noNewCommentsCount++;
					console.log(`No new comments found after scroll (attempt ${noNewCommentsCount}/3)`);
				} else {
					noNewCommentsCount = 0;
					console.log(`Found ${comments.length - lastCommentCount} new comments after scrolling`);
				}
				
				lastCommentCount = comments.length;
				
				// Process each comment author
				for (const comment of comments) {
					// Skip if we couldn't get the author link
					if (!comment.authorLink) {
						continue;
					}
					
					// Skip if the comment is from the current user
					if (comment.authorLink === userIdentityLink) {
						continue;
					}
					
					// Skip if we've already processed this author in this post
					if (processedCommentAuthors.has(comment.authorLink)) {
						continue;
					}
					
					// Mark this author as processed in this post
					processedCommentAuthors.add(comment.authorLink);
					
					// Check if we've already DMed this account
					if (!this.isUserDmedRecently(comment.authorLink)) {
						// Open account in new tab and process
						await this.processAccount(comment.authorLink);
						
						// Check if browser was closed during account processing
						if (!this.browser || !this.context || !this.isInitialized) {
							console.log("Browser closed during account processing, stopping comment processing");
							return;
						}
					} else {
						console.log(`Account ${comment.authorLink} already DMed, skipping`);
					}
				}
				
				// If we've reached max scroll attempts, stop
				if (noNewCommentsCount >= 3) {
					console.log("No new comments after 3 consecutive scrolls, finishing post processing");
					break;
				}
				
				// Scroll down to load more comments
				await postPage.evaluate(() => {
					window.scrollBy(0, window.innerHeight);
				});
				
				// Wait for potential new comments to load
				await postPage.waitForTimeout(1000);
			}
			
			// Close the post page when done
			console.log("Finished processing comments, closing post page");
			await postPage.close();
			
		} catch (error) {
			console.error("Error processing comments on post:", error);
			// Try to close the tab if still open
			try {
				await postPage.close();
			} catch {
				// Ignore errors during cleanup
			}
		}
	}
	
	/**
	 * Process an account by opening its profile and sending DM if possible
	 * @param accountLink The account's profile link
	 */
	private async processAccount(accountLink: string): Promise<void> {
		if (!this.browser || !this.context || !this.isDmWorkflowActive) {
			return;
		}
		
		console.log(`Processing account: ${accountLink}`);
		
		// Check if this user has already been DMed
		if (this.isUserDmedRecently(accountLink)) {
			console.log(`User ${accountLink} has already been DMed recently, skipping`);
			return;
		}
		
		let accountPage;
		
		try {
			// Open account in new tab
			accountPage = await this.context.newPage();
			const accountUrl = `https://x.com${accountLink}`;
			await accountPage.goto(accountUrl);
			console.log(`Opened account page: ${accountUrl}`);
			
			// Check for DM button
			const hasDmButton = await accountPage.waitForSelector('[data-testid="sendDMFromProfile"]', { 
				timeout: 2000 
			}).then(() => true).catch(() => false);
			
			if (!hasDmButton) {
				console.log("No DM button found on profile, closing tab");
				await accountPage.close();
				return;
			}
			
			// Click the DM button
			console.log("Found DM button, clicking it");
			await accountPage.click('[data-testid="sendDMFromProfile"]');
			
			// Wait for DM page to load
			await accountPage.waitForTimeout(1000);
			
			// Check for and close the get verified dialog box if it appears
			const hasCloseButton = await accountPage.waitForSelector('[data-testid="app-bar-close"]', { 
				timeout: 1000 
			}).then(() => true).catch(() => false);
			
			if (hasCloseButton) {
				console.log("Found get verified dialog, closing it");
				await accountPage.click('[data-testid="app-bar-close"]');
				await accountPage.waitForTimeout(1000);
			}
			
			// Check if we can't message unverified user
			const pageContent = await accountPage.content();
			if (pageContent.includes("You cannot message this user because you are not verified.")) {
				console.log("Cannot message unverified user, closing tab");
				await accountPage.close();
				return;
			}
			
			// Check if DM input exists
			const hasDmInput = await accountPage.waitForSelector('[data-testid="dmComposerTextInput"]', {
				timeout: 5000
			}).then(() => true).catch(() => false);
			
			if (!hasDmInput) {
				console.log("No DM input found, closing tab");
				await accountPage.close();
				return;
			}
			
			// Get DM message from settings
			let dmMessage = settingsService.getDmMessage() || "Hello! I saw your comment and wanted to connect.";
			
			// Extract recipient's name if the message contains {name} placeholder
			if (dmMessage.includes("{name}")) {
				try {
					console.log("Message contains {name} placeholder, attempting to extract recipient name");
					
					// Extract the recipient's name from the DM page
					const recipientName = await accountPage.evaluate(() => {
						// Look for the detail header element with role="heading"
						const headerElement = document.querySelector('h2[id="detail-header"][role="heading"]');
						if (headerElement) {
							// Get the span element within the header
							const nameSpan = headerElement.querySelector('span');
							if (nameSpan && nameSpan.textContent) {
								// Extract just the first name by splitting on spaces
								const fullName = nameSpan.textContent.trim();
								const firstName = fullName.split(' ')[0];
								return firstName;
							}
						}
						return null;
					});
					
					if (recipientName) {
						console.log(`Found recipient name: ${recipientName}`);
						// Replace {name} placeholder with the recipient's first name
						dmMessage = dmMessage.replace(/\{name\}/g, recipientName);
						console.log(`Personalized message: ${dmMessage}`);
					} else {
						console.log("Could not find recipient name, using template without personalization");
						// Replace {name} with generic term if name not found
						dmMessage = dmMessage.replace(/\{name\}/g, "there");
					}
				} catch (nameError) {
					console.error("Error extracting recipient name:", nameError);
					// Replace {name} with generic term if error occurs
					dmMessage = dmMessage.replace(/\{name\}/g, "there");
				}
			}
			
			// Generate enhanced DM using Supabase edge function
			try {
				// Generate a DM
				const generatedDM = await this.generateDM(dmMessage);
				
				// Enter generated message into input field
				console.log("Entering generated DM message");
				await accountPage.fill('[data-testid="dmComposerTextInput"]', generatedDM);
			} catch (generationError) {
				// Check if the error is related to credits being exhausted
				const errorMsg = generationError instanceof Error ? generationError.message : String(generationError);
				console.error("Error generating DM:", generationError);
				
				if (errorMsg.includes("Credits exhausted")) {
					console.log("DM credits exhausted, closing browser and terminating workflow");
					// Close the account page if it's still open
					try {
						if (accountPage) {
							await accountPage.close().catch(() => {}); // Ignore errors during close
						}
					} catch {
						// Ignore any errors during cleanup
					}
					
					// Close the browser
					await this.closeBrowser();
					return;
				}
				
				// For other errors, use the original message as fallback
				console.log("Using original DM message as fallback due to generation error");
				await accountPage.fill('[data-testid="dmComposerTextInput"]', dmMessage);
			}

			// Check if send button is available
			const hasSendButton = await accountPage.waitForSelector('[data-testid="dmComposerSendButton"]', {
				timeout: 1000
			}).then(() => true).catch(() => false);
			
			if (hasSendButton) {
				// Click the send button
				console.log("Clicking send button");
				await accountPage.click('[data-testid="dmComposerSendButton"]');
				
				// Save this user as DMed
				this.dmedUsers.add(accountLink);
				this.saveDmedUser(accountLink);
				console.log(`Saved ${accountLink} to DMed users storage`);
			} else {
				console.log("Send button not found, DM may not be sent");
			}
			
			// Wait for 1 second
			await accountPage.waitForTimeout(1000);
				
			// Increment the sent DM counter
			this.sentDmCount++;
			console.log(`Successfully sent DM #${this.sentDmCount}`);
			
			// Get target DM count from settings
			const targetDmCount = settingsService.getDmCount();
			console.log(`DM progress: ${this.sentDmCount}/${targetDmCount}`);
			
			// Check if we've reached the target DM count
			if (this.sentDmCount >= targetDmCount) {
				console.log(`Reached target of ${targetDmCount} DMs. Workflow complete, closing browser...`);
				await accountPage.close();
				await this.closeBrowser();
				return;
			}
			
			// Close the account page
			await accountPage.close();
			
		} catch (error) {
			console.error(`Error processing account ${accountLink}:`, error);
			// Try to close the tab if still open
			try {
				if (accountPage) {
					await accountPage.close();
				}
			} catch {
				// Ignore errors during cleanup
			}
		}
	}
	
	/**
	 * Scroll to load more posts for DM workflow
	 */
	private async scrollToLoadMoreDmPosts(): Promise<void> {
		if (!this.page || !this.isInitialized || !this.isDmWorkflowActive) {
			console.log("Browser closed or DM workflow not active, cannot scroll for posts");
			return;
		}

		try {
			console.log("Scrolling to load more posts for DM workflow");
			
			// Track whether we found new content after scrolling
			let foundNewPosts = false;
			const maxScrollAttempts = 3; // Limit scroll attempts to avoid infinite scrolling
			
			for (let attempt = 0; attempt < maxScrollAttempts; attempt++) {
				// Get count of posts before scrolling
				const initialPostCount = await this.countPostsOnPage();
				
				// Scroll down
				await this.page.evaluate(() => {
					window.scrollBy(0, window.innerHeight);
				});

				// Wait for potential new posts to load
				await this.page.waitForTimeout(1000);
				
				// Check if we got new posts
				const newPostCount = await this.countPostsOnPage();
				
				console.log(`Scroll attempt ${attempt + 1}/${maxScrollAttempts}: Posts before: ${initialPostCount}, after: ${newPostCount}`);
				
				if (newPostCount > initialPostCount) {
					console.log(`Found ${newPostCount - initialPostCount} new posts after scrolling`);
					foundNewPosts = true;
					
					// Check these new posts
					await this.checkForDmPosts(true);
					
					// If we've processed a post, stop scrolling
					if (this.isPostTabActive) {
						console.log("Processing a post, stopping scroll");
						break;
					}
				}
			}
			
			if (!foundNewPosts) {
				console.log("No new posts found after scrolling, may need to refresh or search again");
			}
		} catch (error) {
			console.error("Error scrolling for DM posts:", error);
		}
	}
	
	/**
	 * Count the number of posts currently visible on the page
	 */
	private async countPostsOnPage(): Promise<number> {
		if (!this.page) return 0;
		
		try {
			return await this.page.evaluate(() => {
				return document.querySelectorAll('article[data-testid="tweet"]').length;
			});
		} catch (error) {
			console.error("Error counting posts on page:", error);
			return 0;
		}
	}

	/**
	 * Initialize DMed users from storage and clean up expired entries
	 */
	private initializeDmedUsers(): void {
		try {
			// Load existing data if available
			if (fs.existsSync(this.dmedUsersPath)) {
				const data = fs.readFileSync(this.dmedUsersPath, 'utf-8');
				const dmedUsers = JSON.parse(data) as { url: string; date: string }[];
				const now = new Date();
				const validUsers = dmedUsers.filter(user => {
					const userDate = new Date(user.date);
					const daysDiff = (now.getTime() - userDate.getTime()) / (1000 * 60 * 60 * 24);
					return daysDiff <= this.POST_EXPIRY_DAYS;
				});

				// Update storage with only valid users
				if (validUsers.length !== dmedUsers.length) {
					fs.writeFileSync(this.dmedUsersPath, JSON.stringify(validUsers, null, 2));
				}

				// Add valid users to the DMed users set
				validUsers.forEach(user => this.dmedUsers.add(user.url));
				console.log(`Loaded ${validUsers.length} valid DMed users from storage`);
			} else {
				console.log('No DMed users storage file found, starting fresh');
				// Create empty storage file
				fs.writeFileSync(this.dmedUsersPath, JSON.stringify([], null, 2));
			}
		} catch (error) {
			console.error('Error initializing DMed users:', error);
			// Create empty storage file if there was an error
			try {
				fs.writeFileSync(this.dmedUsersPath, JSON.stringify([], null, 2));
			} catch (writeError) {
				console.error('Error creating empty DMed users storage:', writeError);
			}
		}
	}

	/**
	 * Save a DMed user profile URL to storage
	 * @param userUrl The URL of the DMed user's profile
	 */
	private saveDmedUser(userUrl: string): void {
		try {
			let dmedUsers: { url: string; date: string }[] = [];
			
			// Load existing data if available
			if (fs.existsSync(this.dmedUsersPath)) {
				const data = fs.readFileSync(this.dmedUsersPath, 'utf-8');
				dmedUsers = JSON.parse(data);
			}
			
			// Add new user with current date
			dmedUsers.push({
				url: userUrl,
				date: new Date().toISOString()
			});

			// Save updated list
			fs.writeFileSync(this.dmedUsersPath, JSON.stringify(dmedUsers, null, 2));
			console.log(`Saved DMed user to storage: ${userUrl}`);
		} catch (error) {
			console.error('Error saving DMed user:', error);
		}
	}

	/**
	 * Check if a user profile URL has been DMed recently
	 * @param userUrl The URL to check
	 * @returns boolean indicating if the user was DMed recently
	 */
	private isUserDmedRecently(userUrl: string): boolean {
		return this.dmedUsers.has(userUrl);
	}

	/**
	 * Generate a DM using the Supabase edge function
	 * @param dmText The original DM text to be enhanced
	 * @returns The generated DM
	 */
	private async generateDM(dmText: string): Promise<string> {
		try {
			// Use hardcoded Supabase credentials instead of environment variables
			const supabaseUrl = "https://jliatlqovqdgqpolasdj.supabase.co";
			const supabaseAnonKey = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImpsaWF0bHFvdnFkZ3Fwb2xhc2RqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NDUxODgzMDUsImV4cCI6MjA2MDc2NDMwNX0.6VrcB1mFVzQNxPQrwtADu_X5VMYdcb55zFnD-WeM0NE";

			// Get the secret key from storage
			const secretKey = this.getSecretKeyFromStorage();
			if (!secretKey) {
				throw new Error("Secret key not found in storage");
			}

			console.log("Calling DM generation function...");
			
			// Create temporary supabase client
			const { createClient } = await import('@supabase/supabase-js');
			const supabase = createClient("https://jliatlqovqdgqpolasdj.supabase.co", "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImpsaWF0bHFvdnFkZ3Fwb2xhc2RqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NDUxODgzMDUsImV4cCI6MjA2MDc2NDMwNX0.6VrcB1mFVzQNxPQrwtADu_X5VMYdcb55zFnD-WeM0NE");
			
			// Call the edge function to generate a DM
			const { data, error } = await supabase.functions.invoke(
				"dm-generation",
				{
					body: {
						secret_key: secretKey,
						dm_text: dmText,
					},
				}
			);

			if (error) {
				// Check if error is related to no credits left
				if (error.message && error.message.includes("credits") || 
				    error.message && error.message.includes("non-2xx status code")) {
					console.error("Credits exhausted or subscription issue detected");
					throw new Error(`Credits exhausted: ${error.message}`);
				}
				throw new Error(`DM generation failed: ${error.message}`);
			}

			if (!data || !data.dm_text) {
				console.log(data);
				throw new Error("No DM data received from the server");
			}

			// Extract the generated DM
			const generatedDM = data.dm_text;
			console.log("Generated DM:", generatedDM);
			
			// Emit event to update remaining credits in the UI
			this.notifyCreditsUpdate(secretKey);
			
			return generatedDM;
		} catch (error) {
			console.error("Error generating DM:", error);
			throw error;
		}
	}

	/**
	 * Process a single comment in the giveaway workflow
	 * @param commentUrl The URL of the comment to process
	 * @param authorLink The author's profile link
	 */
	private async processSingleGiveawayComment(commentUrl: string, authorLink: string): Promise<void> {
		if (!this.browser || !this.context || !this.isGiveawayWorkflowActive) {
			return;
		}
		
		// Get target giveaway DM count from settings
		const targetGiveawayCount = this.getGiveawayTargetCount();
		
		// If we've reached the target number of sent giveaway DMs, stop processing
		if (this.sentGiveawayDmCount >= targetGiveawayCount) {
			console.log(`Already sent ${this.sentGiveawayDmCount}/${targetGiveawayCount} giveaway DMs, not processing more comments`);
			await this.closeBrowser();
			return;
		}
		
		// Use a hard limit of 500 comments for giveaway workflow
		const GIVEAWAY_MAX_COMMENTS = 500;
		
		// If we've already reached the limit, don't process more
		if (this.giveawayCommentsProcessed >= GIVEAWAY_MAX_COMMENTS) {
			console.log(`Already reached limit of ${GIVEAWAY_MAX_COMMENTS} giveaway comments, not processing more`);
			return;
		}

		try {
			// Set flag that we're processing a giveaway comment
			this.isProcessingGiveawayComment = true;

			// Add this account to visited accounts
			this.giveawayVisitedAccounts.add(authorLink);
			console.log(`Added account to visited list: ${authorLink}`);

			// Open comment in new tab
			let commentPage;
			try {
				// Double-check browser is still open
				if (!this.browser || !this.context || !await this.isBrowserOpen()) {
					console.log("Browser closed detection during tab creation for giveaway workflow");
					this.isProcessingGiveawayComment = false;
					return;
				}
				
				commentPage = await this.context.newPage();
			} catch (tabError) {
				console.error("Failed to create new tab for giveaway workflow:", tabError);
				this.isProcessingGiveawayComment = false;
				return;
			}

			try {
				await commentPage.goto(commentUrl);
				console.log("Comment page loaded, checking for user's existing comments...");
				
				// Check if user already commented on this comment thread
				const userAlreadyCommented = await this.checkIfUserAlreadyCommented(commentPage);
				
				if (userAlreadyCommented) {
					console.log("User already commented on this thread, skipping and closing tab");
					await commentPage.close();
					// Move to next comment processing
					this.giveawayCommentsProcessed++;
					console.log(`Giveaway comments processed: ${this.giveawayCommentsProcessed}/${GIVEAWAY_MAX_COMMENTS}`);
					return;
				}

				// Reply to the comment using the saved template
				await this.replyToGiveawayComment(commentPage);

				// Close the comment page before opening account page
				await commentPage.close();

				// Now open the account page for DM
				await this.processGiveawayAccount(authorLink);

				// Increment counter
				this.giveawayCommentsProcessed++;
				console.log(`Giveaway comments processed: ${this.giveawayCommentsProcessed}/${GIVEAWAY_MAX_COMMENTS}`);

				// Check if we've reached the limit
				if (this.giveawayCommentsProcessed >= GIVEAWAY_MAX_COMMENTS) {
					console.log(`Reached limit of ${GIVEAWAY_MAX_COMMENTS} giveaway comments. Closing browser...`);
					await this.closeBrowser();
				}
			} catch (error) {
				console.error("Error processing giveaway comment:", error);
				
				// Try to close the tab if it's still open
				try {
					if (commentPage) {
						await commentPage.close().catch(() => {}); // Ignore errors during close
					}
				} catch {
					// Ignore any errors during cleanup
				}
			} finally {
				// Always reset processing flag
				this.isProcessingGiveawayComment = false;
			}
		} catch (error) {
			console.error("Unhandled error in giveaway comment processing:", error);
			this.isProcessingGiveawayComment = false;
		}
	}

	/**
	 * Check if user already commented on this comment thread
	 * @param commentPage The page with the comment open
	 * @returns boolean indicating if user already commented
	 */
	private async checkIfUserAlreadyCommented(commentPage: Page): Promise<boolean> {
		try {
			// Use the already-extracted user identity link
			const userIdentityLink = this.getUserIdentityLink();
			if (!userIdentityLink) {
				console.log("User identity link not available, assuming user hasn't commented");
				return false;
			}

			// Use CDP to check for user's comments on the page
			const cdpSession = await commentPage.context().newCDPSession(commentPage);
			
			// Wait for comment articles to load before checking
			try {
				await commentPage.waitForSelector('article[data-testid="tweet"]', { timeout: 5000 });
			} catch (error) {
				console.log("No comment articles found on page, user hasn't commented");
				return false;
			}

			const hasUserComment = await cdpSession.send('Runtime.evaluate', {
				expression: `
					(function() {
						const userIdentityLink = "${userIdentityLink}";
						// Find all comment articles
						const commentArticles = document.querySelectorAll('article[data-testid="tweet"]');
						
						for (const article of commentArticles) {
							// Get the author's identity link
							const authorDiv = article.querySelector('div[data-testid="User-Name"]');
							const authorLink = authorDiv ? authorDiv.querySelector('a')?.getAttribute('href') : null;
							
							// If the author link matches the user's identity link, user has already commented
							if (authorLink === userIdentityLink) {
								return true;
							}
						}
						
						return false;
					})()
				`,
				returnByValue: true,
				awaitPromise: false
			});

			const hasCommented = hasUserComment.result.value || false;
			console.log(`User has already commented on this thread: ${hasCommented}`);
			return hasCommented;
		} catch (error) {
			console.error("Error checking if user already commented:", error);
			return false; // Assume user hasn't commented if there's an error
		}
	}

	/**
	 * Reply to a giveaway comment using the saved template
	 * @param commentPage The page with the comment open
	 */
	private async replyToGiveawayComment(commentPage: Page): Promise<void> {
		try {
			// Get the reply comment template from settings
			const replyTemplate = this.getGiveawayReplyTemplate();
			
			console.log("Looking for comment box to reply...");
			
			// Wait for comment box to appear
			const commentBox = await commentPage.waitForSelector(
				'div[data-testid="tweetTextarea_0"]',
				{ timeout: 5000 }
			);
			
			if (commentBox) {
				// Fill the comment box with the reply template
				await commentBox.fill(replyTemplate);
				console.log("Reply template entered successfully");
				
				// Submit the reply
				try {
					console.log("Attempting to submit the reply...");
					
					// Create a CDP session for more reliable interaction
					const cdpSession = await commentPage.context().newCDPSession(commentPage);
					
					// Execute script to find and click the reply button using CDP
					await cdpSession.send('Runtime.evaluate', {
						expression: `
							(function() {
								// Try to find the reply button
								const replyButton = document.querySelector('[data-testid="tweetButtonInline"]');
								if (replyButton) {
									console.log("Found reply button via CDP, clicking it...");
									replyButton.click();
									return true;
								}
								
								return false;
							})()
						`
					});								
					
					// Wait for 1 second for the reply to be submitted
					await commentPage.waitForTimeout(1000);
					
					console.log("Reply submitted successfully via CDP method");
				} catch (submitError) {
					console.error("Error submitting reply:", submitError);
				}
			}
		} catch (error) {
			console.error("Error replying to giveaway comment:", error);
		}
	}

	/**
	 * Process an account for giveaway workflow by sending DM
	 * @param accountLink The account's profile link
	 */
	private async processGiveawayAccount(accountLink: string): Promise<void> {
		if (!this.browser || !this.context || !this.isGiveawayWorkflowActive) {
			return;
		}
		
		console.log(`Processing giveaway account: ${accountLink}`);
		
		let accountPage;
		
		try {
			// Open account in new tab
			accountPage = await this.context.newPage();
			const accountUrl = `https://x.com${accountLink}`;
			await accountPage.goto(accountUrl);
			console.log(`Opened giveaway account page: ${accountUrl}`);
			
			// Check for DM button
			const hasDmButton = await accountPage.waitForSelector('[data-testid="sendDMFromProfile"]', { 
				timeout: 2000 
			}).then(() => true).catch(() => false);
			
			if (!hasDmButton) {
				console.log("No DM button found on giveaway profile, closing tab");
				await accountPage.close();
				return;
			}
			
			// Click the DM button
			console.log("Found DM button on giveaway profile, clicking it");
			await accountPage.click('[data-testid="sendDMFromProfile"]');
			
			// Wait for DM page to load
			await accountPage.waitForTimeout(1000);
			
			// Check for and close the get verified dialog box if it appears
			const hasCloseButton = await accountPage.waitForSelector('[data-testid="app-bar-close"]', { 
				timeout: 1000 
			}).then(() => true).catch(() => false);
			
			if (hasCloseButton) {
				console.log("Found get verified dialog on giveaway DM, closing it");
				await accountPage.click('[data-testid="app-bar-close"]');
				await accountPage.waitForTimeout(1000);
			}
			
			// Check if we can't message unverified user
			const pageContent = await accountPage.content();
			if (pageContent.includes("You cannot message this user because you are not verified.")) {
				console.log("Cannot message unverified user in giveaway workflow, closing tab");
				await accountPage.close();
				return;
			}
			
			// Check if DM input exists
			const hasDmInput = await accountPage.waitForSelector('[data-testid="dmComposerTextInput"]', {
				timeout: 5000
			}).then(() => true).catch(() => false);
			
			if (!hasDmInput) {
				console.log("No DM input found for giveaway workflow, closing tab");
				await accountPage.close();
				return;
			}
			
			// Get follow-up DM message from settings
			let followUpMessage = this.getGiveawayFollowUpMessage();
			
			// Extract recipient's name if the message contains {name} placeholder
			if (followUpMessage.includes("{name}")) {
				try {
					console.log("Giveaway follow-up message contains {name} placeholder, attempting to extract recipient name");
					
					// Extract the recipient's name from the DM page
					const recipientName = await accountPage.evaluate(() => {
						// Look for the detail header element with role="heading"
						const headerElement = document.querySelector('h2[id="detail-header"][role="heading"]');
						if (headerElement) {
							// Get the span element within the header
							const nameSpan = headerElement.querySelector('span');
							if (nameSpan && nameSpan.textContent) {
								// Extract just the first name by splitting on spaces
								const fullName = nameSpan.textContent.trim();
								const firstName = fullName.split(' ')[0];
								return firstName;
							}
						}
						return null;
					});
					
					if (recipientName) {
						console.log(`Found recipient name for giveaway: ${recipientName}`);
						// Replace {name} placeholder with the recipient's first name
						followUpMessage = followUpMessage.replace(/\{name\}/g, recipientName);
						console.log(`Personalized giveaway follow-up message: ${followUpMessage}`);
					} else {
						console.log("Could not find recipient name for giveaway, using template without personalization");
						// Replace {name} with generic term if name not found
						followUpMessage = followUpMessage.replace(/\{name\}/g, "there");
					}
				} catch (nameError) {
					console.error("Error extracting recipient name for giveaway:", nameError);
					// Replace {name} with generic term if error occurs
					followUpMessage = followUpMessage.replace(/\{name\}/g, "there");
				}
			}
			
			// Generate enhanced DM using Supabase edge function
			try {
				// Generate a DM for giveaway follow-up
				const generatedDM = await this.generateDM(followUpMessage);
				
				// Enter generated message into input field
				console.log("Entering generated giveaway follow-up DM message");
				await accountPage.fill('[data-testid="dmComposerTextInput"]', generatedDM);
			} catch (generationError) {
				// Check if the error is related to credits being exhausted
				const errorMsg = generationError instanceof Error ? generationError.message : String(generationError);
				console.error("Error generating giveaway DM:", generationError);
				
				if (errorMsg.includes("Credits exhausted")) {
					console.log("Giveaway DM credits exhausted, closing browser and terminating workflow");
					// Close the account page if it's still open
					try {
						if (accountPage) {
							await accountPage.close().catch(() => {}); // Ignore errors during close
						}
					} catch {
						// Ignore any errors during cleanup
					}
					
					// Close the browser
					await this.closeBrowser();
					return;
				}
				
				// For other errors, use the original message as fallback
				console.log("Using original giveaway follow-up message as fallback due to generation error");
				await accountPage.fill('[data-testid="dmComposerTextInput"]', followUpMessage);
			}

			// Check if send button is available
			const hasSendButton = await accountPage.waitForSelector('[data-testid="dmComposerSendButton"]', {
				timeout: 1000
			}).then(() => true).catch(() => false);
			
			if (hasSendButton) {
				// Click the send button
				console.log("Clicking send button for giveaway DM");
				await accountPage.click('[data-testid="dmComposerSendButton"]');
				
				console.log(`Successfully sent giveaway follow-up DM to ${accountLink}`);
			} else {
				console.log("Send button not found for giveaway DM, DM may not be sent");
			}
			
			// Wait for 1 second
			await accountPage.waitForTimeout(1000);
				
			// Increment the sent giveaway DM counter
			this.sentGiveawayDmCount++;
			console.log(`Successfully sent giveaway DM #${this.sentGiveawayDmCount}`);
			
			// Get target giveaway DM count from settings
			const targetGiveawayCount = this.getGiveawayTargetCount();
			console.log(`Giveaway DM progress: ${this.sentGiveawayDmCount}/${targetGiveawayCount}`);
			
			// Check if we've reached the target giveaway DM count
			if (this.sentGiveawayDmCount >= targetGiveawayCount) {
				console.log(`Reached target of ${targetGiveawayCount} giveaway DMs. Workflow complete, closing browser...`);
				await accountPage.close();
				await this.closeBrowser();
				return;
			}
			
			// Close the account page
			await accountPage.close();
			
		} catch (error) {
			console.error(`Error processing giveaway account ${accountLink}:`, error);
			// Try to close the tab if still open
			try {
				if (accountPage) {
					await accountPage.close();
				}
			} catch {
				// Ignore errors during cleanup
			}
		}
	}

	/**
	 * Scroll to load more comments for giveaway workflow
	 */
	private async scrollToLoadMoreGiveawayComments(): Promise<void> {
		if (!this.page || !this.isInitialized || !this.isGiveawayWorkflowActive) {
			console.log("Browser closed or giveaway workflow not active, cannot scroll for comments");
			return;
		}

		try {
			console.log("Scrolling to load more comments for giveaway workflow");
			
			// Track whether we found new content after scrolling
			let foundNewComments = false;
			const maxScrollAttempts = 3; // Limit scroll attempts to avoid infinite scrolling
			
			for (let attempt = 0; attempt < maxScrollAttempts; attempt++) {
				// Get count of comments before scrolling
				const initialCommentCount = await this.countCommentsOnPage();
				
				// Scroll down
				await this.page.evaluate(() => {
					window.scrollBy(0, window.innerHeight);
				});

				// Wait for potential new comments to load
				await this.page.waitForTimeout(1000);
				
				// Check if we got new comments
				const newCommentCount = await this.countCommentsOnPage();
				
				console.log(`Giveaway scroll attempt ${attempt + 1}/${maxScrollAttempts}: Comments before: ${initialCommentCount}, after: ${newCommentCount}`);
				
				if (newCommentCount > initialCommentCount) {
					console.log(`Found ${newCommentCount - initialCommentCount} new comments after scrolling`);
					foundNewComments = true;
					
					// Check these new comments
					await this.checkForGiveawayComments();
					
					// If we've processed a comment, stop scrolling
					if (this.isProcessingGiveawayComment) {
						console.log("Processing a giveaway comment, stopping scroll");
						break;
					}
				}
			}
			
			if (!foundNewComments) {
				console.log("No new comments found after scrolling for giveaway workflow, may need to refresh");
			}
		} catch (error) {
			console.error("Error scrolling for giveaway comments:", error);
		}
	}

	/**
	 * Count the number of comments currently visible on the page (excluding the main post)
	 */
	private async countCommentsOnPage(): Promise<number> {
		if (!this.page) return 0;
		
		try {
			return await this.page.evaluate(() => {
				// Get all tweet articles and exclude the first one (main post)
				const allTweets = document.querySelectorAll('article[data-testid="tweet"]');
				return Math.max(0, allTweets.length - 1); // Subtract 1 to exclude main post
			});
		} catch (error) {
			console.error("Error counting comments on page:", error);
			return 0;
		}
	}

	/**
	 * Process remaining giveaway comments that are above the "Sourced from across X" element
	 * @param comments Array of comments to process
	 */
	private async processRemainingGiveawayComments(comments: { url: string; authorLink: string | null }[]): Promise<void> {
		// Get user's identity link for comparison
		const userIdentityLink = this.getUserIdentityLink();
		console.log("Processing remaining giveaway comments above 'Sourced from across X' element");

		for (const comment of comments) {
			// Skip if we couldn't get the author link
			if (!comment.authorLink) {
				console.log("Skipping comment - could not determine author:", comment.url);
				continue;
			}

			// Skip if the comment is from the current user
			if (comment.authorLink === userIdentityLink) {
				console.log("Skipping comment - authored by current user:", comment.url);
				continue;
			}

			// Skip if we've already visited this account
			if (this.giveawayVisitedAccounts.has(comment.authorLink)) {
				console.log("Skipping comment - account already visited:", comment.authorLink);
				continue;
			}

			console.log("Processing remaining comment:", comment.url);
			// Process this comment
			await this.processSingleGiveawayComment(comment.url, comment.authorLink);
			
			// Check if browser was closed during processing
			if (!this.browser || !this.context || !this.isInitialized) {
				console.log("Browser closed during remaining comment processing");
				return;
			}
		}
	}

	/**
	 * Check for comments on the giveaway post and process them
	 */
	/**
	 * Check for posts on persona profile page and extract content
	 */
	private async checkForPersonaPosts(): Promise<void> {
		if (!this.page || !this.isPersonaWorkflowActive) {
			return;
		}

		// Prevent multiple parallel executions
		if (this.isCheckingPersonaPosts) {
			console.log("Already checking for persona posts, skipping this call");
			return;
		}

		this.isCheckingPersonaPosts = true;

		try {
			const targetPostsCount = this.getPersonaPostsCount();
			console.log(`Persona workflow: checking for posts. Target: ${targetPostsCount}, processed: ${this.personaPostsProcessed}`);

			// Check if we've reached the target number of posts
			if (this.personaPostsProcessed >= targetPostsCount) {
				console.log(`Already processed ${this.personaPostsProcessed}/${targetPostsCount} persona posts, generating prompt...`);
				await this.generatePersonaPrompt();
				return;
			}

			// If we're already processing a post, skip this check
			if (this.isPostTabActive) {
				console.log("Already viewing a post in persona workflow, skipping check");
				return;
			}

			// Get current URL and verify we're on a profile page
			const currentUrl = await this.page.url();
			console.log(`Current URL: ${currentUrl}`);

			if (!currentUrl.includes('/')) {
				console.log("Not on a profile page for persona workflow, skipping post check");
				return;
			}

			// Create a CDP session for reliable tweet detection
			const cdpSession = await this.page.context().newCDPSession(this.page);
			
			console.log("Finding posts to process for persona workflow using CDP...");
			
			// Use a direct JavaScript evaluation approach with CDP for more reliable operation
			const tweetData = await cdpSession.send('Runtime.evaluate', {
				expression: `
					(function() {
						// Find all tweet articles
						const tweetArticles = document.querySelectorAll('article[data-testid="tweet"]');
						console.log("Found " + tweetArticles.length + " tweet articles");
						
						// Extract URLs from tweet articles
						const tweetData = [];
						tweetArticles.forEach(article => {
							// Look for the time element, which is always present in tweets
							const timeElement = article.querySelector('time');
							if (timeElement) {
								// The parent of the time element is the permalink anchor
								const anchorElement = timeElement.closest('a');
								if (anchorElement && anchorElement.href) {
									tweetData.push({
										url: anchorElement.href
									});
								}
							}
						});
						
						console.log("Extracted " + tweetData.length + " tweet data entries");
						return tweetData;
					})()
				`,
				returnByValue: true,
				awaitPromise: false
			});
			
			// Extract tweets from result
			const newPosts: { url: string }[] = tweetData.result.value || [];
			
			console.log(`Found ${newPosts.length} potential posts for persona workflow`);

			// Find first unprocessed post
			let foundUnprocessedPost = false;
			
			for (const post of newPosts) {
				// Check if post has been processed already
				if (!this.personaProcessedPosts.has(post.url)) {
					console.log("Found unprocessed post for persona analysis:", post.url);
					// Process this post immediately
					await this.processSinglePersonaPost(post.url);
					foundUnprocessedPost = true;
					break; // Only process one post at a time
				} else {
					console.log("Skipping already processed post:", post.url);
				}
			}

			// If we didn't find any unprocessed posts, scroll to load more
			if (!foundUnprocessedPost) {
				console.log("No unprocessed posts found in current view, scrolling to find more...");
				await this.scrollToLoadMorePersonaPosts();
			}
		} catch (error) {
			console.error("Error checking for persona posts with CDP:", error);
		} finally {
			this.isCheckingPersonaPosts = false;
		}
	}

	/**
	 * Process a single post in the Persona workflow by opening it in a new tab
	 * @param postUrl The URL of the post to process
	 */
	private async processSinglePersonaPost(postUrl: string): Promise<void> {
		if (!this.browser || !this.context || !this.isPersonaWorkflowActive) {
			return;
		}
		
		const targetPostsCount = this.getPersonaPostsCount();
		
		// If we've reached the target number of posts, stop processing
		if (this.personaPostsProcessed >= targetPostsCount) {
			console.log(`Already processed ${this.personaPostsProcessed}/${targetPostsCount} persona posts, generating prompt...`);
			await this.generatePersonaPrompt();
			return;
		}

		try {
			// Set flag that we're viewing a post
			this.isPostTabActive = true;

			// Open post in new tab
			let postPage;
			try {
				// Double-check browser is still open
				if (!this.browser || !this.context || !await this.isBrowserOpen()) {
					console.log("Browser closed detection during tab creation for persona workflow");
					this.isPostTabActive = false;
					return;
				}
				
				postPage = await this.context.newPage();
			} catch (tabError) {
				console.error("Failed to create new tab for persona workflow:", tabError);
				this.isPostTabActive = false;
				return;
			}

			try {
				console.log(`Opening post in new tab: ${postUrl}`);
				await postPage.goto(postUrl);
				
				// Wait for the post to load
				await postPage.waitForSelector('[data-testid="tweetText"]', { timeout: 5000 }).catch(() => {
					console.log("No tweet text found on post page");
				});

				// Read the full post content using the existing readPostContent method
				const postContent = await this.readPostContent(postPage);
				
				if (postContent && postContent.trim().length > 0) {
					// Apply persona-specific content limits (600 chars, 100 words)
					const limitedContent = this.limitPersonaContent(postContent);
					
					if (limitedContent.trim().length > 0) {
						this.personaPostContent.push(limitedContent);
						console.log(`Added post content to persona analysis (${limitedContent.length} chars): ${limitedContent.substring(0, 100)}...`);
					} else {
						console.log("Post content was empty after limiting, skipping");
					}
				} else {
					console.log("No content found in post, skipping");
				}

				// Mark this post as processed
				this.personaProcessedPosts.add(postUrl);
				this.personaPostsProcessed++;
				
				console.log(`Persona posts processed: ${this.personaPostsProcessed}/${targetPostsCount}, content entries: ${this.personaPostContent.length}`);

				// Check if we've reached the target
				if (this.personaPostsProcessed >= targetPostsCount) {
					console.log(`Reached target of ${targetPostsCount} persona posts. Generating prompt...`);
					await this.generatePersonaPrompt();
				}

			} catch (error) {
				console.error("Error processing persona post:", error);
			} finally {
				// Close the post page
				try {
					if (postPage) {
						await postPage.close();
					}
				} catch {
					// Ignore any errors during cleanup
				}
				
				// Always reset post tab flag
				this.isPostTabActive = false;
			}
		} catch (error) {
			console.error("Unhandled error in persona post processing:", error);
			this.isPostTabActive = false;
		}
	}

	private async extractPersonaPostContent(postElement: any): Promise<string> {
		// This method is no longer needed since we're using readPostContent from new tabs
		// Keeping it for backward compatibility but it won't be called
		return "";
	}

	/**
	 * Limit persona content to maximum characters and words
	 */
	private limitPersonaContent(content: string): string {
		// First limit by characters
		let limitedContent = content.length > this.PERSONA_MAX_CONTENT_LENGTH 
			? content.substring(0, this.PERSONA_MAX_CONTENT_LENGTH) 
			: content;

		// Then limit by words (up to 100 words)
		const words = limitedContent.split(/\s+/).filter(word => word.length > 0);
		if (words.length > 100) {
			limitedContent = words.slice(0, 100).join(' ');
		}

		return limitedContent;
	}

	/**
	 * Scroll to load more persona posts
	 */
	private async scrollToLoadMorePersonaPosts(): Promise<void> {
		if (!this.page) return;

		try {
			console.log("Scrolling to load more persona posts...");
			
			// Scroll down to load more posts
			await this.page.evaluate(() => {
				window.scrollBy(0, window.innerHeight * 2);
			});

			// Wait for potential new posts to load
			await this.page.waitForTimeout(1000);
		} catch (error) {
			console.error("Error scrolling for more persona posts:", error);
		}
	}

	/**
	 * Generate persona prompt from collected post content
	 */
	private async generatePersonaPrompt(): Promise<void> {
		if (!this.isPersonaWorkflowActive || this.personaPostContent.length === 0) {
			console.log("No persona content to process");
			return;
		}

		try {
			console.log(`Generating persona prompt from ${this.personaPostContent.length} posts...`);

			// Join all post content with separator
			const joinedContent = this.personaPostContent.join('<>');
			
			// Get secret key for API call
			const secretKey = this.getSecretKeyFromStorage();
			if (!secretKey) {
				console.error("No secret key found for persona generation");
				
				// Terminate persona workflow and close browser when secret key is missing
				console.log("No secret key found, terminating workflow and closing browser...");
				this.isPersonaWorkflowActive = false;
				this.personaProcessedPosts.clear();
				this.personaPostsProcessed = 0;
				this.personaPostContent = [];
				this.isCheckingPersonaPosts = false;
				console.log("Persona workflow state reset due to missing secret key");
				
				await this.closeBrowser();
				return;
			}

			// Create Supabase client and call the persona generation edge function
			const { createClient } = await import('@supabase/supabase-js');
			const supabase = createClient(
				'https://jliatlqovqdgqpolasdj.supabase.co',
				'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImpsaWF0bHFvdnFkZ3Fwb2xhc2RqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NDUxODgzMDUsImV4cCI6MjA2MDc2NDMwNX0.6VrcB1mFVzQNxPQrwtADu_X5VMYdcb55zFnD-WeM0NE'
			);

			console.log('Calling persona generation edge function with:', {
				secret_key: secretKey.substring(0, 10) + '...',
				post_history_length: joinedContent.length,
				post_count: this.personaPostContent.length
			});

			const { data, error } = await supabase.functions.invoke('persona-generation', {
				body: {
					secret_key: secretKey,
					post_history: joinedContent
				}
			});

			if (error) {
				// Check if error is related to no credits left
				if (error.message && error.message.includes("credits") ||
					error.message && error.message.includes("No credits remaining")) {
					console.error("Persona credits exhausted detected");
					// Notify the renderer process to update persona credits display
					this.notifyPersonaCreditsUpdate(secretKey);
					// Close browser when credits are exhausted
					console.log("Persona credits exhausted, closing browser...");
					await this.closeBrowser();
					return;
				}
				console.error('Persona generation failed:', error);
				console.error('Full error details:', JSON.stringify(error, null, 2));
				
				// Terminate persona workflow and close browser on any error
				console.log("Persona generation error occurred, terminating workflow and closing browser...");
				this.isPersonaWorkflowActive = false;
				this.personaProcessedPosts.clear();
				this.personaPostsProcessed = 0;
				this.personaPostContent = [];
				this.isCheckingPersonaPosts = false;
				console.log("Persona workflow state reset due to error");
				
				await this.closeBrowser();
				return;
			}

			if (data && data.persona) {
				console.log("Generated persona prompt:", data.persona);
				
				// Save to internal storage for cross-process communication
				this.setStorageValue('extracted_persona_prompt', data.persona);
				console.log("Saved persona prompt to internal storage");
				
				// Notify renderer process to update the UI and localStorage
				this.notifyPersonaPromptGenerated(data.persona);

				// Notify the renderer process to update persona credits display after successful generation
				this.notifyPersonaCreditsUpdate(secretKey);

				// Reset persona workflow state before closing browser
				this.isPersonaWorkflowActive = false;
				this.personaProcessedPosts.clear();
				this.personaPostsProcessed = 0;
				this.personaPostContent = [];
				this.isCheckingPersonaPosts = false;
				console.log("Persona workflow state reset");

				// Close browser after successful generation
				console.log("Persona generation complete, closing browser...");
				await this.closeBrowser();
			} else {
				console.error("No persona in response:", data);
				
				// Terminate persona workflow and close browser when no persona is returned
				console.log("No persona returned in response, terminating workflow and closing browser...");
				this.isPersonaWorkflowActive = false;
				this.personaProcessedPosts.clear();
				this.personaPostsProcessed = 0;
				this.personaPostContent = [];
				this.isCheckingPersonaPosts = false;
				console.log("Persona workflow state reset due to missing persona");
				
				await this.closeBrowser();
			}

		} catch (error) {
			console.error("Error generating persona prompt:", error);
			
			// Terminate persona workflow and close browser on any exception
			console.log("Unexpected error during persona generation, terminating workflow and closing browser...");
			this.isPersonaWorkflowActive = false;
			this.personaProcessedPosts.clear();
			this.personaPostsProcessed = 0;
			this.personaPostContent = [];
			this.isCheckingPersonaPosts = false;
			console.log("Persona workflow state reset due to unexpected error");
			
			try {
				await this.closeBrowser();
			} catch (closeError) {
				console.error("Error closing browser during error handling:", closeError);
			}
		}
	}

	private async checkForGiveawayComments(): Promise<void> {
		if (!this.page || !this.isGiveawayWorkflowActive) {
			return;
		}

		// If we're already processing a comment, skip this check
		if (this.isProcessingGiveawayComment) {
			console.log("Already processing a giveaway comment, skipping check");
			return;
		}
		
		// Don't check for comments during redirection
		if (this.isRedirecting) {
			console.log("Currently redirecting in giveaway workflow, skipping comment check");
			return;
		}
		
		// Get target giveaway count from settings
		const targetGiveawayCount = this.getGiveawayTargetCount();
		
		// If we've reached the target number of sent giveaway DMs, stop and close browser
		if (this.sentGiveawayDmCount >= targetGiveawayCount) {
			console.log(`Already sent ${this.sentGiveawayDmCount}/${targetGiveawayCount} giveaway DMs, stopping workflow`);
			// Close browser when we've reached the target
			await this.closeBrowser();
			return;
		}
		
		// Use a hard limit of 500 comments for giveaway workflow to avoid infinite loops
		const GIVEAWAY_MAX_COMMENTS = 500;
		
		// If we've already reached the processing limit, skip
		if (this.giveawayCommentsProcessed >= GIVEAWAY_MAX_COMMENTS) {
			console.log(`Already processed ${this.giveawayCommentsProcessed}/${GIVEAWAY_MAX_COMMENTS} giveaway comments, skipping further processing`);
			// Close browser when we've reached the limit
			await this.closeBrowser();
			return;
		}

		// Verify browser is still open and initialized
		if (!this.isInitialized || !this.browser) {
			console.log("Browser is closed or not initialized, skipping giveaway comment processing");
			return;
		}
		
		try {
			// Create a CDP session for reliable comment detection
			const cdpSession = await this.page.context().newCDPSession(this.page);
			
			console.log("Finding comments to process for giveaway workflow using CDP...");
			
			// Use a direct JavaScript evaluation approach with CDP for more reliable operation
			const commentData = await cdpSession.send('Runtime.evaluate', {
				expression: `
					(function() {
						// Check for "Sourced from across X" element first
						const sourcedElement = Array.from(document.querySelectorAll('span')).find(span => 
							span.textContent && span.textContent.includes('Sourced from across X')
						);
						
						if (sourcedElement) {
							console.log("Found 'Sourced from across X' element - stopping comment gathering");
						}
						
						// Find all tweet articles (both the main post and comments)
						const tweetArticles = document.querySelectorAll('article[data-testid="tweet"]');
						console.log("Found " + tweetArticles.length + " tweet articles (including main post)");
						
						// Skip the first tweet as it's the giveaway post itself
						const commentArticles = Array.from(tweetArticles).slice(1);
						console.log("Found " + commentArticles.length + " comment articles after skipping main post");
						
						// Extract URLs and author information from comment articles that are ABOVE the sourced element
						const commentData = [];
						commentArticles.forEach(article => {
							// If we found the "Sourced from across X" element, only include comments that appear before it
							if (sourcedElement) {
								const articlePosition = article.compareDocumentPosition(sourcedElement);
								// Check if article comes before the sourced element in document order
								if (!(articlePosition & Node.DOCUMENT_POSITION_FOLLOWING)) {
									return; // Skip this comment as it's not above the sourced element
								}
							}
							
							// Look for the time element, which is always present in comments
							const timeElement = article.querySelector('time');
							if (timeElement) {
								// The parent of the time element is the permalink anchor
								const anchorElement = timeElement.closest('a');
								if (anchorElement && anchorElement.href) {
									// Get the author's identity link
									const authorDiv = article.querySelector('div[data-testid="User-Name"]');
									const authorLink = authorDiv ? authorDiv.querySelector('a')?.getAttribute('href') : null;
									
									commentData.push({
										url: anchorElement.href,
										authorLink: authorLink
									});
								}
							}
						});
						
						console.log("Extracted " + commentData.length + " comment data entries");
						return {
							comments: commentData,
							foundSourcedElement: !!sourcedElement
						};
					})()
				`,
				returnByValue: true,
				awaitPromise: false
			});
			
			// Extract comments from result
			const result = commentData.result.value || { comments: [], foundSourcedElement: false };
			const comments: { url: string; authorLink: string | null }[] = result.comments || [];
			const foundSourcedElement = result.foundSourcedElement || false;
			
			console.log(`Found ${comments.length} potential comments for giveaway workflow`);
			
			// If we found the "Sourced from across X" element, process remaining comments and terminate
			if (foundSourcedElement) {
				console.log("'Sourced from across X' element detected - processing remaining comments and terminating workflow");
				
				// Process any remaining valid comments above the sourced element
				await this.processRemainingGiveawayComments(comments);
				
				// Terminate workflow and close browser
				console.log("Terminating giveaway workflow due to 'Sourced from across X' element");
				await this.closeBrowser();
				return;
			}

			// Get user's identity link for comparison
			const userIdentityLink = this.getUserIdentityLink();
			console.log("Current user identity link:", userIdentityLink);

			// Find first unprocessed comment
			let foundUnprocessedComment = false;
			
			for (const comment of comments) {
				// Skip if we couldn't get the author link
				if (!comment.authorLink) {
					console.log("Skipping comment - could not determine author:", comment.url);
					continue;
				}

				// Skip if the comment is from the current user
				if (comment.authorLink === userIdentityLink) {
					console.log("Skipping comment - authored by current user:", comment.url);
					continue;
				}

				// Skip if we've already visited this account
				if (this.giveawayVisitedAccounts.has(comment.authorLink)) {
					console.log("Skipping comment - account already visited:", comment.authorLink);
					continue;
				}

				console.log("Found unprocessed comment for processing:", comment.url);
				// Process this comment immediately
				await this.processSingleGiveawayComment(comment.url, comment.authorLink);
				foundUnprocessedComment = true;
				break; // Only process one comment at a time
			}

			// If we didn't find any unprocessed comments, scroll to load more
			if (!foundUnprocessedComment) {
				console.log("No unprocessed comments found in current view, scrolling to find more...");
				this.giveawayConsecutiveFailedScrolls++;
				
				// If 5 consecutive scrolls failed to find new comments, terminate workflow
				if (this.giveawayConsecutiveFailedScrolls >= 5) {
					console.log("5 consecutive scrolls failed to load new comments - terminating giveaway workflow");
					await this.closeBrowser();
					return;
				}
				
				await this.scrollToLoadMoreGiveawayComments();
			} else {
				// Reset consecutive failed scrolls counter when we find a comment to process
				this.giveawayConsecutiveFailedScrolls = 0;
			}
		} catch (error) {
			console.error("Error checking for giveaway comments with CDP:", error);
		}
	}
}

// Export a singleton instance
export const browserService = new BrowserService();

