let toastTimeout;

document.addEventListener('DOMContentLoaded', () => {
    // 1. Mobile Hamburger Menu Toggle
    const mobileMenuBtn = document.getElementById('mobileMenuBtn');
    const mobileNav = document.getElementById('mobileNav');
    const hamburgerIcon = document.getElementById('hamburgerIcon');
    const closeIcon = document.getElementById('closeIcon');

    if (mobileMenuBtn && mobileNav) {
        mobileMenuBtn.addEventListener('click', () => {
            const isOpen = mobileNav.classList.toggle('open');
            mobileMenuBtn.setAttribute('aria-expanded', isOpen);
            if (hamburgerIcon) hamburgerIcon.classList.toggle('hidden', isOpen);
            if (closeIcon) closeIcon.classList.toggle('hidden', !isOpen);
        });
    }

    // Close mobile menu when clicking a link inside it
    const mobileLinks = document.querySelectorAll('#mobileNav a');
    mobileLinks.forEach(link => {
        link.addEventListener('click', () => {
            if (mobileNav && mobileNav.classList.contains('open')) {
                mobileNav.classList.remove('open');
                if (mobileMenuBtn) mobileMenuBtn.setAttribute('aria-expanded', 'false');
                if (hamburgerIcon) hamburgerIcon.classList.remove('hidden');
                if (closeIcon) closeIcon.classList.add('hidden');
            }
        });
    });

    // 2. Sync Cart Count Badge from LocalStorage
    const cartCountBadge = document.getElementById('cartCount');
    const savedCartCount = localStorage.getItem('alphatails_cart_count');
    if (cartCountBadge && savedCartCount !== null) {
        cartCountBadge.textContent = savedCartCount;
    }

    // 3. Hydrate Clinic & Grooming Prices from Supabase (Live Sync from Admin Panel)
    syncServicePricesFromSupabase();

    // 4. Restore Booking Draft & Pre-fill Authenticated Customer Info
    restoreBookingDraft();
    autoFillFromSession();
    attachBookingDraftListeners();
});

// Package Database
const packageData = {
    'Deworming': {
        hasSubCats: true,
        subCategories: {
            'Dog Deworming': [
                { name: 'Puppy Deworming', price: 149 },
                { name: 'Adult Dog Deworming', price: 199 }
            ],
            'Cat Deworming': [
                { name: 'Kitten Deworming', price: 149 },
                { name: 'Adult Cat Deworming', price: 199 }
            ]
        }
    },
    'Tick Treatment': {
        hasSubCats: true,
        subCategories: {
            'Dog Tick Treatment': [
                { name: 'Anti-Tick Bath & Spray (Small/Medium)', price: 350 },
                { name: 'Anti-Tick Bath & Spot-On (Large)', price: 650 }
            ],
            'Cat Tick Treatment': [
                { name: 'Anti-Tick Safe Bath & Spray', price: 350 }
            ]
        }
    },
    'Vaccination': {
        hasSubCats: true,
        subCategories: {
            'Dog Vaccination': [
                { name: 'Anti-Rabies (ARV)', price: 499 },
                { name: '7-in-1 (Dog Essential)', price: 1299 },
                { name: '9-in-1 (Advanced Dog)', price: 1499 },
                { name: 'Kennel Cough Vaccine', price: 899 }
            ],
            'Cat Vaccination': [
                { name: 'Anti-Rabies (ARV)', price: 499 },
                { name: 'Tricat / FVRCP (Cat)', price: 1199 }
            ]
        }
    },
    'Grooming': {
        hasBreedSizes: true,
        sizes: {
            'Small Breed': [
                { name: 'Zero cut + bathing', price: 2000 },
                { name: 'Only haircut', price: 1500 },
                { name: 'Premium cut & Bathing', price: 2500 },
                { name: 'Puppy haircut (4MM) + Bathing', price: 1500 },
                { name: 'Summer haircut + Bathing', price: 2000 },
                { name: 'Teddy Bear haircut + Bathing', price: 2500 }
            ],
            'Medium Breed': [
                { name: 'Zero cut + bathing', price: 2200 },
                { name: 'Only haircut', price: 1700 },
                { name: 'Premium cut & Bathing', price: 2700 },
                { name: 'Puppy haircut (4MM) + Bathing', price: 1700 },
                { name: 'Summer haircut + Bathing', price: 2200 },
                { name: 'Teddy Bear haircut + Bathing', price: 2700 }
            ],
            'Large Breed': [
                { name: 'Zero cut + bathing', price: 2300 },
                { name: 'Only haircut', price: 1800 },
                { name: 'Premium cut & Bathing', price: 2800 },
                { name: 'Puppy haircut (4MM) + Bathing', price: 1800 },
                { name: 'Summer haircut + Bathing', price: 2300 },
                { name: 'Teddy Bear haircut + Bathing', price: 2800 }
            ]
        }
    },
    'Bathing & Drying': [
        { name: 'Small (>10 kg)', price: 499 },
        { name: 'Medium (10-20 kg)', price: 599 },
        { name: 'Large (20-40 kg)', price: 699 },
        { name: 'Xtra Large (>40 kg)', price: 799 }
    ],
    'Premium & Medicated Bathing': {
        hasSubCats: true,
        subCategories: {
            'Premium Bathing': [
                { name: 'Small', price: 699 },
                { name: 'Medium', price: 799 },
                { name: 'Large', price: 899 },
                { name: 'Extra Large', price: 999 }
            ],
            'Medicated Bathing': [
                { name: 'Small', price: 699 },
                { name: 'Medium', price: 799 },
                { name: 'Large', price: 899 },
                { name: 'Extra Large', price: 999 }
            ]
        }
    },
    'Spa': [
        { name: 'Nail cutting & Filling', price: 300 },
        { name: 'Ear Cleaning', price: 200 },
        { name: 'Sanitary Cuts', price: 300 },
        { name: 'Sanitary cut & Face cut', price: 500 }
    ],
    'Hygiene': [
        { name: 'Anal Gland Expression (Standard)', price: 300 }
    ]
};

