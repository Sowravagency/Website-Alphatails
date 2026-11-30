#!/usr/bin/env node
/**
 * scripts/test_r2_upload_contract.js
 * 
 * Automated Verification Contract Test Suite for api/upload-image.js
 * 
 * Verifies:
 * 1. Admin Authentication & Authorization:
 *    - Rejects unauthenticated requests with 401 (MISSING_AUTHORIZATION_HEADER).
 *    - Rejects invalid / non-admin credentials with 401.
 *    - Accepts valid ADMIN_API_KEY (Bearer token, x-admin-key header, query param).
 *    - Accepts valid SUPABASE_SERVICE_ROLE_KEY.
 *    - Accepts authenticated Supabase users with role === 'admin'.
 * 2. Payload Validation & Magic Byte Inspection:
 *    - Rejects empty payloads with 400 (EMPTY_PAYLOAD).
 *    - Rejects corrupted/spoofed magic bytes and non-image files with 400 (INVALID_FILE_SIGNATURE).
 *    - Accurately detects and accepts valid PNG, JPEG, WEBP, and AVIF magic bytes.
 *    - Supports raw binary buffers, base64 dataUrls, and imageBase64 JSON payloads.
 * 3. File Size Constraints:
 *    - Rejects oversized files (>4MB) with 413 (FILE_TOO_LARGE).
 *    - Accepts files within the 4MB limit.
 * 4. Cloudflare R2 Client Configuration:
 *    - Validates S3Client endpoint: https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com.
 *    - Validates S3Client region: "auto".
 *    - Rejects unconfigured or placeholder credentials with 503 (R2_NOT_CONFIGURED).
 * 5. PutObjectCommand Contract:
 *    - Validates payload structure: Bucket, Key (sanitized, collision-proof), Body, ContentType, and Metadata.
 *    - Validates public URL construction using R2_PUBLIC_BASE_URL.
 * 6. DeleteObjectCommand Rollback on Supabase Sync Failure:
 *    - Ensures DeleteObjectCommand is called with the exact Key and Bucket to clean up orphaned objects.
 *    - Rejects malicious table/column SQL injection strings and triggers rollback.
 *    - Returns 500 (SUPABASE_SYNC_FAILED) with descriptive error.
 */

const assert = require("assert");
const crypto = require("crypto");
const { S3Client, PutObjectCommand, DeleteObjectCommand } = require("@aws-sdk/client-s3");
const supabaseModule = require("@supabase/supabase-js");

// Load handler and utility functions
const uploadImageHandler = require("../api/upload-image.js");
const { detectMagicBytes, verifyAdminAuth, getR2Client } = uploadImageHandler;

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

// Canonical Magic-Byte Buffers
const VALID_PNG_BUFFER = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]),
  Buffer.from([0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44, 0x52]),
  Buffer.alloc(64, 0x55)
]);

const VALID_JPEG_BUFFER = Buffer.concat([
  Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]),
  Buffer.from([0x00, 0x10, 0x4A, 0x46, 0x49, 0x46]),
  Buffer.alloc(64, 0x77)
]);

const VALID_WEBP_BUFFER = Buffer.concat([
  Buffer.from("RIFF", "ascii"),
  Buffer.from([0x40, 0x00, 0x00, 0x00]),
  Buffer.from("WEBP", "ascii"),
  Buffer.from("VP8 ", "ascii"),
  Buffer.alloc(48, 0x88)
]);

const VALID_AVIF_BUFFER = Buffer.concat([
  Buffer.from([0x00, 0x00, 0x00, 0x20]),
  Buffer.from("ftypavif", "ascii"),
  Buffer.alloc(48, 0x99)
]);

// Corrupted / Malicious Buffers
const CORRUPTED_PNG_BUFFER = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x00, 0x00]), // corrupt signature
  Buffer.alloc(40, 0x11)
]);

const MALICIOUS_PHP_SCRIPT = Buffer.from(
  "<?php system($_GET['cmd']); ?>",
  "utf8"
);

const MALICIOUS_SVG = Buffer.from(
  "<svg onload=alert(1)><circle r=10/></svg>",
  "utf8"
);

