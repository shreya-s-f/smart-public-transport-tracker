/**
 * Transit.IN - Smart Breakdown Detection & Passenger Alert Engine
 * Handles 3-Level Incident Detection:
 *   Level 1: Automatic GPS Stationary Detection (> 5 mins at 0 km/h -> POSSIBLE_BREAKDOWN)
 *   Level 2: Driver Breakdown Confirmation (Tyre puncture, Engine problem, etc. -> BREAKDOWN)
 *   Level 3: Dispatcher Replacement Bus Reassignment & Passenger Live Alerts
 * Works seamlessly with Node.js Backend APIs and localStorage fallback for static deployments.
 */
(function () {
    const STORAGE_KEY = 'spt-breakdowns-cache';

    function getApiBase() {
        if (window.TransitBackendAPI && typeof window.TransitBackendAPI.getBaseUrl === 'function') {
            return window.TransitBackendAPI.getBaseUrl();
        }
        if (window.location.protocol === 'file:' || (window.location.port && window.location.port !== '5000')) {
            return 'http://localhost:5000';
        }
        return '';
    }

    function getDefaultSeededIncidents() {
        return [
            {
                id: 'INC-500A',
                busId: 'KA-01-F-500A',
                busNumber: '500A',
                routeId: '500A',
                routeName: 'Silk Board → Tech Park',
                city: 'Bangalore',
                driverId: 'DRV-101',
                driverName: 'Ramesh Kumar',
                latitude: 12.9177,
                longitude: 77.6238,
                locationName: 'Silk Board Road',
                status: 'REPLACEMENT_ASSIGNED',
                detectionLevel: 'DRIVER_REPORTED',
                reason: 'Tyre puncture',
                stationaryMinutes: 8,
                lastGpsUpdateSec: 12,
                reportedAt: new Date(Date.now() - 4 * 60000).toISOString(),
                confirmedAt: new Date(Date.now() - 3 * 60000).toISOString(),
                estimatedRepairTime: '45 mins',
                replacementBus: {
                    busId: 'KA-01-F-512B',
                    busNumber: '512B',
                    etaMinutes: 12,
                    pickupStop: 'Silk Board Stop',
                    latitude: 12.9110,
                    longitude: 77.6145,
                    assignedAt: new Date(Date.now() - 2 * 60000).toISOString(),
                    status: 'EN_ROUTE'
                },
                resolvedAt: null
            }
        ];
    }

    function readLocalCache() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (!raw) {
                const seeded = getDefaultSeededIncidents();
                localStorage.setItem(STORAGE_KEY, JSON.stringify(seeded));
                return seeded;
            }
            const parsed = JSON.parse(raw);
            return Array.isArray(parsed) ? parsed : getDefaultSeededIncidents();
        } catch (e) {
            return getDefaultSeededIncidents();
        }
    }

    function writeLocalCache(list) {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
        } catch (e) {}
    }

    function formatTimeAgo(isoStr) {
        if (!isoStr) return 'Just now';
        const diffSec = Math.max(0, Math.floor((Date.now() - new Date(isoStr).getTime()) / 1000));
        if (diffSec < 60) return `${diffSec} seconds ago`;
        const mins = Math.floor(diffSec / 60);
        if (mins < 60) return `${mins} minute${mins === 1 ? '' : 's'} ago`;
        const hrs = Math.floor(mins / 60);
        return `${hrs} hour${hrs === 1 ? '' : 's'} ago`;
    }

    async function fetchBreakdowns(options = {}) {
        const { city = '', routeId = '', activeOnly = false } = options;
        const params = new URLSearchParams();
        if (city && city !== 'all') params.set('city', city);
        if (routeId) params.set('routeId', routeId);
        if (activeOnly) params.set('activeOnly', 'true');

        try {
            const res = await fetch(`${getApiBase()}/api/breakdowns?${params.toString()}`);
            if (res.ok) {
                const data = await res.json();
                if (data && data.success && Array.isArray(data.data)) {
                    if (!city && !routeId && !activeOnly) {
                        writeLocalCache(data.data);
                    }
                    return data.data;
                }
            }
        } catch (e) {}

        let list = readLocalCache();
        if (city && city.toLowerCase() !== 'all') {
            list = list.filter(b => (b.city || '').toLowerCase() === city.toLowerCase());
        }
        if (routeId) {
            list = list.filter(b =>
                (b.routeId || '').toLowerCase() === routeId.toLowerCase() ||
                (b.busNumber || '').toLowerCase() === routeId.toLowerCase()
            );
        }
        if (activeOnly) {
            list = list.filter(b => b.status !== 'RESOLVED');
        }
        return list.sort((a, b) => new Date(b.reportedAt || 0) - new Date(a.reportedAt || 0));
    }

    async function sendTelemetryPing(payload) {
        try {
            const res = await fetch(`${getApiBase()}/api/telemetry/gps`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            if (res.ok) {
                const data = await res.json();
                if (data && data.incident) {
                    const cache = readLocalCache().filter(b => b.id !== data.incident.id);
                    cache.unshift(data.incident);
                    writeLocalCache(cache);
                }
                return data;
            }
        } catch (e) {}

        // Static fallback for Level 1 GPS stationary detection
        if (Number(payload.speedKmh ?? 0) === 0 && Number(payload.stationarySeconds ?? 0) >= 300) {
            const list = readLocalCache();
            const stationaryMinutes = Math.max(5, Math.round(Number(payload.stationarySeconds) / 60));
            let existing = list.find(
                b => b.status !== 'RESOLVED' && (b.busId === payload.busId || b.routeId === payload.routeId)
            );
            if (!existing) {
                existing = {
                    id: 'INC-' + Date.now().toString(36).toUpperCase().slice(-6),
                    busId: payload.busId || `BUS-${payload.routeId || '500A'}`,
                    busNumber: payload.busNumber || payload.routeId || '500A',
                    routeId: payload.routeId || '500A',
                    routeName: payload.routeName || `Route ${payload.routeId || '500A'}`,
                    city: payload.city || 'Bangalore',
                    driverId: payload.driverId || 'DRV-AUTO',
                    driverName: payload.driverName || 'Assigned Pilot',
                    latitude: Number(payload.latitude ?? 12.9177),
                    longitude: Number(payload.longitude ?? 77.6238),
                    locationName: payload.locationName || 'Route Corridor',
                    status: 'POSSIBLE_BREAKDOWN',
                    detectionLevel: 'AUTO_GPS',
                    reason: `Abnormal stop detected via GPS (stationary for ${stationaryMinutes} mins, speed 0 km/h). Pending driver/dispatcher confirmation.`,
                    stationaryMinutes,
                    lastGpsUpdateSec: Number(payload.lastGpsUpdateSec ?? 3),
                    reportedAt: new Date().toISOString(),
                    confirmedAt: null,
                    estimatedRepairTime: 'Pending assessment',
                    replacementBus: null,
                    resolvedAt: null
                };
                list.unshift(existing);
                writeLocalCache(list);
            }
            return { success: true, anomalyDetected: true, status: existing.status, incident: existing };
        }
        return { success: true, anomalyDetected: false, status: 'RUNNING' };
    }

    function getAuthHeaders() {
        if (window.TransitAuth && typeof window.TransitAuth.getAuthHeaders === 'function') {
            return window.TransitAuth.getAuthHeaders();
        }
        const t = localStorage.getItem('spt-auth-token') || '';
        return t ? { 'Authorization': `Bearer ${t}`, 'X-Transit-Token': t } : {};
    }

    async function reportBreakdown(payload) {
        try {
            const res = await fetch(`${getApiBase()}/api/breakdowns/report`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
                body: JSON.stringify(payload)
            });
            const data = await res.json();
            if (res.status === 401 || res.status === 403) {
                return { success: false, error: data.error || 'Unauthorized' };
            }
            if (res.ok && data && data.incident) {
                const cache = readLocalCache().filter(b => b.id !== data.incident.id);
                cache.unshift(data.incident);
                writeLocalCache(cache);
                return data;
            }
        } catch (e) {}

        // Static fallback
        const list = readLocalCache();
        const nowIso = new Date().toISOString();
        const busNumber = payload.busNumber || payload.routeId || '500A';
        const incident = {
            id: payload.incidentId || ('INC-' + Date.now().toString(36).toUpperCase().slice(-6)),
            busId: payload.busId || `BUS-${busNumber}`,
            busNumber,
            routeId: payload.routeId || busNumber,
            routeName: payload.routeName || `Route ${busNumber}`,
            city: payload.city || 'Bangalore',
            driverId: payload.driverId || 'DRV-101',
            driverName: payload.driverName || 'Ramesh Kumar',
            latitude: Number(payload.latitude ?? 12.9177),
            longitude: Number(payload.longitude ?? 77.6238),
            locationName: payload.locationName || 'Silk Board Road',
            status: 'BREAKDOWN',
            detectionLevel: 'DRIVER_REPORTED',
            reason: payload.reason || 'Tyre puncture',
            stationaryMinutes: Number(payload.stationaryMinutes ?? 1),
            lastGpsUpdateSec: 3,
            reportedAt: nowIso,
            confirmedAt: nowIso,
            estimatedRepairTime: payload.estimatedRepairTime || '45 mins',
            replacementBus: null,
            resolvedAt: null
        };
        const filtered = list.filter(b => b.id !== incident.id);
        filtered.unshift(incident);
        writeLocalCache(filtered);
        return { success: true, message: `Breakdown confirmed for Bus ${busNumber}`, incident };
    }

    async function confirmBreakdown(id, reason, estimatedRepairTime) {
        try {
            const res = await fetch(`${getApiBase()}/api/breakdowns/${encodeURIComponent(id)}/confirm`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
                body: JSON.stringify({ reason, estimatedRepairTime })
            });
            if (res.ok) {
                const data = await res.json();
                if (data && data.incident) {
                    const cache = readLocalCache().map(b => b.id === id ? data.incident : b);
                    writeLocalCache(cache);
                }
                return data;
            }
        } catch (e) {}

        const list = readLocalCache();
        const inc = list.find(b => b.id === id);
        if (inc) {
            inc.status = inc.replacementBus ? 'REPLACEMENT_ASSIGNED' : 'BREAKDOWN';
            inc.detectionLevel = 'DISPATCHER_VERIFIED';
            if (reason) inc.reason = reason;
            if (estimatedRepairTime) inc.estimatedRepairTime = estimatedRepairTime;
            inc.confirmedAt = new Date().toISOString();
            writeLocalCache(list);
            return { success: true, incident: inc };
        }
        return { success: false };
    }

    async function assignReplacement(id, payload) {
        try {
            const res = await fetch(`${getApiBase()}/api/breakdowns/${encodeURIComponent(id)}/replacement`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
                body: JSON.stringify(payload)
            });
            if (res.ok) {
                const data = await res.json();
                if (data && data.incident) {
                    const cache = readLocalCache().map(b => b.id === id ? data.incident : b);
                    writeLocalCache(cache);
                }
                return data;
            }
        } catch (e) {}

        const list = readLocalCache();
        const inc = list.find(b => b.id === id);
        if (inc) {
            inc.replacementBus = {
                busId: payload.replacementBusId || `KA-01-F-${payload.replacementBusNumber || '512B'}`,
                busNumber: payload.replacementBusNumber || '512B',
                etaMinutes: Number(payload.etaMinutes ?? 12),
                pickupStop: payload.pickupStop || inc.locationName || 'Nearest Stop',
                latitude: inc.latitude - 0.008,
                longitude: inc.longitude - 0.009,
                assignedAt: new Date().toISOString(),
                status: 'EN_ROUTE'
            };
            inc.status = 'REPLACEMENT_ASSIGNED';
            writeLocalCache(list);
            return { success: true, incident: inc };
        }
        return { success: false };
    }

    async function resolveBreakdown(id) {
        try {
            const res = await fetch(`${getApiBase()}/api/breakdowns/${encodeURIComponent(id)}/resolve`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json', ...getAuthHeaders() }
            });
            if (res.ok) {
                const data = await res.json();
                if (data && data.incident) {
                    const cache = readLocalCache().map(b => b.id === id ? data.incident : b);
                    writeLocalCache(cache);
                }
                return data;
            }
        } catch (e) {}

        const list = readLocalCache();
        const inc = list.find(b => b.id === id);
        if (inc) {
            inc.status = 'RESOLVED';
            inc.resolvedAt = new Date().toISOString();
            writeLocalCache(list);
            return { success: true, incident: inc };
        }
        return { success: false };
    }

    function renderBreakdownAlertCard(inc) {
        const isPossible = inc.status === 'POSSIBLE_BREAKDOWN';
        const hasRep = Boolean(inc.replacementBus && inc.replacementBus.busNumber);
        const reportedAgo = formatTimeAgo(inc.reportedAt);
        const trackRoute = encodeURIComponent(inc.routeId || inc.busNumber || '500A');
        const trackCity = encodeURIComponent(inc.city || 'Bangalore');

        if (isPossible) {
            return `
                <div class="breakdown-alert-card possible-breakdown animate-fade-in-up" style="background: linear-gradient(135deg, rgba(245, 158, 11, 0.14) 0%, rgba(15, 23, 42, 0.85) 100%); border: 1px solid rgba(245, 158, 11, 0.45); border-left: 5px solid #F59E0B; border-radius: 16px; padding: 1.25rem 1.4rem; margin-bottom: 1rem; box-shadow: 0 10px 30px rgba(0,0,0,0.25);">
                    <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.6rem; margin-bottom: 0.65rem;">
                        <span style="display: inline-flex; align-items: center; gap: 0.45rem; font-size: 0.78rem; font-weight: 800; letter-spacing: 0.04em; color: #FBBF24; background: rgba(245, 158, 11, 0.16); padding: 0.25rem 0.7rem; border-radius: 999px;">
                            <i class="fa-solid fa-satellite-dish fa-beat"></i> AUTO GPS ANOMALY DETECTED
                        </span>
                        <span style="font-size: 0.78rem; color: var(--text-muted);">
                            Last GPS update: <strong style="color: #34D399;">${inc.lastGpsUpdateSec || 12} seconds ago</strong>
                        </span>
                    </div>
                    <h4 style="margin: 0 0 0.45rem 0; font-size: 1.12rem; color: #FFFFFF; font-weight: 800;">
                        ⚠️ Bus ${inc.busNumber} may be experiencing a breakdown
                    </h4>
                    <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 0.5rem; font-size: 0.86rem; color: #E2E8F0; margin-bottom: 0.8rem;">
                        <div><i class="fa-solid fa-location-dot" style="color: #FBBF24;"></i> Last location: <strong>${inc.locationName}</strong></div>
                        <div><i class="fa-solid fa-stopwatch" style="color: #FBBF24;"></i> Stationary for: <strong>${inc.stationaryMinutes || 8} minutes</strong></div>
                        <div><i class="fa-solid fa-route" style="color: #38BDF8;"></i> Route: <strong>${inc.routeName || inc.routeId}</strong></div>
                    </div>
                    <p style="margin: 0 0 0.9rem 0; font-size: 0.82rem; color: var(--text-secondary);">
                        GPS detected speed 0 km/h for an unusually long duration. Awaiting driver or dispatcher confirmation.
                    </p>
                    <div style="display: flex; gap: 0.6rem; flex-wrap: wrap;">
                        <a href="tracking.html?route=${trackRoute}&city=${trackCity}" class="sim-btn" style="text-decoration: none; font-size: 0.82rem; padding: 0.45rem 0.9rem; color: #38BDF8;">
                            <i class="fa-solid fa-map-location-dot"></i> Inspect on Live Map
                        </a>
                    </div>
                </div>
            `;
        }

        return `
            <div class="breakdown-alert-card confirmed-breakdown animate-fade-in-up" style="background: linear-gradient(135deg, rgba(239, 68, 68, 0.16) 0%, rgba(15, 23, 42, 0.9) 100%); border: 1px solid rgba(239, 68, 68, 0.45); border-left: 5px solid #EF4444; border-radius: 16px; padding: 1.35rem 1.5rem; margin-bottom: 1rem; box-shadow: 0 12px 32px rgba(239, 68, 68, 0.15);">
                <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.6rem; margin-bottom: 0.7rem;">
                    <span style="display: inline-flex; align-items: center; gap: 0.45rem; font-size: 0.78rem; font-weight: 800; letter-spacing: 0.05em; color: #FCA5A5; background: rgba(239, 68, 68, 0.22); padding: 0.28rem 0.75rem; border-radius: 999px;">
                        <i class="fa-solid fa-triangle-exclamation fa-beat"></i> 🚨 LIVE TRANSIT ALERT
                    </span>
                    <span style="font-size: 0.78rem; color: var(--text-muted);">
                        🕐 Reported ${reportedAgo}
                    </span>
                </div>
                <h4 style="margin: 0 0 0.4rem 0; font-size: 1.18rem; color: #FFFFFF; font-weight: 800;">
                    Bus ${inc.busNumber} has broken down
                </h4>
                <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 0.5rem; font-size: 0.88rem; color: #E2E8F0; margin-bottom: 0.9rem;">
                    <div><i class="fa-solid fa-route" style="color: #38BDF8;"></i> Route: <strong>${inc.routeName || inc.routeId}</strong></div>
                    <div><i class="fa-solid fa-wrench" style="color: #F87171;"></i> Reason: <strong>${inc.reason || 'Mechanical issue'}</strong></div>
                    <div><i class="fa-solid fa-location-dot" style="color: #F87171;"></i> Location: <strong>${inc.locationName}</strong></div>
                </div>
                ${hasRep ? `
                    <div style="background: rgba(16, 185, 129, 0.12); border: 1px solid rgba(16, 185, 129, 0.4); border-radius: 12px; padding: 0.9rem 1.1rem; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.8rem;">
                        <div>
                            <div style="font-size: 0.92rem; font-weight: 800; color: #34D399;">
                                🔄 Replacement Bus: ${inc.replacementBus.busNumber}
                            </div>
                            <div style="font-size: 0.82rem; color: #E2E8F0; margin-top: 0.2rem;">
                                ⏱ ETA: <strong>${inc.replacementBus.etaMinutes} minutes</strong> &bull; Pickup: <strong>${inc.replacementBus.pickupStop || inc.locationName}</strong>
                            </div>
                        </div>
                        <a href="tracking.html?route=${trackRoute}&city=${trackCity}&replacement=${encodeURIComponent(inc.replacementBus.busNumber)}" class="btn-primary" style="text-decoration: none; padding: 0.55rem 1.1rem; font-size: 0.84rem; font-weight: 700; background: linear-gradient(135deg, #10B981 0%, #059669 100%); border: none; color: #FFFFFF;">
                            <i class="fa-solid fa-location-arrow"></i> TRACK REPLACEMENT BUS
                        </a>
                    </div>
                ` : `
                    <div style="background: rgba(255, 255, 255, 0.04); border: 1px dashed rgba(255, 255, 255, 0.15); border-radius: 10px; padding: 0.75rem 1rem; font-size: 0.84rem; color: #CBD5E1; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.6rem;">
                        <span>This bus is currently unavailable. Dispatcher is assigning a replacement bus.</span>
                        <a href="routes.html" class="sim-btn" style="text-decoration: none; font-size: 0.8rem; padding: 0.4rem 0.8rem; color: #38BDF8;">
                            View Alternate Routes
                        </a>
                    </div>
                `}
            </div>
        `;
    }

    window.TransitBreakdownEngine = {
        getApiBase,
        fetchBreakdowns,
        sendTelemetryPing,
        reportBreakdown,
        confirmBreakdown,
        assignReplacement,
        resolveBreakdown,
        renderBreakdownAlertCard,
        formatTimeAgo
    };
})();
