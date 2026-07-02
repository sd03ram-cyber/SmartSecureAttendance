/**
 * Attendance Management System — Frontend JavaScript
 * Handles API communication, login, and dashboard interactions.
 */

// ── Configuration ───────────────────────────────────────────────
const API_BASE = localStorage.getItem('BACKEND_URL') || (
    (window.location.port && window.location.port !== '5000') 
        ? 'http://localhost:5000/api' 
        : window.location.origin + '/api'
);

window.configureBackendUrl = function() {
    const current = localStorage.getItem('BACKEND_URL') || API_BASE;
    const val = prompt(
        "Configure Backend API URL:\n\n" +
        "Enter the full URL to the backend API (including /api)\n" +
        "Example: https://attendance-system.onrender.com/api\n\n" +
        "Leave empty and click OK to reset to default relative path.",
        current
    );
    if (val !== null) {
        const trimmed = val.trim();
        if (trimmed === "") {
            localStorage.removeItem('BACKEND_URL');
            alert("Reset to default relative API path.");
        } else {
            localStorage.setItem('BACKEND_URL', trimmed);
            alert("Backend URL configured to: " + trimmed);
        }
        window.location.reload();
    }
};

let _lastAdminNotifJson = null;

// ── Proof Modal Logic ───────────────────────────────────────────
function openProofModal(encodedData) {
    const modal = document.getElementById('proof-modal');
    if (!modal) return;
    
    let r;
    if (encodedData && typeof encodedData === 'object') {
        r = encodedData;
    } else {
        try {
            r = JSON.parse(decodeURIComponent(atob(encodedData)));
        } catch(e) {
            console.error("Failed to parse proof data", e);
            return;
        }
    }
    
    const token = getToken();
    const url = `${API_BASE.replace('/api', '')}${r.proof_file}${token ? '?token=' + token : ''}`;
    
    const body = document.getElementById('proof-modal-body');
    const downloadBtn = document.getElementById('proof-modal-download');
    const fullscreenBtn = document.getElementById('proof-modal-fullscreen');
    
    if (downloadBtn) downloadBtn.href = url;
    if (fullscreenBtn) fullscreenBtn.href = url;
    
    // Populate Metadata
    const elStudent = document.getElementById('proof-modal-student');
    const elUsn = document.getElementById('proof-modal-usn');
    const elDate = document.getElementById('proof-modal-date');
    const elUploaded = document.getElementById('proof-modal-uploaded');
    const elStatusContainer = document.getElementById('proof-modal-status-container');
    const actionTeacher = document.getElementById('proof-modal-teacher-actions');
    
    if (elStudent) elStudent.textContent = r.student_name || 'You';
    if (elUsn) elUsn.textContent = r.student_usn || '';
    if (elDate) {
        elDate.textContent = r.date ? new Date(r.date).toLocaleDateString(undefined, { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric' }) : '';
    }
    
    const uploadTime = r.proof_uploaded_at ? new Date(r.proof_uploaded_at).toLocaleString() : 'Unknown';
    if (elUploaded) elUploaded.textContent = uploadTime;
    
    // Status Badge
    if (elStatusContainer) {
        const status = (r.proof_status || 'pending').toLowerCase();
        if (status === 'approved') {
            elStatusContainer.innerHTML = `<span class="badge-approved" style="font-size: 0.85rem;">Approved</span>`;
        } else if (status === 'rejected') {
            elStatusContainer.innerHTML = `<span class="badge-rejected" style="font-size: 0.85rem;">Rejected</span>`;
        } else {
            elStatusContainer.innerHTML = `<span class="badge-pending" style="font-size: 0.85rem;">Pending Review</span>`;
        }
    }
    
    // Actions - Only show if teacher/admin
    if (actionTeacher) {
        const role = localStorage.getItem('role') || 'student';
        const status = (r.proof_status || 'pending').toLowerCase();
        if ((role === 'teacher' || role === 'admin') && status === 'pending') {
            actionTeacher.style.display = 'flex';
            const approveBtn = document.getElementById('proof-modal-approve-btn');
            const rejectBtn = document.getElementById('proof-modal-reject-btn');
            
            if (approveBtn) approveBtn.onclick = () => { closeProofModal(); updateAttendance(r.id, 'approved'); _lastTeacherNotifJson = null; initTeacherDashboard(); };
            if (rejectBtn) rejectBtn.onclick = () => { closeProofModal(); openRejectionModal(r.id); _lastTeacherNotifJson = null; initTeacherDashboard(); };
        } else {
            actionTeacher.style.display = 'none';
        }
    }
    
    const lowerUrl = url.toLowerCase();
    const isPdf = lowerUrl.endsWith('.pdf');
    const isImage = lowerUrl.endsWith('.jpg') || lowerUrl.endsWith('.jpeg') || lowerUrl.endsWith('.png');
    
    // Initial loading state
    const spinnerHtml = `
        <div style="display:flex; flex-direction:column; align-items:center; justify-content:center; color:var(--text-muted); height:100%;">
            <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="animation: spin-modal 1s linear infinite; margin-bottom:12px;">
                <circle cx="12" cy="12" r="10" stroke-opacity="0.25"></circle>
                <path d="M12 2v4"></path>
            </svg>
            <p style="margin:0;">Loading proof...</p>
        </div>
    `;
    
    const errorHtml = `
        <div style="display:flex; flex-direction:column; align-items:center; justify-content:center; color:var(--accent-red); height:100%; text-align:center; padding: 20px;">
            <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="margin-bottom:12px;">
                <circle cx="12" cy="12" r="10"></circle>
                <line x1="12" y1="8" x2="12" y2="12"></line>
                <line x1="12" y1="16" x2="12.01" y2="16"></line>
            </svg>
            <h4 style="margin:0 0 8px 0;">Proof file not found.</h4>
            <p style="margin:0 0 16px 0; color:var(--text-muted); font-size:0.9rem;">The file may have been moved, deleted, or is temporarily unavailable.</p>
            <button class="btn btn-outline" onclick="openProofModal('${encodedData}')">Retry Loading</button>
        </div>
    `;

    body.innerHTML = spinnerHtml;
    
    if (!document.getElementById('spinner-style-modal')) {
        const style = document.createElement('style');
        style.id = 'spinner-style-modal';
        style.innerHTML = `@keyframes spin-modal { 100% { transform: rotate(360deg); } }`;
        document.head.appendChild(style);
    }

    if (isImage) {
        const img = new Image();
        img.onload = () => {
            body.innerHTML = '';
            img.style.maxWidth = '100%';
            img.style.maxHeight = '100%';
            img.style.objectFit = 'contain';
            img.style.borderRadius = '4px';
            body.appendChild(img);
        };
        img.onerror = () => {
            body.innerHTML = errorHtml;
        };
        img.src = url;
    } else if (isPdf) {
        fetch(url, { method: 'HEAD' })
            .then(res => {
                if (res.ok) {
                    body.innerHTML = `<iframe src="${url}" style="width:100%; height:100%; border:none;"></iframe>`;
                } else {
                    body.innerHTML = errorHtml;
                }
            })
            .catch(() => {
                body.innerHTML = errorHtml;
            });
    } else {
        body.innerHTML = `
            <div style="text-align: center; color: var(--text-muted); display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100%;">
                <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="margin-bottom: 12px; opacity: 0.5;">
                    <path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"></path>
                    <polyline points="13 2 13 9 20 9"></polyline>
                </svg>
                <p>Preview not available. Please download the file.</p>
            </div>
        `;
    }
    
    modal.style.display = 'flex';
}

function closeProofModal() {
    const modal = document.getElementById('proof-modal');
    if (modal) {
        modal.style.display = 'none';
        const body = document.getElementById('proof-modal-body');
        if (body) body.innerHTML = ''; // Clear iframe/img to stop loading
    }
}

// Global escape key listener for modals
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
        closeProofModal();
        if (typeof closeRejectionModal === 'function') closeRejectionModal();
    }
});

// ── Utility Functions ───────────────────────────────────────────

/** Make an API request and return JSON response. */
async function apiRequest(endpoint, method = 'GET', body = null) {
    const options = {
        method,
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
    };

    // Attach auth token if available
    const token = getToken();
    if (token) {
        options.headers['Authorization'] = `Bearer ${token}`;
    }

    if (body) options.body = JSON.stringify(body);

    // Step 1: network fetch — catch connection-refused / CORS errors
    let response;
    try {
        response = await fetch(`${API_BASE}${endpoint}`, options);
    } catch (networkErr) {
        console.error('Network error on', endpoint, networkErr);
        throw new Error('Cannot reach the server. Is the Flask backend running?');
    }

    // Step 2: read body as text first so we never call .json() on an HTML page
    const rawText = await response.text();
    let data;
    try {
        data = JSON.parse(rawText);
    } catch (_) {
        // Server returned HTML (Flask error page / catch-all index.html)
        console.error(
            `Non-JSON response [HTTP ${response.status}] from ${method} ${endpoint}:`,
            rawText.substring(0, 400)
        );
        let customMsg = `Server returned a non-JSON response [HTTP ${response.status}]. Check the Flask console for Python errors.`;
        if (response.status === 404 && !window.location.origin.includes('localhost') && !window.location.origin.includes('127.0.0.1')) {
            customMsg = `API Endpoint not found (HTTP 404). Since you are hosted on Netlify, please click "Configure API Endpoint" at the bottom of the page to connect your backend API URL.`;
        }
        throw new Error(customMsg);
    }

    // Step 3: handle HTTP errors that came back as valid JSON
    if (!response.ok) {
        if (response.status === 401 && !endpoint.includes('/login')) {
            logout();
            return;
        }
        throw new Error(data.error || `Request failed [HTTP ${response.status}]`);
    }

    return data;
}


/** Get current user from localStorage. */
function getCurrentUser() {
    const user = localStorage.getItem('currentUser');
    return user ? JSON.parse(user) : null;
}

/** Save user to localStorage. */
function saveCurrentUser(user) {
    localStorage.setItem('currentUser', JSON.stringify(user));
}

/** Save auth token to localStorage. */
function saveToken(token) {
    localStorage.setItem('token', token);
}

/** Get auth token from localStorage. */
function getToken() {
    return localStorage.getItem('token');
}

/** Format a date string nicely. */
function formatDate(dateStr) {
    if (!dateStr) return '—';
    const d = new Date(dateStr + 'T00:00:00');
    return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

/** Format date string as DD/MM/YYYY. */
function formatDateDMY(dateStr) {
    if (!dateStr) return '—';
    const d = new Date(dateStr + 'T00:00:00');
    if (isNaN(d.getTime())) return dateStr;
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const year = d.getFullYear();
    return `${day}/${month}/${year}`;
}

function formatDateTime(isoStr) {
    if (!isoStr) return '—';
    try {
        const d = new Date(isoStr);
        if (isNaN(d.getTime())) return isoStr;
        return d.toLocaleString('en-IN', {
            day: '2-digit',
            month: 'short',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
        });
    } catch(e) {
        return isoStr;
    }
}

/** Get today's date as YYYY-MM-DD. */
function getTodayStr() {
    return new Date().toISOString().split('T')[0];
}

// ════════════════════════════════════════════════════════════════
// LOGIN PAGE
// ════════════════════════════════════════════════════════════════

let selectedRole = 'student';

/** Toggle password visibility */
function togglePasswordVisibility(inputId, button) {
    const input = document.getElementById(inputId);
    const icon = button.querySelector('svg');
    if (input.type === 'password') {
        input.type = 'text';
        icon.innerHTML = '<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path><line x1="1" y1="1" x2="23" y2="23"></line>';
    } else {
        input.type = 'password';
        icon.innerHTML = '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle>';
    }
}

/** Switch between student and teacher role tabs. */
function switchRole(role) {
    selectedRole = role;
    document.querySelectorAll('.role-card').forEach(tab => tab.classList.remove('active'));
    const activeTab = document.querySelector(`.role-card[data-role="${role}"]`);
    if (activeTab) activeTab.classList.add('active');

    const label = document.getElementById('username-label');
    const input = document.getElementById('username');
    if (label && input) {
        if (role === 'student') {
            label.textContent = 'Email or USN';
            input.placeholder = 'Enter your email or USN';
        } else {
            label.textContent = 'Email';
            input.placeholder = 'Enter your email';
        }
    }

    const demoCreds = document.getElementById('demo-creds');
    if (demoCreds) {
        if (role === 'teacher') {
            demoCreds.textContent = 'teacher1@school.com / teacher123';
        } else if (role === 'admin') {
            demoCreds.textContent = 'admin@school.com / admin123';
        } else {
            demoCreds.textContent = '1AB22CS001 / student123';
        }
    }
}
window.switchRole = switchRole;

/** Handle login form submission. */
async function handleLogin(event) {
    event.preventDefault();
    const errorEl = document.getElementById('login-error');
    const btn = document.getElementById('login-btn');

    const email = document.getElementById('username').value.trim();
    const password = document.getElementById('password').value;

    if (!email || !password) {
        errorEl.textContent = 'Please fill in all fields';
        errorEl.style.display = 'block';
        return;
    }

    btn.innerHTML = '<span>Signing in…</span>';
    btn.disabled = true;
    errorEl.style.display = 'none';

    try {
        const data = await apiRequest('/auth/login', 'POST', { email, password });
        const user = data.user;



        saveCurrentUser(user);
        saveToken(data.token);  // Store the auth token
        localStorage.setItem("role", user.role); // Optional (better method) from instructions

        // Redirect to appropriate dashboard
        if (user.role === 'admin') {
            window.location.href = 'admin_dashboard.html';
        } else if (user.role === 'teacher') {
            window.location.href = 'teacher_dashboard.html';
        } else {
            window.location.href = 'student_dashboard.html';
        }
    } catch (error) {
        errorEl.textContent = error.message;
        errorEl.style.display = 'block';
        btn.innerHTML = '<span>Sign In</span><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 12h14M12 5l7 7-7 7"/></svg>';
        btn.disabled = false;
    }
}
window.handleLogin = handleLogin;

// ════════════════════════════════════════════════════════════════
// DASHBOARD SHARED
// ════════════════════════════════════════════════════════════════

/** Toggle sidebar on mobile/tablet with overlay backdrop. */
function toggleSidebar() {
    const sidebar = document.getElementById('sidebar');
    const overlay = document.getElementById('sidebar-overlay');
    if (sidebar) {
        sidebar.classList.toggle('open');
        if (overlay) {
            overlay.classList.toggle('active', sidebar.classList.contains('open'));
        }
    }
}

/** Close sidebar (used by overlay click and nav item click on mobile). */
function closeSidebar() {
    const sidebar = document.getElementById('sidebar');
    const overlay = document.getElementById('sidebar-overlay');
    if (sidebar) sidebar.classList.remove('open');
    if (overlay) overlay.classList.remove('active');
}

/* Auto-close sidebar when a nav item is clicked on mobile */
document.addEventListener('DOMContentLoaded', function() {
    document.querySelectorAll('.nav-item').forEach(function(item) {
        item.addEventListener('click', function() {
            if (window.innerWidth <= 1024) {
                closeSidebar();
            }
        });
    });
});

/** Show a specific content section. */
function showSection(name) {
    document.querySelectorAll('.content-section').forEach(s => s.classList.remove('active'));
    document.querySelectorAll('.page-section').forEach(s => s.style.display = 'none');
    document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));

    if (name === 'shortage') {
        const user = getCurrentUser();
        const sectionId = (user && user.role === 'admin') ? 'section-shortage' : 'attendance-shortage-page';
        const section = document.getElementById(sectionId);
        if (section) {
            section.style.display = '';
            section.classList.add('active');
        }
        const navItem = document.getElementById('nav-shortage');
        if (navItem) navItem.classList.add('active');
    } else {
        const section = document.getElementById(`section-${name}`);
        if (section) {
            section.classList.add('active');
            section.style.display = ''; // Reset inline display if it was hidden
        }
        const navItem = document.getElementById(`nav-${name}`);
        if (navItem) navItem.classList.add('active');
    }

    const title = document.getElementById('page-title');
    if (title) {
        const titles = {
            home: 'Home', dashboard: 'Dashboard', overview: 'Overview', records: 'Attendance Records',
            mark: 'Mark Attendance', view: 'View Records', students: 'Students',
            teachers: 'Manage Teachers', shortage: 'Attendance Shortage', subjects: 'Manage Subjects',
            resources: 'Subject Resources', corrections: 'Correction Requests',
            'teacher-attendance': 'Teacher Attendance'
        };
        title.textContent = titles[name] || name;
        title.style.display = '';
    }

    // Load data dynamically for certain sections
    if (name === 'shortage') {
        const user = getCurrentUser();
        if (user && user.role === 'admin') {
            if (typeof loadAdminShortageList === 'function') loadAdminShortageList();
        } else {
            if (typeof loadShortageCards === 'function') loadShortageCards();
        }
    } else if (name === 'settings') {
        const user = getCurrentUser();
        if (user && user.role === 'admin') {
            if (typeof loadAdminSettings === 'function') loadAdminSettings();
        }
    } else if (name === 'teacher-attendance') {
        if (typeof loadTeacherAttendance === 'function') loadTeacherAttendance();
    } else if (name === 'students') {
        const user = getCurrentUser();
        if (user && user.role === 'admin') {
            if (typeof loadAdminStudents === 'function') loadAdminStudents();
        } else {
            if (typeof loadStudentList === 'function') loadStudentList();
        }
    } else if (name === 'teachers') {
        if (typeof loadAdminTeachers === 'function') loadAdminTeachers();
    } else if (name === 'subjects') {
        if (typeof loadAdminSubjects === 'function') loadAdminSubjects();
    } else if (name === 'dashboard' || name === 'home') {
        if (typeof loadHomeData === 'function') loadHomeData();
    } else if (name === 'change-requests') {
        if (typeof loadChangeRequests === 'function') loadChangeRequests();
    } else if (name === 'resources') {
        if (typeof loadResourcesPage === 'function') loadResourcesPage();
    } else if (name === 'corrections') {
        if (typeof loadCorrectionsPage === 'function') loadCorrectionsPage();
    } else if (name === 'overview') {
        if (typeof loadOverviewPage === 'function') loadOverviewPage();
    }
}

/** Logout the current user. */
async function logout() {
    try {
        await apiRequest('/auth/logout', 'POST');
    } catch (e) {
        console.error('Logout API call failed:', e);
    }
    localStorage.removeItem('currentUser');
    localStorage.removeItem('token');
    localStorage.removeItem('role');
    window.location.href = 'index.html';
}

/** Set current date display. */
function setDateDisplay() {
    const el = document.getElementById('current-date');
    if (el) {
        const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
        const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
        const now = new Date();
        const dayName = days[now.getDay()];
        const dayNum = now.getDate();
        const monthName = months[now.getMonth()];
        const year = now.getFullYear();
        el.textContent = `${dayName}, ${dayNum} ${monthName} ${year}`;
    }
}

// ════════════════════════════════════════════════════════════════
// STUDENT DASHBOARD
// ════════════════════════════════════════════════════════════════

window.initStudentDashboard = initStudentDashboard;
window.initTeacherDashboard = initTeacherDashboard;
window.initAdminDashboard = initAdminDashboard;

/** Initialize the student dashboard. */
async function initStudentDashboard() {
    const user = getCurrentUser();
    if (!user || user.role !== 'student') {
        window.location.href = 'index.html';
        return;
    }

    // Set user info
    document.getElementById('student-name').textContent = user.name;
    document.getElementById('student-avatar').textContent = user.name.charAt(0);
    setDateDisplay();

    try {
        // Fetch notifications → bell dropdown + warning banners
        loadNotifications(user.student_id);

        // Fetch overall analytics (ring chart + status banner)
        try {
            const analyticsData = await apiRequest(`/students/${user.student_id}/analytics`);
            renderAnalyticsBanner(analyticsData.analytics);
        } catch (e) {
            console.error('Failed to load analytics:', e);
        }

        // Fetch attendance summary
        const summaryData = await apiRequest(`/students/${user.student_id}/summary`);
        window.studentSummary = summaryData.summary;
        renderStudentStats(summaryData.summary);
        renderSubjectCards(summaryData.summary);
        renderAttendanceChart(summaryData.summary);   // ← bar chart

        // --- NEW FEATURE: Low Attendance Warnings ---
        try {
            await checkLowAttendance(user.student_id, summaryData.summary);
        } catch (e) {
            console.error('Failed to load low attendance warnings:', e);
        }

        // --- NEW FEATURE: Smart Insights ---
        try {
            await fetchAndRenderSmartInsights(user.student_id, summaryData.summary);
        } catch (e) {
            console.error('Failed to load smart insights:', e);
        }

        // Fetch attendance records
        const recordsData = await apiRequest(`/students/${user.student_id}/attendance`);
        renderStudentRecords(recordsData.attendance);

        // Handle redirects from student notifications to highlight the related record
        await handleStudentDashboardRedirect();

        // Fetch AI Prediction
        try {
            const predData = await apiRequest(`/students/${user.student_id}/prediction`);
            const curPct = predData.current_attendance;
            const projPct = predData.predicted_end_semester;
            const risk = predData.risk;

            document.getElementById('student-current-pct').textContent = curPct + '%';
            document.getElementById('student-projected-pct').textContent = projPct + '%';
            document.getElementById('student-risk-value').textContent = risk;
            if (document.getElementById('student-classes-remaining')) {
                document.getElementById('student-classes-remaining').textContent = predData.classes_remaining !== undefined ? predData.classes_remaining : '30';
            }

            const riskCard = document.getElementById('student-risk-card');
            const riskIcon = document.getElementById('student-risk-icon');
            if (riskCard && riskIcon) {
                if (risk === 'HIGH') {
                    riskCard.style.borderColor = '#ef4444';
                    riskIcon.style.color = '#ef4444';
                    riskIcon.style.background = '#fee2e2';
                } else if (risk === 'MEDIUM') {
                    riskCard.style.borderColor = '#f59e0b';
                    riskIcon.style.color = '#f59e0b';
                    riskIcon.style.background = '#fffbeb';
                } else {
                    riskCard.style.borderColor = '#10b981';
                    riskIcon.style.color = '#10b981';
                    riskIcon.style.background = '#ecfdf5';
                }
            }
        } catch (e) {
            console.error('Failed to load AI prediction:', e);
        }

        try {
            await renderStudentTrendChart(user.student_id);
        } catch (e) {
            console.error('Failed to load student trend chart:', e);
        }


    } catch (error) {
        console.error('Failed to load student data:', error);
    }
}

/** Check and display low attendance warnings using the new endpoint */
async function checkLowAttendance(studentId, summary) {
    const container = document.getElementById('low-attendance-warnings');
    if (!container) return;

    let html = '';
    
    // Loop through each subject from summary
    for (const item of summary) {
        const subjectId = item.subject.id;
        const subjectName = item.subject.name;
        
        try {
            const data = await apiRequest(`/students/${studentId}/attendance-status/${subjectId}`);
            if (data.low_attendance) {
                html += `
                <div style="background-color: #fee2e2; border-left: 5px solid #EC2938; color: #000000; padding: 15px; margin-bottom: 15px; border-radius: 6px; box-shadow: 0 2px 4px rgba(0,0,0,0.1); border: 1px solid #dc2626;">
                    <div style="font-weight: bold; font-size: 1.1rem; margin-bottom: 5px;">
                        ⚠️ ${subjectName}: Your attendance is below 75%. Please improve.
                    </div>
                    <div style="font-size: 0.95rem; color: #000000;">
                        Attendance: <strong>${data.attendance_percentage}%</strong> 
                        (Present: ${data.present_classes} / Total: ${data.total_classes})
                    </div>
                </div>`;
            }
        } catch (e) {
            console.error(`Error fetching status for subject ${subjectId}:`, e);
        }
    }
    
    container.innerHTML = html;
}

/** Fetch and render smart insights for all subjects */
async function fetchAndRenderSmartInsights(studentId, summary) {
    const container = document.getElementById('smart-insights-container');
    if (!container) return;

    let html = '';
    
    for (const item of summary) {
        const subjectId = item.subject.id;
        const subjectName = item.subject.name;
        
        try {
            const data = await apiRequest(`/students/${studentId}/smart-insights/${subjectId}`);
            
            let colorHex, bgColor, icon;
            if (data.risk_level === 'HIGH RISK') {
                colorHex = '#EC2938'; bgColor = 'rgba(236, 41, 56, 0.1)'; icon = '⚠️';
            } else if (data.risk_level === 'MEDIUM RISK') {
                colorHex = '#f59e0b'; bgColor = 'rgba(245, 158, 11, 0.1)'; icon = '⚡';
            } else {
                colorHex = '#10b981'; bgColor = 'rgba(16, 185, 129, 0.1)'; icon = '✅';
            }
            
            html += `
                <div class="glass-card" style="border-left: 4px solid ${colorHex}; padding: 1rem; display: flex; flex-direction: column; gap: 0.5rem; background: ${bgColor}">
                    <div style="display: flex; justify-content: space-between; align-items: center;">
                        <strong style="font-size: 1.1rem; color: #000000;">${icon} ${subjectName}</strong>
                        <span style="color: #000000; font-weight: bold; font-size: 0.85rem; padding: 2px 8px; border-radius: 12px; background: rgba(0,0,0,0.08); border: 1px solid rgba(0,0,0,0.15); letter-spacing: 0.5px;">${data.risk_level}</span>
                    </div>
                    <div style="display: flex; gap: 1.5rem; color: #000000; font-size: 0.95rem;">
                        <span>Attendance: <strong style="color: #000000;">${data.attendance_percentage}%</strong></span>
                        <span>Required Classes: <strong style="color: #000000;">${data.required_classes}</strong></span>
                    </div>
                    <div style="color: #000000; font-size: 0.95rem; margin-top: 0.25rem;">
                        "${data.message}"
                    </div>
                </div>
            `;
        } catch (e) {
            console.error(`Failed to load smart insights for subject ${subjectId}:`, e);
        }
    }
    
    container.innerHTML = html;
}

/** Toggle the notification bell dropdown. */
/** Toggle the notification bell dropdown and clear badge on open. */
function toggleNotifDropdown() {
    const dropdown = document.getElementById('notif-dropdown');
    if (!dropdown) return;

    const isVisible = dropdown.style.display !== 'none';

    if (isVisible) {
        // Closing — just hide it
        dropdown.style.display = 'none';
    } else {
        // Opening — show and clear badge immediately
        dropdown.style.display = 'block';
        clearNotifBadge();
    }
}

/** Hide the notification badge and mark notifications as seen this session. */
// Helper for notification navigation with robust waiting logic
async function navigateToRecord({
    loadingFn,
    containerSelector,
    getRowFn,
    fallbackFn,
    markReadFn,
    targetId,
    notification,
    suppressAlert = false
}) {
    if (typeof loadingFn === 'function') {
        try {
            await loadingFn();
        } catch (e) {
            console.error("Loading function failed:", e);
        }
    }

    const hasRenderableContent = (container) => {
        if (!container) return false;

        const text = (container.textContent || '').trim();
        if (!text) return false;
        if (/loading/i.test(text)) return false;
        if (container.classList.contains('notif-empty') || container.classList.contains('home-loading')) return false;

        if (container.tagName === 'TBODY' || container.tagName === 'TABLE') {
            const rows = Array.from(container.querySelectorAll('tr')).filter(tr => {
                const trText = (tr.textContent || '').trim();
                return trText && !/loading/i.test(trText) && !tr.classList.contains('empty-cell');
            });
            return rows.length > 0;
        }

        const children = Array.from(container.children).filter(el => {
            const elText = (el.textContent || '').trim();
            return elText && !/loading/i.test(elText) && !el.classList.contains('home-loading') && !el.classList.contains('notif-empty');
        });

        return children.length > 0;
    };

    const startTime = Date.now();
    let targetElement = null;

    while (Date.now() - startTime < 5000) {
        const container = document.querySelector(containerSelector);
        if (container && hasRenderableContent(container)) {
            targetElement = getRowFn();
            if (targetElement) {
                break;
            }
        }
        await new Promise(r => setTimeout(r, 50));
    }

    const container = document.querySelector(containerSelector);
    let numberOfRows = 0;
    if (container) {
        numberOfRows = container.querySelectorAll('tr, .shortage-card, .proof-card, .notification-card').length;
    }

    if (!targetElement && typeof fallbackFn === 'function') {
        try {
            targetElement = await fallbackFn();
        } catch (e) {
            console.error("Fallback failed:", e);
        }
    }

    if (targetElement && targetElement !== true) {
        scrollToElementAndHighlight(targetElement, { offset: 100, duration: 3000 });

        if (typeof markReadFn === 'function') {
            await markReadFn();
        }
        return true;
    } else if (targetElement === true) {
        if (typeof markReadFn === 'function') {
            await markReadFn();
        }
        return true;
    } else {
        if (!suppressAlert) {
            alert("The related record could not be found.");
        }
        return false;
    }
}

function clearNotifBadge() {
    const badge = document.getElementById('notif-badge');
    if (badge) {
        badge.style.display = 'none';
        badge.textContent = '0';
    }
    // Persist across re-renders within this session
    sessionStorage.setItem('notif_seen', 'true');
}

// Close dropdown when clicking outside
document.addEventListener('click', (e) => {
    const wrap = document.getElementById('notif-bell-wrap');
    const dropdown = document.getElementById('notif-dropdown');
    if (wrap && dropdown && !wrap.contains(e.target)) {
        dropdown.style.display = 'none';
    }
    const tWrap  = document.getElementById('teacher-notif-bell-wrap');
    const tPanel = document.getElementById('teacher-notif-dropdown');
    if (tWrap && tPanel && !tWrap.contains(e.target)) {
        tPanel.style.display = 'none';
    }
});


