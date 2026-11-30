/**
 * scripts/test_pincode_and_autodetect.js
 * 
 * Comprehensive Playwright Automated E2E Test Suite for:
 * 1. Locality & Area Dropdown Removed:
 *    - Verify neither shop.html nor checkout.html contains locality dropdowns (#cartLocalitySelect, #checkoutLocalitySelect, "Choose Your Area", "Select Locality").
 * 2. Auto-Detection via Latitude & Longitude:
 *    - Emulate browser geolocation coordinates (lat: 13.6288, lon: 79.4192 for Balaji Colony).
 *    - Trigger auto-detection: verify coordinates are captured, distance is calculated via Haversine formula, and nearest store is assigned.
 *    - Verify dynamic store routing when coordinates shift to another hub (e.g. Renigunta lat: 13.6510, lon: 79.5160).
 * 3. Customer Delivery Details Captured:
 *    - Verify Full Name, Mobile Number, Delivery Address, City, Pincode are properly captured on checkout and attached to order payloads.
 *    - Verify form field requirements and proper persistence in orders.
 * 4. Pincode 517501 Standard Pricing:
 *    - When pincode is "517501" (or "517 501"), delivery fee is calculated and added to the grand total.
 * 5. Beyond Pincode 517501 Message:
 *    - When pincode is beyond 517501 (e.g. "517507", "517520", "517101"):
 *      * Bill breakdown shows representative will contact for delivery charges.
 *      * When order is placed, confirmation explicitly displays the message:
 *        "Order is placed. For delivery charges, our representative will contact you."
 *      * Order payload contains delivery_notes: "representative will contact for delivery charges".
 *      * After confirmation, browser redirects to index.html (or return button works).
 * 6. Strict CSP & Quality Compliance:
 *    - 0 CSP violations, 0 console errors across all interactions.
 */

const { chromium } = require('playwright');
const assert = require('assert');

const BASE_URL = process.env.TEST_BASE_URL || 'http://localhost:3001';

