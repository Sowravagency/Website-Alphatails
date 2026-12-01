import { getCashfreeConfig, jsonResponse } from "./_shared.js";

function validateCreateOrderPayload(body) {
  if (!body || typeof body !== "object") {
    return { valid: false, details: [{ field: "body", message: "JSON body required" }] };
  }

  const details = [];
  const orderId = typeof body.order_id === "string" ? body.order_id.trim() : "";
  const orderAmount = Number(body.order_amount);
  const customerName = typeof body.customer_name === "string" ? body.customer_name.trim() : "";
  const customerPhone = typeof body.customer_phone === "string" ? body.customer_phone.trim() : "";
  const customerEmail =
    typeof body.customer_email === "string" && body.customer_email.trim()
      ? body.customer_email.trim()
      : "orders@alphatails.in";
  const orderNote = typeof body.order_note === "string" ? body.order_note.trim().slice(0, 200) : "";
  const returnUrl = typeof body.return_url === "string" ? body.return_url.trim() : "";

  if (orderId.length < 3 || orderId.length > 64) {
    details.push({ field: "order_id", message: "Order ID must be between 3 and 64 characters" });
  }
  if (!Number.isFinite(orderAmount) || orderAmount <= 0) {
    details.push({ field: "order_amount", message: "Order amount must be greater than 0" });
  }
  if (!customerName || customerName.length > 100) {
    details.push({ field: "customer_name", message: "Customer name is required (max 100 chars)" });
  }
  const cleanPhone = customerPhone.replace(/\D/g, "").slice(-10);
  if (cleanPhone.length < 10) {
    details.push({ field: "customer_phone", message: "Valid 10-digit phone number is required" });
  }
  if (customerEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail)) {
    details.push({ field: "customer_email", message: "Invalid email format" });
  }
  if (returnUrl) {
    try {
      new URL(returnUrl);
    } catch (_) {
      details.push({ field: "return_url", message: "Invalid return_url" });
    }
  }

  if (details.length > 0) {
    return { valid: false, details };
  }

  return {
    valid: true,
    data: {
      order_id: orderId,
      order_amount: Math.round(orderAmount * 100) / 100,
      customer_name: customerName,
      clean_phone: cleanPhone,
      customer_email: customerEmail,
      order_note: orderNote || "AlphaTails Pet Care Order",
      return_url: returnUrl
    }
  };
}

/**
 * Cloudflare Pages Function: POST /api/payments/create-order
 */
export async function onRequestPost(context) {
  const { request, env } = context;

  let body;
  try {
    body = await request.json();
  } catch (_) {
    return jsonResponse(
      {
        ok: false,
        success: false,
        error: "VALIDATION_ERROR",
        message: "Malformed JSON request body."
      },
      400
    );
  }

  const validation = validateCreateOrderPayload(body);
  if (!validation.valid) {
    return jsonResponse(
      {
        ok: false,
        success: false,
        error: "VALIDATION_ERROR",
        message: "Invalid payment order request parameters.",
        errors: validation.details
      },
      400
    );
  }

  const config = getCashfreeConfig(env);
  if (!config.configured) {
    console.error("[CASHFREE/CONFIG] CASHFREE_APP_ID or CASHFREE_SECRET_KEY is not configured.");
    return jsonResponse(
      {
        ok: false,
        success: false,
        error: "CASHFREE_NOT_CONFIGURED",
        message: "Cashfree payment gateway credentials are not configured."
      },
      503
    );
  }

  const { order_id, order_amount, customer_name, clean_phone, customer_email, order_note, return_url } =
    validation.data;

  const customerId = `cust_${clean_phone}`;
  const origin = new URL(request.url).origin;
  const fallbackReturnUrl = `${origin}/checkout.html?order_id=${encodeURIComponent(
    order_id
  )}&payment_status=completed`;
  const notifyUrl = `${origin}/api/payments/webhook`;

  const cfPayload = {
    order_id,
    order_amount,
    order_currency: "INR",
    customer_details: {
      customer_id: customerId,
      customer_name,
      customer_phone: clean_phone,
      customer_email
    },
    order_meta: {
      return_url: return_url || fallbackReturnUrl,
      notify_url: notifyUrl
    },
    order_note
  };

  try {
    const cfRes = await fetch(`${config.baseUrl}/orders`, {
      method: "POST",
      headers: {
        "x-client-id": config.appId,
        "x-client-secret": config.secretKey,
        "x-api-version": config.apiVersion,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(cfPayload)
    });

    const cfData = await cfRes.json().catch(() => ({}));
    if (!cfRes.ok) {
      console.error("[CASHFREE_ERROR] Order creation rejected:", cfData);
      return jsonResponse(
        {
          ok: false,
          success: false,
          error: "CASHFREE_ORDER_REJECTED",
          message: cfData.message || "Cashfree payment gateway order creation failed.",
          details: cfData
        },
        cfRes.status >= 400 ? cfRes.status : 502
      );
    }

    return jsonResponse(
      {
        ok: true,
        success: true,
        payment_session_id: cfData.payment_session_id,
        cf_order_id: cfData.cf_order_id,
        order_id: cfData.order_id,
        order_status: cfData.order_status,
        env: config.env
      },
      200
    );
  } catch (err) {
    console.error("[CASHFREE_EXCEPTION]", err.message);
    return jsonResponse(
      {
        ok: false,
        success: false,
        error: "CASHFREE_GATEWAY_ERROR",
        message: "Failed to communicate with Cashfree payment gateway."
      },
      502
    );
  }
}