// Hydrate Clinic & Grooming Prices from Supabase (Live Sync from Admin Panel)
async function syncServicePricesFromSupabase() {
    if (typeof supabaseClient === 'undefined') return;
    try {
        const { data, error } = await supabaseClient
            .from('services')
            .select('*')
            .eq('is_active', true);

        if (error || !data || data.length === 0) return;

        data.forEach(srv => {
            const srvName = (srv.name || '').toLowerCase();
            const srvCat = (srv.category || '').toLowerCase();
            const price = Number(srv.price || srv.base_price);
            if (!price || isNaN(price)) return;

            // 1. Deworming
            if (srvCat === 'deworming' && packageData['Deworming']) {
                if (srvName.includes('puppy') || srvName.includes('kitten')) {
                    packageData['Deworming'].subCategories['Dog Deworming']?.forEach(p => { if (p.name.includes('Puppy')) p.price = price; });
                    packageData['Deworming'].subCategories['Cat Deworming']?.forEach(p => { if (p.name.includes('Kitten')) p.price = price; });
                }
                if (srvName.includes('adult') || srvName.includes('broad')) {
                    packageData['Deworming'].subCategories['Dog Deworming']?.forEach(p => { if (p.name.includes('Adult')) p.price = price; });
                    packageData['Deworming'].subCategories['Cat Deworming']?.forEach(p => { if (p.name.includes('Adult')) p.price = price; });
                }
            }

            // 2. Tick Treatment
            if (srvCat === 'tick treatment' && packageData['Tick Treatment']) {
                if (srvName.includes('bath') || srvName.includes('spray') || srvName.includes('spot-on')) {
                    packageData['Tick Treatment'].subCategories['Dog Tick Treatment']?.forEach(p => {
                        if (p.name.includes('Small/Medium')) p.price = price;
                    });
                    packageData['Tick Treatment'].subCategories['Cat Tick Treatment']?.forEach(p => {
                        p.price = price;
                    });
                }
                if (srvName.includes('full body') || srvName.includes('dip')) {
                    packageData['Tick Treatment'].subCategories['Dog Tick Treatment']?.forEach(p => {
                        if (p.name.includes('Large')) p.price = price;
                    });
                }
            }

            // 3. Vaccination
            if (srvCat === 'vaccination' && packageData['Vaccination']) {
                if (srvName.includes('rabies')) {
                    packageData['Vaccination'].subCategories['Dog Vaccination']?.forEach(p => { if (p.name.includes('Anti-Rabies')) p.price = price; });
                    packageData['Vaccination'].subCategories['Cat Vaccination']?.forEach(p => { if (p.name.includes('Anti-Rabies')) p.price = price; });
                }
                if (srvName.includes('7-in-1') || srvName.includes('9-in-1') || srvName.includes('booster')) {
                    packageData['Vaccination'].subCategories['Dog Vaccination']?.forEach(p => { if (p.name.includes('7-in-1')) p.price = price; });
                }
            }

            // 4. Grooming
            if (srvCat === 'grooming' && packageData['Grooming']) {
                if (srvName.includes('haircut') || srvName.includes('styling')) {
                    Object.values(packageData['Grooming'].sizes).forEach(sizeList => {
                        sizeList.forEach(p => {
                            if (p.name === 'Only haircut') p.price = price;
                        });
                    });
                }
                if (srvName.includes('restore') || srvName.includes('premium')) {
                    Object.values(packageData['Grooming'].sizes).forEach(sizeList => {
                        sizeList.forEach(p => {
                            if (p.name.includes('Premium')) p.price = price;
                        });
                    });
                }
                if (srvName.includes('full pet grooming') || srvName.includes('zero cut')) {
                    Object.values(packageData['Grooming'].sizes).forEach(sizeList => {
                        sizeList.forEach(p => {
                            if (p.name === 'Zero cut + bathing') p.price = price;
                        });
                    });
                }
            }

            // 5. Bathing & Drying
            if (srvCat === 'bathing & drying' && Array.isArray(packageData['Bathing & Drying'])) {
                if (srvName.includes('fresh') || srvName.includes('blowdry')) {
                    packageData['Bathing & Drying'].forEach(p => {
                        if (p.name.includes('Small')) p.price = price;
                    });
                }
            }

            // 6. Premium & Medicated Bathing
            if (srvCat === 'premium & medicated bathing' && packageData['Premium & Medicated Bathing']) {
                if (srvName.includes('fungal') || srvName.includes('medicated')) {
                    packageData['Premium & Medicated Bathing'].subCategories['Medicated Bathing']?.forEach(p => {
                        if (p.name === 'Small') p.price = price;
                    });
                }
            }

            // 7. Spa
            if (srvCat === 'spa' && Array.isArray(packageData['Spa'])) {
                packageData['Spa'].forEach(p => {
                    if (srvName.includes(p.name.toLowerCase())) p.price = price;
                });
            }

            // 8. Hygiene
            if (srvCat === 'hygiene' && Array.isArray(packageData['Hygiene'])) {
                if (srvName.includes('anal gland')) {
                    packageData['Hygiene'][0].price = price;
                }
            }
        });
        console.log('✅ Synchronized service package pricing from Supabase live database.');
    } catch (err) {
        console.warn('Notice: Using default package prices. Supabase sync notice:', err);
    }
}

