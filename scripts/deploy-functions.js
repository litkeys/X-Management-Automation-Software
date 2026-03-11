import { execSync } from "child_process";
import dotenv from "dotenv";

// Load environment variables
dotenv.config({ path: ".env.local" });

// Ensure required environment variables are set
const requiredEnvVars = ["SUPABASE_URL", "SUPABASE_ANON_KEY", "OPENAI_API_KEY"];
for (const envVar of requiredEnvVars) {
	if (!process.env[envVar]) {
		console.error(`Error: ${envVar} is not set in .env.local`);
		process.exit(1);
	}
}

try {
	// Deploy the functions using direct deploy
	console.log("Deploying edge functions...");
	execSync(
		"npx supabase functions deploy comment-generation --no-verify-jwt",
		{
			stdio: "inherit",
		}
	);

	// Set the secrets
	console.log("Setting secrets...");
	execSync(
		`npx supabase secrets set OPENAI_API_KEY=${process.env.OPENAI_API_KEY}`,
		{ stdio: "inherit" }
	);

	console.log("Deployment completed successfully!");
} catch (error) {
	console.error("Deployment failed:", error.message);
	process.exit(1);
}
