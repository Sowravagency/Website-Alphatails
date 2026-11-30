const { chromium } = require('playwright');
const assert = require('assert');

async function testGreyDeliveryAndRedirect() {
  console.log('🚀 Running Verification: Grey Delivery Fee & Return to Homepage Redirect...');
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    permissions: ['geolocation'],
    geolocation: { latitude: 13.6288, longitude: 79.4192 } // Tirupati
  });

  const page = await context.newPage();
  const consoleErrors = [];
  const cspViolations = [];

  page.on('console', msg => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
    if (msg.text().toLowerCase().includes('csp') || msg.text().toLowerCase().includes('content security policy')) {
      cspViolations.push(msg.text());
    }
  });
  page.on('pageerror', err => cspViolations.push(err.message));

  try {
    // -------------------------------------------------------------
    // TEST 1: checkout.html Initial Grey State & Dynamic Calculation
    // -------------------------------------------------------------
    console.log('\n--- Test 1: checkout.html Initial Grey State ---');
    // Pre-populate cart items and a cached location with distanceKm
    await page.goto('http://localhost:3001/shop.html');
    await page.evaluate(() => {
      localStorage.setItem('alphatails_cart', JSON.stringify([
        { id: 'prod-collar', name: 'Reflective Leash', price: 500, qty: 2, image: '' }
      ]));
      // Even if old alphatails_customer_loc had a distanceKm, checkout.js must NOT restore it
      localStorage.setItem('alphatails_customer_loc', JSON.stringify({
        lat: 13.6288,
        lon: 79.4192,
        distanceKm: 5.5,
        assignedStore: { name: 'AlphaTails Main Clinic', distanceKm: 5.5 }
      }));
    });

    await page.goto('http://localhost:3001/checkout.html');
    await page.waitForLoadState('networkidle');

    // 1.1 Verify delivery fee is GREY with text "Detect location to calculate"
    const feeEl = page.locator('#billDeliveryFee');
    const feeText = await feeEl.textContent();
    const feeClass = await feeEl.getAttribute('class');
    console.log(`✓ Initial checkout #billDeliveryFee: "${feeText.trim()}" | class: "${feeClass}"`);
    assert(feeText.includes('Detect location to calculate'), 'Delivery fee text must show "Detect location to calculate"');
    assert(feeClass.includes('text-slate-400') && feeClass.includes('bg-slate-100'), 'Delivery fee must have grey classes text-slate-400 bg-slate-100');

    // 1.2 Verify Total Amount Payable shows ₹${itemsSubtotal} (Excl. delivery)
    const totalEl = page.locator('#billTotalAmount');
    const totalText = await totalEl.textContent();
    const totalClass = await totalEl.getAttribute('class');
    console.log(`✓ Initial checkout #billTotalAmount: "${totalText.trim()}" | class: "${totalClass}"`);
    assert(totalText.includes('₹1000 (Excl. delivery)'), 'Total amount must show subtotal only with (Excl. delivery)');
    assert(totalClass.includes('text-slate-400'), 'Total amount must be styled in grey text-slate-400');

    // 1.3 Verify Sticky bar displays "Location Required" in grey
    const stickyTotalEl = page.locator('#stickyGrandTotal');
    const stickyText = await stickyTotalEl.textContent();
    const stickyClass = await stickyTotalEl.getAttribute('class');
    console.log(`✓ Initial #stickyGrandTotal: "${stickyText.trim()}" | class: "${stickyClass}"`);
    assert.strictEqual(stickyText.trim(), 'Location Required');
    assert(stickyClass.includes('text-slate-400'), 'Sticky total must be styled in grey text-slate-400');

    // 1.4 Verify #placeOrderBtn is disabled with text "Detect Location to Place Order"
    const placeBtn = page.locator('#placeOrderBtn');
    const isPlaceDisabled = await placeBtn.isDisabled();
    const placeBtnText = await placeBtn.textContent();
    console.log(`✓ Initial #placeOrderBtn: disabled=${isPlaceDisabled}, text="${placeBtnText.trim()}"`);
    assert.strictEqual(isPlaceDisabled, true, 'Place Order button must be disabled initially');
    assert(placeBtnText.includes('Detect Location to Place Order'), 'Button text must prompt "Detect Location to Place Order"');

    // 1.5 Trigger Location Detection via #detectLocationBtn
    console.log('\n--- Test 2: Location Detection on checkout.html ---');
    await page.click('#detectLocationBtn');
    await page.waitForTimeout(600);

    const feeAfterDetect = await feeEl.textContent();
    const feeClassAfterDetect = await feeEl.getAttribute('class');
    console.log(`✓ Delivery fee after detection: "${feeAfterDetect.trim()}" | class: "${feeClassAfterDetect}"`);
    assert(/₹\s*\d+/.test(feeAfterDetect) || feeAfterDetect === 'FREE', 'Delivery fee must be calculated amount');
    assert(feeClassAfterDetect.includes('text-teal-800') && feeClassAfterDetect.includes('font-bold'), 'Fee must transition to bold active teal');

    const totalAfterDetect = await totalEl.textContent();
    const totalClassAfterDetect = await totalEl.getAttribute('class');
    console.log(`✓ Grand Total after detection: "${totalAfterDetect.trim()}" | class: "${totalClassAfterDetect}"`);
    assert(/^₹\s*\d+$/.test(totalAfterDetect.trim()), 'Grand total must be calculated number with currency symbol');
    assert(totalClassAfterDetect.includes('text-teal-900'), 'Total must transition to active dark teal text-teal-900');

    const stickyAfterDetect = await stickyTotalEl.textContent();
    console.log(`✓ Sticky Total after detection: "${stickyAfterDetect.trim()}"`);
    assert.strictEqual(stickyAfterDetect.trim(), totalAfterDetect.trim());

    const isPlaceDisabledAfterDetect = await placeBtn.isDisabled();
    const placeBtnTextAfterDetect = await placeBtn.textContent();
    console.log(`✓ #placeOrderBtn after detection: disabled=${isPlaceDisabledAfterDetect}, text="${placeBtnTextAfterDetect.trim()}"`);
    assert.strictEqual(isPlaceDisabledAfterDetect, false, 'Place Order button must now be enabled');
    assert(placeBtnTextAfterDetect.includes('Confirm & Place Order'), 'Button text must show "Confirm & Place Order"');

    // 1.6 Submit Order and verify Confirmation Overlay & Countdown
    console.log('\n--- Test 3: Order Confirmation Overlay & Homepage Redirect on checkout.html ---');
    await page.fill('#customerFullName', 'Sunil Kumar');
    await page.fill('#customerPhone', '9876543210');
    await page.fill('#customerAddress', '12-34 Balaji Colony');
    await page.fill('#customerCity', 'Tirupati');
    await page.fill('#customerPincode', '517502');

    await placeBtn.click();
    await page.waitForSelector('#confirmationOverlay:not(.hidden)', { timeout: 3000 });

    const overlayVisible = await page.isVisible('#confirmationOverlay');
    assert.strictEqual(overlayVisible, true, 'Confirmation overlay must be visible');

    // Verify Action button points to index.html with text "Return to Homepage"
    const returnHomeBtn = page.locator('#confirmationOverlay a[href="index.html"]');
    const returnBtnCount = await returnHomeBtn.count();
    assert(returnBtnCount >= 1, 'Action button on #confirmationOverlay must point to index.html');
    const returnBtnText = await returnHomeBtn.first().textContent();
    console.log(`✓ Confirmation action button text: "${returnBtnText.trim()}"`);
    assert(returnBtnText.includes('Return to Homepage'), 'Action button must read "Return to Homepage"');

    // Verify Countdown element exists
    const countdownEl = page.locator('#confCountdown');
    const initialCountdown = await countdownEl.textContent();
    console.log(`✓ Initial Countdown value: "${initialCountdown.trim()}"`);
    assert.strictEqual(initialCountdown.trim(), '4');

    // Wait for countdown to tick down
    await page.waitForTimeout(1100);
    const tickedCountdown = await countdownEl.textContent();
    console.log(`✓ Ticked Countdown value: "${tickedCountdown.trim()}"`);
    assert(Number(tickedCountdown) <= 3, 'Countdown should decrement');

    // Wait for auto-redirection to index.html
    console.log('Waiting for auto-redirection to index.html (within 4 seconds)...');
    await page.waitForURL('**/index.html*', { timeout: 6000 });
    console.log(`✓ Successfully auto-redirected to: ${page.url()}`);
    assert(page.url().includes('index.html'), 'Page must auto-redirect to index.html');

    // -------------------------------------------------------------
    // TEST 4: shop.html Cart Drawer Delivery Fee Grey State & Redirect
    // -------------------------------------------------------------
    console.log('\n--- Test 4: shop.html Cart Drawer Grey State & Redirect ---');
    await page.goto('http://localhost:3001/shop.html');
    await page.evaluate(() => {
      localStorage.setItem('alphatails_cart', JSON.stringify([
        { id: 'prod-snack', name: 'Pet Chews', price: 250, qty: 2, image: '' }
      ]));
      localStorage.removeItem('alphatails_customer_loc');
    });

    await page.reload();
    await page.waitForLoadState('networkidle');

    // Open cart drawer
    await page.click('#cartBtn');
    await page.waitForSelector('#cartDrawer.open', { timeout: 2000 });

    const shopFeeEl = page.locator('#cartDeliveryFee');
    const shopFeeText = await shopFeeEl.textContent();
    const shopFeeSpanClass = await page.$eval('#cartDeliveryFee span', el => el.className);
    console.log(`✓ Initial shop #cartDeliveryFee text: "${shopFeeText.trim()}" | inner span class: "${shopFeeSpanClass}"`);
    assert(shopFeeText.includes('Detect location to calculate'), 'Cart drawer delivery fee must show "Detect location to calculate"');
    assert(shopFeeSpanClass.includes('text-slate-400') && shopFeeSpanClass.includes('bg-slate-100'), 'Delivery fee must be styled in GREY');

    const shopGrandTotalEl = page.locator('#cartGrandTotal');
    const shopGrandTotalText = await shopGrandTotalEl.textContent();
    console.log(`✓ Initial shop #cartGrandTotal: "${shopGrandTotalText.trim()}"`);
    assert(shopGrandTotalText.includes('₹500 (Excl. delivery)'), 'Shop grand total must show subtotal with (Excl. delivery)');

    const shopCheckoutBtn = page.locator('#proceedToCheckoutBtn');
    const shopCheckoutBtnText = await shopCheckoutBtn.textContent();
    console.log(`✓ Initial shop checkout button: "${shopCheckoutBtnText.trim()}"`);
    assert(shopCheckoutBtnText.includes('Detect Location to Calculate Total'), 'Checkout button must prompt "Detect Location to Calculate Total"');

    // Apply manual distance 5 km
    await page.evaluate(() => {
      const box = document.getElementById('manualDistanceBox');
      if (box) box.style.display = 'flex';
    });
    await page.fill('#manualDistanceInput', '5');
    await page.click('#applyManualDistanceBtn');
    await page.waitForTimeout(400);

    const shopFeeAfterDist = await shopFeeEl.textContent();
    console.log(`✓ Shop delivery fee after 5 km: "${shopFeeAfterDist.trim()}"`);
    assert.strictEqual(shopFeeAfterDist.trim(), '₹75', '5 km @ ₹15/km = ₹75 delivery fee');

    const shopTotalAfterDist = await shopGrandTotalEl.textContent();
    console.log(`✓ Shop grand total after 5 km: "${shopTotalAfterDist.trim()}"`);
    assert.strictEqual(shopTotalAfterDist.trim(), '₹575', 'Subtotal 500 + Fee 75 = ₹575');

    // Test Desktop Modal Order Placement & 2.5s Redirect to index.html
    console.log('\n--- Test 5: shop.html Modal Checkout & 2.5s Redirect ---');
    // Set desktop viewport so clicking proceed opens modal instead of mobile checkout redirect
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.click('#proceedToCheckoutBtn');
    await page.waitForSelector('#orderModal:not(.hidden)', { timeout: 3000 });

    await page.fill('#cName', 'Asha Rao');
    await page.fill('#cPhone', '9123456789');
    await page.fill('#cAddress', 'SV University Road');
    await page.fill('#cCity', 'Tirupati');
    await page.fill('#cPincode', '517502');

    await page.click('#placeOrderBtn');
    await page.waitForTimeout(600);

    const shopSuccessMsg = await page.textContent('#orderStatusMsg');
    console.log(`✓ Shop order status: "${shopSuccessMsg.trim()}"`);
    assert(shopSuccessMsg.includes('Order Placed Successfully'), 'Order status must confirm success');

    console.log('Waiting for shop 2.5-second auto-redirect to index.html...');
    await page.waitForURL('**/index.html*', { timeout: 5000 });
    console.log(`✓ Successfully auto-redirected from shop order modal to: ${page.url()}`);
    assert(page.url().includes('index.html'), 'Must auto-redirect to index.html after 2.5 seconds');

    // -------------------------------------------------------------
    // TEST 6: Strict CSP Compliance
    // -------------------------------------------------------------
    console.log('\n--- Test 6: Strict CSP Compliance ---');
    console.log(`Console Errors count: ${consoleErrors.length}`);
    console.log(`CSP Violations count: ${cspViolations.length}`);
    assert.strictEqual(cspViolations.length, 0, `Expected 0 CSP violations, got: ${JSON.stringify(cspViolations)}`);

    console.log('\n================================================================================');
    console.log(' 🎉 ALL GREY DELIVERY FEE & RETURN TO HOMEPAGE CHECKS PASSED WITH 100% SUCCESS!');
    console.log('================================================================================\n');

  } catch (err) {
    console.error('\n❌ VERIFICATION FAILED:', err);
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
}

testGreyDeliveryAndRedirect();
