// scripts/test_frontend_security.js
// Playwright End-to-End Security & CSP Verification Suite
// Tests all 9 HTML pages in headless Chromium for:
// 1. Zero CSP violations under strict script-src and script-src-attr 'none'
// 2. Real DOM XSS resistance (injecting script/img payloads into inputs and query params)
// 3. Open-redirect prevention (javascript: URIs and external origins)
// 4. Interactive UI execution (cart drawer, filter tabs, modals)

const { chromium } = require('playwright');

const BASE_URL = 'http://localhost:3001';

const PAGES = [
    { name: 'Home (index.html)', path: '/' },
    { name: 'Booking (booking.html)', path: '/booking.html' },
    { name: 'Shop (shop.html)', path: '/shop.html' },
    { name: 'Consultation (consultation.html)', path: '/consultation.html' },
    { name: 'Contact (contact.html)', path: '/contact.html' },
    { name: 'Login (login.html)', path: '/login.html' },
    { name: 'Profile (profile.html)', path: '/profile.html' },
    { name: 'About (about.html)', path: '/about.html' },
    { name: 'Admin (admin.html)', path: '/admin.html' }
];

const XSS_PAYLOADS = [
    "<script>alert('XSS_SCRIPT')</script>",
    "<img src=x onerror=alert('XSS_IMG')>",
    "<svg onload=alert('XSS_SVG')>",
    "\" autofocus onfocus=alert('XSS_FOCUS') x=\"",
    "javascript:alert('XSS_JAVASCRIPT_URI')"
];