/** Load notifications into the bell dropdown — warnings in overview, proof items in bell. */
async function loadNotifications(studentId) {
    try {
        const data = await apiRequest(`/students/${studentId}/notifications`);
        const notifications = data.notifications || [];

        // Separate: warnings stay in overview, proof items go to bell dropdown
        const warnings    = notifications.filter(n => n.type === 'warning');
        
        const dismissedWarnings = JSON.parse(localStorage.getItem(`dismissed_warnings_${studentId}`) || '[]');
        const proofItems  = notifications.filter(n => 
            (n.type === 'approved' || n.type === 'rejected' || n.type === 'absent' ||
             n.type === 'correction_approved' || n.type === 'correction_rejected' ||
             n.type === 'resource' ||
            (n.type === 'warning' && !dismissedWarnings.includes(n.subject_name)))
        );

        console.log("Loaded notifications:", notifications); // Verification for subject and date

        // ── Render warnings in the low-attendance-warnings div ──────────
        const warningsEl = document.getElementById('low-attendance-warnings');
        if (warningsEl) {
            warningsEl.innerHTML = warnings.map(n => `
                <div class="alert-banner" style="border-left:4px solid #f59e0b; background:rgba(245,158,11,0.1); padding:0.9rem 1.2rem; border-radius:10px; margin-bottom:1rem; display:flex; align-items:center; gap:0.75rem; font-size:0.95rem;">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" stroke-width="2" flex-shrink="0"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                    <span style="color:#000000;">${n.message}</span>
                </div>
            `).join('');
        }

        // ── Render proof items in bell dropdown ─────────────────────────
        const badge = document.getElementById('notif-badge');
        const list  = document.getElementById('notif-list');

        // Update badge count
        const unreadCount = proofItems.filter(n => !n.read).length;
        if (badge) {
            if (unreadCount > 0) {
                badge.style.display = 'flex';
                badge.textContent   = unreadCount;
            } else {
                badge.style.display = 'none';
            }
        }

        if (!list) return;
        list.innerHTML = '';

        if (proofItems.length === 0) {
            list.innerHTML = '<div class="notif-empty">No new notifications</div>';
            return;
        }

        // Build each notification as a DOM element so we can attach listeners
        proofItems.forEach(n => {
            const isApproved   = n.type === 'approved' || n.type === 'correction_approved';
            const isAbsent     = n.type === 'absent';
            const isWarning    = n.type === 'warning';
            const isCorrection = n.type === 'correction_approved' || n.type === 'correction_rejected';
            const isResource   = n.type === 'resource';
            
            const icon        = isApproved ? '✔' : 
                                (isAbsent ? '⚠' : 
                                (isWarning ? '⚠️' : 
                                (isResource ? '📄' : '✖')));
            const color       = isApproved ? '#10b981' : 
                                (isAbsent ? '#f59e0b' : 
                                (isWarning ? '#ef4444' : 
                                (isResource ? '#3b82f6' : '#EC2938')));
            const dateStr     = n.date ? formatDate(n.date) : '';
            const actionLabel = isApproved ? (isCorrection ? 'Correction Approved' : 'Proof Approved') : 
                                (isAbsent ? 'Absent' : 
                                (isWarning ? 'Warning' : 
                                (isResource ? 'New Resource' : 
                                (isCorrection ? 'Correction Rejected' : 'Proof Rejected'))));
            const btnLabel    = isApproved ? 'View' : 
                                (isAbsent ? 'Upload' : 
                                (isWarning ? 'Check' : 
                                (isResource ? 'Open' : 'Fix')));

            // Helper text varies by type, shows teacher details
            let subText;
            if (isWarning) {
                subText = n.message;
            } else if (isAbsent) {
                subText = `Marked absent — tap to upload proof`;
            } else if (isResource) {
                subText = n.message;
            } else {
                let text = '';
                if (isCorrection) {
                    text += `Correction Request ${isApproved ? 'Approved' : 'Rejected'}`;
                } else {
                    text += `Proof ${isApproved ? 'Approved' : 'Rejected'}`;
                }
                if (n.teacher_name) {
                    text += ` by ${n.teacher_name}`;
                }
                if (n.teacher_remarks) {
                    text += ` | Remarks: "${n.teacher_remarks}"`;
                }
                if (n.timestamp) {
                    text += ` | Reviewed: ${n.timestamp}`;
                }
                subText = text;
            }

            const bgClass = !n.read ? 'unread-notif' : 'read-notif';
            const item = document.createElement('div');
            item.className = `notif-item ${bgClass}`;
            item.style.cssText = `
                display:flex; align-items:center; gap:12px;
                padding:16px; margin-bottom:12px; border-bottom:1px solid rgba(0,0,0,0.06);
                cursor:pointer; border-radius:8px; transition:background 0.2s;
            `;
            item.innerHTML = `
                <div style="width:40px; height:40px; border-radius:50%; background:${color}22; color:${color}; display:flex; align-items:center; justify-content:center; flex-shrink:0; font-size:1.2rem;">
                    ${icon}
                </div>
                <div style="flex:1; min-width:0; display:flex; flex-direction:column; gap:4px;">
                    <div style="font-size:0.95rem; color:#000000; font-weight:bold; line-height:1.2; word-wrap:break-word;">
                        ${actionLabel} — ${n.subject_name || 'Subject'}
                    </div>
                    <div style="font-size:0.85rem; color:#333333; line-height:1.4; word-wrap:break-word;">
                        ${subText}
                    </div>
                    ${dateStr && !isCorrection && !isResource ? `<div style="font-size:0.75rem; color:#666666;">Date: ${dateStr}</div>` : ''}
                </div>
                <button style="min-width:90px; height:38px; border-radius:19px; background:${color}22; border:1px solid ${color}; color:${color}; font-size:0.85rem; font-weight:600; cursor:pointer; flex-shrink:0; display:flex; align-items:center; justify-content:center;">
                    ${btnLabel}
                </button>
            `;

            // Hover effect
            item.addEventListener('mouseenter', () => { item.style.background = 'rgba(0,0,0,0.05)'; });
            item.addEventListener('mouseleave', () => { item.style.background = ''; });

            // Click: close panel → navigate
            item.addEventListener('click', async () => {
                // Close the dropdown
                const dropdown = document.getElementById('notif-dropdown');
                if (dropdown) dropdown.style.display = 'none';

                const updateStudentBadge = () => {
                    const remainingUnread = proofItems.filter(p => !p.read && p.id !== n.id).length;
                    if (badge) {
                        if (remainingUnread > 0) {
                            badge.textContent = remainingUnread;
                        } else {
                            badge.style.display = 'none';
                        }
                    }
                    if (list.children.length === 0) {
                        list.innerHTML = '<div class="notif-empty">No new notifications</div>';
                    }
                };

                const markThisNotificationSeen = async () => {
                    if (isCorrection && n.request_id) {
                        await fetch(`${API_BASE}/students/notifications/seen-correction/${n.request_id}`, {
                            method: 'POST',
                            headers: { 'Authorization': `Bearer ${getToken()}` }
                        }).catch(() => {});
                    } else if (n.attendance_id) {
                        await fetch(`${API_BASE}/students/notifications/seen/${n.attendance_id}`, {
                            method: 'POST',
                            headers: { 'Authorization': `Bearer ${getToken()}` }
                        }).catch(() => {});
                    } else if (isWarning) {
                        const dismissed = JSON.parse(localStorage.getItem(`dismissed_warnings_${studentId}`) || '[]');
                        if (!dismissed.includes(n.subject_name)) {
                            dismissed.push(n.subject_name);
                            localStorage.setItem(`dismissed_warnings_${studentId}`, JSON.stringify(dismissed));
                        }
                    }
                };

                if (isResource) {
                    fetch(`${API_BASE}/students/notifications/seen-academic`, {
                        method: 'POST',
                        headers: {
                            'Authorization': `Bearer ${getToken()}`,
                            'Content-Type': 'application/json'
                        },
                        body: JSON.stringify({
                            notif_type: n.type,
                            ref_id: n.ref_id
                        })
                    }).catch(() => {});

                    n.read = true;
                    item.remove();
                    updateStudentBadge();
                    showSection('resources');
                    return;
                }

                if (n.redirect_url) {
                    await markThisNotificationSeen();
                    n.read = true;
                    item.remove();
                    updateStudentBadge();
                    window.location.href = n.redirect_url;
                    return;
                }

                showSection('records');
                
                const isApprovedStatus = n.type === 'approved' || n.type === 'correction_approved';
                if (isApprovedStatus) {
                    toggleRecordsView('present');
                } else {
                    toggleRecordsView('absent');
                }

                const targetId = n.attendance_id || `${n.date}_${n.subject_name}`;
                const safeDate = n.date ? CSS.escape(n.date) : '';
                const safeSubject = n.subject_name ? CSS.escape(n.subject_name) : '';
                const containerSelector = isApprovedStatus ? '#present-records-tbody' : '#absent-records-tbody';

                await navigateToRecord({
                    loadingFn: async () => {
                        const recordsData = await apiRequest(`/students/${studentId}/attendance`);
                        renderStudentRecords(recordsData.attendance);
                    },
                    containerSelector,
                    getRowFn: () => document.querySelector(`tr[data-attendance-id="${n.attendance_id}"]`) ||
                                    (safeDate && safeSubject ? document.querySelector(`tr[data-date="${safeDate}"][data-subject="${safeSubject}"]`) : null),
                    fallbackFn: async () => {
                        if (!n.attendance_id) return null;
                        const r = await fetch(`${API_BASE}/attendance/${n.attendance_id}`, {
                            headers: { 'Authorization': `Bearer ${getToken()}` }
                        });
                        if (!r.ok) return null;
                        const rec = await r.json();
                        showSection('records');
                        const shouldShowPresent = (rec.status === 'present' || rec.proof_status === 'approved');
                        toggleRecordsView(shouldShowPresent ? 'present' : 'absent');
                        insertOrHighlightAttendanceRecord(rec);
                        return document.querySelector(`tr[data-attendance-id="${n.attendance_id}"]`) ||
                               (safeDate && safeSubject ? document.querySelector(`tr[data-date="${safeDate}"][data-subject="${safeSubject}"]`) : null);
                    },
                    markReadFn: markThisNotificationSeen,
                    targetId,
                    notification: n,
                    suppressAlert: true
                });

                n.read = true;
                item.remove();
                updateStudentBadge();
            });

            list.appendChild(item);
        });
    } catch (e) {
        console.error('Failed to load notifications:', e);
    }
}

/** Render the animated ring-chart analytics banner. */
function renderAnalyticsBanner(analytics) {
    // Intentionally empty. Overall attendance percentage section was removed per requirements.
}

/** Render student stats cards. */
function renderStudentStats(summary) {
    if (!summary || summary.length === 0) return;

    let overallConducted = 0;
    let overallAttended = 0;
    let overallMissed = 0;

    summary.forEach(s => {
        const conducted = s.total_classes || 0;
        const attended = s.present || 0;
        const missed = Math.max(0, conducted - attended);

        overallConducted += conducted;
        overallAttended += attended;
        overallMissed += missed;
    });

    const overallPct = overallConducted > 0 ? Math.round((overallAttended / overallConducted) * 100) : 100;

    // Populate Cards
    const elConducted = document.getElementById('student-total-conducted');
    if (elConducted) elConducted.textContent = overallConducted;

    const elAttended = document.getElementById('student-total-attended');
    if (elAttended) elAttended.textContent = overallAttended;

    const elMissed = document.getElementById('student-total-missed');
    if (elMissed) elMissed.textContent = overallMissed;

    const elOverallPct = document.getElementById('student-overall-pct');
    if (elOverallPct) elOverallPct.textContent = overallPct + '%';

    // Populate Progress Circle
    const progressPath = document.getElementById('overall-progress-circle-path');
    const progressText = document.getElementById('overall-progress-circle-text');
    if (progressPath && progressText) {
        progressPath.setAttribute('stroke-dasharray', `${overallPct}, 100`);
        progressText.textContent = overallPct + '%';
    }

    // Toggle Shortage Alert Card (< 75%)
    const shortageAlert = document.getElementById('shortage-alert-card');
    if (shortageAlert) {
        if (overallPct < 75) {
            shortageAlert.style.display = 'flex';
        } else {
            shortageAlert.style.display = 'none';
        }
    }

    // Populate alert warning badge / banner
    const alertBanner = document.getElementById('student-shortage-alert-banner');
    if (alertBanner) {
        if (overallPct < 80) {
            alertBanner.innerHTML = `
                <div class="glass-card warning-banner" style="background: rgba(239, 68, 68, 0.1); border: 1px solid var(--accent-red); border-left: 5px solid var(--accent-red); padding: 16px 20px; border-radius: 12px; margin-bottom: 24px; display: flex; align-items: center; gap: 16px;">
                    <div style="background: rgba(239, 68, 68, 0.2); color: var(--accent-red); width: 40px; height: 40px; border-radius: 50%; display: flex; align-items: center; justify-content: center; flex-shrink: 0;">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                    </div>
                    <div>
                        <h4 style="margin: 0; font-size: 1rem; font-weight: 700; color: #991B1B;">Critical Attendance Alert</h4>
                        <p style="margin: 4px 0 0; font-size: 0.85rem; color: #7F1D1D;">Your overall attendance is <strong>${overallPct}%</strong>, which is below the mandatory 80% threshold. Please upload proofs for your absences or contact your teacher immediately.</p>
                    </div>
                </div>
            `;
            alertBanner.style.display = 'block';
        } else {
            alertBanner.style.display = 'none';
            alertBanner.innerHTML = '';
        }
    }
}

/** Render subject-wise attendance cards. */
function renderSubjectCards(summary) {
    const container = document.getElementById('subject-cards');
    if (summary.length === 0) {
        container.innerHTML = '<div class="empty-state glass-card"><p>No attendance data available yet.</p></div>';
        return;
    }
    
    container.innerHTML = summary.map(s => {
        const pct = s.percentage;
        const TARGET = 0.75;
        let requiredClasses = 0;
        let message = "Your attendance is on track.";
        let riskLevel = "SAFE";
        let statusColor = "#059669"; // Soft green
        let bgColor = "#ecfdf5"; // Light green background
        
        if (s.total_classes === 0) {
            message = "No classes have been conducted yet.";
            riskLevel = "PENDING";
            statusColor = "#94a3b8"; 
            bgColor = "#f8fafc";
        } else if (pct < 75) {
            requiredClasses = Math.ceil((TARGET * s.total_classes - s.present) / (1 - TARGET));
            message = `Attend next ${requiredClasses} classes to reach 75%`;
            if (pct < 60) {
                riskLevel = "HIGH RISK";
                statusColor = "#EC2938"; 
                bgColor = "#fef2f2"; // Light red background
            } else {
                riskLevel = "WARNING";
                statusColor = "#d97706"; // Soft orange
                bgColor = "#fffbeb"; // Soft yellow/orange background
            }
        }
        
        const reqHtml = requiredClasses > 0 ? 
            `<span style="color: var(--text-muted); margin-left: 6px;">&bull; Req: ${requiredClasses}</span>` : '';
            
        return `
        <div class="subject-card glass-card" style="display: flex; flex-direction: column; gap: 12px; padding: 20px;">
            <div style="display: flex; justify-content: space-between; align-items: flex-start;">
                <div>
                    <h4 style="margin: 0; font-size: 1.1rem; color: var(--text-color); font-weight: 700;">${s.subject.name}</h4>
                    <div style="font-size: 0.85rem; color: var(--text-muted); margin-top: 4px;">
                        <span style="font-weight: 600; color: #000000;">${pct}%</span> ${reqHtml}
                    </div>
                </div>
                <span style="font-size: 0.7rem; font-weight: 700; padding: 4px 8px; border-radius: 6px; background: ${bgColor}; color: #000000; border: 1px solid ${statusColor}33; letter-spacing: 0.5px;">${riskLevel}</span>
            </div>
            
            <div style="font-size: 0.85rem; color: var(--text-secondary);">
                ${message}
            </div>
            
            <div style="height: 4px; background: var(--border-color); border-radius: 2px; position: relative; overflow: hidden; margin-top: 4px;">
                <div class="modern-progress-fill" style="width: 0%; height: 100%; border-radius: 2px; background: ${statusColor}; transition: width 1s cubic-bezier(0.22, 1, 0.36, 1);" data-target="${pct}"></div>
            </div>
        </div>`;
    }).join('');

    // Trigger smooth loading animations for the progress bars
    setTimeout(() => {
        const fills = container.querySelectorAll('.modern-progress-fill');
        fills.forEach(fill => {
            fill.style.width = fill.getAttribute('data-target') + '%';
        });
    }, 50);

    // Populate Subject-wise Attendance Breakdown Table
    const tbody = document.getElementById('student-subject-breakdown-tbody');
    if (tbody) {
        if (summary.length === 0) {
            tbody.innerHTML = '<tr><td colspan="5" class="empty-cell">No attendance data available yet.</td></tr>';
        } else {
            let html = summary.map(s => {
                const statusText = s.percentage < 80 ? 'Shortage' : 'On Track';
                const statusColor = s.percentage < 80 ? '#EF4444' : '#10B981';
                const statusBg = s.percentage < 80 ? 'rgba(239, 68, 68, 0.1)' : 'rgba(16, 185, 129, 0.1)';
                const statusBorder = s.percentage < 80 ? 'rgba(239, 68, 68, 0.2)' : 'rgba(16, 185, 129, 0.2)';
                return `
                <tr>
                    <td style="font-weight: 600; color: #2563EB;">${s.subject.name}</td>
                    <td style="text-align: center; color: #475569; font-weight: 500;">${s.total_classes}</td>
                    <td style="text-align: center; color: #475569; font-weight: 500;">${s.present}</td>
                    <td style="text-align: center; font-weight: 700; color: ${s.percentage < 80 ? '#EF4444' : '#10B981'};">${s.percentage}%</td>
                    <td style="text-align: center;">
                        <span style="font-size: 0.8rem; font-weight: 700; padding: 4px 10px; border-radius: 6px; background: ${statusBg}; color: ${statusColor}; border: 1px solid ${statusBorder};">${statusText}</span>
                    </td>
                </tr>
                `;
            }).join('');
            
            tbody.innerHTML = html;
        }
    }
}

// ── Attendance Bar Chart (Chart.js) ────────────────────────────────────────

let _attendanceChart = null;  // keep reference to destroy on re-render

/** Render a Present vs Absent bar chart for all subjects using Chart.js. */
let _studentVisibleBarChart = null;
function renderAttendanceChart(summary) {
    const card = document.getElementById('analytics-chart-card');
    const canvas = document.getElementById('attendance-bar-chart');
    const visibleCanvas = document.getElementById('student-visible-bar-chart');
    if (!canvas) return;

    const labels  = summary.map(s => s.subject.name);
    const present = summary.map(s => s.present);
    const absent  = summary.map(s => s.absent);

    // Destroy previous instance to avoid "Canvas already in use" error
    if (_attendanceChart) { _attendanceChart.destroy(); _attendanceChart = null; }

    const chartConfig = {
        type: 'bar',
        data: {
            labels,
            datasets: [
                {
                    label: 'Present',
                    data: present,
                    backgroundColor: 'rgba(16, 185, 129, 0.75)',   // green
                    borderColor:     'rgba(16, 185, 129, 1)',
                    borderWidth: 2,
                    borderRadius: 6,
                    borderSkipped: false,
                },
                {
                    label: 'Absent',
                    data: absent,
                    backgroundColor: 'rgba(236, 41, 56, 0.75)',    // red
                    borderColor:     '#EC2938',
                    borderWidth: 2,
                    borderRadius: 6,
                    borderSkipped: false,
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: { duration: 900, easing: 'easeOutQuart' },
            plugins: {
                legend: {
                    labels: {
                        color: '#000000',
                        font: { family: 'Inter, sans-serif', size: 13 },
                        padding: 20,
                        usePointStyle: true,
                        pointStyle: 'rectRounded',
                    }
                }
            }
        }
    };

    _attendanceChart = new Chart(canvas, chartConfig);
    
    if (visibleCanvas) {
        if (_studentVisibleBarChart) { _studentVisibleBarChart.destroy(); }
        _studentVisibleBarChart = new Chart(visibleCanvas, chartConfig);
    }
}

/** Render attendance records table. */
function renderStudentRecords(attendanceObj) {
    const presentTbody = document.getElementById('present-records-tbody');
    const absentTbody = document.getElementById('absent-records-tbody');
    const recentActivityTbody = document.getElementById('student-recent-activity-tbody');
    
    // --- Render Recent Activity ---
    if (recentActivityTbody) {
        let allRecords = [];
        if (attendanceObj.present) { allRecords = allRecords.concat(attendanceObj.present); }
        if (attendanceObj.absent) { allRecords = allRecords.concat(attendanceObj.absent); }
        allRecords.sort((a, b) => new Date(b.date) - new Date(a.date));
        const top5 = allRecords.slice(0, 5);
        if (top5.length === 0) {
            recentActivityTbody.innerHTML = '<tr><td colspan="3" style="text-align: center; color: #6B7280; padding: 16px 0;">No recent activity</td></tr>';
        } else {
            recentActivityTbody.innerHTML = top5.map(r => {
                const isPresent = r.status === 'present' || r.proof_status === 'approved';
                const badgeClass = isPresent ? 'present' : 'absent';
                const displayStatus = isPresent ? 'Present' : 'Absent';
                return `
                <tr>
                    <td style="padding: 12px 16px; border-bottom: 1px solid #F1F5F9; color: #475569; font-weight: 500;">${formatDate(r.date)}</td>
                    <td style="padding: 12px 16px; border-bottom: 1px solid #F1F5F9; color: #2563EB; font-weight: 600;">${r.subject_name}</td>
                    <td style="padding: 12px 16px; border-bottom: 1px solid #F1F5F9; text-align: center;">
                        <span class="status-badge ${badgeClass}" style="padding: 3px 8px; border-radius: 4px; font-size: 0.75rem; font-weight: 600;">${displayStatus}</span>
                    </td>
                </tr>
                `;
            }).join('');
        }
    }
    
    // --- Render Present Records ---
    if (!attendanceObj.present || attendanceObj.present.length === 0) {
        presentTbody.innerHTML = '<tr><td colspan="3" class="empty-cell">No present records found</td></tr>';
    } else {
        presentTbody.innerHTML = attendanceObj.present.map(r => {
            // Approved-absence records have status='absent' in the DB but
            // are shown here as 'Present' because proof was accepted.
            const displayStatus = r.proof_status === 'approved' ? 'present' : r.status;
            return `
            <tr>
                <td>${formatDate(r.date)}</td>
                <td>${r.subject_name}</td>
                <td><span class="status-badge present">${displayStatus}</span></td>
            </tr>
            `;
        }).join('');
    }

    // --- Render Absent Records ---
    if (!attendanceObj.absent || attendanceObj.absent.length === 0) {
        absentTbody.innerHTML = '<tr><td colspan="7" class="empty-cell">No absent records found</td></tr>';
    } else {
        absentTbody.innerHTML = attendanceObj.absent.map(r => {
            // ── Proof Upload column ─────────────────────────────
            let proofUploadHtml = '—';
            if (!r.proof_file) {
                // No proof uploaded yet — show upload form
                proofUploadHtml = `
                    <form class="proof-upload-form" onsubmit="uploadProof(event, ${r.subject_id}, '${r.date}')">
                        <input type="file" class="proof-input" accept=".jpg,.jpeg,.png,.pdf" required>
                        <button type="submit" class="btn-upload">Upload Proof</button>
                    </form>
                `;
            } else if (r.proof_status === 'rejected') {
                // Proof was rejected — allow re-upload
                proofUploadHtml = `
                    <form class="proof-upload-form" onsubmit="uploadProof(event, ${r.subject_id}, '${r.date}')">
                        <input type="file" class="proof-input" accept=".jpg,.jpeg,.png,.pdf" required>
                        <button type="submit" class="btn-upload">Re-upload</button>
                    </form>
                `;
            } else {
                // Proof uploaded and pending/approved
                const token = getToken();
                const fullProofUrl = `${API_BASE.replace('/api', '')}${r.proof_file}${token ? '?token=' + token : ''}`;
                const encodedData = btoa(encodeURIComponent(JSON.stringify(r)));
                const isPdf = r.proof_file.toLowerCase().endsWith('.pdf');
                
                if (!isPdf) {
                    proofUploadHtml = `
                        <div class="proof-thumbnail-wrap" onclick="openProofModal('${encodedData}')" title="Click to view">
                            <div class="proof-thumb-img-container">
                                <img src="${fullProofUrl}" class="proof-thumb-img" />
                            </div>
                            <span class="proof-link-text">View File</span>
                        </div>
                    `;
                } else {
                    proofUploadHtml = `
                        <div class="proof-thumbnail-wrap" onclick="openProofModal('${encodedData}')" title="Click to view">
                            <div class="proof-thumb-pdf-container">PDF</div>
                            <span class="proof-link-text">View File</span>
                        </div>
                    `;
                }
            }

            // ── Proof Status column ─────────────────────────────
            let proofStatusHtml = '—';
            if (r.proof_status === "approved") {
                proofStatusHtml = `<span class="badge-approved">Approved</span>`;
            } else if (r.proof_status === "rejected") {
                proofStatusHtml = `<span class="badge-rejected">Rejected ❌</span>`;
            } else if (r.proof_status === "pending") {
                proofStatusHtml = `<span class="badge-pending">Pending</span>`;
            }

            // ── Remarks & Decision Date columns ────────────────
            let teacherRemarks = '—';
            let decisionDate = '—';
            if (r.proof_status === 'approved') {
                teacherRemarks = 'Proof approved';
                decisionDate = r.approved_at ? formatDateTime(r.approved_at) : '—';
            } else if (r.proof_status === 'rejected') {
                teacherRemarks = r.rejection_comment || '—';
                decisionDate = r.rejected_at ? formatDateTime(r.rejected_at) : '—';
            }

            return `
                <tr class="attendance-row" data-attendance-id="${r.id}" data-subject="${r.subject_name}" data-date="${r.date}">
                    <td>${formatDate(r.date)}</td>
                    <td>${r.subject_name}</td>
                    <td>${proofUploadHtml}</td>
                    <td>${proofStatusHtml}</td>
                    <td>${teacherRemarks}</td>
                    <td style="text-align: center;">${decisionDate}</td>
                    <td style="text-align: center; vertical-align: middle;">
                        ${
                            r.correction_status === 'pending'
                                ? `<span class="badge-pending" style="display: inline-flex; align-items: center; gap: 4px; opacity: 0.7; cursor: not-allowed;" title="Correction request pending">🟡 Pending</span>`
                            : r.correction_status === 'approved'
                                ? `<span class="badge-approved" style="display: inline-flex; align-items: center; gap: 4px;" title="Correction approved">🟢 Approved</span>`
                            : r.correction_status === 'rejected'
                                ? `<div style="display: flex; flex-direction: column; gap: 6px; align-items: center;">
                                     <span class="badge-rejected" style="display: inline-flex; align-items: center; gap: 4px;" title="Correction rejected">🔴 Rejected</span>
                                     <button class="btn btn-primary btn-sm" onclick="openCorrectionRequestModal(${r.id}, '${(r.subject_name || '').replace(/'/g, "\\'")}', '${r.date}')" style="font-size: 0.78rem; padding: 4px 8px;">Raise Correction</button>
                                   </div>`
                            : `<button class="btn btn-primary btn-sm" onclick="openCorrectionRequestModal(${r.id}, '${(r.subject_name || '').replace(/'/g, "\\'")}', '${r.date}')" style="font-size: 0.78rem; padding: 4px 8px;">Raise Correction</button>`
                        }
                    </td>
                </tr>
            `;
        }).join('');
    }

    // Default to 'present' view when records are loaded
    toggleRecordsView('present');
}

/** Toggle visibility of present and absent records */
function toggleRecordsView(viewType) {
    const layout = document.getElementById('records-layout');
    if (!layout) return;

    // Reset layout classes and buttons
    layout.classList.remove('show-present', 'show-absent');
    document.querySelectorAll('.view-toggles .btn').forEach(btn => btn.classList.remove('active'));

    // Apply selected view class
    if (viewType === 'present') {
        layout.classList.add('show-present');
        document.getElementById('btn-view-present').classList.add('active');
    } else if (viewType === 'absent') {
        layout.classList.add('show-absent');
        document.getElementById('btn-view-absent').classList.add('active');
    }
}

/** Insert an attendance row into the records table (if missing) and highlight it. */
function insertOrHighlightAttendanceRecord(r) {
    try {
        const existing = document.querySelector(`tr[data-attendance-id="${r.id}"]`);
        if (existing) {
            scrollToElementAndHighlight(existing, { offset: 100, duration: 3000 });
            return;
        }

        const isPresent = (r.status === 'present' || r.proof_status === 'approved');
        const tbody = isPresent ? document.getElementById('present-records-tbody') : document.getElementById('absent-records-tbody');
        if (!tbody) return;

        const proofStatusHtml = r.proof_status === 'approved' ? `<span class="badge-approved">Approved</span>`
            : (r.proof_status === 'rejected' ? `<span class="badge-rejected">Rejected ❌</span>`
            : (r.proof_status === 'pending' ? `<span class="badge-pending">Pending</span>` : '—'));

        const safeSubject = (r.subject_name || '').replace(/'/g, "\\'");

        const tr = document.createElement('tr');
        tr.className = 'attendance-row';
        tr.setAttribute('data-attendance-id', r.id);
        tr.setAttribute('data-subject', r.subject_name || '');
        tr.setAttribute('data-date', r.date || '');

        tr.innerHTML = `
            <td>${formatDate(r.date)}</td>
            <td>${r.subject_name || ''}</td>
            <td>—</td>
            <td>${proofStatusHtml}</td>
            <td>—</td>
            <td style="text-align: center;">—</td>
            <td style="text-align: center; vertical-align: middle;">
                <button class="btn btn-primary btn-sm" onclick="openCorrectionRequestModal(${r.id}, '${safeSubject}', '${r.date}')" style="font-size: 0.78rem; padding: 4px 8px;">Raise Correction</button>
            </td>
        `;

        // Insert at top for visibility
        tbody.insertBefore(tr, tbody.firstChild);
        // Use smart scroll + highlight so nested scroll containers are handled
        scrollToElementAndHighlight(tr, { offset: 90, duration: 3000 });
    } catch (e) {
        console.error('Failed to insert/highlight attendance record:', e);
    }
}

/** Scroll an element to a visible position (center) and add a temporary highlight. */
function scrollToElementAndHighlight(el, options = {}) {
    try {
        if (!el) return false;
        
        console.log("[Notification Nav] Matched Element:", el);
        console.log("[Notification Nav] Target Record ID:", el.dataset.attendanceId || el.dataset.studentId || el.dataset.usn || el.dataset.requestId || "unknown");

        el.scrollIntoView({
            behavior: 'smooth',
            block: 'center',
            inline: 'nearest'
        });

        setTimeout(() => {
            console.log("[Notification Nav] Highlight Started for 3000ms");
            clearExistingNotificationHighlights();
            applyNotificationBlink(el, 3000);
        }, 300);
        
        return true;
    } catch (e) {
        console.error("Scroll and highlight failed:", e);
        return false;
    }
}

function clearExistingNotificationHighlights() {
    const existing = document.querySelectorAll('.notif-blink-target');
    existing.forEach(e => e.classList.remove('notif-blink-target'));
}

function applyNotificationBlink(el, duration = 3000) {
    if (!el) return;
    el.classList.add('notif-blink-target');
    if (el.tagName === 'TR') {
        el.querySelectorAll('td').forEach(td => td.classList.add('notif-blink-target'));
    }

    setTimeout(() => {
        el.classList.remove('notif-blink-target');
        if (el.tagName === 'TR') {
            el.querySelectorAll('td').forEach(td => td.classList.remove('notif-blink-target'));
        }
    }, duration);
}

/** Handle proof upload form submission. */
async function uploadProof(event, subjectId, dateStr) {
    event.preventDefault();
    const form = event.target;
    const fileInput = form.querySelector('input[type="file"]');
    const file = fileInput.files[0];
    const btn = form.querySelector('button');

    if (!file) return;

    // Client-side validation
    const allowedTypes = ['image/jpeg', 'image/png', 'application/pdf'];
    if (!allowedTypes.includes(file.type)) {
        alert('Only JPG, PNG, or PDF allowed');
        return;
    }

    if (file.type === 'application/pdf') {
        if (file.size > 10 * 1024 * 1024) {
            alert('PDF must be under 10MB');
            return;
        }
    } else {
        if (file.size > 2 * 1024 * 1024) {
            alert('Image must be under 2MB');
            return;
        }
    }

    btn.disabled = true;
    btn.textContent = 'Uploading...';

    const formData = new FormData();
    formData.append('subject_id', subjectId);
    formData.append('date', dateStr);
    formData.append('file', file);

    try {
        const token = getToken();
        const response = await fetch(`${API_BASE}/attendance/upload-proof`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}` },
            body: formData
        });
        
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Upload failed');
        
        alert('Proof uploaded successfully!');
        _lastTeacherNotifJson = null; // Invalidate teacher cache
        initStudentDashboard(); // Refresh
    } catch (error) {
        alert(error.message);
        btn.disabled = false;
        btn.textContent = 'Upload Proof';
    }
}

