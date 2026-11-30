const crypto = require("crypto");
const { z } = require("zod");

// Strict validation schema for SMS dispatch
const bookingSmsSchema = z.object({
  customerName: z
    .string()
    .trim()
    .min(2, "Name must be at least 2 characters")
    .max(60, "Name too long"),
  phone: z
    .string()
    .trim()
    .min(7, "Phone number is required")
    .max(25, "Phone number too long"),
  service: z
    .string()
    .trim()
    .min(2, "Service name required")
    .max(100, "Service name too long"),
  bookingDate: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD format"),
  bookingTime: z
    .string()
    .trim()
    .min(3, "Booking time required")
    .max(30, "Time too long"),
  bookingId: z.string().trim().max(60).optional(),
  clientDraftId: z.string().trim().max(60).optional()
}).passthrough();

/**
 * Enforce and normalize phone number into strict E.164 international format (+[1-9]\d{1,14})
 */
function formatE164(rawPhone) {
  if (!rawPhone || typeof rawPhone !== "string") {
    return null;
  }

  // Strip common phone delimiters: spaces, brackets, hyphens, periods
  const cleaned = rawPhone.replace(/[\s().-]/g, "");

  // Standard E.164 international format (+ followed by 7 to 15 digits)
  if (/^\+[1-9]\d{6,14}$/.test(cleaned)) {
    return cleaned;
  }

  // Standard 10-digit Indian mobile number starting with 6, 7, 8, or 9
  if (/^[6-9]\d{9}$/.test(cleaned)) {
    return `+91${cleaned}`;
  }

  // 11-digit number with leading zero (e.g., 09876543210)
  if (/^0[6-9]\d{9}$/.test(cleaned)) {
    return `+91${cleaned.slice(1)}`;
  }

  // 12-digit Indian number with country code without plus (919876543210)
  if (/^91[6-9]\d{9}$/.test(cleaned)) {
    return `+${cleaned}`;
  }

  return null;
}

/**
 * Retrieve verified Twilio configuration from environment
 */
function getTwilioConfig() {
  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const fromNumber = process.env.TWILIO_PHONE_NUMBER;
  const messagingServiceSid = process.env.TWILIO_MESSAGING_SERVICE_SID;

  if (!accountSid || !authToken) {
    return null;
  }

  // Reject placeholder values from templates
  if (
    accountSid.includes("XXXX") ||
    accountSid.includes("your_") ||
    authToken.includes("XXXX") ||
    authToken.includes("your_")
  ) {
    return null;
  }

  const sender = messagingServiceSid || fromNumber;
  if (!sender || sender.includes("XXXX") || sender.includes("your_")) {
    return null;
  }

  return {
    accountSid,
    authToken,
    fromNumber,
    messagingServiceSid
  };
}

module.exports = async function sendBookingSmsHandler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({
      ok: false,
      error: "METHOD_NOT_ALLOWED",
      message: "Method not allowed. Use POST."
    });
  }

  // 1. Schema Validation
  const parseResult = bookingSmsSchema.safeParse(req.body);
  if (!parseResult.success) {
    return res.status(400).json({
      ok: false,
      error: "VALIDATION_ERROR",
      message: "Invalid booking information provided",
      details: parseResult.error.issues.map(i => ({
        field: i.path.join("."),
        message: i.message
      }))
    });
  }

  const {
    customerName,
    phone,
    service,
    bookingDate,
    bookingTime,
    bookingId
  } = parseResult.data;

  // 2. Enforce strict E.164 phone formatting
  const formattedPhone = formatE164(phone);
  if (!formattedPhone) {
    return res.status(400).json({
      ok: false,
      error: "INVALID_PHONE_FORMAT",
      message: "Phone number must be a valid E.164 format (e.g. +91XXXXXXXXXX or 10-digit Indian mobile number)."
    });
  }

  // 3. Check Twilio configuration
  const twilioConfig = getTwilioConfig();
  if (!twilioConfig) {
    console.warn(
      "[TWILIO/NOTICE] Twilio credentials or sender not configured; skipping SMS dispatch gracefully."
    );
    return res.status(200).json({
      ok: false,
      skipped: true,
      reason: "TWILIO_NOT_CONFIGURED"
    });
  }

  // 4. Authoritative booking reference
  const authoritativeBookingId =
    bookingId && /^AT-\d{6}$/.test(bookingId)
      ? bookingId
      : `AT-${crypto.randomInt(100000, 999999)}`;

  // 5. Sanitization
  const cleanName = customerName.replace(/[<>]/g, "").trim().slice(0, 50);
  const cleanService = service.replace(/[<>]/g, "").trim().slice(0, 70);
  const cleanTime = bookingTime.replace(/[<>]/g, "").trim();

  const messageBody =
    `Hello ${cleanName}, your appointment with AlphaTails is confirmed!\n\n` +
    `Service: ${cleanService}\n` +
    `Date: ${bookingDate}\n` +
    `Time: ${cleanTime}\n` +
    `Booking ID: ${authoritativeBookingId}\n\n` +
    `Thank you for choosing AlphaTails!`;

  // 6. Safe runtime instantiation of Twilio client
  try {
    const twilio = require("twilio");
    const client = twilio(twilioConfig.accountSid, twilioConfig.authToken);

    const messageParams = {
      body: messageBody,
      to: formattedPhone
    };

    if (twilioConfig.messagingServiceSid) {
      messageParams.messagingServiceSid = twilioConfig.messagingServiceSid;
    } else {
      messageParams.from = twilioConfig.fromNumber;
    }

    const message = await client.messages.create(messageParams);

    console.log(
      `[TWILIO/DISPATCH_SUCCESS] SMS SID=${message.sid} Status=${message.status} To=${formattedPhone}`
    );

    return res.status(200).json({
      ok: true,
      success: true,
      sid: message.sid,
      messageSid: message.sid,
      status: message.status,
      bookingId: authoritativeBookingId
    });
  } catch (err) {
    console.error("[TWILIO/DISPATCH_ERROR]", err.message);

    return res.status(502).json({
      ok: false,
      error: "TWILIO_DISPATCH_FAILED",
      message: err.message
    });
  }
};

module.exports.formatE164 = formatE164;
module.exports.getTwilioConfig = getTwilioConfig;
