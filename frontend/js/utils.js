// utils.js
// Utility functions for frontend

function formatDate(dateStr) {
    if (!dateStr) return '—';
    const d = new Date(dateStr + 'T00:00:00');
    return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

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

function getTodayStr() {
    return new Date().toISOString().split('T')[0];
}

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

function closeSidebar() {
    const sidebar = document.getElementById('sidebar');
    const overlay = document.getElementById('sidebar-overlay');
    if (sidebar) sidebar.classList.remove('open');
    if (overlay) overlay.classList.remove('active');
}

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
            resources: 'Subject Resources', corrections: 'Correction Requests'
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

function renderAnalyticsBanner(analytics) {
    // Intentionally empty. Overall attendance percentage section was removed per requirements.
}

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

function toggleStatus(btn, studentId, status) {
    const item = btn.closest('.student-attendance-item');
    const buttons = item.querySelectorAll('.toggle-btn');
    buttons.forEach(b => b.className = 'toggle-btn');
    btn.classList.add(status === 'present' ? 'present-active' : 'absent-active');
}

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

async function selectShortageSemester(semester) {
    _currentShortageSemester = semester;
    await loadShortageCards();
    syncAllSemesterViews(semester || 'All Classes', 'shortage');
}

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

function sendWarningMessage() {
    // For MVP, just a simple alert or redirect to shortage view
    showSection('shortage');
    setTimeout(() => {
        alert('Select a student from the shortage list to send a warning message.');
    }, 300);
}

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

function openRejectionModal(attendanceId) {
    currentRejectionAttendanceId = attendanceId;
    const reasonInput = document.getElementById('rejection-reason');
    if (reasonInput) reasonInput.value = '';
    const modal = document.getElementById('rejection-modal');
    if (modal) modal.style.display = 'flex';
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
        } catch (e) {
            console.error('Failed to load teacher overview stats:', e);
        }
    } else if (user.role === 'student') {
        // Handled inside loadStudentDashboard
    } else if (user.role === 'admin') {
        loadGlobalStats('-admin');
    }
}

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

async function loadAssignmentsPage() {
    return null;
}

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

async function downloadSemesterReport() {
    const sem = document.getElementById('report-semester').value;
    const url = `${API_BASE}/admin/export-semester-report?semester=${encodeURIComponent(sem)}`;
    const filename = sem ? `Semester_Report_${sem.replace(/\s+/g, '_')}.xlsx` : 'Semester_Report_All.xlsx';
    await downloadExcelFromEndpoint(url, filename);
}
