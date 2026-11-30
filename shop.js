// shop.js - AlphaTails Pet Store & Distance-Based Delivery Engine
let activeCategory = "all";
let searchQuery = "";
let sortMode = "featured";
let cartItems = []; // Current cart items
let dynamicProducts = [];

// Default AlphaTails Delivery & Location Settings (Tirupati Base Clinic)
const DEFAULT_DELIVERY_CONFIG = {
  ratePerKm: 15,
  baseFee: 40,            // ₹40 minimum delivery charge
  freeThreshold: 0,       // 0 = Disabled by default
  storeLat: 13.6288,      // AlphaTails Main Clinic, Tirupati (13.6288° N, 79.4192° E)
  storeLon: 79.4192,
  storeAddress: "Air Bypass Road, Near New Balaji Colony, Tirupati, Andhra Pradesh 517502",
  storeName: "AlphaTails Main Clinic",
  maxRadiusKm: 50
};

// 5 Default Tirupati Dispatch Hubs
const DEFAULT_DISPATCH_LOCATIONS = [
  {
    id: "hub-1",
    name: "AlphaTails Main Clinic",
    lat: 13.6288,
    lon: 79.4192,
    address: "Air Bypass Road, Near New Balaji Colony, Tirupati, Andhra Pradesh 517502",
    active: true
  },
  {
    id: "hub-2",
    name: "AlphaTails Hub 2 Balaji Colony",
    lat: 13.6395,
    lon: 79.4260,
    address: "Balaji Colony, Tirupati, Andhra Pradesh 517501",
    active: true
  },
  {
    id: "hub-3",
    name: "AlphaTails Hub 3 Renigunta",
    lat: 13.6510,
    lon: 79.5160,
    address: "Renigunta Road, Tirupati, Andhra Pradesh 517520",
    active: true
  },
  {
    id: "hub-4",
    name: "AlphaTails Hub 4 Chandragiri",
    lat: 13.5850,
    lon: 79.3170,
    address: "Chandragiri Main Rd, Tirupati, Andhra Pradesh 517101",
    active: true
  },
  {
    id: "hub-5",
    name: "AlphaTails Hub 5 Karakambadi",
    lat: 13.6620,
    lon: 79.4480,
    address: "Karakambadi Road, Tirupati, Andhra Pradesh 517507",
    active: true
  }
];

// Customer Location State
let customerLocation = {
  lat: null,
  lon: null,
  distanceKm: null,
  isManual: false,
  assignedStore: null
};

function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

// Fetch Admin Delivery Configuration from LocalStorage
function getDeliveryConfig() {
  try {
    const saved = localStorage.getItem('alphatails_delivery_settings');
    if (saved) {
      return { ...DEFAULT_DELIVERY_CONFIG, ...JSON.parse(saved) };
    }
  } catch (err) {
    console.warn('Error reading delivery config:', err);
  }
  return DEFAULT_DELIVERY_CONFIG;
}

// Fetch Active Dispatch Locations from LocalStorage (with fallback to 5 default hubs)
function getDispatchLocations() {
  try {
    const saved = localStorage.getItem('alphatails_dispatch_locations');
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map((item, idx) => ({
          id: item.id || `hub-${idx + 1}`,
          name: item.name || `AlphaTails Hub ${idx + 1}`,
          lat: Number(item.lat !== undefined ? item.lat : (item.latitude !== undefined ? item.latitude : 13.6288)),
          lon: Number(item.lon !== undefined ? item.lon : (item.lng !== undefined ? item.lng : (item.longitude !== undefined ? item.longitude : 79.4192))),
          address: item.address || "Tirupati, Andhra Pradesh",
          active: item.active !== undefined ? Boolean(item.active) : (item.status !== undefined ? item.status === 'active' : true),
          hasStock: item.hasStock !== undefined ? Boolean(item.hasStock) : (item.stock !== undefined ? Boolean(item.stock) : true),
          inventory: item.inventory || null,
          outOfStockProducts: Array.isArray(item.outOfStockProducts) ? item.outOfStockProducts : (Array.isArray(item.out_of_stock) ? item.out_of_stock : [])
        }));
      }
    }
  } catch (err) {
    console.warn('Error reading dispatch locations:', err);
  }
  return DEFAULT_DISPATCH_LOCATIONS;
}

// Check if a store has inventory/stock for current cart items
function storeHasProductStock(store, cart) {
  if (store.active === false || store.status === 'inactive') return false;
  if (store.hasStock === false || store.stock === false || store.out_of_stock === true) return false;

  if (cart && cart.length > 0) {
    const oos = store.outOfStockProducts || store.out_of_stock_products || store.oosProducts;
    if (Array.isArray(oos) && oos.length > 0) {
      if (cart.some(item => oos.includes(item.id))) return false;
    }
    if (store.inventory && typeof store.inventory === 'object') {
      const allAvailable = cart.every(item => {
        const inStock = store.inventory[item.id];
        return inStock === undefined || Number(inStock) >= (Number(item.qty) || 1);
      });
      if (!allAvailable) return false;
    }
  }
  return true;
}

// Find Nearest Active Store that has Product Stock
function findNearestStore(lat, lon, cart = cartItems) {
  const allStores = getDispatchLocations();
  const activeStores = allStores.filter(s => s.active !== false && s.status !== 'inactive');
  const pool = activeStores.length > 0 ? activeStores : allStores;

  const withDist = pool.map(s => ({
    ...s,
    distanceKm: calculateDistanceKm(lat, lon, s.lat, s.lon)
  }));

  // Filter stores that have stock for the customer's cart
  const withStock = withDist.filter(s => storeHasProductStock(s, cart));
  const candidatePool = withStock.length > 0 ? withStock : withDist;

  // Minimum distance store
  candidatePool.sort((a, b) => a.distanceKm - b.distanceKm);
  return candidatePool[0] || withDist[0];
}

