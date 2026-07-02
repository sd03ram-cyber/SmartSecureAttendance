// notifications.js
// Fetching and displaying notifications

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

function clearNotifBadge() {
    const badge = document.getElementById('notif-badge');
    if (badge) {
        badge.style.display = 'none';
        badge.textContent = '0';
    }
    // Persist across re-renders within this session
    sessionStorage.setItem('notif_seen', 'true');
}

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
