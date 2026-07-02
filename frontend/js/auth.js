// auth.js
// Authentication and session management

function getCurrentUser() {
    const user = localStorage.getItem('currentUser');
    return user ? JSON.parse(user) : null;
}

function saveCurrentUser(user) {
    localStorage.setItem('currentUser', JSON.stringify(user));
}

function saveToken(token) {
    localStorage.setItem('token', token);
}

function getToken() {
    return localStorage.getItem('token');
}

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
