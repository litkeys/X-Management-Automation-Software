// supabase/functions/dm-generation/index.ts
import { serve } from "https://deno.land/std@0.177.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js";
// Initialize Supabase client
const supabase = createClient(Deno.env.get("SUPABASE_URL"), Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"));
serve(async (req)=>{
  try {
    const { secret_key, dm_text } = await req.json();
    if (!secret_key || !dm_text) {
      console.error("Missing input:", secret_key ? "yes secret key" : "no secret key", dm_text ? "yes dm text" : "no dm text");
      return new Response("Missing input", {
        status: 400
      });
    }
    
    // Limit dm_text to maximum 50 words or 300 characters, whichever comes first
    let secure_dm_text = dm_text.split(/\s+/).slice(0, 50).join(" ");
    secure_dm_text = secure_dm_text.length > 300 ? secure_dm_text.substring(0, 300) : secure_dm_text;
    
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
    if (user.dm_credits <= 0) {
      console.error("No DM credits remaining:", secret_key);
      return new Response("No DM credits remaining", {
        status: 403
      });
    }
    // Step 4: Deduct 1 credit
    const { error: updateError } = await supabase.from("user_credits").update({
      dm_credits: user.dm_credits - 1
    }).eq("secret_key", secret_key);
    if (updateError) {
      console.error("Failed to update DM credits:", updateError);
      return new Response("Internal error", {
        status: 500
      });
    }
    // Step 5: Return response with the secure DM text
    return new Response(JSON.stringify({
      dm_text: secure_dm_text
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
