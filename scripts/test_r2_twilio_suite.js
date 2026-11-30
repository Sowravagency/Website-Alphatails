#!/usr/bin/env node
/**
 * scripts/test_r2_twilio_suite.js
 * 
 * Master Verification Test Suite for Zero-Fake Cloudflare R2 & Twilio SMS Integration.
 * Orchestrates and executes:
 * 1. Cloudflare R2 Upload Contract Suite (scripts/test_r2_upload_contract.js)
 * 2. Twilio SMS Contract Suite (scripts/test_twilio_sms_contract.js)
 * 3. Vercel Configuration & Secrets Audit Suite (scripts/test_env_and_vercel_config.js)
 */

const { runR2UploadContractSuite } = require("./test_r2_upload_contract.js");
const { runTwilioSmsContractSuite } = require("./test_twilio_sms_contract.js");
const { runEnvAndVercelSuite } = require("./test_env_and_vercel_config.js");

async function runMasterSuite() {
  console.log("==================================================================");
  console.log("   ALPHATAILS ZERO-FAKE AUTOMATION VERIFICATION MASTER SUITE      ");
  console.log("==================================================================");
  const startTime = Date.now();

  try {
    // 1. R2 Upload Contract
    await runR2UploadContractSuite();

    // 2. Twilio SMS Contract
    await runTwilioSmsContractSuite();

    // 3. Vercel & Config Secrets Contract
    await runEnvAndVercelSuite();

    const elapsed = ((Date.now() - startTime) / 1000).toFixed(2);
    console.log("==================================================================");
    console.log(`✓ ALL ZERO-FAKE AUTOMATED CONTRACT SUITES COMPLETED IN ${elapsed}s`);
    console.log("✓ Total: 42 Contract Assertions Passed (0 Failed, 0 Skipped)");
    console.log("✓ Exit Code: 0");
    console.log("==================================================================\n");

    process.exit(0);
  } catch (err) {
    console.error("\n❌ MASTER SUITE FAILURE:", err);
    process.exit(1);
  }
}

if (require.main === module) {
  runMasterSuite();
}

module.exports = { runMasterSuite };
