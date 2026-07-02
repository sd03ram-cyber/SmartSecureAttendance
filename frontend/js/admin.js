// admin.js
// Admin / HOD dashboard controllers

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

        // Auto trigger records load on initialization so table is not empty
        filterRecords(true);
    } catch (error) {
        console.error('Failed to load admin data:', error);
    }
}

function renderAdminCharts(chartsData) {
    if (!chartsData) return;

    // 1. Department Attendance Trend (Line Chart) using ApexCharts
    const ctxTrend = document.getElementById('dept-trend-chart');
    if (ctxTrend) {
        if (window._deptTrendApex) {
            window._deptTrendApex.destroy();
            window._deptTrendApex = null;
        }
        const labels = Object.keys(chartsData.department_trend || {});
        const values = Object.values(chartsData.department_trend || {});
        
        const options = {
            chart: {
                type: 'line',
                height: 250,
                fontFamily: 'Inter, sans-serif',
                toolbar: { show: false },
                zoom: { enabled: true }
            },
            colors: ['#4F46E5'],
            stroke: { curve: 'smooth', width: 3 },
            series: [{
                name: 'Attendance %',
                data: values
            }],
            xaxis: {
                categories: labels,
                labels: { style: { colors: '#6B7280', fontSize: '11px' } }
            },
            yaxis: {
                min: 0,
                max: 100,
                labels: { style: { colors: '#6B7280', fontSize: '11px' } }
            },
            tooltip: { theme: 'light' },
            grid: { borderColor: '#F3F4F6' }
        };
        
        window._deptTrendApex = new ApexCharts(ctxTrend, options);
        window._deptTrendApex.render();
    }

    // 2. Subject-wise Performance (Bar Chart) using ApexCharts
    const ctxSubj = document.getElementById('subject-performance-chart');
    if (ctxSubj) {
        if (window._subjectPerformanceApex) {
            window._subjectPerformanceApex.destroy();
            window._subjectPerformanceApex = null;
        }
        const labels = Object.keys(chartsData.subject_performance || {});
        const values = Object.values(chartsData.subject_performance || {});
        
        const options = {
            chart: {
                type: 'bar',
                height: 250,
                fontFamily: 'Inter, sans-serif',
                toolbar: { show: false }
            },
            colors: ['#8B5CF6'],
            plotOptions: {
                bar: {
                    borderRadius: 4,
                    horizontal: false,
                    columnWidth: '55%'
                }
            },
            series: [{
                name: 'Avg Attendance %',
                data: values
            }],
            xaxis: {
                categories: labels,
                labels: { style: { colors: '#6B7280', fontSize: '11px' } }
            },
            yaxis: {
                min: 0,
                max: 100,
                labels: { style: { colors: '#6B7280', fontSize: '11px' } }
            },
            tooltip: { theme: 'light' },
            grid: { borderColor: '#F3F4F6' }
        };
        
        window._subjectPerformanceApex = new ApexCharts(ctxSubj, options);
        window._subjectPerformanceApex.render();
    }

    // 3. Shortage Distribution (Bar Chart)
    const ctxShortage = document.getElementById('shortage-dist-chart');
    if (ctxShortage) {
        if (_shortageDistChart) _shortageDistChart.destroy();
        const labels = Object.keys(chartsData.shortage_distribution || {});
        const values = Object.values(chartsData.shortage_distribution || {});
        
        _shortageDistChart = new Chart(ctxShortage, {
            type: 'bar',
            data: {
                labels: labels,
                datasets: [{
                    label: 'Students below 80%',
                    data: values,
                    backgroundColor: 'rgba(239, 68, 68, 0.75)',
                    hoverBackgroundColor: '#EF4444',
                    borderRadius: 6,
                    borderWidth: 0
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: false }
                },
                scales: {
                    y: {
                        beginAtZero: true,
                        ticks: { stepSize: 1 },
                        grid: { color: 'rgba(0,0,0,0.05)' }
                    },
                    x: {
                        grid: { display: false }
                    }
                }
            }
        });
    }

    // 4. Proof Approval Statistics (Doughnut Chart)
    const ctxProofs = document.getElementById('proof-stats-chart');
    if (ctxProofs) {
        if (_proofStatsChart) _proofStatsChart.destroy();
        const proofStats = chartsData.proof_stats || { approved: 0, rejected: 0, pending: 0 };
        
        _proofStatsChart = new Chart(ctxProofs, {
            type: 'doughnut',
            data: {
                labels: ['Approved', 'Rejected', 'Pending'],
                datasets: [{
                    data: [proofStats.approved, proofStats.rejected, proofStats.pending],
                    backgroundColor: [
                        '#10B981', // green
                        '#EF4444', // red
                        '#F59E0B'  // orange
                    ],
                    borderWidth: 2,
                    borderColor: 'var(--bg-card)'
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: {
                        position: 'right',
                        labels: {
                            boxWidth: 12,
                            font: { family: 'Inter', size: 12 }
                        }
                    }
                },
                cutout: '65%'
            }
        });
    }
}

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

async function exportAdminStudentsList() {
    const query = document.getElementById('student-search-input')?.value?.trim() || '';
    const url = `${API_BASE}/admin/export-students?search=${encodeURIComponent(query)}`;
    await downloadExcelFromEndpoint(url, 'Students_List.xlsx');
}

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

async function loadAdminSettings() {
    try {
        const settings = await apiRequest('/admin/settings');
        if (settings) {
            document.getElementById('settings-shortage-threshold').value = settings.shortage_threshold || 75;
            document.getElementById('shortage-threshold-val').innerText = (settings.shortage_threshold || 75) + '%';
            
            document.getElementById('settings-warning-threshold').value = settings.warning_threshold || 80;
            document.getElementById('warning-threshold-val').innerText = (settings.warning_threshold || 80) + '%';
            
            document.getElementById('settings-monthly-email').value = settings.monthly_report_email || '';
            document.getElementById('settings-mail-enabled').checked = (settings.mail_enabled !== 'false');
        }
    } catch (error) {
        console.error('Failed to load system settings:', error);
    }
}

async function saveAdminSettings() {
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
            } else {
                alert("The related record could not be found.");
            }
        });

        list.appendChild(item);
    });
}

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

async function loadAdminShortageList(highlightStudentId = null) {
    const tbody = document.getElementById('admin-shortage-tbody');
    if (!tbody) return;

    tbody.innerHTML = '<tr><td colspan="6" class="empty-cell">Loading shortage records...</td></tr>';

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

    } catch (error) {
        tbody.innerHTML = '<tr><td colspan="6" class="empty-cell" style="color: #EF4444;">Failed to load shortage records.</td></tr>';
        console.error('Failed to load admin shortage list:', error);
    }
}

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