// Haversine Distance Formula (calculates distance in km between two GPS coordinates)
function calculateDistanceKm(lat1, lon1, lat2, lon2) {
  const R = 6371; // Earth's mean radius in km
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
            Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
            Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10; // 1 decimal place precision
}

// Mobile Device / Viewport Detection
function isMobileView() {
  const isNarrow = typeof window !== 'undefined' && window.innerWidth < 768;
  const isMobileUA = typeof navigator !== 'undefined' && /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
  return isNarrow || isMobileUA;
}

// Calculate Delivery Fee based on distance and items subtotal
function computeDeliveryDetails(subtotal) {
  const cfg = getDeliveryConfig();
  
  if (cartItems.length === 0) {
    return { fee: 0, distanceKm: 0, isCalculated: false, isFree: false, note: "Cart empty" };
  }

  // Free delivery check (ONLY active if admin explicitly sets freeThreshold > 0)
  if (cfg.freeThreshold > 0 && subtotal >= cfg.freeThreshold) {
    return {
      fee: 0,
      distanceKm: customerLocation.distanceKm || 0,
      isCalculated: true,
      isFree: true,
      note: `FREE Delivery (Orders over ₹${cfg.freeThreshold})`
    };
  }

  // If distance is known (either detected via GPS or entered manually)
  if (customerLocation.distanceKm !== null && customerLocation.distanceKm !== undefined) {
    const km = Math.max(0.1, customerLocation.distanceKm);
    const calculatedFee = Math.round(km * cfg.ratePerKm);
    const finalFee = Math.max(cfg.baseFee, calculatedFee);
    return {
      fee: finalFee,
      distanceKm: km,
      isCalculated: true,
      isFree: false,
      note: `Delivery Fee: ₹${finalFee}`
    };
  }

  // Delivery distance is NOT yet determined: do not assume a fee and do NOT show complete price!
  return {
    fee: null,
    distanceKm: null,
    isCalculated: false,
    isFree: false,
    note: `Location access required to calculate delivery fee`
  };
}

// DOM Elements
const grid = document.getElementById("productGrid");
const cartCountEl = document.getElementById("cartCount");
const cartBtn = document.getElementById("cartBtn") || document.getElementById("cartNavBtn");
const cartDrawer = document.getElementById("cartDrawer");
const cartDrawerBackdrop = document.getElementById("cartDrawerBackdrop");
const closeCartDrawerBtn = document.getElementById("closeCartDrawerBtn");
const cartItemsList = document.getElementById("cartItemsList");
const cartItemsSubtotal = document.getElementById("cartItemsSubtotal");
const cartDistanceRateInfo = document.getElementById("cartDistanceRateInfo");
const cartDeliveryFee = document.getElementById("cartDeliveryFee");
const cartGrandTotal = document.getElementById("cartGrandTotal");
const proceedToCheckoutBtn = document.getElementById("proceedToCheckoutBtn");
const detectLocationBtn = document.getElementById("detectLocationBtn");
const locationStatusText = document.getElementById("locationStatusText");
const manualDistanceBox = document.getElementById("manualDistanceBox");
const manualDistanceInput = document.getElementById("manualDistanceInput");
const applyManualDistanceBtn = document.getElementById("applyManualDistanceBtn");
const toggleManualDistanceLink = document.getElementById("toggleManualDistanceLink");

// Initialize on DOM Ready
document.addEventListener("DOMContentLoaded", async () => {
  setupEventListeners();
  updateStoreAddressUI();
  loadSavedCustomerLocation();
  loadCartFromStorage();
  updateCartUI();
  await fetchProductsFromSupabase();
  renderProducts();
  updateCartUI();
});

// Update Store Dispatch Address display in location card
function updateStoreAddressUI() {
  const cfg = getDeliveryConfig();
  const el = document.getElementById("storeBaseAddressText");
  const nearestNotice = document.getElementById("nearestHubNotice");
  const nearestText = document.getElementById("nearestHubText");
  if (!el) return;

  if (customerLocation && customerLocation.assignedStore) {
    const hub = customerLocation.assignedStore;
    const distText = `${hub.distanceKm} km away`;
    el.textContent = `🏥 Dispatching from nearest hub: ${hub.name} (${distText}) — ${hub.address}`;
    if (nearestNotice && nearestText) {
      nearestNotice.classList.remove("hidden");
      nearestText.textContent = `🏥 Dispatching from nearest hub: ${hub.name} (${distText})`;
    }
  } else {
    el.textContent = `AlphaTails Pet Clinic & Multi-Hub Network, Tirupati (Detect location to select nearest hub)`;
    if (nearestNotice) {
      nearestNotice.classList.add("hidden");
    }
  }
}

// Load any previously saved location
function loadSavedCustomerLocation() {
  try {
    const saved = localStorage.getItem('alphatails_customer_loc');
    if (saved) {
      const parsed = JSON.parse(saved);
      if (parsed && typeof parsed.distanceKm === 'number') {
        customerLocation = parsed;
        // Recompute nearest store if lat/lon are available to reflect any hub changes
        if (customerLocation.lat !== null && customerLocation.lon !== null && customerLocation.lat !== undefined) {
          const nearest = findNearestStore(customerLocation.lat, customerLocation.lon, cartItems);
          customerLocation.assignedStore = {
            id: nearest.id,
            name: nearest.name,
            address: nearest.address,
            distanceKm: nearest.distanceKm
          };
          customerLocation.distanceKm = nearest.distanceKm;
        } else if (!customerLocation.assignedStore) {
          const defaultStore = (getDispatchLocations().find(s => s.active !== false) || DEFAULT_DISPATCH_LOCATIONS[0]);
          customerLocation.assignedStore = {
            id: defaultStore.id,
            name: defaultStore.name,
            address: defaultStore.address,
            distanceKm: customerLocation.distanceKm
          };
        }
        updateStoreAddressUI();
        updateLocationStatusUI();
      }
    }
  } catch (err) {
    console.warn("Failed to load saved location:", err);
  }
}