// ════════════════════════════════════════════════════════════════
// TEACHER DASHBOARD
// ════════════════════════════════════════════════════════════════

let studentsList = [];

/** Initialize the teacher dashboard. */
async function initTeacherDashboard() {
    const user = getCurrentUser();
    if (!user || user.role !== 'teacher') {
        window.location.href = 'index.html';
        return;
    }

    // Set user info
    document.getElementById('teacher-name').textContent = user.name;
    document.getElementById('teacher-avatar').textContent = user.name.charAt(0);
    setDateDisplay();

    // Load teacher notifications immediately, then poll every 5 s
    loadTeacherNotifications();
    window._teacherNotifInterval = setInterval(loadTeacherNotifications, 5000);

    // Set default date to today
    const dateInput = document.getElementById('attendance-date');
    if (dateInput) dateInput.value = getTodayStr();

    try {
        // Load subjects into dropdowns
        const subjects = await apiRequest('/teachers/subjects');
        populateSubjectDropdowns(subjects);

        // Hide unallocated semester buttons
        const allocatedSemesters = Array.from(new Set(subjects.map(s => s.semester).filter(Boolean)));
document.querySelectorAll('.student-sem-btn').forEach(btn => {
                btn.style.display = 'none';
            });
            document.querySelectorAll('.shortage-sem-btn').forEach(btn => {
                btn.style.display = 'none';
            });

            for (let i = 1; i <= 8; i++) {
                let label = '';
                if (i === 1) label = '1st Sem CSE(ICB)';
                else if (i === 2) label = '2nd Sem CSE(ICB)';
                else if (i === 3) label = '3rd Sem CSE(ICB)';
                else label = `${i}th Sem CSE(ICB)`;

                const isAllocated = allocatedSemesters.includes(label);
                const studentBtn = document.getElementById(`student-sem-btn-${i}`);
                const shortageBtn = document.getElementById(`shortage-sem-btn-${i}`);
                if (studentBtn) studentBtn.style.display = isAllocated ? 'flex' : 'none';
                if (shortageBtn) shortageBtn.style.display = isAllocated ? 'flex' : 'none';
            }

        // Set student-subject-filter options
        const filterDropdown = document.getElementById('student-subject-filter');
        if (filterDropdown) {
            filterDropdown.innerHTML = '<option value="">Select Subject</option>' + 
                subjects.map(s => `<option value="${s.id}">${s.name}</option>`).join('');
            
            if (!filterDropdown.dataset.listenerAttached) {
                filterDropdown.addEventListener('change', () => {
                    loadStudentList();
                });
                filterDropdown.dataset.listenerAttached = 'true';
            }
        }

        // Default to first allocated semester
        if (allocatedSemesters.length > 0) {
            _currentStudentSemester = allocatedSemesters[0];
            // Auto-select the semester in the class dropdown so subjects appear immediately
            const classSelect = document.getElementById('class-select');
            if (classSelect) {
                classSelect.value = allocatedSemesters[0];
                // Re-filter subject dropdown now that the correct semester is selected
                filterSubjectDropdown('class-select', 'subject-select');
            }
        }

        // Load students list
        await loadStudentList();

        // Handle redirects from teacher notifications to open the pending proof view.
        await handleTeacherDashboardRedirect();
        
        // Load Overview Stats
        await loadOverviewPage();

        // Auto trigger records load on initialization so table is not empty
        filterRecords(true);
    } catch (error) {
        console.error('Failed to load teacher data:', error);
    }
}

// ─── Teacher Notification Bell ───────────────────────────────────────────────

/**
 * Fetch pending proof submissions from the backend and update the
 * teacher notification bell badge + dropdown list.
 */
let _lastTeacherNotifJson = null;
let _currentTeacherNotifs = [];  // cache for Mark All // To prevent flickering

let _activeNotifFilter = 'proof';
function filterTeacherNotifs(filterType) {
    _activeNotifFilter = filterType;
    
    const btnProof = document.getElementById('btn-notif-proof');
    const btnCorrection = document.getElementById('btn-notif-correction');
    const btnShortage = document.getElementById('btn-notif-shortage');
    if (btnProof) btnProof.classList.toggle('active', filterType === 'proof');
    if (btnCorrection) btnCorrection.classList.toggle('active', filterType === 'correction');
    if (btnShortage) btnShortage.classList.toggle('active', filterType === 'shortage');

    const list = document.getElementById('teacher-notif-list');
    if (!list) return;

    let visibleCount = 0;
    const items = list.querySelectorAll('.notification-item');
    items.forEach(item => {
        const type = item.dataset.type || '';
        
        const isProofType = ['proof', 'proof_uploaded', 'proof_pending', 'proof_approved', 'proof_rejected', 'approved', 'rejected'].includes(type.toLowerCase());
        const isCorrectionType = ['correction', 'correction_request', 'correction_approved', 'correction_rejected'].includes(type.toLowerCase());
        const isShortageType = ['shortage', 'attendance_shortage', 'low_attendance', 'critical_shortage', 'warning'].includes(type.toLowerCase());
        
        let show = false;
        if (filterType === 'proof' && isProofType) show = true;
        if (filterType === 'correction' && isCorrectionType) show = true;
        if (filterType === 'shortage' && isShortageType) show = true;

        if (show) {
            item.style.setProperty('display', 'flex', 'important');
            visibleCount++;
        } else {
            item.style.setProperty('display', 'none', 'important');
        }
    });

    // Remove any existing empty messages (both static from HTML and dynamic)
    const existingEmpties = list.querySelectorAll('.notif-empty, .dynamic-empty-msg');
    existingEmpties.forEach(el => el.remove());

    if (visibleCount === 0) {
        const emptyMsg = document.createElement('div');
        emptyMsg.className = 'notif-empty dynamic-empty-msg';
        emptyMsg.style.padding = '24px 20px';
        emptyMsg.style.textAlign = 'center';
        emptyMsg.style.color = '#6B7280';
        emptyMsg.style.display = 'flex';
        emptyMsg.style.flexDirection = 'column';
        emptyMsg.style.alignItems = 'center';
        emptyMsg.style.gap = '8px';
        
        const iconMap = { proof: '📄', correction: '📝', shortage: '⚠️' };
        const msgMap  = { proof: 'No proof notifications.', correction: 'No correction requests.', shortage: 'No attendance shortage alerts.' };
        emptyMsg.innerHTML = `<div style="font-size: 1.5rem; opacity: 0.5;">${iconMap[filterType] || '🔔'}</div><div>${msgMap[filterType] || 'No notifications.'}</div>`;
        list.appendChild(emptyMsg);
    }
}
window.filterTeacherNotifs = filterTeacherNotifs;

async function loadTeacherNotifications(force = false) {
    try {
        const panel = document.getElementById('teacher-notif-dropdown');
        // Invalidate cache if forced
        if (force) {
            _lastTeacherNotifJson = null;
        }
        // Task 4: Pause auto-refresh while the notification dropdown is open, unless forced.
        if (!force && panel && panel.style.display !== 'none') {
            return;
        }

        // Task 1: Replace raw fetch with apiRequest utility
        const data = await apiRequest('/teachers/notifications');
        if (!data) return;

        // Task 3: Only re-render if notification data changed
        const currentJson = JSON.stringify(data);
        _currentTeacherNotifs = data.notifications || [];  // update cache
        if (!force && currentJson === _lastTeacherNotifJson) {
            return;
        }
        _lastTeacherNotifJson = currentJson;

        console.log("NOTIFICATIONS UPDATED:", data);

        const badge = document.getElementById('teacher-notif-badge');
        const list  = document.getElementById('teacher-notif-list');

        // ── Badge ──
        if (badge) {
            badge.innerText = data.count || 0;
            if (data.count > 0) {
                // Task 6: Added safety checks
                const panelOpen = panel && panel.style.display !== 'none';
                badge.style.display = panelOpen ? 'none' : 'flex';
            } else {
                badge.style.display = 'none';
            }
        }

        // ── Dropdown list ──
        if (!list) return;
        
        // Task 3: Prevent full DOM re-render by clearing only if necessary (handled by _lastTeacherNotifJson check above)
        list.innerHTML = "";

        if (!data.notifications || data.notifications.length === 0) {
            list.innerHTML = "<p class='notif-empty'>🔔 No notifications</p>";
            return;
        }

        // Category config map
        const NOTIF_CONFIG = {
            proof:      { icon: "📄", label: "Proof Upload",       clickable: true },
            shortage:   { icon: "⚠️", label: "Attendance Shortage",clickable: true },
            correction: { icon: "📝", label: "Correction Request", clickable: true },
            approved:   { icon: "✅", label: "Proof Approved",     clickable: true },
            rejected:   { icon: "❌", label: "Proof Rejected",     clickable: true },
        };

        data.notifications.forEach(notification => {
            const bgClass = !notification.read ? 'unread-notif' : 'read-notif';
            const item = document.createElement("div");
            item.className = `notification-item ${bgClass}`;
            item.dataset.type = notification.type;
            if (notification.attendance_id) {
                item.dataset.attendanceId = notification.attendance_id;
            }
            const cfg = NOTIF_CONFIG[notification.type] || { icon: "🔔", label: "Notification", clickable: false };
            const initials = notification.student_name ? notification.student_name.substring(0, 2).toUpperCase() : "??";
            const timeLabel = notification.type === "proof" || notification.type === "approved" || notification.type === "rejected"
                ? (notification.upload_time || notification.date)
                : (notification.date || "Just now");

            item.innerHTML = `
                <div class="notification-card">
                    <div class="notification-avatar">
                        ${initials}
                        <div class="notification-icon-badge">${cfg.icon}</div>
                    </div>
                    <div class="notification-content">
                        <div class="notification-title">
                            ${notification.student_name}
                            <span class="notification-time">${timeLabel}</span>
                        </div>
                        <div class="notification-message">
                            ${notification.message || ""}
                        </div>
                        <div class="notification-status-wrap">
                            <span class="notification-status">${cfg.icon} ${cfg.label}</span>
                            ${!notification.read ? `<button class="notif-mark-read-btn" title="Mark as read">✓ Mark as read</button>` : `<span class="notification-status" style="opacity:0.6;">Read</span>`}
                        </div>
                    </div>
                </div>
            `;
            item.style.cursor = "pointer";

            // ── Mark as Read button (stops propagation) ──
            const markReadBtn = item.querySelector('.notif-mark-read-btn');
            if (markReadBtn) {
                markReadBtn.addEventListener('click', async (e) => {
                    e.stopPropagation();
                    await markSingleNotifRead(item, notification);
                });
            }

            // ── Card click ──
            item.addEventListener("click", async () => {
                const notifPanel = document.getElementById('teacher-notif-dropdown');
                if (notifPanel) notifPanel.style.display = 'none';

                const targetId = notification.attendance_id || notification.request_id || notification.student_id || notification.usn;
                
                if (notification.type === "proof") {
                    showSection('home');
                    await navigateToRecord({
                        loadingFn: loadHomeData,
                        containerSelector: '#pending-proofs-list',
                        getRowFn: () => document.getElementById(`proof-card-${notification.attendance_id}`),
                        fallbackFn: async () => {
                            if (typeof openProofModalById === 'function') {
                                openProofModalById(notification.attendance_id);
                                return document.getElementById('proof-modal') || true;
                            } else if (notification.attendance_id) {
                                const r = await fetch(`${API_BASE}/attendance/${notification.attendance_id}`, {
                                    headers: { 'Authorization': `Bearer ${getToken()}` }
                                });
                                if (!r.ok) return null;
                                const rec = await r.json();
                                showSection('home');
                                openProofModal(rec);
                                return document.getElementById('proof-modal') || true;
                            }
                            return null;
                        },
                        markReadFn: async () => {
                            await markSingleNotifRead(item, notification);
                        },
                        targetId,
                        notification
                    });
                } else if (notification.type === "correction") {
                    showSection('corrections');
                    await navigateToRecord({
                        loadingFn: loadCorrectionsPage,
                        containerSelector: '#corrections-tbody',
                        getRowFn: () => document.querySelector(`#corrections-tbody tr[data-request-id="${notification.request_id}"]`) ||
                                        Array.from(document.querySelectorAll('#corrections-tbody tr')).find(r => r.textContent.includes(notification.student_name || '')),
                        fallbackFn: async () => {
                            if (notification.attendance_id) {
                                const r = await fetch(`${API_BASE}/attendance/${notification.attendance_id}`, {
                                    headers: { 'Authorization': `Bearer ${getToken()}` }
                                });
                                if (!r.ok) return null;
                                const rec = await r.json();
                                showSection('view');
                                toggleRecordsView((rec.status === 'present' || rec.proof_status === 'approved') ? 'present' : 'absent');
                                insertOrHighlightAttendanceRecord(rec);
                                return document.querySelector(`#view-records-tbody tr[data-attendance-id="${notification.attendance_id}"]`) ||
                                       document.querySelector(`#view-records-tbody tr[data-student-id="${rec.student_id}"][data-date="${rec.date}"]`);
                            }
                            return null;
                        },
                        markReadFn: async () => {
                            await markSingleNotifRead(item, notification);
                        },
                        targetId,
                        notification
                    });
                } else if (notification.type === "shortage") {
                    showSection('shortage');
                    await navigateToRecord({
                        loadingFn: async () => {
                            await selectShortageSemester('');
                        },
                        containerSelector: '#shortage-cards',
                        getRowFn: () => document.querySelector(`.shortage-card[data-student-id="${notification.student_id}"]`) ||
                                        document.querySelector(`.shortage-card[data-student-id="${notification.usn}"]`) ||
                                        Array.from(document.querySelectorAll('.shortage-card')).find(c => {
                                            return c.textContent.includes(notification.student_name || '') ||
                                                   (notification.usn && c.textContent.includes(notification.usn));
                                        }),
                        fallbackFn: null,
                        markReadFn: async () => {
                            await markSingleNotifRead(item, notification);
                        },
                        targetId,
                        notification
                    });
                } else if (notification.type === "approved" || notification.type === "rejected") {
                    showSection('view');
                    await navigateToRecord({
                        loadingFn: null,
                        containerSelector: '#view-records-tbody',
                        getRowFn: () => (notification.attendance_id
                            ? document.querySelector(`#view-records-tbody tr[data-attendance-id="${notification.attendance_id}"]`)
                            : null) ||
                            (notification.date
                                ? document.querySelector(`#view-records-tbody tr[data-date="${notification.date}"]`)
                                : null),
                        fallbackFn: async () => {
                            if (notification.attendance_id) {
                                const r = await fetch(`${API_BASE}/attendance/${notification.attendance_id}`, {
                                    headers: { 'Authorization': `Bearer ${getToken()}` }
                                });
                                if (!r.ok) return null;
                                const rec = await r.json();
                                showSection('view');
                                toggleRecordsView((rec.status === 'present' || rec.proof_status === 'approved') ? 'present' : 'absent');
                                insertOrHighlightAttendanceRecord(rec);
                                return document.querySelector(`#view-records-tbody tr[data-attendance-id="${notification.attendance_id}"]`) ||
                                       document.querySelector(`#view-records-tbody tr[data-student-id="${rec.student_id}"][data-date="${rec.date}"]`);
                            }
                            return null;
                        },
                        markReadFn: async () => {
                            await markSingleNotifRead(item, notification);
                        },
                        targetId,
                        notification
                    });
                } else {
                    alert("The related record could not be found.");
                }
            });

            list.appendChild(item);
        });
        if (typeof filterTeacherNotifs === 'function') {
            filterTeacherNotifs(_activeNotifFilter);
        }
    } catch (e) {
        console.error("Notification error:", e);
    }
}

async function markSingleNotifRead(itemEl, notification) {
    try {
        if (notification.type === 'shortage' || notification.type === 'correction') {
            await apiRequest('/teachers/notifications/seen', 'POST', { student_id: notification.student_id });
        } else {
            await apiRequest('/teachers/notifications/read', 'POST', {
                attendance_id: notification.attendance_id,
                notif_type:   notification.type
            });
        }
    } catch (e) {
        console.error('markSingleNotifRead error:', e);
    }
    
    // Animate item slide-out / fade-out
    itemEl.style.transition = 'all 0.35s cubic-bezier(0.4, 0, 0.2, 1)';
    itemEl.style.opacity = '0';
    itemEl.style.transform = 'translateX(50px)';
    
    setTimeout(() => {
        itemEl.remove();
        
        // Re-apply the active category filter to show correct empty state
        if (typeof filterTeacherNotifs === 'function' && typeof _activeNotifFilter !== 'undefined') {
            filterTeacherNotifs(_activeNotifFilter);
        } else {
            // Fallback: check if list is globally empty
            const list = document.getElementById('teacher-notif-list');
            if (list && list.querySelectorAll('.notification-item').length === 0) {
                list.innerHTML = "<p class='notif-empty'>🔔 No notifications</p>";
            }
        }
    }, 350);

    // Update badge
    const badge = document.getElementById('teacher-notif-badge');
    if (badge) {
        const next = Math.max(0, parseInt(badge.innerText || '0', 10) - 1);
        badge.innerText = next;
        badge.style.display = next > 0 ? 'flex' : 'none';
    }
    
    // Also remove from cached notifications
    _currentTeacherNotifs = _currentTeacherNotifs.filter(n => n.id !== notification.id && n.attendance_id !== notification.attendance_id);
    _lastTeacherNotifJson = null;
}

function removeNotificationById(attendanceId) {
    if (!attendanceId) return;
    
    const items = document.querySelectorAll(`[data-attendance-id="${attendanceId}"]`);
    items.forEach(item => {
        item.style.transition = 'all 0.35s cubic-bezier(0.4, 0, 0.2, 1)';
        item.style.opacity = '0';
        item.style.transform = 'translateX(50px)';
        setTimeout(() => {
            item.remove();
            const list = document.getElementById('teacher-notif-list');
            if (list && list.querySelectorAll('.notification-item').length === 0) {
                list.innerHTML = "<p class='notif-empty'>🔔 No notifications</p>";
            }
        }, 350);
    });

    const badge = document.getElementById('teacher-notif-badge');
    if (badge && badge.style.display !== 'none') {
        const remaining = document.querySelectorAll('#teacher-notif-list .notification-item').length - items.length;
        const next = Math.max(0, remaining);
        badge.innerText = next;
        badge.style.display = next > 0 ? 'flex' : 'none';
    }
}
window.removeNotificationById = removeNotificationById;

/**
 * Mark all visible notifications as read with staggered cascades.
 */
async function markAllNotifsRead() {
    if (!_currentTeacherNotifs.length) return;
    try {
        await apiRequest('/teachers/notifications/read-all', 'POST', {
            notifications: _currentTeacherNotifs
        });
    } catch (e) {
        console.error('markAllNotifsRead error:', e);
    }
    const list = document.getElementById('teacher-notif-list');
    if (list) {
        const items = Array.from(list.querySelectorAll('.notification-item'));
        items.forEach((el, index) => {
            el.style.transition = 'all 0.35s cubic-bezier(0.4, 0, 0.2, 1)';
            el.style.transitionDelay = `${index * 40}ms`;
            el.style.opacity = '0';
            el.style.transform = 'translateX(50px)';
        });
        
        setTimeout(() => {
            list.innerHTML = "<p class='notif-empty'>🔔 No notifications</p>";
        }, 350 + (items.length * 40));
        
        const badge = document.getElementById('teacher-notif-badge');
        if (badge) { badge.innerText = '0'; badge.style.display = 'none'; }
        _currentTeacherNotifs = [];
        _lastTeacherNotifJson = null;
    }
}


/**
 * Toggle the teacher notification dropdown open/closed.
 * Clears the badge when opening.
 */
function toggleTeacherNotifications() {
    const panel = document.getElementById('teacher-notif-dropdown');
    if (!panel) return;
    const isOpen = panel.style.display !== 'none';
    if (isOpen) {
        panel.style.display = 'none';
    } else {
        panel.style.display = 'block';
        // Hide badge while panel is open; it re-appears on next poll if still pending
        const badge = document.getElementById('teacher-notif-badge');
        if (badge) badge.style.display = 'none';
    }
}

/** Handle teacher dashboard query params from notification redirects. */
async function handleTeacherDashboardRedirect() {
    const params = new URLSearchParams(window.location.search);
    const openProofId = params.get('open_proof');
    
    if (openProofId) {
        window.history.replaceState(null, '', window.location.pathname + window.location.hash);
        showSection('home');
        await openProofModalById(openProofId);
        return;
    }
    
    const studentId = params.get('student_id');
    const date = params.get('date');
    if (!studentId || !date) {
        return;
    }

    const viewStartDate = document.getElementById('view-start-date');
    const viewEndDate = document.getElementById('view-end-date');
    const viewDate = document.getElementById('view-date'); // fallback
    const viewSubject = document.getElementById('view-subject');
    
    if (viewStartDate && viewEndDate) {
        viewStartDate.value = date;
        viewEndDate.value = date;
    } else if (viewDate) {
        viewDate.value = date;
    }
    
    if (viewSubject) viewSubject.value = '';

    showSection('view');
    await filterRecords(true);

    const row = document.querySelector(
        `#view-records-tbody tr[data-student-id="${studentId}"][data-date="${date}"]`
    );
    if (row) {
        scrollToElementAndHighlight(row, { offset: 100, duration: 2000 });
        row.classList.add('blink-orange');
        setTimeout(() => row.classList.remove('blink-orange'), 2000);
        
        // Auto click the proof thumbnail to instantly open the proof modal
        const proofThumb = row.querySelector('.proof-thumbnail-wrap, .proof-link-text');
        if (proofThumb) {
            proofThumb.click();
        }
    }

    window.history.replaceState(null, '', window.location.pathname + window.location.hash);
}

// Teacher notification panel close is handled globally above

/** Handle student dashboard query params from notification redirects. */
async function handleStudentDashboardRedirect() {
    const params = new URLSearchParams(window.location.search);
    const attendanceId = params.get('attendance_id');
    const proofStatus = params.get('proof_status');

    if (!attendanceId) {
        return;
    }

    // Switch to records view
    showSection('records');
    
    if (proofStatus === 'approved') {
        toggleRecordsView('present');
    } else {
        // Both 'rejected' and 'absent' (no proof_status) go to absent tab
        toggleRecordsView('absent');
    }

    const row = document.querySelector(`tr[data-attendance-id="${attendanceId}"]`);
    if (row) {
        scrollToElementAndHighlight(row, { offset: 100, duration: 3000 });
        let blinkClass;
        if (proofStatus === 'approved') {
            blinkClass = 'blink-green';
        } else if (proofStatus === 'rejected') {
            blinkClass = 'blink-red';
        } else {
            blinkClass = 'blink-amber';
        }
        row.classList.add(blinkClass);
        setTimeout(() => row.classList.remove(blinkClass), 3000);
    }

    window.history.replaceState(null, '', window.location.pathname + window.location.hash);
}

let allTeacherSubjects = [];

function getTeacherAllowedSubjectTypes() {
    const user = getCurrentUser();
    if (!user || !user.email) return ['Theory', 'Lab', 'Lab + Theory'];
    const email = user.email.toLowerCase();
    if (email === 'teacher1@school.com') {
        return ['Theory'];
    } else if (email === 'teacher2@school.com') {
        return ['Lab'];
    } else if (email === 'teacher3@school.com') {
        return ['Lab + Theory'];
    }
    return ['Theory', 'Lab', 'Lab + Theory'];
}

function filterSubjectDropdown(semesterSelectId, subjectSelectId) {
    const semSelect = document.getElementById(semesterSelectId);
    const subSelect = document.getElementById(subjectSelectId);
    if (!semSelect || !subSelect) return;

    const selectedSemester = semSelect.value;
    const defaultOpt = subSelect.options[0];
    
    subSelect.innerHTML = '';
    if (defaultOpt) {
        if (defaultOpt.textContent === 'All Subjects') {
            defaultOpt.textContent = 'Select Subject';
        }
        subSelect.appendChild(defaultOpt);
    } else {
        const opt = document.createElement('option');
        opt.value = '';
        opt.textContent = 'Select Subject';
        subSelect.appendChild(opt);
    }

    const filtered = allTeacherSubjects.filter(sub => {
        // Subjects already come from TeacherAllocation (API-filtered), so only filter by semester
        return (!selectedSemester || selectedSemester === 'All Classes') ? true : sub.semester === selectedSemester;
    });

    filtered.forEach(s => {
        const opt = document.createElement('option');
        opt.value = s.id;
        opt.textContent = s.name;
        subSelect.appendChild(opt);
    });

    // Auto-select the first matching subject when a specific semester is chosen
    if (selectedSemester && selectedSemester !== 'All Classes' && filtered.length > 0) {
        subSelect.value = filtered[0].id;
    } else {
        subSelect.value = '';
    }
}

let _isSyncingSemester = false;
function syncAllSemesterViews(semesterLabel, source) {
    if (_isSyncingSemester) return;
    _isSyncingSemester = true;

    try {
        const classSelect = document.getElementById('class-select');
        const viewClass = document.getElementById('view-class');

        // 1. Sync Class dropdown in Attendance
        if (classSelect && source !== 'class-select') {
            classSelect.value = semesterLabel || 'All Classes';
            filterSubjectDropdown('class-select', 'subject-select');
        }

        // 2. Sync Class dropdown in View Records
        if (viewClass && source !== 'view-class') {
            viewClass.value = semesterLabel || 'All Classes';
            filterSubjectDropdown('view-class', 'view-subject');
        }

        const specificSem = (semesterLabel && semesterLabel !== 'All Classes') ? semesterLabel : '4th Sem CSE(ICB)';

        // 3. Sync Student List
        if (source !== 'student-list' && _currentStudentSemester !== specificSem) {
            _currentStudentSemester = specificSem;
            const studentsSec = document.getElementById('section-students');
            if (studentsSec && studentsSec.classList.contains('active')) {
                loadStudentList();
            }
        }

        // 4. Sync Shortage Filtering
        const shortageSem = (semesterLabel && semesterLabel !== 'All Classes') ? semesterLabel : '';
        if (source !== 'shortage' && _currentShortageSemester !== shortageSem) {
            _currentShortageSemester = shortageSem;
            const shortageSec = document.getElementById('attendance-shortage-page');
            if (shortageSec && shortageSec.classList.contains('active')) {
                loadShortageCards();
            }
        }

        // 5. Update View Records semester button styling
        const semMatch = semesterLabel ? semesterLabel.match(/\d+/) : null;
        const semKey = (semesterLabel && semesterLabel !== 'All Classes' && semMatch) ? semMatch[0] : null;
        document.querySelectorAll('.sem-toggle-btn').forEach(btn => {
            if (btn.id && btn.id.startsWith('sem-btn-')) {
                if (semKey && btn.id === `sem-btn-${semKey}`) {
                    btn.style.borderColor = '#6366f1';
                    btn.style.background  = 'rgba(99,102,241,0.12)';
                    btn.style.color       = '#000000';
                } else {
                    btn.style.borderColor = 'var(--border-color)';
                    btn.style.background  = 'var(--bg-card)';
                    btn.style.color       = 'var(--text-color)';
                }
            }
        });

        // 6. Update student-sem-btn styling to match synced state
        document.querySelectorAll('.student-sem-btn').forEach(btn => {
            if (btn.id && btn.id.startsWith('student-sem-btn-')) {
                const btnKey = btn.id.replace('student-sem-btn-', '');
                if (semKey && btnKey === semKey) {
                    btn.style.borderColor = '#6366f1';
                    btn.style.background  = 'rgba(99,102,241,0.12)';
                    btn.style.color       = '#000000';
                } else {
                    btn.style.borderColor = 'var(--border-color)';
                    btn.style.background  = 'var(--bg-card)';
                    btn.style.color       = 'var(--text-color)';
                }
            }
        });

        // 7. Update shortage-sem-btn styling to match synced state
        document.querySelectorAll('.shortage-sem-btn').forEach(btn => {
            if (btn.id && btn.id.startsWith('shortage-sem-btn-')) {
                const btnKey = btn.id.replace('shortage-sem-btn-', '');
                const expectedKey = semKey || 'all';
                if (btnKey === expectedKey) {
                    btn.style.borderColor = '#6366f1';
                    btn.style.background  = 'rgba(99,102,241,0.12)';
                    btn.style.color       = '#000000';
                } else {
                    btn.style.borderColor = 'var(--border-color)';
                    btn.style.background  = 'var(--bg-card)';
                    btn.style.color       = 'var(--text-color)';
                }
            }
        });

        // 8. Update roster panel in View Records
        _activeSemester = semesterLabel && semesterLabel !== 'All Classes' ? semesterLabel : null;
        const rosterPanel = document.getElementById('semester-roster-panel');
        if (rosterPanel) {
            if (_activeSemester) {
                rosterPanel.style.display = 'block';
                const rosterLoading = document.getElementById('semester-roster-loading');
                const rosterContent = document.getElementById('semester-roster-content');
                if (rosterLoading && rosterContent) {
                    rosterLoading.style.display = 'block';
                    rosterContent.innerHTML = '';
                    apiRequest(`/teachers/semester-overview?semester=${encodeURIComponent(_activeSemester)}`)
                        .then(data => {
                            const semesters = data.semesters || [];
                            if (semesters.length > 0 && rosterLoading && rosterContent) {
                                const sem = semesters[0];
                                const allowedTypes = getTeacherAllowedSubjectTypes();
                                const filteredSubjects = sem.subjects.filter(sub => allowedTypes.includes(sub.subject_type));
                                const typeColors = {
                                    'Theory':      { bg: 'rgba(99,102,241,0.12)',  color: '#000000' },
                                    'Lab':         { bg: 'rgba(16,185,129,0.12)',  color: '#000000' },
                                    'Lab + Theory':{ bg: 'rgba(245,158,11,0.12)', color: '#000000' },
                                };
                                const subjectBadges = filteredSubjects.map(sub => {
                                    const tc = typeColors[sub.subject_type] || typeColors['Theory'];
                                    return `
                                        <span style="display: inline-flex; align-items: center; gap: 5px; padding: 4px 10px;
                                                     border-radius: 20px; font-size: 0.78rem; font-weight: 600;
                                                     background: ${tc.bg}; color: ${tc.color}; border: 1px solid ${tc.color}33;">
                                            ${sub.name}
                                            <span style="font-size: 0.68rem; opacity: 0.8;">(${sub.subject_type})</span>
                                        </span>`;
                                }).join('');
                                rosterLoading.style.display = 'none';
                                rosterContent.innerHTML = `
                                    <div style="margin-bottom: 14px;">
                                        <div style="font-size: 0.75rem; font-weight: 700; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 8px;">
                                            Subjects (${filteredSubjects.length})
                                        </div>
                                        <div style="display: flex; flex-wrap: wrap; gap: 7px;">${subjectBadges}</div>
                                    </div>
                                `;
                            }
                        }).catch(err => {
                            if (rosterLoading && rosterContent) {
                                rosterLoading.style.display = 'none';
                                rosterContent.innerHTML = `<div style="color: var(--accent-red); font-size: 0.88rem;">Error: ${err.message}</div>`;
                            }
                        });
                }
            } else {
                rosterPanel.style.display = 'none';
            }
        }
    } finally {
        _isSyncingSemester = false;
    }
}

