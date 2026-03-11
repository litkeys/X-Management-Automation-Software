import "dotenv/config";
import { createClient } from "@supabase/supabase-js";

// Validate environment variables
const requiredEnvVars = {
	SUPABASE_URL: process.env.SUPABASE_URL,
	SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY,
	TEST_SECRET_KEY: "74bb667c-80e2-4566-ad32-b407e24aaa7f",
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

// Test cases for validate-secret-key function
const testCases = [
	{
		name: "Valid secret key",
		input: {
			secret_key: requiredEnvVars.TEST_SECRET_KEY,
		},
		expectedStatus: 200,
	},
];

async function runTests() {
	console.log("Starting secret key validation function tests...\n");

	for (const testCase of testCases) {
		console.log(`Running test: ${testCase.name}`);
		try {
			const { data, error } = await supabase.functions.invoke(
				"validate-secret-key",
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