// Load Cart from LocalStorage
function loadCartFromStorage() {
  try {
    cartItems = JSON.parse(localStorage.getItem('alphatails_cart') || '[]');
  } catch (e) {
    cartItems = [];
  }
}

// Save Cart to LocalStorage and update badge
function saveCartToStorage() {
  localStorage.setItem('alphatails_cart', JSON.stringify(cartItems));
  const totalCount = cartItems.reduce((sum, item) => sum + (item.qty || 0), 0);
  localStorage.setItem('alphatails_cart_count', totalCount);
  if (cartCountEl) {
    cartCountEl.textContent = totalCount;
  }
}

// Fetch products from Supabase
async function fetchProductsFromSupabase() {
  try {
    if (typeof supabaseClient !== 'undefined') {
      const { data, error } = await supabaseClient
        .from('products')
        .select('*')
        .eq('is_active', true);

      if (error) {
        console.error('Error fetching products from Supabase:', error);
      } else if (data && data.length > 0) {
        dynamicProducts = data.map(item => ({
          id: item.id,
          name: item.name,
          category: item.category,
          petType: item.pet_category || 'All',
          price: Number(item.price),
          mrp: Number(item.mrp || item.price * 1.2),
          badge: item.badge || 'Bestseller',
          image: item.image_url || 'https://images.unsplash.com/photo-1589924691995-400dc9ecc119?auto=format&fit=crop&w=600&q=80',
          stock: item.stock
        }));
      }
    }
  } catch (err) {
    console.error('Supabase connection error:', err);
  }

  // Fallback products if empty or offline
  if (dynamicProducts.length === 0) {
    dynamicProducts = [
      {
        id: "prod-1",
        name: "AlphaTails Tactical No-Pull Reflective Dog Harness",
        category: "Accessories",
        petType: "Dogs",
        price: 699,
        mrp: 999,
        badge: "Bestseller",
        image: "https://images.unsplash.com/photo-1583511655857-d19b40a7a54e?auto=format&fit=crop&w=600&q=80"
      },
      {
        id: "prod-2",
        name: "Natural Neem & Oatmeal Anti-Tick Pet Shampoo (500ml)",
        category: "Grooming",
        petType: "Dogs & Cats",
        price: 380,
        mrp: 475,
        badge: "Top Rated",
        image: "https://images.unsplash.com/photo-1516734212186-a967f81ad0d7?auto=format&fit=crop&w=600&q=80"
      },
      {
        id: "prod-3",
        name: "Anti-Skid Double Stainless Steel Pet Feeder Station",
        category: "Bedding",
        petType: "All Pets",
        price: 499,
        mrp: 650,
        badge: "Durable",
        image: "https://images.unsplash.com/photo-1589924691995-400dc9ecc119?auto=format&fit=crop&w=600&q=80"
      },
      {
        id: "prod-4",
        name: "Interactive Feather Teaser Wand with Catnip Bell",
        category: "Toys",
        petType: "Cats",
        price: 249,
        mrp: 349,
        badge: "Popular",
        image: "https://images.unsplash.com/photo-1545249390-6bdfa286032f?auto=format&fit=crop&w=600&q=80"
      }
    ];
  }

  renderProducts();
}

// Render Product Grid with Live In-Cart Quantity Indicator
function renderProducts() {
  if (!grid) return;

  let filtered = dynamicProducts.filter(product => {
    const matchesCategory = activeCategory === "all" || product.category.toLowerCase() === activeCategory.toLowerCase();
    const matchesSearch =
      product.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      product.petType.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesCategory && matchesSearch;
  });

  if (sortMode === "low-high") {
    filtered.sort((a, b) => a.price - b.price);
  } else if (sortMode === "high-low") {
    filtered.sort((a, b) => b.price - a.price);
  }

  if (filtered.length === 0) {
    grid.innerHTML = `
      <div class="empty-state col-span-full text-center py-12">
        <h3 class="text-lg font-bold text-[#023047]">No matching pet accessories found.</h3>
        <p class="text-sm text-slate-500 mt-1">Try clearing your search filter or switching categories.</p>
      </div>
    `;
    return;
  }

  grid.innerHTML = filtered.map(item => {
    const discount = item.mrp > item.price ? Math.round(((item.mrp - item.price) / item.mrp) * 100) : 0;
    const safeName = escapeHtml(item.name);
    const safeBadge = escapeHtml(item.badge);
    const safeCat = escapeHtml(item.category);
    const safePet = escapeHtml(item.petType);
    const safeImage = escapeHtml(item.image);
    const safeId = escapeHtml(item.id);

    // Check how many of this item are currently in the cart
    const cartItem = cartItems.find(c => String(c.id) === String(item.id));
    const qtyInCart = cartItem ? cartItem.qty : 0;

    return `
      <div class="product-card flex flex-col justify-between bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm hover:shadow-md transition p-0" data-card-id="${safeId}">
        <div>
          <div class="product-image-wrap relative bg-slate-100 h-48 overflow-hidden">
            <img src="${safeImage}" alt="${safeName}" class="w-full h-full object-cover">
            <span class="badge-left absolute top-3 left-3 bg-[#0f766e] text-white text-xs font-bold px-2.5 py-1 rounded-full shadow">${safeBadge}</span>
            ${discount > 0 ? `<span class="badge-right absolute top-3 right-3 bg-[#D81B60] text-white text-xs font-bold px-2.5 py-1 rounded-full shadow">${discount}% OFF</span>` : ''}
          </div>
          <div class="product-info p-4">
            <div class="product-meta flex justify-between text-xs text-slate-400 font-semibold mb-1">
              <span class="product-cat text-[#0f766e]">${safeCat}</span>
              <span>For ${safePet}</span>
            </div>
            <h2 class="product-title font-bold text-[#023047] text-sm line-clamp-2">${safeName}</h2>
            <div class="in-cart-indicator-wrapper mt-2" id="cart-indicator-${safeId}">
              ${qtyInCart > 0 ? `
                <div class="product-in-cart-indicator">
                  <i class="fa-solid fa-basket-shopping"></i> Added (<strong>${qtyInCart}</strong> in cart)
                </div>
              ` : ''}
            </div>
          </div>
        </div>

        <div class="product-footer p-4 pt-0 flex items-center justify-between mt-auto">
          <div>
            <span class="price-current font-extrabold text-[#023047] text-base">₹${Number(item.price) || 0}</span>
            ${item.mrp ? `<span class="price-mrp text-xs text-slate-400 line-through ml-1.5">₹${Number(item.mrp) || 0}</span>` : ''}
          </div>
          <button class="add-cart-btn ${qtyInCart > 0 ? 'btn-added-state' : ''}" data-add-cart="${safeId}">
            ${qtyInCart > 0 ? `+ Add More (${qtyInCart})` : '+ Add to Cart'}
          </button>
        </div>
      </div>
    `;
  }).join("");
}

