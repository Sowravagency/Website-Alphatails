/**
 * Shared Workers-native utilities for Cashfree Payment Gateway Pages Functions.
 * Zero Node-only dependencies; uses Web Standard fetch(), crypto.subtle, and env bindings.
 */

export function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}

export function getCashfreeConfig(env = {}) {
  const appId = typeof env.CASHFREE_APP_ID === "string" ? env.CASHFREE_APP_ID.trim() : "";
  const secretKey = typeof env.CASHFREE_SECRET_KEY === "string" ? env.CASHFREE_SECRET_KEY.trim() : "";
  const cfEnvRaw = typeof env.CASHFREE_ENV === "string" ? env.CASHFREE_ENV.trim().toLowerCase() : "sandbox";
  const cfEnv = cfEnvRaw === "production" ? "production" : "sandbox";
  const apiVersion =
    typeof env.CASHFREE_API_VERSION === "string" && env.CASHFREE_API_VERSION.trim()
      ? env.CASHFREE_API_VERSION.trim()
      : "2023-08-01";

  const configured = Boolean(
    appId &&
      secretKey &&
      !appId.includes("your_") &&
      !appId.includes("XXXX") &&
      !secretKey.includes("your_") &&
      !secretKey.includes("XXXX")
  );

  const baseUrl =
    cfEnv === "production"
      ? "https://api.cashfree.com/pg"
      : "https://sandbox.cashfree.com/pg";

  return {
    configured,
    appId,
    secretKey,
    env: cfEnv,
    apiVersion,
    baseUrl
  };
}

export async function updateSupabaseOrderStatus(env, orderRef, paymentStatus = "Paid", orderStatus = "Processing") {
  const supabaseUrl = typeof env.SUPABASE_URL === "string" ? env.SUPABASE_URL.trim().replace(/\/+$/, "") : "";
  const serviceKey = typeof env.SUPABASE_SERVICE_ROLE_KEY === "string" ? env.SUPABASE_SERVICE_ROLE_KEY.trim() : "";

  if (!supabaseUrl || !serviceKey) {
    console.error("[SUPABASE_SYNC] Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.");
    return { ok: false, reason: "SUPABASE_NOT_CONFIGURED" };
  }

  try {
    const patchRes = await fetch(
      `${supabaseUrl}/rest/v1/shop_orders?order_ref=eq.${encodeURIComponent(orderRef)}`,
      {
        method: "PATCH",
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
          "Content-Type": "application/json",
          Prefer: "return=minimal"
        },
        body: JSON.stringify({
          payment_status: paymentStatus,
          order_status: orderStatus,
          updated_at: new Date().toISOString()
        })
      }
    );

    if (!patchRes.ok) {
      const errText = await patchRes.text().catch(() => `HTTP ${patchRes.status}`);
      console.error(`[SUPABASE_SYNC] Failed updating order ${orderRef} (${patchRes.status}): ${errText}`);
      return { ok: false, reason: `HTTP_${patchRes.status}` };
    }

    return { ok: true };
  } catch (err) {
    console.error(`[SUPABASE_SYNC_ERROR] Could not sync order ${orderRef}:`, err.message);
    return { ok: false, reason: err.message };
  }
}
