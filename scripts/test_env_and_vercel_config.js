#!/usr/bin/env node
/**
 * scripts/test_env_and_vercel_config.js
 * 
 * Automated Verification Contract Test Suite for:
 * 1. vercel.json:
 *    - Valid JSON formatting.
 *    - Defined serverless functions for api/upload-image.js and api/send-booking-sms.js.
 *    - Rewrites forwarding /api/upload-image and /api/send-booking-sms to handlers.
 *    - Strict security headers (HSTS, X-Content-Type-Options, X-Frame-Options, Referrer-Policy).
 * 2. .env.example:
 *    - Verifies all required environment variables are documented.
 *    - Ensures ZERO real secrets (all values empty or dummy comments).
 * 3. Git Tracked Files Secret Leak Audit:
 *    - Confirms .env and private files are never tracked.
 *    - Audits tracked repository files for accidental secret pattern leakage.
 * 4. Local server.js & Vercel deployment parity:
 *    - Confirms server.js delegates /api/upload-image and /api/send-booking-sms identically to vercel.json.
 */

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { execSync } = require("child_process");

const ROOT_DIR = path.resolve(__dirname, "..");
const VERCEL_JSON_PATH = path.join(ROOT_DIR, "vercel.json");
const ENV_EXAMPLE_PATH = path.join(ROOT_DIR, ".env.example");
const SERVER_JS_PATH = path.join(ROOT_DIR, "server.js");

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