// Add Item to Cart and update UI dynamically
function addToCart(productId) {
  const product = dynamicProducts.find(p => String(p.id) === String(productId));
  if (!product) return;

  loadCartFromStorage();

  const existingIndex = cartItems.findIndex(item => String(item.id) === String(productId));
  let newQty = 1;
  if (existingIndex > -1) {
    cartItems[existingIndex].qty += 1;
    newQty = cartItems[existingIndex].qty;
  } else {
    cartItems.push({
      id: product.id,
      name: product.name,
      price: product.price,
      image: product.image,
      qty: 1
    });
  }

  saveCartToStorage();
  updateProductCardIndicators(productId, newQty);
  updateCartUI();

  // Show friendly non-blocking toast
  showShopToast(`Added "${product.name}" to cart (${newQty} in cart)`);
}

// Update the specific card's in-cart indicator without a full grid re-render
function updateProductCardIndicators(productId, qty) {
  const indicatorWrapper = document.getElementById(`cart-indicator-${productId}`);
  if (indicatorWrapper) {
    if (qty > 0) {
      indicatorWrapper.innerHTML = `
        <div class="product-in-cart-indicator">
          <i class="fa-solid fa-basket-shopping"></i> Added (<strong>${qty}</strong> in cart)
        </div>
      `;
    } else {
      indicatorWrapper.innerHTML = '';
    }
  }

  const btn = document.querySelector(`[data-add-cart="${productId}"]`);
  if (btn) {
    if (qty > 0) {
      btn.textContent = `+ Add More (${qty})`;
      btn.classList.add('btn-added-state');
    } else {
      btn.textContent = '+ Add to Cart';
      btn.classList.remove('btn-added-state');
    }
  }
}

// Modify quantity (+1 or -1) from Cart Drawer
function changeCartItemQty(productId, delta) {
  loadCartFromStorage();
  const index = cartItems.findIndex(item => String(item.id) === String(productId));
  if (index === -1) return;

  cartItems[index].qty += delta;
  const newQty = cartItems[index].qty;

  if (cartItems[index].qty <= 0) {
    cartItems.splice(index, 1);
    updateProductCardIndicators(productId, 0);
  } else {
    updateProductCardIndicators(productId, newQty);
  }

  saveCartToStorage();
  updateCartUI();
}

// Remove item entirely from Cart Drawer
function removeCartItem(productId) {
  loadCartFromStorage();
  const index = cartItems.findIndex(item => String(item.id) === String(productId));
  if (index > -1) {
    cartItems.splice(index, 1);
    saveCartToStorage();
    updateProductCardIndicators(productId, 0);
    updateCartUI();
    showShopToast("Item removed from your cart.");
  }
}

