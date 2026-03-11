import "dotenv/config";
import { createClient } from "@supabase/supabase-js";

// Validate environment variables
const requiredEnvVars = {
	SUPABASE_URL: process.env.SUPABASE_URL,
	SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY,
	TEST_SECRET_KEY: "8721f285-3ee0-4770-9ec7-6ee380de57aa",
};

// Check for missing environment variables
const missingVars = Object.entries(requiredEnvVars)
	.filter(([_, value]) => !value)
	.map(([key]) => key);

if (missingVars.length > 0) {
	throw new Error(
		`Missing required environment variables: ${missingVars.join(", ")}`
	);
}

const supabase = createClient(
	requiredEnvVars.SUPABASE_URL,
	requiredEnvVars.SUPABASE_ANON_KEY
);

const TEST_POST_TEXT = `Spent the last 6 months learning copy.

Spent the last 3 months travelling the world.

Spent this month building a giveaway.

Crazy how time flies.

My #1 lesson?

Improving your mind will improve your life.

I'm not at 10k/m yet.

I'm not able to start a family yet.`;

// Single test case
const testCases = [
	{
		name: "Valid request",
		input: {
			secret_key: requiredEnvVars.TEST_SECRET_KEY,
			post_text: `I'm just lucky

→ Travelled the world
→ Scaled multiple clients
→ 7 figure companies DMing me for sales help

It was all luck.

One day I just woke up and had it.

This ½ year of handcopying sales letters?

Don’t know where these came from either.`,
		},
		expectedStatus: 200,
	},
	{
		name: "Valid request",
		input: {
			secret_key: requiredEnvVars.TEST_SECRET_KEY,
			post_text: `Imagine your niche has never done a guarantee.

You offer one.

You’re expecting a flood of buyers.

At least a few pre-sold buyers, right?

Odds are 0 leads unless

Rationale.

Giving reasons for guarantee.

Founders making outrageous offers miss this.

They miss believability`,
		},
		expectedStatus: 200,
	},
];

async function runTests() {
	console.log("Starting comment generation function tests...\n");

	for (const testCase of testCases) {
		console.log(`Running test: ${testCase.name}`);
		try {
			const { data, error } = await supabase.functions.invoke(
				"comment-generation",
				{
					body: testCase.input,
				}
			);

			if (error) {
				console.log(`❌ Test failed: ${testCase.name}`);
				console.error("Error:", error.message);
			} else {
				console.log(`✅ Test passed: ${testCase.name}`);
				if (data) {
					console.log("Response:", data);
				}
			}
		} catch (err) {
			console.log(`❌ Test failed: ${testCase.name}`);
			console.error("Exception:", err.message);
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
