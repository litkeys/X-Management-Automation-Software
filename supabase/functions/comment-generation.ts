// supabase/functions/comment-generation/index.ts
import { serve } from "https://deno.land/std@0.177.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js";
// Initialize Supabase client
const supabase = createClient(Deno.env.get("SUPABASE_URL"), Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"));
// Read your OpenAI API key from env
const OPENAI_API_KEY = Deno.env.get("OPENAI_API_KEY");
const OPENAI_MODEL = "gpt-4.1-nano-2025-04-14";
// Default system prompt
const DEFAULT_STYLE_TEXT = "You are an assistant that writes comments under 15 words without hashtags to Twitter posts.";

serve(async (req)=>{
  try {
    const { secret_key, post_text, style_text } = await req.json();
    if (!secret_key || !post_text) {
      console.error("Missing input:", secret_key ? "yes secret key" : "no secret key", post_text ? "yes post text" : "no post text");
      return new Response("Missing input", {
        status: 400
      });
    }
    // Limit post_text to maximum 50 words or 300 characters, whichever comes first
    let secure_post_text = post_text.split(/\s+/).slice(0, 50).join(" ");
    secure_post_text = secure_post_text.length > 300 ? secure_post_text.substring(0, 300) : secure_post_text;
    
    // Process style_text if provided, otherwise use default
    let secure_style_text = DEFAULT_STYLE_TEXT;
    if (style_text) {
      // Apply the same limits as post_text: 50 words or 300 characters
      secure_style_text = style_text.split(/\s+/).slice(0, 50).join(" ");
      secure_style_text = secure_style_text.length > 300 ? secure_style_text.substring(0, 300) : secure_style_text;
    }
    
    // Step 1: Fetch user record by secret key
    const { data: user, error } = await supabase.from("user_credits").select("*").eq("secret_key", secret_key).single();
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
    if (user.comment_credits <= 0) {
      console.error("No credits remaining:", secret_key);
      return new Response("No credits remaining", {
        status: 403
      });
    }
    // Step 4: Generate comment using OpenAI GPT-4.1 nano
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
            content: secure_style_text
          },
          {
            role: "user",
            content: `Write a comment to this post:\n\n"${secure_post_text}"`
          }
        ],
        max_tokens: 50,
        temperature: 0.7
      })
    });
    const completion = await chatResponse.json();
    const generatedComment = completion.choices?.[0]?.message?.content?.trim();
    if (!generatedComment) {
      console.error("OpenAI API error:", completion);
      return new Response("Failed to generate comment", {
        status: 500
      });
    }
    // Step 5: Deduct 1 credit
    const { error: updateError } = await supabase.from("user_credits").update({
      comment_credits: user.comment_credits - 1
    }).eq("secret_key", secret_key);
    if (updateError) {
      console.error("Failed to update credits:", updateError);
      return new Response("Internal error", {
        status: 500
      });
    }
    // Step 6: Return response
    return new Response(JSON.stringify({
      comment: generatedComment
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
