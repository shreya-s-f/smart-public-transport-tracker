// Role-Based Access Control & Session Helper (PASSENGER, BUS_STAFF, ADMIN)
(function () {
    const pathname = (window.location.pathname || '').toLowerCase();
    const isAdminPage = pathname.includes('admin.html') || pathname === '/admin' || pathname === '/admin/';
    const isStaffDash = pathname.includes('staff-dashboard.html') || pathname.includes('/staff/dashboard');

    // Ensure a default PASSENGER session exists on public pages so commuter flows remain seamless
    if (!localStorage.getItem('spt-authenticated')) {
        localStorage.setItem('spt-authenticated', 'true');
        localStorage.setItem('spt-user-role', 'PASSENGER');
        localStorage.setItem('spt-user-email', 'shreya.f@example.com');
        localStorage.setItem('spt-profile-name', 'Shreya Fakirapur');
    }

    const userRole = (localStorage.getItem('spt-user-role') || 'PASSENGER').toUpperCase();
    const staffStatus = (localStorage.getItem('spt-staff-status') || '').toUpperCase();
    const token = localStorage.getItem('spt-auth-token') || '';

    // 1. Protect Admin Portal (ADMIN only)
    if (isAdminPage && (userRole !== 'ADMIN' || !token)) {
        window.location.href = (pathname.includes('/staff/') ? '../login.html?role=ADMIN' : 'login.html?role=ADMIN');
        return;
    }

    // 2. Protect Bus Staff Operational Dashboard (APPROVED BUS_STAFF only)
    if (isStaffDash) {
        if (userRole !== 'BUS_STAFF' || staffStatus !== 'APPROVED' || !token) {
            window.location.href = (pathname.includes('/staff/') ? '../login.html?role=BUS_STAFF' : 'login.html?role=BUS_STAFF');
            return;
        }
    }

    window.TransitAuth = {
        getRole: () => (localStorage.getItem('spt-user-role') || 'PASSENGER').toUpperCase(),
        getToken: () => localStorage.getItem('spt-auth-token') || '',
        getAuthHeaders: () => {
            const t = localStorage.getItem('spt-auth-token') || '';
            return t ? { 'Authorization': `Bearer ${t}`, 'X-Transit-Token': t } : {};
        },
        logout: () => {
            localStorage.removeItem('spt-auth-token');
            localStorage.removeItem('spt-staff-status');
            localStorage.removeItem('spt-staff-type');
            localStorage.setItem('spt-user-role', 'PASSENGER');
            window.location.href = pathname.includes('/staff/') ? '../login.html' : 'login.html';
        }
    };
})();
