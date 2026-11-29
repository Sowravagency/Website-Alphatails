/**
 * ALPHATAILS AUTHENTICATION & SECURITY CONTROLLER
 * Handles:
 * - Unified Supabase Auth session management
 * - Customer & Admin role verification
 * - Strict Admin route guards (Zero unauthorized access to Admin Portal)
 * - Dynamic Header UI (Login button, Customer Account, Admin Portal Badge)
 */

// Helper to grab whichever Supabase client variable your page uses
function getSupabase() {
    if (typeof supabaseClient !== 'undefined') return supabaseClient;
    if (typeof _supabase !== 'undefined') return _supabase;
    if (typeof window.supabaseClient !== 'undefined') return window.supabaseClient;
    return null;
}

/**
 * Verify whether a given user possesses verified Administrator privileges.
 * Checks both auth metadata and the database customer_profiles role column.
 */
async function isUserAdmin(user, sb) {
    if (!user) return false;
    const client = sb || getSupabase();

    // 1. Check JWT App Metadata & User Metadata
    if (user.app_metadata?.role === 'admin' || user.user_metadata?.role === 'admin') {
        return true;
    }

    // 2. Query public.customer_profiles table in Supabase
    if (client) {
        try {
            const { data, error } = await client
                .from('customer_profiles')
                .select('role')
                .eq('id', user.id)
                .maybeSingle();

            if (!error && data?.role === 'admin') {
                return true;
            }
        } catch (err) {
            console.warn('Customer profiles role verification notice:', err);
        }
    }

    return false;
}

/**
 * STRICT ADMIN GATE:
 * Used on admin.html to completely block non-admins and unauthenticated users.
 * Returns the admin user object on success; redirects and halts on failure.
 */
async function requireAdminLogin() {
    const sb = getSupabase();
    if (!sb) {
        console.error('Supabase client not initialized for admin verification.');
        return null;
    }

    const { data: { session }, error } = await sb.auth.getSession();

    if (error || !session || !session.user) {
        const guardStatus = document.getElementById('admin-guard-status');
        const guardSpinner = document.getElementById('admin-guard-spinner');
        const guardActions = document.getElementById('admin-guard-actions');

        if (guardStatus) guardStatus.textContent = 'Administrator authentication required. Redirecting to Admin Login...';
        if (guardSpinner) guardSpinner.style.display = 'none';
        if (guardActions) guardActions.style.display = 'flex';

        setTimeout(() => {
            window.location.href = 'login.html?redirect=admin.html&notice=admin_required';
        }, 800);
        return null;
    }

    const isAdmin = await isUserAdmin(session.user, sb);

    if (!isAdmin) {
        const guard = document.getElementById('admin-auth-guard');
        if (guard) {
            guard.innerHTML = `
                <div style="background: #1e293b; border: 1px solid #ef4444; padding: 40px; border-radius: 24px; max-width: 480px; width: 100%; text-align: center; box-shadow: 0 25px 50px -12px rgba(0,0,0,0.5);">
                    <div style="width: 60px; height: 60px; border-radius: 18px; background: rgba(239, 68, 68, 0.15); border: 1px solid #ef4444; display: inline-flex; align-items: center; justify-content: center; font-size: 26px; color: #f87171; margin-bottom: 20px;">
                        <i class="fa-solid fa-shield-halved"></i>
                    </div>
                    <h2 style="font-size: 1.5rem; font-weight: 800; color: #f8fafc; margin-bottom: 8px;">Access Denied</h2>
                    <p style="color: #cbd5e1; font-size: 0.9rem; margin-bottom: 12px;">The signed-in account (<strong>${session.user.email}</strong>) does not have Administrator permissions.</p>
                    <p style="color: #94a3b8; font-size: 0.8rem; margin-bottom: 24px;">Admin access is strictly restricted to accounts created or elevated via the Supabase SQL Editor.</p>
                    <div style="display: flex; gap: 12px; justify-content: center;">
                        <a href="index.html" style="background: #334155; color: #f8fafc; padding: 10px 18px; border-radius: 12px; font-weight: 700; text-decoration: none; font-size: 0.85rem;">Return Home</a>
                        <button onclick="logoutCustomerAndGoAdminLogin()" style="background: #0f766e; color: white; padding: 10px 18px; border-radius: 12px; font-weight: 700; border: none; cursor: pointer; font-size: 0.85rem;">Login as Admin</button>
                    </div>
                </div>
            `;
        }
        return null;
    }

    return session.user;
}

/**
 * Customer Gate:
 * Used when booking or accessing the customer profile.
 */
