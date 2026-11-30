const { chromium } = require('playwright');
const assert = require('assert');

async function testDispatchLocations() {
  console.log('🚀 Running Comprehensive Multi-Store Dispatch Locations Test...');
  
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    permissions: ['geolocation'],
    geolocation: { latitude: 13.6288, longitude: 79.4192 }
  });

  const page = await context.newPage();

  const consoleErrors = [];
  page.on('console', msg => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });

  try {
    // 1. Setup Admin Mock Session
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

    console.log('--- Step 1: Navigating to admin.html ---');
    await page.goto('http://localhost:3001/admin.html', { waitUntil: 'networkidle' });

    // Verify 0 CSP errors
    const cspErrors = consoleErrors.filter(err => err.includes('Content Security Policy'));
    console.log(`✓ CSP Errors on Admin page: ${cspErrors.length}`);
    assert.strictEqual(cspErrors.length, 0, `Expected 0 CSP errors, got: ${JSON.stringify(cspErrors)}`);

    // 2. Switch to Delivery Tab
    console.log('\n--- Step 2: Switching to Delivery & KM Pricing Tab ---');
    await page.click('[data-admin-tab="delivery-tab"]');
    await page.waitForTimeout(300);

    const isDeliveryTabActive = await page.evaluate(() => {
      const tab = document.getElementById('delivery-tab');
      return tab && tab.classList.contains('active');
    });
    console.log(`✓ Delivery tab active: ${isDeliveryTabActive}`);
    assert.strictEqual(isDeliveryTabActive, true);

    // 3. Verify Dispatch Locations Section & 5 Default Branches
    console.log('\n--- Step 3: Verifying Dispatch Locations Section & 5 Default Branches ---');
    const tableRows = await page.locator('#dispatch-locations-table-body tr').count();
    console.log(`✓ Dispatch locations table rows: ${tableRows}`);
    assert.strictEqual(tableRows, 5, 'Should render exactly 5 default Tirupati branches');

    const badgeText = await page.textContent('#dispatch-count-badge');
    console.log(`✓ Counter badge: "${badgeText.trim()}"`);
    assert(badgeText.includes('5 / 5 Active'), 'Should show 5 / 5 Active');

    // Check window.getDispatchLocations()
    const activeLocations = await page.evaluate(() => window.getDispatchLocations());
    console.log(`✓ window.getDispatchLocations() returned ${activeLocations.length} locations`);
    assert.strictEqual(activeLocations.length, 5);

    const names = activeLocations.map(l => l.name);
    console.log(`✓ Branches: ${JSON.stringify(names)}`);
    assert(names.some(n => n.includes('Balaji Colony')), 'Must include Balaji Colony');
    assert(names.some(n => n.includes('Renigunta')), 'Must include Renigunta');
    assert(names.some(n => n.includes('Chandragiri')), 'Must include Chandragiri');
    assert(names.some(n => n.includes('Karakambadi')), 'Must include Karakambadi');
    assert(names.some(n => n.includes('Central')), 'Must include Tirupati Central');

    // Verify Add Button is capped / disabled when 5 locations exist
    const isAddBtnDisabled = await page.evaluate(() => {
      const btn = document.getElementById('openAddLocationModalBtn');
      return btn.disabled;
    });
    console.log(`✓ Add Button capped when 5 exist (disabled): ${isAddBtnDisabled}`);
    assert.strictEqual(isAddBtnDisabled, true);

    // 4. Test Toggling Active Status
    console.log('\n--- Step 4: Testing Active/Inactive Status Toggle ---');
    // Toggle the 2nd branch (Renigunta) to inactive
    const secondToggleBtn = page.locator('#dispatch-locations-table-body tr:nth-child(2) button[data-loc-action="toggle-active"]');
    await secondToggleBtn.click();
    await page.waitForTimeout(300);

    const activeAfterToggle = await page.evaluate(() => window.getDispatchLocations(true));
    console.log(`✓ Active locations after toggling one branch: ${activeAfterToggle.length}`);
    assert.strictEqual(activeAfterToggle.length, 4, 'Should now have 4 active branches');

    const allLocations = await page.evaluate(() => window.getDispatchLocations(false));
    assert.strictEqual(allLocations.length, 5, 'Should still have 5 configured branches');

    // Toggle it back to active
    await secondToggleBtn.click();
    await page.waitForTimeout(300);
    const activeRestored = await page.evaluate(() => window.getDispatchLocations(true));
    assert.strictEqual(activeRestored.length, 5, 'Restored to 5 active branches');

    // 5. Test Delete Branch (frees up capacity for Add)
    console.log('\n--- Step 5: Testing Delete Branch & 5-Limit Enforcement ---');
    // Override window.confirm to auto-accept
    await page.evaluate(() => { window.confirm = () => true; });
    
    // Delete the 5th branch
    const deleteBtn = page.locator('#dispatch-locations-table-body tr:nth-child(5) button[data-loc-action="delete"]');
    await deleteBtn.click();
    await page.waitForTimeout(300);

    const rowsAfterDelete = await page.locator('#dispatch-locations-table-body tr').count();
    console.log(`✓ Table rows after delete: ${rowsAfterDelete}`);
    assert.strictEqual(rowsAfterDelete, 4);

    // Add Button should now be enabled
    const isAddBtnEnabledNow = await page.evaluate(() => {
      const btn = document.getElementById('openAddLocationModalBtn');
      return !btn.disabled;
    });
    console.log(`✓ Add Button is now enabled for adding 5th branch: ${isAddBtnEnabledNow}`);
    assert.strictEqual(isAddBtnEnabledNow, true);

    // 6. Test Add New Branch Modal
    console.log('\n--- Step 6: Testing Add New Branch Modal ---');
    await page.click('#openAddLocationModalBtn');
    await page.waitForTimeout(200);

    const isModalOpen = await page.evaluate(() => {
      const m = document.getElementById('dispatch-location-modal');
      return m && m.classList.contains('show');
    });
    console.log(`✓ Location Modal Open State: ${isModalOpen}`);
    assert.strictEqual(isModalOpen, true);

    // Fill form
    await page.fill('#loc-name', 'AlphaTails Alipiri Footway Hub');
    await page.fill('#loc-address', 'Alipiri Bypass Road, Near Footway Entrance, Tirupati 517507');
    await page.fill('#loc-phone', '+91 98765 43219');
    await page.fill('#loc-lat', '13.6550');
    await page.fill('#loc-lon', '79.4050');

    // Save
    await page.click('#saveLocationBtn');
    await page.waitForTimeout(400);

    const isModalClosed = await page.evaluate(() => {
      const m = document.getElementById('dispatch-location-modal');
      return m && !m.classList.contains('show');
    });
    console.log(`✓ Location Modal Closed after save: ${isModalClosed}`);
    assert.strictEqual(isModalClosed, true);

    const rowsAfterAdd = await page.locator('#dispatch-locations-table-body tr').count();
    console.log(`✓ Table rows after adding Alipiri Hub: ${rowsAfterAdd}`);
    assert.strictEqual(rowsAfterAdd, 5);

    // 7. Test Edit Branch Modal
    console.log('\n--- Step 7: Testing Edit Branch Modal ---');
    const editBtn = page.locator('#dispatch-locations-table-body tr:nth-child(5) button[data-loc-action="edit"]');
    await editBtn.click();
    await page.waitForTimeout(200);

    const editNameVal = await page.inputValue('#loc-name');
    console.log(`✓ Edit Modal pre-populated name: "${editNameVal}"`);
    assert.strictEqual(editNameVal, 'AlphaTails Alipiri Footway Hub');

    // Update phone
    await page.fill('#loc-phone', '+91 99999 88888');
    await page.click('#saveLocationBtn');
    await page.waitForTimeout(400);

    const updatedPhoneInTable = await page.textContent('#dispatch-locations-table-body tr:nth-child(5)');
    console.log(`✓ Phone updated in table: ${updatedPhoneInTable.includes('+91 99999 88888')}`);
    assert(updatedPhoneInTable.includes('+91 99999 88888'), 'Phone should be updated in row');

    // 8. Test GPS Detection
    console.log('\n--- Step 8: Testing On-Site GPS Detection ---');
    const gpsBtn = page.locator('#dispatch-locations-table-body tr:nth-child(1) button[data-loc-action="detect-gps"]');
    await gpsBtn.click();
    await page.waitForTimeout(500);

    const noticeText = await page.textContent('#dispatchLocationsNotice');
    console.log(`✓ GPS detection notice: "${noticeText.trim()}"`);
    assert(noticeText.includes('Updated GPS coordinates'), 'Notice should confirm GPS update');

    // 9. Final CSP Check
    const finalCspErrors = consoleErrors.filter(err => err.includes('Content Security Policy'));
    console.log(`\n✓ Final CSP Violations Count: ${finalCspErrors.length}`);
    assert.strictEqual(finalCspErrors.length, 0, `Expected 0 CSP violations, got: ${JSON.stringify(finalCspErrors)}`);

    console.log('\n🎉 ALL 9 DISPATCH LOCATION SPECIFICATIONS PASSED WITH 100% SUCCESS!');
  } catch (err) {
    console.error('❌ Test Failed:', err);
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
}

testDispatchLocations();