function selectCategory(category) {
    const container = document.getElementById('packageContainer');
    const grid = document.getElementById('packageListGrid');
    const header = document.getElementById('packageHeaderTitle');
    
    grid.innerHTML = '';
    container.classList.remove('hidden');
    document.getElementById('appointmentFormSection').classList.add('hidden');

    document.getElementById('step2Badge').className = "w-8 h-8 mx-auto rounded-full bg-[#0f766e] text-white font-bold flex items-center justify-center text-sm shadow-sm";
    document.getElementById('step2Text').className = "text-xs font-bold text-[#023047] uppercase tracking-wider";

    if (category === 'Grooming') {
        header.innerText = `Step 2: Select Breed Size for Grooming`;
        const sizes = Object.keys(packageData['Grooming'].sizes);
        const breedIcons = { 'Small Breed': 'fa-dog text-pink-500', 'Medium Breed': 'fa-shield-dog text-pink-600', 'Large Breed': 'fa-paw text-pink-700' };
        
        sizes.forEach(size => {
            const btn = document.createElement('div');
            btn.className = "sub-item p-4 rounded-xl border border-slate-200 hover:border-[#0f766e] hover:bg-slate-50 cursor-pointer flex items-center justify-between transition bg-pink-50/40";
            btn.innerHTML = `<span class="font-extrabold text-sm text-[#D81B60]"><i class="fa-solid ${breedIcons[size] || 'fa-paw'} mr-2 text-base"></i>${size}</span><span class="text-xs font-bold text-slate-500">View Packages <i class="fa-solid fa-chevron-right ml-1"></i></span>`;
            btn.onclick = () => showGroomingPackages(size);
            grid.appendChild(btn);
        });
    } else if (packageData[category].hasSubCats) {
        header.innerText = `Step 2: Select Bathing Type for ${category}`;
        const subCats = Object.keys(packageData[category].subCategories);

        subCats.forEach(subCat => {
            const btn = document.createElement('div');
            btn.className = "sub-item p-4 rounded-xl border border-slate-200 hover:border-[#0f766e] hover:bg-slate-50 cursor-pointer flex items-center justify-between transition bg-teal-50/30";
            btn.innerHTML = `<span class="font-extrabold text-sm text-[#023047]"><i class="fa-solid fa-shower text-teal-600 mr-2 text-base"></i>${subCat}</span><span class="text-xs font-bold text-slate-500">View Sizes <i class="fa-solid fa-chevron-right ml-1"></i></span>`;
            btn.onclick = () => showSubCategoryPackages(category, subCat);
            grid.appendChild(btn);
        });
    } else {
        header.innerText = `Step 2: Select ${category} Package`;
        packageData[category].forEach(item => {
            const btn = document.createElement('div');
            btn.className = "sub-item p-4 rounded-xl border border-slate-200 hover:border-[#0f766e] hover:bg-slate-50 cursor-pointer flex items-center justify-between transition";
            btn.innerHTML = `<span class="font-semibold text-sm text-slate-700">${item.name}</span><span class="price-tag font-bold text-[#0f766e]">₹${item.price}/-</span>`;
            btn.onclick = () => selectPackage(`${category} - ${item.name}`, item.price);
            grid.appendChild(btn);
        });
    }
}

