#!/usr/bin/env node
/**
 * scripts/test_twilio_sms_contract.js
 * 
 * Automated Verification Contract Test Suite for api/send-booking-sms.js
 * 
 * Verifies:
 * 1. HTTP Method Validation:
 *    - Rejects GET/PUT/DELETE with 405 Method Not Allowed.
 * 2. Payload Validation & Zod Schema:
 *    - Rejects missing customerName, service, invalid date format (non-YYYY-MM-DD), missing time with 400 VALIDATION_ERROR.
 * 3. Strict Phone Number Formatting & E.164 Normalization:
 *    - Rejects invalid phone numbers (alphabetic, too short, invalid country prefix) with 400 INVALID_PHONE_FORMAT.
 *    - Normalizes 10-digit Indian mobile numbers (e.g. 9876543210 -> +919876543210).
 *    - Normalizes Indian numbers with leading zero (e.g. 09876543210 -> +919876543210).
 *    - Normalizes Indian numbers with country code without plus (e.g. 919876543210 -> +919876543210).
 *    - Preserves standard international E.164 numbers (e.g. +14155552671).
 * 4. Graceful Unconfigured Handling (Zero-Fake Principle):
 *    - When Twilio env vars are missing, returns { ok: false, skipped: true, reason: "TWILIO_NOT_CONFIGURED" } with HTTP 200.
 *    - When Twilio env vars contain template placeholders (e.g. 'XXXX' or 'your_'), returns skipped: true with HTTP 200.
 *    - Crucially: Does NOT fake success ({ ok: false, success is NOT true }).
 * 5. Twilio Client Invocation & Parameter Contract:
 *    - When credentials are valid, invokes client.messages.create with exact sanitized parameters (body, to, from / messagingServiceSid).
 *    - Returns { ok: true, success: true, sid, messageSid, status, bookingId } with HTTP 200.
 * 6. Twilio SDK Dispatch Error Handling:
 *    - When client.messages.create throws, returns 502 with TWILIO_DISPATCH_FAILED.
 */

const assert = require("assert");

// Load handler and utility functions
const sendBookingSmsHandler = require("../api/send-booking-sms.js");
const { formatE164, getTwilioConfig } = sendBookingSmsHandler;

// Test Execution State
let totalTests = 0;
let passedTests = 0;
const failures = [];

function test(name, fn) {
  totalTests++;
  try {
    const result = fn();
    if (result && typeof result.then === "function") {
      return result
        .then(() => {
          passedTests++;
          console.log(`  ✓ ${name}`);
        })
        .catch(err => {
          failures.push({ name, error: err });
          console.error(`  ✗ ${name}`);
          console.error(`    ${err.message}`);
        });
    } else {
      passedTests++;
      console.log(`  ✓ ${name}`);
    }
  } catch (err) {
    failures.push({ name, error: err });
    console.error(`  ✗ ${name}`);
    console.error(`    ${err.message}`);
  }
}

function createMockReqRes({ method = "POST", headers = {}, body = {}, query = {} } = {}) {
  let statusCode = 200;
  let responseData = null;

  const res = {
    status(code) {
      statusCode = code;
      return res;
    },
    json(data) {
      responseData = data;
      return res;
    },
    send(data) {
      responseData = data;
      return res;
    },
    getStatusCode: () => statusCode,
    getData: () => responseData
  };

  const req = {
    method,
    headers: Object.fromEntries(
      Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])
    ),
    body,
    query
  };

  return { req, res };
}

