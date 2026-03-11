// supabase/functions/validate-secret-key/index.ts
import { serve } from "https://deno.land/std@0.177.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js";
// Initialize Supabase client
const supabase = createClient(Deno.env.get("SUPABASE_URL"), Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"));
serve(async (req)=>{
  try {
    const { secret_key } = await req.json();
    if (!secret_key) {
      console.error("Missing secret_key");
      return new Response("Missing secret_key", {
        status: 400
      });
    }
    // Step 1: Fetch user record by secret key
    const { data: user, error } = await supabase.from("user_credits").select("comment_credits, dm_credits, persona_credits, expiry_date").eq("secret_key", secret_key).single();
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
    // const today = new Date().toISOString().slice(0, 10);
    // if (user.expiry_date < today) {
    //   console.error("Secret key expired:", secret_key);
    //   return new Response("Secret key expired", { status: 403 });
    // }
    // Step 3: Return available credits and expiry
    return new Response(JSON.stringify({
      valid: true,
      comment_credits: user.comment_credits,
      dm_credits: user.dm_credits,
      persona_credits: user.persona_credits,
      expiry_date: user.expiry_date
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