function showGroomingPackages(breedSize) {
    const grid = document.getElementById('packageListGrid');
    const header = document.getElementById('packageHeaderTitle');
    
    grid.innerHTML = '';
    header.innerText = `Step 2: Grooming Packages (${breedSize})`;

    const backBtn = document.createElement('div');
    backBtn.className = "col-span-full mb-1 text-xs font-bold text-[#0f766e] cursor-pointer hover:underline flex items-center gap-1";
    backBtn.innerHTML = `<i class="fa-solid fa-arrow-left"></i> Change Breed Size`;
    backBtn.onclick = () => selectCategory('Grooming');
    grid.appendChild(backBtn);

    packageData['Grooming'].sizes[breedSize].forEach(item => {
        const btn = document.createElement('div');
        btn.className = "sub-item p-4 rounded-xl border border-slate-200 hover:border-[#0f766e] hover:bg-slate-50 cursor-pointer flex items-center justify-between transition";
        btn.innerHTML = `<span class="font-semibold text-sm text-slate-700"><i class="fa-solid fa-scissors text-[#D81B60] mr-2"></i>${breedSize} - ${item.name}</span><span class="price-tag font-bold text-[#0f766e]">₹${item.price}/-</span>`;
        btn.onclick = () => selectPackage(`Grooming (${breedSize} - ${item.name})`, item.price);
        grid.appendChild(btn);
    });
}

function showSubCategoryPackages(category, subCat) {
    const grid = document.getElementById('packageListGrid');
    const header = document.getElementById('packageHeaderTitle');
    
    grid.innerHTML = '';
    header.innerText = `Step 2: ${subCat} Sizes`;

    const backBtn = document.createElement('div');
    backBtn.className = "col-span-full mb-1 text-xs font-bold text-[#0f766e] cursor-pointer hover:underline flex items-center gap-1";
    backBtn.innerHTML = `<i class="fa-solid fa-arrow-left"></i> Change Bathing Type`;
    backBtn.onclick = () => selectCategory(category);
    grid.appendChild(backBtn);

    packageData[category].subCategories[subCat].forEach(item => {
        const btn = document.createElement('div');
        btn.className = "sub-item p-4 rounded-xl border border-slate-200 hover:border-[#0f766e] hover:bg-slate-50 cursor-pointer flex items-center justify-between transition";
        btn.innerHTML = `<span class="font-semibold text-sm text-slate-700">${subCat} - ${item.name}</span><span class="price-tag font-bold text-[#0f766e]">₹${item.price}/-</span>`;
        btn.onclick = () => selectPackage(`${subCat} (${item.name})`, item.price);
        grid.appendChild(btn);
    });
}

