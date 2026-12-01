import { getCashfreeConfig, jsonResponse } from "./_shared.js";

/**
 * Cloudflare Pages Function: GET /api/payments/config
 */
export async function onRequestGet(context) {
  const config = getCashfreeConfig(context.env);

  return jsonResponse(
    {
      ok: config.configured,
      success: config.configured,
      gateway: "cashfree",
      configured: config.configured,
      env: config.env,
      apiVersion: config.apiVersion,
      currency: "INR",
      mode: config.configured ? config.env : "unconfigured",
      ...(config.configured ? {} : { reason: "CASHFREE_NOT_CONFIGURED" })
    },
    200
  );
}
