// Pan-India Routes Data and Interactive Explorer Logic
// Security-hardened version - DOM XSS protection

document.addEventListener('DOMContentLoaded', () => {
    const container = document.getElementById('route-list-container');
    const searchInput = document.getElementById('route-search');
    const counterBadge = document.getElementById('route-counter-badge');
    const heading = document.getElementById('routes-heading');
    const filterPills = document.querySelectorAll('.filter-pill');

    // Safely encode untrusted values before HTML insertion
    function escapeHtml(value) {
        return String(value ?? '').replace(/[&<>"']/g, char => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#39;'
        })[char]);
    }

    function safeString(value, fallback = '') {
        return typeof value === 'string' ? value : fallback;
    }

    function getFavorites() {
        try {
            const data = JSON.parse(localStorage.getItem('spt-favorites'));
            return Array.isArray(data) ? data : [];
        } catch (error) {
            return [];
        }
    }

    const currentCity = safeString(
        localStorage.getItem('spt-city'), 'Delhi'
    ) || 'Delhi';

    // Retrieve routes from centralized TransitData
    let routesData = window.TransitData
        ? window.TransitData.getAllRoutesForCity(currentCity)
        : [];

    if (!Array.isArray(routesData)) routesData = [];

    // Update heading safely
    if (heading) {
        heading.replaceChildren(
            document.createTextNode('Available Routes in ')
        );

        const citySpan = document.createElement('span');
        citySpan.style.color = 'var(--accent-color)';
        citySpan.textContent = currentCity;
        heading.appendChild(citySpan);
    }

    // Fetch live routes
    const API_BASE =
        (window.location.protocol === 'file:' ||
        (window.location.port && window.location.port !== '5000'))
            ? 'http://localhost:5000'
            : '';

    fetch(`${API_BASE}/api/routes?city=${encodeURIComponent(currentCity)}`)
        .then(response => {
            if (!response.ok) throw new Error('API request failed');
            return response.json();
        })
        .then(data => {
            if (data && data.success && Array.isArray(data.routes)) {
                routesData = data.routes;
                filterAndRender();
            }
        })
        .catch(error => {
            console.error('Unable to fetch routes:', error);
        });

    let activeFilter = 'all';

    // Dashboard search parameters
    const urlParams = new URLSearchParams(window.location.search);
    const initialSearch = urlParams.get('search') || '';

    // Filter listeners
    filterPills.forEach(pill => {
        pill.addEventListener('click', () => {
            filterPills.forEach(p => p.classList.remove('active'));
            pill.classList.add('active');

            activeFilter = pill.getAttribute('data-category') || 'all';
            filterAndRender();
        });
    });

    if (searchInput) {
        searchInput.placeholder =
            `Search routes in ${currentCity} by number, stop or area...`;

        if (initialSearch) {
            searchInput.value = initialSearch;
        }

        searchInput.addEventListener('input', filterAndRender);
    }

    function filterAndRender() {
        const term = (searchInput?.value || '').toLowerCase().trim();

        const filtered = routesData.filter(route => {
            if (!route || typeof route !== 'object') return false;

            const id = safeString(route.id).toLowerCase();
            const name = safeString(route.name).toLowerCase();
            const category = safeString(route.category).toLowerCase();

            const stops = Array.isArray(route.stops)
                ? route.stops
                : [];

            const matchesSearch =
                !term ||
                id.includes(term) ||
                name.includes(term) ||
                category.includes(term) ||
                stops.some(stop =>
                    safeString(stop).toLowerCase().includes(term)
                );

            let matchesCategory = true;

            if (activeFilter === 'favorites') {
                matchesCategory = getFavorites().includes(route.id);
            } else if (activeFilter === 'electric') {
                matchesCategory =
                    route.type === 'Electric' ||
                    category.includes('electric');
            } else if (activeFilter === 'ac') {
                matchesCategory =
                    route.type === 'AC' || category.includes('ac');
            } else if (activeFilter === 'airport') {
                matchesCategory =
                    category.includes('airport') ||
                    id.includes('airport') ||
                    id.includes('kia');
            } else if (activeFilter === 'feeder') {
                matchesCategory =
                    category.includes('feeder') ||
                    id.includes('metro');
            } else if (activeFilter === 'brts') {
                matchesCategory =
                    category.includes('brts') ||
                    name.includes('corridor') ||
                    id.includes('brt');
            }

            return matchesSearch && matchesCategory;
        });

        renderRoutes(filtered);
    }

    function renderRoutes(routes) {
        if (!container) return;

        container.replaceChildren();

        if (counterBadge) {
            counterBadge.textContent =
                `Showing ${routes.length} of ${routesData.length} routes in ${currentCity}`;
        }

        // Secure empty state - never insert search input into innerHTML
        if (routes.length === 0) {
            const emptyState = document.createElement('div');
            emptyState.className = 'empty-state animate-fade-in-up';

            const icon = document.createElement('i');
            icon.className = 'fa-solid fa-bus-slash';

            const title = document.createElement('h3');
            title.textContent = activeFilter === 'favorites'
                ? 'No routes found in your Pinned Favorites'
                : `No routes found for "${searchInput?.value || ''}"`;

            const message = document.createElement('p');
            message.textContent = activeFilter === 'favorites'
                ? 'Click the heart icon on any route to pin it to your favorites for quick access.'
                : 'Try searching another bus number, stop name, or switch category filter.';

            emptyState.append(icon, title, message);
            container.appendChild(emptyState);
            return;
        }

        const favorites = getFavorites();

        routes.forEach((route, index) => {
            const routeId = safeString(route.id);
            const routeName = safeString(route.name);
            const routeType = safeString(route.type, 'Standard');
            const routeCategory = safeString(route.category, 'Transit Line');
            const routeStatus = safeString(route.status, 'Unknown');

            const isFav = favorites.includes(routeId);
            const statusClass = routeStatus === 'On Time'
                ? 'status-ontime'
                : 'status-delayed';

            const heartClass = isFav
                ? 'fa-solid favorite-active'
                : 'fa-regular';

            const animDelay = (index % 6) * 0.08;

            let badgeClass = 'badge-regular';
            let badgeIcon = 'fa-bus';

            if (routeType === 'Electric') {
                badgeClass = 'badge-electric';
                badgeIcon = 'fa-bolt';
            } else if (routeType === 'AC') {
                badgeClass = 'badge-ac';
                badgeIcon = 'fa-snowflake';
            } else if (routeCategory.toLowerCase().includes('airport')) {
                badgeClass = 'badge-express';
                badgeIcon = 'fa-plane';
            }

            const stopsList = Array.isArray(route.stops)
                ? route.stops.map(stop => safeString(stop, 'Unknown stop'))
                : routeName
                    ? routeName.split(/\s*➔\s*|\s*->\s*/)
                    : ['Origin', 'Destination'];

            const stopsCount = stopsList.length;

            const stopsSummary = stopsList.length > 2
                ? `${stopsList[0]} ➔ ${stopsList[1]} ➔ ... ➔ ${stopsList[stopsList.length - 1]}`
                : routeName;

            // Safely generate stops drawer
            const stopsDrawerHtml = stopsList.map((stop, sIdx) => {
                const isInterchange =
                    /metro|airport|junction|terminal|railway|station|cross/i.test(stop);

                const interchangeTag = isInterchange
                    ? `<span style="font-size:0.7rem;background:rgba(139,92,246,0.15);color:#8b5cf6;padding:0.15rem 0.4rem;border-radius:4px;font-weight:600;">
                        <i class="fa-solid fa-shuffle"></i> Interchange
                       </span>`
                    : '';

                return `
                    <div style="display:flex;align-items:center;justify-content:space-between;padding:0.45rem 0.6rem;border-radius:6px;background:rgba(15,23,42,0.03);margin-bottom:0.3rem;">
                        <div style="display:flex;align-items:center;gap:0.6rem;">
                            <span style="font-size:0.72rem;font-weight:700;width:22px;height:22px;border-radius:50%;background:var(--card-border);display:flex;align-items:center;justify-content:center;color:var(--text-secondary);">
                                ${sIdx + 1}
                            </span>
                            <span style="font-size:0.85rem;font-weight:500;color:var(--text-primary);">
                                ${escapeHtml(stop)}
                            </span>
                            ${interchangeTag}
                        </div>
                        <a href="booking.html?route=${encodeURIComponent(routeId)}&boarding=${encodeURIComponent(stop)}"
                           style="font-size:0.75rem;color:var(--accent-color);text-decoration:none;font-weight:600;">
                            Board Here <i class="fa-solid fa-arrow-right"></i>
                        </a>
                    </div>
                `;
            }).join('');

            // Create route card
            const card = document.createElement('div');
            card.className = 'glass-card route-item animate-fade-in-up';
            card.style.animationDelay = `${animDelay}s`;
            card.style.padding = '1.25rem 1.5rem';
            card.style.marginBottom = '0.9rem';

            card.innerHTML = `
                <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:1rem;">
                    <div class="route-details" style="flex:1;min-width:260px;">

                        <div style="display:flex;gap:0.6rem;align-items:center;flex-wrap:wrap;margin-bottom:0.4rem;">

                            <span class="route-number">
                                <i class="fa-solid fa-bus-simple"></i>
                                ${escapeHtml(routeId)}
                            </span>

                            <span class="badge-pill ${badgeClass}">
                                <i class="fa-solid ${badgeIcon}"></i>
                                ${escapeHtml(routeType)}
                            </span>

                            <span style="font-size:0.8rem;color:var(--text-secondary);font-weight:500;">
                                ${escapeHtml(routeCategory)}
                            </span>

                            <span class="route-status ${statusClass}">
                                ${escapeHtml(routeStatus)}
                            </span>
                        </div>

                        <p class="route-path" style="font-weight:600;font-size:1.05rem;color:var(--text-primary);margin-bottom:0.4rem;">
                            ${escapeHtml(routeName)}
                        </p>

                        <div style="font-size:0.85rem;color:var(--text-secondary);margin-bottom:0.6rem;display:flex;align-items:center;gap:0.4rem;flex-wrap:wrap;">
                            <i class="fa-solid fa-route" style="color:var(--accent-color);"></i>
                            <span>${escapeHtml(stopsSummary)}</span>
                            <span style="background:rgba(0,0,0,0.04);padding:0.15rem 0.5rem;border-radius:4px;font-weight:600;">
                                ${stopsCount} Stops
                            </span>
                        </div>

                        <div style="font-size:0.85rem;color:var(--text-secondary);display:flex;gap:1.2rem;flex-wrap:wrap;">
                            <span>
                                <i class="fa-solid fa-indian-rupee-sign" style="color:var(--success-color);"></i>
                                <strong>₹${escapeHtml(route.fare ?? 'N/A')}</strong> Fare
                            </span>

                            <span>
                                <i class="fa-solid fa-arrows-rotate" style="color:var(--accent-color);"></i>
                                ${escapeHtml(route.frequency || 'Every 15 min')}
                            </span>

                            <span>
                                <i class="fa-regular fa-clock"></i>
                                ${escapeHtml(route.firstBus || '05:30 AM')} -
                                ${escapeHtml(route.lastBus || '11:00 PM')}
                            </span>
                        </div>
                    </div>

                    <div class="route-actions" style="display:flex;flex-direction:column;align-items:flex-end;gap:0.6rem;min-width:140px;">

                        <div style="display:flex;gap:0.5rem;align-items:center;width:100%;justify-content:flex-end;">

                            <button class="btn-primary book-btn"
                                data-id="${escapeHtml(routeId)}"
                                style="padding:0.5rem 1.1rem;font-size:0.88rem;border-radius:8px;display:inline-flex;align-items:center;gap:0.4rem;">
                                <i class="fa-solid fa-ticket"></i> Book
                            </button>

                            <button class="btn-icon track-btn"
                                data-id="${escapeHtml(routeId)}"
                                title="Track Live Map">
                                <i class="fa-solid fa-location-crosshairs" style="color:var(--accent-color);"></i>
                            </button>

                            <button class="btn-icon fav-btn"
                                data-id="${escapeHtml(routeId)}"
                                title="Pin to Favorites">
                                <i class="${heartClass} fa-heart"></i>
                            </button>
                        </div>

                        <button class="sim-btn toggle-stops-btn"
                            data-route-id="${escapeHtml(routeId)}"
                            style="font-size:0.78rem;padding:0.35rem 0.75rem;border-radius:6px;">
                            <i class="fa-solid fa-list-ol"></i>
                            <span>View ${stopsCount} Stops</span>
                        </button>
                    </div>
                </div>

                <div class="stops-drawer"
                    style="display:none;margin-top:1rem;padding-top:0.8rem;border-top:1px dashed var(--card-border);"
                    data-route-id="${escapeHtml(routeId)}">

                    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.6rem;">
                        <span style="font-size:0.82rem;font-weight:700;color:var(--text-secondary);text-transform:uppercase;">
                            <i class="fa-solid fa-signs-post" style="color:var(--accent-color);"></i>
                            Complete Stop Sequence &amp; Metro Connections
                        </span>

                        <span style="font-size:0.75rem;color:var(--text-secondary);">
                            First bus: ${escapeHtml(route.firstBus || '05:30 AM')}
                        </span>
                    </div>

                    <div style="max-height:220px;overflow-y:auto;padding-right:0.3rem;">
                        ${stopsDrawerHtml}
                    </div>
                </div>
            `;

            container.appendChild(card);
        });

        // Book button listeners
        container.querySelectorAll('.book-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const id = btn.getAttribute('data-id');
                window.location.href =
                    `booking.html?route=${encodeURIComponent(id)}`;
            });
        });

        // Favorite listeners
        container.querySelectorAll('.fav-btn').forEach(btn => {
            btn.addEventListener('click', handleFavoriteToggle);
        });

        // Tracking listeners
        container.querySelectorAll('.track-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const id = btn.getAttribute('data-id');
                window.location.href =
                    `tracking.html?route=${encodeURIComponent(id)}`;
            });
        });

        // Toggle stops drawer
        container.querySelectorAll('.toggle-stops-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const routeId = btn.getAttribute('data-route-id');

                const drawer = [...container.querySelectorAll('.stops-drawer')]
                    .find(item =>
                        item.getAttribute('data-route-id') === routeId
                    );

                if (!drawer) return;

                const text = btn.querySelector('span');

                const isHidden = drawer.style.display === 'none';

                drawer.style.display = isHidden ? 'block' : 'none';

                if (text) {
                    text.textContent = isHidden
                        ? 'Hide Stops'
                        : 'View Stops';
                }

                btn.style.color = isHidden
                    ? 'var(--accent-color)'
                    : 'inherit';
            });
        });
    }

    // Favorite toggle handler
    function handleFavoriteToggle(event) {
        const btn = event.currentTarget;
        const icon = btn.querySelector('i');
        const routeId = btn.getAttribute('data-id');

        if (!routeId || !icon) return;

        let favorites = getFavorites();

        if (favorites.includes(routeId)) {
            favorites = favorites.filter(id => id !== routeId);

            icon.classList.remove('fa-solid', 'favorite-active');
            icon.classList.add('fa-regular');

            if (typeof showSptToast === 'function') {
                showSptToast(
                    `Removed Route ${routeId} from Pinned Favorites`,
                    'info'
                );
            }

            if (activeFilter === 'favorites') {
                localStorage.setItem(
                    'spt-favorites',
                    JSON.stringify(favorites)
                );
                filterAndRender();
                return;
            }

        } else {
            favorites.push(routeId);

            icon.classList.remove('fa-regular');
            icon.classList.add('fa-solid', 'favorite-active');

            if (typeof showSptToast === 'function') {
                showSptToast(
                    `⭐ Route ${routeId} pinned to Favorites!`,
                    'success'
                );
            }
        }

        localStorage.setItem(
            'spt-favorites',
            JSON.stringify(favorites)
        );
    }

    // Initial render
    filterAndRender();
});
