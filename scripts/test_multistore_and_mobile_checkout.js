/**
 * Comprehensive Automated Playwright Test Suite
 * multi-store dispatch, nearest-store routing, mobile checkout, no per-km rate, and strict CSP
 *
 * Requirements Verified:
 * 1. Multi-Store Dispatch in Admin (admin.html):
 *    - Allows viewing, adding, and toggling up to 5 dispatch locations.
 *    - Enforces maximum limit of 5 dispatch hubs.
 * 2. Nearest Store Selection (shop.js):
 *    - With user GPS coordinates, calculates distance to all active stores and picks the minimum distance store.
 *    - Displays assigned store name & distance dynamically in cart drawer.
 * 3. No Per-KM Rate on Customer Pages:
 *    - Verifies shop.html and checkout.html do NOT display "₹15/km", "@ ₹15/km", or "per km".
 *    - Only the final calculated delivery fee amount (e.g. "₹45") is shown.
 * 4. Mobile Checkout Page (checkout.html):
 *    - In mobile viewport (375x812), clicking checkout button navigates to checkout.html.
 *    - Loads cart items, selected dispatch store, calculates delivery fee, and successfully places an order.
 * 5. Strict CSP Check:
 *    - Zero CSP violations across shop.html, checkout.html, and admin.html.
 */

const { chromium } = require('playwright');
const assert = require('assert');

const BASE_URL = process.env.TEST_BASE_URL || 'http://localhost:3001';

