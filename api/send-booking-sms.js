const crypto = require("crypto");
const twilio = require("twilio");
const { z } = require("zod");

const client = twilio(
  process.env.TWILIO_ACCOUNT_SID,
  process.env.TWILIO_AUTH_TOKEN
);

// Strict validation schema for SMS dispatch
// bookingId is generated server-side; client is NOT permitted to spoof IDs
const bookingSmsSchema = z.object({
  customerName: z.string().trim().min(2, "Name must be at least 2 characters").max(50, "Name too long").regex(/^[\p{L}\s.'-]+$/u, "Invalid characters in name"),
  phone: z.string().trim().regex(/^\+91[6-9]\d{9}$/, "Must be a valid Indian mobile number (+91XXXXXXXXXX)"),
  service: z.string().trim().min(2, "Service name required").max(70, "Service name too long").regex(/^[\p{L}\d\s.&'()-]+$/u, "Invalid characters in service"),
  bookingDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD format"),
  bookingTime: z.string().trim().min(3).max(20).regex(/^[\d:APMapm\s-]+$/, "Invalid time format"),
  // Optional client tracking ID - will be strictly overridden by server-generated secure ID
  clientDraftId: z.string().trim().max(40).optional()
}).strict();

module.exports = async function handler(req, res) {
  // Only allow POST requests
  if (req.method !== "POST") {
    return res.status(405).json({
      success: false,
      message: "Method not allowed"
    });
  }

  // Schema Validation
  const parseResult = bookingSmsSchema.safeParse(req.body);
  if (!parseResult.success) {
    return res.status(400).json({
      success: false,
      message: "Invalid booking information provided",
      errors: parseResult.error.issues.map(i => ({ field: i.path.join('.'), message: i.message }))
    });
  }

  try {
    const {
      customerName,
      phone,
      service,
      bookingDate,
      bookingTime
    } = parseResult.data;

    // Issue C: Cryptographically secure server-side booking reference generation
    // Client-supplied IDs are never trusted or used as the authoritative booking reference
    const authoritativeBookingId = 'AT-' + crypto.randomInt(100000, 999999);

    // Sanitization: strip potential markup and normalize whitespace
    const cleanName = customerName.replace(/[<>]/g, "").trim().slice(0, 50);
    const cleanService = service.replace(/[<>]/g, "").trim().slice(0, 70);
    const cleanTime = bookingTime.replace(/[<>]/g, "").trim();

    const message =
      `Hello ${cleanName}, your booking is confirmed!\n\n` +
      `Service: ${cleanService}\n` +
      `Date: ${bookingDate}\n` +
      `Time: ${cleanTime}\n` +
      `Booking ID: ${authoritativeBookingId}\n\n` +
      `Thank you for choosing AlphaTails!`;

    // Send SMS using Twilio
    const sms = await client.messages.create({
      body: message,
      from: process.env.TWILIO_PHONE_NUMBER,
      to: phone
    });

    return res.status(200).json({
      success: true,
      message: "Booking confirmation SMS submitted",
      bookingId: authoritativeBookingId,
      messageSid: sms.sid
    });

  } catch (error) {
    console.error("[SECURITY/TWILIO-SMS]", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to send confirmation SMS at this time"
    });
  }
};
