// supabase/functions/persona-generation.ts
import { serve } from "https://deno.land/std@0.177.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js";

// Initialize Supabase client
const supabase = createClient(Deno.env.get("SUPABASE_URL"), Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"));

// Read your OpenAI API key from env
const OPENAI_API_KEY = Deno.env.get("OPENAI_API_KEY");
const OPENAI_MODEL = "gpt-4.1-nano-2025-04-14";

// System prompt for persona analysis
const PERSONA_SYSTEM_PROMPT = `You are a writing style analyzer.

You will receive a list of up to 100 recent Twitter posts written by a single user. Analyze the user's writing style and content preferences, then output a single reusable prompt instruction. 

Your output must:
- Be a single paragraph
- Describe how to write replies in the user's voice
- Include tone, format, and common themes
- Be no more than 300 characters
- Do not include any labels or explanation — only the instruction prompt`;

serve(async (req) => {
  try {
    const { secret_key, post_history } = await req.json();
    
    if (!secret_key || !post_history) {
      console.error("Missing input:", secret_key ? "yes secret key" : "no secret key", post_history ? "yes post history" : "no post history");
      return new Response("Missing input", {
        status: 400
      });
    }

    // Limit post_history to reasonable size to prevent abuse
    // Allow up to 100 posts, each up to 600 characters (Twitter limit)
    const posts = post_history.split("<>").slice(0, 100);
    const secure_post_history = posts
      .map(post => post.trim().substring(0, 600))
      .filter(post => post.length > 0)
      .join("<>");

    if (!secure_post_history) {
      console.error("No valid posts in post history");
      return new Response("No valid posts in post history", {
        status: 400
      });
    }

    // Step 1: Fetch user record by secret key
    const { data: user, error } = await supabase
      .from("user_credits")
      .select("*")
      .eq("secret_key", secret_key)
      .single();

    if (error) {
      console.error("Database error:", error);
      return new Response("Internal server error", {
        status: 500
      });
    }

    if (!user) {
      console.error("Invalid secret key:", secret_key);
      return new Response("Invalid secret key", {
        status: 401
      });
    }

    // Step 2: Check expiry
    const today = new Date().toISOString().slice(0, 10);
    if (user.expiry_date < today) {
      console.error("Secret key expired:", secret_key);
      return new Response("Secret key expired", {
        status: 403
      });
    }

    // Step 3: Check credits
    if (user.persona_credits <= 0) {
      console.error("No credits remaining:", secret_key);
      return new Response("No credits remaining", {
        status: 403
      });
    }

    // Step 4: Generate persona prompt using OpenAI GPT-4.1 nano
    const chatResponse = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${OPENAI_API_KEY}`
      },
      body: JSON.stringify({
        model: OPENAI_MODEL,
        messages: [
          {
            role: "system",
            content: PERSONA_SYSTEM_PROMPT
          },
          {
            role: "user",
            content: `Here is the list of posts, separated by the characters "<>":\n${secure_post_history}`
          }
        ],
        max_tokens: 100, // Increased slightly to allow for the 50-word limit
        temperature: 0.3 // Lower temperature for more consistent analysis
      })
    });

    const completion = await chatResponse.json();
    const generatedPersona = completion.choices?.[0]?.message?.content?.trim();

    if (!generatedPersona) {
      console.error("OpenAI API error:", completion);
      return new Response("Failed to generate persona", {
        status: 500
      });
    }

    // Step 5: Deduct 1 credit
    const { error: updateError } = await supabase
      .from("user_credits")
      .update({
        persona_credits: user.persona_credits - 1
      })
      .eq("secret_key", secret_key);

    if (updateError) {
      console.error("Failed to update credits:", updateError);
      return new Response("Internal error", {
        status: 500
      });
    }

    // Step 6: Return response
    return new Response(JSON.stringify({
      persona: generatedPersona
    }), {
      headers: {
        "Content-Type": "application/json"
      }
    });

  } catch (err) {
    console.error("Unexpected error:", err);
    return new Response("Invalid request", {
      status: 400
    });
  }
}); 