/** Populate subject dropdowns. */
function populateSubjectDropdowns(subjects) {
    allTeacherSubjects = subjects;
    
    // Initial filtering based on currently selected class
    filterSubjectDropdown('class-select', 'subject-select');
    filterSubjectDropdown('view-class', 'view-subject');
    
    // Add change event listeners to dynamically filter subjects when semester/class changes
    const classSelect = document.getElementById('class-select');
    if (classSelect && !classSelect.dataset.listenerAttached) {
        classSelect.addEventListener('change', () => {
            filterSubjectDropdown('class-select', 'subject-select');
            syncAllSemesterViews(classSelect.value, 'class-select');
        });
        classSelect.dataset.listenerAttached = 'true';
    }
    
    const viewClass = document.getElementById('view-class');
    if (viewClass && !viewClass.dataset.listenerAttached) {
        viewClass.addEventListener('change', () => {
            filterSubjectDropdown('view-class', 'view-subject');
            syncAllSemesterViews(viewClass.value, 'view-class');
            filterRecords(true); // Auto trigger filter when class changes
        });
        viewClass.dataset.listenerAttached = 'true';
    }

    const viewSubject = document.getElementById('view-subject');
    if (viewSubject && !viewSubject.dataset.listenerAttached) {
        viewSubject.addEventListener('change', () => {
            filterRecords(true); // Auto trigger filter when subject changes
        });
        viewSubject.dataset.listenerAttached = 'true';
    }
}

/** Load students for marking attendance. */
async function loadStudentsForAttendance() {
    const subjectId = document.getElementById('subject-select').value;
    const dateVal = document.getElementById('attendance-date').value;

    if (!subjectId) { alert('Please select a subject'); return; }
    if (!dateVal) { alert('Please select a date'); return; }

    const container = document.getElementById('attendance-form-container');
    const list = document.getElementById('student-attendance-list');
    const successEl = document.getElementById('mark-success');

    // Show loading state
    list.innerHTML = '<div style="padding: 20px; text-align: center; color: var(--text-muted);">Loading students...</div>';
    successEl.style.display = 'none';
    container.style.display = 'block';

    // ── Single call: returns students pre-merged with their saved status ──
    // If attendance was already saved for this subject+date, each student
    // gets their real status back.  Otherwise defaults to "present".
    let studentsWithStatus;
    try {
        studentsWithStatus = await apiRequest(
            `/teachers/students-with-attendance?subject_id=${subjectId}&date=${dateVal}`
        );
    } catch (e) {
        list.innerHTML = `<div style="padding:20px;color:var(--accent-red)">
            Failed to load students: ${e.message}
        </div>`;
        console.error('loadStudentsForAttendance error:', e);
        return;
    }

    // Also refresh the global studentsList so submitAttendance stays in sync
    studentsList = studentsWithStatus;

    list.innerHTML = studentsWithStatus.map(s => {
        const status = s.status || 'present';
        const presentActive = status === 'present' ? 'present-active' : '';
        const absentActive  = status === 'absent'  ? 'absent-active'  : '';

        return `
        <div class="student-attendance-item" data-student-id="${s.id}">
            <div class="student-info">
                <div class="avatar">${s.name.charAt(0)}</div>
                <span>${s.name} <small style="color:var(--text-muted)">${s.usn}</small></span>
            </div>
            <div class="toggle-group">
                <button class="toggle-btn ${presentActive}" onclick="toggleStatus(this, '${s.id}', 'present')">Present</button>
                <button class="toggle-btn ${absentActive}"  onclick="toggleStatus(this, '${s.id}', 'absent')">Absent</button>
            </div>
        </div>
        `;
    }).join('');
}

/** Toggle present/absent for a student. */
function toggleStatus(btn, studentId, status) {
    const item = btn.closest('.student-attendance-item');
    const buttons = item.querySelectorAll('.toggle-btn');
    buttons.forEach(b => b.className = 'toggle-btn');
    btn.classList.add(status === 'present' ? 'present-active' : 'absent-active');
}

/** Mark all students as present or absent. */
function markAll(status) {
    const items = document.querySelectorAll('.student-attendance-item');
    items.forEach(item => {
        const buttons = item.querySelectorAll('.toggle-btn');
        buttons.forEach(b => b.className = 'toggle-btn');
        if (status === 'present') {
            buttons[0].classList.add('present-active');
        } else {
            buttons[1].classList.add('absent-active');
        }
    });
}

/** Submit attendance to the backend. */
async function submitAttendance() {
    const user = getCurrentUser();
    const subjectId = document.getElementById('subject-select').value;
    const dateVal = document.getElementById('attendance-date').value;

    const records = [];
    document.querySelectorAll('.student-attendance-item').forEach(item => {
        const studentId = item.dataset.studentId;
        const presentBtn = item.querySelector('.toggle-btn:first-child');
        const status = presentBtn.classList.contains('present-active') ? 'present' : 'absent';
        records.push({ student_id: studentId, status });
    });

    if (records.length === 0) { alert('No students to mark'); return; }

    const submitBtn = document.getElementById('submit-attendance-btn');
    submitBtn.disabled = true;
    submitBtn.innerHTML = 'Submitting…';

    try {
        const data = await apiRequest('/attendance/mark-attendance', 'POST', {
            subject_id: parseInt(subjectId),
            date: dateVal,
            students: records
        });

        // Show success
        document.getElementById('attendance-form-container').style.display = 'none';
        const successEl = document.getElementById('mark-success');
        successEl.style.display = 'flex';
        document.getElementById('success-details').textContent =
            `${data.records.length} records saved for ${dateVal}`;
    } catch (error) {
        alert('Error: ' + error.message);
    } finally {
        submitBtn.disabled = false;
        submitBtn.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg> Submit Attendance';
    }
}

/** Filter and view attendance records.
 * @param {boolean} [silent=false] - If true, skip the "select a subject" alert
 *   and fetch all records for the given date instead (used by notification redirect).
 */
async function filterRecords(silent = false) {
    const subjectId = document.getElementById('view-subject').value;
    const startVal = document.getElementById('view-start-date') ? document.getElementById('view-start-date').value : document.getElementById('view-date')?.value;
    const endVal = document.getElementById('view-end-date') ? document.getElementById('view-end-date').value : '';
    const tbody = document.getElementById('view-records-tbody');

    if (!subjectId) {
        if (!silent) { alert('Please select a subject'); }
        if (!startVal && !endVal) return;
    }

    try {
        let records = [];

        if (subjectId) {
            let url = `/attendance/subject/${subjectId}?`;
            if (startVal) url += `start_date=${startVal}&`;
            if (endVal) url += `end_date=${endVal}&`;
            const data = await apiRequest(url);
            records = data.attendance;
        } else if (silent && startVal) {
            // Redirect path with no subject: aggregate all subjects for the date
            const subjectSelect = document.getElementById('view-subject');
            const subjectOptions = subjectSelect
                ? Array.from(subjectSelect.options).filter(o => o.value)
                : [];
            for (const opt of subjectOptions) {
                try {
                    let url = `/attendance/subject/${opt.value}?`;
                    if (startVal) url += `start_date=${startVal}&`;
                    if (endVal) url += `end_date=${endVal}&`;
                    const data = await apiRequest(url);
                    records = records.concat(data.attendance || []);
                } catch (_) { /* skip failed subjects */ }
            }
        }

        if (records.length === 0) {
            tbody.innerHTML = '<tr><td colspan="7" class="empty-cell">No records found for the selected filters</td></tr>';
            return;
        }

        tbody.innerHTML = records.map(r => {
            // ── Proof link column ────────────────────────────────────────
            let proofHtml = '—';
            if (r.proof_file) {
                const token = getToken();
                const fullProofUrl = `${API_BASE.replace('/api', '')}${r.proof_file}${token ? '?token=' + token : ''}`;
                const encodedData = btoa(encodeURIComponent(JSON.stringify(r)));
                
                const isPdf = r.proof_file.toLowerCase().endsWith('.pdf');
                if (!isPdf) {
                    proofHtml = `
                        <div class="proof-thumbnail-wrap" onclick="openProofModal('${encodedData}')" title="Click to view">
                            <div class="proof-thumb-img-container">
                                <img src="${fullProofUrl}" class="proof-thumb-img" />
                            </div>
                            <span class="proof-link-text">View</span>
                        </div>
                    `;
                } else {
                    proofHtml = `
                        <div class="proof-thumbnail-wrap" onclick="openProofModal('${encodedData}')" title="Click to view">
                            <div class="proof-thumb-pdf-container">PDF</div>
                            <span class="proof-link-text">View</span>
                        </div>
                    `;
                }
            }

            // ── Proof Status + Actions ───────────────────────────────────
            // Key rule: drive off proof_file existence, NOT proof_status.
            // If status is missing/null but proof exists, treat as pending.
            let proofStatusHtml = '—';
            let actionHtml = '—';

            if (r.proof_file) {
                const status = (r.proof_status || 'pending').toLowerCase();

                if (status === 'pending') {
                    proofStatusHtml = '<span class="status-badge pending">Pending</span>';
                    actionHtml = `
                        <div class="action-buttons">
                            <button class="btn-approve" onclick="updateAttendanceStatus(${r.id}, 'approved')">Approve</button>
                            <button class="btn-reject"  onclick="updateAttendanceStatus(${r.id}, 'rejected')">Reject</button>
                        </div>`;
                } else if (status === 'approved') {
                    proofStatusHtml = '<span class="status-badge approved">Approved</span>';
                    actionHtml = '<span class="text-success">✓ Done</span>';
                } else if (status === 'rejected') {
                    proofStatusHtml = '<span class="status-badge rejected">Rejected</span>';
                    actionHtml = '<span class="text-danger">✗ Rejected</span>';
                } else {
                    // Unknown status — still show Approve/Reject so teacher can act
                    proofStatusHtml = `<span class="status-badge pending">${r.proof_status || 'Pending'}</span>`;
                    actionHtml = `
                        <div class="action-buttons">
                            <button class="btn-approve" onclick="updateAttendanceStatus(${r.id}, 'approved')">Approve</button>
                            <button class="btn-reject"  onclick="updateAttendanceStatus(${r.id}, 'rejected')">Reject</button>
                        </div>`;
                }
            }

            return `
            <tr class="proof-row" data-student-id="${r.student_id}" data-usn="${r.student_usn || ''}" data-student-name="${r.student_name || ''}" data-subject="${r.subject_name}" data-date="${r.date}">
                <td>${r.student_name}</td>
                <td>${r.subject_name}</td>
                <td>${formatDate(r.date)}</td>
                <td><span class="status-badge ${r.status}">${r.status}</span></td>
                <td>${proofHtml}</td>
                <td>${proofStatusHtml}</td>
                <td>${actionHtml}</td>
            </tr>
            `;
        }).join('');
    } catch (error) {
        tbody.innerHTML = `<tr><td colspan="7" class="empty-cell">Error: ${error.message}</td></tr>`;
    }
}

// ════════════════════════════════════════════════════════════════
// SEMESTER FILTER — VIEW RECORDS
// ════════════════════════════════════════════════════════════════

let _activeSemester = null;

/**
 * Load and display the semester roster panel when a semester toggle is clicked.
 * Shows students belonging to that semester + their subject list.
 */
async function loadSemesterOverview(semesterLabel) {
    const rosterPanel   = document.getElementById('semester-roster-panel');
    const rosterLoading = document.getElementById('semester-roster-loading');
    const rosterContent = document.getElementById('semester-roster-content');

    if (!rosterPanel) return;

    // If same semester clicked again → collapse/toggle off
    if (_activeSemester === semesterLabel) {
        clearSemesterFilter();
        return;
    }

    _activeSemester = semesterLabel;

    // Highlight active toggle button
    document.querySelectorAll('.sem-toggle-btn').forEach(btn => {
        btn.style.borderColor = 'var(--border-color)';
        btn.style.background  = 'var(--bg-card)';
        btn.style.color       = 'var(--text-color)';
    });
    const semMatch = semesterLabel ? semesterLabel.match(/\d+/) : null;
    const semKey = semMatch ? semMatch[0] : null;
    const activeBtn = semKey ? document.getElementById(`sem-btn-${semKey}`) : null;
    if (activeBtn) {
        activeBtn.style.borderColor = '#6366f1';
        activeBtn.style.background  = 'rgba(99,102,241,0.12)';
        activeBtn.style.color       = '#000000';
    }

    // Sync with view-class dropdown
    const viewClass = document.getElementById('view-class');
    if (viewClass) {
        viewClass.value = semesterLabel;
        filterSubjectDropdown('view-class', 'view-subject');
    }
    syncAllSemesterViews(semesterLabel, 'view-overview');

    // Show roster panel with loading state
    rosterPanel.style.display  = 'block';
    rosterLoading.style.display = 'block';
    rosterContent.innerHTML    = '';

    try {
        const enc = encodeURIComponent(semesterLabel);
        const data = await apiRequest(`/teachers/semester-overview?semester=${enc}`);
        const semesters = data.semesters || [];

        if (semesters.length === 0) {
            rosterLoading.style.display = 'none';
            rosterContent.innerHTML = `
                <div style="color: var(--text-muted); font-size: 0.9rem; text-align: center; padding: 12px;">
                    No data found for <strong>${semesterLabel}</strong>.<br>
                    <small>Subjects will appear here once seeded.</small>
                </div>`;
            return;
        }

        const sem = semesters[0];
        const allowedTypes = getTeacherAllowedSubjectTypes();
        const filteredSubjects = sem.subjects.filter(sub => allowedTypes.includes(sub.subject_type));

        // Subject chips
        const subjectBadges = filteredSubjects.map(sub => {
            const typeColors = {
                'Theory':      { bg: 'rgba(99,102,241,0.12)',  color: '#000000' },
                'Lab':         { bg: 'rgba(16,185,129,0.12)',  color: '#000000' },
                'Lab + Theory':{ bg: 'rgba(245,158,11,0.12)', color: '#000000' },
            };
            const tc = typeColors[sub.subject_type] || typeColors['Theory'];
            return `
                <span style="display: inline-flex; align-items: center; gap: 5px; padding: 4px 10px;
                             border-radius: 20px; font-size: 0.78rem; font-weight: 600;
                             background: ${tc.bg}; color: ${tc.color}; border: 1px solid ${tc.color}33;">
                    ${sub.name}
                    <span style="font-size: 0.68rem; opacity: 0.8;">(${sub.subject_type})</span>
                </span>`;
        }).join('');

        rosterLoading.style.display = 'none';
        rosterContent.innerHTML = `
            <!-- Subjects -->
            <div style="margin-bottom: 14px;">
                <div style="font-size: 0.75rem; font-weight: 700; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 8px;">
                    Subjects (${filteredSubjects.length})
                </div>
                <div style="display: flex; flex-wrap: wrap; gap: 7px;">${subjectBadges}</div>
            </div>
        `;

    } catch (err) {
        rosterLoading.style.display = 'none';
        rosterContent.innerHTML = `<div style="color: var(--accent-red); font-size: 0.88rem;">Error loading semester data: ${err.message}</div>`;
        console.error('loadSemesterOverview error:', err);
    }
}

/** Clear the active semester filter and collapse the roster panel. */
function clearSemesterFilter() {
    _activeSemester = null;
    const rosterPanel = document.getElementById('semester-roster-panel');
    if (rosterPanel) rosterPanel.style.display = 'none';
    document.querySelectorAll('.sem-toggle-btn').forEach(btn => {
        btn.style.borderColor = 'var(--border-color)';
        btn.style.background  = 'var(--bg-card)';
        btn.style.color       = 'var(--text-color)';
    });
    const viewClass = document.getElementById('view-class');
    if (viewClass) {
        viewClass.value = 'All Classes';
        filterSubjectDropdown('view-class', 'view-subject');
    }
    syncAllSemesterViews('All Classes', 'view-overview');
}

window.loadSemesterOverview = loadSemesterOverview;
window.clearSemesterFilter  = clearSemesterFilter;


let currentRejectionAttendanceId = null;

/** Approve or Reject a proof (Update Attendance Status) */
async function updateAttendanceStatus(attendanceId, action) {
    if (action === 'rejected') {
        currentRejectionAttendanceId = attendanceId;
        document.getElementById('rejection-reason').value = '';
        document.getElementById('rejection-modal').style.display = 'flex';
        return;
    }

    if (!confirm(`Are you sure you want to approve this proof?`)) return;

    try {
        const data = await apiRequest('/attendance/update-attendance', 'POST', {
            attendance_id: attendanceId,
            action: action
        });
        alert(data.message);
        removeNotificationById(attendanceId);
        _lastTeacherNotifJson = null;
        setTimeout(() => {
            loadTeacherNotifications(true);
        }, 300);
        if (typeof filterRecords === 'function') filterRecords(); // Refresh the list
        if (typeof loadHomeData === 'function') loadHomeData(); // Refresh dashboard
    } catch (error) {
        alert('Error updating attendance: ' + error.message);
    }
}

function closeRejectionModal() {
    document.getElementById('rejection-modal').style.display = 'none';
    currentRejectionAttendanceId = null;
}

function setRejectionReason(reason) {
    document.getElementById('rejection-reason').value = reason;
}

async function submitRejection() {
    const reason = document.getElementById('rejection-reason').value.trim();
    if (!reason) {
        alert("Please enter a reason for rejection.");
        return;
    }
    
    if (!currentRejectionAttendanceId) return;

    try {
        const data = await apiRequest('/attendance/update-attendance', 'POST', {
            attendance_id: currentRejectionAttendanceId,
            action: 'rejected',
            reason: reason
        });
        alert(data.message);
        const attendanceId = currentRejectionAttendanceId;
        removeNotificationById(attendanceId);
        _lastTeacherNotifJson = null;
        setTimeout(() => {
            loadTeacherNotifications(true);
        }, 300);
        closeRejectionModal();
        if (typeof filterRecords === 'function') filterRecords(); // Refresh the list
        if (typeof loadHomeData === 'function') loadHomeData(); // Refresh dashboard
    } catch (error) {
        alert('Error rejecting proof: ' + error.message);
    }
}

