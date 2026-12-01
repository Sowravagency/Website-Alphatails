#!/usr/bin/env node
/**
 * scripts/test_r2_upload_contract.js
 *
 * Automated Verification Contract Test Suite for Cloudflare Pages Function:
 * functions/api/upload-image.js (onRequestPost, detectMagicBytes, verifyAdminAuth)
 */

const assert = require("assert");
const path = require("path");
const { pathToFileURL } = require("url");

const MODULE_URL = pathToFileURL(
  path.resolve(__dirname, "../functions/api/upload-image.js")
).href;

// Canonical Magic-Byte Buffers
const VALID_PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  ...new Array(48).fill(0x55)
]);

const VALID_JPEG_BYTES = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46,
  ...new Array(48).fill(0x77)
]);

const VALID_WEBP_BYTES = new Uint8Array([
  ...Buffer.from("RIFF", "ascii"),
  0x40, 0x00, 0x00, 0x00,
  ...Buffer.from("WEBP", "ascii"),
  ...Buffer.from("VP8 ", "ascii"),
  ...new Array(40).fill(0x88)
]);

const VALID_AVIF_BYTES = new Uint8Array([
  0x00, 0x00, 0x00, 0x20,
  ...Buffer.from("ftypavif", "ascii"),
  ...new Array(40).fill(0x99)
]);

const CORRUPTED_PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x00, 0x00,
  ...new Array(32).fill(0x11)
]);

const MALICIOUS_PHP_BYTES = new Uint8Array(
  Buffer.from("<?php system($_GET['cmd']); ?>", "utf8")
);

const MALICIOUS_SVG_BYTES = new Uint8Array(
  Buffer.from("<svg onload=alert(1)><circle r=10/></svg>", "utf8")
);

function createMockR2Bucket() {
  const puts = [];
  const deletes = [];
  return {
    puts,
    deletes,
    async put(key, value, options) {
      puts.push({ key, value, options });
    },
    async delete(key) {
      deletes.push({ key });
    }
  };
}

function makeMultipartRequest({
  headers = {},
  fileBytes = null,
  fileName = "image.png",
  fileType = "image/png",
  fields = {}
} = {}) {
  const form = new FormData();
  if (fileBytes !== null) {
    const blob = new Blob([fileBytes], { type: fileType });
    form.set("file", blob, fileName);
  }
  for (const [k, v] of Object.entries(fields)) {
    if (v !== undefined && v !== null) {
      form.set(k, String(v));
    }
  }
  return new Request("https://alphatails.in/api/upload-image", {
    method: "POST",
    headers,
    body: form
  });
}

