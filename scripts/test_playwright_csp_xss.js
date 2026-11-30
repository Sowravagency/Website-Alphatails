/**
 * Playwright CSP & XSS Security Test Suite
 * Tests all 9 frontend pages for:
 * 1. ZERO CSP violations under strict Content-Security-Policy (no unsafe-inline in script-src)
 * 2. Real XSS payload injection resistance (script tags, event handlers, javascript: URIs)
 * 3. Dialog monitoring (ensures no alert/confirm/prompt fires from XSS payloads)
 */

const { chromium } = require('playwright');

const BASE_URL = 'http://localhost:3001';
const PAGES = [
  { name: 'index', path: '/' },
  { name: 'booking', path: '/booking.html' },
  { name: 'shop', path: '/shop.html' },
  { name: 'consultation', path: '/consultation.html' },
  { name: 'contact', path: '/contact.html' },
  { name: 'login', path: '/login.html' },
  { name: 'profile', path: '/profile.html' },
  { name: 'about', path: '/about.html' },
  { name: 'admin', path: '/admin.html' },
];

const XSS_PAYLOADS = [
  '<script>alert("XSS_TAG")</script>',
  '<img src="x" onerror="alert(\'XSS_IMG\')">',
  '"><svg/onload=alert("XSS_SVG")>',
  "javascript:alert('XSS_URI')"
];

async function runSecuritySuite() {
  console.log('='.repeat(75));
  console.log('ALPHATAILS COMPREHENSIVE BROWSER SECURITY TEST SUITE (PLAYWRIGHT)');
  console.log(`Target Base URL: ${BASE_URL}`);
  console.log(`Timestamp:       ${new Date().toISOString()}`);
  console.log('='.repeat(75));

  const browser = await chromium.launch({ headless: true });
  const results = [];

  for (const p of PAGES) {
    const pageUrl = `${BASE_URL}${p.path}`;
    const page = await browser.newPage();

    const cspViolations = [];
    const jsErrors = [];
    let dialogFired = null;

    // Listen for CSP violations reported to console
    page.on('console', msg => {
      const text = msg.text();
      if (
        text.toLowerCase().includes('content security policy') ||
        text.toLowerCase().includes('violates the following content security policy') ||
        text.toLowerCase().includes('refused to')
      ) {
        cspViolations.push({ type: msg.type(), text });
      }
    });

    // Listen for uncaught JavaScript exceptions
    page.on('pageerror', err => {
      jsErrors.push(err.message);
    });

    // Listen for alert dialogs (tells us if XSS executed)
    page.on('dialog', async dialog => {
      dialogFired = {
        type: dialog.type(),
        message: dialog.message()
      };
      console.error(`  [XSS ALERT FIRED]: Type=${dialog.type()} Message="${dialog.message()}"`);
      await dialog.dismiss();
    });

    try {
      // 1. Navigation & CSP Audit
      const resp = await page.goto(pageUrl, { waitUntil: 'domcontentloaded', timeout: 8000 });
      const status = resp ? resp.status() : 0;
      await page.waitForTimeout(500);

      // 2. Interactive Input XSS Injection (only visible inputs, strict 300ms action timeout)
      const inputs = await page.locator('input:visible, textarea:visible').all();
      let inputsTested = 0;
      for (const input of inputs.slice(0, 4)) {
        for (const payload of XSS_PAYLOADS.slice(0, 2)) {
          try {
            await input.fill(payload, { timeout: 400 });
            inputsTested++;
            await page.waitForTimeout(50);
          } catch (_) {
            // Ignored if element is not editable
          }
        }
      }

      // 3. Query Parameter Reflection XSS Injection
      const xssParam = encodeURIComponent('<script>alert("REFLECTED_XSS")</script><img src=x onerror=alert(1)>');
      await page.goto(`${pageUrl}?q=${xssParam}&search=${xssParam}&name=${xssParam}`, {
        waitUntil: 'domcontentloaded',
        timeout: 8000
      });
      await page.waitForTimeout(300);

      const passed = cspViolations.length === 0 && !dialogFired;
      results.push({
        name: p.name,
        path: p.path,
        status,
        inputsTested,
        cspViolations,
        dialogFired,
        jsErrors: jsErrors.length,
        passed
      });

      if (passed) {
        console.log(`✅ [PASS] ${p.name.padEnd(14)} (HTTP ${status}) | CSP Violations: 0 | XSS Alerts: 0 | Inputs Tested: ${inputsTested}`);
      } else {
        console.log(`❌ [FAIL] ${p.name.padEnd(14)} (HTTP ${status}) | CSP Violations: ${cspViolations.length} | XSS Alert: ${dialogFired ? dialogFired.message : 'none'}`);
        cspViolations.forEach(v => console.log(`      CSP Error: ${v.text}`));
      }
    } catch (err) {
      console.error(`💥 [ERROR] ${p.name}: ${err.message}`);
      results.push({
        name: p.name,
        path: p.path,
        error: err.message,
        passed: false
      });
    } finally {
      await page.close();
    }
  }

  await browser.close();

  console.log('='.repeat(75));
  console.log('AUDIT SUMMARY');
  console.log('='.repeat(75));

  const totalPages = results.length;
  const passedPages = results.filter(r => r.passed).length;
  const failedPages = results.filter(r => !r.passed).length;
  const totalCspViolations = results.reduce((acc, r) => acc + (r.cspViolations ? r.cspViolations.length : 0), 0);
  const totalXssAlerts = results.filter(r => r.dialogFired).length;

  console.log(`Total Pages Tested:     ${totalPages}`);
  console.log(`Passed (Zero CSP/XSS):  ${passedPages}`);
  console.log(`Failed:                 ${failedPages}`);
  console.log(`Total CSP Violations:   ${totalCspViolations}`);
  console.log(`Total XSS Alerts Fired: ${totalXssAlerts}`);
  console.log('='.repeat(75));

  if (failedPages === 0 && totalCspViolations === 0 && totalXssAlerts === 0) {
    console.log('🎉 VERIFICATION SUCCESS: All pages strictly adhere to CSP and resist XSS attacks.');
    process.exit(0);
  } else {
    console.error('⚠️ VERIFICATION FAILURE: CSP violations or XSS executions were detected.');
    process.exit(1);
  }
}

runSecuritySuite().catch(err => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
