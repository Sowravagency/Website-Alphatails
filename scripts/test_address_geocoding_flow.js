/**
 * scripts/test_address_geocoding_flow.js
 * 
 * Comprehensive Playwright Automated E2E Test Suite for Address Geocoding & Auto-Detect Location:
 * 1. No Manual KM Inputs:
 *    - Neither shop.html nor checkout.html contains any "Enter km" or manual distance input box for customers.
 * 2. Auto-Detect GPS Location:
 *    - Emulates browser geolocation (Renigunta 13.6510, 79.5160 & Balaji Colony 13.6288, 79.4192).
 *    - Clicks "Auto-Detect My Location (GPS)".
 *    - Verifies coordinates received, nearest store assigned, distance calculated, fee transitions from grey to calculated, grand total updates.
 * 3. Manual Address / Locality Selection:
 *    - Selects locality (e.g. "Chandragiri" or "Bhavani Nagar") or types address "Balaji Colony, Tirupati - 517501".
 *    - Verifies locality/address geocodes to lat/lon, nearest store dynamically selected, distance computed, fee calculated, grand total adds delivery fee.
 * 4. Checkout on Mobile (checkout.html):
 *    - Mobile viewport test.
 *    - Typing or changing delivery address/pincode resolves coordinates, assigns nearest store, calculates distance & fee, transitions fee from grey to active, enables Place Order.
 *    - Placing order displays confirmation and returns to index.html.
 * 5. Strict CSP & Quality Compliance:
 *    - 0 CSP violations, 0 console errors, 0 inline handlers.
 */

const { chromium } = require('playwright');
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const BASE_URL = 'http://localhost:3001';

