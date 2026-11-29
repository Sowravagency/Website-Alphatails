// scripts/verify_supabase.mjs
// Verifies connection and table status on Supabase project hknuzqtfqpfulsgaqnhh

const SUPABASE_URL = "https://hknuzqtfqpfulsgaqnhh.supabase.co";
const SUPABASE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImhrbnV6cXRmcXBmdWxzZ2FxbmhoIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTUwMjQ3NDMsImV4cCI6MjExMDYwMDc0M30.h8i9vnc8zK66Xf9srLEJiLWXvObAdtAvAcSQPzR5dTQ";

const TABLES = [
  { name: "customer_profiles", label: "User Profiles (Auth extension)" },
  { name: "pets", label: "Customer Pets" },
  { name: "services", label: "Clinic Services & Spa Packages" },
  { name: "doctors", label: "Senior Veterinarians Board" },
  { name: "bookings", label: "Grooming & Boarding Appointments" },
  { name: "doctor_consultations", label: "Medical Doctor Visits" },
  { name: "products", label: "E-Commerce Pet Care Catalog" },
  { name: "orders", label: "E-Commerce Orders" },
  { name: "shop_orders", label: "Shop Orders Table/Alias" },
  { name: "order_items", label: "Order Line Items" },
  { name: "contact_enquiries", label: "Contact Inquiries / Enquiries" }
];

async function checkTable(t) {
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${t.name}?select=*&limit=1`, {
      method: 'GET',
      headers: {
        'apikey': SUPABASE_KEY,
        'Authorization': `Bearer ${SUPABASE_KEY}`
      }
    });

    if (res.ok) {
      const data = await res.json();
      return { table: t.name, label: t.label, status: 'READY / ONLINE', code: res.status, count: data.length };
    } else {
      const err = await res.json().catch(() => ({ message: res.statusText }));
      return { table: t.name, label: t.label, status: 'PENDING MIGRATION', code: res.status, details: err.message };
    }
  } catch (error) {
    return { table: t.name, label: t.label, status: 'OFFLINE', code: 'N/A', details: error.message };
  }
}

async function run() {
  console.log(`==================================================================`);
  console.log(`🔍 ALPHATAILS SUPABASE HEALTH & INTEGRITY CHECK`);
  console.log(`Endpoint: ${SUPABASE_URL}`);
  console.log(`==================================================================\n`);

  let readyCount = 0;
  for (const t of TABLES) {
    const r = await checkTable(t);
    const tag = r.status === 'READY / ONLINE' ? '✅' : '⏳';
    console.log(`${tag} [${r.table.padEnd(22)}] ${r.label.padEnd(36)} -> ${r.status} (HTTP ${r.code})`);
    if (r.status === 'READY / ONLINE') readyCount++;
  }

  console.log(`\n==================================================================`);
  console.log(`📊 Integrity Summary: ${readyCount}/${TABLES.length} tables verified live and reachable.`);
  console.log(`==================================================================`);
}

run();