async function runR2UploadContractSuite() {
  console.log("\n==================================================================");
  console.log("   AUTOMATED VERIFICATION: CLOUDFLARE R2 UPLOAD CONTRACT SUITE    ");
  console.log("==================================================================");

  const { onRequestPost, detectMagicBytes, verifyAdminAuth } = await import(MODULE_URL);

  let totalTests = 0;
  let passedTests = 0;
  const failures = [];

  async function test(name, fn) {
    totalTests++;
    try {
      await fn();
      passedTests++;
      console.log(`  ✓ ${name}`);
    } catch (err) {
      failures.push({ name, error: err });
      console.error(`  ✗ ${name}`);
      console.error(`    ${err.message}`);
    }
  }

  const originalFetch = globalThis.fetch;

  try {
    // -------------------------------------------------------------------------
    // 1. Admin Authentication & Authorization
    // -------------------------------------------------------------------------
    console.log("\n[Group 1: Admin Authentication & Authorization]");

    await test("Rejects unauthenticated request (missing header) with 401", async () => {
      const r2 = createMockR2Bucket();
      const req = makeMultipartRequest({ fileBytes: VALID_PNG_BYTES });
      const res = await onRequestPost({
        request: req,
        env: { R2_BUCKET: r2, R2_PUBLIC_BASE_URL: "https://media.alphatails.in", ADMIN_API_KEY: "secret_admin" }
      });
      assert.strictEqual(res.status, 401);
      const data = await res.json();
      assert.strictEqual(data.ok, false);
      assert.strictEqual(data.error, "UNAUTHORIZED_ADMIN_REQUIRED");
      assert.strictEqual(data.reason, "MISSING_AUTHORIZATION_HEADER");
      assert.strictEqual(r2.puts.length, 0);
    });

    await test("Rejects invalid Bearer token when Supabase auth fails with 401", async () => {
      globalThis.fetch = async () => new Response(JSON.stringify({ error: "invalid" }), { status: 401 });
      const r2 = createMockR2Bucket();
      const req = makeMultipartRequest({
        headers: { Authorization: "Bearer bad_jwt_token" },
        fileBytes: VALID_PNG_BYTES
      });
      const res = await onRequestPost({
        request: req,
        env: {
          R2_BUCKET: r2,
          R2_PUBLIC_BASE_URL: "https://media.alphatails.in",
          SUPABASE_URL: "https://mock.supabase.co",
          SUPABASE_ANON_KEY: "mock_anon"
        }
      });
      assert.strictEqual(res.status, 401);
      const data = await res.json();
      assert.strictEqual(data.ok, false);
      assert.strictEqual(data.error, "UNAUTHORIZED_ADMIN_REQUIRED");
      assert.strictEqual(data.reason, "INVALID_SUPABASE_TOKEN");
    });

    await test("Rejects authenticated non-admin Supabase user with 403 FORBIDDEN_NOT_ADMIN", async () => {
      globalThis.fetch = async (url) => {
        if (String(url).includes("/auth/v1/user")) {
          return new Response(
            JSON.stringify({ id: "cust-123", app_metadata: { role: "customer" } }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify([{ role: "customer" }]), { status: 200 });
      };

      const r2 = createMockR2Bucket();
      const req = makeMultipartRequest({
        headers: { Authorization: "Bearer customer_jwt" },
        fileBytes: VALID_PNG_BYTES
      });
      const res = await onRequestPost({
        request: req,
        env: {
          R2_BUCKET: r2,
          R2_PUBLIC_BASE_URL: "https://media.alphatails.in",
          SUPABASE_URL: "https://mock.supabase.co",
          SUPABASE_SERVICE_ROLE_KEY: "mock_service_key"
        }
      });
      assert.strictEqual(res.status, 403);
      const data = await res.json();
      assert.strictEqual(data.ok, false);
      assert.strictEqual(data.error, "UNAUTHORIZED_ADMIN_REQUIRED");
      assert.strictEqual(data.reason, "FORBIDDEN_NOT_ADMIN");
      assert.strictEqual(r2.puts.length, 0);
    });

    await test("Accepts valid ADMIN_API_KEY via x-admin-key header", async () => {
      const req = new Request("https://alphatails.in/api/upload-image", {
        method: "POST",
        headers: { "x-admin-key": "test_admin_key_123" }
      });
      const auth = await verifyAdminAuth(req, { ADMIN_API_KEY: "test_admin_key_123" });
      assert.strictEqual(auth.authorized, true);
      assert.strictEqual(auth.user.role, "admin");
    });

    await test("Accepts Supabase admin user via /auth/v1/user metadata", async () => {
      globalThis.fetch = async () =>
        new Response(
          JSON.stringify({ id: "admin-1", app_metadata: { role: "admin" } }),
          { status: 200 }
        );
      const req = new Request("https://alphatails.in/api/upload-image", {
        method: "POST",
        headers: { Authorization: "Bearer valid_admin_jwt" }
      });
      const auth = await verifyAdminAuth(req, {
        SUPABASE_URL: "https://mock.supabase.co",
        SUPABASE_ANON_KEY: "mock_anon"
      });
      assert.strictEqual(auth.authorized, true);
    });

    // -------------------------------------------------------------------------
    // 2. R2 Binding Configuration Gate
    // -------------------------------------------------------------------------
    console.log("\n[Group 2: Cloudflare R2 Binding Configuration]");

    await test("Returns 503 R2_NOT_CONFIGURED when R2_BUCKET binding is missing", async () => {
      const req = makeMultipartRequest({
        headers: { Authorization: "Bearer test_admin_key" },
        fileBytes: VALID_PNG_BYTES
      });
      const res = await onRequestPost({
        request: req,
        env: { ADMIN_API_KEY: "test_admin_key", R2_PUBLIC_BASE_URL: "https://media.alphatails.in" }
      });
      assert.strictEqual(res.status, 503);
      const data = await res.json();
      assert.strictEqual(data.ok, false);
      assert.strictEqual(data.error, "R2_NOT_CONFIGURED");
    });

    await test("Returns 503 R2_NOT_CONFIGURED when R2_PUBLIC_BASE_URL is missing or placeholder", async () => {
      const r2 = createMockR2Bucket();
      const req = makeMultipartRequest({
        headers: { Authorization: "Bearer test_admin_key" },
        fileBytes: VALID_PNG_BYTES
      });
      const res = await onRequestPost({
        request: req,
        env: {
          ADMIN_API_KEY: "test_admin_key",
          R2_BUCKET: r2,
          R2_PUBLIC_BASE_URL: "https://your_r2_domain"
        }
      });
      assert.strictEqual(res.status, 503);
      const data = await res.json();
      assert.strictEqual(data.error, "R2_NOT_CONFIGURED");
    });

    // -------------------------------------------------------------------------
    // 3. MIME Type, Magic Bytes & Size Validation
    // -------------------------------------------------------------------------
    console.log("\n[Group 3: MIME Types, Magic Bytes & Size Limits]");

    await test("Rejects empty payload with 400 EMPTY_PAYLOAD", async () => {
      const r2 = createMockR2Bucket();
      const req = makeMultipartRequest({
        headers: { Authorization: "Bearer test_admin_key" },
        fileBytes: null
      });
      const res = await onRequestPost({
        request: req,
        env: {
          ADMIN_API_KEY: "test_admin_key",
          R2_BUCKET: r2,
          R2_PUBLIC_BASE_URL: "https://media.alphatails.in"
        }
      });
      assert.strictEqual(res.status, 400);
      const data = await res.json();
      assert.strictEqual(data.error, "EMPTY_PAYLOAD");
    });

    await test("Rejects non-image MIME type (image/svg+xml) with 400 INVALID_MIME_TYPE", async () => {
      const r2 = createMockR2Bucket();
      const req = makeMultipartRequest({
        headers: { Authorization: "Bearer test_admin_key" },
        fileBytes: MALICIOUS_SVG_BYTES,
        fileName: "xss.svg",
        fileType: "image/svg+xml"
      });
      const res = await onRequestPost({
        request: req,
        env: {
          ADMIN_API_KEY: "test_admin_key",
          R2_BUCKET: r2,
          R2_PUBLIC_BASE_URL: "https://media.alphatails.in"
        }
      });
      assert.strictEqual(res.status, 400);
      const data = await res.json();
      assert.strictEqual(data.error, "INVALID_MIME_TYPE");
    });

    await test("Rejects PHP script masquerading as image/png with 400 INVALID_FILE_SIGNATURE", async () => {
      const r2 = createMockR2Bucket();
      const req = makeMultipartRequest({
        headers: { Authorization: "Bearer test_admin_key" },
        fileBytes: MALICIOUS_PHP_BYTES,
        fileName: "shell.png",
        fileType: "image/png"
      });
      const res = await onRequestPost({
        request: req,
        env: {
          ADMIN_API_KEY: "test_admin_key",
          R2_BUCKET: r2,
          R2_PUBLIC_BASE_URL: "https://media.alphatails.in"
        }
      });
      assert.strictEqual(res.status, 400);
      const data = await res.json();
      assert.strictEqual(data.error, "INVALID_FILE_SIGNATURE");
    });

    await test("Rejects corrupted PNG magic bytes with 400 INVALID_FILE_SIGNATURE", async () => {
      const r2 = createMockR2Bucket();
      const req = makeMultipartRequest({
        headers: { Authorization: "Bearer test_admin_key" },
        fileBytes: CORRUPTED_PNG_BYTES,
        fileName: "corrupt.png",
        fileType: "image/png"
      });
      const res = await onRequestPost({
        request: req,
        env: {
          ADMIN_API_KEY: "test_admin_key",
          R2_BUCKET: r2,
          R2_PUBLIC_BASE_URL: "https://media.alphatails.in"
        }
      });
      assert.strictEqual(res.status, 400);
      const data = await res.json();
      assert.strictEqual(data.error, "INVALID_FILE_SIGNATURE");
    });

    await test("Detects PNG, JPEG, WEBP, and AVIF magic bytes via detectMagicBytes", async () => {
      assert.deepStrictEqual(detectMagicBytes(VALID_PNG_BYTES), { format: "png", mime: "image/png" });
      assert.deepStrictEqual(detectMagicBytes(VALID_JPEG_BYTES), { format: "jpg", mime: "image/jpeg" });
      assert.deepStrictEqual(detectMagicBytes(VALID_WEBP_BYTES), { format: "webp", mime: "image/webp" });
      assert.deepStrictEqual(detectMagicBytes(VALID_AVIF_BYTES), { format: "avif", mime: "image/avif" });
    });

    await test("Rejects oversized file (>5MB) with 413 FILE_TOO_LARGE", async () => {
      const r2 = createMockR2Bucket();
      const oversized = new Uint8Array(5 * 1024 * 1024 + 128);
      oversized.set(VALID_PNG_BYTES, 0);

      const req = makeMultipartRequest({
        headers: { Authorization: "Bearer test_admin_key" },
        fileBytes: oversized,
        fileName: "huge.png",
        fileType: "image/png"
      });
      const res = await onRequestPost({
        request: req,
        env: {
          ADMIN_API_KEY: "test_admin_key",
          R2_BUCKET: r2,
          R2_PUBLIC_BASE_URL: "https://media.alphatails.in"
        }
      });
      assert.strictEqual(res.status, 413);
      const data = await res.json();
      assert.strictEqual(data.ok, false);
      assert.strictEqual(data.error, "FILE_TOO_LARGE");
      assert.strictEqual(r2.puts.length, 0);
    });

    // -------------------------------------------------------------------------
    // 4. Native R2 Put & Path Traversal Sanitization
    // -------------------------------------------------------------------------
    console.log("\n[Group 4: Native env.R2_BUCKET.put & Path Sanitization]");

    await test("Calls env.R2_BUCKET.put with sanitized collision-proof key and httpMetadata.contentType", async () => {
      const r2 = createMockR2Bucket();
      const req = makeMultipartRequest({
        headers: { Authorization: "Bearer test_admin_key" },
        fileBytes: VALID_PNG_BYTES,
        fileName: "../../evil.png",
        fileType: "image/png",
        fields: { folder: "../../products/../../" }
      });

      const res = await onRequestPost({
        request: req,
        env: {
          ADMIN_API_KEY: "test_admin_key",
          R2_BUCKET: r2,
          R2_PUBLIC_BASE_URL: "https://media.alphatails.in/"
        }
      });

      assert.strictEqual(res.status, 200);
      const data = await res.json();
      assert.strictEqual(data.ok, true);
      assert.strictEqual(data.verifiedMime, "image/png");
      assert(!data.key.includes(".."), "Key must never contain path traversal '..'");
      assert(data.key.startsWith("products/"), `Expected sanitized folder prefix, got ${data.key}`);
      assert(data.key.endsWith(".png"));
      assert.strictEqual(data.publicUrl, `https://media.alphatails.in/${data.key}`);

      assert.strictEqual(r2.puts.length, 1);
      const putCall = r2.puts[0];
      assert.strictEqual(putCall.key, data.key);
      assert(putCall.value instanceof ArrayBuffer, "R2 put body must be ArrayBuffer");
      assert.strictEqual(putCall.value.byteLength, VALID_PNG_BYTES.byteLength);
      assert.deepStrictEqual(putCall.options, {
        httpMetadata: { contentType: "image/png" }
      });
    });

    // -------------------------------------------------------------------------
    // 5. Supabase PATCH Sync & R2 Orphan Rollback
    // -------------------------------------------------------------------------
    console.log("\n[Group 5: Supabase Sync & env.R2_BUCKET.delete Rollback]");

    await test("Calls env.R2_BUCKET.delete(key) when Supabase PATCH update fails", async () => {
      globalThis.fetch = async (url, init) => {
        assert.strictEqual(init.method, "PATCH");
        assert(String(url).includes("/rest/v1/products?id=eq.prod-42"));
        return new Response("Database constraint violation", { status: 500 });
      };

      const r2 = createMockR2Bucket();
      const req = makeMultipartRequest({
        headers: { Authorization: "Bearer test_admin_key" },
        fileBytes: VALID_JPEG_BYTES,
        fileName: "product.jpg",
        fileType: "image/jpeg",
        fields: {
          folder: "products",
          table: "products",
          recordId: "prod-42",
          column: "image_url"
        }
      });

      const res = await onRequestPost({
        request: req,
        env: {
          ADMIN_API_KEY: "test_admin_key",
          R2_BUCKET: r2,
          R2_PUBLIC_BASE_URL: "https://media.alphatails.in",
          SUPABASE_URL: "https://mock.supabase.co",
          SUPABASE_SERVICE_ROLE_KEY: "mock_service_role_key"
        }
      });

      assert.strictEqual(res.status, 500);
      const data = await res.json();
      assert.strictEqual(data.ok, false);
      assert.strictEqual(data.error, "SUPABASE_SYNC_FAILED");
      assert(data.message.includes("rolled back"));

      assert.strictEqual(r2.puts.length, 1);
      assert.strictEqual(r2.deletes.length, 1);
      assert.strictEqual(
        r2.deletes[0].key,
        r2.puts[0].key,
        "DeleteObject rollback must target exact key uploaded to R2"
      );
    });

    await test("Rejects SQL injection in target table/column and calls env.R2_BUCKET.delete(key)", async () => {
      const r2 = createMockR2Bucket();
      const req = makeMultipartRequest({
        headers: { Authorization: "Bearer test_admin_key" },
        fileBytes: VALID_WEBP_BYTES,
        fileName: "pic.webp",
        fileType: "image/webp",
        fields: {
          table: "products; DROP TABLE users;--",
          recordId: "1"
        }
      });

      const res = await onRequestPost({
        request: req,
        env: {
          ADMIN_API_KEY: "test_admin_key",
          R2_BUCKET: r2,
          R2_PUBLIC_BASE_URL: "https://media.alphatails.in"
        }
      });

      assert.strictEqual(res.status, 400);
      const data = await res.json();
      assert.strictEqual(data.error, "INVALID_ENTITY_IDENTIFIER");
      assert.strictEqual(r2.puts.length, 1);
      assert.strictEqual(r2.deletes.length, 1);
      assert.strictEqual(r2.deletes[0].key, r2.puts[0].key);
    });
  } finally {
    globalThis.fetch = originalFetch;
  }

  console.log("\n------------------------------------------------------------------");
  console.log(`Results: ${passedTests}/${totalTests} tests passed (${failures.length} failed)`);
  console.log("------------------------------------------------------------------");

  if (failures.length > 0) {
    failures.forEach((f) => console.error(` - ${f.name}: ${f.error.message}`));
    process.exit(1);
  }
  console.log("All Cloudflare R2 Pages Function contracts VERIFIED successfully.\n");
}

if (require.main === module) {
  runR2UploadContractSuite().catch((err) => {
    console.error("Fatal test runner error:", err);
    process.exit(1);
  });
}

module.exports = { runR2UploadContractSuite };