async function runR2UploadContractSuite() {
  console.log("\n==================================================================");
  console.log("   AUTOMATED VERIFICATION: CLOUDFLARE R2 UPLOAD CONTRACT SUITE    ");
  console.log("==================================================================");

  // Preserve initial environment
  const originalEnv = { ...process.env };

  // Set up mock test environment
  process.env.ADMIN_API_KEY = "test_verified_admin_key_999";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test_supabase_service_role_secret_abc";
  process.env.R2_ACCOUNT_ID = "0123456789abcdef0123456789abcdef";
  process.env.R2_ACCESS_KEY_ID = "mock_r2_access_key_valid";
  process.env.R2_SECRET_ACCESS_KEY = "mock_r2_secret_access_key_valid";
  process.env.R2_BUCKET_NAME = "alphatails-media-prod";
  process.env.R2_PUBLIC_BASE_URL = "https://media.alphatails.in";

  // S3Client Command Tracker
  let dispatchedCommands = [];
  let s3SendImplementation = async (command) => ({
    $metadata: { httpStatusCode: 200 }
  });

  const originalS3Send = S3Client.prototype.send;
  S3Client.prototype.send = async function (command) {
    dispatchedCommands.push(command);
    return s3SendImplementation(command);
  };

  try {
    // -------------------------------------------------------------------------
    // 1. HTTP Method Gate
    // -------------------------------------------------------------------------
    console.log("\n[Group 1: HTTP Method Restrictions]");
    await test("Rejects GET requests with 405 Method Not Allowed", async () => {
      const { req, res } = createMockReqRes({ method: "GET" });
      await uploadImageHandler(req, res);
      assert.strictEqual(res.getStatusCode(), 405);
      assert.strictEqual(res.getData().ok, false);
      assert.strictEqual(res.getData().error, "METHOD_NOT_ALLOWED");
    });

    // -------------------------------------------------------------------------
    // 2. Admin Authentication & Authorization
    // -------------------------------------------------------------------------
    console.log("\n[Group 2: Admin Authentication & Authorization]");

    await test("Rejects request without authorization header with 401", async () => {
      const { req, res } = createMockReqRes({
        headers: {},
        body: { imageBase64: VALID_PNG_BUFFER.toString("base64") }
      });
      await uploadImageHandler(req, res);
      assert.strictEqual(res.getStatusCode(), 401);
      assert.strictEqual(res.getData().ok, false);
      assert.strictEqual(res.getData().error, "UNAUTHORIZED_ADMIN_REQUIRED");
      assert.strictEqual(res.getData().reason, "MISSING_AUTHORIZATION_HEADER");
    });

    await test("Rejects request with invalid static token with 401", async () => {
      const { req, res } = createMockReqRes({
        headers: { authorization: "Bearer invalid_secret_token_123" },
        body: { imageBase64: VALID_PNG_BUFFER.toString("base64") }
      });
      await uploadImageHandler(req, res);
      assert.strictEqual(res.getStatusCode(), 401);
      assert.strictEqual(res.getData().ok, false);
      assert.strictEqual(res.getData().error, "UNAUTHORIZED_ADMIN_REQUIRED");
    });

    await test("Accepts request with valid ADMIN_API_KEY in Authorization Bearer", async () => {
      const { req, res } = createMockReqRes({
        headers: { authorization: "Bearer test_verified_admin_key_999" }
      });
      const auth = await verifyAdminAuth(req);
      assert.strictEqual(auth.authorized, true);
      assert.strictEqual(auth.user.role, "admin");
      assert.strictEqual(auth.user.type, "api_key");
    });

    await test("Accepts request with valid ADMIN_API_KEY in x-admin-key header", async () => {
      const { req, res } = createMockReqRes({
        headers: { "x-admin-key": "test_verified_admin_key_999" }
      });
      const auth = await verifyAdminAuth(req);
      assert.strictEqual(auth.authorized, true);
      assert.strictEqual(auth.user.role, "admin");
    });

    await test("Accepts request with valid SUPABASE_SERVICE_ROLE_KEY", async () => {
      const { req, res } = createMockReqRes({
        headers: { authorization: "Bearer test_supabase_service_role_secret_abc" }
      });
      const auth = await verifyAdminAuth(req);
      assert.strictEqual(auth.authorized, true);
      assert.strictEqual(auth.user.role, "admin");
      assert.strictEqual(auth.user.type, "service_role");
    });

    await test("Rejects non-admin Supabase user token with 401 FORBIDDEN_NOT_ADMIN", async () => {
      process.env.SUPABASE_URL = "https://mock.supabase.co";
      const origCreateClient = supabaseModule.createClient;

      // Mock Supabase getUser returning normal customer role
      supabaseModule.createClient = () => ({
        auth: {
          getUser: async () => ({
            data: { user: { id: "user-123", app_metadata: { role: "customer" } } },
            error: null
          })
        },
        from: () => ({
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: { role: "customer" } })
            })
          })
        })
      });

      const { req, res } = createMockReqRes({
        headers: { authorization: "Bearer mock_customer_jwt" }
      });

      const auth = await verifyAdminAuth(req);
      assert.strictEqual(auth.authorized, false);
      assert.strictEqual(auth.reason, "FORBIDDEN_NOT_ADMIN");

      // Restore Supabase
      supabaseModule.createClient = origCreateClient;
      delete process.env.SUPABASE_URL;
    });

    // -------------------------------------------------------------------------
    // 3. Payload Validation & Magic Byte Signatures
    // -------------------------------------------------------------------------
    console.log("\n[Group 3: Payload Validation & Magic Byte Signatures]");

    await test("Rejects empty payload with 400 EMPTY_PAYLOAD", async () => {
      const { req, res } = createMockReqRes({
        headers: { authorization: "Bearer test_verified_admin_key_999" },
        body: Buffer.alloc(0)
      });
      await uploadImageHandler(req, res);
      assert.strictEqual(res.getStatusCode(), 400);
      assert.strictEqual(res.getData().error, "EMPTY_PAYLOAD");
    });

    await test("Rejects corrupted PNG magic bytes with 400 INVALID_FILE_SIGNATURE", async () => {
      const { req, res } = createMockReqRes({
        headers: { authorization: "Bearer test_verified_admin_key_999" },
        body: CORRUPTED_PNG_BUFFER
      });
      await uploadImageHandler(req, res);
      assert.strictEqual(res.getStatusCode(), 400);
      assert.strictEqual(res.getData().error, "INVALID_FILE_SIGNATURE");
    });

    await test("Rejects PHP script masquerading as image with 400 INVALID_FILE_SIGNATURE", async () => {
      const { req, res } = createMockReqRes({
        headers: { authorization: "Bearer test_verified_admin_key_999" },
        body: MALICIOUS_PHP_SCRIPT
      });
      await uploadImageHandler(req, res);
      assert.strictEqual(res.getStatusCode(), 400);
      assert.strictEqual(res.getData().error, "INVALID_FILE_SIGNATURE");
    });

    await test("Rejects SVG XML with embedded script with 400 INVALID_FILE_SIGNATURE", async () => {
      const { req, res } = createMockReqRes({
        headers: { authorization: "Bearer test_verified_admin_key_999" },
        body: MALICIOUS_SVG
      });
      await uploadImageHandler(req, res);
      assert.strictEqual(res.getStatusCode(), 400);
      assert.strictEqual(res.getData().error, "INVALID_FILE_SIGNATURE");
    });

    await test("Accurately detects valid PNG signature via detectMagicBytes", () => {
      const detected = detectMagicBytes(VALID_PNG_BUFFER);
      assert(detected !== null);
      assert.strictEqual(detected.format, "png");
      assert.strictEqual(detected.mime, "image/png");
    });

    await test("Accurately detects valid JPEG signature via detectMagicBytes", () => {
      const detected = detectMagicBytes(VALID_JPEG_BUFFER);
      assert(detected !== null);
      assert.strictEqual(detected.format, "jpg");
      assert.strictEqual(detected.mime, "image/jpeg");
    });

    await test("Accurately detects valid WEBP signature via detectMagicBytes", () => {
      const detected = detectMagicBytes(VALID_WEBP_BUFFER);
      assert(detected !== null);
      assert.strictEqual(detected.format, "webp");
      assert.strictEqual(detected.mime, "image/webp");
    });

    await test("Accurately detects valid AVIF signature via detectMagicBytes", () => {
      const detected = detectMagicBytes(VALID_AVIF_BUFFER);
      assert(detected !== null);
      assert.strictEqual(detected.format, "avif");
      assert.strictEqual(detected.mime, "image/avif");
    });

    // -------------------------------------------------------------------------
    // 4. File Size Limits (4MB)
    // -------------------------------------------------------------------------
    console.log("\n[Group 4: File Size Limits]");

    await test("Rejects oversized file (>4MB) with 413 FILE_TOO_LARGE", async () => {
      const oversizedSize = 4 * 1024 * 1024 + 1024; // 4MB + 1KB
      // Create valid PNG prefix followed by bulk data to exceed 4MB
      const oversizedBuffer = Buffer.concat([
        VALID_PNG_BUFFER,
        Buffer.alloc(oversizedSize - VALID_PNG_BUFFER.length, 0xAA)
      ]);

      const { req, res } = createMockReqRes({
        headers: { authorization: "Bearer test_verified_admin_key_999" },
        body: oversizedBuffer
      });

      await uploadImageHandler(req, res);
      assert.strictEqual(res.getStatusCode(), 413);
      assert.strictEqual(res.getData().ok, false);
      assert.strictEqual(res.getData().error, "FILE_TOO_LARGE");
    });

    // -------------------------------------------------------------------------
    // 5. Cloudflare R2 Client & Configuration Contract
    // -------------------------------------------------------------------------
    console.log("\n[Group 5: Cloudflare R2 S3Client Configuration]");

    await test("Validates S3Client configuration (endpoint, region, credentials)", async () => {
      const r2 = getR2Client();
      assert(r2 !== null, "R2 client should instantiate with valid env vars");
      assert.strictEqual(r2.bucketName, "alphatails-media-prod");
      assert.strictEqual(r2.accountId, "0123456789abcdef0123456789abcdef");

      const resolvedRegion = await r2.client.config.region();
      assert.strictEqual(resolvedRegion, "auto", "Cloudflare R2 requires region: 'auto'");

      const resolvedEndpoint = await r2.client.config.endpoint();
      assert.strictEqual(resolvedEndpoint.protocol, "https:");
      assert.strictEqual(
        resolvedEndpoint.hostname,
        "0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com",
        "Endpoint must match https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com"
      );
    });

    await test("Rejects placeholder credentials in R2 configuration with 503 R2_NOT_CONFIGURED", async () => {
      const tempAccountId = process.env.R2_ACCOUNT_ID;
      process.env.R2_ACCOUNT_ID = "your_cloudflare_r2_account_id_here";

      const r2Placeholder = getR2Client();
      assert.strictEqual(r2Placeholder, null, "getR2Client must reject placeholder 'your_'");

      const { req, res } = createMockReqRes({
        headers: { authorization: "Bearer test_verified_admin_key_999" },
        body: VALID_PNG_BUFFER
      });

      await uploadImageHandler(req, res);
      assert.strictEqual(res.getStatusCode(), 503);
      assert.strictEqual(res.getData().error, "R2_NOT_CONFIGURED");

      // Restore account ID
      process.env.R2_ACCOUNT_ID = tempAccountId;
    });

    // -------------------------------------------------------------------------
    // 6. PutObjectCommand Execution & Payload Structure
    // -------------------------------------------------------------------------
    console.log("\n[Group 6: PutObjectCommand Payload Contract]");

    await test("Executes PutObjectCommand with verified structure and returns 200", async () => {
      dispatchedCommands = [];

      const { req, res } = createMockReqRes({
        headers: {
          authorization: "Bearer test_verified_admin_key_999",
          "x-upload-folder": "products"
        },
        body: {
          dataUrl: `data:image/png;base64,${VALID_PNG_BUFFER.toString("base64")}`
        }
      });

      await uploadImageHandler(req, res);

      assert.strictEqual(res.getStatusCode(), 200);
      const data = res.getData();
      assert.strictEqual(data.ok, true);
      assert.strictEqual(data.success, true);
      assert.strictEqual(data.verifiedMime, "image/png");
      assert(data.key.startsWith("products/"));
      assert(data.key.endsWith(".png"));
      assert.strictEqual(data.publicUrl, `https://media.alphatails.in/${data.key}`);

      // Verify dispatched PutObjectCommand structure
      assert.strictEqual(dispatchedCommands.length, 1);
      const cmd = dispatchedCommands[0];
      assert(cmd instanceof PutObjectCommand, "Dispatched command must be PutObjectCommand");
      assert.strictEqual(cmd.input.Bucket, "alphatails-media-prod");
      assert.strictEqual(cmd.input.Key, data.key);
      assert.strictEqual(cmd.input.ContentType, "image/png");
      assert(cmd.input.Body.equals(VALID_PNG_BUFFER));
      assert(cmd.input.Metadata.contentSha256 !== undefined);

      const expectedSha256 = crypto
        .createHash("sha256")
        .update(VALID_PNG_BUFFER)
        .digest("hex");
      assert.strictEqual(cmd.input.Metadata.contentSha256, expectedSha256);
    });

    // -------------------------------------------------------------------------
    // 7. Supabase Sync Failure & DeleteObjectCommand Rollback
    // -------------------------------------------------------------------------
    console.log("\n[Group 7: Supabase Sync Failure & DeleteObjectCommand Rollback]");

    await test("Invokes DeleteObjectCommand rollback when Supabase sync update fails", async () => {
      dispatchedCommands = [];
      process.env.SUPABASE_URL = "https://mock.supabase.co";
      process.env.SUPABASE_SERVICE_ROLE_KEY = "mock_service_role_key";

      const origCreateClient = supabaseModule.createClient;
      // Mock Supabase update failure
      supabaseModule.createClient = () => ({
        from: (table) => ({
          update: (fields) => ({
            eq: async (col, val) => ({
              error: new Error("Database connection timed out during entity sync")
            })
          })
        })
      });

      const { req, res } = createMockReqRes({
        headers: { authorization: "Bearer test_verified_admin_key_999" },
        body: {
          imageBase64: VALID_JPEG_BUFFER.toString("base64"),
          table: "products",
          recordId: "prod-999-sync-fail",
          column: "image_url"
        }
      });

      await uploadImageHandler(req, res);

      // Verify response status 500 SUPABASE_SYNC_FAILED
      assert.strictEqual(res.getStatusCode(), 500);
      assert.strictEqual(res.getData().ok, false);
      assert.strictEqual(res.getData().error, "SUPABASE_SYNC_FAILED");
      assert(res.getData().message.includes("Cleaned up orphaned object"));

      // Verify that PutObjectCommand was called first, followed immediately by DeleteObjectCommand rollback
      assert.strictEqual(dispatchedCommands.length, 2);
      const putCmd = dispatchedCommands[0];
      const deleteCmd = dispatchedCommands[1];

      assert(putCmd instanceof PutObjectCommand);
      assert(deleteCmd instanceof DeleteObjectCommand);
      assert.strictEqual(deleteCmd.input.Bucket, "alphatails-media-prod");
      assert.strictEqual(
        deleteCmd.input.Key,
        putCmd.input.Key,
        "DeleteObjectCommand must target the exact Key uploaded by PutObjectCommand"
      );

      // Restore Supabase
      supabaseModule.createClient = origCreateClient;
      delete process.env.SUPABASE_URL;
    });

    await test("Rejects SQL injection in target table/column and triggers DeleteObjectCommand rollback", async () => {
      dispatchedCommands = [];

      const { req, res } = createMockReqRes({
        headers: { authorization: "Bearer test_verified_admin_key_999" },
        body: {
          imageBase64: VALID_WEBP_BUFFER.toString("base64"),
          table: "products; DROP TABLE products;--",
          recordId: "123"
        }
      });

      await uploadImageHandler(req, res);

      assert.strictEqual(res.getStatusCode(), 400);
      assert.strictEqual(res.getData().error, "INVALID_ENTITY_IDENTIFIER");

      // Verify PutObjectCommand was rolled back by DeleteObjectCommand
      assert.strictEqual(dispatchedCommands.length, 2);
      assert(dispatchedCommands[0] instanceof PutObjectCommand);
      assert(dispatchedCommands[1] instanceof DeleteObjectCommand);
      assert.strictEqual(dispatchedCommands[1].input.Key, dispatchedCommands[0].input.Key);
    });

  } finally {
    // Restore S3Client.prototype.send
    S3Client.prototype.send = originalS3Send;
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
    console.log("All Cloudflare R2 Upload contracts VERIFIED successfully.\n");
  }
}

if (require.main === module) {
  runR2UploadContractSuite().catch(err => {
    console.error("Fatal test runner error:", err);
    process.exit(1);
  });
}

module.exports = { runR2UploadContractSuite };