// Update Cart Drawer Items and Bill Breakdown
function updateCartUI() {
  loadCartFromStorage();
  const totalCount = cartItems.reduce((sum, item) => sum + (item.qty || 0), 0);
  if (cartCountEl) {
    cartCountEl.textContent = totalCount;
  }

  if (!cartItemsList) return;

  // Empty Cart State
  if (cartItems.length === 0) {
    cartItemsList.innerHTML = `
      <div class="cart-empty-state">
        <div class="cart-empty-icon">🛒</div>
        <h3>Your AlphaTails cart is empty</h3>
        <p>Explore durable harnesses, interactive toys, feeding bowls, and healthy treats for your pets.</p>
        <button class="cart-browse-btn" id="browseShopBtn" type="button">Browse Accessories</button>
      </div>
    `;

    const browseBtn = document.getElementById("browseShopBtn");
    if (browseBtn) {
      browseBtn.addEventListener("click", () => toggleCartDrawer(false));
    }

    if (cartItemsSubtotal) cartItemsSubtotal.textContent = "₹0";
    if (cartDeliveryFee) cartDeliveryFee.textContent = "₹0";
    if (cartGrandTotal) cartGrandTotal.textContent = "₹0";
    if (proceedToCheckoutBtn) proceedToCheckoutBtn.disabled = true;
    return;
  }

  if (proceedToCheckoutBtn) proceedToCheckoutBtn.disabled = false;

  // Render items in drawer
  cartItemsList.innerHTML = cartItems.map(item => {
    const safeName = escapeHtml(item.name);
    const safeImage = escapeHtml(item.image);
    const safeId = escapeHtml(item.id);
    const qty = item.qty || 1;
    const price = Number(item.price) || 0;
    const lineTotal = price * qty;

    return `
      <div class="cart-item-card" data-item-row="${safeId}">
        <img src="${safeImage}" alt="${safeName}" class="cart-item-img">
        <div class="cart-item-info">
          <div class="cart-item-name" title="${safeName}">${safeName}</div>
          <div class="cart-item-unit-price">₹${price} each</div>
        </div>
        <div class="cart-item-actions">
          <div class="cart-item-total">₹${lineTotal}</div>
          <div class="cart-qty-group">
            <button type="button" class="qty-control-btn" data-change-qty="-1" data-item-id="${safeId}">−</button>
            <span class="cart-qty-value">${qty}</span>
            <button type="button" class="qty-control-btn" data-change-qty="1" data-item-id="${safeId}">+</button>
          </div>
          <button type="button" class="cart-item-remove-btn" data-remove-item="${safeId}">
            <i class="fa-solid fa-trash-can"></i> Remove
          </button>
        </div>
      </div>
    `;
  }).join("");

  // Subtotal & Delivery Calculation
  const subtotal = cartItems.reduce((sum, item) => sum + (Number(item.price) || 0) * (item.qty || 1), 0);
  const delivery = computeDeliveryDetails(subtotal);

  if (cartItemsSubtotal) cartItemsSubtotal.textContent = `₹${subtotal.toLocaleString('en-IN')}`;

  if (delivery.isCalculated) {
    // Delivery fee is calculated and added out: now show full grand total!
    const grandTotal = subtotal + delivery.fee;

    if (cartDistanceRateInfo) {
      cartDistanceRateInfo.textContent = `Delivery Fee:`;
    }

    if (cartDeliveryFee) {
      if (delivery.isFree) {
        cartDeliveryFee.innerHTML = `<span class="cart-free-tag">FREE</span>`;
      } else {
        cartDeliveryFee.textContent = `₹${delivery.fee}`;
      }
    }

    if (cartGrandTotal) {
      cartGrandTotal.textContent = `₹${grandTotal.toLocaleString('en-IN')}`;
    }

    if (proceedToCheckoutBtn) {
      proceedToCheckoutBtn.innerHTML = `Proceed to Checkout <i class="fa-solid fa-arrow-right"></i>`;
      proceedToCheckoutBtn.classList.remove('btn-location-needed');
    }
  } else {
    // Delivery fee is not yet calculated: DO NOT show complete price until delivery fee is added!
    if (cartDistanceRateInfo) {
      cartDistanceRateInfo.textContent = `Delivery Fee:`;
    }

    if (cartDeliveryFee) {
      cartDeliveryFee.innerHTML = `<span class="text-amber-800 bg-amber-50 px-2 py-0.5 rounded text-[11px] font-bold border border-amber-200">Pending Location Access</span>`;
    }

    if (cartGrandTotal) {
      cartGrandTotal.innerHTML = `<span class="text-xs text-slate-500 font-semibold italic">Requires delivery calculation</span>`;
    }

    if (proceedToCheckoutBtn) {
      if (isMobileView()) {
        proceedToCheckoutBtn.innerHTML = `Proceed to Checkout <i class="fa-solid fa-arrow-right"></i>`;
        proceedToCheckoutBtn.classList.remove('btn-location-needed');
      } else {
        proceedToCheckoutBtn.innerHTML = `<i class="fa-solid fa-location-crosshairs"></i> Detect Location to Calculate Total`;
        proceedToCheckoutBtn.classList.add('btn-location-needed');
      }
    }
  }
}

// Toggle Cart Drawer
function toggleCartDrawer(open) {
  if (!cartDrawer || !cartDrawerBackdrop) return;
  const shouldOpen = open !== undefined ? open : !cartDrawer.classList.contains("open");
  if (shouldOpen) {
    cartDrawer.classList.add("open");
    cartDrawerBackdrop.classList.add("open");
    document.body.style.overflow = "hidden";
  } else {
    cartDrawer.classList.remove("open");
    cartDrawerBackdrop.classList.remove("open");
    document.body.style.overflow = "";
  }
}

// Request and Compute Customer GPS Location
function requestCustomerLocation() {
  if (!navigator.geolocation) {
    showShopToast("Geolocation is not supported by your browser. Please enter distance manually.");
    if (manualDistanceBox) manualDistanceBox.style.display = "flex";
    return;
  }

  if (detectLocationBtn) {
    detectLocationBtn.disabled = true;
    detectLocationBtn.innerHTML = `<i class="fa-solid fa-circle-notch fa-spin"></i> Detecting...`;
  }
  if (locationStatusText) {
    locationStatusText.innerHTML = `<span class="text-teal-700 font-semibold"><i class="fa-solid fa-satellite-dish"></i> Fetching precise GPS location...</span>`;
  }

  navigator.geolocation.getCurrentPosition(
    position => {
      const userLat = position.coords.latitude;
      const userLon = position.coords.longitude;

      const nearest = findNearestStore(userLat, userLon, cartItems);
      const distance = nearest.distanceKm;

      customerLocation = {
        lat: userLat,
        lon: userLon,
        distanceKm: distance,
        isManual: false,
        assignedStore: {
          id: nearest.id,
          name: nearest.name,
          address: nearest.address,
          distanceKm: distance
        }
      };

      try {
        localStorage.setItem('alphatails_customer_loc', JSON.stringify(customerLocation));
      } catch (e) {
        console.warn(e);
      }

      if (detectLocationBtn) {
        detectLocationBtn.disabled = false;
        detectLocationBtn.innerHTML = `<i class="fa-solid fa-check"></i> Updated`;
      }

      updateStoreAddressUI();
      updateLocationStatusUI();
      updateCartUI();
      showShopToast(`📍 Delivery location set! Distance: ${distance} km (${nearest.name})`);
    },
    error => {
      console.warn("Geolocation permission error:", error.message);
      if (detectLocationBtn) {
        detectLocationBtn.disabled = false;
        detectLocationBtn.innerHTML = `<i class="fa-solid fa-crosshairs"></i> Retry`;
      }
      if (locationStatusText) {
        locationStatusText.innerHTML = `
          <span class="loc-badge-warning"><i class="fa-solid fa-triangle-exclamation"></i> Location access not granted.</span>
          <br>Please enter your distance in km below or proceed with base delivery fee.
        `;
      }
      if (manualDistanceBox) {
        manualDistanceBox.style.display = "flex";
      }
    },
    { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 }
  );
}