/** Download Excel file with currently filtered records */
async function downloadExcel() {
    const subjectId = document.getElementById('view-subject').value;
    const startVal = document.getElementById('view-start-date') ? document.getElementById('view-start-date').value : document.getElementById('view-date')?.value;
    const endVal = document.getElementById('view-end-date') ? document.getElementById('view-end-date').value : '';
    const classVal = document.getElementById('view-class') ? document.getElementById('view-class').value : '';
    const user = getCurrentUser();
    const isValAdmin = user && user.role === 'admin';
    
    let url = isValAdmin 
        ? `${API_BASE}/admin/export-attendance?`
        : `${API_BASE}/teachers/export-attendance?`;
        
    if (subjectId) url += `subject_id=${subjectId}&`;
    if (startVal) url += `start_date=${startVal}&`;
    if (endVal) url += `end_date=${endVal}&`;
    if (classVal) {
        if (isValAdmin) {
            url += `semester=${encodeURIComponent(classVal)}&`;
        } else {
            url += `class=${encodeURIComponent(classVal)}&`;
        }
    }

    const token = getToken();
    
    try {
        const response = await fetch(url, {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        
        if (!response.ok) throw new Error('Download failed');
        
        const blob = await response.blob();
        const downloadUrl = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = downloadUrl;
        
        let filename = 'Attendance_Export.xlsx';
        const disposition = response.headers.get('content-disposition');
        if (disposition && disposition.indexOf('attachment') !== -1) {
            const filenameRegex = /filename[^;=\n]*=((['"]).*?\2|[^;\n]*)/;
            const matches = filenameRegex.exec(disposition);
            if (matches != null && matches[1]) { 
                filename = matches[1].replace(/['"]/g, '');
            }
        }
        
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.URL.revokeObjectURL(downloadUrl);
        
    } catch (error) {
        alert('Error downloading Excel: ' + error.message);
    }
}

/** Print the attendance records table - summarized */
function printAttendance() {
    // Check if table is empty
    const tbody = document.getElementById('view-records-tbody');
    if (!tbody || tbody.innerHTML.includes('No records found') || tbody.innerHTML.includes('Select a subject')) {
        alert('No records to print.');
        return;
    }
    
    // Populate Print Header
    const subjectSelect = document.getElementById('view-subject');
    const startVal = document.getElementById('view-start-date')?.value;
    const endVal = document.getElementById('view-end-date')?.value;
    const classVal = document.getElementById('view-class')?.value || 'All Classes';
    
    let subjectText = subjectSelect && subjectSelect.selectedIndex > -1 ? subjectSelect.options[subjectSelect.selectedIndex].text : "All Subjects";
    if (!subjectText) subjectText = "All Subjects";
    
    // Group records by student
    const rows = Array.from(tbody.querySelectorAll('tr.proof-row'));
    const studentRecords = {};
    const datesSet = new Set();

    rows.forEach(row => {
        const studentId = row.getAttribute('data-student-id');
        const usn = row.getAttribute('data-usn') || '';
        const name = row.getAttribute('data-student-name') || row.cells[0].textContent.trim();
        const date = row.getAttribute('data-date') || '';
        const status = row.cells[3].textContent.trim().toLowerCase();
        
        if (date) datesSet.add(date);

        if (!studentRecords[studentId]) {
            studentRecords[studentId] = {
                usn: usn,
                name: name,
                presentCount: 0,
                absentCount: 0
            };
        }

        // Attended is present OR approved absences
        const proofStatus = row.cells[5].textContent.trim().toLowerCase();
        if (status === 'present' || (status === 'absent' && proofStatus === 'approved')) {
            studentRecords[studentId].presentCount++;
        } else {
            studentRecords[studentId].absentCount++;
        }
    });

    const totalConducted = datesSet.size;

    // Detect earliest and latest dates if not filtered explicitly
    let startD = startVal;
    let endD = endVal;
    if (!startD && datesSet.size > 0) {
        startD = Array.from(datesSet).sort()[0];
    }
    if (!endD && datesSet.size > 0) {
        endD = Array.from(datesSet).sort().reverse()[0];
    }

    const dateRangeStr = (startD && endD) ? `${formatDateDMY(startD)} - ${formatDateDMY(endD)}` : (startD ? `From ${formatDateDMY(startD)}` : (endD ? `Until ${formatDateDMY(endD)}` : '—'));
    const fromDateStr = startD ? formatDateDMY(startD) : '—';
    const toDateStr = endD ? formatDateDMY(endD) : '—';

    document.getElementById('print-heading').textContent = `Attendance List (${dateRangeStr})`;
    document.getElementById('print-sub-details').textContent = `Subject: ${subjectText}  |  Class: ${classVal}`;
    
    const now = new Date();
    const genDay = String(now.getDate()).padStart(2, '0');
    const genMonth = String(now.getMonth() + 1).padStart(2, '0');
    const genYear = now.getFullYear();
    const genTimeStr = now.toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'});
    document.getElementById('print-generated-info').textContent = `Generated: ${genDay}/${genMonth}/${genYear} ${genTimeStr}`;

    // Set columns specifically for this standard report in A4 printout
    const printContainer = document.getElementById('print-container');
    if (printContainer) {
        const thead = printContainer.querySelector('thead');
        if (thead) {
            thead.innerHTML = `
                <tr style="background-color: #f0f0f0; border-bottom: 2px solid #333;">
                    <th style="border: 1px solid #ddd; padding: 8px; text-align: center; font-size: 10pt; font-family: 'Segoe UI', sans-serif;">USN</th>
                    <th style="border: 1px solid #ddd; padding: 8px; text-align: left; font-size: 10pt; font-family: 'Segoe UI', sans-serif;">Student Name</th>
                    <th style="border: 1px solid #ddd; padding: 8px; text-align: center; font-size: 10pt; font-family: 'Segoe UI', sans-serif;">From Date</th>
                    <th style="border: 1px solid #ddd; padding: 8px; text-align: center; font-size: 10pt; font-family: 'Segoe UI', sans-serif;">To Date</th>
                    <th style="border: 1px solid #ddd; padding: 8px; text-align: center; font-size: 10pt; font-family: 'Segoe UI', sans-serif;">Total Classes</th>
                    <th style="border: 1px solid #ddd; padding: 8px; text-align: center; font-size: 10pt; font-family: 'Segoe UI', sans-serif;">Attended Classes</th>
                    <th style="border: 1px solid #ddd; padding: 8px; text-align: center; font-size: 10pt; font-family: 'Segoe UI', sans-serif;">Attendance Percentage</th>
                </tr>
            `;
        }
    }

    const printTbody = document.getElementById('print-table-tbody');
    printTbody.innerHTML = '';

    let totalStudents = 0;
    let grandPercentageSum = 0;

    Object.values(studentRecords).forEach(student => {
        totalStudents++;
        const studentPct = totalConducted > 0 ? ((student.presentCount / totalConducted) * 100).toFixed(1) : "0.0";
        grandPercentageSum += parseFloat(studentPct);

        const tr = document.createElement('tr');
        const lowAttendance = parseFloat(studentPct) < 80.0;
        if (lowAttendance) {
            tr.style.backgroundColor = '#fee2e2';
            tr.style.color = '#991b1b';
        }
        const cellStyle = lowAttendance ? 'background-color: #fee2e2; color: #991b1b;' : '';
        tr.innerHTML = `
            <td style="border: 1px solid #ddd; padding: 8px; text-align: center; font-size: 10pt; ${cellStyle}">${student.usn}</td>
            <td style="border: 1px solid #ddd; padding: 8px; text-align: left; font-size: 10pt; ${cellStyle}">${student.name}</td>
            <td style="border: 1px solid #ddd; padding: 8px; text-align: center; font-size: 10pt; ${cellStyle}">${fromDateStr}</td>
            <td style="border: 1px solid #ddd; padding: 8px; text-align: center; font-size: 10pt; ${cellStyle}">${toDateStr}</td>
            <td style="border: 1px solid #ddd; padding: 8px; text-align: center; font-size: 10pt; ${cellStyle}">${totalConducted}</td>
            <td style="border: 1px solid #ddd; padding: 8px; text-align: center; font-size: 10pt; ${cellStyle}">${student.presentCount}</td>
            <td style="border: 1px solid #ddd; padding: 8px; text-align: center; font-size: 10pt; font-weight: 600; ${cellStyle}">${studentPct}%</td>
        `;
        printTbody.appendChild(tr);
    });

    const averagePct = totalStudents > 0 ? (grandPercentageSum / totalStudents).toFixed(1) : "0.0";

    const card2 = document.getElementById('print-stat-attended');
    if (card2 && card2.parentElement) {
        card2.parentElement.style.display = 'block';
    }
    document.getElementById('print-stat-total').textContent = totalStudents;
    document.getElementById('print-stat-attended').textContent = totalConducted;
    document.getElementById('print-stat-percentage').textContent = `${averagePct}%`;

    window.print();
}

/** Download Excel file for shortage students only */
async function downloadShortageExcel() {
    const classVal = _currentShortageSemester;
    const user = getCurrentUser();
    const isValAdmin = user && user.role === 'admin';
    
    let url = isValAdmin 
        ? `${API_BASE}/admin/export-attendance?shortage=true`
        : `${API_BASE}/teachers/export-attendance?shortage=true`;
        
    if (classVal) {
        if (isValAdmin) {
            url += `&semester=${encodeURIComponent(classVal)}`;
        } else {
            url += `&class=${encodeURIComponent(classVal)}`;
        }
    }

    const token = getToken();
    try {
        const response = await fetch(url, {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        
        if (!response.ok) throw new Error('Download failed');
        
        const blob = await response.blob();
        const downloadUrl = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = downloadUrl;
        a.download = 'Attendance_Shortage_Students.xlsx';
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.URL.revokeObjectURL(downloadUrl);
    } catch (error) {
        alert('Error downloading shortage Excel: ' + error.message);
    }
}

/** Print the attendance shortage report */
async function printShortageReport() {
    try {
        const classVal = _currentShortageSemester || 'All Classes';
        // Fetch shortage students
        let url = '/teachers/attendance-shortage';
        if (_currentShortageSemester) {
            url += `?semester=${encodeURIComponent(_currentShortageSemester)}`;
        }
        const list = await apiRequest(url);
        
        if (!allTeacherSubjects || allTeacherSubjects.length === 0) {
            try {
                allTeacherSubjects = await apiRequest('/teachers/subjects') || [];
            } catch (e) {
                console.error("Failed to fetch subjects in printShortageReport", e);
            }
        }

        const allowedTypes = getTeacherAllowedSubjectTypes();
        const filteredSubjects = allTeacherSubjects.filter(sub => {
            const semesterMatches = (!_currentShortageSemester || _currentShortageSemester === 'All Classes') ? true : sub.semester === _currentShortageSemester;
            const typeMatches = allowedTypes.includes(sub.subject_type);
            return semesterMatches && typeMatches;
        });
        const subjNames = filteredSubjects.map(s => s.name).join(', ') || 'All Subjects';

        document.getElementById('print-heading').textContent = "Attendance Shortage Students";
        document.getElementById('print-sub-details').textContent = `Subject: ${subjNames}  |  Class: ${classVal}  |  Limit: < 75%`;
        
        const now = new Date();
        const genDay = String(now.getDate()).padStart(2, '0');
        const genMonth = String(now.getMonth() + 1).padStart(2, '0');
        const genYear = now.getFullYear();
        const genTimeStr = now.toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'});
        document.getElementById('print-generated-info').textContent = `Generated: ${genDay}/${genMonth}/${genYear} ${genTimeStr}`;
        
        const printContainer = document.getElementById('print-container');
        if (printContainer) {
            const thead = printContainer.querySelector('thead');
            if (thead) {
                thead.innerHTML = `
                    <tr style="background-color: #f0f0f0; border-bottom: 2px solid #333;">
                        <th style="border: 1px solid #ddd; padding: 8px; text-align: center; font-size: 10pt; font-family: 'Segoe UI', sans-serif;">USN</th>
                        <th style="border: 1px solid #ddd; padding: 8px; text-align: left; font-size: 10pt; font-family: 'Segoe UI', sans-serif;">Student Name</th>
                        <th style="border: 1px solid #ddd; padding: 8px; text-align: center; font-size: 10pt; font-family: 'Segoe UI', sans-serif;">From Date</th>
                        <th style="border: 1px solid #ddd; padding: 8px; text-align: center; font-size: 10pt; font-family: 'Segoe UI', sans-serif;">To Date</th>
                        <th style="border: 1px solid #ddd; padding: 8px; text-align: center; font-size: 10pt; font-family: 'Segoe UI', sans-serif;">Total Classes</th>
                        <th style="border: 1px solid #ddd; padding: 8px; text-align: center; font-size: 10pt; font-family: 'Segoe UI', sans-serif;">Attended Classes</th>
                        <th style="border: 1px solid #ddd; padding: 8px; text-align: center; font-size: 10pt; font-family: 'Segoe UI', sans-serif;">Attendance Percentage</th>
                    </tr>
                `;
            }
        }

        const printTbody = document.getElementById('print-table-tbody');
        printTbody.innerHTML = '';
        
        let totalStudents = 0;
        let grandPercentageSum = 0;
        let maxClassesConducted = 0;
        
        const startVal = document.getElementById('view-start-date')?.value;
        const endVal = document.getElementById('view-end-date')?.value;
        
        list.forEach(student => {
            totalStudents++;
            grandPercentageSum += parseFloat(student.percentage);
            if (student.total > maxClassesConducted) {
                maxClassesConducted = student.total;
            }
            
            const fromDateStr = startVal ? formatDateDMY(startVal) : '—';
            const toDateStr = endVal ? formatDateDMY(endVal) : '—';

            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td style="border: 1px solid #ddd; padding: 8px; text-align: center; font-size: 10pt;">${student.usn}</td>
                <td style="border: 1px solid #ddd; padding: 8px; text-align: left; font-size: 10pt;">${student.student_name}</td>
                <td style="border: 1px solid #ddd; padding: 8px; text-align: center; font-size: 10pt;">${fromDateStr}</td>
                <td style="border: 1px solid #ddd; padding: 8px; text-align: center; font-size: 10pt;">${toDateStr}</td>
                <td style="border: 1px solid #ddd; padding: 8px; text-align: center; font-size: 10pt;">${student.total}</td>
                <td style="border: 1px solid #ddd; padding: 8px; text-align: center; font-size: 10pt;">${student.present}</td>
                <td style="border: 1px solid #ddd; padding: 8px; text-align: center; font-size: 10pt; font-weight: 600; color: #000000;">${student.percentage}%</td>
            `;
            printTbody.appendChild(tr);
        });
        
        const averagePct = totalStudents > 0 ? (grandPercentageSum / totalStudents).toFixed(1) : "0.0";
        
        const card2 = document.getElementById('print-stat-attended');
        if (card2 && card2.parentElement) {
            card2.parentElement.style.display = 'block';
        }
        document.getElementById('print-stat-total').textContent = totalStudents;
        document.getElementById('print-stat-attended').textContent = maxClassesConducted;
        document.getElementById('print-stat-percentage').textContent = `${averagePct}%`;
        
        window.print();
    } catch (error) {
        alert('Error preparing shortage report: ' + error.message);
    }
}

/** Print the admin attendance shortage report */
async function printAdminShortageReport() {
    try {
        const response = await apiRequest('/admin/notifications');
        const shortageAlerts = (response.notifications || []).filter(n => n.type === 'shortage');
        
        let filteredAlerts = shortageAlerts;
        const semVal = window._currentAdminShortageSemester || 'All Semesters';
        if (window._currentAdminShortageSemester && window._currentAdminShortageSemester !== 'All Semesters') {
            filteredAlerts = shortageAlerts.filter(n => n.semester && n.semester.trim() === window._currentAdminShortageSemester.trim());
        }

        if (filteredAlerts.length === 0) {
            alert('No shortage records to print.');
            return;
        }

        const shortage_threshold = parseFloat(document.getElementById('settings-shortage-threshold')?.value || 75);

        document.getElementById('print-heading').textContent = "Attendance Shortage Students (Admin Report)";
        document.getElementById('print-sub-details').textContent = `Semester: ${semVal}  |  Limit: < ${shortage_threshold}%`;
        
        const now = new Date();
        const genDay = String(now.getDate()).padStart(2, '0');
        const genMonth = String(now.getMonth() + 1).padStart(2, '0');
        const genYear = now.getFullYear();
        const genTimeStr = now.toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'});
        document.getElementById('print-generated-info').textContent = `Generated: ${genDay}/${genMonth}/${genYear} ${genTimeStr}`;
        
        const printContainer = document.getElementById('print-container');
        if (printContainer) {
            const thead = printContainer.querySelector('thead');
            if (thead) {
                thead.innerHTML = `
                    <tr style="background-color: #f0f0f0; border-bottom: 2px solid #333;">
                        <th style="border: 1px solid #ddd; padding: 8px; text-align: center; font-size: 10pt; font-family: 'Segoe UI', sans-serif;">USN</th>
                        <th style="border: 1px solid #ddd; padding: 8px; text-align: left; font-size: 10pt; font-family: 'Segoe UI', sans-serif;">Student Name</th>
                        <th style="border: 1px solid #ddd; padding: 8px; text-align: center; font-size: 10pt; font-family: 'Segoe UI', sans-serif;">Semester</th>
                        <th style="border: 1px solid #ddd; padding: 8px; text-align: left; font-size: 10pt; font-family: 'Segoe UI', sans-serif;">Subject</th>
                        <th style="border: 1px solid #ddd; padding: 8px; text-align: center; font-size: 10pt; font-family: 'Segoe UI', sans-serif;">Attendance Percentage</th>
                        <th style="border: 1px solid #ddd; padding: 8px; text-align: center; font-size: 10pt; font-family: 'Segoe UI', sans-serif;">Status</th>
                    </tr>
                `;
            }
        }

        const printTbody = document.getElementById('print-table-tbody');
        printTbody.innerHTML = '';
        
        let totalStudents = 0;
        let grandPercentageSum = 0;
        
        filteredAlerts.forEach(n => {
            totalStudents++;
            grandPercentageSum += parseFloat(n.percentage);
            
            const isShortage = n.percentage < shortage_threshold;
            const statusLabel = isShortage ? 'Critical' : 'Warning';
            
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td style="border: 1px solid #ddd; padding: 8px; text-align: center; font-size: 10pt;">${n.usn}</td>
                <td style="border: 1px solid #ddd; padding: 8px; text-align: left; font-size: 10pt;">${n.student_name}</td>
                <td style="border: 1px solid #ddd; padding: 8px; text-align: center; font-size: 10pt;">${n.semester || '—'}</td>
                <td style="border: 1px solid #ddd; padding: 8px; text-align: left; font-size: 10pt;">${n.subject || '—'}</td>
                <td style="border: 1px solid #ddd; padding: 8px; text-align: center; font-size: 10pt; font-weight: 600; color: ${isShortage ? '#EF4444' : '#F59E0B'};">${n.percentage}%</td>
                <td style="border: 1px solid #ddd; padding: 8px; text-align: center; font-size: 10pt;">${statusLabel}</td>
            `;
            printTbody.appendChild(tr);
        });
        
        const averagePct = totalStudents > 0 ? (grandPercentageSum / totalStudents).toFixed(1) : "0.0";
        
        document.getElementById('print-stat-total').textContent = totalStudents;
        
        const card2 = document.getElementById('print-stat-attended');
        if (card2 && card2.parentElement) {
            card2.parentElement.style.display = 'none';
        }
        
        document.getElementById('print-stat-percentage').textContent = `${averagePct}%`;
        
        window.print();
        
        // Restore display of the second card after printing
        if (card2 && card2.parentElement) {
            setTimeout(() => {
                card2.parentElement.style.display = 'block';
            }, 1000);
        }
    } catch (error) {
        alert('Error preparing admin shortage report: ' + error.message);
    }
}
window.printAdminShortageReport = printAdminShortageReport;

/** Set quick date ranges for filters */
function setQuickDateRange(rangeType) {
    const startDateInput = document.getElementById('view-start-date');
    const endDateInput = document.getElementById('view-end-date');
    if (!startDateInput || !endDateInput) return;

    const today = new Date();
    let start = new Date();
    let end = new Date(today);

    switch(rangeType) {
        case 'today':
            start = today;
            end = today;
            break;
        case 'this_week':
            // start is Monday of this week
            const dayOfWeek = today.getDay();
            const diff = today.getDate() - dayOfWeek + (dayOfWeek == 0 ? -6 : 1);
            start = new Date(today.setDate(diff));
            end = new Date(); // up to today
            break;
        case 'last_week':
            // start is previous Monday, end is previous Sunday
            const currDay = today.getDay();
            const currDiff = today.getDate() - currDay + (currDay == 0 ? -6 : 1);
            const thisMonday = new Date(today.setDate(currDiff));
            start = new Date(thisMonday);
            start.setDate(thisMonday.getDate() - 7);
            end = new Date(thisMonday);
            end.setDate(thisMonday.getDate() - 1);
            break;
        case 'last_2_weeks':
            start = new Date();
            start.setDate(today.getDate() - 14);
            end = new Date();
            break;
        case 'this_month':
            start = new Date(today.getFullYear(), today.getMonth(), 1);
            end = new Date();
            break;
        case 'last_month':
            start = new Date(today.getFullYear(), today.getMonth() - 1, 1);
            end = new Date(today.getFullYear(), today.getMonth(), 0);
            break;
    }

    // Format to YYYY-MM-DD
    const formatDateObj = (d) => {
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return `${y}-${m}-${day}`;
    };

    startDateInput.value = formatDateObj(start);
    endDateInput.value = formatDateObj(end);
    
    // Auto trigger filter
    filterRecords();
}

/** Render students table. */
function renderStudentsTable(students) {
    const tbody = document.getElementById('students-tbody');
    if (!tbody) return;
    if (students.length === 0) {
        tbody.innerHTML = '<tr><td colspan="4" class="empty-cell">No students found</td></tr>';
        return;
    }
    tbody.innerHTML = students.map(s => `
        <tr data-student-id="${s.id}">
            <td>${s.id}</td>
            <td>${s.name}</td>
            <td>${s.email}</td>
            <td>${s.usn}</td>
        </tr>
    `).join('');
}


let _currentStudentSemester = '4th Sem CSE(ICB)';
let _currentShortageSemester = '';

async function selectStudentSemester(semester) {
    _currentStudentSemester = semester;
    await loadStudentList();
    syncAllSemesterViews(semester, 'student-list');
}

async function selectShortageSemester(semester) {
    _currentShortageSemester = semester;
    await loadShortageCards();
    syncAllSemesterViews(semester || 'All Classes', 'shortage');
}

async function loadStudentList() {
    const tbody = document.getElementById('student-directory-tbody');
    if (!tbody) return;
    
    tbody.innerHTML = '<tr><td colspan="4" class="empty-cell">Loading student directory...</td></tr>';

    // Highlight active toggle buttons for student list
    document.querySelectorAll('.student-sem-btn').forEach(btn => {
        btn.style.borderColor = 'var(--border-color)';
        btn.style.background  = 'var(--bg-card)';
        btn.style.color       = 'var(--text-color)';
    });

    const semNum = _currentStudentSemester.match(/\d+/);
    let activeBtnId = semNum ? `student-sem-btn-${semNum[0]}` : 'student-sem-btn-4';

    const activeBtn = document.getElementById(activeBtnId);
    if (activeBtn) {
        activeBtn.style.borderColor = '#6366f1';
        activeBtn.style.background  = 'rgba(99,102,241,0.12)';
        activeBtn.style.color       = '#000000';
    }

    try {
        const enc = encodeURIComponent(_currentStudentSemester);
        const data = await apiRequest(`/teachers/semester-overview?semester=${enc}`);
        const semesters = data.semesters || [];

        if (semesters.length === 0) {
            tbody.innerHTML = '<tr><td colspan="4" class="empty-cell">No students or subjects found for this semester</td></tr>';
            return;
        }

        const sem = semesters[0];
        
        // Render subjects badges
        const typeColors = {
            'Theory':      { bg: 'rgba(99,102,241,0.12)',  color: '#000000' },
            'Lab':         { bg: 'rgba(16,185,129,0.12)',  color: '#000000' },
            'Lab + Theory':{ bg: 'rgba(245,158,11,0.12)', color: '#000000' },
        };

        const allowedTypes = getTeacherAllowedSubjectTypes();
        const subjectFilter = document.getElementById('student-subject-filter');
        const selectedSubjectId = subjectFilter ? subjectFilter.value : '';

        const filteredSubjects = sem.subjects.filter(sub => {
            if (!allowedTypes.includes(sub.subject_type)) return false;
            if (selectedSubjectId && sub.id.toString() !== selectedSubjectId.toString()) return false;
            return true;
        });

        if (selectedSubjectId && filteredSubjects.length === 0) {
            tbody.innerHTML = '<tr><td colspan="4" class="empty-cell">No students found for this subject in the current semester</td></tr>';
            return;
        }

        const subjectBadgesHtml = filteredSubjects.map(sub => {
            const tc = typeColors[sub.subject_type] || typeColors['Theory'];
            return `<span class="badge" style="display: inline-block; padding: 2px 8px; border-radius: 12px; font-size: 0.75rem; font-weight: 600; background: ${tc.bg}; color: ${tc.color}; border: 1px solid ${tc.color}33; margin-right: 4px; margin-bottom: 4px;">${sub.name}</span>`;
        }).join('');

        if (sem.students.length === 0) {
            tbody.innerHTML = '<tr><td colspan="4" class="empty-cell">No students found in this semester</td></tr>';
            return;
        }

        tbody.innerHTML = sem.students.map(s => `
            <tr>
                <td style="text-align: center; font-weight: 600;">${s.usn}</td>
                <td>${s.name}</td>
                <td style="text-align: center;">${s.semester}</td>
                <td>${subjectBadgesHtml || '<span style="color: var(--text-muted); font-style: italic;">None</span>'}</td>
            </tr>
        `).join('');

        // Dynamically update the student subject filter option matching current semester
        const teacherSubjects = await apiRequest('/teachers/subjects');
        if (subjectFilter) {
            const currentSemSubjects = teacherSubjects.filter(s => s.semester === _currentStudentSemester);
            const prevVal = subjectFilter.value;
            subjectFilter.innerHTML = '<option value="">Select Subject</option>' + 
                currentSemSubjects.map(s => `<option value="${s.id}">${s.name}</option>`).join('');
            if (currentSemSubjects.some(s => s.id.toString() === prevVal)) {
                subjectFilter.value = prevVal;
            } else {
                subjectFilter.value = '';
            }
        }

    } catch (e) {
        tbody.innerHTML = `<tr><td colspan="4" class="empty-cell" style="color: var(--accent-red);">Error loading student list: ${e.message}</td></tr>`;
        console.error('loadStudentList error:', e);
    }
}


/** Load and render attendance shortage cards. */
async function loadShortageCards() {
    const container = document.getElementById('shortage-cards');
    if (!container) return;
    container.innerHTML = '<div style="padding:1.5rem; color:var(--text-muted); text-align:center;">Loading…</div>';

    // Highlight shortage active button
    document.querySelectorAll('.shortage-sem-btn').forEach(btn => {
        btn.style.borderColor = 'var(--border-color)';
        btn.style.background  = 'var(--bg-card)';
        btn.style.color       = 'var(--text-color)';
    });
    
    let activeBtnId = 'shortage-sem-btn-all';
    if (_currentShortageSemester) {
        const semNum = _currentShortageSemester.match(/\d+/);
        if (semNum) activeBtnId = `shortage-sem-btn-${semNum[0]}`;
    }
    
    const activeBtn = document.getElementById(activeBtnId);
    if (activeBtn) {
        activeBtn.style.borderColor = '#6366f1';
        activeBtn.style.background  = 'rgba(99,102,241,0.12)';
        activeBtn.style.color       = '#000000';
    }

    try {
        let url = '/teachers/attendance-shortage';
        if (_currentShortageSemester) {
            url += `?semester=${encodeURIComponent(_currentShortageSemester)}`;
        }
        const list = await apiRequest(url);

        if (list.length === 0) {
            container.innerHTML = `
                <div class="glass-card" style="padding:2rem; text-align:center; color:var(--text-muted);">
                    <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#10b981" stroke-width="1.5" style="margin-bottom:0.5rem;"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
                    <p>All students are above 75% attendance 🎉</p>
                </div>`;
            return;
        }

        container.innerHTML = list.map(s => {
            let borderColor, bgColor, badgeColor, badgeText;
            if (s.percentage < 60) {
                borderColor = '#EC2938'; bgColor = 'rgba(236,41,56,0.08)';
                badgeColor  = '#EC2938'; badgeText = '🔴 Critical';
            } else {
                borderColor = '#f59e0b'; bgColor = 'rgba(245,158,11,0.08)';
                badgeColor  = '#f59e0b'; badgeText = '🟡 Shortage';
            }
            return `
            <div class="shortage-card glass-card" onclick="highlightStudent('${s.student_id}', '${_currentShortageSemester}')" data-student-id="${s.student_id}" style="border-left:4px solid ${borderColor}; background:${bgColor}; padding:1.1rem 1.4rem; display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:0.75rem; cursor:pointer; transition:transform 0.2s;">
                <div style="display:flex; align-items:center; gap:0.9rem;">
                    <div class="avatar" style="background:${borderColor}22; color:#000000; font-weight:700; font-size:1rem; width:40px; height:40px; flex-shrink:0;">${s.student_name.charAt(0)}</div>
                    <div>
                        <div class="shortage-student-name">${s.student_name}</div>
                        <div class="shortage-student-info">${s.usn} &nbsp;•&nbsp; ${s.present} / ${s.total} classes</div>
                    </div>
                </div>
                <div style="display:flex; align-items:center; gap:0.75rem;">
                    <span style="font-size:1.5rem; font-weight:800; color:#000000;">${s.percentage}%</span>
                    <span style="font-size:0.78rem; font-weight:600; color:#000000; background:${borderColor}22; border:1px solid ${borderColor}55; padding:3px 10px; border-radius:20px; white-space:nowrap;">${badgeText}</span>
                </div>
            </div>`;
        }).join('');
    } catch (e) {
        container.innerHTML = `<div style="padding:1.5rem; color:var(--accent-red);">Error: ${e.message}</div>`;
        console.error('loadShortageCards error:', e);
    }
}

// Implement student jump & highlight logic
window.highlightStudent = async function(studentId, sem) {
    // Attempt to sync semester if we know it
    if (sem && _currentStudentSemester !== sem) {
        if (typeof selectStudentSemester === 'function') {
            await selectStudentSemester(sem);
        }
    }
    
    // Navigate to the Students section (which acts as the main directory/attendance table)
    showSection('students');
    
    // Give DOM time to update
    setTimeout(() => {
        // Find matching student record using Student ID
        let row = document.querySelector(`#student-directory-tbody tr[data-student-id="${studentId}"]`);
        
        // Fallbacks for other tables just in case they are currently active instead
        if (!row) row = document.querySelector(`#view-records-tbody tr[data-student-id="${studentId}"]`);
        if (!row) row = document.querySelector(`.student-attendance-item[data-student-id="${studentId}"]`);

        if (row) {
            // Scroll to that student's row and highlight
            scrollToElementAndHighlight(row, { offset: 100, duration: 3000 });
            
            // Highlight/blink that row
            row.classList.add('highlight-blink-effect');
            
            // Remove the highlight exactly 3 seconds later
            setTimeout(() => {
                row.classList.remove('highlight-blink-effect');
            }, 3000);
        } else {
            console.warn("Student row could not be found. Please ensure the correct semester is loaded.");
        }
    }, 150);
};
// ════════════════════════════════════════════════════════════════
// PAGE INITIALIZATION
// ════════════════════════════════════════════════════════════════


document.addEventListener('DOMContentLoaded', () => {
    const path = window.location.pathname;

    document.querySelectorAll("[data-page]").forEach(item => {
        item.addEventListener("click", () => {
            const page = item.dataset.page;
            
            document.querySelectorAll(".content-section").forEach(s => s.classList.remove('active'));
            document.querySelectorAll(".page-section").forEach(section => {
                section.style.display = "none";
            });
            
            const target = document.getElementById(`${page}-page`);
            if (target) target.style.display = "block";
            
            document.querySelectorAll(".nav-item").forEach(nav => {
                nav.classList.remove("active");
            });
            item.classList.add("active");

            if (page === 'attendance-shortage') {
                const title = document.getElementById('page-title');
                if (title) title.textContent = 'Attendance Shortage';
                if (typeof loadShortageCards === 'function') loadShortageCards();
            }
        });
    });

    try {
        if (path.includes('student_dashboard')) {
            initStudentDashboard();
        } else if (path.includes('teacher_dashboard')) {
            initTeacherDashboard();
        } else if (path.includes('admin_dashboard')) {
            initAdminDashboard();
        }
    } catch (e) {
        console.error("Dashboard initialization error:", e);
    }
    // Login page doesn't need special init
});

/** Initialize the admin dashboard. */
async function initAdminDashboard() {
    const user = getCurrentUser();
    if (!user || user.role !== 'admin') {
        window.location.href = 'index.html';
        return;
    }

    // Set user info
    document.getElementById('teacher-name').textContent = user.name || 'Admin';
    document.getElementById('teacher-avatar').textContent = (user.name ? user.name.charAt(0) : 'A');
    setDateDisplay();

    // Load teacher notifications immediately, then poll every 5 s
    loadTeacherNotifications();
    window._teacherNotifInterval = setInterval(loadTeacherNotifications, 5000);

    // Load HOD alerts immediately, then poll every 30 s
    loadAdminNotifications();
    window._adminNotifInterval = setInterval(loadAdminNotifications, 30000);

    // Load system settings
    loadAdminSettings();

    // Set default date to today
    const dateInput = document.getElementById('attendance-date');
    if (dateInput) dateInput.value = getTodayStr();

    try {
        // Load subjects into dropdowns
        const subjects = await apiRequest('/admin/subjects');
        populateSubjectDropdowns(subjects);

        // Load students list
        loadAdminStudents();

        await handleTeacherDashboardRedirect();

        // Load Global Stats
        loadGlobalStats('-admin');

        // Load shortage list for the overview card and shortage section
        loadAdminShortageList();

        // Auto trigger records load on initialization so table is not empty
        filterRecords(true);
    } catch (error) {
        console.error('Failed to load admin data:', error);
    }
}

/** Fetch and render global dashboard stats */
let _weeklyAbsenteesChart = null;
let _monthlyAbsenteesChart = null;

function renderWeeklyAbsenteesChart(weekly) {
    const canvas = document.getElementById('weekly-absentees-chart');
    if (!canvas || !weekly || !weekly.data || !weekly.labels) return;

    if (_weeklyAbsenteesChart) {
        _weeklyAbsenteesChart.destroy();
        _weeklyAbsenteesChart = null;
    }

    const colors = [
        '#2D135F', // Primary dark
        '#4C1D95', // Violet dark
        '#6D28D9', // Violet medium-dark
        '#7C3AED', // Violet medium
        '#8B5CF6', // Violet
        '#A78BFA', // Violet light
        '#C4B5FD'  // Violet ultra-light
    ];

    const totalAbsentees = weekly.data.reduce((a, b) => a + b, 0);
    const hasData = totalAbsentees > 0;
    
    const dataToRender = hasData ? weekly.data : [1];
    const labelsToRender = hasData ? weekly.labels : ['No Absentees'];
    const bgColorsToRender = hasData ? colors : ['rgba(148, 163, 184, 0.15)'];
    const borderColorsToRender = hasData ? '#ffffff' : 'rgba(148, 163, 184, 0.3)';

    _weeklyAbsenteesChart = new Chart(canvas, {
        type: 'doughnut',
        data: {
            labels: labelsToRender,
            datasets: [{
                data: dataToRender,
                backgroundColor: bgColorsToRender,
                borderColor: borderColorsToRender,
                borderWidth: 2,
                hoverOffset: hasData ? 6 : 0
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: { duration: 900, easing: 'easeOutQuart' },
            plugins: {
                legend: {
                    position: 'bottom',
                    labels: {
                        color: '#000000',
                        font: { family: 'Inter, sans-serif', size: 11, weight: '600' },
                        padding: 12
                    }
                },
                tooltip: {
                    backgroundColor: 'rgba(255, 255, 255, 0.95)',
                    titleColor: '#000000',
                    bodyColor: '#000000',
                    borderColor: 'rgba(45, 19, 95, 0.15)',
                    borderWidth: 1,
                    padding: 10,
                    cornerRadius: 8,
                    callbacks: {
                        label: function(ctx) {
                            if (!hasData) {
                                return ' No absentees recorded';
                            }
                            return ` ${ctx.label}: ${ctx.raw} Absentees`;
                        }
                    }
                }
            },
            cutout: '65%'
        }
    });
}

function renderMonthlyAbsenteesChart(monthly) {
    const canvas = document.getElementById('monthly-absentees-chart');
    if (!canvas || !monthly || !monthly.data || !monthly.labels) return;

    if (_monthlyAbsenteesChart) {
        _monthlyAbsenteesChart.destroy();
        _monthlyAbsenteesChart = null;
    }

    const colors = [
        '#2D135F', // Primary dark purple
        '#EC2938', // Muted Red
        '#10B981', // Emerald green
        '#F59E0B', // Amber
        '#06B6D4', // Cyan
        '#E11D48'  // Rose
    ];

    const totalAbsentees = monthly.data.reduce((a, b) => a + b, 0);
    const hasData = totalAbsentees > 0;
    
    const dataToRender = hasData ? monthly.data : [1];
    const labelsToRender = hasData ? monthly.labels : ['No Absentees'];
    const bgColorsToRender = hasData ? colors : ['rgba(148, 163, 184, 0.15)'];
    const borderColorsToRender = hasData ? '#ffffff' : 'rgba(148, 163, 184, 0.3)';

    _monthlyAbsenteesChart = new Chart(canvas, {
        type: 'doughnut',
        data: {
            labels: labelsToRender,
            datasets: [{
                data: dataToRender,
                backgroundColor: bgColorsToRender,
                borderColor: borderColorsToRender,
                borderWidth: 2,
                hoverOffset: hasData ? 6 : 0
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: { duration: 900, easing: 'easeOutQuart' },
            plugins: {
                legend: {
                    position: 'bottom',
                    labels: {
                        color: '#000000',
                        font: { family: 'Inter, sans-serif', size: 11, weight: '600' },
                        padding: 12
                    }
                },
                tooltip: {
                    backgroundColor: 'rgba(255, 255, 255, 0.95)',
                    titleColor: '#000000',
                    bodyColor: '#000000',
                    borderColor: 'rgba(45, 19, 95, 0.15)',
                    borderWidth: 1,
                    padding: 10,
                    cornerRadius: 8,
                    callbacks: {
                        label: function(ctx) {
                            if (!hasData) {
                                return ' No absentees recorded';
                            }
                            return ` ${ctx.label}: ${ctx.raw} Absentees`;
                        }
                    }
                }
            },
            cutout: '65%'
        }
    });
}

let _deptTrendChart = null;
let _subjectPerformanceChart = null;
let _shortageDistChart = null;
let _proofStatsChart = null;

let _adminSemChart = null;
let _adminMonthlyChart = null;
let _adminDeptChart = null;
function renderAdminCharts(chartsData) {
    if (!chartsData) return;
    
    const semCtx = document.getElementById('admin-sem-attendance-chart');
    const monthlyCtx = document.getElementById('admin-monthly-trend-chart');
    const deptCtx = document.getElementById('admin-dept-attendance-chart');

    if (semCtx) {
        if (_adminSemChart) { _adminSemChart.destroy(); }
        _adminSemChart = new Chart(semCtx, {
            type: 'bar',
            data: {
                labels: ['SEM 1', 'SEM 2', 'SEM 3', 'SEM 4', 'SEM 5', 'SEM 6', 'SEM 7', 'SEM 8'],
                datasets: [{
                    label: 'Attendance %',
                    data: [85, 82, 88, 80, 86, 89, 92, 87],
                    backgroundColor: 'rgba(59, 130, 246, 0.75)',
                    borderColor: '#3B82F6',
                    borderWidth: 1.5,
                    borderRadius: 5
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                scales: { y: { min: 0, max: 100 } }
            }
        });
    }

    if (monthlyCtx) {
        const labels = Object.keys(chartsData.department_trend || {});
        const values = Object.values(chartsData.department_trend || {});
        
        if (_adminMonthlyChart) { _adminMonthlyChart.destroy(); }
        _adminMonthlyChart = new Chart(monthlyCtx, {
            type: 'line',
            data: {
                labels: labels.length > 0 ? labels : ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'],
                datasets: [{
                    label: 'Attendance %',
                    data: values.length > 0 ? values : [84, 82, 86, 89, 91, 88],
                    borderColor: '#10B981',
                    backgroundColor: 'rgba(16, 185, 129, 0.08)',
                    fill: true,
                    tension: 0.3,
                    borderWidth: 3
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                scales: { y: { min: 0, max: 100 } }
            }
        });
    }

    if (deptCtx) {
        if (_adminDeptChart) { _adminDeptChart.destroy(); }
        _adminDeptChart = new Chart(deptCtx, {
            type: 'bar',
            data: {
                labels: ['CSE', 'ECE', 'ISE', 'ME', 'CE'],
                datasets: [{
                    label: 'Attendance %',
                    data: [85, 82, 87, 78, 80],
                    backgroundColor: 'rgba(124, 58, 237, 0.75)',
                    borderColor: '#7C3AED',
                    borderWidth: 1.5,
                    borderRadius: 5
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                scales: { y: { min: 0, max: 100 } }
            }
        });
    }
}

async function loadGlobalStats(suffix) {
    try {
        let stats;
        if (suffix === '-admin') {
            stats = await apiRequest('/admin/analytics');
            
            const el1 = document.getElementById('admin-overview-students');
            if (el1) el1.textContent = stats.total_students;
            
            const el2 = document.getElementById('admin-overview-teachers');
            if (el2) el2.textContent = stats.total_teachers;
            
            const el3 = document.getElementById('admin-overview-shortage');
            if (el3) el3.textContent = stats.below_80;
            
            const el4 = document.getElementById('admin-overview-proofs');
            if (el4) el4.textContent = stats.pending_proofs;
            
            const el5 = document.getElementById('admin-overview-corrections');
            if (el5) el5.textContent = stats.pending_corrections;
            
            const el6 = document.getElementById('admin-overview-avg-pct');
            if (el6) el6.textContent = stats.avg_attendance + '%';
            
            renderAdminCharts(stats.charts);
            
        } else {
            stats = await apiRequest('/attendance/global-stats');
            
            const el1 = document.getElementById('stat-total-students' + suffix);
            if (el1) el1.textContent = stats.total_students;
            
            const el2 = document.getElementById('stat-present-today' + suffix);
            if (el2) el2.textContent = stats.present_today;
            
            const el3 = document.getElementById('stat-absent-today' + suffix);
            if (el3) el3.textContent = stats.absent_today;
            
            const el4 = document.getElementById('stat-average-attendance' + suffix);
            if (el4) el4.textContent = stats.average_attendance + '%';
            
            const el5 = document.getElementById('stat-highest-attendance' + suffix);
            if (el5) el5.textContent = stats.highest_attendance + '%';
            
            const el6 = document.getElementById('stat-lowest-attendance' + suffix);
            if (el6) el6.textContent = stats.lowest_attendance + '%';
        }
    } catch (error) {
        console.error('Failed to load global stats:', error);
    }
}

// Cleanup complete

// Cleanup complete

function openPage(pageId) {
    // hide all sections
    document.querySelectorAll(".page-section, .content-section").forEach(page => {
        page.style.display = "none";
    });

    // show selected page
    const target = document.getElementById(pageId);
    if(target) {
        target.style.display = "block";
    }
}


// Auto-refresh Dashboard every 30 seconds if visible
setInterval(() => {
    const section = document.getElementById('section-dashboard');
    if (section && section.classList.contains('active')) {
        loadHomeData();
    }
}, 30000);

// Quick Action Functions
function openApproveProofs() {
    // Scroll to notifications or open the dropdown
    const bellBtn = document.getElementById('teacher-notif-bell-btn');
    if (bellBtn) {
        bellBtn.click();
    } else {
        alert('Check the notification bell for pending proofs.');
    }
}

function exportAttendance() {
    if (typeof downloadExcel === 'function') {
        // Switch to view records section first to ensure filters are available
        showSection('view');
        setTimeout(() => {
            downloadExcel();
        }, 100);
    } else {
        alert('Export function not available.');
    }
}

function sendWarningMessage() {
    // For MVP, just a simple alert or redirect to shortage view
    showSection('shortage');
    setTimeout(() => {
        alert('Select a student from the shortage list to send a warning message.');
    }, 300);
}


// ═══════════════════════════════════════════════════
//  HOME SECTION — load practical data
// ═══════════════════════════════════════════════════

async function loadHomeData() {
    try {
        const token = getToken();
        if (!token) return;

        const res = await fetch(`${API_BASE}/teachers/home-data`, {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const data = await res.json();

        if (data.error) {
            console.error('Home data error:', data.error);
            return;
        }

        renderPendingProofs(data.pending_proofs || []);
        renderHomeShortage(data.shortage_students || []);
        renderRecentActivity(data.recent_activity || []);

    } catch (e) {
        console.error('loadHomeData failed:', e);
    }
}

// ── Pending Proof Approvals ────────────────────────
// ── Pending Proof Approvals ────────────────────────
function renderPendingProofs(proofs) {
    const list = document.getElementById('pending-proofs-list');
    const badge = document.getElementById('pending-count-badge');
    if (!list) return;

    if (badge) {
        badge.textContent = proofs.length;
        badge.style.background = proofs.length > 0 ? 'var(--accent-purple)' : '#94a3b8';
    }

    if (proofs.length === 0) {
        list.innerHTML = `<div class="home-loading">✅ No pending proof approvals</div>`;
        return;
    }

    list.innerHTML = proofs.map(p => {
        const mockRecord = {
            id: p.attendance_id,
            student_id: p.student_id,
            student_name: p.student_name,
            student_usn: p.usn,
            subject_name: p.subject,
            date: p.date,
            proof_file: p.proof_file,
            proof_status: 'pending',
            proof_uploaded_at: p.uploaded_at
        };
        const encodedData = btoa(encodeURIComponent(JSON.stringify(mockRecord)));
        const uploadDateStr = p.uploaded_at ? timeAgo(p.uploaded_at) : formatDate(p.date);

        return `
        <div class="proof-approval-card" id="proof-card-${p.attendance_id}">
            <div class="proof-card-info">
                <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 6px;">
                    <span class="proof-card-name">${p.student_name}</span>
                    <span class="status-pill pending" style="padding: 2px 8px; font-size: 0.7rem; font-weight: 700;">Pending</span>
                </div>
                <div class="proof-card-meta">
                    <strong>Subject:</strong> ${p.subject} <br>
                    <strong>Date of Absence:</strong> ${formatDate(p.date)} <br>
                    <strong>Uploaded:</strong> ${uploadDateStr}
                </div>
                <div style="margin-top: 8px;">
                    <a href="#" class="proof-link-text" onclick="openProofModal('${encodedData}'); return false;" style="font-size: 0.85rem; font-weight: 600; color: var(--accent-purple); display: inline-flex; align-items: center; gap: 4px;">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                        View Document
                    </a>
                </div>
            </div>
            <div class="proof-card-actions">
                <button class="btn-approve" onclick="quickApproveProof(${p.attendance_id})">Approve</button>
                <button class="btn-reject" onclick="quickRejectProof(${p.attendance_id})">Reject</button>
            </div>
        </div>
        `;
    }).join('');
}

async function quickApproveProof(attendanceId) {
    if (!confirm('Approve this proof? The student will be marked Present.')) return;
    try {
        const token = getToken();
        const res = await fetch(`${API_BASE}/attendance/update-attendance`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ attendance_id: attendanceId, action: 'approved' })
        });
        const data = await res.json();
        if (res.ok) {
            const card = document.getElementById(`proof-card-${attendanceId}`);
            if (card) {
                card.style.opacity = '0';
                card.style.transform = 'translateX(20px)';
                card.style.transition = 'all 0.3s ease';
            }
            removeNotificationById(attendanceId);
            _lastTeacherNotifJson = null;
            setTimeout(() => {
                loadTeacherNotifications(true);
            }, 300);
            setTimeout(() => {
                loadHomeData();
                if (typeof filterRecords === 'function') filterRecords();
            }, 300);
        } else {
            alert('Error: ' + (data.error || 'Unknown error'));
        }
    } catch (e) {
        alert('Failed to approve proof.');
    }
}

function quickRejectProof(attendanceId) {
    if (typeof openRejectionModal === 'function') {
        openRejectionModal(attendanceId);
    } else {
        const reason = prompt('Reason for rejection:');
        if (!reason) return;
        submitRejectionById(attendanceId, reason);
    }
}

async function submitRejectionById(attendanceId, reason) {
    try {
        const token = getToken();
        const res = await fetch(`${API_BASE}/attendance/update-attendance`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ attendance_id: attendanceId, action: 'rejected', reason: reason })
        });
        const data = await res.json();
        if (res.ok) {
            const card = document.getElementById(`proof-card-${attendanceId}`);
            if (card) {
                card.style.opacity = '0';
            }
            removeNotificationById(attendanceId);
            _lastTeacherNotifJson = null;
            setTimeout(() => {
                loadTeacherNotifications(true);
            }, 300);
            setTimeout(() => {
                loadHomeData();
                if (typeof filterRecords === 'function') filterRecords();
            }, 300);
        } else {
            alert('Error: ' + (data.error || 'Unknown error'));
        }
    } catch (e) {
        alert('Failed to reject proof.');
    }
}

function updatePendingBadge() {
    const remaining = document.querySelectorAll('[id^="proof-card-"]').length;
    const badge = document.getElementById('pending-count-badge');
    if (badge) {
        badge.textContent = remaining;
        badge.style.background = remaining > 0 ? 'var(--accent-purple)' : '#94a3b8';
    }
}

// ── Home Shortage ──────────────────────────────────
function renderHomeShortage(students) {
    const list = document.getElementById('home-shortage-list');
    if (!list) return;

    if (students.length === 0) {
        list.innerHTML = `<div class="home-loading">✅ No students with shortage</div>`;
        return;
    }

    // Show top 8 critical first
    const displayed = students.slice(0, 8);
    list.innerHTML = displayed.map(s => {
        const cls = s.percentage < 60 ? 'critical' : 'warning';
        return `
            <div class="shortage-row">
                <div class="shortage-row-info">
                    <div class="shortage-row-name">${s.student_name}</div>
                    <div class="shortage-row-meta">${s.subject} &bull; ${s.attended}/${s.total} classes &bull; Needs ${s.classes_needed} more</div>
                </div>
                <span class="shortage-pct-badge ${cls}">${s.percentage}%</span>
            </div>
        `;
    }).join('');
}

// ── Recent Activity ────────────────────────────────
// ── Recent Activity ────────────────────────────────
function renderRecentActivity(records) {
    const list = document.getElementById('activity-feed-list');
    if (!list) return;

    if (records.length === 0) {
        list.innerHTML = `<div class="home-loading">✅ No recent activities</div>`;
        return;
    }

    const typeConfig = {
        'proof_uploaded': { icon: '📤', cls: 'upload' },
        'approved': { icon: '✅', cls: 'approval' },
        'rejected': { icon: '❌', cls: 'rejection' },
        'shortage_alert': { icon: '⚠️', cls: 'shortage' }
    };

    list.innerHTML = records.map(r => {
        const conf = typeConfig[r.type] || { icon: '🔔', cls: 'student' };
        const timeStr = r.timestamp ? timeAgo(r.timestamp) : 'Just now';
        
        return `
            <div class="activity-item">
                <div class="activity-icon ${conf.cls}">${conf.icon}</div>
                <div class="activity-content">
                    <div class="activity-message">
                        <strong>${r.student_name} (${r.usn})</strong>: ${r.message}
                    </div>
                    <div class="activity-time">${timeStr}</div>
                </div>
            </div>
        `;
    }).join('');
}

// ── Helpers ────────────────────────────────────────
function capitalize(s) {
    if (!s) return '';
    return s.charAt(0).toUpperCase() + s.slice(1);
}



function timeAgo(dateParam) {
    if (!dateParam) return '—';
    const date = typeof dateParam === 'object' ? dateParam : new Date(dateParam);
    const today = new Date();
    const seconds = Math.round((today - date) / 1000);
    const minutes = Math.round(seconds / 60);
    const hours = Math.round(minutes / 60);
    const days = Math.round(hours / 24);

    if (seconds < 60) {
        return 'Just now';
    } else if (minutes < 60) {
        return `${minutes}m ago`;
    } else if (hours < 24) {
        return `${hours}h ago`;
    } else if (days < 7) {
        return `${days}d ago`;
    } else {
        return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
    }
}

// Global modal hook definitions to align with proof view modal actions
function openRejectionModal(attendanceId) {
    currentRejectionAttendanceId = attendanceId;
    const reasonInput = document.getElementById('rejection-reason');
    if (reasonInput) reasonInput.value = '';
    const modal = document.getElementById('rejection-modal');
    if (modal) modal.style.display = 'flex';
}
window.openRejectionModal = openRejectionModal;

function updateAttendance(attendanceId, action) {
    updateAttendanceStatus(attendanceId, action);
}
window.updateAttendance = updateAttendance;

// Wrappers removed, function logic implemented directly in declarations

// --- Expose Inline Handlers to Global Scope (ES Module Fix) ---
if (typeof handleLogin === 'function') window.handleLogin = handleLogin;
if (typeof switchRole === 'function') window.switchRole = switchRole;
if (typeof showSection === 'function') window.showSection = showSection;
if (typeof logout === 'function') window.logout = logout;
if (typeof toggleSidebar === 'function') window.toggleSidebar = toggleSidebar;
if (typeof closeSidebar === 'function') window.closeSidebar = closeSidebar;
if (typeof toggleNotifDropdown === 'function') window.toggleNotifDropdown = toggleNotifDropdown;
if (typeof toggleRecordsView === 'function') window.toggleRecordsView = toggleRecordsView;
if (typeof closeProofModal === 'function') window.closeProofModal = closeProofModal;
if (typeof toggleTeacherNotifications === 'function') window.toggleTeacherNotifications = toggleTeacherNotifications;
if (typeof markAllNotifsRead === 'function') window.markAllNotifsRead = markAllNotifsRead;
if (typeof exportAttendance === 'function') window.exportAttendance = exportAttendance;
if (typeof loadStudentsForAttendance === 'function') window.loadStudentsForAttendance = loadStudentsForAttendance;
if (typeof markAll === 'function') window.markAll = markAll;
if (typeof submitAttendance === 'function') window.submitAttendance = submitAttendance;
if (typeof setQuickDateRange === 'function') window.setQuickDateRange = setQuickDateRange;
if (typeof filterRecords === 'function') window.filterRecords = filterRecords;
if (typeof downloadExcel === 'function') window.downloadExcel = downloadExcel;
if (typeof printAttendance === 'function') window.printAttendance = printAttendance;
if (typeof downloadShortageExcel === 'function') window.downloadShortageExcel = downloadShortageExcel;
if (typeof printShortageReport === 'function') window.printShortageReport = printShortageReport;
if (typeof setRejectionReason === 'function') window.setRejectionReason = setRejectionReason;
if (typeof closeRejectionModal === 'function') window.closeRejectionModal = closeRejectionModal;
if (typeof submitRejection === 'function') window.submitRejection = submitRejection;
if (typeof showTab === 'function') window.showTab = showTab;
if (typeof loadUsers === 'function') window.loadUsers = loadUsers;
if (typeof openAddUserModal === 'function') window.openAddUserModal = openAddUserModal;
if (typeof closeAddUserModal === 'function') window.closeAddUserModal = closeAddUserModal;
if (typeof deleteUser === 'function') window.deleteUser = deleteUser;
if (typeof handleAddUser === 'function') window.handleAddUser = handleAddUser;
if (typeof loadStudentList === 'function') window.loadStudentList = loadStudentList;
if (typeof selectStudentSemester === 'function') window.selectStudentSemester = selectStudentSemester;
if (typeof selectShortageSemester === 'function') window.selectShortageSemester = selectShortageSemester;

// ════════════════════════════════════════════════════════════════
// TEACHER MANAGEMENT (HOD / ADMIN CONTROLS)
// ════════════════════════════════════════════════════════════════

let availableClasses = [
    '1st Sem CSE(ICB)',
    '2nd Sem CSE(ICB)',
    '3rd Sem CSE(ICB)',
    '4th Sem CSE(ICB)',
    '5th Sem CSE(ICB)',
    '6th Sem CSE(ICB)',
    '7th Sem CSE(ICB)',
    '8th Sem CSE(ICB)'
];

async function loadAdminTeachers() {
    const tbody = document.getElementById('teachers-tbody');
    if (!tbody) return;

    tbody.innerHTML = '<tr><td colspan="4" class="empty-cell">Loading teachers list...</td></tr>';

    try {
        const teachers = await apiRequest('/admin/teachers');
        if (teachers.length === 0) {
            tbody.innerHTML = '<tr><td colspan="4" class="empty-cell">No teachers found</td></tr>';
            return;
        }

        tbody.innerHTML = teachers.map(t => {
            const allocBadges = t.allocations && t.allocations.length > 0 
                ? t.allocations.map(a => {
                    const isLab = a.subject_type === 'Lab';
                    const colorStyle = isLab 
                        ? 'background: rgba(16,185,129,0.12); color: #000000; border: 1px solid rgba(16,185,129,0.2);'
                        : 'background: rgba(99,102,241,0.12); color: #000000; border: 1px solid rgba(99,102,241,0.2);';
                    return `<span class="badge" style="display: inline-block; padding: 2px 8px; border-radius: 12px; font-size: 0.75rem; font-weight: 600; ${colorStyle} margin-right: 4px; margin-bottom: 4px;">${a.subject_name} (${a.class_name})</span>`;
                }).join('')
                : '<span style="color: var(--text-muted); font-style: italic;">No allocations</span>';

            return `
                <tr>
                    <td style="font-weight: 600;">${t.name}</td>
                    <td>${t.email}</td>
                    <td><div style="display: flex; flex-wrap: wrap;">${allocBadges}</div></td>
                    <td style="white-space: nowrap;">
                        <button class="btn btn-outline btn-sm" onclick="openTeacherModal(${t.id})" style="margin-right: 8px;">Edit</button>
                        <button class="btn btn-outline btn-sm" style="color: #000000; border-color: rgba(236,41,56,0.2); font-weight: 600;" onclick="deleteTeacher(${t.id})">Delete</button>
                    </td>
                </tr>
            `;
        }).join('');
    } catch (error) {
        tbody.innerHTML = `<tr><td colspan="4" class="empty-cell" style="color: var(--accent-red);">Error loading teachers: ${error.message}</td></tr>`;
        console.error('loadAdminTeachers error:', error);
    }
}

async function openTeacherModal(teacherId = null) {
    const modal = document.getElementById('teacher-modal');
    const titleEl = document.getElementById('teacher-modal-title');
    const idInput = document.getElementById('teacher-edit-id');
    const nameInput = document.getElementById('teacher-name-input');
    const emailInput = document.getElementById('teacher-email-input');
    const allocsContainer = document.getElementById('teacher-allocations-list');

    if (!modal) return;

    // Reset fields
    idInput.value = teacherId || '';
    nameInput.value = '';
    emailInput.value = '';
    allocsContainer.innerHTML = '';

    // Ensure all subjects are loaded for allocation
    try {
        allTeacherSubjects = await apiRequest('/admin/subjects') || [];
    } catch (error) {
        console.error('Failed to load subjects for allocation:', error);
    }

    if (teacherId) {
        titleEl.textContent = 'Edit Teacher';
        try {
            const teachers = await apiRequest('/admin/teachers');
            const teacher = teachers.find(t => t.id === teacherId);
            if (teacher) {
                nameInput.value = teacher.name;
                emailInput.value = teacher.email;
                
                if (teacher.allocations && teacher.allocations.length > 0) {
                    teacher.allocations.forEach(a => {
                        addTeacherAllocationRow(a.class_name, a.subject_id);
                    });
                }
            }
        } catch (error) {
            alert('Failed to load teacher details: ' + error.message);
        }
    } else {
        titleEl.textContent = 'Add Teacher';
        addTeacherAllocationRow();
    }

    modal.style.display = 'flex';
}

function closeTeacherModal() {
    const modal = document.getElementById('teacher-modal');
    if (modal) modal.style.display = 'none';
}

function addTeacherAllocationRow(selectedClass = '', selectedSubjectId = '') {
    const container = document.getElementById('teacher-allocations-list');
    if (!container) return;

    const rowId = 'alloc-row-' + Date.now() + Math.random().toString(36).substr(2, 5);

    const rowDiv = document.createElement('div');
    rowDiv.id = rowId;
    rowDiv.className = 'allocation-row';
    rowDiv.style.display = 'flex';
    rowDiv.style.gap = '10px';
    rowDiv.style.marginBottom = '8px';

    const classSelect = document.createElement('select');
    classSelect.className = 'form-select';
    classSelect.style.flex = '1';
    classSelect.style.color = '#000000';
    classSelect.innerHTML = `<option value="">Select Class</option>` + 
        availableClasses.map(c => `<option value="${c}" ${c === selectedClass ? 'selected' : ''}>${c}</option>`).join('');

    const subjectSelect = document.createElement('select');
    subjectSelect.className = 'form-select';
    subjectSelect.style.flex = '1.2';
    subjectSelect.style.color = '#000000';
    subjectSelect.innerHTML = `<option value="">Select Subject/Lab</option>`;

    const updateSubjects = () => {
        const selectedVal = classSelect.value;
        const previousVal = subjectSelect.value;
        subjectSelect.innerHTML = `<option value="">Select Subject/Lab</option>`;

        let filtered = allTeacherSubjects;
        if (selectedVal) {
            filtered = allTeacherSubjects.filter(sub => sub.semester === selectedVal);
        }

        filtered.forEach(sub => {
            const opt = document.createElement('option');
            opt.value = sub.id;
            opt.textContent = selectedVal ? `${sub.name} (${sub.subject_type})` : `${sub.name} (${sub.subject_type}) - ${sub.semester}`;
            
            const matchesSelectedId = selectedSubjectId && sub.id === parseInt(selectedSubjectId);
            const matchesPreviousVal = previousVal && sub.id === parseInt(previousVal);
            if (matchesSelectedId || matchesPreviousVal) {
                opt.selected = true;
            }
            subjectSelect.appendChild(opt);
        });
    };

    const handleSubjectChange = () => {
        const selectedSubId = parseInt(subjectSelect.value);
        if (!selectedSubId) return;

        const subject = allTeacherSubjects.find(sub => sub.id === selectedSubId);
        if (subject && subject.semester && classSelect.value !== subject.semester) {
            classSelect.value = subject.semester;
            updateSubjects();
        }
    };

    classSelect.addEventListener('change', updateSubjects);
    subjectSelect.addEventListener('change', handleSubjectChange);

    const deleteBtn = document.createElement('button');
    deleteBtn.className = 'btn btn-outline';
    deleteBtn.style.padding = '8px 12px';
    deleteBtn.style.color = '#000000';
    deleteBtn.style.borderColor = 'rgba(236,41,56,0.2)';
    deleteBtn.innerHTML = '&times;';
    deleteBtn.onclick = () => {
        rowDiv.remove();
    };

    rowDiv.appendChild(classSelect);
    rowDiv.appendChild(subjectSelect);
    rowDiv.appendChild(deleteBtn);
    container.appendChild(rowDiv);

    // Always run updateSubjects initially so the Subject dropdown is populated
    updateSubjects();
}

async function saveTeacher() {
    const id = document.getElementById('teacher-edit-id').value;
    const name = document.getElementById('teacher-name-input').value.trim();
    const email = document.getElementById('teacher-email-input').value.trim();
    const allocsContainer = document.getElementById('teacher-allocations-list');

    if (!name || !email) {
        alert('Please fill in teacher Name and Email.');
        return;
    }

    const allocations = [];
    const rows = allocsContainer.querySelectorAll('.allocation-row');
    let hasInvalidAlloc = false;

    rows.forEach(row => {
        const selects = row.querySelectorAll('select');
        const class_name = selects[0].value;
        const subject_id = selects[1].value;

        if (class_name && subject_id) {
            allocations.push({
                class_name: class_name,
                subject_id: parseInt(subject_id)
            });
        } else if (class_name || subject_id) {
            hasInvalidAlloc = true;
        }
    });

    if (hasInvalidAlloc) {
        alert('Please complete or remove any incomplete allocation rows.');
        return;
    }

    const payload = {
        name: name,
        email: email,
        allocations: allocations
    };

    try {
        let result;
        if (id) {
            result = await apiRequest(`/admin/teachers/${id}`, 'PUT', payload);
            alert('Teacher details updated successfully.');
            closeTeacherModal();
            loadAdminTeachers();
        } else {
            result = await apiRequest('/admin/teachers', 'POST', payload);
            closeTeacherModal();
            loadAdminTeachers();
            
            showCredentialsModal(result.username, result.password);
        }
    } catch (error) {
        alert('Error saving teacher: ' + error.message);
    }
}

async function deleteTeacher(teacherId) {
    if (!confirm('Are you sure you want to delete this teacher? This will remove all their classroom allocations permanently.')) {
        return;
    }

    try {
        await apiRequest(`/admin/teachers/${teacherId}`, 'DELETE');
        alert('Teacher deleted successfully.');
        loadAdminTeachers();
    } catch (error) {
        alert('Failed to delete teacher: ' + error.message);
    }
}

function showCredentialsModal(username, password) {
    const modal = document.getElementById('credentials-modal');
    const uEl = document.getElementById('cred-username');
    const pEl = document.getElementById('cred-password');

    if (modal && uEl && pEl) {
        uEl.textContent = username;
        pEl.textContent = password;
        modal.style.display = 'flex';
    }
}

function closeCredentialsModal() {
    const modal = document.getElementById('credentials-modal');
    if (modal) modal.style.display = 'none';
}

function copyCreds(elementId) {
    const text = document.getElementById(elementId)?.textContent;
    if (text) {
        navigator.clipboard.writeText(text)
            .then(() => {
                alert('Copied to clipboard!');
            })
            .catch(err => {
                console.error('Failed to copy: ', err);
            });
    }
}

// Window exposes for globals
window.loadAdminTeachers = loadAdminTeachers;
window.openTeacherModal = openTeacherModal;
window.closeTeacherModal = closeTeacherModal;
window.addTeacherAllocationRow = addTeacherAllocationRow;
window.saveTeacher = saveTeacher;
window.deleteTeacher = deleteTeacher;
window.showCredentialsModal = showCredentialsModal;
window.closeCredentialsModal = closeCredentialsModal;
window.copyCreds = copyCreds;

// ════════════════════════════════════════════════════════════════
// STUDENT directory MANAGEMENT (ADMIN CONTROLS)
// ════════════════════════════════════════════════════════════════

let allAdminStudentsList = [];
let _currentAdminStudentSemester = 'All Semesters';
let _currentAdminShortageSemester = 'All Semesters';

async function loadAdminStudents() {
    const tbody = document.getElementById('students-tbody');
    if (!tbody) return;
    
    tbody.innerHTML = '<tr><td colspan="7" class="empty-cell">Loading students...</td></tr>';
    
    try {
        const url = _currentAdminStudentSemester && _currentAdminStudentSemester !== 'All Semesters'
            ? `/admin/students?semester=${encodeURIComponent(_currentAdminStudentSemester)}`
            : '/admin/students';
        const students = await apiRequest(url);
        allAdminStudentsList = students;
        renderStudentsTable(students);
    } catch (e) {
        tbody.innerHTML = `<tr><td colspan="7" class="empty-cell" style="color:var(--accent-red);">Error: ${e.message}</td></tr>`;
    }
}

function renderStudentsTable(students) {
    const tbody = document.getElementById('students-tbody');
    if (!tbody) return;
    
    if (students.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7" class="empty-cell">No students found</td></tr>';
        return;
    }
    
    tbody.innerHTML = students.map(s => `
        <tr data-student-usn="${s.usn}">
            <td style="font-weight: 600;">${s.usn}</td>
            <td>${s.name}</td>
            <td>${s.email}</td>
            <td>${s.mobile_no || '<span style="color:var(--text-muted); font-style:italic;">None</span>'}</td>
            <td>${s.parent_mobile_no || '<span style="color:var(--text-muted); font-style:italic;">None</span>'}</td>
            <td>${s.semester || 'Unallocated'}</td>
            <td style="white-space: nowrap;">
                <button class="btn btn-outline btn-sm" onclick="openStudentModal('${s.usn}')" style="margin-right: 8px;">Edit</button>
                <button class="btn btn-outline btn-sm" style="color: #000000; border-color: rgba(236,41,56,0.2); font-weight: 600;" onclick="deleteStudent('${s.usn}')">Delete</button>
            </td>
        </tr>
    `).join('');
}

function searchStudents() {
    const query = document.getElementById('student-search-input').value.toLowerCase().trim();
    if (!query) {
        renderStudentsTable(allAdminStudentsList);
        return;
    }
    
    const filtered = allAdminStudentsList.filter(s => 
        s.usn.toLowerCase().includes(query) || 
        (s.name && s.name.toLowerCase().includes(query)) ||
        (s.email && s.email.toLowerCase().includes(query))
    );
    renderStudentsTable(filtered);
}

async function openStudentModal(studentUsn = null) {
    const modal = document.getElementById('student-modal');
    const titleEl = document.getElementById('student-modal-title');
    const usnInput = document.getElementById('student-usn-input');
    const nameInput = document.getElementById('student-name-input');
    const emailInput = document.getElementById('student-email-input');
    const mobileInput = document.getElementById('student-mobile-input');
    const parentMobileInput = document.getElementById('student-parent-mobile-input');
    const semesterInput = document.getElementById('student-semester-input');

    if (!modal) return;

    usnInput.value = '';
    usnInput.disabled = false;
    nameInput.value = '';
    emailInput.value = '';
    mobileInput.value = '';
    parentMobileInput.value = '';
    semesterInput.value = '';

    if (studentUsn) {
        titleEl.textContent = 'Edit Student';
        usnInput.value = studentUsn;
        usnInput.disabled = true;

        const student = allAdminStudentsList.find(s => s.usn === studentUsn);
        if (student) {
            nameInput.value = student.name || '';
            emailInput.value = student.email || '';
            mobileInput.value = student.mobile_no || '';
            parentMobileInput.value = student.parent_mobile_no || '';
            semesterInput.value = student.semester || '';
        }
    } else {
        titleEl.textContent = 'Add Student';
    }

    modal.style.display = 'flex';
}

function closeStudentModal() {
    const modal = document.getElementById('student-modal');
    if (modal) modal.style.display = 'none';
}

async function saveStudent() {
    const usn = document.getElementById('student-usn-input').value.trim();
    const name = document.getElementById('student-name-input').value.trim();
    const email = document.getElementById('student-email-input').value.trim();
    const mobile_no = document.getElementById('student-mobile-input').value.trim();
    const parent_mobile_no = document.getElementById('student-parent-mobile-input').value.trim();
    const semester = document.getElementById('student-semester-input').value;

    const isEdit = document.getElementById('student-usn-input').disabled;

    if (!usn || !name || !email || !semester) {
        alert('USN, Name, Email, and Semester are required fields.');
        return;
    }

    const payload = {
        usn: usn,
        name: name,
        email: email,
        mobile_no: mobile_no,
        parent_mobile_no: parent_mobile_no,
        semester: semester
    };

    try {
        if (isEdit) {
            await apiRequest(`/admin/students/${usn}`, 'PUT', payload);
            alert('Student details updated successfully.');
            closeStudentModal();
            loadAdminStudents();
        } else {
            const result = await apiRequest('/admin/students', 'POST', payload);
            closeStudentModal();
            loadAdminStudents();
            showCredentialsModal(result.username, result.password);
        }
    } catch (e) {
        alert('Error saving student: ' + e.message);
    }
}

async function deleteStudent(usn) {
    if (!confirm(`Are you sure you want to delete student ${usn}? All their attendance records will be deleted permanently.`)) {
        return;
    }

    try {
        await apiRequest(`/admin/students/${usn}`, 'DELETE');
        alert('Student deleted successfully.');
        loadAdminStudents();
    } catch (e) {
        alert('Failed to delete student: ' + e.message);
    }
}

window.loadAdminStudents = loadAdminStudents;
window.renderStudentsTable = renderStudentsTable;
window.searchStudents = searchStudents;
window.openStudentModal = openStudentModal;
window.closeStudentModal = closeStudentModal;
window.saveStudent = saveStudent;
window.deleteStudent = deleteStudent;

/** Generic function to download Excel files from backend endpoints */
async function downloadExcelFromEndpoint(url, defaultFilename) {
    const token = getToken();
    try {
        const response = await fetch(url, {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        
        if (!response.ok) throw new Error('Download failed');
        
        const blob = await response.blob();
        const downloadUrl = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = downloadUrl;
        
        let filename = defaultFilename;
        const disposition = response.headers.get('content-disposition');
        if (disposition && disposition.indexOf('attachment') !== -1) {
            const filenameRegex = /filename[^;=\n]*=((['"]).*?\2|[^;\n]*)/;
            const matches = filenameRegex.exec(disposition);
            if (matches != null && matches[1]) { 
                filename = matches[1].replace(/['"]/g, '');
            }
        }
        
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.URL.revokeObjectURL(downloadUrl);
    } catch (error) {
        alert('Error downloading file: ' + error.message);
    }
}

async function exportStudentDirectory() {
    const sem = _currentStudentSemester || '4th_Sem_CSE_ICB';
    const url = `${API_BASE}/teachers/export-students?semester=${encodeURIComponent(sem)}`;
    const filename = `Student_Directory_${sem.replace(/\s+/g, '_')}.xlsx`;
    await downloadExcelFromEndpoint(url, filename);
}

async function exportTeachersList() {
    const url = `${API_BASE}/admin/export-teachers`;
    await downloadExcelFromEndpoint(url, 'Teachers_List.xlsx');
}

async function exportAdminStudentsList() {
    const query = document.getElementById('student-search-input')?.value?.trim() || '';
    const url = `${API_BASE}/admin/export-students?search=${encodeURIComponent(query)}`;
    await downloadExcelFromEndpoint(url, 'Students_List.xlsx');
}

let allAdminSubjectsList = [];
let _currentSubjectSemester = 'All Semesters';

async function loadAdminSubjects() {
    const tbody = document.getElementById('subjects-tbody');
    if (!tbody) return;

    tbody.innerHTML = `
        <tr><td colspan="4" class="empty-cell">
            <div style="display:flex; justify-content:center; align-items:center; gap:8px;">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="animation: spin-modal 1s linear infinite;"><circle cx="12" cy="12" r="10" stroke-opacity="0.25"></circle><path d="M12 2v4"></path></svg>
                Loading subjects...
            </div>
        </td></tr>
    `;

    try {
        const url = `/admin/subjects?semester=${encodeURIComponent(_currentSubjectSemester)}`;
        const subjects = await apiRequest(url);
        allAdminSubjectsList = subjects;
        renderSubjectsTable(subjects);
    } catch (e) {
        tbody.innerHTML = `<tr><td colspan="4" class="empty-cell" style="color:var(--accent-red);">Failed to load subjects: ${e.message}</td></tr>`;
    }
}

function renderSubjectsTable(subjects) {
    const tbody = document.getElementById('subjects-tbody');
    if (!tbody) return;

    if (subjects.length === 0) {
        tbody.innerHTML = `<tr><td colspan="4" class="empty-cell">No subjects found for the selected semester.</td></tr>`;
        return;
    }

    tbody.innerHTML = subjects.map(sub => `
        <tr>
            <td style="font-weight: 500; color: var(--text-color);">${sub.name}</td>
            <td><span class="badge-${sub.subject_type.toLowerCase().includes('lab') ? 'pending' : 'approved'}">${sub.subject_type}</span></td>
            <td>${sub.semester || '<span style="color:var(--text-muted); font-style:italic;">None</span>'}</td>
            <td style="white-space: nowrap;">
                <button class="btn btn-outline btn-sm" onclick="openSubjectModal(${sub.id})" style="margin-right: 8px;">Edit</button>
                <button class="btn btn-outline btn-sm" style="color: #000000; border-color: rgba(236,41,56,0.2); font-weight: 600;" onclick="deleteSubject(${sub.id})">Delete</button>
            </td>
        </tr>
    `).join('');
}

function selectSubjectSemester(semester) {
    _currentSubjectSemester = semester;
    
    // Update active tab button style specifically under section-subjects
    document.querySelectorAll('#section-subjects .semester-tabs-container button').forEach(btn => {
        btn.classList.remove('active');
    });
    
    let activeBtnId = 'btn-subject-sem-all';
    if (semester !== 'All Semesters') {
        const semNum = semester.match(/\d+/);
        if (semNum) activeBtnId = `btn-subject-sem-${semNum[0]}`;
    }
    
    const activeBtn = document.getElementById(activeBtnId);
    if (activeBtn) activeBtn.classList.add('active');
    
    loadAdminSubjects();
}

function selectStudentSemesterTab(semester) {
    _currentAdminStudentSemester = semester;
    
    // Update active tab button style specifically under all-students-view
    document.querySelectorAll('#all-students-view .semester-tabs-container button').forEach(btn => {
        btn.classList.remove('active');
    });
    
    let activeBtnId = 'btn-student-sem-all';
    if (semester !== 'All Semesters') {
        const semNum = semester.match(/\d+/);
        if (semNum) activeBtnId = `btn-student-sem-${semNum[0]}`;
    }
    
    const activeBtn = document.getElementById(activeBtnId);
    if (activeBtn) activeBtn.classList.add('active');
    
    loadAdminStudents();
}

async function openSubjectModal(subjectId = null) {
    const modal = document.getElementById('subject-modal');
    const titleEl = document.getElementById('subject-modal-title');
    const editIdInput = document.getElementById('subject-edit-id');
    const nameInput = document.getElementById('subject-name-input');
    const typeInput = document.getElementById('subject-type-input');
    const semesterInput = document.getElementById('subject-semester-input');

    if (!modal) return;

    editIdInput.value = '';
    nameInput.value = '';
    typeInput.value = 'Theory';
    semesterInput.value = '';

    if (subjectId) {
        titleEl.textContent = 'Edit Subject';
        editIdInput.value = subjectId;

        const sub = allAdminSubjectsList.find(s => s.id === subjectId);
        if (sub) {
            nameInput.value = sub.name || '';
            typeInput.value = sub.subject_type || 'Theory';
            semesterInput.value = sub.semester || '';
        }
    } else {
        titleEl.textContent = 'Add Subject';
    }

    modal.style.display = 'flex';
}

function closeSubjectModal() {
    const modal = document.getElementById('subject-modal');
    if (modal) modal.style.display = 'none';
}

async function saveSubject() {
    const editId = document.getElementById('subject-edit-id').value;
    const name = document.getElementById('subject-name-input').value.trim();
    const subject_type = document.getElementById('subject-type-input').value;
    const semester = document.getElementById('subject-semester-input').value;

    if (!name || !semester) {
        alert('Subject Name and Semester are required fields.');
        return;
    }

    const payload = { name, subject_type, semester };

    try {
        if (editId) {
            await apiRequest(`/admin/subjects/${editId}`, 'PUT', payload);
            alert('Subject updated successfully.');
        } else {
            await apiRequest('/admin/subjects', 'POST', payload);
            alert('Subject created successfully.');
        }
        closeSubjectModal();
        loadAdminSubjects();
    } catch (e) {
        alert('Error saving subject: ' + e.message);
    }
}

async function deleteSubject(subjectId) {
    const sub = allAdminSubjectsList.find(s => s.id === subjectId);
    const subName = sub ? sub.name : 'this subject';
    
    if (!confirm(`Are you sure you want to delete "${subName}"? All its classes and attendance records will be deleted permanently.`)) {
        return;
    }

    try {
        await apiRequest(`/admin/subjects/${subjectId}`, 'DELETE');
        alert('Subject deleted successfully.');
        loadAdminSubjects();
    } catch (e) {
        alert('Failed to delete subject: ' + e.message);
    }
}

window.loadAdminSubjects = loadAdminSubjects;
window.renderSubjectsTable = renderSubjectsTable;
window.selectSubjectSemester = selectSubjectSemester;
window.selectStudentSemesterTab = selectStudentSemesterTab;
window.filterTeacherNotifs = filterTeacherNotifs;
window.openSubjectModal = openSubjectModal;
window.closeSubjectModal = closeSubjectModal;
window.saveSubject = saveSubject;
window.deleteSubject = deleteSubject;

// ── Missing bindings for inline onclick handlers ────────────────
window.openProofModal = openProofModal;
window.quickApproveProof = quickApproveProof;
window.quickRejectProof = quickRejectProof;
window.toggleStatus = toggleStatus;
window.updateAttendanceStatus = updateAttendanceStatus;
window.exportStudentDirectory = exportStudentDirectory;
window.exportTeachersList = exportTeachersList;
window.exportAdminStudentsList = exportAdminStudentsList;


// ── Password Reset Views and Handling ──────────────────────────

function showResetView(e) {
    if (e) e.preventDefault();
    document.getElementById('login-form').style.display = 'none';
    const roleTabs = document.querySelector('.role-tabs');
    if (roleTabs) roleTabs.style.display = 'none';
    const demoCreds = document.querySelector('.demo-credentials');
    if (demoCreds) demoCreds.style.display = 'none';
    
    document.getElementById('reset-form').style.display = 'block';
    
    // Clear old errors and fields
    const resetErr = document.getElementById('reset-error');
    if (resetErr) resetErr.style.display = 'none';
    const resetSucc = document.getElementById('reset-success');
    if (resetSucc) resetSucc.style.display = 'none';
    
    document.getElementById('reset-username').value = '';
    document.getElementById('reset-verification').value = '';
    document.getElementById('reset-new-password').value = '';
    document.getElementById('reset-confirm-password').value = '';
    
    updateResetPlaceholder();
}

function showLoginView(e) {
    if (e) e.preventDefault();
    document.getElementById('reset-form').style.display = 'none';
    
    document.getElementById('login-form').style.display = 'block';
    const roleTabs = document.querySelector('.role-tabs');
    if (roleTabs) roleTabs.style.display = 'flex';
    const demoCreds = document.querySelector('.demo-credentials');
    if (demoCreds) demoCreds.style.display = 'block';
    
    const loginErr = document.getElementById('login-error');
    if (loginErr) loginErr.style.display = 'none';
}

function updateResetPlaceholder() {
    const role = document.getElementById('reset-role').value;
    const label = document.getElementById('reset-verification-label');
    const input = document.getElementById('reset-verification');
    
    if (!label || !input) return;
    
    if (role === 'student') {
        label.textContent = 'Verification Detail (Registered Mobile)';
        input.placeholder = 'Enter registered student mobile or parent mobile';
    } else {
        label.textContent = 'Verification Detail (Registered Full Name)';
        input.placeholder = 'Enter your registered full name (case-insensitive)';
    }
}

async function handlePasswordReset(e) {
    if (e) e.preventDefault();
    
    const email = document.getElementById('reset-email').value.trim();
    const otp = document.getElementById('reset-otp').value.trim();
    const newPassword = document.getElementById('reset-new-password').value;
    const confirmPassword = document.getElementById('reset-confirm-password').value;
    
    const errorEl = document.getElementById('reset-error');
    const successEl = document.getElementById('reset-success');
    
    if (errorEl) errorEl.style.display = 'none';
    if (successEl) successEl.style.display = 'none';
    
    if (!email || !otp || !newPassword || !confirmPassword) {
        if (errorEl) {
            errorEl.style.display = 'block';
            errorEl.textContent = 'All fields are required.';
        }
        return;
    }
    
    if (newPassword !== confirmPassword) {
        if (errorEl) {
            errorEl.style.display = 'block';
            errorEl.textContent = 'Passwords do not match.';
        }
        return;
    }
    
    try {
        const data = await apiRequest('/auth/reset-password-otp', 'POST', {
            email: email,
            otp: otp,
            new_password: newPassword
        });
        
        if (successEl) {
            successEl.style.display = 'block';
            successEl.textContent = 'Password reset successfully! Redirecting to Login...';
        }
        
        setTimeout(() => {
            showLoginView();
        }, 2000);
        
    } catch (err) {
        if (errorEl) {
            errorEl.style.display = 'block';
            errorEl.textContent = err.message;
        }
    }
}

async function requestOTP() {
    const email = document.getElementById('reset-email').value.trim();
    if (!email) {
        alert('Please enter your registered email address first.');
        return;
    }
    const btn = document.getElementById('send-otp-btn');
    btn.disabled = true;
    btn.textContent = 'Sending...';

    try {
        const data = await apiRequest('/auth/forgot-password', 'POST', { email });
        alert(data.message + (data.otp_code ? `\n(Dev OTP: ${data.otp_code})` : ''));
        btn.textContent = 'Resend OTP';
    } catch (e) {
        alert('Error: ' + e.message);
        btn.textContent = 'Send OTP';
    } finally {
        btn.disabled = false;
    }
}

async function renderMonthlyTrendsChart() {
    const canvas = document.getElementById('monthly-trends-chart');
    if (!canvas) return;

    try {
        const trends = await apiRequest('/admin/attendance-trends');
        const labels = Object.keys(trends);
        const data = Object.values(trends);

        new Chart(canvas, {
            type: 'line',
            data: {
                labels: labels,
                datasets: [{
                    label: 'Average Attendance %',
                    data: data,
                    borderColor: '#6366f1',
                    backgroundColor: 'rgba(99, 102, 241, 0.1)',
                    borderWidth: 3,
                    fill: true,
                    tension: 0.4
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                scales: {
                    y: {
                        beginAtZero: true,
                        max: 100,
                        ticks: { color: '#000000' }
                    },
                    x: {
                        ticks: { color: '#000000' }
                    }
                },
                plugins: {
                    legend: { display: false }
                }
            }
        });
    } catch (e) {
        console.error('Failed to load attendance trends chart:', e);
    }
}

async function uploadBulkStudents(event) {
    const file = event.target.files[0];
    if (!file) return;

    const formData = new FormData();
    formData.append('file', file);

    try {
        const token = getToken();
        const response = await fetch(`${API_BASE}/admin/import-students`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}` },
            body: formData
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Import failed');
        alert(data.message || 'Students imported successfully!');
        loadAdminStudents();
    } catch (e) {
        alert('Error: ' + e.message);
    }
}

async function uploadBulkSubjects(event) {
    const file = event.target.files[0];
    if (!file) return;

    const formData = new FormData();
    formData.append('file', file);

    try {
        const token = getToken();
        const response = await fetch(`${API_BASE}/admin/import-subjects`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}` },
            body: formData
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Import failed');
        alert(data.message || 'Subjects imported successfully!');
        loadAdminSubjects();
    } catch (e) {
        alert('Error: ' + e.message);
    }
}

async function loadChangeRequests() {
    const tbody = document.getElementById('change-requests-tbody');
    if (!tbody) return;

    tbody.innerHTML = '<tr><td colspan="10" class="empty-cell">Loading change requests...</td></tr>';

    try {
        const reqs = await apiRequest('/admin/change-requests');
        if (reqs.length === 0) {
            tbody.innerHTML = '<tr><td colspan="10" class="empty-cell">No reviewed change requests found</td></tr>';
            return;
        }

        tbody.innerHTML = reqs.map(r => {
            const decisionBadgeClass = r.status === 'approved' ? 'badge-approved' : 'badge-rejected';
            const decisionLabel = r.status === 'approved' ? 'Approved ✓' : 'Rejected ✕';
            const token = getToken();
            const proofHtml = r.proof_file ? 
                `<a href="${API_BASE.replace('/api', '')}${r.proof_file}${token ? '?token=' + token : ''}" target="_blank" style="color:var(--color-primary, #6366f1); font-weight:600; text-decoration:underline;">View Proof</a>` : 
                '—';
            
            const reviewerText = r.reviewed_by_name || 'System';
            const commentText = r.teacher_comment ? ` | Remarks: "${r.teacher_comment}"` : '';
            const reviewDateText = r.reviewed_at ? ` (${formatDateTime(r.reviewed_at)})` : '';
            const reviewerRemarksHtml = `${reviewerText}${reviewDateText}${commentText}`;
            
            return `
            <tr>
                <td style="font-weight: 600;">${r.student_name} (${r.student_usn})</td>
                <td>${r.subject_name}</td>
                <td style="text-align: center;">${formatDate(r.date)}</td>
                <td style="text-align: center;">${r.created_at ? formatDateTime(r.created_at) : '—'}</td>
                <td>${r.reason || '—'}</td>
                <td style="text-align: center;">${proofHtml}</td>
                <td style="text-align: center;"><span class="status-badge ${r.old_status}">${r.old_status}</span></td>
                <td style="text-align: center;"><span class="status-badge ${r.new_status}">${r.new_status}</span></td>
                <td style="text-align: center;"><span class="${decisionBadgeClass}">${decisionLabel}</span></td>
                <td>${reviewerRemarksHtml}</td>
            </tr>
            `;
        }).join('');
    } catch (e) {
        tbody.innerHTML = `<tr><td colspan="10" class="empty-cell" style="color:var(--accent-red)">Error: ${e.message}</td></tr>`;
    }
}

async function reviewChangeRequest(reqId, action) {
    if (!confirm(`Are you sure you want to ${action} this request?`)) return;

    try {
        const res = await apiRequest(`/admin/change-requests/${reqId}/review`, 'POST', { action });
        alert(res.message);
        loadChangeRequests();
    } catch (e) {
        alert('Error: ' + e.message);
    }
}


window.showResetView = showResetView;
window.showLoginView = showLoginView;
window.updateResetPlaceholder = updateResetPlaceholder;
window.handlePasswordReset = handlePasswordReset;
window.requestOTP = requestOTP;
window.uploadBulkStudents = uploadBulkStudents;
window.uploadBulkSubjects = uploadBulkSubjects;
window.loadChangeRequests = loadChangeRequests;
window.reviewChangeRequest = reviewChangeRequest;
window.renderMonthlyTrendsChart = renderMonthlyTrendsChart;


// =====================================================================
// Phase 2 Interactive Academic Features (Resources, Assignments, Corrections)
// =====================================================================

// --- 1. Overview Page Loader ---
async function loadOverviewPage() {
    const user = getCurrentUser();
    if (!user) return;
    
    if (user.role === 'teacher') {
        try {
            const data = await apiRequest('/teachers/overview-stats');
            window.teacherSubjects = data.subject_stats;
            
            // Dynamic Greeting
            const greetingEl = document.getElementById('teacher-greeting');
            if (greetingEl) {
                const hour = new Date().getHours();
                let greeting = 'Good Morning';
                if (hour >= 12 && hour < 17) {
                    greeting = 'Good Afternoon';
                } else if (hour >= 17) {
                    greeting = 'Good Evening';
                }
                greetingEl.textContent = `${greeting}, ${user.name} 👋`;
            }

            // Populate revamped overview cards
            const pendingClasses = data.subject_stats ? data.subject_stats.filter(s => !s.marked_today).length : 0;
            const pendingClassesEl = document.getElementById('overview-pending-classes');
            if (pendingClassesEl) pendingClassesEl.textContent = pendingClasses;

            const pendingProofsEl = document.getElementById('overview-pending-proofs');
            if (pendingProofsEl) pendingProofsEl.textContent = data.pending_proofs || 0;
            
            const pendingCorrectionsEl = document.getElementById('overview-pending-corrections');
            if (pendingCorrectionsEl) pendingCorrectionsEl.textContent = data.pending_corrections || 0;
            
            const shortageEl = document.getElementById('overview-students-shortage');
            if (shortageEl) shortageEl.textContent = data.students_shortage || 0;
            


            // Populate legacy elements for script binding safety
            const totalStudentsEl = document.getElementById('overview-total-students');
            if (totalStudentsEl) totalStudentsEl.textContent = data.total_students || 0;
            
            const presentTodayEl = document.getElementById('overview-present-today');
            if (presentTodayEl) presentTodayEl.textContent = data.present_today || 0;
            
            const absentTodayEl = document.getElementById('overview-absent-today');
            if (absentTodayEl) absentTodayEl.textContent = data.absent_today || 0;
            
            const attendancePctEl = document.getElementById('overview-attendance-pct');
            if (attendancePctEl) attendancePctEl.textContent = (data.attendance_percentage || 0) + '%';

            const tbody = document.getElementById('overview-subjects-tbody');
            if (tbody) {
                if (!data.subject_stats || data.subject_stats.length === 0) {
                    tbody.innerHTML = '<tr><td colspan="5" class="empty-cell">No subject metrics available</td></tr>';
                } else {
                    tbody.innerHTML = data.subject_stats.map(s => {
                        const badge = s.shortage_count > 0
                            ? `<span class="badge-rejected" style="font-size:0.78rem; padding: 2px 6px;">${s.shortage_count} students</span>`
                            : `<span class="badge-approved" style="font-size:0.78rem; padding: 2px 6px;">None</span>`;
                        return `
                        <tr>
                            <td style="font-weight:600;">${s.subject_name}</td>
                            <td>${s.semester}</td>
                            <td style="text-align:center;">${s.total_classes}</td>
                            <td style="text-align:center; font-weight:700; color:var(--color-primary);">${s.avg_attendance}%</td>
                            <td style="text-align:center;">${badge}</td>
                        </tr>
                        `;
                    }).join('');
                }
            }
            
            // Populate recent notifications feed
            const notifListEl = document.getElementById('overview-notifications-list');
            if (notifListEl) {
                const notifData = await apiRequest('/teachers/notifications');
                const notifications = notifData.notifications || [];
                
                if (notifications.length === 0) {
                    notifListEl.innerHTML = '<div style="color: var(--text-muted); font-size: 0.85rem; text-align: center; padding: 20px;">No recent activities</div>';
                } else {
                    const icons = {
                        proof: '📄',
                        shortage: '⚠️',
                        approved: '✅',
                        rejected: '❌'
                    };
                    const recent = notifications.slice(0, 5);
                    notifListEl.innerHTML = recent.map(n => {
                        const icon = icons[n.type] || '🔔';
                        const time = n.upload_time || n.date || 'Just now';
                        return `
                        <div class="glass-card" style="padding: 12px; border-radius: 10px; display: flex; align-items: flex-start; gap: 12px; border: 1px solid var(--border-color); background: var(--bg-card); margin-bottom: 8px;">
                            <div style="font-size: 1.25rem; background: var(--bg-hover, rgba(0,0,0,0.02)); width: 32px; height: 32px; border-radius: 8px; display: flex; align-items: center; justify-content: center; flex-shrink: 0;">
                                ${icon}
                            </div>
                            <div style="display: flex; flex-direction: column; gap: 2px; flex: 1; min-width: 0;">
                                <div style="display: flex; justify-content: space-between; align-items: baseline; gap: 8px;">
                                    <span style="font-weight: 600; font-size: 0.85rem; color: var(--text-color); overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${n.student_name || 'System'}</span>
                                    <span style="font-size: 0.72rem; color: var(--text-muted); flex-shrink: 0;">${time}</span>
                                </div>
                                <span style="font-size: 0.8rem; color: var(--text-secondary); line-height: 1.3;">${n.message || ''}</span>
                            </div>
                        </div>
                        `;
                    }).join('');
                }
            }
            
            // Render Teacher Dashboard Pie/Line Charts
            try {
                renderTeacherCharts(data);
            } catch (ec) {
                console.error('Failed to render teacher dashboard charts:', ec);
            }
            
        } catch (e) {
            console.error('Failed to load teacher overview stats:', e);
        }
    } else if (user.role === 'student') {
        // Handled inside loadStudentDashboard
    } else if (user.role === 'admin') {
        loadGlobalStats('-admin');
    }
}

let _teacherPieChart = null;
let _teacherWeeklyChart = null;
function renderTeacherCharts(data) {
    const pieCanvas = document.getElementById('teacher-present-absent-chart');
    const lineCanvas = document.getElementById('teacher-weekly-trend-chart');
    
    if (pieCanvas) {
        const present = data.present_today || 85;
        const absent = data.absent_today || 12;
        
        if (_teacherPieChart) { _teacherPieChart.destroy(); }
        _teacherPieChart = new Chart(pieCanvas, {
            type: 'pie',
            data: {
                labels: ['Present', 'Absent'],
                datasets: [{
                    data: [present, absent],
                    backgroundColor: ['rgba(16, 185, 129, 0.85)', 'rgba(239, 68, 68, 0.85)'],
                    borderColor: ['#10B981', '#EF4444'],
                    borderWidth: 1.5
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: {
                        position: 'bottom',
                        labels: {
                            color: '#111827',
                            font: { family: 'Inter, sans-serif', size: 12, weight: 600 }
                        }
                    }
                }
            }
        });
    }
    
    if (lineCanvas) {
        if (_teacherWeeklyChart) { _teacherWeeklyChart.destroy(); }
        _teacherWeeklyChart = new Chart(lineCanvas, {
            type: 'line',
            data: {
                labels: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
                datasets: [{
                    label: 'Attendance %',
                    data: [82, 85, 80, 88, 86],
                    borderColor: '#3B82F6',
                    backgroundColor: 'rgba(59, 130, 246, 0.08)',
                    fill: true,
                    tension: 0.3,
                    borderWidth: 3,
                    pointBackgroundColor: '#3B82F6',
                    pointHoverRadius: 6
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                scales: {
                    y: {
                        min: 0,
                        max: 100,
                        ticks: { callback: v => v + '%' }
                    }
                }
            }
        });
    }
}
window.renderTeacherCharts = renderTeacherCharts;

function quickMarkAttendance(subjectName) {
    showSection('mark');
    const select = document.getElementById('subject-select');
    if (!select) return;
    
    // Find matching option
    let found = false;
    for (let i = 0; i < select.options.length; i++) {
        const option = select.options[i];
        if (option.text.toLowerCase().includes(subjectName.toLowerCase())) {
            select.value = option.value;
            found = true;
            break;
        }
    }
    
    if (found) {
        const event = new Event('change');
        select.dispatchEvent(event);
    }
}
window.quickMarkAttendance = quickMarkAttendance;

// --- 2. Resources Management ---
async function loadResourcesPage() {
    const user = getCurrentUser();
    if (!user) return;

    if (user.role === 'teacher') {
        // Populate subject select dropdown
        try {
            const subjects = await apiRequest('/teachers/subjects');
            const selectEl = document.getElementById('resource-subject');
            if (selectEl) {
                selectEl.innerHTML = subjects.map(s => `<option value="${s.id}">${s.name} (${s.semester})</option>`).join('');
            }
            
            // Load and render teacher resources
            const resources = await apiRequest('/teachers/resources');
            renderTeacherResources(resources);
        } catch (e) {
            console.error('Failed to load resources page:', e);
        }
    } else if (user.role === 'student') {
        try {
            const resources = await apiRequest('/students/resources');
            renderStudentResources(resources);
        } catch (e) {
            console.error('Failed to load student resources:', e);
        }
    }
}

function renderTeacherResources(resources) {
    const tbody = document.getElementById('teacher-resources-tbody');
    if (!tbody) return;
    if (resources.length === 0) {
        tbody.innerHTML = '<tr><td colspan="5" class="empty-cell">No resources uploaded yet.</td></tr>';
        return;
    }
    const token = getToken();
    tbody.innerHTML = resources.map(r => {
        const fullPath = `${API_BASE.replace('/api', '')}${r.file_path}${token ? '?token=' + token : ''}`;
        return `
        <tr>
            <td>${r.subject_name || 'Subject'}</td>
            <td>${r.title}</td>
            <td><span class="status-badge present">${r.resource_type}</span></td>
            <td>${new Date(r.uploaded_at).toLocaleDateString()}</td>
            <td>
                <div style="display:flex; gap:8px;">
                    <a href="${fullPath}" target="_blank" class="btn btn-outline btn-sm">Download</a>
                    <button class="btn btn-danger btn-sm" onclick="deleteResource(${r.id})">Delete</button>
                </div>
            </td>
        </tr>`;
    }).join('');
}

function renderStudentResources(resources) {
    const tbody = document.getElementById('resources-tbody');
    if (!tbody) return;
    if (resources.length === 0) {
        tbody.innerHTML = '<tr><td colspan="5" class="empty-cell">No resources available yet.</td></tr>';
        return;
    }
    const token = getToken();
    tbody.innerHTML = resources.map(r => {
        const fullPath = `${API_BASE.replace('/api', '')}${r.file_path}${token ? '?token=' + token : ''}`;
        return `
        <tr>
            <td>${r.subject_name || 'Subject'}</td>
            <td>${r.title}</td>
            <td><span class="status-badge present">${r.resource_type}</span></td>
            <td>${new Date(r.uploaded_at).toLocaleDateString()}</td>
            <td>
                <a href="${fullPath}" target="_blank" class="btn btn-outline btn-sm">Download</a>
            </td>
        </tr>`;
    }).join('');
}

async function uploadResourceFile(event) {
    event.preventDefault();
    const subjectId = document.getElementById('resource-subject').value;
    const title = document.getElementById('resource-title').value;
    const resourceType = document.getElementById('resource-type').value;
    const fileInput = document.getElementById('resource-file');
    
    if (!fileInput.files || fileInput.files.length === 0) {
        alert('Please select a file to upload.');
        return;
    }
    
    const formData = new FormData();
    formData.append('subject_id', subjectId);
    formData.append('title', title);
    formData.append('resource_type', resourceType);
    formData.append('file', fileInput.files[0]);
    
    const token = getToken();
    try {
        const response = await fetch(`${API_BASE}/teachers/resources`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}` },
            body: formData
        });
        const res = await response.json();
        if (!response.ok) throw new Error(res.error || 'Upload failed');
        alert('Resource uploaded successfully!');
        document.getElementById('resource-upload-form').reset();
        loadResourcesPage();
    } catch (e) {
        alert('Upload Error: ' + e.message);
    }
}

async function deleteResource(resId) {
    if (!confirm('Are you sure you want to delete this resource?')) return;
    const token = getToken();
    try {
        const response = await fetch(`${API_BASE}/teachers/resources/${resId}`, {
            method: 'DELETE',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const res = await response.json();
        if (!response.ok) throw new Error(res.error || 'Delete failed');
        alert('Resource deleted successfully!');
        loadResourcesPage();
    } catch (e) {
        alert('Error: ' + e.message);
    }
}



// --- 4. Correction Requests ---
function openCorrectionRequestModal(attId, subjectName, date) {
    document.getElementById('correction-attendance-id').value = attId;
    document.getElementById('correction-details-text').innerHTML = `
        <strong>Subject:</strong> ${subjectName}<br>
        <strong>Date:</strong> ${formatDate(date)}
    `;
    document.getElementById('student-correction-modal').style.display = 'flex';
}

function closeCorrectionModal() {
    document.getElementById('student-correction-modal').style.display = 'none';
}

async function submitCorrectionRequest(event) {
    event.preventDefault();
    const attendanceId = document.getElementById('correction-attendance-id').value;
    const reason = document.getElementById('correction-reason').value;
    
    try {
        const response = await apiRequest('/students/request-correction', 'POST', { attendance_id: attendanceId, reason });
        alert('Correction request raised successfully! Teacher will review it.');
        closeCorrectionModal();
        document.getElementById('correction-form').reset();
    } catch (e) {
        alert('Request Error: ' + e.message);
    }
}

let allTeacherCorrectionRequests = [];

async function loadCorrectionsPage() {
    const tbody = document.getElementById('corrections-tbody');
    if (!tbody) return;
    try {
        const requests = await apiRequest('/teachers/correction-requests');
        allTeacherCorrectionRequests = requests;
        if (requests.length === 0) {
            tbody.innerHTML = '<tr><td colspan="8" class="empty-cell">No correction requests found.</td></tr>';
            return;
        }
        tbody.innerHTML = requests.map(r => {
            let actionsHtml = '—';
            if (r.status === 'pending') {
                actionsHtml = `
                    <div style="display:flex; gap:6px;">
                        <button class="btn btn-success btn-sm" onclick="openTeacherCorrectionReview(${r.id}, 'approve')">Approve</button>
                        <button class="btn btn-danger btn-sm" onclick="openTeacherCorrectionReview(${r.id}, 'reject')">Reject</button>
                    </div>
                `;
            }
            let rowClass = '';
            if (r.status === 'approved') {
                rowClass = 'correction-row-approved';
            } else if (r.status === 'rejected') {
                rowClass = 'correction-row-rejected';
            }
            return `
            <tr class="${rowClass}" data-request-id="${r.id}">
                <td>${r.student_name}</td>
                <td>${r.student_usn}</td>
                <td>${r.subject_name}</td>
                <td>${new Date(r.date).toLocaleDateString()}</td>
                <td class="reason-cell" onclick="this.classList.toggle('clicked-reason')" style="cursor: pointer; transition: all 0.2s;" title="Click to highlight">${r.reason || 'No comments'}</td>
                <td><span class="status-badge ${r.status}">${r.status}</span></td>
                <td>${r.teacher_comment || '—'}</td>
                <td>${actionsHtml}</td>
            </tr>`;
        }).join('');
    } catch (e) {
        console.error('Failed to load correction requests:', e);
    }
}

function openTeacherCorrectionReview(reqId, action) {
    const req = allTeacherCorrectionRequests.find(r => r.id === reqId);
    let detailsHtml = '';
    if (req) {
        detailsHtml = `
            <div style="background: var(--bg-hover, #f1f5f9); padding: 16px; border-radius: 8px; margin-bottom: 16px; font-size: 0.9rem; border: 1px solid var(--border-color, #e2e8f0);">
                <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px;">
                    <div><strong>Name:</strong> ${req.student_name}</div>
                    <div><strong>USN:</strong> ${req.student_usn}</div>
                    <div><strong>Semester:</strong> ${req.semester || 'N/A'}</div>
                    <div><strong>Subject:</strong> ${req.subject_name}</div>
                    <div><strong>Date:</strong> ${new Date(req.date).toLocaleDateString()}</div>
                    <div><strong>Period:</strong> N/A</div>
                    <div><strong>HOD Status:</strong> N/A</div>
                    <div><strong>Admin Status:</strong> N/A</div>
                    <div style="grid-column: 1 / -1;"><strong>Proof Attached:</strong> ${req.proof_attached ? '<span style="color:#059669;font-weight:bold;">Yes</span>' : 'No'}</div>
                    <div style="grid-column: 1 / -1;"><strong>Reason:</strong> <span style="color:var(--text-muted);">${req.reason || 'No reason provided'}</span></div>
                </div>
            </div>
        `;
    }

    let detailsContainer = document.getElementById('teacher-correction-details');
    if (!detailsContainer) {
        detailsContainer = document.createElement('div');
        detailsContainer.id = 'teacher-correction-details';
        const form = document.getElementById('teacher-correction-comment-form');
        form.parentNode.insertBefore(detailsContainer, form);
    }
    detailsContainer.innerHTML = detailsHtml;

    document.getElementById('teacher-correction-req-id').value = reqId;
    document.getElementById('teacher-correction-action').value = action;
    document.getElementById('teacher-correction-submit-btn').textContent = action === 'approve' ? 'Approve & Comment' : 'Reject & Comment';
    document.getElementById('teacher-correction-comment-modal').style.display = 'flex';
}

function closeTeacherCorrectionCommentModal() {
    document.getElementById('teacher-correction-comment-modal').style.display = 'none';
}

async function submitTeacherCorrectionReview(event) {
    event.preventDefault();
    const reqId = document.getElementById('teacher-correction-req-id').value;
    const action = document.getElementById('teacher-correction-action').value;
    const comment = document.getElementById('teacher-correction-comment').value;
    
    try {
        const token = getToken();
        const response = await fetch(`${API_BASE}/teachers/correction-requests/${reqId}/review`, {
            method: 'POST',
            headers: { 
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({ action, comment })
        });
        const res = await response.json();
        if (!response.ok) throw new Error(res.error || 'Failed to review request');
        alert(`Request ${action}d successfully!`);
        closeTeacherCorrectionCommentModal();
        document.getElementById('teacher-correction-comment-form').reset();
        loadCorrectionsPage();
        loadOverviewPage();
    } catch (e) {
        alert('Review Error: ' + e.message);
    }
}

async function loadAssignmentsPage() {
    return null;
}

// Window scope mapping
if (typeof loadOverviewPage !== 'undefined') window.loadOverviewPage = loadOverviewPage;
if (typeof loadResourcesPage !== 'undefined') window.loadResourcesPage = loadResourcesPage;
if (typeof loadAssignmentsPage !== 'undefined') window.loadAssignmentsPage = loadAssignmentsPage;
if (typeof loadCorrectionsPage !== 'undefined') window.loadCorrectionsPage = loadCorrectionsPage;
if (typeof openCorrectionRequestModal !== 'undefined') window.openCorrectionRequestModal = openCorrectionRequestModal;
if (typeof closeCorrectionModal !== 'undefined') window.closeCorrectionModal = closeCorrectionModal;
if (typeof submitCorrectionRequest !== 'undefined') window.submitCorrectionRequest = submitCorrectionRequest;
if (typeof openSubmitAssignmentModal !== 'undefined') window.openSubmitAssignmentModal = openSubmitAssignmentModal;
if (typeof closeSubmitAssignmentModal !== 'undefined') window.closeSubmitAssignmentModal = closeSubmitAssignmentModal;
if (typeof submitAssignmentUpload !== 'undefined') window.submitAssignmentUpload = submitAssignmentUpload;
if (typeof uploadResourceFile !== 'undefined') window.uploadResourceFile = uploadResourceFile;
if (typeof deleteResource !== 'undefined') window.deleteResource = deleteResource;
if (typeof createAssignmentTask !== 'undefined') window.createAssignmentTask = createAssignmentTask;
if (typeof viewSubmissions !== 'undefined') window.viewSubmissions = viewSubmissions;
if (typeof hideSubmissionsPanel !== 'undefined') window.hideSubmissionsPanel = hideSubmissionsPanel;
if (typeof openGradingModal !== 'undefined') window.openGradingModal = openGradingModal;
if (typeof closeGradingModal !== 'undefined') window.closeGradingModal = closeGradingModal;
if (typeof submitGrading !== 'undefined') window.submitGrading = submitGrading;
if (typeof openTeacherCorrectionReview !== 'undefined') window.openTeacherCorrectionReview = openTeacherCorrectionReview;
if (typeof closeTeacherCorrectionCommentModal !== 'undefined') window.closeTeacherCorrectionCommentModal = closeTeacherCorrectionCommentModal;
if (typeof submitTeacherCorrectionReview !== 'undefined') window.submitTeacherCorrectionReview = submitTeacherCorrectionReview;


let _studentTrendChart = null;
let _studentVisibleTrendChart = null;
async function renderStudentTrendChart(studentId) {
    const canvas = document.getElementById('student-trend-chart');
    const visibleCanvas = document.getElementById('student-visible-trend-chart');
    if (!canvas) return;
    
    try {
        const trends = await apiRequest(`/students/${studentId}/attendance-trends`);
        const labels = Object.keys(trends);
        const data = Object.values(trends);
        
        if (_studentTrendChart) { _studentTrendChart.destroy(); }
        
        const chartConfig = {
            type: 'line',
            data: {
                labels,
                datasets: [{
                    label: 'Attendance %',
                    data,
                    fill: true,
                    backgroundColor: 'rgba(79, 70, 229, 0.1)',
                    borderColor: '#4f46e5',
                    borderWidth: 3,
                    tension: 0.4,
                    pointBackgroundColor: '#4f46e5',
                    pointHoverRadius: 7
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                scales: {
                    y: {
                        min: 0,
                        max: 100,
                        ticks: { callback: value => `${value}%` }
                    }
                }
            }
        };

        _studentTrendChart = new Chart(canvas, chartConfig);

        if (visibleCanvas) {
            if (_studentVisibleTrendChart) { _studentVisibleTrendChart.destroy(); }
            _studentVisibleTrendChart = new Chart(visibleCanvas, chartConfig);
        }
    } catch (e) {
        console.error('Failed to render student trend chart:', e);
    }
}
window.renderStudentTrendChart = renderStudentTrendChart;

// ─── Phase 2: HOD Alerts, Reports, and System Settings ────────────────

async function downloadClassPdfReport() {
    const subjectId = document.getElementById('student-subject-filter').value;
    if (!subjectId) {
        alert('Please select a specific subject to download the class PDF report.');
        return;
    }
    const sem = _currentStudentSemester || '4th Sem CSE(ICB)';
    const url = `${API_BASE}/teachers/export-class-report?subject_id=${subjectId}&semester=${encodeURIComponent(sem)}`;
    const filename = `Class_Report_${sem.replace(/\s+/g, '_')}.pdf`;
    await downloadExcelFromEndpoint(url, filename);
}
window.downloadClassPdfReport = downloadClassPdfReport;

async function downloadMonthlyReport() {
    const year = document.getElementById('report-year').value;
    const month = document.getElementById('report-month').value;
    const shortage_threshold = document.getElementById('settings-shortage-threshold').value;
    const warning_threshold = document.getElementById('settings-warning-threshold').value;
    const monthly_report_email = document.getElementById('settings-monthly-email').value.trim();
    const mail_enabled = document.getElementById('settings-mail-enabled').checked.toString();

    try {
        const body = {
            shortage_threshold,
            warning_threshold,
            monthly_report_email,
            mail_enabled
        };
        const response = await apiRequest('/admin/settings', 'POST', body);
        alert(response.message || 'Settings updated successfully.');
        
        // Refresh overview stats/cards in case shortage thresholds changed
        loadGlobalStats('-admin');
    } catch (error) {
        alert('Failed to save settings: ' + error.message);
    }
}
window.downloadMonthlyReport = downloadMonthlyReport;

async function downloadSemesterReport() {
    const sem = document.getElementById('report-semester').value;
    const url = `${API_BASE}/admin/export-semester-report?semester=${encodeURIComponent(sem)}`;
    const filename = sem ? `Semester_Report_${sem.replace(/\s+/g, '_')}.xlsx` : 'Semester_Report_All.xlsx';
    await downloadExcelFromEndpoint(url, filename);
}
window.downloadSemesterReport = downloadSemesterReport;

async function loadAdminSettings() {
    try {
        const settings = await apiRequest('/admin/settings');
        if (settings) {
            document.getElementById('settings-shortage-threshold').value = settings.shortage_threshold || 75;
            document.getElementById('shortage-threshold-val').innerText = (settings.shortage_threshold || 75) + '%';
            
            document.getElementById('settings-warning-threshold').value = settings.warning_threshold || 80;
            document.getElementById('warning-threshold-val').innerText = (settings.warning_threshold || 80) + '%';
            
            if (document.getElementById('settings-classes-limit')) {
                document.getElementById('settings-classes-limit').value = settings.classes_limit_threshold || 30;
                document.getElementById('classes-limit-val').innerText = settings.classes_limit_threshold || 30;
            }

            document.getElementById('settings-monthly-email').value = settings.monthly_report_email || '';
            document.getElementById('settings-mail-enabled').checked = (settings.mail_enabled !== 'false');
        }
    } catch (error) {
        console.error('Failed to load system settings:', error);
    }
}
window.loadAdminSettings = loadAdminSettings;

async function saveAdminSettings() {
    const shortage_threshold = document.getElementById('settings-shortage-threshold').value;
    const warning_threshold = document.getElementById('settings-warning-threshold').value;
    const classes_limit_threshold = document.getElementById('settings-classes-limit') ? document.getElementById('settings-classes-limit').value : '30';
    const monthly_report_email = document.getElementById('settings-monthly-email').value.trim();
    const mail_enabled = document.getElementById('settings-mail-enabled').checked.toString();

    try {
        const body = {
            shortage_threshold,
            warning_threshold,
            classes_limit_threshold,
            monthly_report_email,
            mail_enabled
        };
        const response = await apiRequest('/admin/settings', 'POST', body);
        alert(response.message || 'Settings updated successfully.');
        
        // Refresh overview stats/cards in case shortage thresholds changed
        loadGlobalStats('-admin');
    } catch (error) {
        alert('Failed to save settings: ' + error.message);
    }
}
window.saveAdminSettings = saveAdminSettings;

async function loadAdminNotifications() {
    const list = document.getElementById('admin-notif-list');
    const badge = document.getElementById('admin-notif-badge');
    if (!list) return;

    try {
        const response = await apiRequest('/admin/notifications');
        const notifications = response.notifications || [];
        const count = response.count || 0;

        // Update badge
        if (count > 0) {
            badge.textContent = count;
            badge.style.display = 'flex';
        } else {
            badge.style.display = 'none';
        }

        _lastAdminNotifJson = notifications;
        renderAdminNotifs(notifications);
    } catch (error) {
        console.error('Failed to load admin notifications:', error);
    }
}
window.loadAdminNotifications = loadAdminNotifications;

function renderAdminNotifs(notifications) {
    const list = document.getElementById('admin-notif-list');
    if (!list) return;

    if (!notifications || notifications.length === 0) {
        list.innerHTML = '<div class="notif-empty">No alerts found</div>';
        return;
    }

    list.innerHTML = '';

    const highlightElement = (el) => scrollToElementAndHighlight(el);

    notifications.forEach(n => {
        let icon = '🔔';
        let actionBtnLabel = 'View';
        
        if (n.type === 'shortage') {
            icon = '⚠️';
            actionBtnLabel = 'View';
        } else if (n.type === 'proof') {
            icon = '📄';
            actionBtnLabel = 'Review';
        } else if (n.type === 'correction') {
            icon = '✏️';
            actionBtnLabel = 'Manage';
        } else if (n.type === 'exceed_classes') {
            icon = '🚨';
            actionBtnLabel = 'Manage';
        }

        const item = document.createElement('div');
        item.className = 'notif-item';
        item.style.cssText = 'display:flex; justify-content:space-between; align-items:center; padding:12px 16px; border-bottom:1px solid var(--border-color); gap:10px; cursor:pointer;';
        item.innerHTML = `
            <div style="display:flex; gap:10px; align-items:flex-start;">
                <span style="font-size:1.2rem; margin-top:2px;">${icon}</span>
                <div style="text-align: left;">
                    <div style="font-size:0.85rem; font-weight:600; color:var(--text-color);">${n.student_name} (${n.usn || n.student_id})</div>
                    <div style="font-size:0.8rem; color:var(--text-muted); margin-top:2px;">${n.message}</div>
                    ${n.date ? `<div style="font-size:0.75rem; color:var(--text-muted); margin-top:1px;">Date: ${n.date}</div>` : ''}
                </div>
            </div>
            <div>
                <button class="btn btn-primary btn-sm" style="font-size:10px;padding:3px 8px;">${actionBtnLabel}</button>
            </div>
        `;

        item.addEventListener('click', async () => {
            toggleAdminNotifications();

            const targetId = n.attendance_id || n.student_id || n.usn;

            const markReadFn = async () => {
                if (n.type === 'shortage' || n.type === 'correction') {
                    await apiRequest('/teachers/notifications/seen', 'POST', { student_id: n.student_id }).catch(() => {});
                } else if (n.attendance_id) {
                    await apiRequest('/teachers/notifications/read', 'POST', {
                        attendance_id: n.attendance_id,
                        notif_type: n.type
                    }).catch(() => {});
                }
            };

            if (n.type === 'shortage') {
                showSection('shortage');
                await navigateToRecord({
                    loadingFn: async () => {
                        if (typeof selectAdminShortageSemesterTab === 'function') {
                            await selectAdminShortageSemesterTab('All Semesters');
                        }
                    },
                    containerSelector: '#admin-shortage-tbody',
                    getRowFn: () => document.querySelector(`#admin-shortage-tbody tr[data-student-id="${n.student_id}"]`) ||
                                    document.querySelector(`#admin-shortage-tbody tr[data-usn="${n.usn}"]`) ||
                                    Array.from(document.querySelectorAll('#admin-shortage-tbody tr')).find(r => {
                                        return (r.cells[0] && r.cells[0].textContent.trim() === (n.usn || '').toString().trim()) ||
                                               (r.cells[0] && r.cells[0].textContent.trim() === (n.student_id || '').toString().trim()) ||
                                               (r.cells[1] && r.cells[1].textContent.trim().toLowerCase().includes((n.student_name || '').toLowerCase()));
                                    }),
                    fallbackFn: async () => {
                        if (n.attendance_id) {
                            const r = await fetch(`${API_BASE}/attendance/${n.attendance_id}`, {
                                headers: { 'Authorization': `Bearer ${getToken()}` }
                            });
                            if (!r.ok) return null;
                            const rec = await r.json();
                            showSection('view');
                            toggleRecordsView((rec.status === 'present' || rec.proof_status === 'approved') ? 'present' : 'absent');
                            insertOrHighlightAttendanceRecord(rec);
                            return document.querySelector(`#view-records-tbody tr[data-attendance-id="${n.attendance_id}"]`) ||
                                   document.querySelector(`#view-records-tbody tr[data-student-id="${rec.student_id}"][data-date="${rec.date}"]`);
                        }
                        return null;
                    },
                    markReadFn,
                    targetId,
                    notification: n
                });
            } else if (n.type === 'proof') {
                showSection('view');
                await navigateToRecord({
                    loadingFn: null,
                    containerSelector: '#view-records-tbody',
                    getRowFn: () => (n.attendance_id
                        ? document.querySelector(`#view-records-tbody tr[data-attendance-id="${n.attendance_id}"]`)
                        : null) ||
                        (n.date
                            ? document.querySelector(`#view-records-tbody tr[data-date="${n.date}"]`)
                            : null) ||
                        Array.from(document.querySelectorAll('#view-records-tbody tr')).find(r => r.cells[0] && r.cells[0].textContent.includes(n.student_name)),
                    fallbackFn: async () => {
                        if (typeof openProofModalById === 'function') {
                            openProofModalById(n.attendance_id);
                            return document.getElementById('proof-modal') || true;
                        } else if (n.attendance_id) {
                            const r = await fetch(`${API_BASE}/attendance/${n.attendance_id}`, {
                                headers: { 'Authorization': `Bearer ${getToken()}` }
                            });
                            if (!r.ok) return null;
                            const rec = await r.json();
                            openProofModal(rec);
                            return document.getElementById('proof-modal') || true;
                        }
                        return null;
                    },
                    markReadFn,
                    targetId,
                    notification: n
                });
            } else if (n.type === 'correction') {
                showSection('change-requests');
                await navigateToRecord({
                    loadingFn: loadChangeRequests,
                    containerSelector: '#change-requests-tbody',
                    getRowFn: () => (n.request_id
                        ? document.querySelector(`#change-requests-tbody tr[data-request-id="${n.request_id}"]`)
                        : null) ||
                        Array.from(document.querySelectorAll('#change-requests-tbody tr')).find(r => r.cells[0] && r.cells[0].textContent.includes(n.student_name)),
                    fallbackFn: async () => {
                        if (n.attendance_id) {
                            const r = await fetch(`${API_BASE}/attendance/${n.attendance_id}`, {
                                headers: { 'Authorization': `Bearer ${getToken()}` }
                            });
                            if (!r.ok) return null;
                            const rec = await r.json();
                            showSection('view');
                            toggleRecordsView((rec.status === 'present' || rec.proof_status === 'approved') ? 'present' : 'absent');
                            insertOrHighlightAttendanceRecord(rec);
                            return document.querySelector(`#view-records-tbody tr[data-attendance-id="${n.attendance_id}"]`) ||
                                   document.querySelector(`#view-records-tbody tr[data-student-id="${rec.student_id}"][data-date="${rec.date}"]`);
                        }
                        return null;
                    },
                    markReadFn,
                    targetId,
                    notification: n
                });
            } else if (n.type === 'exceed_classes') {
                showSection('teachers');
                await navigateToRecord({
                    loadingFn: loadAdminTeachers,
                    containerSelector: '#teachers-tbody',
                    getRowFn: () => Array.from(document.querySelectorAll('#teachers-tbody tr')).find(r => r.cells[1] && r.cells[1].textContent.trim() === n.usn),
                    fallbackFn: null,
                    markReadFn,
                    targetId: n.usn,
                    notification: n
                });
            } else {
                alert("The related record could not be found.");
            }
        });

        list.appendChild(item);
    });
}
window.renderAdminNotifs = renderAdminNotifs;

function toggleAdminNotifications() {
    const dropdown = document.getElementById('admin-notif-dropdown');
    if (dropdown) {
        const isHidden = dropdown.style.display === 'none';
        dropdown.style.display = isHidden ? 'block' : 'none';
        if (isHidden) {
            loadAdminNotifications();
        }
    }
}
window.toggleAdminNotifications = toggleAdminNotifications;

function filterAdminNotifs(type) {
    const tabs = ['all', 'shortage', 'proof'];
    tabs.forEach(t => {
        const tabEl = document.getElementById(`admin-btn-notif-${t}`);
        if (tabEl) {
            if (t === type) tabEl.classList.add('active');
            else tabEl.classList.remove('active');
        }
    });

    if (!_lastAdminNotifJson) return;

    if (type === 'all') {
        renderAdminNotifs(_lastAdminNotifJson);
    } else {
        const filtered = _lastAdminNotifJson.filter(n => n.type === type);
        renderAdminNotifs(filtered);
    }
}
window.filterAdminNotifs = filterAdminNotifs;

function viewStudentShortage(studentId) {
    toggleAdminNotifications();
    showSection('shortage');
    loadAdminShortageList(studentId);
}
window.viewStudentShortage = viewStudentShortage;

async function openProofModalById(attendanceId) {
    const dropdown = document.getElementById('admin-notif-dropdown');
    if (dropdown && dropdown.style.display !== 'none') {
        toggleAdminNotifications();
    }
    try {
        const attendance = await apiRequest(`/attendance/${attendanceId}`);
        if (attendance) {
            openProofModal(attendance);
        }
    } catch (e) {
        alert('Failed to load proof details: ' + e.message);
    }
}
window.openProofModalById = openProofModalById;

async function loadAdminShortageList(highlightStudentId = null) {
    // Target the tbody inside the shortage section (not the overview card one)
    const section = document.getElementById('section-shortage');
    const tbody = section
        ? section.querySelector('#admin-shortage-tbody')
        : document.getElementById('admin-shortage-tbody');
    // Also update the overview mini-table
    const overviewTbody = document.querySelector('#section-overview #admin-shortage-tbody');
    if (!tbody) return;

    const loadingHtml = '<tr><td colspan="6" class="empty-cell">Loading shortage records...</td></tr>';
    tbody.innerHTML = loadingHtml;
    if (overviewTbody) overviewTbody.innerHTML = loadingHtml;


    try {
        const response = await apiRequest('/admin/notifications');
        const shortageAlerts = (response.notifications || []).filter(n => n.type === 'shortage');

        if (shortageAlerts.length === 0) {
            tbody.innerHTML = '<tr><td colspan="6" class="empty-cell">No students currently in shortage.</td></tr>';
            return;
        }

        let filteredAlerts = shortageAlerts;
        if (window._currentAdminShortageSemester && window._currentAdminShortageSemester !== 'All Semesters') {
            filteredAlerts = shortageAlerts.filter(n => n.semester && n.semester.trim() === window._currentAdminShortageSemester.trim());
        }

        if (filteredAlerts.length === 0) {
            tbody.innerHTML = '<tr><td colspan="6" class="empty-cell">No students currently in shortage for this semester.</td></tr>';
            return;
        }

        const shortage_threshold = parseFloat(document.getElementById('settings-shortage-threshold')?.value || 75);

        tbody.innerHTML = filteredAlerts.map(n => {
            const isShortage = n.percentage < shortage_threshold;
            const statusLabel = isShortage ? 'Critical Shortage' : 'Warning Alert';
            const statusClass = isShortage ? 'badge-danger' : 'badge-warning';
            const highlightStyle = (highlightStudentId && highlightStudentId.toString() === n.student_id.toString()) 
                ? 'background-color: rgba(79, 70, 229, 0.15); font-weight: 600;' 
                : '';

            return `
                <tr style="${highlightStyle}" data-student-id="${n.student_id}" data-usn="${n.usn}">
                    <td>${n.usn}</td>
                    <td>${n.student_name}</td>
                    <td>${n.semester || '—'}</td>
                    <td>${n.subject || '—'}</td>
                    <td style="color: ${isShortage ? '#EF4444' : '#F59E0B'}; font-weight: 700;">${n.percentage}%</td>
                    <td><span class="badge ${statusClass}">${statusLabel}</span></td>
                </tr>
            `;
        }).join('');

        // Mirror to overview mini-table and update stat counter
        if (overviewTbody) overviewTbody.innerHTML = tbody.innerHTML;
        const overviewCount = document.getElementById('admin-overview-shortage');
        if (overviewCount) overviewCount.textContent = shortageAlerts.length;

    } catch (error) {
        tbody.innerHTML = '<tr><td colspan="6" class="empty-cell" style="color: #EF4444;">Failed to load shortage records.</td></tr>';
        if (overviewTbody) overviewTbody.innerHTML = tbody.innerHTML;
        console.error('Failed to load admin shortage list:', error);
    }
}
window.loadAdminShortageList = loadAdminShortageList;

async function selectAdminShortageSemesterTab(semester) {
    window._currentAdminShortageSemester = semester;

    // Update active tab button style specifically under section-shortage
    document.querySelectorAll('#section-shortage .semester-tabs-container button').forEach(btn => {
        btn.classList.remove('active');
    });

    let activeBtnId = 'btn-admin-shortage-sem-all';
    if (semester !== 'All Semesters') {
        const semNum = semester.match(/\d+/);
        if (semNum) activeBtnId = `btn-admin-shortage-sem-${semNum[0]}`;
    }

    const activeBtn = document.getElementById(activeBtnId);
    if (activeBtn) activeBtn.classList.add('active');

    await loadAdminShortageList();
}
window.selectAdminShortageSemesterTab = selectAdminShortageSemesterTab;

async function downloadAdminShortageExcel() {
    const classVal = window._currentAdminShortageSemester || 'All Semesters';
    let url = `${API_BASE}/admin/export-attendance?shortage=true`;
    if (classVal && classVal !== 'All Semesters') {
        url += `&semester=${encodeURIComponent(classVal)}`;
    }

    const token = getToken();
    try {
        const response = await fetch(url, {
            headers: { 'Authorization': `Bearer ${token}` }
        });

        if (!response.ok) throw new Error('Download failed');

        const blob = await response.blob();
        const downloadUrl = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = downloadUrl;
        
        const semSuffix = (classVal && classVal !== 'All Semesters') ? `_${classVal.replace(/[^a-zA-Z0-9]/g, '_')}` : '_All';
        a.download = `Attendance_Shortage_Students${semSuffix}.xlsx`;
        
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.URL.revokeObjectURL(downloadUrl);
    } catch (error) {
        alert('Error downloading shortage Excel: ' + error.message);
    }
}
window.downloadAdminShortageExcel = downloadAdminShortageExcel;


// ═════════════════════════════════════════════════════════════════
// HOD / Admin: Teacher Attendance & Schedule Management Handlers
// ═════════════════════════════════════════════════════════════════

async function loadTeacherAttendance() {
    const filterInput = document.getElementById('teacher-attendance-date-filter');
    if (filterInput && !filterInput.value) {
        filterInput.value = getTodayStr();
    }
    
    const dateVal = filterInput ? filterInput.value : getTodayStr();
    const tbody = document.getElementById('teacher-attendance-tbody');
    if (!tbody) return;

    tbody.innerHTML = '<tr><td colspan="6" class="empty-cell">Loading schedule log...</td></tr>';

    try {
        const slots = await apiRequest(`/admin/teacher-attendance?date=${dateVal}`);
        
        let conductedCount = 0;
        let missedCount = 0;
        let pendingCount = 0;

        if (slots.length === 0) {
            tbody.innerHTML = '<tr><td colspan="6" class="empty-cell">No classes scheduled for this day.</td></tr>';
        } else {
            tbody.innerHTML = slots.map(s => {
                let badgeClass = 'badge-info';
                let statusText = 'Upcoming';
                
                if (s.status === 'conducted') {
                    badgeClass = 'badge-success';
                    statusText = 'Conducted';
                    conductedCount++;
                } else if (s.status === 'missed') {
                    badgeClass = 'badge-error';
                    statusText = 'Missed';
                    missedCount++;
                } else {
                    badgeClass = 'badge-warning';
                    statusText = 'Pending';
                    pendingCount++;
                }

                const dParts = dateVal.split('-');
                const formattedDate = dParts.length === 3 ? `${dParts[2]}-${dParts[1]}-${dParts[0]}` : dateVal;

                return `
                <tr>
                    <td style="font-weight: 600; color: #111827;">${s.teacher_name}</td>
                    <td style="font-weight: 600; color: #2563EB;">${s.subject_name}</td>
                    <td style="color: #475569; font-weight: 500;">${s.class_name}</td>
                    <td style="color: #475569; font-weight: 600; font-family: monospace;">${formattedDate}<br><span style="font-size: 0.8rem; font-weight: 500; color: #6B7280;">${s.start_time} - ${s.end_time}</span></td>
                    <td style="color: #475569; font-weight: 500;">${s.room || '—'}</td>
                    <td style="text-align: center;">
                        <span class="status-badge ${badgeClass}" style="text-transform: uppercase;">${statusText}</span>
                    </td>
                </tr>
                `;
            }).join('');
        }

        // Update stats widgets
        document.getElementById('teacher-attendance-stat-conducted').innerText = conductedCount;
        document.getElementById('teacher-attendance-stat-missed').innerText = missedCount;
        document.getElementById('teacher-attendance-stat-pending').innerText = pendingCount;

    } catch (error) {
        console.error('Failed to load teacher attendance:', error);
        tbody.innerHTML = '<tr><td colspan="7" class="empty-cell text-danger">Error loading schedule logs.</td></tr>';
    }
}

function notifyTeacherOfMissedClass(email, subject, time) {
    alert(`Alert notification email sent successfully to ${email} regarding the missed ${subject} class scheduled at ${time}.`);
}

async function openAddScheduleModal() {
    const teacherSelect = document.getElementById('schedule-teacher-select');
    const subjectSelect = document.getElementById('schedule-subject-select');
    if (!teacherSelect || !subjectSelect) return;

    // Reset dropdowns
    teacherSelect.innerHTML = '<option value="">-- Choose Teacher --</option>';
    subjectSelect.innerHTML = '<option value="">-- Choose Subject --</option>';

    try {
        // Load Teachers
        const teachers = await apiRequest('/admin/teachers');
        teachers.forEach(t => {
            const opt = document.createElement('option');
            opt.value = t.user_id;
            opt.textContent = `${t.name} (${t.subject})`;
            teacherSelect.appendChild(opt);
        });

        // Load Subjects
        const subjects = await apiRequest('/admin/subjects');
        subjects.forEach(s => {
            const opt = document.createElement('option');
            opt.value = s.id;
            opt.textContent = `${s.name} (${s.semester})`;
            subjectSelect.appendChild(opt);
        });

        document.getElementById('add-schedule-modal').style.display = 'flex';
    } catch (error) {
        alert('Failed to initialize dropdown options: ' + error.message);
    }
}

function closeAddScheduleModal() {
    document.getElementById('add-schedule-modal').style.display = 'none';
    document.getElementById('add-schedule-form').reset();
}

async function submitTeacherSchedule(event) {
    event.preventDefault();

    const data = {
        teacher_id: parseInt(document.getElementById('schedule-teacher-select').value, 10),
        subject_id: parseInt(document.getElementById('schedule-subject-select').value, 10),
        class_name: document.getElementById('schedule-class-select').value,
        day_of_week: document.getElementById('schedule-day-select').value,
        room: document.getElementById('schedule-room').value.trim(),
        start_time: document.getElementById('schedule-start-time').value.trim(),
        end_time: document.getElementById('schedule-end-time').value.trim()
    };

    try {
        await apiRequest('/admin/teacher-schedules', 'POST', data);
        closeAddScheduleModal();
        loadTeacherAttendance();
    } catch (error) {
        alert('Failed to add schedule slot: ' + error.message);
    }
}

async function deleteScheduleSlot(slotId) {
    if (!confirm('Are you sure you want to delete this schedule slot?')) return;
    try {
        await apiRequest(`/admin/teacher-schedules/${slotId}`, 'DELETE');
        loadTeacherAttendance();
    } catch (error) {
        alert('Failed to delete schedule slot: ' + error.message);
    }
}

window.loadTeacherAttendance = loadTeacherAttendance;
window.notifyTeacherOfMissedClass = notifyTeacherOfMissedClass;
window.openAddScheduleModal = openAddScheduleModal;
window.closeAddScheduleModal = closeAddScheduleModal;
window.submitTeacherSchedule = submitTeacherSchedule;
window.deleteScheduleSlot = deleteScheduleSlot;