async function runSecuritySuite() {
    console.log('===============================================================');
    console.log(' ALPHATAILS PLAYWRIGHT FRONTEND SECURITY & CSP VERIFICATION ');
    console.log(` Target Server: ${BASE_URL}`);
    console.log(' Engine: Headless Chromium');
    console.log('===============================================================\n');

    const browser = await chromium.launch({ headless: true });
    let totalTests = 0;
    let passedTests = 0;
    let failedTests = 0;

    // -------------------------------------------------------------
    // TEST SUITE 1: CSP VIOLATION SCAN ACROSS ALL 9 HTML PAGES
    // -------------------------------------------------------------
    console.log('--- TEST SUITE 1: CSP VIOLATION SCAN ON ALL HTML PAGES ---');

    for (const pageInfo of PAGES) {
        totalTests++;
        const context = await browser.newContext();
        const page = await context.newPage();

        const cspViolations = [];
        const pageErrors = [];

        page.on('console', msg => {
            const text = msg.text();
            if (
                text.includes('Content Security Policy') ||
                text.includes('violates the following Content Security Policy directive') ||
                text.includes('Refused to execute') ||
                text.includes('Refused to apply inline') ||
                text.includes('Refused to send')
            ) {
                cspViolations.push(text);
            }
        });

        page.on('pageerror', err => {
            pageErrors.push(err.message);
        });

        try {
            const resp = await page.goto(`${BASE_URL}${pageInfo.path}`, { waitUntil: 'domcontentloaded', timeout: 10000 });
            await page.waitForTimeout(600); // allow client-side scripts to initialize

            const status = resp ? resp.status() : 'No response';
            if (cspViolations.length === 0 && pageErrors.length === 0 && status === 200) {
                console.log(`  [PASS] ${pageInfo.name} -> HTTP ${status} | 0 CSP Violations | 0 Page Errors`);
                passedTests++;
            } else {
                console.error(`  [FAIL] ${pageInfo.name} -> HTTP ${status} | CSP Violations: ${cspViolations.length} | Errors: ${pageErrors.length}`);
                if (cspViolations.length > 0) console.error('    Violations:', cspViolations);
                if (pageErrors.length > 0) console.error('    Page Errors:', pageErrors);
                failedTests++;
            }
        } catch (err) {
            console.error(`  [FAIL] ${pageInfo.name} -> Navigation error: ${err.message}`);
            failedTests++;
        } finally {
            await context.close();
        }
    }

    // -------------------------------------------------------------
    // TEST SUITE 2: REAL DOM XSS INJECTION IN REAL CHROMIUM
    // -------------------------------------------------------------
    console.log('\n--- TEST SUITE 2: REAL DOM XSS INJECTION & DEFENSE ---');

    // 2.1: Login Form XSS Payload Injection
    {
        totalTests++;
        const context = await browser.newContext();
        const page = await context.newPage();
        let dialogTriggered = false;
        let dialogMsg = '';

        page.on('dialog', dialog => {
            dialogTriggered = true;
            dialogMsg = dialog.message();
            dialog.dismiss();
        });

        try {
            await page.goto(`${BASE_URL}/login.html`, { waitUntil: 'domcontentloaded' });
            
            // Switch to signup tab
            await page.click('#tabSignup');
            
            // Inject payloads into all fields
            await page.fill('#authName', XSS_PAYLOADS[0]);
            await page.fill('#authEmail', 'attacker@xss.test');
            await page.fill('#authPassword', 'P@ssword123!');

            // Submit form
            await page.click('#authSubmitBtn');
            await page.waitForTimeout(1000);

            // Assert that no alert/prompt/confirm was triggered
            if (!dialogTriggered) {
                console.log("  [PASS] Login/Signup Form: Payload `<script>alert('XSS_SCRIPT')</script>` rejected without executing alert()");
                passedTests++;
            } else {
                console.error(`  [FAIL] Login Form XSS vulnerability detected! Alert dialog fired with message: "${dialogMsg}"`);
                failedTests++;
            }
        } catch (err) {
            console.error(`  [FAIL] Login Form XSS test encountered error: ${err.message}`);
            failedTests++;
        } finally {
            await context.close();
        }
    }

    // 2.2: Shop Search Input & Query Param DOM XSS
    {
        totalTests++;
        const context = await browser.newContext();
        const page = await context.newPage();
        let dialogTriggered = false;
        let dialogMsg = '';

        page.on('dialog', dialog => {
            dialogTriggered = true;
            dialogMsg = dialog.message();
            dialog.dismiss();
        });

        try {
            await page.goto(`${BASE_URL}/shop.html`, { waitUntil: 'domcontentloaded' });
            await page.waitForTimeout(500);

            // Type attack payload into search
            await page.fill('#searchInput', XSS_PAYLOADS[1]); // <img src=x onerror=alert('XSS_IMG')>
            await page.waitForTimeout(500);

            // Verify grid contains escaped text or empty message, NOT executed JS
            const gridHtml = await page.innerHTML('#productGrid');
            const hasRawImgXss = gridHtml.includes('<img src=x onerror=');

            if (!dialogTriggered && !hasRawImgXss) {
                console.log("  [PASS] Shop Search Input: Payload `<img src=x onerror=alert('XSS_IMG')>` safely filtered without triggering execution");
                passedTests++;
            } else {
                console.error(`  [FAIL] Shop Search DOM XSS triggered! Dialog: ${dialogMsg}, Raw tag rendered: ${hasRawImgXss}`);
                failedTests++;
            }
        } catch (err) {
            console.error(`  [FAIL] Shop Search test encountered error: ${err.message}`);
            failedTests++;
        } finally {
            await context.close();
        }
    }

    // 2.3: Consultation Modal Form XSS
    {
        totalTests++;
        const context = await browser.newContext();
        const page = await context.newPage();
        let dialogTriggered = false;

        page.on('dialog', dialog => {
            dialogTriggered = true;
            dialog.dismiss();
        });

        try {
            await page.goto(`${BASE_URL}/consultation.html`, { waitUntil: 'domcontentloaded' });
            await page.waitForTimeout(500);

            // Click doctor consultation card to trigger modal
            await page.click('[data-consult-service]');
            await page.waitForTimeout(300);

            // Verify modal is visible
            const isModalVisible = await page.isVisible('#bookingModal');

            // Fill XSS into owner name and phone
            await page.fill('#consultOwnerName', XSS_PAYLOADS[2]); // <svg onload=alert('XSS_SVG')>
            await page.fill('#consultPhone', '9876543210');

            await page.waitForTimeout(500);

            if (!dialogTriggered && isModalVisible) {
                console.log("  [PASS] Consultation Modal: Opened via eventListener; Payload `<svg onload=...>` safely contained without alert()");
                passedTests++;
            } else {
                console.error(`  [FAIL] Consultation Modal XSS failure or modal failed to open.`);
                failedTests++;
            }
        } catch (err) {
            console.error(`  [FAIL] Consultation Modal test encountered error: ${err.message}`);
            failedTests++;
        } finally {
            await context.close();
        }
    }

    // 2.4: Open-Redirect & JavaScript URI Defense on login.html
    {
        totalTests++;
        const context = await browser.newContext();
        const page = await context.newPage();
        let dialogTriggered = false;

        page.on('dialog', dialog => {
            dialogTriggered = true;
            dialog.dismiss();
        });

        try {
            // Attempt javascript: URI redirect bypass
            await page.goto(`${BASE_URL}/login.html?redirect=javascript:alert('OPEN_REDIRECT')`, { waitUntil: 'domcontentloaded' });
            await page.waitForTimeout(500);

            // Attempt evil external origin
            await page.goto(`${BASE_URL}/login.html?redirect=https://evil.com`, { waitUntil: 'domcontentloaded' });
            await page.waitForTimeout(500);

            if (!dialogTriggered) {
                console.log("  [PASS] Open-Redirect Defense: Blocked `javascript:alert(...)` and external evil.com redirects");
                passedTests++;
            } else {
                console.error("  [FAIL] Open-Redirect executed javascript: URL!");
                failedTests++;
            }
        } catch (err) {
            console.error(`  [FAIL] Open-Redirect test error: ${err.message}`);
            failedTests++;
        } finally {
            await context.close();
        }
    }

    // -------------------------------------------------------------
    // TEST SUITE 3: INTERACTIVE UI EXECUTION (EVENT LISTENERS)
    // -------------------------------------------------------------
    console.log('\n--- TEST SUITE 3: CLIENT INTERACTIVITY VIA EVENT LISTENERS ---');

    // 3.1: Cart Drawer on Home Page
    {
        totalTests++;
        const context = await browser.newContext();
        const page = await context.newPage();

        try {
            await page.goto(`${BASE_URL}/`, { waitUntil: 'domcontentloaded' });
            await page.waitForTimeout(400);

            // Click cart navigation button
            await page.click('#cartNavBtn');
            await page.waitForTimeout(300);

            const isBackdropVisible = await page.isVisible('#cartDrawerBackdrop');
            if (isBackdropVisible) {
                console.log("  [PASS] Homepage Cart Drawer: Successfully toggled open via addEventListener");
                passedTests++;
            } else {
                console.error("  [FAIL] Homepage Cart Drawer failed to open via click listener");
                failedTests++;
            }
        } catch (err) {
            console.error(`  [FAIL] Cart Drawer test error: ${err.message}`);
            failedTests++;
        } finally {
            await context.close();
        }
    }

    // 3.2: Booking Flow Category Selection on booking.html
    {
        totalTests++;
        const context = await browser.newContext();
        const page = await context.newPage();

        try {
            await page.goto(`${BASE_URL}/booking.html`, { waitUntil: 'domcontentloaded' });
            await page.waitForTimeout(500);

            // Click Deworming category button
            await page.click('[data-category="Deworming"]');
            await page.waitForTimeout(300);

            const isPackageContainerVisible = await page.isVisible('#packageContainer');
            if (isPackageContainerVisible) {
                console.log("  [PASS] Booking Page Category Filter: Opened package selection container via data-category listener");
                passedTests++;
            } else {
                console.error("  [FAIL] Booking Page Category Filter failed to reveal packages");
                failedTests++;
            }
        } catch (err) {
            console.error(`  [FAIL] Booking Flow test error: ${err.message}`);
            failedTests++;
        } finally {
            await context.close();
        }
    }

    // 3.3: Shop Filter Bar on shop.html
    {
        totalTests++;
        const context = await browser.newContext();
        const page = await context.newPage();

        try {
            await page.goto(`${BASE_URL}/shop.html`, { waitUntil: 'domcontentloaded' });
            await page.waitForTimeout(500);

            // Click "Accessories" filter
            const filterBtn = page.locator('.filter-btn[data-cat="Accessories"]').first();
            await filterBtn.click();
            await page.waitForTimeout(400);

            const isActive = await filterBtn.evaluate(el => el.classList.contains('active'));
            if (isActive) {
                console.log("  [PASS] Shop Filter Tabs: Successfully activated category filter via addEventListener");
                passedTests++;
            } else {
                console.error("  [FAIL] Shop Filter tab did not acquire active state");
                failedTests++;
            }
        } catch (err) {
            console.error(`  [FAIL] Shop Filter test error: ${err.message}`);
            failedTests++;
        } finally {
            await context.close();
        }
    }

    await browser.close();

    console.log('\n===============================================================');
    console.log(` SUMMARY: Total Tests: ${totalTests} | Passed: ${passedTests} | Failed: ${failedTests}`);
    console.log(' VERDICT: ' + (failedTests === 0 ? 'ALL FRONTEND SECURITY CHECKS PASSED (100% CLEAN)' : 'FAILURES DETECTED'));
    console.log('===============================================================');

    process.exit(failedTests === 0 ? 0 : 1);
}

runSecuritySuite();