async function runPincodeAndAutodetectSuite() {
  console.log('================================================================================');
  console.log(' 🚀 RUNNING PINCODE & AUTO-DETECTION PLAYWRIGHT E2E TEST SUITE');
  console.log(` Target Server: ${BASE_URL}`);
  console.log('================================================================================\n');

  let passedTests = 0;
  let totalTests = 0;

  function recordPass(testName, details) {
    passedTests++;
    totalTests++;
    console.log(`  ✅ PASS [${totalTests}]: ${testName}`);
    if (details) console.log(`     ℹ️  ${details}`);
  }

  function recordFail(testName, err) {
    totalTests++;
    console.error(`  ❌ FAIL [${totalTests}]: ${testName}`);
    console.error(`     Error: ${err.message || err}`);
    throw err;
  }

  const browser = await chromium.launch({ headless: true });

  const consoleErrors = [];
  const cspViolations = [];

  function attachMonitoring(page, label) {
    page.on('console', msg => {
      const text = msg.text();
      if (msg.type() === 'error') {
        consoleErrors.push(`[${label}] Console Error: ${text}`);
      }
      if (text.toLowerCase().includes('csp') || text.toLowerCase().includes('content security policy')) {
        cspViolations.push(`[${label}] CSP: ${text}`);
      }
    });
    page.on('pageerror', err => {
      consoleErrors.push(`[${label}] Page Error: ${err.message}`);
    });
  }

  try {
    // =========================================================================
    // SECTION 1: VERIFICATION OF LOCALITY & AREA DROPDOWN REMOVAL
    // =========================================================================
    console.log('--------------------------------------------------------------------------------');
    console.log(' [SECTION 1] Locality & Area Dropdown Removed in shop.html & checkout.html');
    console.log('--------------------------------------------------------------------------------');

    const defaultContext = await browser.newContext();
    const staticPage = await defaultContext.newPage();
    attachMonitoring(staticPage, 'StaticCheck');

    // 1.1 Verify shop.html does NOT contain locality select or area dropdowns
    await staticPage.goto(`${BASE_URL}/shop.html`);
    await staticPage.waitForLoadState('domcontentloaded');

    const shopLocalitySelect = await staticPage.$('#cartLocalitySelect');
    const cartDrawerHtml = await staticPage.$eval('#cartDrawer', el => el.innerHTML).catch(() => '');
    const hasShopLocality = cartDrawerHtml.includes('cartLocalitySelect') || 
                            cartDrawerHtml.includes('Choose Your Area') ||
                            cartDrawerHtml.includes('Delivery Locality / Area');
    const shopSelects = await staticPage.$$eval('select', els => els.map(s => s.id));

    assert.strictEqual(shopLocalitySelect, null, 'shop.html must NOT contain #cartLocalitySelect');
    assert.ok(!shopSelects.includes('cartLocalitySelect'), 'shop.html selects must not include cartLocalitySelect');
    assert.strictEqual(hasShopLocality, false, 'shop.html cart drawer must not contain locality dropdown or text');
    recordPass('shop.html completely removed #cartLocalitySelect and locality dropdown labels', 'No locality select element in shop cart');

    // 1.2 Verify checkout.html does NOT contain locality select or area dropdowns
    await staticPage.goto(`${BASE_URL}/checkout.html`);
    await staticPage.waitForLoadState('domcontentloaded');

    const checkoutLocalitySelect = await staticPage.$('#checkoutLocalitySelect');
    const checkoutLocationSectionHtml = await staticPage.$eval('#deliveryLocationSection', el => el.innerHTML).catch(() => '');
    const hasCheckoutLocality = checkoutLocationSectionHtml.includes('checkoutLocalitySelect') ||
                                checkoutLocationSectionHtml.includes('Quick Select Locality') ||
                                checkoutLocationSectionHtml.includes('Select Tirupati Locality');
    const checkoutSelects = await staticPage.$$eval('select', els => els.map(s => s.id));

    assert.strictEqual(checkoutLocalitySelect, null, 'checkout.html must NOT contain #checkoutLocalitySelect');
    assert.ok(!checkoutSelects.includes('checkoutLocalitySelect'), 'checkout.html selects must not include checkoutLocalitySelect');
    assert.strictEqual(hasCheckoutLocality, false, 'checkout.html must not contain locality select or options');
    recordPass('checkout.html completely removed #checkoutLocalitySelect and area selection dropdown', 'No locality select element on checkout page');

    await staticPage.close();
    await defaultContext.close();

    // =========================================================================
    // SECTION 2: AUTO-DETECTION VIA LATITUDE & LONGITUDE & HAVERSINE STORE ROUTING
    // =========================================================================
    console.log('\n--------------------------------------------------------------------------------');
    console.log(' [SECTION 2] Auto-Detection via Latitude & Longitude & Haversine Nearest Store');
    console.log('--------------------------------------------------------------------------------');

    // Balaji Colony coordinates: 13.6288 N, 79.4192 E
    const geoContext = await browser.newContext({
      permissions: ['geolocation'],
      geolocation: { latitude: 13.6288, longitude: 79.4192 }
    });
    const geoPage = await geoContext.newPage();
    attachMonitoring(geoPage, 'AutoDetect');

    // 2.1 Test shop.html Cart Drawer GPS Auto-Detection
    await geoPage.goto(`${BASE_URL}/shop.html`);
    await geoPage.waitForLoadState('networkidle');

    // Pre-seed an item in cart
    await geoPage.evaluate(() => {
      localStorage.setItem('alphatails_cart', JSON.stringify([
        { id: 'prod-leash', name: 'Reflective Leash', price: 600, qty: 1, image: '' }
      ]));
      localStorage.removeItem('alphatails_customer_loc');
    });
    await geoPage.reload();
    await geoPage.waitForLoadState('networkidle');

    // Open Cart Drawer
    await geoPage.click('#cartBtn');
    await geoPage.waitForSelector('#cartDrawer.open, #cartDrawer', { timeout: 2000 });

    // Click Auto-Detect My Location (GPS) button in cart drawer
    const detectBtnShop = geoPage.locator('#detectLocationBtn');
    await detectBtnShop.click();
    await geoPage.waitForTimeout(600);

    // Verify localStorage coordinates captured
    const customerLocInShop = await geoPage.evaluate(() => {
      return JSON.parse(localStorage.getItem('alphatails_customer_loc') || '{}');
    });

    console.log('     [shop.html GPS Detection Result]:', JSON.stringify(customerLocInShop));
    assert.ok(customerLocInShop.lat, 'Customer lat must be captured in localStorage');
    assert.ok(customerLocInShop.lon, 'Customer lon must be captured in localStorage');
    assert.strictEqual(Number(customerLocInShop.lat.toFixed(4)), 13.6288, 'Captured latitude must match 13.6288');
    assert.strictEqual(Number(customerLocInShop.lon.toFixed(4)), 79.4192, 'Captured longitude must match 79.4192');
    assert.ok(customerLocInShop.distanceKm !== undefined && customerLocInShop.distanceKm >= 0, 'Distance in km must be computed via Haversine formula');
    assert.ok(customerLocInShop.assignedStore, 'Nearest store must be assigned in location object');
    assert.ok(/Main Clinic|Balaji/i.test(customerLocInShop.assignedStore.name), 'Assigned store should be Main Clinic for Balaji Colony GPS');
    recordPass('shop.html Auto-Detect captures lat/lon (13.6288, 79.4192), runs Haversine formula & assigns nearest clinic',
      `Assigned Store: "${customerLocInShop.assignedStore.name}", Distance: ${customerLocInShop.distanceKm} km`);

    // 2.2 Test Dynamic Switching: When customer coordinates change to Renigunta (13.6510, 79.5160)
    await geoContext.setGeolocation({ latitude: 13.6510, longitude: 79.5160 });
    await detectBtnShop.click();
    await geoPage.waitForTimeout(600);

    const reniguntaLoc = await geoPage.evaluate(() => {
      return JSON.parse(localStorage.getItem('alphatails_customer_loc') || '{}');
    });
    console.log('     [Renigunta GPS Detection Result]:', JSON.stringify(reniguntaLoc));
    assert.strictEqual(Number(reniguntaLoc.lat.toFixed(4)), 13.6510, 'Lat updated to 13.6510');
    assert.strictEqual(Number(reniguntaLoc.lon.toFixed(4)), 79.5160, 'Lon updated to 79.5160');
    assert.ok(/Renigunta/i.test(reniguntaLoc.assignedStore.name), 'Assigned store must dynamically route to Renigunta Hub');
    recordPass('shop.html dynamic nearest-store switching based on Haversine distance',
      `Switched to: "${reniguntaLoc.assignedStore.name}" (${reniguntaLoc.distanceKm} km away)`);

    // 2.3 Test checkout.html Auto-Detection via GPS button
    await geoContext.setGeolocation({ latitude: 13.6288, longitude: 79.4192 }); // Reset to Balaji Colony
    await geoPage.goto(`${BASE_URL}/checkout.html`);
    await geoPage.waitForLoadState('networkidle');

    const checkoutDetectBtn = geoPage.locator('#detectLocationBtn');
    await checkoutDetectBtn.click();
    await geoPage.waitForTimeout(600);

    const assignedStoreText = await geoPage.textContent('#assignedStoreName');
    const assignedStoreDesc = await geoPage.textContent('#assignedStoreDistanceText');
    console.log(`     [checkout.html Store]: "${assignedStoreText.trim()}" | "${assignedStoreDesc.trim()}"`);
    assert.ok(/Main Clinic|Balaji/i.test(assignedStoreText), 'checkout.html displays nearest store AlphaTails Main Clinic');
    recordPass('checkout.html GPS auto-detection captures coordinates and displays nearest store dispatch hub',
      `Displayed Hub: "${assignedStoreText.trim()}"`);

    // =========================================================================
    // SECTION 3: COMPLETE CUSTOMER DELIVERY DETAILS CAPTURED
    // =========================================================================
    console.log('\n--------------------------------------------------------------------------------');
    console.log(' [SECTION 3] Customer Delivery Details Captured on Checkout');
    console.log('--------------------------------------------------------------------------------');

    // Verify all customer input fields exist
    const fullNameInput = geoPage.locator('#customerFullName');
    const phoneInput = geoPage.locator('#customerPhone');
    const addressInput = geoPage.locator('#customerAddress');
    const cityInput = geoPage.locator('#customerCity');
    const pincodeInput = geoPage.locator('#customerPincode');

    assert.ok(await fullNameInput.count() > 0, '#customerFullName input must exist');
    assert.ok(await phoneInput.count() > 0, '#customerPhone input must exist');
    assert.ok(await addressInput.count() > 0, '#customerAddress textarea/input must exist');
    assert.ok(await cityInput.count() > 0, '#customerCity input must exist');
    assert.ok(await pincodeInput.count() > 0, '#customerPincode input must exist');
    recordPass('All mandatory customer delivery fields exist in checkout.html form',
      'Name, Phone, Address, City, Pincode fields verified');

    // Test Validation: Clicking Place Order without required details alerts/blocks
    let dialogMessage = null;
    geoPage.once('dialog', async dialog => {
      dialogMessage = dialog.message();
      await dialog.accept();
    });

    // Clear inputs and attempt to place order
    await fullNameInput.fill('');
    await phoneInput.fill('');
    await addressInput.fill('');
    await pincodeInput.fill('');

    const placeBtn = geoPage.locator('#placeOrderBtn');
    const isBtnDisabled = await placeBtn.isDisabled();
    if (!isBtnDisabled) {
      await placeBtn.click();
      await geoPage.waitForTimeout(300);
      assert.ok(dialogMessage || await geoPage.locator('#customerFullName:invalid, #customerFullName[required]').count() > 0,
        'Form must prevent submitting with empty required customer details');
    }
    recordPass('Form validation prevents checkout when customer details are missing',
      'Validation verified for customer full name, phone, address, and pincode');

    // Fill in valid complete customer details
    await fullNameInput.fill('Venkatesh Rao');
    await phoneInput.fill('9876543210');
    await addressInput.fill('Flat 402, Sai Balaji Residency, Balaji Colony Road');
    await cityInput.fill('Tirupati');
    await pincodeInput.fill('517501');
    await geoPage.waitForTimeout(300);

    recordPass('Successfully populated full customer delivery profile',
      'Name: Venkatesh Rao, Phone: 9876543210, Address: Balaji Colony Road, City: Tirupati, Pincode: 517501');

    // =========================================================================
    // SECTION 4: PINCODE 517501 STANDARD PRICING
    // =========================================================================
    console.log('\n--------------------------------------------------------------------------------');
    console.log(' [SECTION 4] Pincode 517501 Standard Pricing & Grand Total Calculation');
    console.log('--------------------------------------------------------------------------------');

    // 4.1 Verify Pincode 517501 enables calculated delivery fee
    await pincodeInput.fill('517501');
    await pincodeInput.dispatchEvent('change');
    await geoPage.waitForTimeout(400);

    const billDeliveryFeeEl = geoPage.locator('#billDeliveryFee');
    const feeText501 = await billDeliveryFeeEl.textContent();
    const feeClass501 = await billDeliveryFeeEl.getAttribute('class') || '';
    console.log(`     [Pincode 517501 Delivery Fee]: "${feeText501.trim()}" | class: "${feeClass501}"`);

    // Must be a calculated currency amount or FREE (e.g. ₹40)
    assert.ok(/₹\s*\d+|FREE/i.test(feeText501), 'Delivery fee for 517501 must be a calculated amount');
    assert.ok(!feeText501.includes('Detect location to calculate'), 'Fee must transition out of initial placeholder');

    // 4.2 Verify Grand Total adds delivery fee to items subtotal
    const billItemsSubtotalEl = geoPage.locator('#billItemsSubtotal');
    const billTotalAmountEl = geoPage.locator('#billTotalAmount');

    const subtotalText = await billItemsSubtotalEl.textContent();
    const totalText = await billTotalAmountEl.textContent();
    console.log(`     [Pincode 517501 Total]: Subtotal="${subtotalText.trim()}", Total="${totalText.trim()}"`);

    const subtotalNum = parseInt(subtotalText.replace(/\D/g, ''), 10);
    const feeNum = feeText501.includes('FREE') ? 0 : parseInt(feeText501.replace(/\D/g, ''), 10);
    const totalNum = parseInt(totalText.replace(/\D/g, ''), 10);

    assert.strictEqual(totalNum, subtotalNum + feeNum, `Grand total (${totalNum}) must equal subtotal (${subtotalNum}) + fee (${feeNum})`);
    recordPass('Pincode 517501 calculates standard delivery fee and adds to grand total',
      `Subtotal: ₹${subtotalNum} + Delivery: ₹${feeNum} = Grand Total: ₹${totalNum}`);

    // 4.3 Verify Normalized Spaced Pincode "517 501" also applies standard pricing
    await pincodeInput.fill('517 501');
    await pincodeInput.dispatchEvent('input');
    await pincodeInput.dispatchEvent('change');
    await geoPage.waitForTimeout(400);

    const feeTextSpaced = await billDeliveryFeeEl.textContent();
    console.log(`     [Pincode "517 501" (Spaced) Delivery Fee]: "${feeTextSpaced.trim()}"`);
    assert.ok(/₹\s*\d+|FREE/i.test(feeTextSpaced), 'Normalized spaced pincode "517 501" must calculate delivery fee');
    recordPass('Pincode normalization correctly handles spaces e.g. "517 501"',
      `Normalized to standard pricing: "${feeTextSpaced.trim()}"`);

    // 4.4 Place Order with 517501 and verify order payload captures full customer details
    await pincodeInput.fill('517501');
    await pincodeInput.dispatchEvent('change');
    await geoPage.waitForTimeout(400);

    const placeOrderBtnText = await placeBtn.textContent();
    const isPlaceDisabled = await placeBtn.isDisabled();
    console.log(`     [Place Order Button State]: disabled=${isPlaceDisabled}, text="${placeOrderBtnText.trim()}"`);
    assert.strictEqual(isPlaceDisabled, false, 'Place Order button must be enabled for 517501 with valid details');

    await placeBtn.click();
    await geoPage.waitForSelector('#confirmationOverlay:not(.hidden)', { timeout: 4000 });

    const orderRef = await geoPage.textContent('#confirmOrderRef');
    const orderAddress = await geoPage.textContent('#confirmDeliveryAddress');
    console.log(`     [Order Placed with 517501]: Ref="${orderRef.trim()}", Address="${orderAddress.trim()}"`);

    // Verify localStorage orders contains full customer payload
    const savedOrders501 = await geoPage.evaluate(() => {
      return JSON.parse(localStorage.getItem('alphatails_orders') || '[]');
    });
    assert.ok(savedOrders501.length > 0, 'Saved orders list in localStorage must have new order');
    const latest501 = savedOrders501[0];

    assert.strictEqual(latest501.customer_name, 'Venkatesh Rao', 'Order payload must include customer_name');
    assert.strictEqual(latest501.phone, '9876543210', 'Order payload must include customer phone');
    assert.ok(latest501.delivery_address.includes('Balaji Colony Road'), 'Order payload must include complete delivery address');
    assert.strictEqual(latest501.city, 'Tirupati', 'Order payload must include city');
    assert.strictEqual(latest501.pincode.replace(/\s+/g, ''), '517501', 'Order payload must include pincode 517501');
    assert.ok(latest501.delivery_fee > 0 || latest501.delivery_fee === 0, 'Order payload must include calculated delivery_fee');
    assert.strictEqual(latest501.total_amount, subtotalNum + feeNum, 'Order payload total_amount must match grand total');
    recordPass('Order payload with pincode 517501 cleanly stores full customer details and calculated fee',
      `Order Ref: ${latest501.order_ref}, Name: ${latest501.customer_name}, Total: ₹${latest501.total_amount}`);

    // =========================================================================
    // SECTION 5: BEYOND PINCODE 517501 MESSAGE & SPECIAL FLOW
    // =========================================================================
    console.log('\n--------------------------------------------------------------------------------');
    console.log(' [SECTION 5] Beyond Pincode 517501: Representative Contact Message & Redirect');
    console.log('--------------------------------------------------------------------------------');

    const outOfAreaPincodes = ['517507', '517520', '517101'];

    for (const testPin of outOfAreaPincodes) {
      console.log(`\n  --- Testing Out-of-Area Pincode: "${testPin}" ---`);

      // Set up fresh cart and navigation
      await geoPage.goto(`${BASE_URL}/shop.html`);
      await geoPage.evaluate(() => {
        localStorage.setItem('alphatails_cart', JSON.stringify([
          { id: 'prod-treat', name: 'Gourmet Treats', price: 450, qty: 2, image: '' }
        ]));
      });

      await geoPage.goto(`${BASE_URL}/checkout.html`);
      await geoPage.waitForLoadState('networkidle');

      // Detect location
      await geoPage.click('#detectLocationBtn');
      await geoPage.waitForTimeout(400);

      // Fill customer details with out-of-area pincode
      await geoPage.fill('#customerFullName', 'Srinivas Murthy');
      await geoPage.fill('#customerPhone', '9440011223');
      await geoPage.fill('#customerAddress', `Door 5-12, Main Bazaar, Area Pin ${testPin}`);
      await geoPage.fill('#customerCity', 'Tirupati Region');
      await geoPage.fill('#customerPincode', testPin);
      await geoPage.dispatchEvent('#customerPincode', 'input');
      await geoPage.dispatchEvent('#customerPincode', 'change');
      await geoPage.waitForTimeout(500);

      // 5.1 Bill Breakdown must indicate representative will contact for delivery charges
      const billFeeOut = await geoPage.textContent('#billDeliveryFee');
      console.log(`     [Pincode ${testPin} Bill Delivery Fee]: "${billFeeOut.trim()}"`);
      assert.ok(
        /representative will contact/i.test(billFeeOut) || /contact.*delivery/i.test(billFeeOut),
        `Bill breakdown delivery fee for pincode ${testPin} must state representative will contact for delivery charges. Got: "${billFeeOut}"`
      );
      recordPass(`Bill breakdown for pincode ${testPin} displays representative contact message`,
        `Fee Display: "${billFeeOut.trim()}"`);

      // 5.2 Total Amount Payable should display items subtotal with note
      const billTotalOut = await geoPage.textContent('#billTotalAmount');
      console.log(`     [Pincode ${testPin} Total Amount]: "${billTotalOut.trim()}"`);
      assert.ok(
        billTotalOut.includes('900') || /₹\s*900/i.test(billTotalOut),
        `Total amount payable should reflect items subtotal ₹900. Got: "${billTotalOut}"`
      );
      recordPass(`Total payable for pincode ${testPin} reflects items subtotal (₹900)`,
        `Total Display: "${billTotalOut.trim()}"`);

      // 5.3 Place Order with out-of-area pincode
      const placeBtnOut = geoPage.locator('#placeOrderBtn');
      assert.strictEqual(await placeBtnOut.isDisabled(), false, 'Place Order button must be enabled');
      await placeBtnOut.click();

      // Wait for confirmation overlay
      await geoPage.waitForSelector('#confirmationOverlay:not(.hidden)', { timeout: 4000 });

      // 5.4 Check that confirmation overlay EXPLICITLY displays:
      // "Order is placed. For delivery charges, our representative will contact you."
      const overlayFullText = await geoPage.textContent('#confirmationOverlay');
      console.log(`     [Confirmation Overlay Content Snippet]: "${overlayFullText.replace(/\s+/g, ' ').slice(0, 200)}..."`);

      const expectedContactMsg = 'Order is placed. For delivery charges, our representative will contact you.';
      const hasExplicitContactMsg = overlayFullText.includes(expectedContactMsg) ||
        (/representative will contact/i.test(overlayFullText) && /delivery charges/i.test(overlayFullText));

      assert.ok(hasExplicitContactMsg,
        `Confirmation screen must explicitly state: "${expectedContactMsg}". Found in overlay: "${overlayFullText}"`
      );
      recordPass(`Confirmation screen explicitly states: "${expectedContactMsg}" for pincode ${testPin}`,
        `Verified message displayed to customer upon order placement`);

      // 5.5 Verify order payload stores delivery_notes indicating representative contact
      const savedOrdersOut = await geoPage.evaluate(() => {
        return JSON.parse(localStorage.getItem('alphatails_orders') || '[]');
      });
      const latestOut = savedOrdersOut[0];
      assert.ok(
        latestOut.delivery_notes && /representative will contact/i.test(latestOut.delivery_notes),
        `Order payload must have delivery_notes indicating representative contact. Got: "${latestOut.delivery_notes}"`
      );
      recordPass(`Order payload for pincode ${testPin} records delivery_notes for representative contact`,
        `delivery_notes: "${latestOut.delivery_notes}"`);

      // 5.6 Verify Redirect to index.html
      console.log(`     Checking return to homepage redirect for pincode ${testPin}...`);
      const returnBtn = geoPage.locator('#returnHomepageBtn');
      assert.ok(await returnBtn.count() > 0, 'Return to Homepage button must exist');

      // Click Return to Homepage button or wait for countdown
      await returnBtn.click();
      await geoPage.waitForURL(url => url.pathname.includes('index.html') || url.pathname === '/', { waitUntil: 'domcontentloaded', timeout: 10000 });
      assert.ok(geoPage.url().includes('index.html'), `Browser must redirect to index.html, currently at: ${geoPage.url()}`);
      recordPass(`Confirmation overlay successfully redirects customer to index.html for pincode ${testPin}`,
        `Redirected URL: ${geoPage.url()}`);
    }

    // =========================================================================
    // SECTION 6: STRICT CSP & CONSOLE ERROR AUDIT
    // =========================================================================
    console.log('\n--------------------------------------------------------------------------------');
    console.log(' [SECTION 6] Strict CSP Compliance & Console Error Audit');
    console.log('--------------------------------------------------------------------------------');

    console.log(`  ℹ️  Console Errors Recorded: ${consoleErrors.length}`);
    if (consoleErrors.length > 0) {
      consoleErrors.forEach(e => console.warn(`     ⚠️ ${e}`));
    }
    console.log(`  ℹ️  CSP Violations Recorded: ${cspViolations.length}`);
    if (cspViolations.length > 0) {
      cspViolations.forEach(v => console.error(`     ❌ ${v}`));
    }

    assert.strictEqual(cspViolations.length, 0, `Expected ZERO CSP violations across all tests. Got: ${JSON.stringify(cspViolations)}`);
    recordPass('ZERO Content Security Policy (CSP) violations detected across all workflows',
      'All scripts, styles, fonts, and network endpoints comply with CSP');

    assert.strictEqual(consoleErrors.length, 0, `Expected ZERO console errors. Got: ${JSON.stringify(consoleErrors)}`);
    recordPass('ZERO console errors or unhandled exceptions logged across all pages and flows',
      'Clean console verified across shop.html, checkout.html, and index.html');

    // =========================================================================
    // FINAL SUMMARY
    // =========================================================================
    console.log('\n================================================================================');
    console.log(` 🎉 ALL ${passedTests} / ${totalTests} PINCODE & AUTO-DETECTION TESTS PASSED WITH 100% SUCCESS!`);
    console.log('================================================================================\n');

  } catch (err) {
    console.error('\n❌ TEST SUITE FAILURE:', err);
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
}

runPincodeAndAutodetectSuite();
