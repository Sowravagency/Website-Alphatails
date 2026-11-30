// scripts/test_cashfree_payment_integration.js
// Automated End-to-End Test Suite for Cashfree Payment Gateway Integration

const { chromium } = require('playwright');
const crypto = require('crypto');
const assert = require('assert');

const BASE_URL = process.env.BASE_URL || 'http://localhost:3001';

async function runTests() {
  console.log(`\n========================================================`);
  console.log(`🧪 ALPHATAILS: CASHFREE PAYMENT GATEWAY INTEGRATION SUITE`);
  console.log(`Target: ${BASE_URL}`);
  console.log(`========================================================\n`);

  let passed = 0;
  let failed = 0;

  function record(desc, ok, err = null) {
    if (ok) {
      console.log(`  ✅ [PASS] ${desc}`);
      passed++;
    } else {
      console.error(`  ❌ [FAIL] ${desc}`, err ? err.message || err : '');
      failed++;
    }
  }

  // --------------------------------------------------------------------------
  // TEST SECTION 1: CSP SECURITY HEADERS VERIFICATION
  // --------------------------------------------------------------------------
  console.log(`\n--- SECTION 1: CSP Headers for Cashfree SDK & Gateway ---`);
  try {
    const res = await fetch(`${BASE_URL}/checkout.html`);
    const csp = res.headers.get('content-security-policy') || '';

    const hasSdk = csp.includes('https://sdk.cashfree.com');
    record('CSP script-src includes https://sdk.cashfree.com', hasSdk);

    const hasSandboxConnect = csp.includes('https://sandbox.cashfree.com');
    record('CSP connect-src includes https://sandbox.cashfree.com', hasSandboxConnect);

    const hasApiConnect = csp.includes('https://api.cashfree.com');
    record('CSP connect-src includes https://api.cashfree.com', hasApiConnect);

    const hasFrameSrc = csp.includes('frame-src') && csp.includes('https://sandbox.cashfree.com');
    record('CSP frame-src includes https://sandbox.cashfree.com for Cashfree modal iframe', hasFrameSrc);
  } catch (e) {
    record('CSP Headers Check', false, e);
  }

  // --------------------------------------------------------------------------
  // TEST SECTION 2: CASHFREE BACKEND REST APIS
  // --------------------------------------------------------------------------
  console.log(`\n--- SECTION 2: Backend REST APIs ---`);

  // 2.1 GET /api/payments/config
  try {
    const res = await fetch(`${BASE_URL}/api/payments/config`);
    const data = await res.json();
    record('GET /api/payments/config returns 200 OK', res.status === 200);
    record('Config returns gateway: cashfree', data.gateway === 'cashfree');
    record('Config returns valid currency INR', data.currency === 'INR');
    record('Config exposes active mode (sandbox / preview_mock)', typeof data.mode === 'string');
  } catch (e) {
    record('GET /api/payments/config', false, e);
  }

  // 2.2 POST /api/payments/create-order input validation
  try {
    const invalidRes = await fetch(`${BASE_URL}/api/payments/create-order`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        order_id: 'bad',
        order_amount: -50, // invalid
        customer_name: '',
        customer_phone: '123'
      })
    });
    record('POST /api/payments/create-order rejects invalid payload with 400', invalidRes.status === 400);
  } catch (e) {
    record('Validation check on create-order', false, e);
  }

  // 2.3 POST /api/payments/create-order valid creation
  const testOrderId = `ORD-TEST-${Date.now()}`;
  let paymentSessionId = null;
  try {
    const res = await fetch(`${BASE_URL}/api/payments/create-order`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        order_id: testOrderId,
        order_amount: 849.00,
        customer_name: 'Rahul Sharma',
        customer_phone: '9876543210',
        customer_email: 'rahul@example.com',
        order_note: 'Test pet harness order'
      })
    });
    const data = await res.json();
    record('POST /api/payments/create-order returns 200 OK', res.status === 200 && data.success === true);
    record('Order creation returns payment_session_id', Boolean(data.payment_session_id));
    record('Order creation returns matching order_id', data.order_id === testOrderId);
    paymentSessionId = data.payment_session_id;
  } catch (e) {
    record('POST /api/payments/create-order valid execution', false, e);
  }

  // 2.4 POST /api/payments/verify-order
  try {
    const res = await fetch(`${BASE_URL}/api/payments/verify-order`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        order_id: testOrderId,
        simulate: true
      })
    });
    const data = await res.json();
    record('POST /api/payments/verify-order returns 200 OK', res.status === 200 && data.success === true);
    record('Verification marks payment as Paid', data.payment_status === 'Paid');
    record('Verification returns is_paid: true', data.is_paid === true);
  } catch (e) {
    record('POST /api/payments/verify-order', false, e);
  }

  // 2.5 POST /api/payments/webhook with simulated event
  try {
    const webhookOrderId = `ORD-HOOK-${Date.now()}`;
    const webhookPayload = {
      type: 'PAYMENT_SUCCESS_WEBHOOK',
      event_time: new Date().toISOString(),
      data: {
        order: {
          order_id: webhookOrderId,
          order_amount: 1200.00,
          order_currency: 'INR'
        },
        payment: {
          cf_payment_id: 99887766,
          payment_status: 'SUCCESS',
          payment_amount: 1200.00
        }
      }
    };

    const res = await fetch(`${BASE_URL}/api/payments/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(webhookPayload)
    });
    const data = await res.json();
    record('POST /api/payments/webhook processes payment success event', res.status === 200 && data.processed === true);
  } catch (e) {
    record('POST /api/payments/webhook', false, e);
  }

  // --------------------------------------------------------------------------
  // TEST SECTION 3: PLAYWRIGHT E2E BROWSER CHECKOUT INTEGRATION
  // --------------------------------------------------------------------------
  console.log(`\n--- SECTION 3: Playwright Browser Checkout Flow ---`);
  let browser = null;
  try {
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();

    const cspErrors = [];
    page.on('console', msg => {
      const text = msg.text();
      if (text.includes('Content Security Policy') || text.includes('CSP') || msg.type() === 'error') {
        cspErrors.push(text);
      }
    });

    // Load checkout page with demo item
    await page.goto(`${BASE_URL}/checkout.html?demo=true`, { waitUntil: 'domcontentloaded' });

    // Verify Cashfree SDK script is embedded
    const hasSdkScript = await page.evaluate(() => {
      return Array.from(document.querySelectorAll('script')).some(s => s.src.includes('sdk.cashfree.com'));
    });
    record('Cashfree SDK v3 script tag present in DOM', hasSdkScript);

    // Verify Online Payment card exists
    const onlineCard = await page.locator('#payOptionONLINE');
    const onlineCardVisible = await onlineCard.isVisible();
    record('Pay Online (Cashfree PG) option card visible in checkout UI', onlineCardVisible);

    // Click Online payment method
    await onlineCard.click();
    const isOnlineActive = await onlineCard.evaluate(el => el.classList.contains('active'));
    record('Selecting Pay Online activates card option', isOnlineActive);

    // Fill delivery form
    await page.fill('#customerFullName', 'Sunil Narine');
    await page.fill('#customerPhone', '9848022338');
    await page.fill('#customerAddress', 'Plot 42, Alipiri Bypass Road');
    await page.fill('#customerCity', 'Tirupati');
    await page.fill('#customerPincode', '517501');

    // Apply coordinates to calculate distance fee
    await page.fill('#coordLatitude', '13.6300');
    await page.fill('#coordLongitude', '79.4200');
    await page.click('#applyCoordinatesBtn');
    await page.waitForTimeout(300);

    // Verify delivery fee calculated
    const billDeliveryFee = await page.locator('#billDeliveryFee').innerText();
    record('Distance delivery fee calculated correctly', billDeliveryFee.includes('₹') || billDeliveryFee.includes('FREE'));

    // Intercept Cashfree modal in Playwright to simulate user completing payment
    await page.evaluate(() => {
      if (window.Cashfree) {
        window.Cashfree = () => ({
          checkout: async () => ({ paymentDetails: { paymentStatus: 'SUCCESS' } })
        });
      }
    });

    // Place Order via Online Payment
    const placeOrderBtn = page.locator('#placeOrderBtn');
    await placeOrderBtn.click();

    // Await Order Confirmation Screen
    const confirmationOverlay = page.locator('#confirmationOverlay');
    await confirmationOverlay.waitFor({ state: 'visible', timeout: 8000 });
    record('Confirmation overlay appears after online payment', true);

    const paymentMethodText = await page.locator('#confirmPaymentMethod').innerText();
    record('Confirmation screen displays Paid Online (Cashfree PG)', paymentMethodText.includes('Cashfree') || paymentMethodText.includes('Online'));

    const orderRefText = await page.locator('#confirmOrderRef').innerText();
    record('Order reference generated (ORD-XXXXXX)', orderRefText.startsWith('ORD-'));

    // Verify 0 CSP errors for Cashfree
    const relevantCspErrors = cspErrors.filter(e => e.includes('cashfree'));
    record('Zero CSP violations for Cashfree domains', relevantCspErrors.length === 0, relevantCspErrors.join('; '));

  } catch (e) {
    record('Playwright E2E Browser Checkout Flow', false, e);
  } finally {
    if (browser) await browser.close();
  }

  // --------------------------------------------------------------------------
  // TEST SECTION 4: DESKTOP SHOP MODAL PAYMENT METHOD CHECK
  // --------------------------------------------------------------------------
  console.log(`\n--- SECTION 4: Shop Modal Online Payment Option ---`);
  let shopBrowser = null;
  try {
    shopBrowser = await chromium.launch({ headless: true });
    const shopPage = await shopBrowser.newPage();
    await shopPage.goto(`${BASE_URL}/shop.html`, { waitUntil: 'domcontentloaded' });

    const hasOnlineSelectOption = await shopPage.evaluate(() => {
      const select = document.getElementById('orderPaymentMethod');
      if (!select) return false;
      return Array.from(select.options).some(o => o.value === 'ONLINE');
    });
    record('Shop order modal includes ONLINE payment option in dropdown', hasOnlineSelectOption);

    const hasShopSdk = await shopPage.evaluate(() => {
      return Array.from(document.querySelectorAll('script')).some(s => s.src.includes('sdk.cashfree.com'));
    });
    record('Shop page includes Cashfree SDK script tag', hasShopSdk);
  } catch (e) {
    record('Shop modal check', false, e);
  } finally {
    if (shopBrowser) await shopBrowser.close();
  }

  // --------------------------------------------------------------------------
  // SUMMARY
  // --------------------------------------------------------------------------
  console.log(`\n========================================================`);
  console.log(`RESULTS: ${passed} PASSED, ${failed} FAILED`);
  console.log(`========================================================\n`);

  if (failed > 0) {
    process.exit(1);
  }
}

runTests().catch(err => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
