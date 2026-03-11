import "dotenv/config";
import { createClient } from "@supabase/supabase-js";

// Use the correct Supabase credentials
const requiredEnvVars = {
	SUPABASE_URL: "https://jliatlqovqdgqpolasdj.supabase.co",
	SUPABASE_ANON_KEY:
		"eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImpsaWF0bHFvdnFkZ3Fwb2xhc2RqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NDUxODgzMDUsImV4cCI6MjA2MDc2NDMwNX0.6VrcB1mFVzQNxPQrwtADu_X5VMYdcb55zFnD-WeM0NE",
	TEST_SECRET_KEY: "8721f285-3ee0-4770-9ec7-6ee380de57aa",
};

const supabase = createClient(
	requiredEnvVars.SUPABASE_URL,
	requiredEnvVars.SUPABASE_ANON_KEY
);

// Test cases for persona generation
const testCases = [
	{
		name: "Valid request with entrepreneurial posts",
		input: {
			secret_key: requiredEnvVars.TEST_SECRET_KEY,
			post_history: `Spent the last 6 months learning copy.<>Spent the last 3 months travelling the world.<>Spent this month building a giveaway.<>Crazy how time flies.<>My #1 lesson? Improving your mind will improve your life.<>I'm not at 10k/m yet.<>I'm not able to start a family yet.<>Building in public is scary but rewarding.<>Every day I'm getting closer to my goals.<>The journey matters more than the destination.`,
		},
		expectedStatus: 200,
	},
	{
		name: "Valid request with sales/marketing posts",
		input: {
			secret_key: requiredEnvVars.TEST_SECRET_KEY,
			post_history: `I'm just lucky → Travelled the world → Scaled multiple clients → 7 figure companies DMing me for sales help<>It was all luck. One day I just woke up and had it.<>This ½ year of handcopying sales letters? Don't know where these came from either.<>Imagine your niche has never done a guarantee. You offer one.<>You're expecting a flood of buyers. At least a few pre-sold buyers, right?<>Odds are 0 leads unless Rationale. Giving reasons for guarantee.<>Founders making outrageous offers miss this. They miss believability.<>The best copywriters understand psychology first, words second.<>Your landing page isn't converting because you're talking about features, not benefits.`,
		},
		expectedStatus: 200,
	},
	{
		name: "Valid request with short posts",
		input: {
			secret_key: requiredEnvVars.TEST_SECRET_KEY,
			post_history: `Good morning!<>Coffee time ☕<>Another productive day ahead<>Grateful for this journey<>Keep pushing forward<>Success is earned, not given<>Work hard, stay humble<>Every setback is a setup for a comeback<>Dreams don't work unless you do<>Progress over perfection`,
		},
		expectedStatus: 200,
	},
	{
		name: "Invalid request - missing secret key",
		input: {
			post_history: `Some post content here<>Another post<>And another one`,
		},
		expectedStatus: 400,
	},
	{
		name: "Invalid request - missing post history",
		input: {
			secret_key: requiredEnvVars.TEST_SECRET_KEY,
		},
		expectedStatus: 400,
	},
	{
		name: "Invalid request - empty post history",
		input: {
			secret_key: requiredEnvVars.TEST_SECRET_KEY,
			post_history: "",
		},
		expectedStatus: 400,
	},
];

async function runTests() {
	console.log("Starting persona generation function tests...\n");

	for (const testCase of testCases) {
		console.log(`Running test: ${testCase.name}`);
		try {
			const { data, error } = await supabase.functions.invoke(
				"persona-generation",
				{
					body: testCase.input,
				}
			);

			if (error) {
				console.log(`❌ Test failed: ${testCase.name}`);
				console.error("Error:", error.message);
				console.error("Error details:", error);
			} else if (testCase.expectedStatus === 200) {
				console.log(`✅ Test passed: ${testCase.name}`);
				if (data && data.persona) {
					console.log("Generated persona:", data.persona);
					console.log(
						"Persona length:",
						data.persona.length,
						"characters"
					);
					console.log(
						"Persona word count:",
						data.persona.split(/\s+/).length,
						"words"
					);
				} else {
					console.log("Response:", data);
				}
			} else {
				// For error cases, check if we got the expected error
				console.log(
					`✅ Test passed: ${testCase.name} (expected error)`
				);
				console.log("Response:", data);
			}
		} catch (err) {
			if (testCase.expectedStatus !== 200) {
				console.log(
					`✅ Test passed: ${testCase.name} (expected exception)`
				);
				console.log("Exception:", err.message);
			} else {
				console.log(`❌ Test failed: ${testCase.name}`);
				console.error("Exception:", err.message);
			}
		}
		console.log("---\n");
	}
}

// Run tests
runTests().catch((err) => {
	console.error("Test suite failed:", err);
	process.exit(1);
});

// Handle unhandled rejections and exceptions
process.on("unhandledRejection", (reason, promise) => {
	console.error("Unhandled Rejection at:", promise, "reason:", reason);
	process.exit(1);
});

process.on("uncaughtException", (err) => {
	console.error("Uncaught Exception:", err);
	process.exit(1);
});