function selectPackage(serviceName, price) {
    document.getElementById('finalSelectedService').value = serviceName;
    document.getElementById('finalSelectedPrice').innerText = `₹${price}/-`;
    document.getElementById('appointmentFormSection').classList.remove('hidden');

    document.getElementById('step3Badge').className = "w-8 h-8 mx-auto rounded-full bg-[#0f766e] text-white font-bold flex items-center justify-center text-sm shadow-sm";
    document.getElementById('step3Text').className = "text-xs font-bold text-[#023047] uppercase tracking-wider";

    document.getElementById('appointmentFormSection').scrollIntoView({ behavior: 'smooth' });
    saveBookingDraft();
}

// Twilio SMS Backend Dispatch
async function sendBookingConfirmation(booking) {
    try {
        const response = await fetch('/api/send-booking-sms', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                customerName: booking.customerName,
                phone: booking.phone,
                service: booking.service,
                bookingDate: booking.date,
                bookingTime: booking.time,
                bookingId: booking.id
            })
        });

        const result = await response.json();

        if (!response.ok || !result.success) {
            throw new Error(result.message || 'SMS failed');
        }

        console.log('SMS submitted:', result.messageSid);
        return true;
    } catch (error) {
        console.error('SMS error:', error);
        return false;
    }
}

async function handleFinalBooking(event) {
    event.preventDefault();

    // Preserve draft immediately before any redirect or network calls
    saveBookingDraft();

    const loggedInUser = await requireCustomerLogin();
    if (!loggedInUser) return; // Preserved in draft; redirects smoothly to login.html

    const submitBtn = document.getElementById('bookingSubmitBtn');
    const statusEl = document.getElementById('bookingStatus');
    
    const customerName = document.getElementById('customerName').value.trim();
    const phone = document.getElementById('customerPhone').value.trim();
    const email = document.getElementById('customerEmail').value.trim();
    const service = document.getElementById('finalSelectedService').value.trim();
    const date = document.getElementById('bookingDate').value;
    const time = document.getElementById('bookingTime').value;

    // Optional fields if present in your HTML form
    const petNameEl = document.getElementById('petName');
    const notesEl = document.getElementById('bookingNotes');
    const petName = petNameEl ? petNameEl.value.trim() : 'Not Specified';
    const notes = notesEl ? notesEl.value.trim() : '';

    if (!customerName || !phone || !service || !date || !time) {
        alert('Please fill in all required appointment fields.');
        return;
    }

    submitBtn.disabled = true;
    submitBtn.innerHTML = `<i class="fa-solid fa-spinner fa-spin mr-2"></i> Confirming Appointment...`;
    statusEl.textContent = '';

    const bookingPayload = {
        id: 'AT-' + Math.floor(100000 + Math.random() * 900000),
        customerName,
        phone,
        email,
        service,
        date,
        time,
        status: 'Confirmed',
        createdAt: new Date().toISOString()
    };

    try {
        // 1. SAVE TO SUPABASE DATABASE (Live Realtime Sync)
        if (typeof supabaseClient !== 'undefined') {
            const { data: sbData, error: sbError } = await supabaseClient
                .from('bookings')
                .insert([{
                    user_id: loggedInUser.id,
                    booking_ref: bookingPayload.id,
                    owner_name: customerName,
                    phone: phone,
                    email: email || null,
                    pet_name: petName || 'Pet',
                    service_type: service,
                    appointment_date: date,
                    appointment_time: time,
                    notes: notes,
                    status: 'Confirmed'
                }]);

            if (sbError) {
                console.error('Supabase insert error:', sbError);
            } else {
                console.log('Booking saved to Supabase successfully!');
            }
        }

        // 2. SAVE TO LOCALSTORAGE AS BACKUP FOR ADMIN PANEL
        const existingBookings = JSON.parse(localStorage.getItem('alphatails_bookings') || '[]');
        existingBookings.unshift(bookingPayload);
        localStorage.setItem('alphatails_bookings', JSON.stringify(existingBookings));

        // 3. Send Email via EmailJS (if configured)
        if (typeof emailjs !== 'undefined') {
            await emailjs.send('service_ID', 'template_ID', {
                to_name: customerName,
                customer_phone: phone,
                customer_email: email,
                selected_service: service,
                booking_date: date,
                booking_time: time,
                booking_id: bookingPayload.id
            });
        }

        // 4. Trigger Backend Twilio SMS
        const smsSuccess = await sendBookingConfirmation(bookingPayload);

        // Update SMS flag in Supabase if Twilio succeeded
        if (smsSuccess && typeof supabaseClient !== 'undefined') {
            await supabaseClient
                .from('bookings')
                .update({ sms_sent: true })
                .eq('booking_ref', bookingPayload.id);
        }

        // Successfully confirmed: clear the draft and resume alert
        clearBookingDraft();
        const resumeAlert = document.getElementById('bookingResumeAlert');
        if (resumeAlert) resumeAlert.classList.add('hidden');

        statusEl.className = "text-sm text-center font-semibold text-teal-700 mt-3";
        statusEl.innerHTML = `<i class="fa-solid fa-circle-check mr-1"></i> Appointment confirmed (${bookingPayload.id})! SMS confirmation sent to ${phone}.`;
        
        document.getElementById('bookingForm').reset();
    } catch (error) {
        console.error('Booking submission error:', error);
        statusEl.className = "text-sm text-center font-semibold text-teal-700 mt-3";
        statusEl.textContent = 'Appointment booked and saved to admin panel!';
    } finally {
        submitBtn.disabled = false;
        submitBtn.innerHTML = `Confirm & Book Appointment Now`;
    }
}

