const { chromium } = require('playwright');
const assert = require('assert');

async function runCartAndDeliveryVerification() {
  console.log('🚀 Starting Automated Verification for Shopping Cart & Distance-Based Delivery Pricing...');
  
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    permissions: ['geolocation'],
    geolocation: { latitude: 13.6500, longitude: 79.4300 } // Near AlphaTails Clinic Tirupati (~2.6 km)
  });

  const page = await context.newPage();

  const consoleErrors = [];
  page.on('console', msg => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });

  try {
    // =========================================================================
    // STEP 1: Verify shop.html loads cleanly with Zero CSP Violations
    // =========================================================================
    console.log('\n--- Step 1: Navigating to http://localhost:3001/shop.html ---');
    await page.goto('http://localhost:3001/shop.html', { waitUntil: 'networkidle' });

    const title = await page.title();
    console.log(`✓ Page Title: "${title}"`);
    assert(title.includes('Shop Pet Accessories'), 'Title should match Shop Pet Accessories');

    const cspErrors = consoleErrors.filter(err => err.includes('Content Security Policy'));
    console.log(`✓ CSP Errors on Shop: ${cspErrors.length}`);
    assert.strictEqual(cspErrors.length, 0, `Expected 0 CSP errors, got: ${JSON.stringify(cspErrors)}`);

    // Initial cart count should be 0
    const initialBadgeText = await page.textContent('#cartCount');
    console.log(`✓ Initial Cart Badge Count: "${initialBadgeText.trim()}"`);
    assert.strictEqual(initialBadgeText.trim(), '0');

    // =========================================================================
    // STEP 2: Click "+ Add to Cart" on Product Card & Verify Quantity Display
    // =========================================================================
    console.log('\n--- Step 2: Testing "+ Add to Cart" & In-Card Quantity Indicator ---');
    
    // Find the first add to cart button
    const firstAddBtn = page.locator('[data-add-cart]').first();
    const productId = await firstAddBtn.getAttribute('data-add-cart');
    console.log(`Targeting product ID: ${productId}`);

    // Click Add to Cart
    await firstAddBtn.click();
    await page.waitForTimeout(300);

    // Verify Header Cart Count updated to 1
    const badgeAfterAdd = await page.textContent('#cartCount');
    console.log(`✓ Cart Badge Count after 1st click: "${badgeAfterAdd.trim()}"`);
    assert.strictEqual(badgeAfterAdd.trim(), '1');

    // Verify Product Card shows in-cart quantity indicator
    const cardIndicatorText = await page.textContent(`#cart-indicator-${productId}`);
    console.log(`✓ Product Card In-Cart Indicator: "${cardIndicatorText.trim()}"`);
    assert(cardIndicatorText.includes('Added (1 in cart)'), 'Card should show "Added (1 in cart)"');

    // Verify Button text changed to "+ Add More (1)"
    const btnTextAfterAdd = await firstAddBtn.textContent();
    console.log(`✓ Add Button text after 1st click: "${btnTextAfterAdd.trim()}"`);
    assert(btnTextAfterAdd.includes('Add More (1)'), 'Button text should be "+ Add More (1)"');

    // Click it again to add second quantity
    await firstAddBtn.click();
    await page.waitForTimeout(300);

    const badgeAfterSecondAdd = await page.textContent('#cartCount');
    console.log(`✓ Cart Badge Count after 2nd click: "${badgeAfterSecondAdd.trim()}"`);
    assert.strictEqual(badgeAfterSecondAdd.trim(), '2');

    const cardIndicatorAfterSecond = await page.textContent(`#cart-indicator-${productId}`);
    console.log(`✓ Product Card Indicator after 2nd click: "${cardIndicatorAfterSecond.trim()}"`);
    assert(cardIndicatorAfterSecond.includes('Added (2 in cart)'), 'Card should show "Added (2 in cart)"');

    // Check Toast notification
    const toastVisible = await page.isVisible('#shopToastBanner.show');
    const toastText = await page.textContent('#shopToastText');
    console.log(`✓ Toast Banner Triggered: ${toastVisible}, message: "${toastText}"`);

    // =========================================================================
    // STEP 3: Click Cart Button in Header & Test Slide-Over Cart Drawer
    // =========================================================================
    console.log('\n--- Step 3: Opening Slide-Over Cart Drawer ---');
    await page.click('#cartBtn');
    await page.waitForTimeout(400);

    const isDrawerOpen = await page.evaluate(() => {
      const drawer = document.getElementById('cartDrawer');
      return drawer && drawer.classList.contains('open');
    });
    console.log(`✓ Cart Drawer Open State: ${isDrawerOpen}`);
    assert.strictEqual(isDrawerOpen, true, 'Cart Drawer should have .open class');

    // Check item row in drawer
    const drawerItemCount = await page.locator('#cartItemsList .cart-item-card').count();
    console.log(`✓ Items displayed in Cart Drawer: ${drawerItemCount}`);
    assert.strictEqual(drawerItemCount, 1);

    const drawerItemQty = await page.textContent(`.cart-item-card[data-item-row="${productId}"] .cart-qty-value`);
    console.log(`✓ Drawer Item Quantity: "${drawerItemQty.trim()}"`);
    assert.strictEqual(drawerItemQty.trim(), '2');

    // Test incrementing quantity inside the drawer
    console.log('Testing "+" button inside cart drawer...');
    await page.click(`.cart-item-card[data-item-row="${productId}"] [data-change-qty="1"]`);
    await page.waitForTimeout(200);

    const drawerItemQtyAfterPlus = await page.textContent(`.cart-item-card[data-item-row="${productId}"] .cart-qty-value`);
    console.log(`✓ Quantity after clicking "+": "${drawerItemQtyAfterPlus.trim()}"`);
    assert.strictEqual(drawerItemQtyAfterPlus.trim(), '3');

    // Header badge should also be 3
    const badgeAfterDrawerPlus = await page.textContent('#cartCount');
    assert.strictEqual(badgeAfterDrawerPlus.trim(), '3');

    // =========================================================================
    // STEP 4: Test Geolocation Detection & Distance-Based Delivery Pricing
    // =========================================================================
    console.log('\n--- Step 4: Testing Geolocation Distance & Delivery Fee Calculation ---');
    
    // Click "Detect Location" button
    await page.click('#detectLocationBtn');
    await page.waitForTimeout(800);

    const locationText = await page.textContent('#locationStatusText');
    console.log(`✓ Location Status Text: "${locationText.trim()}"`);
    assert(locationText.includes('km from AlphaTails Clinic'), 'Location status should show calculated distance in km');

    // Check Delivery Fee row
    const deliveryFeeText = await page.textContent('#cartDeliveryFee');
    const grandTotalText = await page.textContent('#cartGrandTotal');
    const subtotalText = await page.textContent('#cartItemsSubtotal');
    console.log(`✓ Subtotal: ${subtotalText.trim()}`);
    console.log(`✓ Delivery Fee: ${deliveryFeeText.trim()}`);
    console.log(`✓ Grand Total: ${grandTotalText.trim()}`);

    assert(deliveryFeeText.trim() !== '₹0' || deliveryFeeText.includes('FREE'), 'Delivery fee should be computed');

    // Test Manual Distance fallback
    console.log('Testing manual distance override...');
    await page.evaluate(() => {
      const box = document.getElementById('manualDistanceBox');
      if (box) box.style.display = 'flex';
    });
    await page.fill('#manualDistanceInput', '12.5');
    await page.click('#applyManualDistanceBtn');
    await page.waitForTimeout(300);

    const manualLocationText = await page.textContent('#locationStatusText');
    console.log(`✓ Location Status after manual 12.5 km: "${manualLocationText.trim()}"`);
    assert(manualLocationText.includes('12.5 km'), 'Status should reflect 12.5 km');

    // Verify that Free Delivery applies when subtotal exceeds freeThreshold (₹999)
    const feeBeforeThresholdChange = await page.textContent('#cartDeliveryFee');
    console.log(`✓ Delivery fee is FREE because subtotal (₹4,860) >= freeThreshold (₹999): "${feeBeforeThresholdChange.trim()}"`);
    assert.strictEqual(feeBeforeThresholdChange.trim(), 'FREE');

    // Now test distance fee calculation by setting freeThreshold to 10000 in localStorage
    console.log('Testing distance fee without free threshold triggering (freeThreshold = 10000)...');
    await page.evaluate(() => {
      const box = document.getElementById('manualDistanceBox');
      if (box) box.style.display = 'flex';
      const cfg = JSON.parse(localStorage.getItem('alphatails_delivery_settings') || '{}');
      cfg.freeThreshold = 10000;
      localStorage.setItem('alphatails_delivery_settings', JSON.stringify(cfg));
    });
    // Re-apply distance
    await page.fill('#manualDistanceInput', '12.5');
    await page.click('#applyManualDistanceBtn');
    await page.waitForTimeout(300);

    const calculatedDistFee = await page.textContent('#cartDeliveryFee');
    console.log(`✓ Calculated Delivery Fee for 12.5 km (12.5 × ₹15 = ₹188): "${calculatedDistFee.trim()}"`);
    assert.strictEqual(calculatedDistFee.trim(), '₹188');

    // =========================================================================
    // STEP 5: Test Checkout Modal Integration
    // =========================================================================
    console.log('\n--- Step 5: Testing Checkout Modal & Order Placement ---');
    await page.click('#proceedToCheckoutBtn');
    await page.waitForTimeout(400);

    const isModalOpen = await page.evaluate(() => {
      const modal = document.getElementById('orderModal');
      return modal && modal.classList.contains('open');
    });
    console.log(`✓ Order Checkout Modal Open: ${isModalOpen}`);
    assert.strictEqual(isModalOpen, true);

    const modalDistanceTag = await page.textContent('#modalDistanceTag');
    const modalDeliveryTag = await page.textContent('#modalDeliveryTag');
    const modalTotalText = await page.textContent('#cTotal');
    console.log(`✓ Modal Distance Tag: "${modalDistanceTag.trim()}"`);
    console.log(`✓ Modal Delivery Tag: "${modalDeliveryTag.trim()}"`);
    console.log(`✓ Modal Total Payable: "${modalTotalText.trim()}"`);

    assert(modalDistanceTag.includes('12.5 km'));
    assert(modalDeliveryTag.includes('₹188'));

    // Fill form and place order
    await page.fill('#cName', 'Priya Sharma');
    await page.fill('#cPhone', '+91 98765 12345');
    await page.fill('#cAddress', 'Flat 402, Lotus Residency, Near New Balaji Colony');
    await page.fill('#cCity', 'Tirupati');
    await page.fill('#cPincode', '517502');

    await page.click('#placeOrderBtn');
    await page.waitForTimeout(1000);

    const orderSuccessText = await page.textContent('#orderStatusMsg');
    console.log(`✓ Order Placement Result: "${orderSuccessText.trim()}"`);
    assert(orderSuccessText.includes('Order Placed Successfully'), 'Order should be confirmed');

    // Cart should be reset to 0
    const finalCartBadge = await page.textContent('#cartCount');
    console.log(`✓ Cart Badge Count after order completion: "${finalCartBadge.trim()}"`);
    assert.strictEqual(finalCartBadge.trim(), '0');

    // =========================================================================
    // STEP 6: Test Admin Delivery Pricing Settings in admin.html
    // =========================================================================
    console.log('\n--- Step 6: Testing Admin Delivery & KM Pricing Settings ---');
    
    // Set admin mock session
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

    await page.goto('http://localhost:3001/admin.html', { waitUntil: 'networkidle' });

    // Click "Delivery & KM Pricing" tab in sidebar
    await page.click('[data-admin-tab="delivery-tab"]');
    await page.waitForTimeout(300);

    const isDeliveryTabActive = await page.evaluate(() => {
      const tab = document.getElementById('delivery-tab');
      return tab && tab.classList.contains('active');
    });
    console.log(`✓ Admin Delivery Tab Active: ${isDeliveryTabActive}`);
    assert.strictEqual(isDeliveryTabActive, true);

    // Verify initial settings are loaded into inputs
    const initialRate = await page.inputValue('#cfgRatePerKm');
    const initialBase = await page.inputValue('#cfgBaseFee');
    console.log(`✓ Admin Initial Config: Rate=₹${initialRate}/km, BaseFee=₹${initialBase}`);
    assert.strictEqual(initialRate, '15');
    assert.strictEqual(initialBase, '40');

    // Update settings: rate to 25/km, base fee to 60, free threshold to 10000
    console.log('Admin updating rate to ₹25/km, base fee to ₹60, free threshold to ₹10,000...');
    await page.fill('#cfgRatePerKm', '25');
    await page.fill('#cfgBaseFee', '60');
    await page.fill('#cfgFreeThreshold', '10000');
    await page.click('#saveDeliverySettingsBtn');
    await page.waitForTimeout(300);

    const noticeText = await page.textContent('#deliverySettingsNotice');
    console.log(`✓ Admin Save Notice: "${noticeText.trim()}"`);
    assert(noticeText.includes('Delivery Pricing Saved!'));

    // Test Admin Live Simulator with 8 km and ₹500 subtotal
    await page.fill('#simDistance', '8');
    await page.fill('#simSubtotal', '500');
    await page.waitForTimeout(200);

    const simFee = await page.textContent('#simResultFee');
    const simTotal = await page.textContent('#simResultTotal');
    console.log(`✓ Admin Simulator Result: 8 km @ ₹25/km = ${simFee.trim()}, Total = ${simTotal.trim()}`);
    assert.strictEqual(simFee.trim(), '₹200'); // 8 * 25 = 200
    assert.strictEqual(simTotal.trim(), '₹700'); // 500 + 200 = 700

    // Return to shop.html and verify that the new Admin settings (₹25/km) are in effect!
    console.log('\n--- Step 7: Verifying shop.html reflects Admin\'s new pricing (₹25/km) ---');
    await page.goto('http://localhost:3001/shop.html', { waitUntil: 'networkidle' });

    // Add 1 item
    await page.click('[data-add-cart]');
    await page.waitForTimeout(200);

    // Open drawer
    await page.click('#cartBtn');
    await page.waitForTimeout(300);

    // Apply manual distance of 10 km
    await page.evaluate(() => {
      const box = document.getElementById('manualDistanceBox');
      if (box) box.style.display = 'flex';
    });
    await page.fill('#manualDistanceInput', '10');
    await page.click('#applyManualDistanceBtn');
    await page.waitForTimeout(300);

    const shopDelFee = await page.textContent('#cartDeliveryFee');
    console.log(`✓ Shop delivery fee for 10 km under admin's new ₹25/km rate: "${shopDelFee.trim()}"`);
    assert.strictEqual(shopDelFee.trim(), '₹250'); // 10 * 25 = 250!

    console.log('\n🎉 ALL 7 TEST STAGES PASSED FLAWLESSLY WITH 100% SUCCESS!');
  } catch (error) {
    console.error('\n❌ TEST FAILED:', error);
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
}

runCartAndDeliveryVerification();
