// Main renderer process file
// Using IElectronAPI from interfaces.ts for the Window interface

/// <reference path="./interfaces.ts" />

// Define the global counter update function
let updateDmMessageCounter: (() => void) | undefined;

// Define the global comment style counter update function
let updateCommentStyleCounter: (() => void) | undefined;

// Define global counters for giveaway templates
let updateReplyCommentCounter: (() => void) | undefined;
let updateFollowupMessageCounter: (() => void) | undefined;

document.addEventListener("DOMContentLoaded", async () => {
	// Initialize the app
	console.log("Renderer process started");

	// Define type for the API with all needed methods
	type AppApi = {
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
			isLoggedInToX?: (skipNavigation?: boolean) => Promise<boolean>;
			isAtVerificationOrHome?: () => Promise<boolean>;
			saveSession?: () => Promise<boolean>;
			getSessionInfo?: () => Promise<any>;
			clearSession?: () => Promise<boolean>;
			closeBrowser?: () => Promise<boolean>;
			isBrowserOpen?: () => Promise<boolean>;
			onBrowserClosed?: (callback: () => void) => void;
			onPersonaPromptGenerated?: (callback: (personaPrompt: string) => void) => void;
			getCurrentLoginStep?: () => Promise<number>;
			setAutoLoginMode?: (isAutoMode: boolean) => void;
			setDmWorkflowMode?: (isDmWorkflowMode: boolean) => Promise<void>;
		setGiveawayWorkflowMode?: (isGiveawayWorkflowMode: boolean) => Promise<void>;
		setPersonaWorkflowMode?: (isPersonaWorkflowMode: boolean, settings?: { profileLink?: string; postsCount?: number }) => Promise<void>;
		};
		settings: {
			saveKeywords?: (keywords: string) => Promise<boolean>;
			getKeywords?: () => Promise<string>;
			saveEngagementCount?: (count: number) => Promise<boolean>;
			getEngagementCount?: () => Promise<number>;
			saveFeedSource?: (source: string) => Promise<boolean>;
			getFeedSource?: () => Promise<string>;
			saveLoginDetails?: (details: {
				email: string;
				username: string;
				password?: string;
			}) => Promise<void>;
			getLoginDetails?: () => Promise<{
				email: string;
				username: string;
				password?: string;
			}>;
			getAutoLoginMode?: () => Promise<boolean>;
			saveAutoLoginMode?: (isAutoMode: boolean) => Promise<boolean>;
			// DM settings methods
			saveDmKeywords?: (keywords: string) => Promise<boolean>;
			getDmKeywords?: () => Promise<string>;
			saveDmCount?: (count: number) => Promise<boolean>;
			getDmCount?: () => Promise<number>;
			saveDmMessage?: (message: string) => Promise<boolean>;
			getDmMessage?: () => Promise<string>;
			// Giveaway settings methods
			saveGiveawayPostUrl?: (url: string) => Promise<boolean>;
			getGiveawayPostUrl?: () => Promise<string>;
			saveGiveawayReplyTemplate?: (template: string) => Promise<boolean>;
			getGiveawayReplyTemplate?: () => Promise<string>;
			saveGiveawayFollowUpMessage?: (message: string) => Promise<boolean>;
			getGiveawayFollowUpMessage?: () => Promise<string>;
			saveGiveawayTargetCount?: (count: number) => Promise<boolean>;
			getGiveawayTargetCount?: () => Promise<number>;
		};
		posts?: {
			getProcessed?: () => Promise<Array<{url: string; date: string}>>;
			clearProcessed?: () => Promise<void>;
			getDmedUsers?: () => Promise<Array<{url: string; date: string}>>;
			clearDmedUsers?: () => Promise<void>;
		};
	};

	// Get and type the API from window
	const api = window.electronAPI as unknown as AppApi;

	// Debug available API
	console.log("Available API:", api);

	// Display version information
	console.log("API structure:", api);

	if (!api) {
		console.error("electronAPI is not available. Check preload script.");
		return;
	}

	const versionTypes = ["chrome", "node", "electron"] as const;
	for (const type of versionTypes) {
		const element = document.getElementById(`${type}-version`);
		if (element) {
			try {
				const version = await api[type].versions();
				element.innerText = String(version);
			} catch (error) {
				console.error(`Error getting ${type} version:`, error);
				element.innerText = "Not available";
			}
		}
	}

	// Get browser control elements
	const loginButton = document.getElementById("x-login-launch-button") as HTMLButtonElement;
	const closeBrowserButton = document.getElementById(
		"x-browser-close-button"
	);
	const statusText = document.getElementById("login-status");

	// DM tab browser control elements
	const loginButtonDms = document.getElementById("x-login-launch-button-dms") as HTMLButtonElement;
	const closeBrowserButtonDms = document.getElementById(
		"x-browser-close-button-dms"
	);
	const statusTextDms = document.getElementById("login-status-dms");

	// Giveaways tab browser control elements
	const loginButtonGiveaways = document.getElementById("x-login-launch-button-giveaways") as HTMLButtonElement;
	const closeBrowserButtonGiveaways = document.getElementById(
		"x-browser-close-button-giveaways"
	);
	const statusTextGiveaways = document.getElementById("login-status-giveaways");

	// Personas tab browser control elements
	const loginButtonPersonas = document.getElementById("x-login-launch-button-personas") as HTMLButtonElement;
	const closeBrowserButtonPersonas = document.getElementById(
		"x-browser-close-button-personas"
	);
	const statusTextPersonas = document.getElementById("login-status-personas");

	// Add session management UI elements
	const loginSection = document.querySelector(".login-section");
	const sessionInfoContainer = document.createElement("div");
	sessionInfoContainer.className = "session-info";
	sessionInfoContainer.innerHTML = `
		<h4>Session Information</h4>
		<div class="session-details">
			<p id="session-status">Checking session status...</p>
			<p id="session-last-saved" class="session-date"></p>
		</div>
		<button id="clear-session-button" class="danger-button">Clear Saved Session</button>
	`;

	// Add session info container to DOM after login instructions
	if (loginSection) {
		const loginInstructions = document.querySelector(".login-instructions");
		if (loginInstructions && loginInstructions.nextElementSibling) {
			loginSection.insertBefore(
				sessionInfoContainer,
				loginInstructions.nextElementSibling
			);
		} else {
			loginSection.appendChild(sessionInfoContainer);
		}
	}

	// Get session management elements
	const sessionStatus = document.getElementById("session-status");
	const sessionLastSaved = document.getElementById("session-last-saved");
	const clearSessionButton = document.getElementById("clear-session-button");

	// Add variables to track the status check intervals
	let loginStatusCheckInterval: number | null = null;
	let loginStepHeartbeatInterval: number | null = null;

	// Track detection failures for logging
	let stepDetectionFailures = 0;
	const MAX_STEP_DETECTION_FAILURES = 3;

	// Login step constants
	const LOGIN_STEP = {
		NOT_STARTED: 0,
		BROWSER_LAUNCHED: 1,
		EMAIL_ENTERED: 2,
		VERIFICATION: 3,
		PASSWORD_ENTRY: 4,
		LOGGED_IN: 5,
	};

	// Current login step
	let currentStep = 0;

	// Time-based detection fallback flag
	let usingFallbackDetection = false;

	/**
	 * More frequent heartbeat specifically for detecting login steps
	 * This runs more frequently than the main login check to catch UI changes
	 */
	function startLoginStepHeartbeat() {
		// Clear any existing heartbeat first
		stopLoginStepHeartbeat();

		console.log("Starting login step heartbeat (every 500ms)");

		loginStepHeartbeatInterval = window.setInterval(async () => {
			// Only run if we're in the middle of login process (steps 1-4)
			if (
				currentStep < LOGIN_STEP.BROWSER_LAUNCHED ||
				currentStep >= LOGIN_STEP.LOGGED_IN
			) {
				return;
			}

			try {
				// Only check login steps if the API is available
				if (api.browser.getCurrentLoginStep) {
					const currentPageStep =
						await api.browser.getCurrentLoginStep();
					console.log(
						`[Heartbeat] Current page step: ${currentPageStep}, Current tracked step: ${currentStep}`
					);

					// Reset fallback flag if we get a valid step
					if (currentPageStep > 0) {
						if (usingFallbackDetection) {
							console.log(
								"[Heartbeat] Switching back to element-based detection"
							);
							usingFallbackDetection = false;
						}
						stepDetectionFailures = 0;
					}

					// Only update if we're moving forward (prevent jumping backward)
					if (
						currentPageStep > currentStep &&
						currentPageStep <= LOGIN_STEP.LOGGED_IN
					) {
						console.log(
							`[Heartbeat] Step progress detected: ${currentStep} → ${currentPageStep}`
						);
						updateLoginStep(currentPageStep);

						// Update status message based on the current step
						switch (currentPageStep) {
							case LOGIN_STEP.EMAIL_ENTERED:
								updateStatus(
									"Please enter your email...",
									"pending"
								);
								break;
							case LOGIN_STEP.VERIFICATION:
								updateStatus(
									"Verification required. Please complete verification...",
									"pending"
								);
								break;
							case LOGIN_STEP.PASSWORD_ENTRY:
								updateStatus(
									"Please enter your password...",
									"pending"
								);
								break;
							case LOGIN_STEP.LOGGED_IN:
								updateStatus(
									"Successfully logged in to X!",
									"success"
								);

								// Save the session for future use
								if (api.browser.saveSession) {
									await api.browser.saveSession();
									await updateSessionInfo();
								}

								// Stop checking since we're logged in
								stopLoginStatusCheck();
								stopLoginStepHeartbeat();
								break;
						}
					}
				} else {
					stepDetectionFailures++;
					if (stepDetectionFailures >= MAX_STEP_DETECTION_FAILURES) {
						console.error(
							"[Heartbeat] getCurrentLoginStep method not available after multiple attempts - this should not happen!"
						);
						usingFallbackDetection = true;
					}
				}
			} catch (error) {
				stepDetectionFailures++;
				console.error("[Heartbeat] Error detecting login step:", error);

				if (stepDetectionFailures >= MAX_STEP_DETECTION_FAILURES) {
					console.error(
						`[Heartbeat] Step detection failed ${stepDetectionFailures} times, using time-based fallback`
					);
					usingFallbackDetection = true;
				}
			}
		}, 500); // Check every 500ms for more responsive detection
	}

	/**
	 * Stop the login step heartbeat
	 */
	function stopLoginStepHeartbeat() {
		if (window && loginStepHeartbeatInterval) {
			console.log("Stopping login step heartbeat");
			window.clearInterval(loginStepHeartbeatInterval);
			loginStepHeartbeatInterval = null;
		}
		// Reset failure tracking
		stepDetectionFailures = 0;
	}

	// Function to start checking login status periodically
	function startLoginStatusCheck() {
		// Clear any existing interval first
		stopLoginStatusCheck();

		console.log("Starting login status check interval");

		// Don't reset the step here - we're already at step 2 (EMAIL_ENTERED) when this is called

		// Start the more frequent heartbeat for login steps
		startLoginStepHeartbeat();

		// Set up interval to check login status every 3 seconds
		loginStatusCheckInterval = window.setInterval(async () => {
			// Don't proceed if we're already logged in
			if (currentStep === LOGIN_STEP.LOGGED_IN) {
				console.log("Already logged in, stopping checks");
				stopLoginStatusCheck();
				stopLoginStepHeartbeat();
				return;
			}

			try {
				// First, let's check if we're already logged in
				if (api.browser.isLoggedInToX) {
					const isLoggedIn = await api.browser.isLoggedInToX(true);

					if (isLoggedIn && currentStep !== LOGIN_STEP.LOGGED_IN) {
						console.log("Auto-detected successful login!");

						// Update state to logged in
						updateLoginStep(LOGIN_STEP.LOGGED_IN);
						updateStatus("Successfully logged in to X!", "success");

						// Save the session for future use
						if (api.browser.saveSession) {
							await api.browser.saveSession();
							await updateSessionInfo();
						}

						// Check which tab we're in and set the appropriate workflow mode again
						// This ensures the flag is set correctly after login
						const dmTab = document.querySelector('.tabs-content-dm');
						const giveawayTab = document.querySelector('.tabs-content-giveaways');
						const isDmTabActive = dmTab?.classList.contains('active');
						const isGiveawayTabActive = giveawayTab?.classList.contains('active');
						
						if (isDmTabActive && api.browser.setDmWorkflowMode) {
							console.log("Re-enabling DM workflow mode after successful login");
							api.browser.setDmWorkflowMode(true);
						} else if (isGiveawayTabActive && api.browser.setGiveawayWorkflowMode) {
							console.log("Re-enabling Giveaway workflow mode after successful login");
							api.browser.setGiveawayWorkflowMode(true);
						}

						// Stop checking since we're logged in
						stopLoginStatusCheck();
						stopLoginStepHeartbeat();
						return;
					}
				}

				// If we're using fallback detection or the enhanced API isn't available
				if (
					usingFallbackDetection ||
					!api.browser.getCurrentLoginStep
				) {
					if (!usingFallbackDetection) {
						console.warn(
							"FALLBACK DETECTION ACTIVATED! getCurrentLoginStep method not available - this should not happen!"
						);
						usingFallbackDetection = true;
					}

					// Use basic time-based detection for steps
					// Only proceed if we haven't detected step 2 yet
					if (
						currentStep < LOGIN_STEP.EMAIL_ENTERED &&
						api.browser.isAtVerificationOrHome
					) {
						const isPastInitialScreen =
							await api.browser.isAtVerificationOrHome();

						if (isPastInitialScreen) {
							console.log(
								"[Fallback] Detected user is past initial screen"
							);
							updateLoginStep(LOGIN_STEP.EMAIL_ENTERED);
							updateStatus(
								"Please enter your email...",
								"pending"
							);
						}
					}
				}
			} catch (error) {
				console.error("Error in automatic login status check:", error);
				// Don't stop checking or show error to user - just log it
			}
		}, 3000); // Check every 3 seconds
	}

	// Function to stop checking login status
	function stopLoginStatusCheck() {
		if (window && loginStatusCheckInterval) {
			console.log("Stopping automatic login status checks");
			window.clearInterval(loginStatusCheckInterval);
			loginStatusCheckInterval = null;
		}

		// Also stop the step heartbeat
		stopLoginStepHeartbeat();
	}

	// Function to update UI to indicate current login step
	function updateLoginStep(step: number) {
		// Update progress steps
		const allProgressSteps = document.querySelectorAll(".progress-step");
		const allInstructionSteps =
			document.querySelectorAll(".instruction-step");

		console.log(`Updating login step to ${step}`);

		allProgressSteps.forEach((stepElement) => {
			const dataStep = parseInt(
				stepElement.getAttribute("data-step") || "0"
			);
			stepElement.classList.remove("active", "complete");

			if (dataStep === step) {
				stepElement.classList.add("active");
			} else if (dataStep < step) {
				stepElement.classList.add("complete");
			}
		});

		// Update instruction steps
		allInstructionSteps.forEach((instructionElement) => {
			const dataStep = parseInt(
				instructionElement.getAttribute("data-step") || "0"
			);
			instructionElement.classList.remove("active", "complete");

			if (dataStep === step) {
				instructionElement.classList.add("active");
			} else if (dataStep < step) {
				instructionElement.classList.add("complete");
			}
		});

		// Mark step 5 specially - all steps should be marked as complete
		if (step === LOGIN_STEP.LOGGED_IN) {
			allProgressSteps.forEach((stepElement) => {
				stepElement.classList.remove("active");
				// Make all steps complete for the final step
				stepElement.classList.add("complete");
			});

			allInstructionSteps.forEach((instructionElement) => {
				instructionElement.classList.remove("active");
				// Make all instruction steps complete for the final step
				instructionElement.classList.add("complete");
			});
		}

		// Update current step
		currentStep = step;
	}

	// Function to update status message with appropriate styling
	function updateStatus(
		message: string,
		type:
			| "default"
			| "pending"
			| "loading"
			| "success"
			| "error" = "default"
	) {
		const statusElements = [statusText, statusTextDms, statusTextGiveaways, statusTextPersonas];
		
		statusElements.forEach(element => {
			if (element) {
				element.textContent = message;

				// Remove all status classes
				element.classList.remove(
					"status-pending",
					"status-loading",
					"status-success",
					"status-error"
				);

				// Add appropriate status class
				if (type !== "default") {
					element.classList.add(`status-${type}`);
				}
			}
		});
	}

	// Function to update session information UI
	async function updateSessionInfo() {
		if (!sessionStatus || !sessionLastSaved) return;

		try {
			if (api.browser.getSessionInfo) {
				const sessionInfo = await api.browser.getSessionInfo();

				if (sessionInfo.hasSession) {
					sessionStatus.textContent = "Session available";
					sessionStatus.classList.add("session-available");
					sessionStatus.classList.remove(
						"session-unavailable",
						"session-error"
					);

					if (sessionInfo.lastSaved) {
						const date = new Date(sessionInfo.lastSaved);
						sessionLastSaved.textContent = `Last saved: ${date.toLocaleString()}`;
					}
				} else {
					sessionStatus.textContent = "Session unavailable";
					sessionStatus.classList.add("session-unavailable");
					sessionStatus.classList.remove(
						"session-available",
						"session-error"
					);
				}
			} else {
				sessionStatus.textContent = "Session info unavailable";
				sessionStatus.classList.add("session-error");
				sessionLastSaved.textContent = "";
			}
		} catch (error) {
			console.error("Error getting session info:", error);
			sessionStatus.textContent = "Error checking session";
			sessionStatus.classList.add("session-error");
			sessionStatus.classList.remove(
				"session-available",
				"session-unavailable"
			);
			sessionLastSaved.textContent = "";
		}
	}

	// Helper: Enable/disable launch browser buttons based on secret key validity
	function setLaunchButtonEnabled(enabled: boolean) {
		const launchButtons = [loginButton, loginButtonDms, loginButtonGiveaways, loginButtonPersonas];
		
		launchButtons.forEach(button => {
			if (button) {
				button.disabled = !enabled;
				if (enabled) {
					button.classList.remove("disabled");
				} else {
					button.classList.add("disabled");
				}
			}
		});
	}

	// Helper: Enable/disable specific launch browser button
	function setSpecificLaunchButtonEnabled(buttonElement: HTMLButtonElement | null, enabled: boolean) {
		if (buttonElement) {
			buttonElement.disabled = !enabled;
			if (enabled) {
				buttonElement.classList.remove("disabled");
			} else {
				buttonElement.classList.add("disabled");
			}
		}
	}

	// Disable by default on load
	setLaunchButtonEnabled(false);

	// Update validateAndDisplaySecretKey to handle separate buttons
	async function validateAndDisplaySecretKey(secretKey: string) {
		try {
			// Use hardcoded Supabase credentials for reliability in packaged app
			const supabaseUrl = "https://jliatlqovqdgqpolasdj.supabase.co";
			const supabaseAnonKey = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImpsaWF0bHFvdnFkZ3Fwb2xhc2RqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NDUxODgzMDUsImV4cCI6MjA2MDc2NDMwNX0.6VrcB1mFVzQNxPQrwtADu_X5VMYdcb55zFnD-WeM0NE";

			const response = await fetch(`${supabaseUrl}/functions/v1/validate-secret-key`, {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					'Authorization': `Bearer ${supabaseAnonKey}`,
				},
				body: JSON.stringify({ secret_key: secretKey })
			});
			if (!response.ok) {
				throw new Error(`Validation failed: ${response.status} ${response.statusText}`);
			}
			const data = await response.json();
			if (!data) {
				throw new Error("No data received from validation");
			}
			console.log(data);

			const expiryDate = new Date(data.expiry_date);
			const today = new Date();
			const isExpired = expiryDate < today;
			const hasCommentCredits = data.comment_credits > 0;
			const hasDmCredits = data.dm_credits > 0;
			const hasPersonaCredits = data.persona_credits > 0;

			if (secretKeyValidation) {
				secretKeyValidation.classList.remove('valid', 'invalid', 'warning');
				if (isExpired) {
					secretKeyValidation.classList.add('invalid', 'visible');
				} else if (!hasCommentCredits && !hasDmCredits && !hasPersonaCredits) {
					secretKeyValidation.classList.add('warning', 'visible');
				} else {
					secretKeyValidation.classList.add('valid', 'visible');
				}
				
				const validationMessage = secretKeyValidation.querySelector('.validation-message');
				if (validationMessage) {
					if (isExpired) {
						validationMessage.textContent = 'Secret key has expired';
					} else if (!hasCommentCredits && !hasDmCredits && !hasPersonaCredits) {
						validationMessage.textContent = 'No credits remaining';
					} else {
						validationMessage.textContent = 'Secret key is valid';
					}
				}
			}
			
			// Update comment credits display
			if (remainingCommentCredits) {
				if (isExpired) {
					remainingCommentCredits.textContent = 'EXPIRED';
				} else {
					remainingCommentCredits.textContent = data.comment_credits.toString();
					// Add visual indicator when comment credits are zero
					if (!hasCommentCredits) {
						remainingCommentCredits.classList.add('credits-exhausted');
					} else {
						remainingCommentCredits.classList.remove('credits-exhausted');
					}
				}
			}
			
			// Update DM credits display
			if (remainingDmCredits) {
				if (isExpired) {
					remainingDmCredits.textContent = 'EXPIRED';
				} else {
					remainingDmCredits.textContent = data.dm_credits.toString();
					// Add visual indicator when DM credits are zero
					if (!hasDmCredits) {
						remainingDmCredits.classList.add('credits-exhausted');
					} else {
						remainingDmCredits.classList.remove('credits-exhausted');
					}
				}
			}
			
			// Update Persona credits display
			if (remainingPersonaCredits) {
				if (isExpired) {
					remainingPersonaCredits.textContent = 'EXPIRED';
				} else {
					remainingPersonaCredits.textContent = data.persona_credits.toString();
					// Add visual indicator when Persona credits are zero
					if (!hasPersonaCredits) {
						remainingPersonaCredits.classList.add('credits-exhausted');
					} else {
						remainingPersonaCredits.classList.remove('credits-exhausted');
					}
				}
			}
			
			if (secretKeyError) {
				secretKeyError.textContent = '';
				secretKeyError.style.display = 'none';
			}
			
							// Enable/disable each launch button based on its specific credit type and expiry
				if (!isExpired) {
					// For comments button, enable only if comment credits are available
					setSpecificLaunchButtonEnabled(loginButton, hasCommentCredits);
					
					// For DMs button, enable only if DM credits are available
					setSpecificLaunchButtonEnabled(loginButtonDms, hasDmCredits);
					
					// For Giveaways button, enable only if DM credits are available
					setSpecificLaunchButtonEnabled(loginButtonGiveaways, hasDmCredits);
					
					// For Personas button, enable only if persona credits are available
					setSpecificLaunchButtonEnabled(loginButtonPersonas, hasPersonaCredits);
				} else {
					// If expired, disable all buttons
					setLaunchButtonEnabled(false);
				}
		} catch (error) {
			console.error('Error validating secret key:', error);
			if (secretKeyError) {
				secretKeyError.textContent = error instanceof Error ? error.message : 'Failed to validate secret key';
				secretKeyError.style.display = 'block';
			}
			if (secretKeyValidation) {
				secretKeyValidation.classList.remove('valid', 'warning');
				secretKeyValidation.classList.add('invalid', 'visible');
				const validationMessage = secretKeyValidation.querySelector('.validation-message');
				if (validationMessage) {
					validationMessage.textContent = 'Invalid secret key';
				}
			}
			if (remainingCommentCredits) {
				remainingCommentCredits.textContent = '-';
				remainingCommentCredits.classList.remove('credits-exhausted');
			}
			if (remainingDmCredits) {
				remainingDmCredits.textContent = '-';
				remainingDmCredits.classList.remove('credits-exhausted');
			}
			if (remainingPersonaCredits) {
				remainingPersonaCredits.textContent = '-';
				remainingPersonaCredits.classList.remove('credits-exhausted');
			}
			// Disable all launch buttons on error
			setLaunchButtonEnabled(false);
		}
	}

	// Helper function to enable/disable secret key form
	function setSecretKeyFormEnabled(enabled: boolean) {
		const secretKeyForm = document.getElementById("secret-key-form") as HTMLFormElement;
		const secretKeyInput = document.getElementById("secret-key") as HTMLInputElement;
		const secretKeySubmit = document.getElementById("secret-key-submit") as HTMLButtonElement;
		
		if (secretKeyForm && secretKeyInput && secretKeySubmit) {
			secretKeyInput.disabled = !enabled;
			secretKeySubmit.disabled = !enabled;
			
			if (enabled) {
				secretKeyForm.classList.remove("disabled-form");
				secretKeySubmit.classList.remove("disabled");
			} else {
				secretKeyForm.classList.add("disabled-form");
				secretKeySubmit.classList.add("disabled");
			}
		}
	}

	// Launch Browser button click handler
	if (loginButton) {
		console.log("Adding event listener to login button");
		loginButton.addEventListener("click", async () => {
			console.log("Login button clicked");
			try {
				updateStatus("Initializing browser...", "loading");
				updateLoginStep(LOGIN_STEP.BROWSER_LAUNCHED);

				console.log("Browser API available:", !!api.browser.initialize);

				// Get the secret key from localStorage
				const secretKey = localStorage.getItem('x_secret_key');
				if (!secretKey) {
					console.error("Secret key not found in local storage");
					updateStatus("Secret key not found. Please enter a valid secret key in the Activate Your App section.", "error");
					return;
				}

				// Disable the secret key form while browser is open
				setSecretKeyFormEnabled(false);

				// Initialize the browser
				if (api.browser.initialize && api.browser.navigateToXLogin) {
					try {
						await api.browser.initialize({ secretKey });

						// Set auto login mode based on toggle state
						if (loginModeToggle && api.browser.setAutoLoginMode) {
							const isAutoMode = loginModeToggle.checked;
							console.log(
								`Setting initial auto login mode to: ${
									isAutoMode ? "automatic" : "manual"
								}`
							);
							api.browser.setAutoLoginMode(isAutoMode);
						}

						// Explicitly disable DM workflow mode for regular engagement
						if (api.browser.setDmWorkflowMode) {
							console.log("Disabling DM workflow mode for regular engagement");
							api.browser.setDmWorkflowMode(false);
						}

						// Navigate to X login page
						updateStatus("Navigating to X login page...", "loading");
						await api.browser.navigateToXLogin();

						updateStatus(
							"Please login to X in the browser window",
							"pending"
						);
						updateLoginStep(LOGIN_STEP.EMAIL_ENTERED);

						// Reset fallback detection flag
						usingFallbackDetection = false;

						// Start checking login status periodically
						startLoginStatusCheck();
					} catch (browserError) {
						console.error("Browser initialization error:", browserError);
						updateStatus(
							"Failed to launch browser. See error details below.",
							"error"
						);
						displayBrowserError(browserError);
						// Re-enable the secret key form since browser failed to initialize
						setSecretKeyFormEnabled(true);
					}
				} else {
					console.error("Browser API methods unavailable:", {
						initialize: !!api.browser.initialize,
						navigateToXLogin: !!api.browser.navigateToXLogin,
					});
					updateStatus(
						"Browser initialization not available.",
						"error"
					);
					displayBrowserError("Browser initialization API not available. This could indicate a problem with the application setup.");
					// Re-enable the secret key form since browser failed to initialize
					setSecretKeyFormEnabled(true);
				}
			} catch (error) {
				console.error("Error launching browser:", error);
				updateStatus(
					"Failed to launch browser. See error details below.",
					"error"
				);
				displayBrowserError(error);
				// Re-enable the secret key form on error
				setSecretKeyFormEnabled(true);
			}
		});
	}

	// Launch Browser button click handler for DMs tab
	if (loginButtonDms) {
		console.log("Adding event listener to DMs login button");
		loginButtonDms.addEventListener("click", async () => {
			console.log("DMs login button clicked");
			try {
				updateStatus("Initializing browser...", "loading");
				updateLoginStep(LOGIN_STEP.BROWSER_LAUNCHED);

				console.log("Browser API available:", !!api.browser.initialize);

				// Get the secret key from localStorage
				const secretKey = localStorage.getItem('x_secret_key');
				if (!secretKey) {
					console.error("Secret key not found in local storage");
					updateStatus("Secret key not found. Please enter a valid secret key in the Activate Your App section.", "error");
					return;
				}

				// Disable the secret key form while browser is open
				setSecretKeyFormEnabled(false);

				// Initialize the browser
				if (api.browser.initialize && api.browser.navigateToXLogin) {
					try {
						await api.browser.initialize({ secretKey });

						// Set auto login mode based on toggle state
						if (loginModeToggleDms && api.browser.setAutoLoginMode) {
							const isAutoMode = loginModeToggleDms.checked;
							console.log(
								`Setting initial auto login mode to: ${
									isAutoMode ? "automatic" : "manual"
								}`
							);
							api.browser.setAutoLoginMode(isAutoMode);
						}

						// Set DM workflow mode to true since we're launching from DM tab
						if (api.browser.setDmWorkflowMode) {
							console.log("Enabling DM workflow mode");
							api.browser.setDmWorkflowMode(true);
						} else {
							console.error("DM workflow mode setting is not available");
						}

						// Navigate to X login page
						updateStatus("Navigating to X login page...", "loading");
						await api.browser.navigateToXLogin();

						updateStatus(
							"Please login to X in the browser window",
							"pending"
						);
						updateLoginStep(LOGIN_STEP.EMAIL_ENTERED);

						// Reset fallback detection flag
						usingFallbackDetection = false;

						// Start checking login status periodically
						startLoginStatusCheck();
					} catch (browserError) {
						console.error("Browser initialization error:", browserError);
						updateStatus(
							"Failed to launch browser. See error details below.",
							"error"
						);
						displayBrowserError(browserError);
						// Re-enable the secret key form since browser failed to initialize
						setSecretKeyFormEnabled(true);
					}
				} else {
					console.error("Browser API methods unavailable:", {
						initialize: !!api.browser.initialize,
						navigateToXLogin: !!api.browser.navigateToXLogin,
					});
					updateStatus(
						"Browser initialization not available.",
						"error"
					);
					displayBrowserError("Browser initialization API not available. This could indicate a problem with the application setup.");
					// Re-enable the secret key form since browser failed to initialize
					setSecretKeyFormEnabled(true);
				}
			} catch (error) {
				console.error("Error launching browser:", error);
				updateStatus(
					"Failed to launch browser. See error details below.",
					"error"
				);
				displayBrowserError(error);
				// Re-enable the secret key form on error
				setSecretKeyFormEnabled(true);
			}
		});
	}

	// Launch Browser button click handler for Giveaways tab
	if (loginButtonGiveaways) {
		console.log("Adding event listener to Giveaways login button");
		loginButtonGiveaways.addEventListener("click", async () => {
			console.log("Giveaways login button clicked");
			try {
				updateStatus("Initializing browser...", "loading");
				updateLoginStep(LOGIN_STEP.BROWSER_LAUNCHED);

				console.log("Browser API available:", !!api.browser.initialize);

				// Get the secret key from localStorage
				const secretKey = localStorage.getItem('x_secret_key');
				if (!secretKey) {
					console.error("Secret key not found in local storage");
					updateStatus("Secret key not found. Please enter a valid secret key in the Activate Your App section.", "error");
					return;
				}

				// Disable the secret key form while browser is open
				setSecretKeyFormEnabled(false);

				// Initialize the browser
				if (api.browser.initialize && api.browser.navigateToXLogin) {
					try {
						await api.browser.initialize({ secretKey });

						// Set auto login mode based on toggle state
						if (loginModeToggleGiveaways && api.browser.setAutoLoginMode) {
							const isAutoMode = loginModeToggleGiveaways.checked;
							console.log(
								`Setting initial auto login mode to: ${
									isAutoMode ? "automatic" : "manual"
								}`
							);
							api.browser.setAutoLoginMode(isAutoMode);
						}

						// Set Giveaways workflow mode to true since we're launching from Giveaways tab
						if (api.browser.setGiveawayWorkflowMode) {
							console.log("Enabling Giveaways workflow mode");
							api.browser.setGiveawayWorkflowMode(true);
						} else {
							console.error("Giveaways workflow mode setting is not available");
						}

						// Navigate to X login page
						updateStatus("Navigating to X login page...", "loading");
						await api.browser.navigateToXLogin();

						updateStatus(
							"Please login to X in the browser window",
							"pending"
						);
						updateLoginStep(LOGIN_STEP.EMAIL_ENTERED);

						// Reset fallback detection flag
						usingFallbackDetection = false;

						// Start checking login status periodically
						startLoginStatusCheck();
					} catch (browserError) {
						console.error("Browser initialization error:", browserError);
						updateStatus(
							"Failed to launch browser. See error details below.",
							"error"
						);
						displayBrowserError(browserError);
						// Re-enable the secret key form since browser failed to initialize
						setSecretKeyFormEnabled(true);
					}
				} else {
					console.error("Browser API methods unavailable:", {
						initialize: !!api.browser.initialize,
						navigateToXLogin: !!api.browser.navigateToXLogin,
					});
					updateStatus(
						"Browser initialization not available.",
						"error"
					);
					displayBrowserError("Browser initialization API not available. This could indicate a problem with the application setup.");
					// Re-enable the secret key form since browser failed to initialize
					setSecretKeyFormEnabled(true);
				}
			} catch (error) {
				console.error("Error launching browser:", error);
				updateStatus(
					"Failed to launch browser. See error details below.",
					"error"
				);
				displayBrowserError(error);
				// Re-enable the secret key form on error
				setSecretKeyFormEnabled(true);
			}
		});
	}

	// Launch Browser button click handler for Personas tab
	if (loginButtonPersonas) {
		console.log("Adding event listener to Personas login button");
		loginButtonPersonas.addEventListener("click", async () => {
			console.log("Personas login button clicked");
			try {
				updateStatus("Initializing browser...", "loading");
				updateLoginStep(LOGIN_STEP.BROWSER_LAUNCHED);

				console.log("Browser API available:", !!api.browser.initialize);

				// Get the secret key from localStorage
				const secretKey = localStorage.getItem('x_secret_key');
				if (!secretKey) {
					console.error("Secret key not found in local storage");
					updateStatus("Secret key not found. Please enter a valid secret key in the Activate Your App section.", "error");
					return;
				}

				// Disable the secret key form while browser is open
				setSecretKeyFormEnabled(false);

				// Initialize the browser
				if (api.browser.initialize && api.browser.navigateToXLogin) {
					try {
						await api.browser.initialize({ secretKey });

						// Set auto login mode based on toggle state
						if (loginModeTogglePersonas && api.browser.setAutoLoginMode) {
							const isAutoMode = loginModeTogglePersonas.checked;
							console.log(
								`Setting initial auto login mode to: ${
									isAutoMode ? "automatic" : "manual"
								}`
							);
							api.browser.setAutoLoginMode(isAutoMode);
						}

						// Explicitly disable DM and Giveaway workflow modes for Personas
						if (api.browser.setDmWorkflowMode) {
							console.log("Disabling DM workflow mode for Personas");
							await api.browser.setDmWorkflowMode(false);
						}

						if (api.browser.setGiveawayWorkflowMode) {
							console.log("Disabling Giveaway workflow mode for Personas");
							await api.browser.setGiveawayWorkflowMode(false);
						}

						// Enable Persona workflow mode for Personas tab
						if (api.browser.setPersonaWorkflowMode) {
							console.log("Enabling Persona workflow mode for Personas");
							
							// Get persona settings from localStorage
							const profileLink = localStorage.getItem('x_persona_profile_link') || undefined;
							const postsCountStr = localStorage.getItem('x_persona_posts_count');
							const postsCount = postsCountStr ? parseInt(postsCountStr) : undefined;
							
							await api.browser.setPersonaWorkflowMode(true, {
								profileLink,
								postsCount
							});
						}

						// Navigate to X login page
						updateStatus("Navigating to X login page...", "loading");
						await api.browser.navigateToXLogin();

						updateStatus(
							"Please login to X in the browser window",
							"pending"
						);
						updateLoginStep(LOGIN_STEP.EMAIL_ENTERED);

						// Reset fallback detection flag
						usingFallbackDetection = false;

						// Start checking login status periodically
						startLoginStatusCheck();
					} catch (browserError) {
						console.error("Browser initialization error:", browserError);
						updateStatus(
							"Failed to launch browser. See error details below.",
							"error"
						);
						displayBrowserError(browserError);
						// Re-enable the secret key form since browser failed to initialize
						setSecretKeyFormEnabled(true);
					}
				} else {
					console.error("Browser API methods unavailable:", {
						initialize: !!api.browser.initialize,
						navigateToXLogin: !!api.browser.navigateToXLogin,
					});
					updateStatus(
						"Browser initialization not available.",
						"error"
					);
					displayBrowserError("Browser initialization API not available. This could indicate a problem with the application setup.");
					// Re-enable the secret key form since browser failed to initialize
					setSecretKeyFormEnabled(true);
				}
			} catch (error) {
				console.error("Error launching browser:", error);
				updateStatus(
					"Failed to launch browser. See error details below.",
					"error"
				);
				displayBrowserError(error);
				// Re-enable the secret key form on error
				setSecretKeyFormEnabled(true);
			}
		});
	}

	// Update close browser to stop checking login status
	if (closeBrowserButton) {
		closeBrowserButton.addEventListener("click", async () => {
			try {
				// Stop checking login status when browser is closed
				stopLoginStatusCheck();
				stopLoginStepHeartbeat();

				if (api.browser.closeBrowser) {
					await api.browser.closeBrowser();
					updateStatus("Browser closed successfully.", "success");
					// Reset login progress UI
					resetLoginProgress();
					// Re-enable the secret key form when browser is closed
					setSecretKeyFormEnabled(true);
				} else {
					updateStatus(
						"Browser close functionality not available.",
						"error"
					);
				}
			} catch (error) {
				console.error("Error closing browser:", error);
				updateStatus("Failed to close browser.", "error");
				// Re-enable the secret key form on error
				setSecretKeyFormEnabled(true);
			}
		});
	}

	// Update close browser for DMs tab
	if (closeBrowserButtonDms) {
		closeBrowserButtonDms.addEventListener("click", async () => {
			try {
				// Stop checking login status when browser is closed
				stopLoginStatusCheck();
				stopLoginStepHeartbeat();

				if (api.browser.closeBrowser) {
					await api.browser.closeBrowser();
					updateStatus("Browser closed successfully.", "success");
					// Reset login progress UI
					resetLoginProgress();
					// Re-enable the secret key form when browser is closed
					setSecretKeyFormEnabled(true);
				} else {
					updateStatus(
						"Browser close functionality not available.",
						"error"
					);
				}
			} catch (error) {
				console.error("Error closing browser:", error);
				updateStatus("Failed to close browser.", "error");
				// Re-enable the secret key form on error
				setSecretKeyFormEnabled(true);
			}
		});
	}

	// Update close browser for Giveaways tab
	if (closeBrowserButtonGiveaways) {
		closeBrowserButtonGiveaways.addEventListener("click", async () => {
			try {
				// Stop checking login status when browser is closed
				stopLoginStatusCheck();
				stopLoginStepHeartbeat();

				if (api.browser.closeBrowser) {
					await api.browser.closeBrowser();
					updateStatus("Browser closed successfully.", "success");
					// Reset login progress UI
					resetLoginProgress();
					// Re-enable the secret key form when browser is closed
					setSecretKeyFormEnabled(true);
				} else {
					updateStatus(
						"Browser close functionality not available.",
						"error"
					);
				}
			} catch (error) {
				console.error("Error closing browser:", error);
				updateStatus("Failed to close browser.", "error");
				// Re-enable the secret key form on error
				setSecretKeyFormEnabled(true);
			}
		});
	}

	// Update close browser for Personas tab
	if (closeBrowserButtonPersonas) {
		closeBrowserButtonPersonas.addEventListener("click", async () => {
			try {
				// Stop checking login status when browser is closed
				stopLoginStatusCheck();
				stopLoginStepHeartbeat();

				if (api.browser.closeBrowser) {
					await api.browser.closeBrowser();
					updateStatus("Browser closed successfully.", "success");
					// Reset login progress UI
					resetLoginProgress();
					// Re-enable the secret key form when browser is closed
					setSecretKeyFormEnabled(true);
				} else {
					updateStatus(
						"Browser close functionality not available.",
						"error"
					);
				}
			} catch (error) {
				console.error("Error closing browser:", error);
				updateStatus("Failed to close browser.", "error");
				// Re-enable the secret key form on error
				setSecretKeyFormEnabled(true);
			}
		});
	}

	// Clear Session button click handler
	if (clearSessionButton) {
		clearSessionButton.addEventListener("click", async () => {
			try {
				if (api.browser.clearSession) {
					const cleared = await api.browser.clearSession();
					if (cleared) {
						console.log("Session cleared successfully");
						await updateSessionInfo();
					} else {
						console.error("Failed to clear session");
					}
				}
			} catch (error) {
				console.error("Error clearing session:", error);
			}
		});
	}

	// Listen for browser closed events (e.g., when browser is closed manually)
	if (api.browser.onBrowserClosed) {
		api.browser.onBrowserClosed(() => {
			console.log("Received browser-closed event");
			// Stop checking login status
			stopLoginStatusCheck();
			stopLoginStepHeartbeat();
			// Reset login progress UI
			resetLoginProgress();
			// Re-enable the secret key form when browser is closed
			setSecretKeyFormEnabled(true);
		});
	}

	// Listen for persona prompt generated events
	if (api.browser.onPersonaPromptGenerated) {
		api.browser.onPersonaPromptGenerated((personaPrompt: string) => {
			console.log("Received persona-prompt-generated event:", personaPrompt);
			
			// Update localStorage
			try {
				localStorage.setItem('x_extracted_persona_prompt', personaPrompt);
				console.log("Updated persona prompt in localStorage");
			} catch (error) {
				console.error("Failed to update persona prompt in localStorage:", error);
			}
			
			// Update the UI element if it exists
			const promptTextarea = document.getElementById('extracted-persona-prompt') as HTMLTextAreaElement;
			if (promptTextarea) {
				promptTextarea.value = personaPrompt;
				console.log("Updated persona prompt in UI");
				
				// Trigger input event to update any counters
				promptTextarea.dispatchEvent(new Event('input', { bubbles: true }));
			} else {
				console.log("Persona prompt textarea not found in DOM");
			}
		});
	}

	// Initialize session information
	await updateSessionInfo();

	// Keyword Entry UI Elements
	const engagementSettingsForm = document.getElementById(
		"engagement-settings-form"
	) as HTMLFormElement;
	const keywordInput = document.getElementById(
		"keyword-input"
	) as HTMLInputElement;
	const engagementCountInput = document.getElementById(
		"engagement-count"
	) as HTMLInputElement;
	const commentStyleInput = document.getElementById(
		"comment-style"
	) as HTMLTextAreaElement;
	const keywordError = document.getElementById("keyword-error");
	const engagementError = document.getElementById("engagement-error");
	const commentStyleError = document.getElementById("comment-style-error");
	const settingsSavedNotification = document.getElementById(
		"settings-saved-notification"
	);
	const keywordExamples = document.querySelectorAll(".keyword-example");

	// Feed source segmented buttons
	const feedHomeRadio = document.getElementById("feed-home") as HTMLInputElement;
	const feedFollowingRadio = document.getElementById("feed-following") as HTMLInputElement;
	const feedSearchRadio = document.getElementById("feed-search") as HTMLInputElement;
	const keywordInputGroup = keywordInput?.closest(".form-group");

	// Function to handle feed source change
	function handleFeedSourceChange() {
		const selectedSource = document.querySelector('input[name="feed-source"]:checked') as HTMLInputElement;
		
		// Enable/disable keyword input based on selection rather than hiding it
		if (keywordInputGroup && selectedSource && keywordInput) {
			if (selectedSource.value === "search") {
				keywordInput.disabled = false;
				keywordInput.setAttribute("required", "true");
				keywordInput.classList.remove("disabled-input");
				// Show keyword examples
				const keywordExamplesElement = keywordInputGroup.querySelector('.keyword-examples');
				if (keywordExamplesElement) {
					(keywordExamplesElement as HTMLElement).style.display = "flex";
				}
			} else {
				keywordInput.disabled = true;
				keywordInput.removeAttribute("required");
				keywordInput.classList.add("disabled-input");
				// Hide keyword examples when input is disabled
				const keywordExamplesElement = keywordInputGroup.querySelector('.keyword-examples');
				if (keywordExamplesElement) {
					(keywordExamplesElement as HTMLElement).style.display = "none";
				}
			}
		}

		console.log(`Feed source changed to: ${selectedSource?.value}`);
	}

	// Add event listeners to feed source radio buttons
	[feedHomeRadio, feedFollowingRadio, feedSearchRadio].forEach(radio => {
		if (radio) {
			radio.addEventListener("change", handleFeedSourceChange);
		}
	});

	// Function to load saved Persona settings
	async function loadSavedPersonaSettings() {
		// Get Persona settings elements
		const personaProfileLinkInput = document.getElementById("persona-profile-link") as HTMLInputElement;
		const personaPostsCountInput = document.getElementById("persona-posts-count") as HTMLInputElement;
		const extractedPersonaPromptInput = document.getElementById("extracted-persona-prompt") as HTMLTextAreaElement;
		const personaPromptCounter = document.getElementById("persona-prompt-counter");

		// Load Persona profile link from localStorage
		if (personaProfileLinkInput) {
			try {
				const savedProfileLink = localStorage.getItem('x_persona_profile_link');
				if (savedProfileLink) {
					personaProfileLinkInput.value = savedProfileLink;
					console.log("Loaded Persona profile link from localStorage:", savedProfileLink);
				}
			} catch (error) {
				console.error("Failed to load Persona profile link from localStorage:", error);
			}
		}

		// Load Persona posts count from localStorage
		if (personaPostsCountInput) {
			try {
				const savedPostsCount = localStorage.getItem('x_persona_posts_count');
				if (savedPostsCount) {
					personaPostsCountInput.value = savedPostsCount;
					console.log("Loaded Persona posts count from localStorage:", savedPostsCount);
				}
			} catch (error) {
				console.error("Failed to load Persona posts count from localStorage:", error);
			}
		}

		// Load extracted persona prompt from localStorage
		if (extractedPersonaPromptInput) {
			try {
				const savedPersonaPrompt = localStorage.getItem('x_extracted_persona_prompt');
				if (savedPersonaPrompt) {
					extractedPersonaPromptInput.value = savedPersonaPrompt;
					console.log("Loaded extracted persona prompt from localStorage:", savedPersonaPrompt);
					// Update the counter
					if (typeof updatePersonaPromptCounter === 'function') {
						updatePersonaPromptCounter();
					}
				}
			} catch (error) {
				console.error("Failed to load extracted persona prompt from localStorage:", error);
			}
		}
	}

	// Load all saved settings function - enhanced to update DMs toggle
	async function loadAllSavedSettings() {
		try {
			// Migrate any existing localStorage DM settings to the settings service
			await migrateDmSettingsFromLocalStorage();
			
			// Get saved keywords
			if (api.settings.getKeywords && keywordInput) {
				try {
					const savedKeywords = await api.settings.getKeywords();
					keywordInput.value = savedKeywords || "";
				} catch (error) {
					console.error("Error loading saved keywords:", error);
				}
			}

			// Get saved engagement count
			if (api.settings.getEngagementCount && engagementCountInput) {
				try {
					const savedCount = await api.settings.getEngagementCount();
					engagementCountInput.value = String(
						savedCount || 100
					);
				} catch (error) {
					console.error(
						"Error loading saved engagement count:",
						error
					);
				}
			}

			// Get saved comment style instructions from localStorage
			if (commentStyleInput) {
				try {
					const savedCommentStyle = localStorage.getItem('x_comment_style');
					if (savedCommentStyle) {
						commentStyleInput.value = savedCommentStyle;
						console.log("Loaded comment style from localStorage:", savedCommentStyle);
						// Update the counter
						if (typeof updateCommentStyleCounter === 'function') {
							updateCommentStyleCounter();
						}
					}
				} catch (error) {
					console.error("Error loading saved comment style:", error);
				}
			}

			// Get saved feed source
			if (api.settings.getFeedSource) {
				try {
					const savedFeedSource = await api.settings.getFeedSource();
					if (savedFeedSource) {
						const radioToSelect = document.getElementById(`feed-${savedFeedSource}`) as HTMLInputElement;
						if (radioToSelect) {
							radioToSelect.checked = true;
						}
					}
					// Initialize input state based on current selection
					handleFeedSourceChange();
				} catch (error) {
					console.error("Error loading saved feed source:", error);
				}
			} else {
				// Default behavior if setting is not available
				if (feedHomeRadio) {
					feedHomeRadio.checked = true;
				}
				handleFeedSourceChange();
			}

			// Load saved auto login mode preference for both toggles
			if (api.settings.getAutoLoginMode) {
				try {
					const savedAutoMode = await api.settings.getAutoLoginMode();
					
					// Update main toggle
					if (loginModeToggle) {
						loginModeToggle.checked = savedAutoMode;
					}
					
					// Update DMs toggle
					if (loginModeToggleDms) {
						loginModeToggleDms.checked = savedAutoMode;
					}

					// Update Giveaways toggle
					if (loginModeToggleGiveaways) {
						loginModeToggleGiveaways.checked = savedAutoMode;
					}

					// Update Personas toggle
					if (loginModeTogglePersonas) {
						loginModeTogglePersonas.checked = savedAutoMode;
					}

					// Also set the mode in the browser service if it's available
					if (api.browser.setAutoLoginMode) {
						api.browser.setAutoLoginMode(savedAutoMode);
					}
				} catch (error) {
					console.error(
						"Error loading auto login mode preference:",
						error
					);
				}
			}
			
			// Load saved login details
			await loadSavedLoginDetails();

			// Load DM settings
			await loadSavedDmSettings();
			
			// Load Giveaway settings
			await loadSavedGiveawaySettings();
			
			// Load Persona settings
			await loadSavedPersonaSettings();
			
		} catch (error) {
			console.error("Error loading saved settings:", error);
		}
	}

	// Function to migrate existing DM settings from localStorage to the settings service
	async function migrateDmSettingsFromLocalStorage() {
		if (!api || !api.settings) {
			console.log("Settings API not available, skipping migration");
			return;
		}

		try {
			// Check for DM keywords in localStorage
			const localDmKeywords = localStorage.getItem('x_dm_keywords');
			if (localDmKeywords && api.settings.saveDmKeywords && api.settings.getDmKeywords) {
				// Check if we already have keywords in the settings service
				const existingKeywords = await api.settings.getDmKeywords();
				if (!existingKeywords && localDmKeywords) {
					// Migrate only if settings service doesn't have data but localStorage does
					console.log("Migrating DM keywords from localStorage to settings service");
					await api.settings.saveDmKeywords(localDmKeywords);
				}
			}

			// Check for DM count in localStorage
			const localDmCount = localStorage.getItem('x_dm_count');
			if (localDmCount && api.settings.saveDmCount && api.settings.getDmCount) {
				// Check if we already have DM count in the settings service
				const existingDmCount = await api.settings.getDmCount();
				if ((!existingDmCount || existingDmCount === 20) && localDmCount) {
					// Migrate only if settings service doesn't have data but localStorage does
					console.log("Migrating DM count from localStorage to settings service");
					await api.settings.saveDmCount(parseInt(localDmCount));
				}
			}
			
			// Handle migration from old localStorage key if new one doesn't exist
			const oldLocalDmScrapeCount = localStorage.getItem('x_dm_scrape_count');
			if (oldLocalDmScrapeCount && !localDmCount && api.settings.saveDmCount) {
				console.log("Migrating from old DM scrape count format to new DM count format");
				// Save to new localStorage key
				localStorage.setItem('x_dm_count', oldLocalDmScrapeCount);
				// Save to settings service
				await api.settings.saveDmCount(parseInt(oldLocalDmScrapeCount));
			}

			// Check for DM message in localStorage
			const localDmMessage = localStorage.getItem('x_dm_message');
			if (localDmMessage && api.settings.saveDmMessage && api.settings.getDmMessage) {
				// Check if we already have message in the settings service
				const existingMessage = await api.settings.getDmMessage();
				if (!existingMessage && localDmMessage) {
					// Migrate only if settings service doesn't have data but localStorage does
					console.log("Migrating DM message from localStorage to settings service");
					await api.settings.saveDmMessage(localDmMessage);
				}
			}
		} catch (error) {
			console.error("Error migrating DM settings from localStorage:", error);
		}
	}

	// Function to load saved DM settings
	async function loadSavedDmSettings() {
		// Get DM settings elements
		const dmKeywordInput = document.getElementById("dm-keyword-input") as HTMLInputElement;
		const dmCountInput = document.getElementById("dm-count") as HTMLInputElement;
		const dmMessageInput = document.getElementById("dm-message") as HTMLTextAreaElement;
		const dmMessageCounter = document.getElementById("dm-message-counter");

		// Load DM keywords
		if (api.settings.getDmKeywords && dmKeywordInput) {
			try {
				const savedKeywords = await api.settings.getDmKeywords();
				dmKeywordInput.value = savedKeywords || "";
			} catch (error) {
				console.error("Error loading saved DM keywords from API:", error);
				// Fallback: try to load from localStorage
				try {
					const localKeywords = localStorage.getItem('x_dm_keywords');
					if (localKeywords) {
						dmKeywordInput.value = localKeywords;
						console.log("Loaded DM keywords from localStorage:", localKeywords);
					}
				} catch (localStorageError) {
					console.error("Failed to load DM keywords from localStorage:", localStorageError);
				}
			}
		} else if (dmKeywordInput) {
			// API not available, try localStorage
			try {
				const localKeywords = localStorage.getItem('x_dm_keywords');
				if (localKeywords) {
					dmKeywordInput.value = localKeywords;
					console.log("Loaded DM keywords from localStorage:", localKeywords);
				}
			} catch (localStorageError) {
				console.error("Failed to load DM keywords from localStorage:", localStorageError);
			}
		}

		// Load DM count
		if (api.settings.getDmCount && dmCountInput) {
			try {
				const savedCount = await api.settings.getDmCount();
				dmCountInput.value = String(savedCount || 20);
			} catch (error) {
				console.error("Error loading saved DM count from API:", error);
				// Fallback: try to load from localStorage
				try {
					const localCount = localStorage.getItem('x_dm_count');
					if (localCount) {
						dmCountInput.value = localCount;
						console.log("Loaded DM count from localStorage:", localCount);
					} else {
						// Try legacy localStorage key if new one doesn't exist
						const legacyCount = localStorage.getItem('x_dm_scrape_count');
						if (legacyCount) {
							dmCountInput.value = legacyCount;
							console.log("Loaded DM count from legacy localStorage key:", legacyCount);
							// Store in new format for future use
							localStorage.setItem('x_dm_count', legacyCount);
						}
					}
				} catch (localStorageError) {
					console.error("Failed to load DM count from localStorage:", localStorageError);
				}
			}
		} else if (dmCountInput) {
			// API not available, try localStorage
			try {
				const localCount = localStorage.getItem('x_dm_count');
				if (localCount) {
					dmCountInput.value = localCount;
					console.log("Loaded DM count from localStorage:", localCount);
				} else {
					// Try legacy localStorage key if new one doesn't exist
					const legacyCount = localStorage.getItem('x_dm_scrape_count');
					if (legacyCount) {
						dmCountInput.value = legacyCount;
						console.log("Loaded DM count from legacy localStorage key:", legacyCount);
						// Store in new format for future use
						localStorage.setItem('x_dm_count', legacyCount);
					}
				}
			} catch (localStorageError) {
				console.error("Failed to load DM count from localStorage:", localStorageError);
			}
		}

		// Load DM message template
		if (api.settings.getDmMessage && dmMessageInput) {
			try {
				const savedMessage = await api.settings.getDmMessage();
				dmMessageInput.value = savedMessage || "";
				// Update the character counter after loading message
				if (typeof updateDmMessageCounter === 'function') {
					updateDmMessageCounter();
				}
			} catch (error) {
				console.error("Error loading saved DM message from API:", error);
				// Fallback: try to load from localStorage
				try {
					const localMessage = localStorage.getItem('x_dm_message');
					if (localMessage) {
						dmMessageInput.value = localMessage;
						console.log("Loaded DM message from localStorage:", localMessage);
						// Update the character counter after loading message
						if (typeof updateDmMessageCounter === 'function') {
							updateDmMessageCounter();
						}
					}
				} catch (localStorageError) {
					console.error("Failed to load DM message from localStorage:", localStorageError);
				}
			}
		} else if (dmMessageInput) {
			// API not available, try localStorage
			try {
				const localMessage = localStorage.getItem('x_dm_message');
				if (localMessage) {
					dmMessageInput.value = localMessage;
					console.log("Loaded DM message from localStorage:", localMessage);
					// Update the character counter after loading message
					if (typeof updateDmMessageCounter === 'function') {
						updateDmMessageCounter();
					}
				}
			} catch (localStorageError) {
				console.error("Failed to load DM message from localStorage:", localStorageError);
			}
		}
	}

	// Validate the keyword input
	function validateKeywordInput(value: string): string | null {
		if (!value.trim()) {
			return "Please enter at least one keyword";
		}
		if (/[<>]/.test(value)) {
			return "Keywords cannot contain < or > characters";
		}
		return null;
	}

	// Validate the engagement count input
	function validateEngagementCount(value: string): string | null {
		const count = parseInt(value);
		if (isNaN(count) || count <= 0) {
			return "Please enter a positive number";
		}
		if (count > 500) {
			return "Maximum allowed is 500";
		}
		return null;
	}

	// Validate comment styling instructions
	function validateCommentStyle(value: string): string | null {
		// No validation if empty - it's optional
		if (!value.trim()) {
			return null;
		}
		
		// Check character count
		if (value.length > 300) {
			return "Instructions are too long (maximum 300 characters)";
		}
		
		// Check word count
		const wordCount = value.trim().split(/\s+/).filter(word => word.length > 0).length;
		if (wordCount > 50) {
			return "Instructions exceed the maximum of 50 words";
		}
		
		return null;
	}

	// Form submission handler
	if (engagementSettingsForm) {
		engagementSettingsForm.addEventListener("submit", async (event) => {
			event.preventDefault();
			console.log("Form submitted");

			// Get form values
			const keywords = keywordInput.value;
			const engagementCount = engagementCountInput.value;
			const commentStyle = commentStyleInput.value;
			const selectedFeedSource = document.querySelector('input[name="feed-source"]:checked') as HTMLInputElement;
			const feedSource = selectedFeedSource ? selectedFeedSource.value : "home";

			console.log("Form values:", { keywords, engagementCount, commentStyle, feedSource });
			console.log("Settings API available:", !!(api && api.settings));

			// Validate inputs
			let hasErrors = false;

			// Only validate keywords if Search is selected and the input is not disabled
			if (feedSource === "search" && !keywordInput.disabled) {
				const keywordErrorMsg = validateKeywordInput(keywords);
				if (keywordErrorMsg && keywordError) {
					keywordError.textContent = keywordErrorMsg;
					keywordError.style.display = "block";
					hasErrors = true;
				} else if (keywordError) {
					keywordError.textContent = "";
					keywordError.style.display = "none";
				}
			} else if (keywordError) {
				// Clear any existing error messages
				keywordError.textContent = "";
				keywordError.style.display = "none";
			}

			// Validate engagement count
			const countErrorMsg = validateEngagementCount(engagementCount);
			if (countErrorMsg && engagementError) {
				engagementError.textContent = countErrorMsg;
				engagementError.style.display = "block";
				hasErrors = true;
			} else if (engagementError) {
				engagementError.textContent = "";
				engagementError.style.display = "none";
			}

			// Validate comment styling instructions
			const commentStyleErrorMsg = validateCommentStyle(commentStyleInput.value);
			if (commentStyleErrorMsg && commentStyleError) {
				commentStyleError.textContent = commentStyleErrorMsg;
				commentStyleError.style.display = "block";
				hasErrors = true;
			} else if (commentStyleError) {
				commentStyleError.textContent = "";
				commentStyleError.style.display = "none";
			}

			// If there are validation errors, stop form processing
			if (hasErrors) {
				console.log("Validation errors, stopping form processing");
				return;
			}

			// Save settings if no errors
			if (api && api.settings) {
				try {
					// Save keywords
					if (api.settings.saveKeywords) {
						console.log("Saving keywords:", keywords);
						await api.settings.saveKeywords(keywords);
					} else {
						console.warn("saveKeywords method not available");
					}

					// Save engagement count
					if (api.settings.saveEngagementCount) {
						console.log(
							"Saving engagement count:",
							engagementCount
						);
						await api.settings.saveEngagementCount(
							parseInt(engagementCount)
						);
					} else {
						console.warn(
							"saveEngagementCount method not available"
						);
					}

					// Save feed source
					if (api.settings.saveFeedSource) {
						console.log("Saving feed source:", feedSource);
						await api.settings.saveFeedSource(feedSource);
					} else {
						console.warn("saveFeedSource method not available");
					}

					// Save comment styling instructions to localStorage
					try {
						localStorage.setItem('x_comment_style', commentStyle);
						console.log("Saved comment style to localStorage:", commentStyle);
					} catch (error) {
						console.error("Failed to save comment style to localStorage:", error);
					}

					// Show success notification
					if (settingsSavedNotification) {
						settingsSavedNotification.classList.add("visible");
						setTimeout(() => {
							settingsSavedNotification.classList.remove(
								"visible"
							);
						}, 3000);
					}
					console.log("Settings saved successfully");
				} catch (error) {
					console.error("Error saving settings:", error);
					alert("Failed to save settings. Please try again.");
				}
			} else {
				console.error("Settings API not available");
				alert("Settings API not available. Cannot save settings.");
			}
		});
	} else {
		console.error("Keyword form not found in the DOM");
	}

	// Keyword example click handlers
	keywordExamples.forEach((example) => {
		example.addEventListener("click", () => {
			const exampleText = example.textContent || "";

			// If keyword input is empty, just add the example
			if (!keywordInput.value.trim()) {
				keywordInput.value = exampleText;
			} else {
				// If there are already keywords, add a comma and the new example
				if (!keywordInput.value.endsWith(",")) {
					keywordInput.value += ", ";
				}
				keywordInput.value += exampleText;
			}

			// Focus the input after adding example
			keywordInput.focus();
		});
	});

	// Close notification handler
	if (settingsSavedNotification) {
		const closeButton = settingsSavedNotification.querySelector(
			".close-notification"
		);
		if (closeButton) {
			closeButton.addEventListener("click", () => {
				settingsSavedNotification.classList.remove("visible");
			});
		}
	}

	// Load all saved settings when the app starts
	console.log("About to load all saved settings...");
	loadAllSavedSettings();

	// Function to reset login progress completely
	function resetLoginProgress() {
		// Reset progress and instruction steps
		const allProgressSteps = document.querySelectorAll(".progress-step");
		const allInstructionSteps =
			document.querySelectorAll(".instruction-step");

		// Remove all status classes from steps
		allProgressSteps.forEach((stepElement) => {
			stepElement.classList.remove("active", "complete");
		});

		allInstructionSteps.forEach((instructionElement) => {
			instructionElement.classList.remove("active", "complete");
		});

		// Reset status message
		updateStatus(
			"Browser closed. Click 'Launch Browser' to start again.",
			"default"
		);

		// Reset current step tracker
		currentStep = LOGIN_STEP.NOT_STARTED;

		// Reset fallback detection flag
		usingFallbackDetection = false;
	}

	// Login form handling
	const loginForm = document.getElementById(
		"login-details-form"
	) as HTMLFormElement;
	const loginEmail = document.getElementById(
		"login-email"
	) as HTMLInputElement;
	const loginPassword = document.getElementById(
		"login-password"
	) as HTMLInputElement;
	const loginUsername = document.getElementById(
		"login-username"
	) as HTMLInputElement;
	const loginEmailError = document.getElementById("login-email-error");
	const loginPasswordError = document.getElementById("login-password-error");
	const loginUsernameError = document.getElementById("login-username-error");

	// Create a notification element for login details
	const loginNotification = document.createElement("div");
	loginNotification.className = "engagement-settings-saved";
	loginNotification.innerHTML = `
		<span>Login details saved successfully!</span>
		<span class="close-notification">×</span>
	`;
	loginForm?.appendChild(loginNotification);

	// Load saved login details
	async function loadSavedLoginDetails() {
		if (
			api?.settings?.getLoginDetails &&
			loginEmail &&
			loginUsername &&
			loginPassword
		) {
			try {
				const savedDetails = await api.settings.getLoginDetails();
				if (savedDetails) {
					loginEmail.value = savedDetails.email;
					loginUsername.value = savedDetails.username;
					if (savedDetails.password) {
						loginPassword.value = savedDetails.password;
					}
				}
			} catch (error) {
				console.error("Error loading saved login details:", error);
			}
		}
	}

	// Validate email
	function validateEmail(email: string): string | null {
		if (!email.trim()) {
			return "Email is required";
		}
		if (!/^\S+@\S+\.\S+$/.test(email)) {
			return "Please enter a valid email address";
		}
		return null;
	}

	// Validate username
	function validateUsername(username: string): string | null {
		if (!username.trim()) {
			return "Username is required";
		}
		if (!/^[A-Za-z0-9_]{1,15}$/.test(username)) {
			return "Username must be 1-15 characters and can only contain letters, numbers, and underscores";
		}
		return null;
	}

	// Validate password
	function validatePassword(password: string): string | null {
		if (!password.trim()) {
			return "Password is required";
		}
		if (password.length < 6) {
			return "Password must be at least 6 characters";
		}
		return null;
	}

	// Handle form submission
	if (loginForm) {
		loginForm.addEventListener("submit", async (event) => {
			event.preventDefault();
			let hasErrors = false;

			// Validate email
			const emailErrorMsg = validateEmail(loginEmail.value);
			if (emailErrorMsg && loginEmailError) {
				loginEmailError.textContent = emailErrorMsg;
				loginEmailError.style.display = "block";
				hasErrors = true;
			} else if (loginEmailError) {
				loginEmailError.style.display = "none";
			}

			// Validate username
			const usernameErrorMsg = validateUsername(loginUsername.value);
			if (usernameErrorMsg && loginUsernameError) {
				loginUsernameError.textContent = usernameErrorMsg;
				loginUsernameError.style.display = "block";
				hasErrors = true;
			} else if (loginUsernameError) {
				loginUsernameError.style.display = "none";
			}

			// Validate password
			const passwordErrorMsg = validatePassword(loginPassword.value);
			if (passwordErrorMsg && loginPasswordError) {
				loginPasswordError.textContent = passwordErrorMsg;
				loginPasswordError.style.display = "block";
				hasErrors = true;
			} else if (loginPasswordError) {
				loginPasswordError.style.display = "none";
			}

			if (hasErrors) {
				console.log("Validation errors in login form");
				return;
			}

			// Save login details
			if (api?.settings?.saveLoginDetails) {
				try {
					await api.settings.saveLoginDetails({
						email: loginEmail.value,
						username: loginUsername.value,
						password: loginPassword.value || undefined,
					});

					// Show success notification
					loginNotification.classList.add("visible");
					setTimeout(() => {
						loginNotification.classList.remove("visible");
					}, 3000);

					console.log("Login details saved successfully");
				} catch (error) {
					console.error("Error saving login details:", error);
					alert("Failed to save login details. Please try again.");
				}
			} else {
				console.error("Settings API not available");
				alert("Settings API not available. Cannot save login details.");
			}
		});

		// Add close button handler for notification
		const closeButton = loginNotification.querySelector(
			".close-notification"
		);
		if (closeButton) {
			closeButton.addEventListener("click", () => {
				loginNotification.classList.remove("visible");
			});
		}
	}

	// Login mode toggle handling - add DMs toggle
	const loginModeToggle = document.getElementById(
		"login-mode-toggle"
	) as HTMLInputElement;
	
	const loginModeToggleDms = document.getElementById(
		"login-mode-toggle-dms"
	) as HTMLInputElement;

	const loginModeToggleGiveaways = document.getElementById(
		"login-mode-toggle-giveaways"
	) as HTMLInputElement;

	const loginModeTogglePersonas = document.getElementById(
		"login-mode-toggle-personas"
	) as HTMLInputElement;

	// Function to sync toggle states
	function syncLoginToggles(sourceToggle: HTMLInputElement, ...targetToggles: HTMLInputElement[]) {
		targetToggles.forEach(targetToggle => {
			if (targetToggle) {
				targetToggle.checked = sourceToggle.checked;
			}
		});
	}

	if (loginModeToggle) {
		loginModeToggle.addEventListener("change", async () => {
			const isAutoMode = loginModeToggle.checked;
			console.log(
				`Login mode changed to: ${isAutoMode ? "automatic" : "manual"}`
			);

			// Sync with DMs, Giveaways, and Personas toggles
			syncLoginToggles(loginModeToggle, loginModeToggleDms, loginModeToggleGiveaways, loginModeTogglePersonas);

			try {
				// Save the preference
				if (api?.settings?.saveAutoLoginMode) {
					const saved = await api.settings.saveAutoLoginMode(
						isAutoMode
					);
					if (!saved) {
						console.error(
							"Failed to save auto login mode preference"
						);
					}
				}

				// Update browser service
				if (api?.browser?.setAutoLoginMode) {
					api.browser.setAutoLoginMode(isAutoMode);
				} else {
					console.error("setAutoLoginMode not available");
				}
			} catch (error) {
				console.error("Error saving auto login mode:", error);
				// Optionally revert the toggle if save fails
				loginModeToggle.checked = !isAutoMode;
				// Also revert DMs, Giveaways, and Personas toggles
				syncLoginToggles(loginModeToggle, loginModeToggleDms, loginModeToggleGiveaways, loginModeTogglePersonas);
			}
		});
	}

	// DMs toggle listener
	if (loginModeToggleDms) {
		loginModeToggleDms.addEventListener("change", async () => {
			const isAutoMode = loginModeToggleDms.checked;
			console.log(
				`DMs login mode changed to: ${isAutoMode ? "automatic" : "manual"}`
			);

			// Sync with main, Giveaways, and Personas toggles
			syncLoginToggles(loginModeToggleDms, loginModeToggle, loginModeToggleGiveaways, loginModeTogglePersonas);

			try {
				// Save the preference
				if (api?.settings?.saveAutoLoginMode) {
					const saved = await api.settings.saveAutoLoginMode(
						isAutoMode
					);
					if (!saved) {
						console.error(
							"Failed to save auto login mode preference"
						);
					}
				}

				// Update browser service
				if (api?.browser?.setAutoLoginMode) {
					api.browser.setAutoLoginMode(isAutoMode);
				} else {
					console.error("setAutoLoginMode not available");
				}
			} catch (error) {
				console.error("Error saving auto login mode:", error);
				// Revert the toggle if save fails
				loginModeToggleDms.checked = !isAutoMode;
				// Also revert main, Giveaways, and Personas toggles
				syncLoginToggles(loginModeToggleDms, loginModeToggle, loginModeToggleGiveaways, loginModeTogglePersonas);
			}
		});
	}

	// Giveaways toggle listener
	if (loginModeToggleGiveaways) {
		loginModeToggleGiveaways.addEventListener("change", async () => {
			const isAutoMode = loginModeToggleGiveaways.checked;
			console.log(
				`Giveaways login mode changed to: ${isAutoMode ? "automatic" : "manual"}`
			);

			// Sync with main, DMs, and Personas toggles
			syncLoginToggles(loginModeToggleGiveaways, loginModeToggle, loginModeToggleDms, loginModeTogglePersonas);

			try {
				// Save the preference
				if (api?.settings?.saveAutoLoginMode) {
					const saved = await api.settings.saveAutoLoginMode(
						isAutoMode
					);
					if (!saved) {
						console.error(
							"Failed to save auto login mode preference"
						);
					}
				}

				// Update browser service
				if (api?.browser?.setAutoLoginMode) {
					api.browser.setAutoLoginMode(isAutoMode);
				} else {
					console.error("setAutoLoginMode not available");
				}
			} catch (error) {
				console.error("Error saving auto login mode:", error);
				// Revert the toggle if save fails
				loginModeToggleGiveaways.checked = !isAutoMode;
				// Also revert main, DMs, and Personas toggles
				syncLoginToggles(loginModeToggleGiveaways, loginModeToggle, loginModeToggleDms, loginModeTogglePersonas);
			}
		});
	}

	// Personas toggle listener
	if (loginModeTogglePersonas) {
		loginModeTogglePersonas.addEventListener("change", async () => {
			const isAutoMode = loginModeTogglePersonas.checked;
			console.log(
				`Personas login mode changed to: ${isAutoMode ? "automatic" : "manual"}`
			);

			// Sync with main, DMs, and Giveaways toggles
			syncLoginToggles(loginModeTogglePersonas, loginModeToggle, loginModeToggleDms, loginModeToggleGiveaways);

			try {
				// Save the preference
				if (api?.settings?.saveAutoLoginMode) {
					const saved = await api.settings.saveAutoLoginMode(
						isAutoMode
					);
					if (!saved) {
						console.error(
							"Failed to save auto login mode preference"
						);
					}
				}

				// Update browser service
				if (api?.browser?.setAutoLoginMode) {
					api.browser.setAutoLoginMode(isAutoMode);
				} else {
					console.error("setAutoLoginMode not available");
				}
			} catch (error) {
				console.error("Error saving auto login mode:", error);
				// Revert the toggle if save fails
				loginModeTogglePersonas.checked = !isAutoMode;
				// Also revert main, DMs, and Giveaways toggles
				syncLoginToggles(loginModeTogglePersonas, loginModeToggle, loginModeToggleDms, loginModeToggleGiveaways);
			}
		});
	}

	// Secret key form handling
	const secretKeyForm = document.getElementById("secret-key-form") as HTMLFormElement;
	const secretKeyInput = document.getElementById("secret-key") as HTMLInputElement;
	const secretKeyError = document.getElementById("secret-key-error");
	const secretKeyValidation = document.getElementById("secret-key-validation");
	const remainingCommentCredits = document.getElementById("remaining-comment-credits");
	const remainingDmCredits = document.getElementById("remaining-dm-credits");
	const remainingPersonaCredits = document.getElementById("remaining-persona-credits");

	// On app start: load and validate saved secret key
	try {
		const savedSecretKey = localStorage.getItem('x_secret_key');
		if (savedSecretKey && secretKeyInput) {
			secretKeyInput.value = savedSecretKey;
			validateAndDisplaySecretKey(savedSecretKey);
		}
	} catch (err) {
		console.error('Failed to load secret key from storage:', err);
	}

	if (secretKeyForm) {
		secretKeyForm.addEventListener("submit", async (event) => {
			event.preventDefault();
			const secretKey = secretKeyInput.value.trim();
			if (!secretKey) {
				if (secretKeyError) {
					secretKeyError.textContent = "Please enter a secret key";
					secretKeyError.style.display = "block";
				}
				return;
			}
			// Save secret key to localStorage
			try {
				localStorage.setItem('x_secret_key', secretKey);
			} catch (err) {
				console.error('Failed to save secret key to storage:', err);
				if (secretKeyError) {
					secretKeyError.textContent = 'Failed to save secret key locally';
					secretKeyError.style.display = 'block';
				}
				return;
			}
			// Validate and update UI
			validateAndDisplaySecretKey(secretKey);
		});
	}

	// Recent Engaged Posts UI Elements
	const twitterPostsGallery = document.getElementById("twitter-posts-gallery");
	const noPostsMessage = document.getElementById("no-posts-message");
	const clearPostsButton = document.getElementById("clear-posts-button") as HTMLButtonElement;
	const postsContainer = document.getElementById("twitter-posts-container");
	const postsNotification = document.getElementById("posts-cleared-notification");

	// Set up a function to refresh posts gallery periodically
	function setupPostsRefresh() {
		// Initial load
		loadTwitterPosts();
		
		// Set up periodic refresh
		const REFRESH_INTERVAL = 10000; // 10 seconds
		const refreshInterval = setInterval(() => {
			// Only refresh if we're not in the middle of clearing posts
			if (!isCurrentlyClearing) {
				loadTwitterPosts();
			}
		}, REFRESH_INTERVAL);
		
		// Clean up on page unload
		window.addEventListener('beforeunload', () => {
			clearInterval(refreshInterval);
		});
	}
	
	// Flag to prevent refresh during clearing operation
	let isCurrentlyClearing = false;

	// Improved posts rendering function
	async function loadTwitterPosts() {
		if (!api?.posts?.getProcessed) {
			console.error("Posts API not available");
			return;
		}

		try {
			// Only show loading indicator if no posts are displayed yet
			if (postsContainer && (!twitterPostsGallery || twitterPostsGallery.children.length === 0)) {
				// Remove any existing loading indicators first
				const existingLoader = postsContainer.querySelector(".posts-loading");
				if (existingLoader) {
					postsContainer.removeChild(existingLoader);
				}
				
				const loadingIndicator = document.createElement("div");
				loadingIndicator.className = "posts-loading";
				loadingIndicator.textContent = "Loading posts";
				postsContainer.appendChild(loadingIndicator);
			}

			// Get processed posts
			const posts = await api.posts.getProcessed();

			// Remove loading indicator
			if (postsContainer) {
				const loadingIndicator = postsContainer.querySelector(".posts-loading");
				if (loadingIndicator) {
					postsContainer.removeChild(loadingIndicator);
				}
			}

			if (!posts || posts.length === 0) {
				// Show no posts message
				if (noPostsMessage) {
					noPostsMessage.style.display = "block";
				}

				// Disable clear button when no posts
				if (clearPostsButton) {
					clearPostsButton.disabled = true;
				}
				
				// Clear gallery
				if (twitterPostsGallery) {
					twitterPostsGallery.innerHTML = "";
				}
				return;
			}

			// Hide no posts message
			if (noPostsMessage) {
				noPostsMessage.style.display = "none";
			}

			// Enable clear button
			if (clearPostsButton) {
				clearPostsButton.disabled = false;
			}

			// Only display the 20 most recent posts (sort by date first)
			const recentPosts = posts
				.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
				.slice(0, 20);

			// Render each post
			if (twitterPostsGallery) {
				twitterPostsGallery.innerHTML = "";

				// Create a container for each post
				recentPosts.forEach(post => {
					const postCard = document.createElement("div");
					postCard.className = "twitter-post-card";
					
					// Extract post ID from URL
					const postUrl = post.url;
					const tweetId = extractTweetId(postUrl);
					
					// Extract username from URL
					const username = extractUsername(postUrl);
					
					if (tweetId) {
						// Create post content with the username instead of the tweet ID
						const postContent = document.createElement("div");
						postContent.className = "post-content";
						
						// Create an X/Twitter icon
						const iconSpan = document.createElement("span");
						iconSpan.className = "twitter-icon";
						iconSpan.innerHTML = `<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"></path></svg>`;
						
						// Create username display
						const postIdSpan = document.createElement("span");
						postIdSpan.className = "post-id";
						postIdSpan.textContent = username ? `Post by ${username}` : `Post #${tweetId.substring(tweetId.length - 8)}`;
						
						// Create a link element
						const link = document.createElement("a");
						link.href = postUrl;
						link.className = "post-link";
						link.target = "_blank";
						link.textContent = "View on X";
						
						// Assemble the content
						postContent.appendChild(iconSpan);
						postContent.appendChild(postIdSpan);
						postContent.appendChild(link);
						postCard.appendChild(postContent);
						
						// Create date display
						const dateDisplay = document.createElement("div");
						dateDisplay.className = "post-date";
						dateDisplay.textContent = formatDate(new Date(post.date));
						postCard.appendChild(dateDisplay);
						
						// Add the card to the gallery
						twitterPostsGallery.appendChild(postCard);
					}
				});
			}
		} catch (error) {
			console.error("Error loading posts:", error);
			if (noPostsMessage) {
				noPostsMessage.textContent = "Error loading posts. Please try again.";
				noPostsMessage.style.display = "block";
			}
		}
	}

	// Extract tweet ID from URL
	function extractTweetId(url: string): string | null {
		try {
			// Handle both twitter.com and x.com URLs
			const regex = /(?:twitter|x)\.com\/\w+\/status\/(\d+)/;
			const match = url.match(regex);
			return match ? match[1] : null;
		} catch (error) {
			console.error("Error extracting tweet ID:", error);
			return null;
		}
	}

	// Extract username from a Twitter URL
	function extractUsername(url: string): string | null {
		try {
			// Match URLs like twitter.com/username/status/... or x.com/username/status/...
			const regex = /(?:twitter|x)\.com\/([^\/]+)\/status\//;
			const match = url.match(regex);
			return match ? match[1] : null;
		} catch (error) {
			console.error("Error extracting username:", error);
			return null;
		}
	}

	// Format date for display
	function formatDate(date: Date): string {
		return date.toLocaleDateString(undefined, {
			year: 'numeric', 
			month: 'short', 
			day: 'numeric'
		});
	}

	// Clear posts history button handler
	if (clearPostsButton) {
		clearPostsButton.addEventListener("click", async () => {
			try {
				if (api?.posts?.clearProcessed) {
					isCurrentlyClearing = true;
					clearPostsButton.disabled = true;
					clearPostsButton.textContent = "Clearing...";
					
					await api.posts.clearProcessed();
					
					// Show success notification
					if (postsNotification) {
						postsNotification.classList.add("visible");
						setTimeout(() => {
							postsNotification.classList.remove("visible");
						}, 3000);
					}
					
					// Reload posts display (should show no posts)
					await loadTwitterPosts();
					
					clearPostsButton.textContent = "Clear Engagement History";
					isCurrentlyClearing = false;
					
					console.log("Posts history cleared successfully");
				} else {
					console.error("Clear processed posts method not available");
				}
			} catch (error) {
				isCurrentlyClearing = false;
				clearPostsButton.disabled = false;
				clearPostsButton.textContent = "Clear Engagement History";
				console.error("Error clearing posts history:", error);
				alert("Failed to clear posts history. Please try again.");
			}
		});
	}

	// Initialize posts refresh
	setupPostsRefresh();
	
	// Notification close button handler
	if (postsNotification) {
		const closeButton = postsNotification.querySelector(".close-notification");
		if (closeButton) {
			closeButton.addEventListener("click", () => {
				postsNotification.classList.remove("visible");
			});
		}
	}
	
	// Define interface for the custom event detail
	interface UpdateCommentCreditsEventDetail {
		secretKey: string;
	}
	
	// Make validateAndDisplaySecretKey available globally
	(window as any).validateAndDisplaySecretKey = validateAndDisplaySecretKey;
	
	// Listen for events to update remaining comment credits after comment generation
	window.addEventListener('updateRemainingCommentCredits', ((event: CustomEvent<UpdateCommentCreditsEventDetail>) => {
		if (event.detail && event.detail.secretKey) {
			console.log("Received updateRemainingCommentCredits event, updating comment credits counter");
			validateAndDisplaySecretKey(event.detail.secretKey);
		}
	}) as EventListener);
	
	// Listen for events to update remaining DM credits after DM operation
	window.addEventListener('updateRemainingDmCredits', ((event: CustomEvent<UpdateCommentCreditsEventDetail>) => {
		if (event.detail && event.detail.secretKey) {
			console.log("Received updateRemainingDmCredits event, updating DM credits counter");
			validateAndDisplaySecretKey(event.detail.secretKey);
		}
	}) as EventListener);
	
	// Listen for events to update remaining Persona credits after Persona operation
	window.addEventListener('updateRemainingPersonaCredits', ((event: CustomEvent<UpdateCommentCreditsEventDetail>) => {
		if (event.detail && event.detail.secretKey) {
			console.log("Received updateRemainingPersonaCredits event, updating Persona credits counter");
			validateAndDisplaySecretKey(event.detail.secretKey);
		}
	}) as EventListener);

	// Check browser status on startup and disable secret key form if browser is open
	async function checkBrowserStatusOnStartup() {
		if (api.browser?.isBrowserOpen) {
			try {
				const isBrowserOpen = await api.browser.isBrowserOpen();
				if (isBrowserOpen) {
					console.log("Browser is already open, disabling secret key form");
					setSecretKeyFormEnabled(false);
				} else {
					console.log("Browser is not open, secret key form remains enabled");
					setSecretKeyFormEnabled(true);
				}
			} catch (error) {
				console.error("Error checking browser status on startup:", error);
			}
		}
	}

	// Run startup checks
	checkBrowserStatusOnStartup();

	// Add detailed error reporting when browser launch fails
	function displayBrowserError(error: any) {
		console.error("Browser error details:", error);
		
		// Create error container if it doesn't exist
		let errorContainer = document.getElementById("browser-error-container");
		if (!errorContainer) {
			errorContainer = document.createElement("div");
			errorContainer.id = "browser-error-container";
			errorContainer.className = "error-container";
			
			// Create the error content
			errorContainer.innerHTML = `
				<div class="error-header">
					<h3>Browser Launch Error</h3>
					<button class="close-error-btn">×</button>
				</div>
				<div class="error-content">
					<p id="browser-error-message">Failed to launch browser.</p>
					<div class="error-details">
						<h4>Technical Details</h4>
						<pre id="browser-error-details">No details available</pre>
					</div>
					<div class="error-suggestions">
						<h4>Suggested Solutions</h4>
						<ul id="browser-error-suggestions">
							<li>Restart the application</li>
							<li>Check your internet connection</li>
							<li>Ensure you have Chrome installed on your computer</li>
							<li>Add this application to your antivirus exclusion list</li>
							<li>Run the application as administrator</li>
						</ul>
					</div>
				</div>
			`;
			
			// Add to the login section
			const loginSection = document.querySelector(".login-section");
			if (loginSection) {
				loginSection.appendChild(errorContainer);
			} else {
				document.body.appendChild(errorContainer);
			}
			
			// Set up close button 
			const closeButton = errorContainer.querySelector(".close-error-btn");
			if (closeButton) {
				closeButton.addEventListener("click", () => {
					errorContainer!.style.display = "none";
				});
			}
		}
		
		// Add specific error message and display
		const errorMessage = document.getElementById("browser-error-message");
		const errorDetails = document.getElementById("browser-error-details");
		
		if (errorMessage) {
			if (typeof error === "string") {
				errorMessage.textContent = error;
			} else if (error?.message) {
				errorMessage.textContent = error.message;
			} else {
				errorMessage.textContent = "An unknown error occurred when launching the browser";
			}
		}
		
		if (errorDetails) {
			if (typeof error === "string") {
				errorDetails.textContent = error;
			} else if (error instanceof Error) {
				errorDetails.textContent = `${error.name}: ${error.message}\n${error.stack || ""}`;
			} else {
				errorDetails.textContent = JSON.stringify(error, null, 2);
			}
		}
		
		// Show the error container
		errorContainer.style.display = "block";
	}

	// Tab UI functionality
	function initTabUI() {
		const tabButtons = document.querySelectorAll('.tab-button');
		const tabContents = document.querySelectorAll('.tab-content');

		tabButtons.forEach(button => {
			button.addEventListener('click', () => {
				const tabId = button.getAttribute('data-tab');
				
				// Remove active class from all buttons and contents
				tabButtons.forEach(btn => btn.classList.remove('active'));
				tabContents.forEach(content => content.classList.remove('active'));
				
				// Add active class to clicked button and corresponding content
				button.classList.add('active');
				if (tabId) {
					const tabContent = document.getElementById(tabId);
					if (tabContent) {
						tabContent.classList.add('active');
					}
				}
			});
		});
	}

	initTabUI();

	// Set up DM settings form
	const dmSettingsForm = document.getElementById("dm-settings-form") as HTMLFormElement;
	const dmKeywordInput = document.getElementById("dm-keyword-input") as HTMLInputElement;
	const dmCountInput = document.getElementById("dm-count") as HTMLInputElement;
	const dmMessageInput = document.getElementById("dm-message") as HTMLTextAreaElement;
	const dmKeywordError = document.getElementById("dm-keyword-error");
	const dmCountError = document.getElementById("dm-count-error");
	const dmMessageError = document.getElementById("dm-message-error");
	const dmSettingsSavedNotification = document.getElementById("dm-settings-saved-notification");

	// DM settings keyword examples click handlers
	const dmKeywordExamples = document.querySelectorAll("#dm-settings-section .keyword-example");
	dmKeywordExamples.forEach((example) => {
		example.addEventListener("click", () => {
			const exampleText = example.textContent || "";

			// If DM keyword input is empty, just add the example
			if (!dmKeywordInput.value.trim()) {
				dmKeywordInput.value = exampleText;
			} else {
				// If there are already keywords, add a comma and the new example
				if (!dmKeywordInput.value.endsWith(",")) {
					dmKeywordInput.value += ", ";
				}
				dmKeywordInput.value += exampleText;
			}

			// Focus the input after adding example
			dmKeywordInput.focus();
		});
	});

	// Validate DM keyword input
	function validateDmKeywordInput(value: string): string | null {
		if (!value.trim()) {
			return "Please enter at least one keyword";
		}
		if (/[<>]/.test(value)) {
			return "Keywords cannot contain < or > characters";
		}
		return null;
	}

	// Validate DM count
	function validateDmCount(value: string): string | null {
		const count = parseInt(value);
		if (isNaN(count) || count <= 0) {
			return "Please enter a positive number";
		}
		if (count > 500) {
			return "Maximum allowed is 500 DMs";
		}
		return null;
	}

	// Validate DM message
	function validateDmMessage(value: string): string | null {
		if (!value.trim()) {
			return "Please enter a message template";
		}
		
		// Check character count
		if (value.length > 300) {
			return "Message is too long (maximum 300 characters)";
		}
		
		// Check word count
		const wordCount = value.trim().split(/\s+/).filter(word => word.length > 0).length;
		if (wordCount > 50) {
			return "Message exceeds the maximum of 50 words";
		}
		
		return null;
	}

	// DM settings form submission handler
	if (dmSettingsForm) {
		dmSettingsForm.addEventListener("submit", async (event) => {
			event.preventDefault();
			console.log("DM settings form submitted");

			// Get form values
			const keywords = dmKeywordInput.value;
			const dmCount = dmCountInput.value;
			const message = dmMessageInput.value;

			console.log("DM form values:", { keywords, dmCount: dmCount + " DMs", message });
			console.log("Settings API available:", !!(api && api.settings));

			// Validate inputs
			let hasErrors = false;

			// Validate DM keywords
			const keywordErrorMsg = validateDmKeywordInput(keywords);
			if (keywordErrorMsg && dmKeywordError) {
				dmKeywordError.textContent = keywordErrorMsg;
				dmKeywordError.style.display = "block";
				hasErrors = true;
			} else if (dmKeywordError) {
				dmKeywordError.textContent = "";
				dmKeywordError.style.display = "none";
			}

			// Validate DM count
			const dmCountErrorMsg = validateDmCount(dmCount);
			if (dmCountErrorMsg && dmCountError) {
				dmCountError.textContent = dmCountErrorMsg;
				dmCountError.style.display = "block";
				hasErrors = true;
			} else if (dmCountError) {
				dmCountError.textContent = "";
				dmCountError.style.display = "none";
			}

			// Validate DM message
			const messageErrorMsg = validateDmMessage(message);
			if (messageErrorMsg && dmMessageError) {
				dmMessageError.textContent = messageErrorMsg;
				dmMessageError.style.display = "block";
				hasErrors = true;
			} else if (dmMessageError) {
				dmMessageError.textContent = "";
				dmMessageError.style.display = "none";
			}

			// If there are validation errors, stop form processing
			if (hasErrors) {
				console.log("DM settings validation errors, stopping form processing");
				return;
			}

			// Save DM settings if no errors
			if (api && api.settings) {
				try {
					// Save DM keywords
					if (api.settings.saveDmKeywords) {
						console.log("Saving DM keywords:", keywords);
						await api.settings.saveDmKeywords(keywords);
					} else {
						console.warn("saveDmKeywords method not available");
						// Fallback: save to localStorage
						localStorage.setItem('x_dm_keywords', keywords);
					}

					// Save DM count
					if (api.settings.saveDmCount) {
						console.log("Saving DM count:", dmCount);
						await api.settings.saveDmCount(parseInt(dmCount));
					} else {
						console.warn("saveDmCount method not available");
						// Fallback: save to localStorage
						localStorage.setItem('x_dm_count', dmCount);
					}

					// Save DM message
					if (api.settings.saveDmMessage) {
						console.log("Saving DM message template");
						await api.settings.saveDmMessage(message);
					} else {
						console.warn("saveDmMessage method not available");
						// Fallback: save to localStorage
						localStorage.setItem('x_dm_message', message);
					}

					// Show success notification
					if (dmSettingsSavedNotification) {
						dmSettingsSavedNotification.classList.add("visible");
						setTimeout(() => {
							dmSettingsSavedNotification.classList.remove("visible");
						}, 3000);
					}
					console.log("DM settings saved successfully");
				} catch (error) {
					console.error("Error saving DM settings:", error);
					alert("Failed to save DM settings. Please try again.");
				}
			} else {
				console.error("Settings API not available");
				// Fallback: save directly to localStorage if API not available
				try {
					localStorage.setItem('x_dm_keywords', keywords);
					localStorage.setItem('x_dm_count', dmCount);
					localStorage.setItem('x_dm_message', message);
					
					if (dmSettingsSavedNotification) {
						dmSettingsSavedNotification.classList.add("visible");
						setTimeout(() => {
							dmSettingsSavedNotification.classList.remove("visible");
						}, 3000);
					}
					console.log("DM settings saved successfully to localStorage");
				} catch (localStorageError) {
					console.error("Failed to save to localStorage:", localStorageError);
					alert("Failed to save DM settings. Please try again.");
				}
			}
		});
	} else {
		console.error("DM settings form not found in the DOM");
	}

	// Close notification handler for DM settings
	if (dmSettingsSavedNotification) {
		const closeButton = dmSettingsSavedNotification.querySelector(".close-notification");
		if (closeButton) {
			closeButton.addEventListener("click", () => {
				dmSettingsSavedNotification.classList.remove("visible");
			});
		}
	}

	// Set up click handler for the clear posts button
	if (clearPostsButton) {
		clearPostsButton.addEventListener("click", async function () {
			try {
				isCurrentlyClearing = true;
				if (api?.posts?.clearProcessed) {
					await api.posts.clearProcessed();
				} else {
					console.error("Clear processed posts method not available");
					return;
				}

				// Show success notification
				if (postsNotification) {
					postsNotification.classList.add("visible");
					setTimeout(() => {
						postsNotification.classList.remove("visible");
					}, 3000); // Hide after 3 seconds
				}

				// Refresh the gallery
				loadTwitterPosts();
				isCurrentlyClearing = false;
			} catch (error) {
				console.error("Error clearing posts:", error);
				isCurrentlyClearing = false;
			}
		});
	}

	// Recent DMed Users UI Elements
	const dmedUsersGallery = document.getElementById("dmed-users-gallery");
	const noDmedUsersMessage = document.getElementById("no-dmed-users-message");
	const clearDmedUsersButton = document.getElementById("clear-dmed-users-button") as HTMLButtonElement;
	const dmedUsersContainer = document.getElementById("dmed-users-container");
	const dmedUsersNotification = document.getElementById("dmed-users-cleared-notification");
	
	// Set up a function to refresh DMed users gallery periodically
	function setupDmedUsersRefresh() {
		// Initial load
		loadDmedUsers();
		// Set up periodic refresh
		const REFRESH_INTERVAL = 10000; // 10 seconds
		const refreshInterval = setInterval(() => {
			// Only refresh if we're not in the middle of clearing users
			if (!isCurrentlyClearingDmedUsers) {
				loadDmedUsers();
			}
		}, REFRESH_INTERVAL);
		// Clean up on page unload
		window.addEventListener('beforeunload', () => {
			clearInterval(refreshInterval);
		});
	}

	// Flag to prevent refresh during clearing operation
	let isCurrentlyClearingDmedUsers = false;

	// Function to load and display DMed users
	async function loadDmedUsers() {
		if (!api?.posts?.getDmedUsers) {
			console.error("DMed users API not available");
			return;
		}

		try {
			// Only show loading indicator if no users are displayed yet
			if (dmedUsersContainer && (!dmedUsersGallery || dmedUsersGallery.children.length === 0)) {
				// Remove any existing loading indicators first
				const existingLoader = dmedUsersContainer.querySelector(".posts-loading");
				if (existingLoader) {
					dmedUsersContainer.removeChild(existingLoader);
				}
				
				const loadingIndicator = document.createElement("div");
				loadingIndicator.className = "posts-loading";
				loadingIndicator.textContent = "Loading DMed profiles";
				dmedUsersContainer.appendChild(loadingIndicator);
			}

			// Get DMed users
			const users = await api.posts.getDmedUsers();

			// Remove loading indicator
			if (dmedUsersContainer) {
				const loadingIndicator = dmedUsersContainer.querySelector(".posts-loading");
				if (loadingIndicator) {
					dmedUsersContainer.removeChild(loadingIndicator);
				}
			}

			if (!users || users.length === 0) {
				// Show no users message
				if (noDmedUsersMessage) {
					noDmedUsersMessage.style.display = "block";
				}

				// Disable clear button when no users
				if (clearDmedUsersButton) {
					clearDmedUsersButton.disabled = true;
				}
				
				// Clear gallery
				if (dmedUsersGallery) {
					dmedUsersGallery.innerHTML = "";
				}
				return;
			}

			// Hide no users message
			if (noDmedUsersMessage) {
				noDmedUsersMessage.style.display = "none";
			}

			// Enable clear button
			if (clearDmedUsersButton) {
				clearDmedUsersButton.disabled = false;
			}

			// Only display the 20 most recent users (sort by date first)
			const recentUsers = users
				.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
				.slice(0, 20);

			// Render each user
			if (dmedUsersGallery) {
				dmedUsersGallery.innerHTML = "";

				// Create a container for each user
				recentUsers.forEach(user => {
					const userCard = document.createElement("div");
					userCard.className = "twitter-post-card";
					
					// Extract username from URL
					const userUrl = user.url;
					const username = extractProfileUsername(userUrl);
					
					// Create user content
					const userContent = document.createElement("div");
					userContent.className = "post-content";
					
					// Create an X/Twitter icon
					const iconSpan = document.createElement("span");
					iconSpan.className = "twitter-icon";
					iconSpan.innerHTML = `<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"></path></svg>`;
					
					// Create username display
					const userIdSpan = document.createElement("span");
					userIdSpan.className = "post-id";
					userIdSpan.textContent = username ? `@${username}` : `Profile`;
					
					// Create a link element
					const link = document.createElement("a");
					link.href = `https://x.com${userUrl}`;
					link.className = "post-link";
					link.target = "_blank";
					link.textContent = "View Profile";
					
					// Assemble the content
					userContent.appendChild(iconSpan);
					userContent.appendChild(userIdSpan);
					userContent.appendChild(link);
					userCard.appendChild(userContent);
					
					// Create date display
					const dateDisplay = document.createElement("div");
					dateDisplay.className = "post-date";
					dateDisplay.textContent = formatDate(new Date(user.date));
					userCard.appendChild(dateDisplay);
					
					// Add the card to the gallery
					dmedUsersGallery.appendChild(userCard);
				});
			}
		} catch (error) {
			console.error("Error loading DMed users:", error);
			if (noDmedUsersMessage) {
				noDmedUsersMessage.textContent = "Error loading DMed profiles. Please try again.";
				noDmedUsersMessage.style.display = "block";
			}
		}
	}

	// Extract username from a profile URL
	function extractProfileUsername(url: string): string | null {
		try {
			// For profile URLs like /username
			if (url.startsWith('/')) {
				return url.substring(1); // Remove the leading slash
			}
			return null;
		} catch (error) {
			console.error("Error extracting profile username:", error);
			return null;
		}
	}

	// Set up click handler for the clear DMed users button
	if (clearDmedUsersButton) {
		clearDmedUsersButton.addEventListener("click", async function () {
			try {
				isCurrentlyClearingDmedUsers = true;
				if (api?.posts?.clearDmedUsers) {
					await api.posts.clearDmedUsers();
				} else {
					console.error("Clear DMed users method not available");
					return;
				}

				// Show success notification
				if (dmedUsersNotification) {
					dmedUsersNotification.classList.add("visible");
					setTimeout(() => {
						dmedUsersNotification.classList.remove("visible");
					}, 3000); // Hide after 3 seconds
				}

				// Refresh the gallery
				loadDmedUsers();
				isCurrentlyClearingDmedUsers = false;
			} catch (error) {
				console.error("Error clearing DMed users:", error);
				isCurrentlyClearingDmedUsers = false;
			}
		});
	}

	// Initialize the DMed users gallery
	if (dmedUsersGallery) {
		setupDmedUsersRefresh();
	}

	// Add character counter for DM message
	const dmMessageCounter = document.getElementById("dm-message-counter");
	if (dmMessageInput && dmMessageCounter) {
		// Function to update counter with both character and word counts
		const updateCounter = () => {
			const text = dmMessageInput.value;
			const charCount = text.length;
			const wordCount = text.trim().split(/\s+/).filter(word => word.length > 0).length;
			
			dmMessageCounter.textContent = `${charCount}/300 characters (${wordCount}/50 words)`;
			
			// Add visual indication if approaching character limit
			if (charCount > 270 || wordCount > 45) {
				dmMessageCounter.classList.add("near-limit");
			} else {
				dmMessageCounter.classList.remove("near-limit");
			}
		};
		
		// Assign to global variable for use in other functions
		updateDmMessageCounter = updateCounter;
		
		// Update counter on initial load
		updateCounter();
		
		// Update counter on input and enforce word limit
		dmMessageInput.addEventListener("input", (e) => {
			updateCounter();
			
			// Check if word limit is exceeded
			const text = dmMessageInput.value;
			const wordCount = text.trim().split(/\s+/).filter(word => word.length > 0).length;
			
			if (wordCount > 50) {
				// Get last valid 50-word state by joining first 50 words
				const words = text.trim().split(/\s+/).filter(word => word.length > 0);
				const limitedText = words.slice(0, 50).join(' ');
				
				// Only update if the content would change to avoid cursor jump
				if (dmMessageInput.value !== limitedText) {
					dmMessageInput.value = limitedText;
					updateCounter();
				}
			}
		});
	}

	// Add character counter for comment style
	const commentStyleCounter = document.getElementById("comment-style-counter");
	if (commentStyleInput && commentStyleCounter) {
		// Function to update counter with both character and word counts
		const updateCounter = () => {
			const text = commentStyleInput.value;
			const charCount = text.length;
			const wordCount = text.trim().split(/\s+/).filter(word => word.length > 0).length;
			
			commentStyleCounter.textContent = `${charCount}/300 characters (${wordCount}/50 words)`;
			
			// Add visual indication if approaching character limit
			if (charCount > 270 || wordCount > 45) {
				commentStyleCounter.classList.add("near-limit");
			} else {
				commentStyleCounter.classList.remove("near-limit");
			}
		};
		
		// Assign to global variable for use in other functions
		updateCommentStyleCounter = updateCounter;
		
		// Update counter on initial load
		updateCounter();
		
		// Update counter on input and enforce word limit
		commentStyleInput.addEventListener("input", (e) => {
			updateCounter();
			
			// Check if word limit is exceeded
			const text = commentStyleInput.value;
			const wordCount = text.trim().split(/\s+/).filter(word => word.length > 0).length;
			
			if (wordCount > 50) {
				// Get last valid 50-word state by joining first 50 words
				const words = text.trim().split(/\s+/).filter(word => word.length > 0);
				const limitedText = words.slice(0, 50).join(' ');
				
				// Only update if the content would change to avoid cursor jump
				if (commentStyleInput.value !== limitedText) {
					commentStyleInput.value = limitedText;
					updateCounter();
				}
			}
		});
	}

	// Function to load saved Giveaway settings
	async function loadSavedGiveawaySettings() {
		// Get Giveaway settings elements
		const giveawayPostLinkInput = document.getElementById("giveaway-post-link") as HTMLInputElement;
		const replyCommentTemplate = document.getElementById("reply-comment-template") as HTMLTextAreaElement;
		const followupMessageTemplate = document.getElementById("followup-message-template") as HTMLTextAreaElement;

		// Load Giveaway post link
		if (api.settings.getGiveawayPostUrl && giveawayPostLinkInput) {
			try {
				const savedLink = await api.settings.getGiveawayPostUrl();
				giveawayPostLinkInput.value = savedLink || "";
			} catch (error) {
				console.error("Error loading saved Giveaway post link from API:", error);
				// Fallback: try to load from localStorage
				try {
					const localLink = localStorage.getItem('x_giveaway_post_link');
					if (localLink) {
						giveawayPostLinkInput.value = localLink;
						console.log("Loaded Giveaway post link from localStorage:", localLink);
					}
				} catch (localStorageError) {
					console.error("Failed to load Giveaway post link from localStorage:", localStorageError);
				}
			}
		} else if (giveawayPostLinkInput) {
			// API not available, try localStorage
			try {
				const localLink = localStorage.getItem('x_giveaway_post_link');
				if (localLink) {
					giveawayPostLinkInput.value = localLink;
					console.log("Loaded Giveaway post link from localStorage:", localLink);
				}
			} catch (localStorageError) {
				console.error("Failed to load Giveaway post link from localStorage:", localStorageError);
			}
		}

		// Load Reply comment template
		if (api.settings.getGiveawayReplyTemplate && replyCommentTemplate) {
			try {
				const savedTemplate = await api.settings.getGiveawayReplyTemplate();
				replyCommentTemplate.value = savedTemplate || "";
				// Update the character counter after loading template
				if (typeof updateReplyCommentCounter === 'function') {
					updateReplyCommentCounter();
				}
			} catch (error) {
				console.error("Error loading saved Reply comment template from API:", error);
				// Fallback: try to load from localStorage
				try {
					const localTemplate = localStorage.getItem('x_reply_comment_template');
					if (localTemplate) {
						replyCommentTemplate.value = localTemplate;
						console.log("Loaded Reply comment template from localStorage:", localTemplate);
						// Update the character counter after loading template
						if (typeof updateReplyCommentCounter === 'function') {
							updateReplyCommentCounter();
						}
					}
				} catch (localStorageError) {
					console.error("Failed to load Reply comment template from localStorage:", localStorageError);
				}
			}
		} else if (replyCommentTemplate) {
			// API not available, try localStorage
			try {
				const localTemplate = localStorage.getItem('x_reply_comment_template');
				if (localTemplate) {
					replyCommentTemplate.value = localTemplate;
					console.log("Loaded Reply comment template from localStorage:", localTemplate);
					// Update the character counter after loading template
					if (typeof updateReplyCommentCounter === 'function') {
						updateReplyCommentCounter();
					}
				}
			} catch (localStorageError) {
				console.error("Failed to load Reply comment template from localStorage:", localStorageError);
			}
		}

		// Load Follow-up message template
		if (api.settings.getGiveawayFollowUpMessage && followupMessageTemplate) {
			try {
				const savedTemplate = await api.settings.getGiveawayFollowUpMessage();
				followupMessageTemplate.value = savedTemplate || "";
				// Update the character counter after loading template
				if (typeof updateFollowupMessageCounter === 'function') {
					updateFollowupMessageCounter();
				}
			} catch (error) {
				console.error("Error loading saved Follow-up message template from API:", error);
				// Fallback: try to load from localStorage
				try {
					const localTemplate = localStorage.getItem('x_followup_message_template');
					if (localTemplate) {
						followupMessageTemplate.value = localTemplate;
						console.log("Loaded Follow-up message template from localStorage:", localTemplate);
						// Update the character counter after loading template
						if (typeof updateFollowupMessageCounter === 'function') {
							updateFollowupMessageCounter();
						}
					}
				} catch (localStorageError) {
					console.error("Failed to load Follow-up message template from localStorage:", localStorageError);
				}
			}
		} else if (followupMessageTemplate) {
			// API not available, try localStorage
			try {
				const localTemplate = localStorage.getItem('x_followup_message_template');
				if (localTemplate) {
					followupMessageTemplate.value = localTemplate;
					console.log("Loaded Follow-up message template from localStorage:", localTemplate);
					// Update the character counter after loading template
					if (typeof updateFollowupMessageCounter === 'function') {
						updateFollowupMessageCounter();
					}
				}
			} catch (localStorageError) {
				console.error("Failed to load Follow-up message template from localStorage:", localStorageError);
			}
		}
	}

	// Set up Giveaway settings form
	const giveawaySettingsForm = document.getElementById("giveaway-settings-form") as HTMLFormElement;
	const giveawayPostLinkInput = document.getElementById("giveaway-post-link") as HTMLInputElement;
	const replyCommentTemplate = document.getElementById("reply-comment-template") as HTMLTextAreaElement;
	const followupMessageTemplate = document.getElementById("followup-message-template") as HTMLTextAreaElement;
	const giveawayPostLinkError = document.getElementById("giveaway-post-link-error");
	const replyCommentError = document.getElementById("reply-comment-error");
	const followupMessageError = document.getElementById("followup-message-error");
	const giveawaySettingsSavedNotification = document.getElementById("giveaway-settings-saved-notification");

	// Validate Giveaway post link
	function validateGiveawayPostLink(value: string): string | null {
		if (!value.trim()) {
			return "Please enter a giveaway post link";
		}
		
		// Check if it's a valid X/Twitter post URL
		const urlPattern = /^https?:\/\/(twitter|x)\.com\/[a-zA-Z0-9_]+\/status\/\d+/i;
		if (!urlPattern.test(value)) {
			return "Please enter a valid X post URL (e.g., https://x.com/username/status/123456789)";
		}
		
		return null;
	}

	// Validate Reply comment template
	function validateReplyComment(value: string): string | null {
		if (!value.trim()) {
			return "Please enter a reply comment template";
		}
		
		// Check character count
		if (value.length > 300) {
			return "Reply comment is too long (maximum 300 characters)";
		}
		
		// Check word count
		const wordCount = value.trim().split(/\s+/).filter(word => word.length > 0).length;
		if (wordCount > 50) {
			return "Reply comment exceeds the maximum of 50 words";
		}
		
		return null;
	}

	// Validate Follow-up message template
	function validateFollowupMessage(value: string): string | null {
		if (!value.trim()) {
			return "Please enter a follow-up message template";
		}
		
		// Check character count
		if (value.length > 300) {
			return "Follow-up message is too long (maximum 300 characters)";
		}
		
		// Check word count
		const wordCount = value.trim().split(/\s+/).filter(word => word.length > 0).length;
		if (wordCount > 50) {
			return "Follow-up message exceeds the maximum of 50 words";
		}
		
		return null;
	}

	// Giveaway settings form submission handler
	if (giveawaySettingsForm) {
		giveawaySettingsForm.addEventListener("submit", async (event) => {
			event.preventDefault();
			console.log("Giveaway settings form submitted");

			// Get form values
			const postLink = giveawayPostLinkInput.value;
			const replyTemplate = replyCommentTemplate.value;
			const followupTemplate = followupMessageTemplate.value;

			console.log("Giveaway form values:", { 
				postLink, 
				replyTemplate: replyTemplate.substring(0, 30) + "...", 
				followupTemplate: followupTemplate.substring(0, 30) + "..." 
			});
			console.log("Settings API available:", !!(api && api.settings));

			// Validate inputs
			let hasErrors = false;

			// Validate Giveaway post link
			const postLinkErrorMsg = validateGiveawayPostLink(postLink);
			if (postLinkErrorMsg && giveawayPostLinkError) {
				giveawayPostLinkError.textContent = postLinkErrorMsg;
				giveawayPostLinkError.style.display = "block";
				hasErrors = true;
			} else if (giveawayPostLinkError) {
				giveawayPostLinkError.textContent = "";
				giveawayPostLinkError.style.display = "none";
			}

			// Validate Reply comment template
			const replyErrorMsg = validateReplyComment(replyTemplate);
			if (replyErrorMsg && replyCommentError) {
				replyCommentError.textContent = replyErrorMsg;
				replyCommentError.style.display = "block";
				hasErrors = true;
			} else if (replyCommentError) {
				replyCommentError.textContent = "";
				replyCommentError.style.display = "none";
			}

			// Validate Follow-up message template
			const followupErrorMsg = validateFollowupMessage(followupTemplate);
			if (followupErrorMsg && followupMessageError) {
				followupMessageError.textContent = followupErrorMsg;
				followupMessageError.style.display = "block";
				hasErrors = true;
			} else if (followupMessageError) {
				followupMessageError.textContent = "";
				followupMessageError.style.display = "none";
			}

			// If there are validation errors, stop form processing
			if (hasErrors) {
				console.log("Giveaway settings validation errors, stopping form processing");
				return;
			}

			// Save Giveaway settings if no errors
			if (api && api.settings) {
				try {
					// Save Giveaway post link
					if (api.settings.saveGiveawayPostUrl) {
						console.log("Saving Giveaway post link:", postLink);
						await api.settings.saveGiveawayPostUrl(postLink);
					} else {
						console.warn("saveGiveawayPostUrl method not available");
						// Fallback: save to localStorage
						localStorage.setItem('x_giveaway_post_link', postLink);
					}

					// Save Reply comment template
					if (api.settings.saveGiveawayReplyTemplate) {
						console.log("Saving Reply comment template");
						await api.settings.saveGiveawayReplyTemplate(replyTemplate);
					} else {
						console.warn("saveGiveawayReplyTemplate method not available");
						// Fallback: save to localStorage
						localStorage.setItem('x_reply_comment_template', replyTemplate);
					}

					// Save Follow-up message template
					if (api.settings.saveGiveawayFollowUpMessage) {
						console.log("Saving Follow-up message template");
						await api.settings.saveGiveawayFollowUpMessage(followupTemplate);
					} else {
						console.warn("saveGiveawayFollowUpMessage method not available");
						// Fallback: save to localStorage
						localStorage.setItem('x_followup_message_template', followupTemplate);
					}

					// Show success notification
					if (giveawaySettingsSavedNotification) {
						giveawaySettingsSavedNotification.classList.add("visible");
						setTimeout(() => {
							giveawaySettingsSavedNotification.classList.remove("visible");
						}, 3000);
					}
					console.log("Giveaway settings saved successfully");
				} catch (error) {
					console.error("Error saving Giveaway settings:", error);
					alert("Failed to save Giveaway settings. Please try again.");
				}
			} else {
				console.error("Settings API not available");
				// Fallback: save directly to localStorage if API not available
				try {
					localStorage.setItem('x_giveaway_post_link', postLink);
					localStorage.setItem('x_reply_comment_template', replyTemplate);
					localStorage.setItem('x_followup_message_template', followupTemplate);
					
					if (giveawaySettingsSavedNotification) {
						giveawaySettingsSavedNotification.classList.add("visible");
						setTimeout(() => {
							giveawaySettingsSavedNotification.classList.remove("visible");
						}, 3000);
					}
					console.log("Giveaway settings saved successfully to localStorage");
				} catch (localStorageError) {
					console.error("Failed to save to localStorage:", localStorageError);
					alert("Failed to save Giveaway settings. Please try again.");
				}
			}
		});
	} else {
		console.error("Giveaway settings form not found in the DOM");
	}

	// Close notification handler for Giveaway settings
	if (giveawaySettingsSavedNotification) {
		const closeButton = giveawaySettingsSavedNotification.querySelector(".close-notification");
		if (closeButton) {
			closeButton.addEventListener("click", () => {
				giveawaySettingsSavedNotification.classList.remove("visible");
			});
		}
	}

	// Add character counter for reply comment template
	const replyCommentCounter = document.getElementById("reply-comment-counter");
	if (replyCommentTemplate && replyCommentCounter) {
		// Function to update counter with both character and word counts
		const updateCounter = () => {
			const text = replyCommentTemplate.value;
			const charCount = text.length;
			const wordCount = text.trim().split(/\s+/).filter(word => word.length > 0).length;
			
			replyCommentCounter.textContent = `${charCount}/300 characters (${wordCount}/50 words)`;
			
			// Add visual indication if approaching character limit
			if (charCount > 270 || wordCount > 45) {
				replyCommentCounter.classList.add("near-limit");
			} else {
				replyCommentCounter.classList.remove("near-limit");
			}
		};
		
		// Assign to global variable for use in other functions
		updateReplyCommentCounter = updateCounter;
		
		// Update counter on initial load
		updateCounter();
		
		// Update counter on input and enforce word limit
		replyCommentTemplate.addEventListener("input", (e) => {
			updateCounter();
			
			// Check if word limit is exceeded
			const text = replyCommentTemplate.value;
			const wordCount = text.trim().split(/\s+/).filter(word => word.length > 0).length;
			
			if (wordCount > 50) {
				// Get last valid 50-word state by joining first 50 words
				const words = text.trim().split(/\s+/).filter(word => word.length > 0);
				const limitedText = words.slice(0, 50).join(' ');
				
				// Only update if the content would change to avoid cursor jump
				if (replyCommentTemplate.value !== limitedText) {
					replyCommentTemplate.value = limitedText;
					updateCounter();
				}
			}
		});
	}

	// Add character counter for follow-up message template
	const followupMessageCounter = document.getElementById("followup-message-counter");
	if (followupMessageTemplate && followupMessageCounter) {
		// Function to update counter with both character and word counts
		const updateCounter = () => {
			const text = followupMessageTemplate.value;
			const charCount = text.length;
			const wordCount = text.trim().split(/\s+/).filter(word => word.length > 0).length;
			
			followupMessageCounter.textContent = `${charCount}/300 characters (${wordCount}/50 words)`;
			
			// Add visual indication if approaching character limit
			if (charCount > 270 || wordCount > 45) {
				followupMessageCounter.classList.add("near-limit");
			} else {
				followupMessageCounter.classList.remove("near-limit");
			}
		};
		
		// Assign to global variable for use in other functions
		updateFollowupMessageCounter = updateCounter;
		
		// Update counter on initial load
		updateCounter();
		
		// Update counter on input and enforce word limit
		followupMessageTemplate.addEventListener("input", (e) => {
			updateCounter();
			
			// Check if word limit is exceeded
			const text = followupMessageTemplate.value;
			const wordCount = text.trim().split(/\s+/).filter(word => word.length > 0).length;
			
			if (wordCount > 50) {
				// Get last valid 50-word state by joining first 50 words
				const words = text.trim().split(/\s+/).filter(word => word.length > 0);
				const limitedText = words.slice(0, 50).join(' ');
				
				// Only update if the content would change to avoid cursor jump
				if (followupMessageTemplate.value !== limitedText) {
					followupMessageTemplate.value = limitedText;
					updateCounter();
				}
			}
		});
	}





	// Validation functions for Persona settings
	function validatePersonaProfileLink(value: string): string | null {
		if (!value.trim()) {
			return "Profile link is required";
		}
		
		// Check if it's a valid X/Twitter URL
		const xUrlPattern = /^https?:\/\/(www\.)?(x\.com|twitter\.com)\/[a-zA-Z0-9_]{1,15}\/?$/;
		if (!xUrlPattern.test(value.trim())) {
			return "Please enter a valid X profile URL (e.g., https://x.com/username)";
		}
		
		return null;
	}

	function validatePersonaPostsCount(value: string): string | null {
		const count = parseInt(value);
		
		if (isNaN(count)) {
			return "Posts count must be a number";
		}
		
		if (count < 1) {
			return "Posts count must be at least 1";
		}
		
		if (count > 100) {
			return "Posts count cannot exceed 100";
		}
		
		return null;
	}

	function validateExtractedPersonaPrompt(value: string): string | null {
		if (value.length > 300) {
			return "Extracted persona prompt must be 300 characters or less";
		}
		
		const wordCount = value.trim().split(/\s+/).filter(word => word.length > 0).length;
		if (wordCount > 50) {
			return "Extracted persona prompt must be 50 words or less";
		}
		
		return null;
	}

	// Persona settings form elements
	const personaSettingsForm = document.getElementById("persona-settings-form") as HTMLFormElement;
	const personaProfileLinkInput = document.getElementById("persona-profile-link") as HTMLInputElement;
	const personaPostsCountInput = document.getElementById("persona-posts-count") as HTMLInputElement;
	const extractedPersonaPromptInput = document.getElementById("extracted-persona-prompt") as HTMLTextAreaElement;
	const personaSettingsSavedNotification = document.getElementById("persona-settings-saved-notification");
	
	// Error message elements
	const personaProfileLinkError = document.getElementById("persona-profile-link-error");
	const personaPostsCountError = document.getElementById("persona-posts-count-error");
	const personaPromptError = document.getElementById("persona-prompt-error");

	// Global variable for the counter function
	let updatePersonaPromptCounter: () => void;

	// Persona settings form submission handler
	if (personaSettingsForm) {
		personaSettingsForm.addEventListener("submit", async (event) => {
			event.preventDefault();
			console.log("Persona settings form submitted");

			// Get form values
			const profileLink = personaProfileLinkInput.value;
			const postsCount = personaPostsCountInput.value;
			const personaPrompt = extractedPersonaPromptInput.value;

			console.log("Persona form values:", { 
				profileLink, 
				postsCount, 
				personaPrompt: personaPrompt.substring(0, 30) + "..." 
			});

			// Validate inputs
			let hasErrors = false;

			// Validate Persona profile link
			const profileLinkErrorMsg = validatePersonaProfileLink(profileLink);
			if (profileLinkErrorMsg && personaProfileLinkError) {
				personaProfileLinkError.textContent = profileLinkErrorMsg;
				personaProfileLinkError.style.display = "block";
				hasErrors = true;
			} else if (personaProfileLinkError) {
				personaProfileLinkError.textContent = "";
				personaProfileLinkError.style.display = "none";
			}

			// Validate Persona posts count
			const postsCountErrorMsg = validatePersonaPostsCount(postsCount);
			if (postsCountErrorMsg && personaPostsCountError) {
				personaPostsCountError.textContent = postsCountErrorMsg;
				personaPostsCountError.style.display = "block";
				hasErrors = true;
			} else if (personaPostsCountError) {
				personaPostsCountError.textContent = "";
				personaPostsCountError.style.display = "none";
			}

			// Validate extracted persona prompt
			const personaPromptErrorMsg = validateExtractedPersonaPrompt(personaPrompt);
			if (personaPromptErrorMsg && personaPromptError) {
				personaPromptError.textContent = personaPromptErrorMsg;
				personaPromptError.style.display = "block";
				hasErrors = true;
			} else if (personaPromptError) {
				personaPromptError.textContent = "";
				personaPromptError.style.display = "none";
			}

			// If there are validation errors, stop form processing
			if (hasErrors) {
				console.log("Persona settings validation errors, stopping form processing");
				return;
			}

			// Save Persona settings to localStorage
			try {
				localStorage.setItem('x_persona_profile_link', profileLink);
				localStorage.setItem('x_persona_posts_count', postsCount);
				localStorage.setItem('x_extracted_persona_prompt', personaPrompt);
				
				// Show success notification
				if (personaSettingsSavedNotification) {
					personaSettingsSavedNotification.classList.add("visible");
					setTimeout(() => {
						personaSettingsSavedNotification.classList.remove("visible");
					}, 3000);
				}
				console.log("Persona settings saved successfully to localStorage");
			} catch (localStorageError) {
				console.error("Failed to save Persona settings to localStorage:", localStorageError);
				alert("Failed to save Persona settings. Please try again.");
			}
		});
	} else {
		console.error("Persona settings form not found in the DOM");
	}

	// Close notification handler for Persona settings
	if (personaSettingsSavedNotification) {
		const closeButton = personaSettingsSavedNotification.querySelector(".close-notification");
		if (closeButton) {
			closeButton.addEventListener("click", () => {
				personaSettingsSavedNotification.classList.remove("visible");
			});
		}
	}

	// Add character counter for extracted persona prompt
	const personaPromptCounter = document.getElementById("persona-prompt-counter");
	if (extractedPersonaPromptInput && personaPromptCounter) {
		// Function to update counter with both character and word counts
		const updateCounter = () => {
			const text = extractedPersonaPromptInput.value;
			const charCount = text.length;
			const wordCount = text.trim().split(/\s+/).filter(word => word.length > 0).length;
			
			personaPromptCounter.textContent = `${charCount}/300 characters (${wordCount}/50 words)`;
			
			// Add visual indication if approaching character limit
			if (charCount > 270 || wordCount > 45) {
				personaPromptCounter.classList.add("near-limit");
			} else {
				personaPromptCounter.classList.remove("near-limit");
			}
		};
		
		// Assign to global variable for use in other functions
		updatePersonaPromptCounter = updateCounter;
		
		// Update counter on initial load
		updateCounter();
		
		// Update counter on input and enforce word limit
		extractedPersonaPromptInput.addEventListener("input", (e) => {
			updateCounter();
			
			// Check if word limit is exceeded
			const text = extractedPersonaPromptInput.value;
			const wordCount = text.trim().split(/\s+/).filter(word => word.length > 0).length;
			
			if (wordCount > 50) {
				// Get last valid 50-word state by joining first 50 words
				const words = text.trim().split(/\s+/).filter(word => word.length > 0);
				const limitedText = words.slice(0, 50).join(' ');
				
				// Only update if the content would change to avoid cursor jump
				if (extractedPersonaPromptInput.value !== limitedText) {
					extractedPersonaPromptInput.value = limitedText;
					updateCounter();
				}
			}
		});
	}
});