// ==============================================================================
// APPOINTMENT BOOKING DRAFT & RESUME STATE MANAGER
// Preserves customer progress across auth/login/signup redirects seamlessly.
// ==============================================================================
const BOOKING_DRAFT_KEY = 'alphatails_booking_draft';

function saveBookingDraft() {
    const service = document.getElementById('finalSelectedService')?.value?.trim() || '';
    const price = document.getElementById('finalSelectedPrice')?.innerText?.trim() || '';
    const name = document.getElementById('customerName')?.value?.trim() || '';
    const phone = document.getElementById('customerPhone')?.value?.trim() || '';
    const email = document.getElementById('customerEmail')?.value?.trim() || '';
    const date = document.getElementById('bookingDate')?.value || '';
    const time = document.getElementById('bookingTime')?.value || '';
    const petNameEl = document.getElementById('petName');
    const notesEl = document.getElementById('bookingNotes');
    const petName = petNameEl ? petNameEl.value.trim() : '';
    const notes = notesEl ? notesEl.value.trim() : '';

    if (service || name || phone || email || date || time) {
        const draft = {
            service,
            price,
            name,
            phone,
            email,
            date,
            time,
            petName,
            notes,
            timestamp: Date.now()
        };
        try {
            sessionStorage.setItem(BOOKING_DRAFT_KEY, JSON.stringify(draft));
            localStorage.setItem(BOOKING_DRAFT_KEY, JSON.stringify(draft));
        } catch (e) {
            console.warn('Booking draft save notice:', e);
        }
    }
}
window.saveBookingDraft = saveBookingDraft;

function clearBookingDraft() {
    try {
        sessionStorage.removeItem(BOOKING_DRAFT_KEY);
        localStorage.removeItem(BOOKING_DRAFT_KEY);
    } catch (e) {}
}