// Update the location status text UI element
function updateLocationStatusUI() {
  if (!locationStatusText) return;
  const cfg = getDeliveryConfig();
  const subtotal = cartItems.reduce((sum, item) => sum + (Number(item.price) || 0) * (item.qty || 1), 0);
  const delivery = computeDeliveryDetails(subtotal);

  if (customerLocation.distanceKm !== null && customerLocation.distanceKm !== undefined) {
    const hubName = customerLocation.assignedStore?.name || cfg.storeName || "AlphaTails Main Clinic";
    const hubAddress = customerLocation.assignedStore?.address || cfg.storeAddress || "";
    const distText = `${customerLocation.distanceKm} km away`;

    locationStatusText.innerHTML = `
      <div class="loc-badge-success mb-1">
        <i class="fa-solid fa-circle-check"></i> 🏥 Dispatching from nearest hub: <strong>${escapeHtml(hubName)}</strong> (${distText})
      </div>
      <div class="text-xs font-semibold text-teal-800 mt-1">
        Delivery Fee: ${delivery.isFree ? '<span class="cart-free-tag">FREE</span>' : `₹${delivery.fee}`}
      </div>
    `;

    const nearestHubNotice = document.getElementById("nearestHubNotice");
    const nearestHubText = document.getElementById("nearestHubText");
    if (nearestHubNotice && nearestHubText) {
      nearestHubNotice.classList.remove("hidden");
      nearestHubText.textContent = `🏥 Dispatching from nearest hub: ${hubName} (${distText})`;
    }

    const storeBaseAddressEl = document.getElementById("storeBaseAddressText");
    if (storeBaseAddressEl) {
      storeBaseAddressEl.textContent = `🏥 Dispatching from nearest hub: ${hubName} (${distText}) — ${hubAddress}`;
    }

    if (manualDistanceBox) manualDistanceBox.style.display = "none";
  }
}

// Toast Notification
let toastTimeout;
function showShopToast(message) {
  const banner = document.getElementById("shopToastBanner");
  const text = document.getElementById("shopToastText");
  if (!banner || !text) return;

  text.textContent = message;
  banner.classList.add("show");

  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => {
    banner.classList.remove("show");
  }, 3200);
}