async function requireCustomerLogin() {
    const sb = getSupabase();
    if (!sb) return null;

    const { data: { session } } = await sb.auth.getSession();

    if (!session || !session.user) {
        alert("Please login or create an account to continue.");
        const currentPage = window.location.pathname.split('/').pop() || 'index.html';
        window.location.href = `login.html?redirect=${encodeURIComponent(currentPage)}`;
        return null;
    }

    return session.user;
}

/**
 * Sign out from Supabase and return to Home.
 */
async function logoutCustomer() {
    const sb = getSupabase();
    if (sb) {
        await sb.auth.signOut();
    }
    window.location.href = 'index.html';
}

/**
 * Sign out and direct to Admin Login.
 */
async function logoutCustomerAndGoAdminLogin() {
    const sb = getSupabase();
    if (sb) {
        await sb.auth.signOut();
    }
    window.location.href = 'login.html?redirect=admin.html&notice=admin_required';
}

/**
 * Automatically sync header login/profile/admin button across pages.
 */
async function syncHeaderAuth() {
    const sb = getSupabase();
    if (!sb) return;

    try {
        const { data: { session } } = await sb.auth.getSession();
        const headerAuthArea = document.getElementById('headerAuthArea');
        const mobileAuthArea = document.getElementById('mobileAuthArea');

        if (session && session.user) {
            const isAdmin = await isUserAdmin(session.user, sb);
            const displayName = session.user.user_metadata?.full_name?.split(' ')[0] || (isAdmin ? 'Admin' : 'Account');

            // 1. Desktop Header Action Button
            if (headerAuthArea) {
                if (isAdmin) {
                    headerAuthArea.innerHTML = `
                        <div class="flex items-center gap-1.5">
                            <a href="admin.html" class="btn-header-admin" title="Open Admin Management Portal">
                                <i class="fa-solid fa-shield-halved text-emerald-400"></i>
                                <span>Admin Portal</span>
                            </a>
                            <button onclick="logoutCustomer()" class="p-2 text-slate-400 hover:text-red-500 transition text-sm" title="Log Out">
                                <i class="fa-solid fa-right-from-bracket"></i>
                            </button>
                        </div>
                    `;
                } else {
                    headerAuthArea.innerHTML = `
                        <div class="flex items-center gap-1.5">
                            <a href="profile.html" class="btn-header-login" title="View My Account & Bookings">
                                <i class="fa-solid fa-circle-user text-[#0f766e]"></i>
                                <span>Hi, ${displayName}</span>
                            </a>
                            <button onclick="logoutCustomer()" class="p-2 text-slate-400 hover:text-red-500 transition text-sm" title="Log Out">
                                <i class="fa-solid fa-right-from-bracket"></i>
                            </button>
                        </div>
                    `;
                }
            }

            // 2. Mobile Navigation Drawer
            if (mobileAuthArea) {
                if (isAdmin) {
                    mobileAuthArea.innerHTML = `
                        <a href="admin.html" class="mobile-nav-link flex items-center justify-between font-bold text-[#0f766e]">
                            <span><i class="fa-solid fa-shield-halved mr-2 text-emerald-600"></i> Admin Management Portal</span>
                            <span class="text-[10px] font-extrabold uppercase bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full">Admin</span>
                        </a>
                        <button onclick="logoutCustomer()" class="mobile-nav-link text-left text-red-600 font-semibold w-full flex items-center">
                            <i class="fa-solid fa-right-from-bracket mr-2"></i> Log Out (${session.user.email})
                        </button>
                    `;
                } else {
                    mobileAuthArea.innerHTML = `
                        <a href="profile.html" class="mobile-nav-link flex items-center justify-between font-semibold">
                            <span><i class="fa-solid fa-circle-user mr-2 text-[#0f766e]"></i> My Account (${displayName})</span>
                        </a>
                        <button onclick="logoutCustomer()" class="mobile-nav-link text-left text-red-600 font-semibold w-full flex items-center">
                            <i class="fa-solid fa-right-from-bracket mr-2"></i> Log Out
                        </button>
                    `;
                }
            }
        } else {
            // Unauthenticated Guest Visitor
            if (headerAuthArea) {
                headerAuthArea.innerHTML = `
                    <a href="login.html" class="btn-header-login">
                        <i class="fa-solid fa-arrow-right-to-bracket text-[#0f766e]"></i>
                        <span>Login</span>
                    </a>
                `;
            }
            if (mobileAuthArea) {
                mobileAuthArea.innerHTML = `
                    <a href="login.html" class="mobile-nav-link flex items-center gap-2 font-semibold text-[#0f766e]">
                        <i class="fa-solid fa-arrow-right-to-bracket"></i> Login / Sign Up
                    </a>
                `;
            }
        }
    } catch (e) {
        console.warn('Auth sync error:', e);
    }
}

// Run header auth sync on load
document.addEventListener('DOMContentLoaded', () => {
    syncHeaderAuth();
});