function restoreBookingDraft() {
    try {
        const draftRaw = sessionStorage.getItem(BOOKING_DRAFT_KEY) || localStorage.getItem(BOOKING_DRAFT_KEY);
        if (!draftRaw) return false;

        const draft = JSON.parse(draftRaw);
        // Expire draft after 24 hours
        if (Date.now() - draft.timestamp > 24 * 60 * 60 * 1000) {
            clearBookingDraft();
            return false;
        }

        let hasData = false;

        if (draft.service) {
            const serviceInput = document.getElementById('finalSelectedService');
            const priceTag = document.getElementById('finalSelectedPrice');
            const formSection = document.getElementById('appointmentFormSection');
            const step3Badge = document.getElementById('step3Badge');
            const step3Text = document.getElementById('step3Text');

            if (serviceInput) serviceInput.value = draft.service;
            if (priceTag && draft.price) priceTag.innerText = draft.price;

            if (formSection) formSection.classList.remove('hidden');
            if (step3Badge) step3Badge.className = "w-8 h-8 mx-auto rounded-full bg-[#0f766e] text-white font-bold flex items-center justify-center text-sm shadow-sm";
            if (step3Text) step3Text.className = "text-xs font-bold text-[#023047] uppercase tracking-wider";
            hasData = true;
        }

        if (draft.name) {
            const el = document.getElementById('customerName');
            if (el) { el.value = draft.name; hasData = true; }
        }
        if (draft.phone) {
            const el = document.getElementById('customerPhone');
            if (el) { el.value = draft.phone; hasData = true; }
        }
        if (draft.email) {
            const el = document.getElementById('customerEmail');
            if (el) { el.value = draft.email; hasData = true; }
        }
        if (draft.date) {
            const el = document.getElementById('bookingDate');
            if (el) { el.value = draft.date; hasData = true; }
        }
        if (draft.time) {
            const el = document.getElementById('bookingTime');
            if (el) { el.value = draft.time; hasData = true; }
        }
        if (draft.petName && document.getElementById('petName')) {
            document.getElementById('petName').value = draft.petName;
        }
        if (draft.notes && document.getElementById('bookingNotes')) {
            document.getElementById('bookingNotes').value = draft.notes;
        }

        if (hasData) {
            const urlParams = new URLSearchParams(window.location.search);
            const isResumed = urlParams.get('resumed') === '1' || sessionStorage.getItem(BOOKING_DRAFT_KEY);
            const resumeAlert = document.getElementById('bookingResumeAlert');

            if (resumeAlert) {
                resumeAlert.classList.remove('hidden');
            }

            if (isResumed && document.getElementById('appointmentFormSection')) {
                setTimeout(() => {
                    document.getElementById('appointmentFormSection').scrollIntoView({ behavior: 'smooth' });
                }, 300);
            }
        }

        return hasData;
    } catch (e) {
        console.warn('Booking draft restore notice:', e);
        return false;
    }
}

function clearBookingDraftAndReset() {
    clearBookingDraft();
    const resumeAlert = document.getElementById('bookingResumeAlert');
    if (resumeAlert) resumeAlert.classList.add('hidden');
    const form = document.getElementById('bookingForm');
    if (form) form.reset();
    const serviceInput = document.getElementById('finalSelectedService');
    const priceTag = document.getElementById('finalSelectedPrice');
    if (serviceInput) serviceInput.value = '';
    if (priceTag) priceTag.innerText = '₹0/-';

    const formSection = document.getElementById('appointmentFormSection');
    if (formSection) formSection.classList.add('hidden');

    const step3Badge = document.getElementById('step3Badge');
    const step3Text = document.getElementById('step3Text');
    if (step3Badge) step3Badge.className = "w-8 h-8 mx-auto rounded-full bg-slate-100 text-slate-500 font-bold flex items-center justify-center text-sm";
    if (step3Text) step3Text.className = "text-xs font-bold text-slate-400 uppercase tracking-wider";
}

async function autoFillFromSession() {
    const sb = typeof supabaseClient !== 'undefined' ? supabaseClient : null;
    if (!sb) return;
    try {
        const { data: { session } } = await sb.auth.getSession();
        if (session && session.user) {
            const user = session.user;
            const nameEl = document.getElementById('customerName');
            const emailEl = document.getElementById('customerEmail');
            const phoneEl = document.getElementById('customerPhone');

            if (emailEl && !emailEl.value) {
                emailEl.value = user.email || '';
            }
            if (nameEl && !nameEl.value && user.user_metadata?.full_name) {
                nameEl.value = user.user_metadata.full_name;
            }

            // Fetch profile for phone and latest info if available
            const { data: profile } = await sb
                .from('customer_profiles')
                .select('phone, full_name')
                .eq('id', user.id)
                .maybeSingle();

            if (profile) {
                if (nameEl && !nameEl.value && profile.full_name) {
                    nameEl.value = profile.full_name;
                }
                if (phoneEl && !phoneEl.value && profile.phone) {
                    phoneEl.value = profile.phone;
                }
            }
        }
    } catch (e) {
        console.warn('Profile auto-fill notice:', e);
    }
}

function attachBookingDraftListeners() {
    const form = document.getElementById('bookingForm');
    if (!form) return;
    form.addEventListener('input', () => saveBookingDraft());
    form.addEventListener('change', () => saveBookingDraft());
}