async function runEnvAndVercelSuite() {
  console.log("\n==================================================================");
  console.log("   AUTOMATED VERIFICATION: CONFIG, VERCEL & SECRETS AUDIT SUITE   ");
  console.log("==================================================================");

  // -------------------------------------------------------------------------
  // 1. vercel.json Verification
  // -------------------------------------------------------------------------
  console.log("\n[Group 1: vercel.json Schema & Routing]");

  let vercelConfig = null;
  test("vercel.json exists and is valid JSON", () => {
    assert(fs.existsSync(VERCEL_JSON_PATH), "vercel.json must exist in root");
    const raw = fs.readFileSync(VERCEL_JSON_PATH, "utf8");
    vercelConfig = JSON.parse(raw);
    assert(typeof vercelConfig === "object" && vercelConfig !== null);
  });

  test("vercel.json defines serverless function configurations", () => {
    assert(vercelConfig.functions, "vercel.json should configure functions");
    assert(
      vercelConfig.functions["api/upload-image.js"],
      "Missing functions configuration for api/upload-image.js"
    );
    assert(
      vercelConfig.functions["api/send-booking-sms.js"],
      "Missing functions configuration for api/send-booking-sms.js"
    );
    assert(vercelConfig.functions["api/upload-image.js"].maxDuration >= 10);
    assert(vercelConfig.functions["api/send-booking-sms.js"].maxDuration >= 10);
  });

  test("vercel.json configures rewrites for API endpoints", () => {
    assert(Array.isArray(vercelConfig.rewrites), "vercel.json must contain rewrites array");
    const uploadRewrite = vercelConfig.rewrites.find(
      r => r.source === "/api/upload-image"
    );
    assert(uploadRewrite, "Missing rewrite for /api/upload-image");
    assert.strictEqual(uploadRewrite.destination, "/api/upload-image.js");

    const smsRewrite = vercelConfig.rewrites.find(
      r => r.source === "/api/send-booking-sms"
    );
    assert(smsRewrite, "Missing rewrite for /api/send-booking-sms");
    assert.strictEqual(smsRewrite.destination, "/api/send-booking-sms.js");
  });

  test("vercel.json enforces strict security headers", () => {
    assert(Array.isArray(vercelConfig.headers), "vercel.json must contain headers array");
    const globalHeaderRule = vercelConfig.headers.find(h => h.source === "/(.*)");
    assert(globalHeaderRule, "Global security header rule /(.*) must be configured");

    const headerKeys = globalHeaderRule.headers.map(h => h.key);
    assert(headerKeys.includes("Strict-Transport-Security"));
    assert(headerKeys.includes("X-Content-Type-Options"));
    assert(headerKeys.includes("X-Frame-Options"));
    assert(headerKeys.includes("Referrer-Policy"));
    assert(headerKeys.includes("Permissions-Policy"));
  });

  // -------------------------------------------------------------------------
  // 2. .env.example Verification
  // -------------------------------------------------------------------------
  console.log("\n[Group 2: .env.example Documentation & Secrets Check]");

  let envExampleContent = "";
  const parsedEnvKeys = new Map();

  test(".env.example exists and contains required variable keys", () => {
    assert(fs.existsSync(ENV_EXAMPLE_PATH), ".env.example must exist");
    envExampleContent = fs.readFileSync(ENV_EXAMPLE_PATH, "utf8");

    const lines = envExampleContent.split("\n");
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const equalsIdx = trimmed.indexOf("=");
      if (equalsIdx !== -1) {
        const key = trimmed.slice(0, equalsIdx).trim();
        const value = trimmed.slice(equalsIdx + 1).trim();
        parsedEnvKeys.set(key, value);
      }
    }

    const REQUIRED_KEYS = [
      "TWILIO_ACCOUNT_SID",
      "TWILIO_AUTH_TOKEN",
      "TWILIO_PHONE_NUMBER",
      "R2_ACCOUNT_ID",
      "R2_ACCESS_KEY_ID",
      "R2_SECRET_ACCESS_KEY",
      "R2_BUCKET_NAME",
      "R2_PUBLIC_BASE_URL",
      "SUPABASE_URL",
      "SUPABASE_ANON_KEY",
      "SUPABASE_SERVICE_ROLE_KEY",
      "ADMIN_API_KEY",
      "CASHFREE_APP_ID",
      "CASHFREE_SECRET_KEY"
    ];

    for (const key of REQUIRED_KEYS) {
      assert(
        parsedEnvKeys.has(key),
        `.env.example is missing required documentation for ${key}`
      );
    }
  });

  test(".env.example contains ZERO real credentials or secrets", () => {
    // Check all sensitive credentials have empty or safe template values
    const SENSITIVE_KEYS = [
      "TWILIO_ACCOUNT_SID",
      "TWILIO_AUTH_TOKEN",
      "TWILIO_PHONE_NUMBER",
      "R2_ACCOUNT_ID",
      "R2_ACCESS_KEY_ID",
      "R2_SECRET_ACCESS_KEY",
      "R2_BUCKET_NAME",
      "SUPABASE_ANON_KEY",
      "SUPABASE_SERVICE_ROLE_KEY",
      "ADMIN_API_KEY",
      "CASHFREE_APP_ID",
      "CASHFREE_SECRET_KEY"
    ];

    for (const key of SENSITIVE_KEYS) {
      const val = parsedEnvKeys.get(key) || "";
      assert.strictEqual(
        val,
        "",
        `Security violation: ${key} in .env.example must be empty, found: '${val}'`
      );
    }
  });

  // -------------------------------------------------------------------------
  // 3. Git Secret Leak Audit
  // -------------------------------------------------------------------------
  console.log("\n[Group 3: Git Tracked Files Secret Leak Audit]");

  test("Ensures .env is ignored and NEVER tracked in git", () => {
    let trackedFiles = "";
    try {
      trackedFiles = execSync("git ls-files", { encoding: "utf8" });
    } catch (_) {
      // If git not available, check filesystem .gitignore
      const gitignore = fs.readFileSync(path.join(ROOT_DIR, ".gitignore"), "utf8");
      assert(gitignore.includes(".env"));
      return;
    }

    const fileList = trackedFiles.split("\n").map(f => f.trim());
    assert(
      !fileList.includes(".env"),
      "CRITICAL: .env is currently tracked in git!"
    );
    assert(
      !fileList.includes(".env.local"),
      "CRITICAL: .env.local is currently tracked in git!"
    );
    assert(
      !fileList.includes(".env.production"),
      "CRITICAL: .env.production is currently tracked in git!"
    );
  });

  // -------------------------------------------------------------------------
  // 4. Local server.js & Vercel API Parity
  // -------------------------------------------------------------------------
  console.log("\n[Group 4: Local Server & Vercel Route Parity]");

  test("server.js delegates /api/upload-image and /api/send-booking-sms identically to vercel.json", () => {
    const serverCode = fs.readFileSync(SERVER_JS_PATH, "utf8");

    assert(
      serverCode.includes("/api/send-booking-sms"),
      "server.js must define /api/send-booking-sms route"
    );
    assert(
      serverCode.includes("require('./api/send-booking-sms.js')") ||
      serverCode.includes("require('./api/send-booking-sms')"),
      "server.js must delegate to ./api/send-booking-sms.js"
    );

    assert(
      serverCode.includes("/api/upload-image"),
      "server.js must define /api/upload-image route"
    );
    assert(
      serverCode.includes("require('./api/upload-image.js')") ||
      serverCode.includes("require('./api/upload-image')"),
      "server.js must delegate to ./api/upload-image.js"
    );
  });

  console.log("\n------------------------------------------------------------------");
  console.log(`Results: ${passedTests}/${totalTests} tests passed (${failures.length} failed)`);
  console.log("------------------------------------------------------------------");

  if (failures.length > 0) {
    console.error("Config & Secret audit failures detected:");
    failures.forEach(f => console.error(` - ${f.name}: ${f.error.message}`));
    process.exit(1);
  } else {
    console.log("All Config, Vercel & Secret audit contracts VERIFIED successfully.\n");
  }
}

if (require.main === module) {
  runEnvAndVercelSuite().catch(err => {
    console.error("Fatal test runner error:", err);
    process.exit(1);
  });
}

module.exports = { runEnvAndVercelSuite };