async function runTwilioSmsContractSuite() {
  console.log("\n==================================================================");
  console.log("      AUTOMATED VERIFICATION: TWILIO SMS CONTRACT SUITE          ");
  console.log("==================================================================");

  // Preserve initial environment
  const originalEnv = { ...process.env };

  // Clear Twilio environment by default
  delete process.env.TWILIO_ACCOUNT_SID;
  delete process.env.TWILIO_AUTH_TOKEN;
  delete process.env.TWILIO_PHONE_NUMBER;
  delete process.env.TWILIO_MESSAGING_SERVICE_SID;

  try {
    // -------------------------------------------------------------------------
    // 1. HTTP Method Restrictions
    // -------------------------------------------------------------------------
    console.log("\n[Group 1: HTTP Method Restrictions]");
    await test("Rejects GET requests with 405 Method Not Allowed", async () => {
      const { req, res } = createMockReqRes({ method: "GET" });
      await sendBookingSmsHandler(req, res);
      assert.strictEqual(res.getStatusCode(), 405);
      assert.strictEqual(res.getData().ok, false);
      assert.strictEqual(res.getData().error, "METHOD_NOT_ALLOWED");
    });

    // -------------------------------------------------------------------------
    // 2. Schema Validation
    // -------------------------------------------------------------------------
    console.log("\n[Group 2: Booking Payload Validation]");
    await test("Rejects request with missing required fields with 400 VALIDATION_ERROR", async () => {
      const { req, res } = createMockReqRes({
        body: {
          customerName: "A", // too short (min 2)
          phone: "9876543210"
        }
      });
      await sendBookingSmsHandler(req, res);
      assert.strictEqual(res.getStatusCode(), 400);
      assert.strictEqual(res.getData().ok, false);
      assert.strictEqual(res.getData().error, "VALIDATION_ERROR");
    });

    await test("Rejects invalid booking date format (non-YYYY-MM-DD) with 400", async () => {
      const { req, res } = createMockReqRes({
        body: {
          customerName: "Rahul Sharma",
          phone: "+919876543210",
          service: "Full Grooming",
          bookingDate: "01/12/2026", // Invalid format
          bookingTime: "10:30 AM"
        }
      });
      await sendBookingSmsHandler(req, res);
      assert.strictEqual(res.getStatusCode(), 400);
      assert.strictEqual(res.getData().error, "VALIDATION_ERROR");
      assert(res.getData().details.some(d => d.field === "bookingDate"));
    });

    // -------------------------------------------------------------------------
    // 3. E.164 Phone Normalization & Rejection
    // -------------------------------------------------------------------------
    console.log("\n[Group 3: Strict E.164 Phone Formatting]");

    await test("Accurately normalizes 10-digit Indian mobile numbers", () => {
      assert.strictEqual(formatE164("9876543210"), "+919876543210");
      assert.strictEqual(formatE164("8123456789"), "+918123456789");
      assert.strictEqual(formatE164("7000111222"), "+917000111222");
      assert.strictEqual(formatE164("6999888777"), "+916999888777");
    });

    await test("Accurately normalizes numbers with leading 0 or country code 91", () => {
      assert.strictEqual(formatE164("09876543210"), "+919876543210");
      assert.strictEqual(formatE164("919876543210"), "+919876543210");
      assert.strictEqual(formatE164("+91 98765 43210"), "+919876543210");
      assert.strictEqual(formatE164("+91-98765-43210"), "+919876543210");
    });

    await test("Preserves valid international E.164 numbers", () => {
      assert.strictEqual(formatE164("+14155552671"), "+14155552671");
      assert.strictEqual(formatE164("+447911123456"), "+447911123456");
    });

    await test("Rejects malformed and invalid phone numbers", () => {
      assert.strictEqual(formatE164("12345"), null);
      assert.strictEqual(formatE164("abcdefghij"), null);
      assert.strictEqual(formatE164("+0123456789"), null);
      assert.strictEqual(formatE164(""), null);
      assert.strictEqual(formatE164(null), null);
    });

    await test("Handler returns 400 INVALID_PHONE_FORMAT on invalid phone number", async () => {
      const { req, res } = createMockReqRes({
        body: {
          customerName: "Rahul Sharma",
          phone: "1234567", // Not a valid E.164 or Indian mobile format
          service: "Full Grooming",
          bookingDate: "2026-12-05",
          bookingTime: "10:30 AM"
        }
      });
      await sendBookingSmsHandler(req, res);
      assert.strictEqual(res.getStatusCode(), 400);
      assert.strictEqual(res.getData().ok, false);
      assert.strictEqual(res.getData().error, "INVALID_PHONE_FORMAT");
    });

    // -------------------------------------------------------------------------
    // 4. Graceful Unconfigured Handling (Zero-Fake Guarantee)
    // -------------------------------------------------------------------------
    console.log("\n[Group 4: Graceful Unconfigured Handling (Zero-Fake Principle)]");

    await test("Returns ok: false, skipped: true, reason: TWILIO_NOT_CONFIGURED with HTTP 200 when env vars missing", async () => {
      delete process.env.TWILIO_ACCOUNT_SID;
      delete process.env.TWILIO_AUTH_TOKEN;
      delete process.env.TWILIO_PHONE_NUMBER;

      const { req, res } = createMockReqRes({
        body: {
          customerName: "Rahul Sharma",
          phone: "+919876543210",
          service: "Dog Full Grooming",
          bookingDate: "2026-12-05",
          bookingTime: "11:00 AM"
        }
      });

      await sendBookingSmsHandler(req, res);

      assert.strictEqual(res.getStatusCode(), 200);
      const data = res.getData();
      assert.strictEqual(data.ok, false, "ok MUST be false when SMS skipped");
      assert.strictEqual(data.skipped, true, "skipped MUST be true");
      assert.strictEqual(data.reason, "TWILIO_NOT_CONFIGURED");
      assert.strictEqual(data.success, undefined, "Must NOT return success: true");
    });

    await test("Rejects template placeholders ('XXXX' or 'your_') and returns skipped: true", async () => {
      process.env.TWILIO_ACCOUNT_SID = "AC_your_account_sid_XXXX";
      process.env.TWILIO_AUTH_TOKEN = "your_auth_token_XXXX";
      process.env.TWILIO_PHONE_NUMBER = "+1234567890";

      const cfg = getTwilioConfig();
      assert.strictEqual(cfg, null, "getTwilioConfig must reject placeholder values");

      const { req, res } = createMockReqRes({
        body: {
          customerName: "Rahul Sharma",
          phone: "+919876543210",
          service: "Dog Bath",
          bookingDate: "2026-12-05",
          bookingTime: "02:00 PM"
        }
      });

      await sendBookingSmsHandler(req, res);
      assert.strictEqual(res.getStatusCode(), 200);
      assert.strictEqual(res.getData().ok, false);
      assert.strictEqual(res.getData().skipped, true);
      assert.strictEqual(res.getData().reason, "TWILIO_NOT_CONFIGURED");
    });

    // -------------------------------------------------------------------------
    // 5. Twilio SDK Client Invocation & Parameter Verification
    // -------------------------------------------------------------------------
    console.log("\n[Group 5: Twilio Client Invocation & SDK Dispatch]");

    await test("Instantiates Twilio client and calls messages.create with verified parameters", async () => {
      process.env.TWILIO_ACCOUNT_SID = "AC11112222333344445555666677778888";
      process.env.TWILIO_AUTH_TOKEN = "mock_auth_token_abcdef123456";
      process.env.TWILIO_PHONE_NUMBER = "+15551234567";

      // Hook twilio module in require.cache
      const twilioPath = require.resolve("twilio");
      const originalTwilio = require(twilioPath);
      let capturedCall = null;

      require.cache[twilioPath].exports = function (sid, token) {
        return {
          messages: {
            create: async (params) => {
              capturedCall = { sid, token, params };
              return {
                sid: "SM_MOCK_SUCCESS_SID_99999",
                status: "sent"
              };
            }
          }
        };
      };

      try {
        const { req, res } = createMockReqRes({
          body: {
            customerName: "Ananya Iyer",
            phone: "9876543210",
            service: "Premium Spa & Styling",
            bookingDate: "2026-12-06",
            bookingTime: "04:30 PM",
            bookingId: "AT-882211"
          }
        });

        await sendBookingSmsHandler(req, res);

        assert.strictEqual(res.getStatusCode(), 200);
        const data = res.getData();
        assert.strictEqual(data.ok, true);
        assert.strictEqual(data.success, true);
        assert.strictEqual(data.sid, "SM_MOCK_SUCCESS_SID_99999");
        assert.strictEqual(data.messageSid, "SM_MOCK_SUCCESS_SID_99999");
        assert.strictEqual(data.status, "sent");
        assert.strictEqual(data.bookingId, "AT-882211");

        // Verify captured Twilio parameters
        assert(capturedCall !== null);
        assert.strictEqual(capturedCall.sid, "AC11112222333344445555666677778888");
        assert.strictEqual(capturedCall.token, "mock_auth_token_abcdef123456");
        assert.strictEqual(capturedCall.params.to, "+919876543210");
        assert.strictEqual(capturedCall.params.from, "+15551234567");
        assert(capturedCall.params.body.includes("Hello Ananya Iyer"));
        assert(capturedCall.params.body.includes("Service: Premium Spa & Styling"));
        assert(capturedCall.params.body.includes("Booking ID: AT-882211"));
      } finally {
        // Restore twilio module
        require.cache[twilioPath].exports = originalTwilio;
      }
    });

    await test("Uses messagingServiceSid when configured instead of from number", async () => {
      process.env.TWILIO_ACCOUNT_SID = "AC11112222333344445555666677778888";
      process.env.TWILIO_AUTH_TOKEN = "mock_auth_token_abcdef123456";
      delete process.env.TWILIO_PHONE_NUMBER;
      process.env.TWILIO_MESSAGING_SERVICE_SID = "MG11223344556677889900aabbccddeeff";

      const twilioPath = require.resolve("twilio");
      const originalTwilio = require(twilioPath);
      let capturedParams = null;

      require.cache[twilioPath].exports = function () {
        return {
          messages: {
            create: async (params) => {
              capturedParams = params;
              return { sid: "SM_MG_SERVICE_SID", status: "queued" };
            }
          }
        };
      };

      try {
        const { req, res } = createMockReqRes({
          body: {
            customerName: "Vikram Malhotra",
            phone: "+919876543210",
            service: "Vaccination Checkup",
            bookingDate: "2026-12-07",
            bookingTime: "09:00 AM"
          }
        });

        await sendBookingSmsHandler(req, res);

        assert.strictEqual(res.getStatusCode(), 200);
        assert.strictEqual(res.getData().ok, true);
        assert.strictEqual(
          capturedParams.messagingServiceSid,
          "MG11223344556677889900aabbccddeeff"
        );
        assert.strictEqual(capturedParams.from, undefined);
      } finally {
        require.cache[twilioPath].exports = originalTwilio;
      }
    });

    // -------------------------------------------------------------------------
    // 6. Twilio Dispatch Failure Handling
    // -------------------------------------------------------------------------
    console.log("\n[Group 6: Twilio Dispatch Error Handling]");

    await test("Returns 502 TWILIO_DISPATCH_FAILED when Twilio API throws", async () => {
      process.env.TWILIO_ACCOUNT_SID = "AC11112222333344445555666677778888";
      process.env.TWILIO_AUTH_TOKEN = "mock_auth_token_abcdef123456";
      process.env.TWILIO_PHONE_NUMBER = "+15551234567";

      const twilioPath = require.resolve("twilio");
      const originalTwilio = require(twilioPath);

      require.cache[twilioPath].exports = function () {
        return {
          messages: {
            create: async () => {
              throw new Error("Authenticate: Invalid account or token");
            }
          }
        };
      };

      try {
        const { req, res } = createMockReqRes({
          body: {
            customerName: "Rahul Sharma",
            phone: "+919876543210",
            service: "Bath",
            bookingDate: "2026-12-08",
            bookingTime: "11:00 AM"
          }
        });

        await sendBookingSmsHandler(req, res);

        assert.strictEqual(res.getStatusCode(), 502);
        assert.strictEqual(res.getData().ok, false);
        assert.strictEqual(res.getData().error, "TWILIO_DISPATCH_FAILED");
        assert(res.getData().message.includes("Authenticate: Invalid account"));
      } finally {
        require.cache[twilioPath].exports = originalTwilio;
      }
    });

  } finally {
    // Restore process.env
    for (const key of Object.keys(process.env)) {
      if (!(key in originalEnv)) {
        delete process.env[key];
      }
    }
    Object.assign(process.env, originalEnv);
  }

  console.log("\n------------------------------------------------------------------");
  console.log(`Results: ${passedTests}/${totalTests} tests passed (${failures.length} failed)`);
  console.log("------------------------------------------------------------------");

  if (failures.length > 0) {
    console.error("Test failures detected:");
    failures.forEach(f => console.error(` - ${f.name}: ${f.error.message}`));
    process.exit(1);
  } else {
    console.log("All Twilio SMS contracts VERIFIED successfully.\n");
  }
}

if (require.main === module) {
  runTwilioSmsContractSuite().catch(err => {
    console.error("Fatal test runner error:", err);
    process.exit(1);
  });
}

module.exports = { runTwilioSmsContractSuite };