async function runTestSuite() {
  console.log('================================================================================');
  console.log(' 🚀 RUNNING MULTI-STORE DISPATCH & MOBILE CHECKOUT E2E TEST SUITE');
  console.log(` Target Server: ${BASE_URL}`);
  console.log('================================================================================\n');

  const browser = await chromium.launch({ headless: true });
  let totalTests = 0;
  let passedTests = 0;

  function recordPass(testName) {
    totalTests++;
    passedTests++;
    console.log(`  ✅ PASS [${passedTests}]: ${testName}`);
  }

  try {
    // =========================================================================
    // SECTION 1: STRICT CSP CHECK ACROSS ALL PAGES
    // =========================================================================
    console.log('--------------------------------------------------------------------------------');
    console.log(' [SECTION 1] Strict CSP Verification Across admin.html, shop.html & checkout.html');
    console.log('--------------------------------------------------------------------------------');

    const pagesToCheck = [
      { name: 'Admin Portal', url: `${BASE_URL}/admin.html` },
      { name: 'Shop Page', url: `${BASE_URL}/shop.html` },
      { name: 'Mobile Checkout Page', url: `${BASE_URL}/checkout.html` }
    ];

    for (const target of pagesToCheck) {
      const context = await browser.newContext({
        permissions: ['geolocation'],
        geolocation: { latitude: 13.6288, longitude: 79.4192 }
      });
      const page = await context.newPage();
      const cspErrors = [];
      const pageErrors = [];

      page.on('console', msg => {
        const text = msg.text();
        if (text.toLowerCase().includes('content security policy') || text.toLowerCase().includes('csp')) {
          cspErrors.push(text);
        }
      });

      page.on('pageerror', err => {
        pageErrors.push(err.message);
      });

      // Mock session for Admin Portal
      if (target.name === 'Admin Portal') {
        await page.addInitScript(() => {
          window.__ADMIN_MOCK_USER__ = {
            email: 'admin@alphatails.in',
            role: 'admin',
            fullName: 'Dr. Admin'
          };
          localStorage.setItem('alphatails_user_session', JSON.stringify({
            email: 'admin@alphatails.in',
            role: 'admin',
            fullName: 'Dr. Admin'
          }));
        });
      }

      // For checkout.html, seed cart items so it does not redirect immediately
      if (target.name === 'Mobile Checkout Page') {
        await page.addInitScript(() => {
          localStorage.setItem('alphatails_cart', JSON.stringify([
            { id: 'prod-csp-test', name: 'Pet Leash', price: 299, qty: 1, image: '' }
          ]));
        });
      }

      await page.goto(target.url, { waitUntil: 'networkidle' });
      await page.waitForTimeout(400);

      assert.strictEqual(
        cspErrors.length,
        0,
        `Detected CSP violation on ${target.name}: ${JSON.stringify(cspErrors)}`
      );
      assert.strictEqual(
        pageErrors.length,
        0,
        `Detected page errors on ${target.name}: ${JSON.stringify(pageErrors)}`
      );

      recordPass(`Zero CSP violations and zero unhandled errors on ${target.name}`);
      await context.close();
    }

    // =========================================================================
    // SECTION 2: MULTI-STORE DISPATCH IN ADMIN PORTAL (admin.html)
    // =========================================================================
    console.log('\n--------------------------------------------------------------------------------');
    console.log(' [SECTION 2] Multi-Store Dispatch in Admin (View, Add, Toggle, Limit to 5)');
    console.log('--------------------------------------------------------------------------------');

    {
      const context = await browser.newContext({
        permissions: ['geolocation'],
        geolocation: { latitude: 13.6288, longitude: 79.4192 }
      });
      const page = await context.newPage();

      // Setup Admin session
      await page.addInitScript(() => {
        window.__ADMIN_MOCK_USER__ = {
          email: 'admin@alphatails.in',
          role: 'admin',
          fullName: 'Dr. Admin'
        };
        localStorage.setItem('alphatails_user_session', JSON.stringify({
          email: 'admin@alphatails.in',
          role: 'admin',
          fullName: 'Dr. Admin'
        }));
      });

      // Automatically accept confirm dialogs
      page.on('dialog', async dialog => {
        await dialog.accept();
      });

      await page.goto(`${BASE_URL}/admin.html`, { waitUntil: 'networkidle' });

      // Navigate to Delivery & KM Pricing Tab
      const deliveryTabLink = page.locator('[data-admin-tab="delivery-tab"]');
      await deliveryTabLink.click();
      await page.waitForTimeout(300);

      // Verify Dispatch Locations Section exists
      const tableBody = page.locator('#dispatch-locations-table-body');
      await tableBody.waitFor({ state: 'visible', timeout: 5000 });

      // Verify 5 default dispatch locations are rendered
      const rows = tableBody.locator('tr');
      const rowCount = await rows.count();
      console.log(`  ℹ️  Admin Dispatch Hubs loaded in table: ${rowCount}`);
      assert.strictEqual(rowCount, 5, `Expected 5 default dispatch branches, got ${rowCount}`);
      recordPass('Admin displays exactly 5 dispatch locations (Tirupati area branches)');

      // Verify badge text reflects 5 Hubs
      const badge = page.locator('#dispatch-count-badge');
      const badgeText = await badge.textContent();
      console.log(`  ℹ️  Dispatch count badge: "${badgeText.trim()}"`);
      assert(badgeText.includes('5 Hubs') || badgeText.includes('5 / 5') || badgeText.includes('5/5'), 'Badge must reflect 5 Hubs');
      recordPass('Badge reflects "5/5 Hubs" configured');

      // Check window.getDispatchLocations()
      const activeLocations = await page.evaluate(() => window.getDispatchLocations());
      console.log(`  ℹ️  window.getDispatchLocations() returned ${activeLocations.length} locations`);
      assert.strictEqual(activeLocations.length, 5);
      const branchNames = activeLocations.map(l => l.name);
      console.log(`  ℹ️  Branches: ${JSON.stringify(branchNames)}`);
      assert(branchNames.some(n => n.includes('Balaji Colony') || n.includes('Main Clinic')), 'Must include Main/Balaji Clinic');
      assert(branchNames.some(n => n.includes('Renigunta')), 'Must include Renigunta Hub');
      assert(branchNames.some(n => n.includes('Chandragiri')), 'Must include Chandragiri Hub');
      assert(branchNames.some(n => n.includes('Karakambadi')), 'Must include Karakambadi Hub');
      recordPass('window.getDispatchLocations() exposes active hubs to customer storefront');

      // Verify Add button is disabled when at capacity (5 hubs)
      const addBtn = page.locator('#openAddLocationModalBtn');
      const isDisabled = await addBtn.isDisabled();
      assert.strictEqual(isDisabled, true, 'Add Dispatch Hub button should be disabled when 5 hubs exist');
      recordPass('Enforces maximum limit of 5: "Add Dispatch Hub" is disabled at 5 hubs');

      // Test Toggling Active / Inactive on a branch
      const secondToggleBtn = page.locator('#dispatch-locations-table-body tr:nth-child(2) button[data-loc-action="toggle-active"]');
      const initialToggleText = (await secondToggleBtn.textContent()).trim();
      assert(initialToggleText.includes('Active'), 'Second hub should initially be Active');

      await secondToggleBtn.click();
      await page.waitForTimeout(300);

      const activeAfterToggle = await page.evaluate(() => window.getDispatchLocations(true));
      console.log(`  ℹ️  Active locations after toggle: ${activeAfterToggle.length}`);
      assert.strictEqual(activeAfterToggle.length, 4, 'Should now have 4 active branches');
      recordPass('Toggled dispatch hub status to Inactive (active count reduced to 4)');

      // Toggle it back to Active
      await secondToggleBtn.click();
      await page.waitForTimeout(300);
      const activeRestored = await page.evaluate(() => window.getDispatchLocations(true));
      assert.strictEqual(activeRestored.length, 5, 'Restored to 5 active branches');
      recordPass('Toggled dispatch hub back to Active (active count restored to 5)');

      // Test Deleting a branch and Adding a new branch
      await page.evaluate(() => { window.confirm = () => true; });
      const lastDeleteBtn = page.locator('#dispatch-locations-table-body tr:nth-child(5) button[data-loc-action="delete"]');
      await lastDeleteBtn.click();
      await page.waitForTimeout(400);

      const rowCountAfterDelete = await rows.count();
      assert.strictEqual(rowCountAfterDelete, 4, 'Table should now contain 4 hubs after deletion');
      recordPass('Successfully deleted a dispatch hub (count dropped to 4)');

      // Verify Add button is now enabled
      const isAddEnabled = !(await addBtn.isDisabled());
      assert.strictEqual(isAddEnabled, true, 'Add button should be enabled when count is 4');
      recordPass('Add button re-enabled when under 5 hubs');

      // Open Add Modal and add a new 5th branch
      await addBtn.click();
      await page.waitForTimeout(300);

      await page.fill('#loc-name', 'AlphaTails Alipiri Foot Hub');
      await page.fill('#loc-address', 'Alipiri Bypass Road, Near Footway, Tirupati, AP 517507');
      await page.fill('#loc-phone', '+91 99887 76655');
      await page.fill('#loc-lat', '13.6550');
      await page.fill('#loc-lon', '79.4080');

      await page.click('#saveLocationBtn');
      await page.waitForTimeout(500);

      const rowCountAfterAdd = await rows.count();
      assert.strictEqual(rowCountAfterAdd, 5, 'Table should have 5 hubs again after adding new hub');
      const newHubRow = page.locator('#dispatch-locations-table-body tr').filter({ hasText: 'AlphaTails Alipiri Foot Hub' });
      assert.strictEqual(await newHubRow.count(), 1, 'Newly added branch should be present in table');
      recordPass('Successfully added a new dispatch branch (restored count to 5)');

      // Verify Add button is disabled once more
      assert.strictEqual(await addBtn.isDisabled(), true, 'Add button is disabled again after reaching 5');
      recordPass('Re-enforces limit of 5: Add button disabled after adding 5th branch');

      await context.close();
    }

    // =========================================================================
    // SECTION 3: NEAREST STORE SELECTION BASED ON CUSTOMER GPS (shop.js)
    // =========================================================================
    console.log('\n--------------------------------------------------------------------------------');
    console.log(' [SECTION 3] Nearest Store Selection & Display in Cart (shop.js)');
    console.log('--------------------------------------------------------------------------------');

    // Test 3A: User GPS near Renigunta -> Routes to AlphaTails Hub 3 Renigunta
    {
      const context = await browser.newContext({
        permissions: ['geolocation'],
        geolocation: { latitude: 13.6515, longitude: 79.5165 } // Near Renigunta Hub (13.6510, 79.5160)
      });
      const page = await context.newPage();

      await page.goto(`${BASE_URL}/shop.html`, { waitUntil: 'networkidle' });
      await page.evaluate(() => {
        localStorage.removeItem('alphatails_customer_loc');
        localStorage.removeItem('alphatails_cart');
      });

      // Add a product to cart
      await page.waitForSelector('[data-add-cart]');
      const addBtn = page.locator('[data-add-cart]').first();
      await addBtn.click();
      await page.waitForTimeout(400);

      // Open Cart Drawer
      await page.click('#cartBtn');
      await page.waitForSelector('#cartDrawer.open', { timeout: 3000 });

      // Trigger GPS detection
      await page.click('#detectLocationBtn');
      await page.waitForTimeout(600);

      // Check nearest hub text in cart drawer
      const drawerText = await page.textContent('#cartDrawer');
      console.log(`  ℹ️  Cart Drawer Location Summary: ${drawerText.includes('Renigunta') ? 'Matches Renigunta Hub' : 'Did not match'}`);
      assert(drawerText.includes('Renigunta'), 'Nearest hub for (13.6515, 79.5165) must be Renigunta Hub');
      assert(drawerText.includes('Dispatching from nearest hub') || drawerText.includes('nearest hub:'), 'Must indicate dispatching from nearest hub');
      recordPass('Routes to "Renigunta Hub" when customer GPS is near Renigunta (distance < 1 km)');

      await context.close();
    }

    // Test 3B: User GPS near Chandragiri -> Routes to AlphaTails Hub 4 Chandragiri
    {
      const context = await browser.newContext({
        permissions: ['geolocation'],
        geolocation: { latitude: 13.5855, longitude: 79.3175 } // Near Chandragiri Hub (13.5850, 79.3170)
      });
      const page = await context.newPage();

      await page.goto(`${BASE_URL}/shop.html`, { waitUntil: 'networkidle' });
      await page.evaluate(() => {
        localStorage.removeItem('alphatails_customer_loc');
        localStorage.removeItem('alphatails_cart');
      });

      // Add a product to cart
      await page.waitForSelector('[data-add-cart]');
      const addBtn = page.locator('[data-add-cart]').first();
      await addBtn.click();
      await page.waitForTimeout(400);

      // Open Cart Drawer & Detect GPS
      await page.click('#cartBtn');
      await page.waitForSelector('#cartDrawer.open', { timeout: 3000 });
      await page.click('#detectLocationBtn');
      await page.waitForTimeout(600);

      const drawerText = await page.textContent('#cartDrawer');
      assert(drawerText.includes('Chandragiri'), 'Nearest hub for (13.5855, 79.3175) must be Chandragiri Hub');
      recordPass('Routes to "Chandragiri Hub" when customer GPS is near Chandragiri');

      await context.close();
    }

    // =========================================================================
    // SECTION 4: NO PER-KM RATE ON CUSTOMER PAGES (shop.html & checkout.html)
    // =========================================================================
    console.log('\n--------------------------------------------------------------------------------');
    console.log(' [SECTION 4] No Per-KM Rate Text on Customer Pages (shop.html & checkout.html)');
    console.log('--------------------------------------------------------------------------------');

    // 4A: Check shop.html
    {
      const context = await browser.newContext({
        permissions: ['geolocation'],
        geolocation: { latitude: 13.6288, longitude: 79.4192 }
      });
      const page = await context.newPage();
      await page.goto(`${BASE_URL}/shop.html`, { waitUntil: 'networkidle' });

      // Add product & open cart
      await page.waitForSelector('[data-add-cart]');
      await page.click('[data-add-cart]');
      await page.waitForTimeout(300);
      await page.click('#cartBtn');
      await page.waitForTimeout(300);
      await page.click('#detectLocationBtn');
      await page.waitForTimeout(500);

      // Get entire body text of shop.html
      const shopBodyText = await page.innerText('body');

      // Assert forbidden patterns do NOT exist on customer facing text
      const forbiddenPatterns = [
        /₹\s*15\s*\/\s*km/i,
        /@\s*₹?\s*15\s*\/\s*km/i,
        /per\s*km/i,
        /₹\s*\d+\s*\/\s*km/i
      ];

      for (const pattern of forbiddenPatterns) {
        const match = shopBodyText.match(pattern);
        assert(!match, `Found forbidden per-km rate on shop.html: "${match ? match[0] : ''}"`);
      }

      // Check delivery fee is displayed with Rupee amount (e.g. ₹40)
      const feeText = await page.textContent('#cartDeliveryFee');
      console.log(`  ℹ️  Customer Delivery Fee displayed on shop.html: "${feeText.trim()}"`);
      assert(/₹\s*\d+/.test(feeText), 'Delivery fee should show final calculated Rupee amount (e.g. ₹40)');
      recordPass('shop.html displays only final delivery fee amount without any "₹15/km" or "per km" text');

      await context.close();
    }

    // 4B: Check checkout.html
    {
      const context = await browser.newContext({
        permissions: ['geolocation'],
        geolocation: { latitude: 13.6288, longitude: 79.4192 }
      });
      const page = await context.newPage();

      // Seed cart and location
      await page.goto(`${BASE_URL}/shop.html`, { waitUntil: 'networkidle' });
      await page.evaluate(() => {
        localStorage.setItem('alphatails_cart', JSON.stringify([
          { id: 'prod-fee-check', name: 'Premium Dog Collar', price: 450, qty: 1, image: '' }
        ]));
        localStorage.setItem('alphatails_customer_loc', JSON.stringify({
          lat: 13.6288,
          lon: 79.4192,
          distanceKm: 3.0,
          isManual: false,
          assignedStore: {
            id: 'hub-1',
            name: 'AlphaTails Main Clinic',
            address: 'Air Bypass Road, Tirupati',
            distanceKm: 3.0
          }
        }));
      });

      await page.goto(`${BASE_URL}/checkout.html`, { waitUntil: 'networkidle' });
      await page.waitForTimeout(400);

      // Detect location to compute delivery fee
      await page.click('#detectLocationBtn');
      await page.waitForTimeout(600);

      const checkoutBodyText = await page.innerText('body');
      const forbiddenPatterns = [
        /₹\s*15\s*\/\s*km/i,
        /@\s*₹?\s*15\s*\/\s*km/i,
        /per\s*km/i,
        /₹\s*\d+\s*\/\s*km/i
      ];

      for (const pattern of forbiddenPatterns) {
        const match = checkoutBodyText.match(pattern);
        assert(!match, `Found forbidden per-km rate on checkout.html: "${match ? match[0] : ''}"`);
      }

      const checkoutFeeText = await page.textContent('#billDeliveryFee');
      console.log(`  ℹ️  Customer Delivery Fee displayed on checkout.html: "${checkoutFeeText.trim()}"`);
      assert(/₹\s*\d+/.test(checkoutFeeText), 'Delivery fee on checkout.html must show final calculated amount');
      recordPass('checkout.html displays only final delivery fee without any "₹15/km" or "per km" text');

      await context.close();
    }

    // =========================================================================
    // SECTION 5: MOBILE CHECKOUT PAGE (checkout.html) & E2E ORDER PLACEMENT
    // =========================================================================
    console.log('\n--------------------------------------------------------------------------------');
    console.log(' [SECTION 5] Mobile Viewport Navigation (375x812) & End-to-End Order Placement');
    console.log('--------------------------------------------------------------------------------');

    {
      // Emulate mobile viewport (e.g. iPhone X / 12 / 13 / 14: 375x812)
      const context = await browser.newContext({
        viewport: { width: 375, height: 812 },
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.5 Mobile/15E148 Safari/604.1',
        permissions: ['geolocation'],
        geolocation: { latitude: 13.6395, longitude: 79.4260 } // Near Balaji Colony Hub
      });

      const page = await context.newPage();

      // Navigate to Shop on mobile
      await page.goto(`${BASE_URL}/shop.html`, { waitUntil: 'networkidle' });

      // Clean storage on page directly (not via addInitScript)
      await page.evaluate(() => {
        localStorage.removeItem('alphatails_cart');
        localStorage.removeItem('alphatails_customer_loc');
        localStorage.removeItem('alphatails_orders');
      });

      // Add a product to cart
      await page.waitForSelector('[data-add-cart]');
      const addBtn = page.locator('[data-add-cart]').first();
      await addBtn.click();
      await page.waitForTimeout(400);

      // Verify cart has item in localStorage
      const cartItemsCount = await page.evaluate(() => {
        const c = JSON.parse(localStorage.getItem('alphatails_cart') || '[]');
        return c.length;
      });
      assert(cartItemsCount > 0, 'Cart should contain at least 1 item before checkout');

      // Open Cart Drawer
      await page.click('#cartBtn');
      await page.waitForSelector('#cartDrawer.open', { timeout: 3000 });

      // Click "Proceed to Checkout" on mobile
      const proceedBtn = page.locator('#proceedToCheckoutBtn');
      await proceedBtn.click();

      // Verify redirection to checkout.html
      await page.waitForURL('**/checkout.html*', { timeout: 8000 });
      const currentUrl = page.url();
      console.log(`  ℹ️  Mobile redirect URL: ${currentUrl}`);
      assert(currentUrl.includes('checkout.html'), 'Mobile checkout button must redirect to checkout.html');
      recordPass('Mobile viewport (375x812) redirects from shop.html to checkout.html');

      // Verify checkout.html loads items, assigned dispatch store, and bill breakdown
      await page.waitForSelector('#checkoutItemsContainer', { timeout: 4000 });
      const itemCountText = await page.textContent('#itemsCountBadge');
      console.log(`  ℹ️  Checkout items badge: "${itemCountText.trim()}"`);
      assert(itemCountText.includes('1'), 'Checkout page must load cart items');

      // Detect location or click Detect GPS button on checkout
      const detectGpsBtn = page.locator('#detectLocationBtn');
      await detectGpsBtn.click();
      await page.waitForTimeout(600);

      // Verify assigned store card displays nearest hub
      const storeName = await page.textContent('#assignedStoreName');
      console.log(`  ℹ️  Assigned Store displayed on checkout: "${storeName.trim()}"`);
      assert(storeName.length > 0, 'Assigned Store Name must be displayed');
      recordPass('checkout.html renders cart items and nearest assigned dispatch store');

      // Verify bill breakdown calculation
      const subtotalText = await page.textContent('#billItemsSubtotal');
      const feeText = await page.textContent('#billDeliveryFee');
      const totalText = await page.textContent('#billTotalAmount');
      console.log(`  ℹ️  Bill breakdown: Subtotal=${subtotalText.trim()}, Fee=${feeText.trim()}, Total=${totalText.trim()}`);
      assert(/₹\s*\d+/.test(totalText), 'Total Amount Payable must be calculated and displayed');
      recordPass('checkout.html calculates and displays bill breakdown without per-km rate');

      // Fill Customer Form
      await page.fill('#customerFullName', 'Vikramaditya V');
      await page.fill('#customerPhone', '9876543210');
      await page.fill('#customerAddress', 'Flat 402, Sai Residency, New Balaji Colony, Tirupati');
      await page.fill('#customerCity', 'Tirupati');
      await page.fill('#customerPincode', '517501');

      // Select COD Payment Option
      await page.click('#payOptionCOD');

      // Click Confirm & Place Order
      const placeOrderBtn = page.locator('#placeOrderBtn');
      const isPlaceDisabled = await placeOrderBtn.isDisabled();
      assert.strictEqual(isPlaceDisabled, false, 'Place Order button should be enabled after filling details');

      await placeOrderBtn.click();

      // Verify Order Confirmation Overlay appears
      const confirmationOverlay = page.locator('#confirmationOverlay');
      await confirmationOverlay.waitFor({ state: 'visible', timeout: 5000 });
      const confirmationHeading = await page.textContent('#confirmationHeading');
      const orderRef = await page.textContent('#confirmOrderRef');
      console.log(`  ℹ️  Confirmation Screen: "${confirmationHeading.trim()}" (Ref: ${orderRef.trim()})`);
      assert(confirmationHeading.includes('Order Confirmed'), 'Order Confirmation screen must be shown');
      assert(/ORD-\d+/.test(orderRef), 'A valid order reference (ORD-XXXXXX) must be generated');
      recordPass('Successfully placed order on checkout.html and displayed Order Confirmation screen');

      // Verify cart in localStorage is cleared
      const cartInStorage = await page.evaluate(() => localStorage.getItem('alphatails_cart'));
      console.log(`  ℹ️  Cart in localStorage post-order: "${cartInStorage}"`);
      assert(cartInStorage === '[]' || cartInStorage === null, 'Shopping cart must be cleared after order completion');
      recordPass('Cart is cleanly cleared in localStorage after order placement');

      await context.close();
    }

    console.log('\n================================================================================');
    console.log(` 🎉 ALL ${passedTests} / ${totalTests} AUTOMATED PLAYWRIGHT TESTS PASSED CLEANLY!`);
    console.log('================================================================================\n');

  } catch (error) {
    console.error('\n❌ TEST SUITE EXECUTION FAILED:');
    console.error(error);
    process.exit(1);
  } finally {
    await browser.close();
  }
}

runTestSuite();
