const { chromium } = require('playwright');

async function testCheckout() {
  console.log('--- STARTING PLAYWRIGHT CHECKOUT TEST ---');
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 375, height: 812 },
    geolocation: { latitude: 13.6300, longitude: 79.4200 },
    permissions: ['geolocation']
  });

  const page = await context.newPage();

  const consoleErrors = [];
  const cspViolations = [];

  page.on('console', msg => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });

  page.on('response', response => {
    if (response.status() >= 400) {
      console.log(`[HTTP ${response.status()}] ${response.request().method()} ${response.url()}`);
    }
  });

  page.on('pageerror', err => {
    cspViolations.push(err.message);
  });

  // 1. Seed localStorage before navigation
  await page.goto('http://localhost:3001/shop.html');
  await page.evaluate(() => {
    const testCart = [
      {
        id: "prod-1",
        name: "AlphaTails Tactical No-Pull Reflective Dog Harness",
        price: 699,
        qty: 2,
        image: "https://images.unsplash.com/photo-1583511655857-d19b40a7a54e?auto=format&fit=crop&w=600&q=80"
      },
      {
        id: "prod-2",
        name: "Natural Neem & Oatmeal Anti-Tick Pet Shampoo (500ml)",
        price: 380,
        qty: 1,
        image: "https://images.unsplash.com/photo-1516734212186-a967f81ad0d7?auto=format&fit=crop&w=600&q=80"
      }
    ];
    localStorage.setItem('alphatails_cart', JSON.stringify(testCart));
    localStorage.removeItem('alphatails_customer_loc');
  });

  // 2. Navigate to checkout.html
  console.log('Navigating to http://localhost:3001/checkout.html...');
  await page.goto('http://localhost:3001/checkout.html');
  await page.waitForLoadState('networkidle');

  // 3. Verify Order Items
  const itemsCountText = await page.textContent('#itemsCountBadge');
  console.log('Items Count Badge:', itemsCountText);
  if (!itemsCountText.includes('3 items')) {
    throw new Error(`Expected 3 items in cart badge, got: ${itemsCountText}`);
  }

  const subtotalText = await page.textContent('#billItemsSubtotal');
  console.log('Subtotal Text:', subtotalText);
  if (!subtotalText.includes('1778')) {
    throw new Error(`Expected subtotal ₹1778 (699*2 + 380), got: ${subtotalText}`);
  }

  // 4. Verify Assigned Dispatch Store Card
  const storeName = await page.textContent('#assignedStoreName');
  console.log('Assigned Store Name:', storeName);
  if (!storeName || !storeName.includes('AlphaTails')) {
    throw new Error(`Expected assigned store name, got: ${storeName}`);
  }

  // 5. Verify NO "per km" or "₹15/km" in page text
  const bodyText = await page.innerText('body');
  if (bodyText.includes('per km') || bodyText.includes('₹15/km') || bodyText.includes('@ ₹15/km')) {
    throw new Error('FAILED: Found per-km rate displayed in customer facing text!');
  }
  console.log('VERIFIED: No per-km text present on checkout page.');

  // 6. Test "Detect My Location" button
  console.log('Testing GPS location detection...');
  await page.click('#detectLocationBtn');
  await page.waitForTimeout(1000);

  const deliveryFeeText = await page.textContent('#billDeliveryFee');
  console.log('Delivery Fee after GPS detection:', deliveryFeeText);
  if (!deliveryFeeText.startsWith('₹') && deliveryFeeText !== 'FREE') {
    throw new Error(`Expected calculated delivery fee, got: ${deliveryFeeText}`);
  }

  // 6b. Test Nearest Store Selection when coordinates are near Renigunta Hub
  console.log('Testing nearest store selection with Renigunta coordinates...');
  await page.evaluate(() => {
    // Simulate Renigunta coordinates (13.6510, 79.5160)
    customerLocation = {
      lat: 13.6510,
      lon: 79.5160,
      distanceKm: null,
      isManual: false,
      assignedStore: null
    };
    const nearest = findNearestStore(13.6510, 79.5160);
    customerLocation.assignedStore = nearest;
    customerLocation.distanceKm = nearest.distanceKm;
    renderAssignedStore();
    renderBillBreakdown();
  });
  await page.waitForTimeout(500);

  const reniguntaStoreName = await page.textContent('#assignedStoreName');
  console.log('Store name for Renigunta location:', reniguntaStoreName);
  if (!reniguntaStoreName.includes('Renigunta')) {
    throw new Error(`Expected nearest store to be Renigunta Hub, got: ${reniguntaStoreName}`);
  }

  const grandTotalText = await page.textContent('#billTotalAmount');
  console.log('Grand Total after GPS detection:', grandTotalText);
  if (!grandTotalText.startsWith('₹')) {
    throw new Error(`Expected calculated grand total, got: ${grandTotalText}`);
  }

  // 7. Verify Sticky Bottom Bar
  const stickyTotal = await page.textContent('#stickyGrandTotal');
  console.log('Sticky Bottom Total:', stickyTotal);
  if (stickyTotal !== grandTotalText) {
    throw new Error(`Sticky total ${stickyTotal} does not match bill total ${grandTotalText}`);
  }

  // 8. Test Filling Details & Placing Order
  console.log('Filling customer details form...');
  await page.fill('#customerFullName', 'Sneha Reddy');
  await page.fill('#customerPhone', '+91 98765 12345');
  await page.fill('#customerAddress', 'Flat 402, Sri Krishna Heights, Near ISKCON Temple');
  await page.fill('#customerCity', 'Tirupati');
  await page.fill('#customerPincode', '517507');

  // Select UPI payment option
  await page.click('#payOptionUPI');
  const upiActive = await page.$eval('#payOptionUPI', el => el.classList.contains('active'));
  console.log('UPI payment active:', upiActive);

  // Click Confirm & Place Order
  console.log('Placing order...');
  await page.click('#placeOrderBtn');
  await page.waitForTimeout(1500);

  // Verify Order Confirmation Overlay
  const isOverlayVisible = await page.$eval('#confirmationOverlay', el => !el.classList.contains('hidden'));
  console.log('Order confirmation overlay visible:', isOverlayVisible);
  if (!isOverlayVisible) {
    throw new Error('Order confirmation overlay was not displayed!');
  }

  const orderRef = await page.textContent('#confirmOrderRef');
  console.log('Order Reference:', orderRef);
  if (!orderRef.startsWith('ORD-')) {
    throw new Error(`Invalid order reference: ${orderRef}`);
  }

  // Verify Cart Cleared
  const cartStorage = await page.evaluate(() => localStorage.getItem('alphatails_cart'));
  console.log('LocalStorage cart after order:', cartStorage);
  if (cartStorage !== '[]') {
    throw new Error(`Expected cart to be cleared, got: ${cartStorage}`);
  }

  // Verify Orders Backup
  const localOrders = await page.evaluate(() => JSON.parse(localStorage.getItem('alphatails_orders') || '[]'));
  console.log('LocalStorage orders count:', localOrders.length);
  if (localOrders.length === 0 || localOrders[0].order_ref !== orderRef.trim()) {
    throw new Error('Order not backed up to alphatails_orders in localStorage');
  }

  // Check CSP violations & errors
  console.log('Console Errors:', consoleErrors);
  console.log('CSP Violations:', cspViolations);

  if (consoleErrors.length > 0 || cspViolations.length > 0) {
    throw new Error(`Encountered errors: ${JSON.stringify({ consoleErrors, cspViolations })}`);
  }

  console.log('--- ALL MOBILE CHECKOUT CHECKS PASSED SUCCESSFULLY! ---');
  await browser.close();
}

testCheckout().catch(err => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