// Setup Event Listeners
function setupEventListeners() {
  // 1. Header Cart Button
  if (cartBtn) {
    cartBtn.addEventListener("click", () => toggleCartDrawer(true));
  }

  // 2. Close Cart Drawer
  if (closeCartDrawerBtn) {
    closeCartDrawerBtn.addEventListener("click", () => toggleCartDrawer(false));
  }
  if (cartDrawerBackdrop) {
    cartDrawerBackdrop.addEventListener("click", () => toggleCartDrawer(false));
  }

  // 3. Category Filter Buttons
  document.querySelectorAll(".filter-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".filter-btn").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      activeCategory = btn.getAttribute("data-cat");
      renderProducts();
    });
  });

  // 4. Product Search Input
  const searchInput = document.getElementById("searchInput");
  if (searchInput) {
    searchInput.addEventListener("input", e => {
      searchQuery = e.target.value;
      renderProducts();
    });
  }

  // 5. Sort Selector
  const sortSelect = document.getElementById("sortSelect");
  if (sortSelect) {
    sortSelect.addEventListener("change", e => {
      sortMode = e.target.value;
      renderProducts();
    });
  }

  // 6. Delegated Add to Cart on Product Grid
  if (grid) {
    grid.addEventListener("click", e => {
      const btn = e.target.closest("[data-add-cart]");
      if (btn) {
        const id = btn.getAttribute("data-add-cart");
        addToCart(id);
      }
    });
  }

  // 7. Delegated Cart Item Actions (Quantity change & Remove)
  if (cartItemsList) {
    cartItemsList.addEventListener("click", e => {
      const qtyBtn = e.target.closest("[data-change-qty]");
      if (qtyBtn) {
        const id = qtyBtn.getAttribute("data-item-id");
        const delta = parseInt(qtyBtn.getAttribute("data-change-qty"), 10) || 0;
        changeCartItemQty(id, delta);
        return;
      }

      const removeBtn = e.target.closest("[data-remove-item]");
      if (removeBtn) {
        const id = removeBtn.getAttribute("data-remove-item");
        removeCartItem(id);
        return;
      }
    });
  }

  // 8. Location Detection Button
  if (detectLocationBtn) {
    detectLocationBtn.addEventListener("click", requestCustomerLocation);
  }

  // 9. Manual Distance Toggle & Apply
  if (toggleManualDistanceLink) {
    toggleManualDistanceLink.addEventListener("click", (e) => {
      e.preventDefault();
      if (manualDistanceBox) {
        const isHidden = manualDistanceBox.style.display === "none";
        manualDistanceBox.style.display = isHidden ? "flex" : "none";
      }
    });
  }

  if (applyManualDistanceBtn && manualDistanceInput) {
    applyManualDistanceBtn.addEventListener("click", () => {
      const km = parseFloat(manualDistanceInput.value);
      if (isNaN(km) || km <= 0) {
        alert("Please enter a valid distance in kilometers (e.g. 4.5)");
        return;
      }
      const dist = Math.round(km * 10) / 10;
      const allStores = getDispatchLocations();
      const defaultStore = allStores.find(s => s.active !== false) || DEFAULT_DISPATCH_LOCATIONS[0];

      customerLocation = {
        lat: null,
        lon: null,
        distanceKm: dist,
        isManual: true,
        assignedStore: {
          id: defaultStore.id,
          name: defaultStore.name,
          address: defaultStore.address,
          distanceKm: dist
        }
      };
      try {
        localStorage.setItem('alphatails_customer_loc', JSON.stringify(customerLocation));
      } catch (e) {
        console.warn(e);
      }
      updateStoreAddressUI();
      updateLocationStatusUI();
      updateCartUI();
      showShopToast(`📍 Delivery distance set to ${customerLocation.distanceKm} km`);
    });
  }

  // 10. Proceed to Checkout Button
  if (proceedToCheckoutBtn) {
    proceedToCheckoutBtn.addEventListener("click", handleProceedToCheckout);
  }

  // 11. Order Modal Controls
  const closeOrderModalBtn = document.getElementById("closeOrderModalBtn");
  if (closeOrderModalBtn) {
    closeOrderModalBtn.addEventListener("click", closeOrderModal);
  }

  const orderModalEl = document.getElementById("orderModal");
  if (orderModalEl) {
    orderModalEl.addEventListener("click", e => {
      if (e.target === orderModalEl) closeOrderModal();
    });
  }

  const orderForm = document.getElementById("orderForm");
  if (orderForm) {
    orderForm.addEventListener("submit", handleOrderSubmit);
  }

  // 12. Mobile Header Menu Toggle
  const mobileMenuBtn = document.getElementById("mobileMenuBtn");
  const mobileMenu = document.getElementById("mobileMenu");
  const menuIconOpen = document.getElementById("menuIconOpen");
  const menuIconClose = document.getElementById("menuIconClose");

  if (mobileMenuBtn && mobileMenu) {
    mobileMenuBtn.addEventListener("click", () => {
      const isOpen = mobileMenu.classList.toggle("open");
      mobileMenuBtn.setAttribute("aria-expanded", isOpen);
      if (menuIconOpen) menuIconOpen.classList.toggle("hidden", isOpen);
      if (menuIconClose) menuIconClose.classList.toggle("hidden", !isOpen);
    });

    mobileMenu.querySelectorAll("a").forEach(link => {
      link.addEventListener("click", () => {
        mobileMenu.classList.remove("open");
        mobileMenuBtn.setAttribute("aria-expanded", "false");
        if (menuIconOpen) menuIconOpen.classList.remove("hidden");
        if (menuIconClose) menuIconClose.classList.add("hidden");
      });
    });
  }

  // 13. Responsive Viewport Listener (keep checkout button UI reactive)
  window.addEventListener("resize", () => {
    updateCartUI();
  });
}

// Proceed to Checkout Handler (Mobile Redirect to checkout.html vs Desktop Modal)
function handleProceedToCheckout(e) {
  if (e) e.preventDefault();
  loadCartFromStorage();
  if (cartItems.length === 0) {
    showShopToast("Please add items to your cart before proceeding to checkout.");
    return;
  }

  // Persist current cart and location state so checkout.html can load them immediately
  try {
    localStorage.setItem('alphatails_cart', JSON.stringify(cartItems));
    localStorage.setItem('alphatails_customer_loc', JSON.stringify(customerLocation));
  } catch (err) {
    console.warn("Failed saving state before checkout:", err);
  }

  // Mobile Checkout Navigation
  if (isMobileView()) {
    window.location.href = "checkout.html";
    return;
  }

  // Desktop Flow
  openOrderModal();
}

// Open Checkout Modal
function openOrderModal() {
  loadCartFromStorage();
  if (cartItems.length === 0) {
    showShopToast("Please add items to your cart before proceeding to checkout.");
    return;
  }

  // If on mobile view, redirect to checkout.html
  if (isMobileView()) {
    try {
      localStorage.setItem('alphatails_cart', JSON.stringify(cartItems));
      localStorage.setItem('alphatails_customer_loc', JSON.stringify(customerLocation));
    } catch (err) {
      console.warn("Failed saving state before checkout:", err);
    }
    window.location.href = "checkout.html";
    return;
  }

  const subtotal = cartItems.reduce((sum, item) => sum + (Number(item.price) || 0) * (item.qty || 1), 0);
  const delivery = computeDeliveryDetails(subtotal);

  // Gating: Require delivery fee calculation before opening checkout!
  if (!delivery.isCalculated) {
    showShopToast("📍 Location required: Please click 'Detect Location' or enter your distance to calculate delivery fee before checkout.");
    const card = document.querySelector('.cart-delivery-card');
    if (card) {
      card.scrollIntoView({ behavior: 'smooth', block: 'center' });
      card.style.borderColor = '#0f766e';
      card.style.boxShadow = '0 0 0 3px rgba(15, 118, 110, 0.25)';
      setTimeout(() => { card.style.boxShadow = ''; }, 1600);
    }
    requestCustomerLocation();
    return;
  }

  // Close drawer
  toggleCartDrawer(false);

  const grandTotal = subtotal + delivery.fee;

  const modalProductInfo = document.getElementById("modalProductInfo");
  if (modalProductInfo) {
    modalProductInfo.textContent = `${cartItems.length} Pet Item(s) — Subtotal: ₹${subtotal.toLocaleString('en-IN')}`;
  }

  const modalDistanceTag = document.getElementById("modalDistanceTag");
  if (modalDistanceTag) {
    modalDistanceTag.textContent = delivery.distanceKm ? `📍 Distance: ${delivery.distanceKm} km` : `📍 Distance: Base Fee`;
  }

  const modalDeliveryTag = document.getElementById("modalDeliveryTag");
  if (modalDeliveryTag) {
    modalDeliveryTag.textContent = delivery.isFree ? `Delivery Fee: FREE` : `Delivery Fee: ₹${delivery.fee}`;
  }

  const cTotal = document.getElementById("cTotal");
  if (cTotal) {
    cTotal.textContent = `₹${grandTotal.toLocaleString('en-IN')}`;
  }

  // Auto-fill customer profile if available from session
  try {
    const userSession = JSON.parse(localStorage.getItem('alphatails_user_session') || '{}');
    if (userSession.fullName && document.getElementById("cName") && !document.getElementById("cName").value) {
      document.getElementById("cName").value = userSession.fullName;
    }
    if (userSession.phone && document.getElementById("cPhone") && !document.getElementById("cPhone").value) {
      document.getElementById("cPhone").value = userSession.phone;
    }
  } catch (e) {
    console.warn(e);
  }

  const modal = document.getElementById("orderModal");
  if (modal) modal.classList.add("open");
}