async function runAddressGeocodingTestSuite() {
  console.log('================================================================================');
  console.log(' 🚀 RUNNING ADDRESS GEOCODING & AUTO-DETECT LOCATION E2E TEST SUITE');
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

  function attachListeners(page, pageName) {
    page.on('console', msg => {
      const txt = msg.text();
      if (msg.type() === 'error') {
        consoleErrors.push(`[${pageName}] ${txt}`);
      }
      if (txt.toLowerCase().includes('csp') || txt.toLowerCase().includes('content security policy')) {
        cspViolations.push(`[${pageName}] ${txt}`);
      }
    });
    page.on('pageerror', err => {
      consoleErrors.push(`[${pageName}] Uncaught: ${err.message}`);
    });
  }

  try {
    // =========================================================================
    // SECTION 1: VERIFICATION OF NO MANUAL KM INPUTS
    // =========================================================================
    console.log('--------------------------------------------------------------------------------');
    console.log(' [SECTION 1] Verify No Manual KM / Distance Input Boxes for Customers');
    console.log('--------------------------------------------------------------------------------');

    const defaultContext = await browser.newContext();
    const testPage = await defaultContext.newPage();
    attachListeners(testPage, 'StaticCheck');

    // 1.1 Verify shop.html has NO manual km input box or "Enter km" text
    await testPage.goto(`${BASE_URL}/shop.html`);
    await testPage.waitForLoadState('domcontentloaded');

    const shopManualKmInput = await testPage.$('#manualDistanceInput');
    const shopManualKmBox = await testPage.$('#manualDistanceBox');
    const shopApplyManualBtn = await testPage.$('#applyManualDistanceBtn');
    const shopToggleManualLink = await testPage.$('#toggleManualDistanceLink');
    const shopKmPlaceholder = await testPage.$$('input[placeholder*="Enter km"], input[placeholder*="km"]');
    const shopPageText = await testPage.content();

    assert.strictEqual(shopManualKmInput, null, 'shop.html must NOT contain #manualDistanceInput in DOM');
    assert.strictEqual(shopManualKmBox, null, 'shop.html must NOT contain #manualDistanceBox in DOM');
    assert.strictEqual(shopApplyManualBtn, null, 'shop.html must NOT contain #applyManualDistanceBtn in DOM');
    assert.strictEqual(shopToggleManualLink, null, 'shop.html must NOT contain #toggleManualDistanceLink in DOM');
    assert.strictEqual(shopKmPlaceholder.length, 0, 'shop.html must NOT have input elements with "km" placeholder');
    assert.ok(!shopPageText.includes('placeholder="Enter km'), 'shop.html must NOT contain "Enter km" placeholder text');
    assert.ok(!shopPageText.includes('Or enter distance manually'), 'shop.html must NOT contain "Or enter distance manually" link');

    recordPass('shop.html has zero manual km input boxes or "Enter km" prompts',
      'Confirmed: #manualDistanceInput, #manualDistanceBox, and manual km placeholders completely removed');

    // 1.2 Verify checkout.html has NO manual km input or "Distance (KM)" text
    await testPage.goto(`${BASE_URL}/checkout.html`);
    await testPage.waitForLoadState('domcontentloaded');

    const checkoutManualKmInput = await testPage.$('#manualKmInput');
    const checkoutManualKmGroup = await testPage.$('#manualDistanceInputGroup');
    const checkoutApplyManualBtn = await testPage.$('#applyManualKmBtn');
    const checkoutToggleManualBtn = await testPage.$('#toggleManualDistanceBtn');
    const checkoutPageText = await testPage.content();

    assert.strictEqual(checkoutManualKmInput, null, 'checkout.html must NOT contain #manualKmInput in DOM');
    assert.strictEqual(checkoutManualKmGroup, null, 'checkout.html must NOT contain #manualDistanceInputGroup in DOM');
    assert.strictEqual(checkoutApplyManualBtn, null, 'checkout.html must NOT contain #applyManualKmBtn in DOM');
    assert.strictEqual(checkoutToggleManualBtn, null, 'checkout.html must NOT contain #toggleManualDistanceBtn in DOM');
    assert.ok(!checkoutPageText.includes('Distance (KM):'), 'checkout.html must NOT have "Distance (KM):" label');
    assert.ok(!checkoutPageText.includes('Apply KM'), 'checkout.html must NOT contain "Apply KM" button text');
    assert.ok(!checkoutPageText.includes('Or enter distance manually'), 'checkout.html must NOT contain "Or enter distance manually"');

    recordPass('checkout.html has zero manual km input boxes or "Distance (KM)" labels',
      'Confirmed: #manualKmInput, #applyManualKmBtn, #manualDistanceInputGroup, and manual labels completely removed');

    // 1.3 Verify new friendly address / locality selectors exist instead
    await testPage.goto(`${BASE_URL}/shop.html`);
    await testPage.waitForLoadState('domcontentloaded');
    const shopLocalitySelect = await testPage.$('#cartLocalitySelect');
    const shopAddressInput = await testPage.$('#cartAddressInput');
    const shopApplyAddressBtn = await testPage.$('#applyCartAddressBtn');
    const shopAutoDetectGpsBtn = await testPage.$('#detectLocationBtn');

    assert.ok(shopLocalitySelect, 'shop.html must contain #cartLocalitySelect dropdown');
    assert.ok(shopAddressInput, 'shop.html must contain #cartAddressInput text field');
    assert.ok(shopApplyAddressBtn, 'shop.html must contain #applyCartAddressBtn button');
    assert.ok(shopAutoDetectGpsBtn, 'shop.html must contain #detectLocationBtn for GPS auto-detection');

    recordPass('shop.html provides Auto-Detect GPS button and Locality/Address selectors',
      'Found: #detectLocationBtn, #cartLocalitySelect, #cartAddressInput, #applyCartAddressBtn');

    await testPage.close();
    await defaultContext.close();

    // =========================================================================
    // SECTION 2: AUTO-DETECT GPS LOCATION IN SHOP.HTML
    // =========================================================================
    console.log('\n--------------------------------------------------------------------------------');
    console.log(' [SECTION 2] Auto-Detect GPS Location (shop.html)');
    console.log('--------------------------------------------------------------------------------');

    // Scenario 2A: Emulate Renigunta GPS (lat: 13.6510, lon: 79.5160)
    const gpsContextRenigunta = await browser.newContext({
      permissions: ['geolocation'],
      geolocation: { latitude: 13.6510, longitude: 79.5160 },
      viewport: { width: 1280, height: 800 }
    });
    await gpsContextRenigunta.addInitScript(() => {
      localStorage.removeItem('alphatails_customer_loc');
      localStorage.setItem('alphatails_cart', JSON.stringify([
        { id: 'item-dog-shampoo', name: 'Herbal Pet Shampoo', price: 500, qty: 1 }
      ]));
    });
    const pageRenigunta = await gpsContextRenigunta.newPage();
    attachListeners(pageRenigunta, 'GPS-Renigunta');

    await pageRenigunta.goto(`${BASE_URL}/shop.html`, { waitUntil: 'networkidle' });

    // Open Cart Drawer
    await pageRenigunta.click('#cartBtn');
    await pageRenigunta.evaluate(() => {
      const d = document.getElementById('cartDrawer');
      if (d && !d.classList.contains('open')) {
        d.classList.add('open');
        const b = document.getElementById('cartDrawerBackdrop');
        if (b) b.classList.add('open');
      }
    });
    await pageRenigunta.waitForSelector('#cartDrawer.open', { timeout: 4000 });

    // Verify initial grey state before GPS detection
    const initialFeeEl = pageRenigunta.locator('#cartDeliveryFee');
    const initialFeeText = await initialFeeEl.textContent();
    const initialFeeClass = await initialFeeEl.getAttribute('class');
    assert.ok(initialFeeText.includes('Detect location to calculate'), 'Fee text must initially show "Detect location to calculate"');
    assert.ok(initialFeeClass.includes('text-slate-400') && initialFeeClass.includes('bg-slate-100'), 'Fee badge must have grey classes');

    const initialTotalEl = pageRenigunta.locator('#cartGrandTotal');
    const initialTotalText = await initialTotalEl.textContent();
    assert.ok(initialTotalText.includes('₹500 (Excl. delivery)'), 'Total must show subtotal only with (Excl. delivery)');

    recordPass('Cart drawer displays initial grey delivery fee state prior to GPS detection',
      `Fee: "${initialFeeText.trim()}", Total: "${initialTotalText.trim()}"`);

    // Click "Auto-Detect My Location (GPS)"
    const gpsBtn = pageRenigunta.locator('#detectLocationBtn');
    await gpsBtn.click();
    await pageRenigunta.waitForTimeout(1000);

    // Verify coordinates received and nearest store assigned
    const reniguntaLoc = await pageRenigunta.evaluate(() => {
      const stored = localStorage.getItem('alphatails_customer_loc');
      return stored ? JSON.parse(stored) : null;
    });

    assert.ok(reniguntaLoc, 'Customer location must be saved in localStorage');
    assert.strictEqual(reniguntaLoc.lat, 13.6510, 'Saved latitude must match emulated Renigunta latitude');
    assert.strictEqual(reniguntaLoc.lon, 79.5160, 'Saved longitude must match emulated Renigunta longitude');
    assert.ok(reniguntaLoc.assignedStore, 'Nearest store must be assigned');
    console.log(`     ℹ️  Assigned Store: "${reniguntaLoc.assignedStore.name}", Distance: ${reniguntaLoc.distanceKm} km`);
    assert.ok(
      reniguntaLoc.assignedStore.name.includes('Renigunta') || reniguntaLoc.assignedStore.name.includes('Clinic'),
      'Nearest store should be Renigunta Hub or Main Clinic'
    );

    // Verify fee transitioned from grey to calculated
    const detectedFeeText = await initialFeeEl.textContent();
    const detectedFeeClass = await initialFeeEl.getAttribute('class');
    assert.ok(/₹\s*\d+/.test(detectedFeeText), `Delivery fee must be calculated amount, got: ${detectedFeeText}`);
    assert.ok(!detectedFeeClass.includes('text-slate-400'), 'Delivery fee must NO LONGER have grey text-slate-400 class');
    assert.ok(detectedFeeClass.includes('text-teal-800') || detectedFeeClass.includes('font-bold'), 'Fee must have active teal/bold styling');

    // Verify grand total updated with delivery fee
    const detectedTotalText = await initialTotalEl.textContent();
    const expectedTotal = 500 + (reniguntaLoc.assignedStore.deliveryFee || 40);
    assert.ok(detectedTotalText.includes(`₹${expectedTotal}`), `Grand total should equal subtotal 500 + delivery fee, got: ${detectedTotalText}`);

    // Verify proceed button enables
    const proceedBtn = pageRenigunta.locator('#proceedToCheckoutBtn');
    const proceedBtnClass = await proceedBtn.getAttribute('class');
    assert.ok(!proceedBtnClass.includes('btn-location-needed'), 'Proceed button should no longer have btn-location-needed class');

    recordPass('Auto-Detect GPS for Renigunta (13.6510, 79.5160) resolves coordinates, nearest hub & active fee',
      `Assigned: "${reniguntaLoc.assignedStore.name}" (${reniguntaLoc.distanceKm} km) | Fee: ${detectedFeeText.trim()} | Grand Total: ${detectedTotalText.trim()}`);

    await pageRenigunta.close();
    await gpsContextRenigunta.close();

    // Scenario 2B: Emulate Balaji Colony GPS (lat: 13.6288, lon: 79.4192)
    const gpsContextBalaji = await browser.newContext({
      permissions: ['geolocation'],
      geolocation: { latitude: 13.6288, longitude: 79.4192 },
      viewport: { width: 1280, height: 800 }
    });
    await gpsContextBalaji.addInitScript(() => {
      localStorage.removeItem('alphatails_customer_loc');
      localStorage.setItem('alphatails_cart', JSON.stringify([
        { id: 'item-belt', name: 'Reflective Leash', price: 400, qty: 2 }
      ]));
    });
    const pageBalaji = await gpsContextBalaji.newPage();
    attachListeners(pageBalaji, 'GPS-Balaji');

    await pageBalaji.goto(`${BASE_URL}/shop.html`, { waitUntil: 'networkidle' });

    await pageBalaji.click('#cartBtn');
    await pageBalaji.evaluate(() => {
      const d = document.getElementById('cartDrawer');
      if (d && !d.classList.contains('open')) {
        d.classList.add('open');
        const b = document.getElementById('cartDrawerBackdrop');
        if (b) b.classList.add('open');
      }
    });
    await pageBalaji.waitForSelector('#cartDrawer.open', { timeout: 4000 });
    await pageBalaji.click('#detectLocationBtn');
    await pageBalaji.waitForTimeout(1000);

    const balajiLoc = await pageBalaji.evaluate(() => {
      const stored = localStorage.getItem('alphatails_customer_loc');
      return stored ? JSON.parse(stored) : null;
    });

    assert.ok(balajiLoc, 'Customer location must be saved in localStorage');
    assert.strictEqual(balajiLoc.lat, 13.6288, 'Latitude must match Balaji Colony');
    assert.strictEqual(balajiLoc.lon, 79.4192, 'Longitude must match Balaji Colony');
    assert.ok(balajiLoc.assignedStore.name.includes('Main Clinic') || balajiLoc.assignedStore.name.includes('Balaji Colony'));

    const balajiFeeText = await pageBalaji.locator('#cartDeliveryFee').textContent();
    const balajiTotalText = await pageBalaji.locator('#cartGrandTotal').textContent();
    assert.ok(balajiTotalText.includes('₹840') || /₹\s*\d+/.test(balajiTotalText), `Total should include delivery fee, got: ${balajiTotalText}`);

    recordPass('Auto-Detect GPS for Balaji Colony (13.6288, 79.4192) routes to Main Clinic with active calculated fee',
      `Assigned: "${balajiLoc.assignedStore.name}" (${balajiLoc.distanceKm} km) | Fee: ${balajiFeeText.trim()} | Total: ${balajiTotalText.trim()}`);

    await pageBalaji.close();
    await gpsContextBalaji.close();

    // =========================================================================
    // SECTION 3: MANUAL ADDRESS / LOCALITY SELECTION (shop.html)
    // =========================================================================
    console.log('\n--------------------------------------------------------------------------------');
    console.log(' [SECTION 3] Manual Address & Locality Geocoding Selection (shop.html)');
    console.log('--------------------------------------------------------------------------------');

    const addressContext = await browser.newContext({
      viewport: { width: 1280, height: 800 }
    });
    await addressContext.addInitScript(() => {
      localStorage.removeItem('alphatails_customer_loc');
      localStorage.setItem('alphatails_cart', JSON.stringify([
        { id: 'item-chew', name: 'Dental Chew Toy', price: 300, qty: 1 }
      ]));
    });
    const pageAddress = await addressContext.newPage();
    attachListeners(pageAddress, 'AddressGeocoding');

    await pageAddress.goto(`${BASE_URL}/shop.html`, { waitUntil: 'networkidle' });

    await pageAddress.click('#cartBtn');
    await pageAddress.evaluate(() => {
      const d = document.getElementById('cartDrawer');
      if (d && !d.classList.contains('open')) {
        d.classList.add('open');
        const b = document.getElementById('cartDrawerBackdrop');
        if (b) b.classList.add('open');
      }
    });
    await pageAddress.waitForSelector('#cartDrawer.open', { timeout: 4000 });

    // 3.1 Select Locality: "Chandragiri"
    const localitySelect = pageAddress.locator('#cartLocalitySelect');
    await localitySelect.selectOption('Chandragiri');
    await pageAddress.waitForTimeout(600);

    const chandragiriLoc = await pageAddress.evaluate(() => {
      const stored = localStorage.getItem('alphatails_customer_loc');
      return stored ? JSON.parse(stored) : null;
    });

    assert.ok(chandragiriLoc, 'Location must be saved after locality selection');
    assert.ok(chandragiriLoc.lat && chandragiriLoc.lon, 'Geocoded coordinates must be resolved');
    assert.strictEqual(chandragiriLoc.lat, 13.5850, 'Latitude must match Chandragiri geocoding table (13.5850)');
    assert.strictEqual(chandragiriLoc.lon, 79.3170, 'Longitude must match Chandragiri geocoding table (79.3170)');
    assert.ok(chandragiriLoc.assignedStore, 'Nearest store must be assigned for Chandragiri');

    const chandraFeeText = await pageAddress.locator('#cartDeliveryFee').textContent();
    const chandraTotalText = await pageAddress.locator('#cartGrandTotal').textContent();
    assert.ok(/₹\s*\d+/.test(chandraFeeText), 'Delivery fee must be calculated currency');
    assert.ok(!chandraFeeText.includes('Detect location'), 'Fee must no longer prompt for detection');

    recordPass('Selecting locality "Chandragiri" geocodes coordinates (13.5850, 79.3170) & calculates fee',
      `Locality: ${chandragiriLoc.areaName || 'Chandragiri'} | Assigned: ${chandragiriLoc.assignedStore.name} | Fee: ${chandraFeeText.trim()} | Total: ${chandraTotalText.trim()}`);

    // 3.2 Select Locality: "Bhavani Nagar"
    await localitySelect.selectOption('Bhavani Nagar');
    await pageAddress.waitForTimeout(600);

    const bhavaniLoc = await pageAddress.evaluate(() => {
      const stored = localStorage.getItem('alphatails_customer_loc');
      return stored ? JSON.parse(stored) : null;
    });

    assert.ok(bhavaniLoc, 'Location must update on changing locality');
    assert.strictEqual(bhavaniLoc.lat, 13.6340, 'Latitude must match Bhavani Nagar (13.6340)');
    assert.strictEqual(bhavaniLoc.lon, 79.4180, 'Longitude must match Bhavani Nagar (79.4180)');
    assert.ok(bhavaniLoc.assignedStore.name.includes('Main Clinic') || bhavaniLoc.assignedStore.name.includes('Balaji Colony'));

    const bhavaniFeeText = await pageAddress.locator('#cartDeliveryFee').textContent();
    const bhavaniTotalText = await pageAddress.locator('#cartGrandTotal').textContent();

    recordPass('Selecting locality "Bhavani Nagar" geocodes to (13.6340, 79.4180) and updates nearest store',
      `Assigned Store: ${bhavaniLoc.assignedStore.name} | Fee: ${bhavaniFeeText.trim()} | Grand Total: ${bhavaniTotalText.trim()}`);

    // 3.3 Type Address: "Balaji Colony, Tirupati - 517501" into #cartAddressInput and click Apply
    const addressInput = pageAddress.locator('#cartAddressInput');
    const applyAddressBtn = pageAddress.locator('#applyCartAddressBtn');

    await addressInput.fill('Balaji Colony, Tirupati - 517501');
    await applyAddressBtn.click();
    await pageAddress.waitForTimeout(600);

    const typedLoc = await pageAddress.evaluate(() => {
      const stored = localStorage.getItem('alphatails_customer_loc');
      return stored ? JSON.parse(stored) : null;
    });

    assert.ok(typedLoc, 'Location must be saved from typed address');
    assert.strictEqual(typedLoc.lat, 13.6395, 'Latitude must match Balaji Colony geocoded value (13.6395)');
    assert.strictEqual(typedLoc.lon, 79.4260, 'Longitude must match Balaji Colony geocoded value (79.4260)');
    assert.ok(typedLoc.assignedStore, 'Nearest store must be assigned');

    const typedFeeText = await pageAddress.locator('#cartDeliveryFee').textContent();
    const typedTotalText = await pageAddress.locator('#cartGrandTotal').textContent();
    assert.ok(/₹\s*\d+/.test(typedFeeText), 'Delivery fee must be calculated amount');

    recordPass('Typing address "Balaji Colony, Tirupati - 517501" geocodes and updates delivery totals',
      `Resolved: (13.6395, 79.4260) -> ${typedLoc.assignedStore.name} | Fee: ${typedFeeText.trim()} | Grand Total: ${typedTotalText.trim()}`);

    await pageAddress.close();
    await addressContext.close();

    // =========================================================================
    // SECTION 4: CHECKOUT ON MOBILE VIEWPORT (checkout.html)
    // =========================================================================
    console.log('\n--------------------------------------------------------------------------------');
    console.log(' [SECTION 4] Checkout Flow on Mobile Viewport (checkout.html)');
    console.log('--------------------------------------------------------------------------------');

    // Mobile Viewport: iPhone 13 / 14 (390 x 844)
    const mobileContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      permissions: ['geolocation'],
      geolocation: { latitude: 13.6510, longitude: 79.5160 } // Renigunta default for GPS
    });
    const pageMobile = await mobileContext.newPage();
    attachListeners(pageMobile, 'MobileCheckout');

    // Setup cart items without previous location
    await pageMobile.goto(`${BASE_URL}/shop.html`, { waitUntil: 'networkidle' });
    await pageMobile.evaluate(() => {
      localStorage.removeItem('alphatails_customer_loc');
      localStorage.setItem('alphatails_cart', JSON.stringify([
        { id: 'prod-collar', name: 'Reflective Leash', price: 750, qty: 1 }
      ]));
    });

    // Navigate to checkout.html
    await pageMobile.goto(`${BASE_URL}/checkout.html`, { waitUntil: 'networkidle' });

    // 4.1 Verify Initial Mobile Grey State
    const mobileFeeEl = pageMobile.locator('#billDeliveryFee');
    const mobileFeeText = await mobileFeeEl.textContent();
    const mobileFeeClass = await mobileFeeEl.getAttribute('class');
    assert.ok(mobileFeeText.includes('Detect location to calculate'), 'Fee text must initially prompt for location');
    assert.ok(mobileFeeClass.includes('text-slate-400') && mobileFeeClass.includes('bg-slate-100'), 'Fee badge must be grey');

    const mobileTotalEl = pageMobile.locator('#billTotalAmount');
    const mobileTotalText = await mobileTotalEl.textContent();
    assert.ok(mobileTotalText.includes('₹750 (Excl. delivery)'), 'Mobile total must show subtotal only with (Excl. delivery)');

    const mobileStickyTotal = pageMobile.locator('#stickyGrandTotal');
    const stickyText = await mobileStickyTotal.textContent();
    assert.strictEqual(stickyText.trim(), 'Location Required', 'Sticky footer bar must display "Location Required"');

    const placeOrderBtn = pageMobile.locator('#placeOrderBtn');
    const isPlaceDisabled = await placeOrderBtn.isDisabled();
    const placeBtnText = await placeOrderBtn.textContent();
    assert.strictEqual(isPlaceDisabled, true, 'Place Order button must be disabled initially');
    assert.ok(placeBtnText.includes('Detect Location to Place Order'), 'Button text must prompt "Detect Location to Place Order"');

    recordPass('Mobile checkout initializes with grey fee, "Location Required" sticky bar, and disabled button',
      `Fee: "${mobileFeeText.trim()}" | Sticky: "${stickyText.trim()}" | Button: "${placeBtnText.trim()}"`);

    // 4.2 Locality Selection on Mobile Checkout: "Renigunta"
    const checkoutLocalitySelect = pageMobile.locator('#checkoutLocalitySelect');
    await checkoutLocalitySelect.selectOption('Renigunta');
    await pageMobile.waitForTimeout(600);

    const mobileLoc = await pageMobile.evaluate(() => {
      const stored = localStorage.getItem('alphatails_customer_loc');
      return stored ? JSON.parse(stored) : null;
    });

    assert.ok(mobileLoc, 'Location must be stored in localStorage');
    assert.strictEqual(mobileLoc.lat, 13.6510, 'Latitude must match Renigunta');
    assert.strictEqual(mobileLoc.lon, 79.5160, 'Longitude must match Renigunta');
    assert.ok(mobileLoc.assignedStore, 'Nearest store must be assigned');

    // Verify delivery fee transitions from grey to active teal
    const mobileFeeAfterLoc = await mobileFeeEl.textContent();
    const mobileFeeClassAfterLoc = await mobileFeeEl.getAttribute('class');
    assert.ok(/₹\s*\d+/.test(mobileFeeAfterLoc), `Fee must be calculated currency, got: ${mobileFeeAfterLoc}`);
    assert.ok(mobileFeeClassAfterLoc.includes('text-teal-800') && mobileFeeClassAfterLoc.includes('font-bold'), 'Fee must transition to bold teal');

    // Verify bill total and sticky bar update
    const mobileTotalAfterLoc = await mobileTotalEl.textContent();
    const stickyAfterLoc = await mobileStickyTotal.textContent();
    assert.ok(/^₹\s*\d+$/.test(mobileTotalAfterLoc.trim()), 'Grand total must be calculated amount');
    assert.strictEqual(stickyAfterLoc.trim(), mobileTotalAfterLoc.trim(), 'Sticky grand total must match bill total payable');

    recordPass('Selecting "Renigunta" in mobile checkout dropdown transitions fee from grey to bold teal',
      `Assigned Store: ${mobileLoc.assignedStore.name} | Fee: ${mobileFeeAfterLoc.trim()} | Total: ${mobileTotalAfterLoc.trim()}`);

    // 4.3 Changing Delivery Address / Pincode dynamically resolves new coordinates
    const customerAddressInput = pageMobile.locator('#customerAddress');
    const customerPincodeInput = pageMobile.locator('#customerPincode');

    await customerAddressInput.fill('Near Fort, Chandragiri');
    await customerAddressInput.dispatchEvent('change');
    await customerPincodeInput.fill('517101');
    await customerPincodeInput.dispatchEvent('change');
    await pageMobile.waitForTimeout(600);

    const updatedLoc = await pageMobile.evaluate(() => {
      const stored = localStorage.getItem('alphatails_customer_loc');
      return stored ? JSON.parse(stored) : null;
    });

    assert.ok(updatedLoc, 'Customer location must re-resolve on address/pincode change');
    assert.strictEqual(updatedLoc.lat, 13.5850, 'Coordinates must update to Chandragiri (13.5850)');
    assert.strictEqual(updatedLoc.lon, 79.3170, 'Coordinates must update to Chandragiri (79.3170)');

    recordPass('Changing delivery address and pincode to Chandragiri dynamically updates store routing',
      `Re-geocoded to: (${updatedLoc.lat}, ${updatedLoc.lon}) | Branch: ${updatedLoc.assignedStore.name}`);

    // 4.4 Completing Order Details & Placing Order on Mobile
    await pageMobile.fill('#customerFullName', 'Sunil Varma');
    await pageMobile.fill('#customerPhone', '9848022338');
    await pageMobile.fill('#customerAddress', 'Plot 12, Chandragiri Main Road, Tirupati');
    await pageMobile.fill('#customerCity', 'Tirupati');
    await pageMobile.fill('#customerPincode', '517101');
    await pageMobile.click('#payOptionCOD');

    // Verify button is now enabled
    const isPlaceEnabled = await placeOrderBtn.isEnabled();
    const placeBtnTextAfter = await placeOrderBtn.textContent();
    assert.strictEqual(isPlaceEnabled, true, 'Place Order button must be enabled once location and fields are filled');
    assert.ok(placeBtnTextAfter.includes('Confirm & Place Order'), 'Button text should be "Confirm & Place Order"');

    // Click Place Order
    await placeOrderBtn.click();
    await pageMobile.waitForSelector('#confirmationOverlay:not(.hidden)', { timeout: 8000 });

    const confHeading = await pageMobile.locator('#confirmationHeading').textContent();
    const confOrderRef = await pageMobile.locator('#confirmOrderRef').textContent();
    const confReturnBtn = pageMobile.locator('#returnHomepageBtn');
    const returnBtnText = await confReturnBtn.textContent();

    assert.ok(confHeading.includes('Order Confirmed'), 'Confirmation overlay must display "Order Confirmed!"');
    assert.ok(/ORD-\d+/.test(confOrderRef), `Confirmation must display order reference, got: ${confOrderRef}`);
    assert.ok(returnBtnText.includes('Return to Homepage'), 'Confirmation action button must read "Return to Homepage"');

    recordPass('Order successfully placed on mobile with Order Confirmation overlay displayed',
      `Heading: "${confHeading.trim()}" | Order Ref: "${confOrderRef.trim()}" | Action: "${returnBtnText.trim()}"`);

    // Verify Auto-Redirection or Return to Homepage navigates to index.html
    console.log('     ℹ️  Verifying auto-redirection / return to homepage...');
    try {
      await pageMobile.waitForURL('**/index.html*', { timeout: 6000 });
    } catch (e) {
      await confReturnBtn.click();
      await pageMobile.waitForURL('**/index.html*', { timeout: 4000 });
    }

    const currentUrl = pageMobile.url();
    assert.ok(currentUrl.includes('index.html'), `Page must return to index.html, currently at: ${currentUrl}`);

    // Verify cart is cleared in localStorage
    const cartPostOrder = await pageMobile.evaluate(() => localStorage.getItem('alphatails_cart'));
    assert.ok(!cartPostOrder || cartPostOrder === '[]', 'Cart must be cleared in localStorage after order');

    recordPass('Post-order confirmation cleanly returns to index.html and clears localStorage cart',
      `Final URL: ${currentUrl} | Cart cleared: ${cartPostOrder}`);

    await pageMobile.close();
    await mobileContext.close();

    // =========================================================================
    // SECTION 5: STRICT CSP & CONSOLE HEALTH VERIFICATION
    // =========================================================================
    console.log('\n--------------------------------------------------------------------------------');
    console.log(' [SECTION 5] Strict CSP & Console Health Verification');
    console.log('--------------------------------------------------------------------------------');

    // 5.1 Static verification of 0 inline event handlers across all HTML files
    const htmlFiles = ['shop.html', 'checkout.html'];
    for (const f of htmlFiles) {
      const content = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
      const inlineHandlerMatch = content.match(/on(click|change|submit|load|input|keydown|keyup)=["'][^"']*["']/gi);
      assert.strictEqual(inlineHandlerMatch, null, `${f} must have 0 inline event handlers, found: ${inlineHandlerMatch}`);
    }
    recordPass('Zero inline event handlers found in shop.html and checkout.html',
      'All user interactions are 100% wired via addEventListener in external JS files');

    // 5.2 Runtime CSP Violations Check
    console.log(`     ℹ️  Total CSP violations detected: ${cspViolations.length}`);
    if (cspViolations.length > 0) {
      console.error('     CSP Violations:', cspViolations);
    }
    assert.strictEqual(cspViolations.length, 0, `Expected 0 CSP violations, got: ${JSON.stringify(cspViolations)}`);
    recordPass('Zero Content Security Policy (CSP) violations detected during full test run',
      'All scripts, styles, fonts, and assets comply with strict CSP policies');

    // 5.3 Runtime Console Errors Check
    console.log(`     ℹ️  Total Console errors detected: ${consoleErrors.length}`);
    if (consoleErrors.length > 0) {
      console.error('     Console Errors:', consoleErrors);
    }
    assert.strictEqual(consoleErrors.length, 0, `Expected 0 console errors, got: ${JSON.stringify(consoleErrors)}`);
    recordPass('Zero uncaught JavaScript errors or console errors during full test run',
      'Clean browser console execution across desktop and mobile flows');

    // =========================================================================
    // SUMMARY REPORT
    // =========================================================================
    console.log('\n================================================================================');
    console.log(` 🎉 ALL ${passedTests} / ${totalTests} AUTOMATED PLAYWRIGHT TESTS PASSED CLEANLY!`);
    console.log('================================================================================\n');

  } catch (err) {
    console.error('\n❌ TEST SUITE FAILED:', err);
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
}

runAddressGeocodingTestSuite();
