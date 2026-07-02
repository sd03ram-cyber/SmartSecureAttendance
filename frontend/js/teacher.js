// teacher.js
// Teacher dashboard controllers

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

async function exportTeachersList() {
    const url = `${API_BASE}/admin/export-teachers`;
    await downloadExcelFromEndpoint(url, 'Teachers_List.xlsx');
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