function closeOrderModal() {
  const modal = document.getElementById("orderModal");
  if (modal) modal.classList.remove("open");
}

// Handle Order Submission
async function handleOrderSubmit(e) {
  e.preventDefault();

  loadCartFromStorage();
  if (cartItems.length === 0) {
    alert("Your cart is empty!");
    return;
  }

  const submitBtn = document.getElementById("placeOrderBtn");
  const statusMsg = document.getElementById("orderStatusMsg");

  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = "Placing Order...";
  }

  const name = document.getElementById("cName")?.value.trim() || "";
  const phone = document.getElementById("cPhone")?.value.trim() || "";
  const address = document.getElementById("cAddress")?.value.trim() || "";
  const city = document.getElementById("cCity")?.value.trim() || "Tirupati";
  const pincode = document.getElementById("cPincode")?.value.trim() || "";
  const paymentMethod = document.getElementById("orderPaymentMethod")?.value || "COD";

  const subtotal = cartItems.reduce((sum, item) => sum + (Number(item.price) || 0) * (item.qty || 1), 0);
  const delivery = computeDeliveryDetails(subtotal);
  const grandTotal = subtotal + delivery.fee;
  const orderRef = 'ORD-' + Math.floor(100000 + Math.random() * 900000);

  // Retrieve authenticated user_id from session (safe for guest users)
  const sb = typeof getSupabase === 'function' ? getSupabase() : window.supabaseClient;
  let currentUserId = null;
  try {
    if (sb && sb.auth) {
      const { data: { session } } = await sb.auth.getSession();
      currentUserId = session?.user?.id || null;
    }
  } catch (_) {}

  // Build dbPayload with ONLY valid shop_orders columns (extras go into raw_items_snapshot)
  const dbPayload = {
    user_id: currentUserId,
    order_ref: orderRef,
    customer_name: name,
    phone: phone,
    delivery_address: address,
    shipping_address: address,
    city: city,
    pincode: pincode,
    total_amount: grandTotal,
    payment_method: paymentMethod,
    payment_status: paymentMethod === 'Online' ? 'Paid' : 'Pending',
    order_status: 'Processing',
    items: cartItems,
    raw_items_snapshot: {
      items: cartItems,
      items_subtotal: subtotal,
      delivery_distance_km: delivery.distanceKm,
      delivery_fee: delivery.fee,
      dispatch_store: customerLocation.assignedStore ? customerLocation.assignedStore.name : "AlphaTails Main Clinic",
      dispatch_store_id: customerLocation.assignedStore ? customerLocation.assignedStore.id : "hub-1"
    },
    created_at: new Date().toISOString()
  };

  // orderPayload mirrors dbPayload for localStorage (includes user_id)
  const orderPayload = { ...dbPayload };

  try {
    if (sb) {
      const { error } = await sb
        .from('shop_orders')
        .insert([dbPayload]);

      if (error) {
        console.warn('Supabase shop_orders insert error:', error.message);
      }
    }

    // Backup to LocalStorage for Admin Dashboard
    const localOrders = JSON.parse(localStorage.getItem('alphatails_orders') || '[]');
    localOrders.unshift(orderPayload);
    localStorage.setItem('alphatails_orders', JSON.stringify(localOrders));

    // Clear cart
    cartItems = [];
    saveCartToStorage();
    dynamicProducts.forEach(p => updateProductCardIndicators(p.id, 0));
    updateCartUI();

    if (statusMsg) {
      statusMsg.innerHTML = `
        <div class="text-teal-700 bg-teal-50 border border-teal-200 rounded-lg p-3 mt-3">
          <p class="font-bold">🎉 Order Placed Successfully!</p>
          <p class="text-xs mt-1">Your order reference is <strong>${orderRef}</strong>. We will deliver to your address shortly.</p>
        </div>
      `;
    }

    showShopToast(`🎉 Order ${orderRef} placed successfully!`);

    setTimeout(() => {
      closeOrderModal();
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = "Confirm & Place Pet Order";
      }
      if (statusMsg) statusMsg.innerHTML = "";
    }, 2800);

  } catch (err) {
    console.error("Order submission failed:", err);
    if (statusMsg) {
      statusMsg.innerHTML = `<p class="text-red-600 mt-2">Error submitting order. Please check your connection and retry.</p>`;
    }
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = "Confirm & Place Pet Order";
    }
  }
}
